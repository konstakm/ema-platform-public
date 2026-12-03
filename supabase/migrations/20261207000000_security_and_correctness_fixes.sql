-- Security, RLS, RBAC, and scheduling correctness fixes

-- 1. Fix NULL auth bypass + normalize clinic_code + return participant_id -----
create or replace function public.register_anonymous_participant(
  clinic_code text,
  p_auth_id uuid,
  p_language text default 'en'
)
returns json language plpgsql security definer set search_path = public as $$
declare
  new_code text;
  v_study_id uuid;
  v_participant_id uuid;
begin
  if auth.uid() is null or p_auth_id is distinct from auth.uid() then
    raise exception 'auth id must be the caller';
  end if;
  select id into v_study_id
  from public.studies
  where public.studies.clinic_code = upper(trim(register_anonymous_participant.clinic_code));
  if v_study_id is null then
    raise exception 'Invalid clinic code';
  end if;
  loop
    new_code := upper(substr(md5(random()::text || clock_timestamp()::text), 1, 6));
    begin
      insert into public.participants (access_code, auth_id, study_id, language)
      values (new_code, p_auth_id, v_study_id, p_language)
      returning id into v_participant_id;
      exit;
    exception when unique_violation then
      -- try another code
    end;
  end loop;
  return json_build_object(
    'participant_id', v_participant_id,
    'participant_code', new_code,
    'study_id', v_study_id
  );
end;
$$;

create or replace function public.link_anonymous_participant(p_access_code text, p_auth_id uuid)
returns json language plpgsql security definer set search_path = public as $$
declare
  v_participant_id uuid;
  v_language text;
begin
  if auth.uid() is null or p_auth_id is distinct from auth.uid() then
    raise exception 'auth id must be the caller';
  end if;
  select id, language into v_participant_id, v_language
  from public.participants
  where access_code = upper(trim(p_access_code)) and status = 'active';
  if v_participant_id is null then
    raise exception 'Invalid or inactive access code';
  end if;
  update public.participants set auth_id = p_auth_id where id = v_participant_id;
  return json_build_object('participant_id', v_participant_id, 'language', v_language);
end;
$$;

revoke all on function public.register_anonymous_participant(text, uuid, text) from public, anon;
grant execute on function public.register_anonymous_participant(text, uuid, text) to authenticated;

revoke all on function public.link_anonymous_participant(text, uuid) from public, anon;
grant execute on function public.link_anonymous_participant(text, uuid) to authenticated;

-- 2. Fix cross-study safety_alerts injection & explicit grants ----------------
drop policy if exists "Participants can create own safety alerts" on public.safety_alerts;
create policy "Participants can create own safety alerts" on public.safety_alerts
  for insert to authenticated
  with check (
    exists (
      select 1 from public.participants p
      where p.id = participant_id
        and p.auth_id = (select auth.uid())
        and p.study_id = safety_alerts.study_id
    )
    and (
      survey_id is null or exists (
        select 1 from public.surveys s
        where s.id = survey_id and s.study_id = safety_alerts.study_id
      )
    )
  );

revoke all on public.safety_alerts from public, anon;
grant select, insert, update on public.safety_alerts to authenticated;
grant all on public.safety_alerts to service_role;

-- 3. Force audit_log writes through log_audit_event() & explicit grants -------
drop policy if exists "Members can append to their study's audit log" on public.audit_log;
revoke all on public.audit_log from public, anon;
grant select on public.audit_log to authenticated;
grant all on public.audit_log to service_role;

-- 4. Scope SECURITY DEFINER response-check helpers to caller's studies --------
create or replace function public.survey_has_responses(p_survey_id uuid)
returns boolean language sql security definer stable set search_path = public as $$
  select exists (
    select 1 from public.responses r
    join public.surveys s on s.id = r.survey_id
    where r.survey_id = p_survey_id
      and s.study_id in (select public.my_study_ids())
  );
$$;

create or replace function public.question_has_responses(p_question_id uuid)
returns boolean language sql security definer stable set search_path = public as $$
  select exists (
    select 1 from public.responses r
    join public.surveys s on s.id = r.survey_id
    where r.question_id = p_question_id
      and s.study_id in (select public.my_study_ids())
  );
$$;

create or replace function public.participant_has_responses(p_participant_id uuid)
returns boolean language sql security definer stable set search_path = public as $$
  select exists (
    select 1 from public.responses r
    join public.participants p on p.id = r.participant_id
    where r.participant_id = p_participant_id
      and p.study_id in (select public.my_study_ids())
  );
$$;

revoke all on function public.survey_has_responses(uuid) from public, anon;
grant execute on function public.survey_has_responses(uuid) to authenticated;
revoke all on function public.question_has_responses(uuid) from public, anon;
grant execute on function public.question_has_responses(uuid) to authenticated;
revoke all on function public.participant_has_responses(uuid) from public, anon;
grant execute on function public.participant_has_responses(uuid) to authenticated;

-- 5. Harden participant RLS policies & self-update triggers -------------------
drop policy if exists "Participants can send own chat messages" on public.chat_messages;
create policy "Participants can send own chat messages" on public.chat_messages
  for insert to authenticated
  with check (
    sender_type = 'participant'
    and participant_id in (select id from public.participants where auth_id = (select auth.uid()))
  );

drop policy if exists "Participants can insert own responses" on public.responses;
create policy "Participants can insert own responses" on public.responses
  for insert to authenticated
  with check (
    exists (
      select 1
      from public.participants p
      join public.surveys s on s.id = responses.survey_id and s.study_id = p.study_id
      join public.questions q on q.id = responses.question_id and q.survey_id = s.id
      where p.id = responses.participant_id
        and p.auth_id = (select auth.uid())
    )
  );

drop policy if exists "Participants can update own responses" on public.responses;
create policy "Participants can update own responses" on public.responses
  for update to authenticated
  using (
    participant_id in (select id from public.participants where auth_id = (select auth.uid()))
  )
  with check (
    exists (
      select 1
      from public.participants p
      join public.surveys s on s.id = responses.survey_id and s.study_id = p.study_id
      join public.questions q on q.id = responses.question_id and q.survey_id = s.id
      where p.id = responses.participant_id
        and p.auth_id = (select auth.uid())
    )
  );

create or replace function public.guard_participant_self_update()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null and not public.is_participant_researcher(old.id) then
    if new.study_id is distinct from old.study_id
      or new.auth_id is distinct from old.auth_id
      or new.access_code is distinct from old.access_code
      or new.is_test is distinct from old.is_test
      or new.actual_session_date is distinct from old.actual_session_date then
      raise exception 'Participants cannot modify protected profile fields.';
    end if;
    if new.timezone is distinct from old.timezone and new.timezone is not null then
      if not exists (select 1 from pg_timezone_names where name = new.timezone) then
        raise exception 'Invalid timezone: %', new.timezone;
      end if;
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_guard_participant_self_update on public.participants;
create trigger trg_guard_participant_self_update
  before update on public.participants
  for each row execute function public.guard_participant_self_update();

create or replace function public.guard_schedule_participant_update()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null and not public.is_participant_researcher(old.participant_id) then
    if new.participant_id is distinct from old.participant_id
      or new.survey_id is distinct from old.survey_id
      or new.recurrence is distinct from old.recurrence
      or new.recurrence_end is distinct from old.recurrence_end then
      raise exception 'Participants cannot modify schedule configuration.';
    end if;
    if new.status is distinct from old.status and new.status not in ('completed', 'missed') then
      raise exception 'Participants can only mark schedules as completed or missed.';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_guard_schedule_participant_update on public.schedules;
create trigger trg_guard_schedule_participant_update
  before update on public.schedules
  for each row execute function public.guard_schedule_participant_update();

-- 6. Align study_keeps_an_owner() with 6-role owner roles ---------------------
create or replace function public.study_keeps_an_owner()
returns trigger language plpgsql as $$
begin
  if old.role in ('owner', 'pi', 'institution_admin')
     and (tg_op = 'DELETE' or new.role not in ('owner', 'pi', 'institution_admin')) then
    if not exists (
      select 1 from public.study_researchers
      where study_id = old.study_id
        and role in ('owner', 'pi', 'institution_admin')
        and user_id <> old.user_id
    ) then
      raise exception 'A study must have at least one owner.';
    end if;
  end if;
  return coalesce(new, old);
end;
$$;

-- 7. Revoke PUBLIC execute on newer functions ---------------------------------
revoke all on function public.create_study(text, text, text, text) from public, anon;
grant execute on function public.create_study(text, text, text, text) to authenticated;

revoke all on function public.study_join_info(text) from public;
grant execute on function public.study_join_info(text) to anon, authenticated;

revoke all on function public.log_audit_event(uuid, text, text) from public, anon;
grant execute on function public.log_audit_event(uuid, text, text) to authenticated;

revoke all on function public.schedule_from_enrollment(uuid) from public, anon;
grant execute on function public.schedule_from_enrollment(uuid) to authenticated;

-- 8. Constrain study_protocols.recurrence -------------------------------------
do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'study_protocols_recurrence_check'
      and conrelid = 'public.study_protocols'::regclass
  ) then
    alter table public.study_protocols
      add constraint study_protocols_recurrence_check
      check (recurrence in ('none', 'hourly', 'daily', 'weekly', 'monthly'));
  end if;
end $$;

-- 9. Fix multi-prompt sub-slot windows & past-time handling -------------------
create or replace function public.schedule_from_enrollment(p_participant_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_protocol record;
  v_tz text;
  v_anchor_date date;
  v_start_date date;
  v_trigger timestamptz;
  v_start_mins int;
  v_end_mins int;
  v_prompts int;
  v_gap int;
  v_slot_span int;
  v_slot_start int;
  v_slot_end int;
  v_pick int;
  v_prev_pick int;
  v_i int;
  v_study_id uuid;
  v_rec_end timestamptz;
begin
  if not public.is_participant_researcher(p_participant_id) and not exists (
    select 1 from public.participants where id = p_participant_id and auth_id = (select auth.uid())
  ) then
    raise exception 'caller does not own this participant';
  end if;

  select study_id, coalesce(nullif(timezone, ''), 'Europe/Helsinki')
  into v_study_id, v_tz
  from public.participants
  where id = p_participant_id;

  v_anchor_date := (now() at time zone v_tz)::date;
  delete from public.schedules where participant_id = p_participant_id and status = 'pending';

  for v_protocol in
    select * from public.study_protocols
    where phase = 'enrollment' and study_id = v_study_id
  loop
    v_start_date := greatest(v_anchor_date, v_anchor_date + coalesce(v_protocol.offset_days, 0));
    v_rec_end := case when v_protocol.recurrence_end_offset_days is not null
      then ((v_anchor_date + v_protocol.recurrence_end_offset_days + time '23:59:59') at time zone v_tz) end;

    if v_protocol.time_of_day is not null then
      v_trigger := ((v_start_date + v_protocol.time_of_day) at time zone v_tz);
      if v_trigger < now() then
        v_trigger := now();
      end if;

      insert into public.schedules (
        participant_id, survey_id, trigger_time, status,
        recurrence, recurrence_end, expiry_minutes, expires_at
      ) values (
        p_participant_id, v_protocol.survey_id, v_trigger, 'pending',
        v_protocol.recurrence, v_rec_end,
        v_protocol.expiry_minutes,
        case when v_protocol.expiry_minutes is not null
          then v_trigger + (v_protocol.expiry_minutes * interval '1 minute') end
      );

    elsif v_protocol.window_start is not null and v_protocol.window_end is not null then
      v_start_mins := (extract(hour from v_protocol.window_start)::int * 60) + extract(minute from v_protocol.window_start)::int;
      v_end_mins := (extract(hour from v_protocol.window_end)::int * 60) + extract(minute from v_protocol.window_end)::int;
      v_prompts := greatest(1, least(12, coalesce(v_protocol.prompts_per_day, 1)));
      v_gap := greatest(15, coalesce(v_protocol.min_gap_minutes, 90));
      v_slot_span := greatest(1, (v_end_mins - v_start_mins) / v_prompts);
      v_prev_pick := null;

      for v_i in 0..(v_prompts - 1) loop
        v_slot_start := v_start_mins + (v_i * v_slot_span);
        if v_prev_pick is not null then
          v_slot_start := greatest(v_slot_start, v_prev_pick + v_gap);
        end if;
        v_slot_end := least(v_end_mins, v_start_mins + ((v_i + 1) * v_slot_span));
        if v_slot_start > v_end_mins then
          exit;
        end if;
        v_pick := v_slot_start + floor(random() * greatest(1, v_slot_end - v_slot_start + 1))::int;
        v_prev_pick := v_pick;
        v_trigger := ((v_start_date + (v_pick * interval '1 minute')) at time zone v_tz);

        -- Avoid spawning already-expired prompts when enrolling late in the day
        if v_trigger < now() then
          v_trigger := (((v_start_date + 1) + (v_pick * interval '1 minute')) at time zone v_tz);
        end if;

        if v_rec_end is not null and v_trigger > v_rec_end then
          continue;
        end if;

        insert into public.schedules (
          participant_id, survey_id, trigger_time, status,
          recurrence, recurrence_end, window_start, window_end,
          expiry_minutes, expires_at
        ) values (
          p_participant_id, v_protocol.survey_id, v_trigger, 'pending',
          v_protocol.recurrence, v_rec_end,
          (time '00:00' + (v_slot_start * interval '1 minute')),
          (time '00:00' + (v_slot_end * interval '1 minute')),
          v_protocol.expiry_minutes,
          case when v_protocol.expiry_minutes is not null
            then v_trigger + (v_protocol.expiry_minutes * interval '1 minute') end
        );
      end loop;
    else
      v_trigger := now();
      insert into public.schedules (
        participant_id, survey_id, trigger_time, status,
        recurrence, recurrence_end, expiry_minutes, expires_at
      ) values (
        p_participant_id, v_protocol.survey_id, v_trigger, 'pending',
        v_protocol.recurrence, v_rec_end,
        v_protocol.expiry_minutes,
        case when v_protocol.expiry_minutes is not null
          then v_trigger + (v_protocol.expiry_minutes * interval '1 minute') end
      );
    end if;
  end loop;
end;
$$;

-- 10. Fix recurrence_end check & cadence advancement in handle_recurring_schedule
create or replace function public.handle_recurring_schedule()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_tz text;
  v_local_ts timestamp;
  next_trigger timestamptz;
  random_mins int;
  start_mins int;
  end_mins int;
  v_step interval;
begin
  if ((new.status = 'sent' and old.status is distinct from 'sent') or
      (new.status = 'completed' and old.status = 'pending'))
     and new.recurrence is not null and new.recurrence != 'none' then

    select coalesce(nullif(timezone, ''), 'Europe/Helsinki') into v_tz
    from public.participants where id = new.participant_id;
    v_tz := coalesce(v_tz, 'Europe/Helsinki');

    v_step := case new.recurrence
      when 'hourly' then interval '1 hour'
      when 'daily' then interval '1 day'
      when 'weekly' then interval '1 week'
      when 'monthly' then interval '1 month'
      else null
    end;
    if v_step is null then
      return new;
    end if;

    v_local_ts := new.trigger_time at time zone v_tz;
    loop
      v_local_ts := v_local_ts + v_step;
      next_trigger := v_local_ts at time zone v_tz;
      exit when next_trigger > current_timestamp;
    end loop;

    if new.window_start is not null and new.window_end is not null then
      start_mins := (extract(hour from new.window_start)::int * 60) + extract(minute from new.window_start)::int;
      end_mins := (extract(hour from new.window_end)::int * 60) + extract(minute from new.window_end)::int;
      random_mins := start_mins + floor(random() * greatest(1, end_mins - start_mins + 1))::int;
      v_local_ts := date_trunc('day', v_local_ts) + (random_mins * interval '1 minute');
      next_trigger := v_local_ts at time zone v_tz;
      while next_trigger <= current_timestamp loop
        v_local_ts := v_local_ts + v_step;
        next_trigger := v_local_ts at time zone v_tz;
      end loop;
    end if;

    if new.recurrence_end is not null and next_trigger > new.recurrence_end then
      return new;
    end if;

    insert into public.schedules (
      participant_id, survey_id, trigger_time, status,
      recurrence, recurrence_end, window_start, window_end,
      expiry_minutes, expires_at
    ) values (
      new.participant_id, new.survey_id, next_trigger, 'pending',
      new.recurrence, new.recurrence_end, new.window_start, new.window_end,
      new.expiry_minutes,
      case when new.expiry_minutes is not null
        then next_trigger + (new.expiry_minutes * interval '1 minute') end
    )
    on conflict do nothing;
  end if;
  return new;
end;
$$;
