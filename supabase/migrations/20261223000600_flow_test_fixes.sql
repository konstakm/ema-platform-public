-- Smaller fixes from the flow test (December 2026).
--
-- 1. A closed study takes no new participants: a researcher could still add
--    one by hand, and its code signed in. (F1-2)
-- 2. create_study keeps an anchor label only for anchor_event studies. (F1-3)
-- 3. Publishing a survey revision moves only prompts that have not been sent.
--    A sent prompt was delivered with the old version's questions, and the
--    participant may already be answering them (or have them in the offline
--    queue): its answers then landed on a prompt of the new version, where
--    neither the Answers tab nor the export showed them. (F2-1)
-- 4. Scheduling queues nothing for a participant who is not active: withdrawn
--    or archived participants got pending prompts that were never sent. (F4-4)
-- 5. Chat messages are at most 2000 characters, as in both apps, and a
--    withdrawn participant's thread is closed in both directions. (F7-1, F7-2)

-- 1. Closed studies ---------------------------------------------------------------------------

-- Runs as the caller: the database's own functions and seed data are not limited by it.
create function public.refuse_participants_in_closed_study()
returns trigger language plpgsql security invoker set search_path = '' as $$
begin
  if current_user not in ('anon', 'authenticated') then
    return new;
  end if;
  if exists (select 1 from public.studies s where s.id = new.study_id and s.closed_at is not null) then
    raise exception 'This study is closed and takes no new participants.';
  end if;
  return new;
end;
$$;
revoke all on function public.refuse_participants_in_closed_study() from public, anon, authenticated;

create trigger trg_refuse_participants_in_closed_study
before insert on public.participants
for each row execute function public.refuse_participants_in_closed_study();

create or replace function public.link_anonymous_participant(p_access_code text, p_auth_id uuid)
returns json language plpgsql security definer set search_path = '' as $$
declare
  v_code text;
  v_participant_id uuid;
  v_language text;
begin
  if auth.uid() is null or p_auth_id is distinct from auth.uid() then
    raise exception 'auth id must be the caller';
  end if;

  delete from public.participant_link_attempts where attempted_at < now() - interval '1 day';
  if (select count(*) from public.participant_link_attempts
      where auth_id = auth.uid() and attempted_at > now() - interval '15 minutes') >= 5 then
    return json_build_object('error', 'too_many_attempts');
  end if;

  v_code := upper(regexp_replace(coalesce(p_access_code, ''), '\s', '', 'g'));
  if v_code ~ '^[A-Z0-9]{10}$' then
    v_code := substr(v_code, 1, 5) || '-' || substr(v_code, 6, 5);  -- typed without the hyphen
  end if;

  -- A code of a closed study is treated like an unknown one.
  select p.id, p.language into v_participant_id, v_language
  from public.participants p
  join public.studies s on s.id = p.study_id
  where p.access_code = v_code and p.status = 'active' and s.closed_at is null;

  if v_participant_id is null then
    insert into public.participant_link_attempts (auth_id) values (auth.uid());
    return json_build_object('error', 'invalid_code');
  end if;

  perform set_config('ema.trusted_update', 'on', true);
  update public.participants set auth_id = p_auth_id where id = v_participant_id;
  perform set_config('ema.trusted_update', '', true);
  return json_build_object(
    'participant_id', v_participant_id,
    'language', v_language,
    'participant_code', v_code
  );
end;
$$;

-- 2. Anchor label -----------------------------------------------------------------------------

create or replace function public.keep_anchor_label_for_anchor_studies()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.schedule_mode is distinct from 'anchor_event' then
    new.anchor_label := null;
  end if;
  return new;
end;
$$;
revoke all on function public.keep_anchor_label_for_anchor_studies() from public, anon, authenticated;

create trigger trg_keep_anchor_label_for_anchor_studies
before insert or update of schedule_mode, anchor_label on public.studies
for each row execute function public.keep_anchor_label_for_anchor_studies();

-- 3. Survey revisions -------------------------------------------------------------------------

create or replace function public.publish_survey_revision(p_old_survey_id uuid, p_new_survey_id uuid)
returns void
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_old public.surveys;
  v_new public.surveys;
begin
  select * into v_old from public.surveys where id = p_old_survey_id for update;
  if not found or v_old.study_id not in (select public.my_study_ids()) then
    raise exception 'Survey not found.';
  end if;
  select * into v_new from public.surveys where id = p_new_survey_id for update;
  if not found or v_new.study_id is distinct from v_old.study_id then
    raise exception 'The new version must belong to the same study.';
  end if;
  if p_new_survey_id = p_old_survey_id then
    raise exception 'The new version must be a different survey.';
  end if;
  if not coalesce(v_old.is_active, false) then
    raise exception 'This version is no longer the latest. Reload and edit the latest version.';
  end if;

  update public.surveys set is_active = false where id = p_old_survey_id;
  update public.study_protocols set survey_id = p_new_survey_id where survey_id = p_old_survey_id;
  -- Sent prompts keep the version they were sent with; their next occurrence
  -- is already pending and moves.
  update public.schedules set survey_id = p_new_survey_id
  where survey_id = p_old_survey_id and status = 'pending';
end $$;

-- 4. Scheduling only active participants ------------------------------------------------------
-- All three phases queue prompts through queue_protocol_schedules: it now
-- queues nothing for a participant who is not active.

create or replace function public.queue_protocol_schedules(
  p_participant_id uuid,
  p_protocol public.study_protocols,
  p_start_date date,
  p_rec_end timestamptz,
  p_tz text
)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_trigger timestamptz;
  v_recurring boolean := coalesce(p_protocol.recurrence, 'none') <> 'none';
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
begin
  if not exists (select 1 from public.participants where id = p_participant_id and status = 'active') then
    return;
  end if;

  if p_protocol.time_of_day is not null then
    v_trigger := ((p_start_date + p_protocol.time_of_day) at time zone p_tz);
    if v_trigger < now() then
      if v_recurring and p_protocol.recurrence <> 'hourly' then
        -- Later occurrences take their clock time from this one.
        v_trigger := (((p_start_date + 1) + p_protocol.time_of_day) at time zone p_tz);
      else
        v_trigger := now();
      end if;
    end if;
    if v_recurring and p_rec_end is not null and v_trigger > p_rec_end then
      return;
    end if;

    insert into public.schedules (
      participant_id, survey_id, trigger_time, status,
      recurrence, recurrence_end, expiry_minutes, expires_at
    ) values (
      p_participant_id, p_protocol.survey_id, v_trigger, 'pending',
      p_protocol.recurrence, p_rec_end,
      p_protocol.expiry_minutes,
      case when p_protocol.expiry_minutes is not null
        then v_trigger + (p_protocol.expiry_minutes * interval '1 minute') end
    );

  elsif p_protocol.window_start is not null and p_protocol.window_end is not null then
    -- Several prompts a day: the window is split into equal strata with one
    -- random prompt in each, at least min_gap_minutes apart.
    v_start_mins := (extract(hour from p_protocol.window_start)::int * 60) + extract(minute from p_protocol.window_start)::int;
    v_end_mins := (extract(hour from p_protocol.window_end)::int * 60) + extract(minute from p_protocol.window_end)::int;
    v_prompts := greatest(1, least(12, coalesce(p_protocol.prompts_per_day, 1)));
    v_gap := greatest(15, coalesce(p_protocol.min_gap_minutes, 90));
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
      v_trigger := ((p_start_date + (v_pick * interval '1 minute')) at time zone p_tz);

      -- Joining late in the day: start tomorrow rather than with an old prompt.
      if v_trigger < now() then
        v_trigger := (((p_start_date + 1) + (v_pick * interval '1 minute')) at time zone p_tz);
      end if;

      if p_rec_end is not null and v_trigger > p_rec_end then
        continue;
      end if;

      insert into public.schedules (
        participant_id, survey_id, trigger_time, status,
        recurrence, recurrence_end, window_start, window_end,
        expiry_minutes, expires_at, min_gap_minutes
      ) values (
        p_participant_id, p_protocol.survey_id, v_trigger, 'pending',
        p_protocol.recurrence, p_rec_end,
        -- The whole stratum: later days keep the gap to their actual neighbours.
        (time '00:00' + ((v_start_mins + (v_i * v_slot_span)) * interval '1 minute')),
        (time '00:00' + (v_slot_end * interval '1 minute')),
        p_protocol.expiry_minutes,
        case when p_protocol.expiry_minutes is not null
          then v_trigger + (p_protocol.expiry_minutes * interval '1 minute') end,
        case when v_prompts > 1 then v_gap end
      );
    end loop;

  else
    v_trigger := now();
    insert into public.schedules (
      participant_id, survey_id, trigger_time, status,
      recurrence, recurrence_end, expiry_minutes, expires_at
    ) values (
      p_participant_id, p_protocol.survey_id, v_trigger, 'pending',
      p_protocol.recurrence, p_rec_end,
      p_protocol.expiry_minutes,
      case when p_protocol.expiry_minutes is not null
        then v_trigger + (p_protocol.expiry_minutes * interval '1 minute') end
    );
  end if;
end;
$$;

revoke all on function public.queue_protocol_schedules(uuid, public.study_protocols, date, timestamptz, text)
  from public, anon, authenticated;

-- 5. Chat ---------------------------------------------------------------------------------------

alter table public.chat_messages drop constraint chat_messages_text_length;
alter table public.chat_messages
  add constraint chat_messages_text_length check (length(text) between 1 and 2000) not valid;

create function public.refuse_chat_after_withdrawal()
returns trigger language plpgsql security invoker set search_path = '' as $$
begin
  if current_user not in ('anon', 'authenticated') then
    return new;
  end if;
  if public.participant_has_withdrawn(new.participant_id) then
    raise exception 'This participant has left the study, so the conversation is closed.';
  end if;
  return new;
end;
$$;
revoke all on function public.refuse_chat_after_withdrawal() from public, anon, authenticated;

create trigger trg_refuse_chat_after_withdrawal
before insert on public.chat_messages
for each row execute function public.refuse_chat_after_withdrawal();
