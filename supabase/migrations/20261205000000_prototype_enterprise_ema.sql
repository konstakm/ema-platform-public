-- Lightweight Enterprise & Clinical EMA Prototype Extension
-- Adds:
-- 1. Dynamic white-label theme, institution name, consent versioning, and clinical safety config on studies
-- 2. Participant IANA timezone & consent version tracking
-- 3. Survey versioning & response paradata JSONB
-- 4. 6-role university RBAC on study_researchers (backwards-compatible with owner/collaborator)
-- 5. Clinical safety_alerts table with RLS
-- 6. DST-safe multi-prompt staggered scheduling (prompts_per_day, min_gap_minutes, expiry_minutes)
-- 7. Server-verified audit logging RPC (auth.uid()-backed)

-- 1. Studies: white-label theme, institution, consent version & safety config --

alter table public.studies
  add column if not exists institution_name text,
  add column if not exists plan_tier text not null default 'research_group'
    check (plan_tier in ('open_pilot', 'research_group', 'clinical_lab', 'university_whitelabel')),
  add column if not exists retention_delete_at date,
  add column if not exists consent_version text not null default 'v1.0',
  add column if not exists theme jsonb not null default '{}'::jsonb,
  add column if not exists safety_config jsonb not null default '{"mode":"anonymous_popup"}'::jsonb;

-- 2. Participants: IANA timezone & consent acceptance tracking ----------------

alter table public.participants
  add column if not exists timezone text not null default 'Europe/Helsinki',
  add column if not exists consent_version text,
  add column if not exists consented_at timestamptz;

-- 3. Surveys & Responses: version + lightweight JSONB paradata ----------------

alter table public.surveys
  add column if not exists version integer not null default 1;

alter table public.responses
  add column if not exists paradata jsonb not null default '{}'::jsonb;

-- 4. Schedules: allow 'cancelled' status (fixes push-scheduler deduplication) --

alter table public.schedules
  drop constraint if exists schedules_status_check;

alter table public.schedules
  add constraint schedules_status_check
  check (status in ('pending', 'sent', 'completed', 'missed', 'cancelled'));

alter table public.schedules
  add column if not exists prompted_at timestamptz;

-- 5. Extended 6-role university RBAC (keeps owner/collaborator compatible) ----

alter table public.study_researchers
  drop constraint if exists study_researchers_role_check;

alter table public.study_researchers
  add constraint study_researchers_role_check
  check (role in (
    'owner',
    'collaborator',
    'institution_admin',
    'pi',
    'researcher',
    'ra',
    'data_manager',
    'clinical_monitor'
  ));

-- Update owner helper so PI and Institution Admin also carry administrative rights
create or replace function public.my_owned_study_ids()
returns setof uuid language sql stable security definer set search_path = public as $$
  select study_id
  from public.study_researchers
  where user_id = (select auth.uid())
    and role in ('owner', 'pi', 'institution_admin');
$$;

create or replace function public.add_study_member(p_study_id uuid, p_email text, p_role text default 'researcher')
returns void
language plpgsql security definer set search_path = public as $$
declare
  v_user uuid;
begin
  if not exists (select 1 from public.my_owned_study_ids() s where s = p_study_id) then
    raise exception 'Only study owners, PIs, or institution admins can change the team.';
  end if;
  if p_role not in ('owner', 'collaborator', 'institution_admin', 'pi', 'researcher', 'ra', 'data_manager', 'clinical_monitor') then
    raise exception 'Invalid study role.';
  end if;
  select id into v_user from auth.users
  where lower(email) = lower(trim(p_email)) and not coalesce(is_anonymous, false);
  if v_user is null then
    raise exception 'No dashboard account uses that email. Ask them to sign in first.';
  end if;
  insert into public.study_researchers (study_id, user_id, role)
  values (p_study_id, v_user, p_role)
  on conflict (study_id, user_id) do update set role = excluded.role;
end;
$$;

-- 6. Clinical safety alerts (IRB Option A: real-time clinical monitoring) -----

create table if not exists public.safety_alerts (
  id uuid primary key default gen_random_uuid(),
  study_id uuid not null references public.studies(id) on delete cascade,
  participant_id uuid not null references public.participants(id) on delete cascade,
  survey_id uuid references public.surveys(id) on delete set null,
  question_id uuid references public.questions(id) on delete set null,
  trigger_value text not null,
  threshold_label text,
  status text not null default 'open' check (status in ('open', 'acknowledged')),
  acknowledged_by text,
  acknowledged_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists idx_safety_alerts_study_status
  on public.safety_alerts (study_id, status, created_at desc);

alter table public.safety_alerts enable row level security;

create policy "Participants can create own safety alerts" on public.safety_alerts
  for insert to authenticated
  with check (
    participant_id in (select id from public.participants where auth_id = (select auth.uid()))
  );

create policy "Clinical staff and study owners can read safety alerts" on public.safety_alerts
  for select to authenticated
  using (
    study_id in (
      select study_id from public.study_researchers
      where user_id = (select auth.uid())
        and role in ('owner', 'pi', 'institution_admin', 'clinical_monitor', 'researcher', 'collaborator')
    )
  );

create policy "Clinical staff and study owners can acknowledge safety alerts" on public.safety_alerts
  for update to authenticated
  using (
    study_id in (
      select study_id from public.study_researchers
      where user_id = (select auth.uid())
        and role in ('owner', 'pi', 'institution_admin', 'clinical_monitor')
    )
  )
  with check (
    study_id in (
      select study_id from public.study_researchers
      where user_id = (select auth.uid())
        and role in ('owner', 'pi', 'institution_admin', 'clinical_monitor')
    )
  );

-- 7. Server-verified audit logging RPC ----------------------------------------

create or replace function public.log_audit_event(
  p_study_id uuid,
  p_action text,
  p_detail text default null
)
returns void
language plpgsql security definer set search_path = public as $$
declare
  v_email text;
begin
  if p_study_id not in (select public.my_study_ids()) then
    raise exception 'Caller is not a member of this study.';
  end if;
  select email::text into v_email from auth.users where id = (select auth.uid());
  insert into public.audit_log (study_id, actor_email, action, detail)
  values (p_study_id, coalesce(v_email, 'system'), p_action, p_detail);
end;
$$;

-- 8. Updated study_join_info with theme, consent_version & safety_config ------

drop function if exists public.study_join_info(text);

create function public.study_join_info(p_code text)
returns table (
  id uuid,
  name text,
  institution_name text,
  schedule_mode text,
  anchor_label text,
  consent_version text,
  theme jsonb,
  safety_config jsonb,
  participant_texts jsonb
)
language sql stable security definer set search_path = public as $$
  select
    s.id,
    s.name,
    s.institution_name,
    s.schedule_mode,
    s.anchor_label,
    s.consent_version,
    s.theme,
    s.safety_config,
    s.participant_texts
  from public.studies s
  where s.clinic_code = upper(trim(p_code));
$$;

-- 9. DST-safe multi-prompt staggered enrollment scheduler ---------------------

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
        v_protocol.recurrence,
        case when v_protocol.recurrence_end_offset_days is not null
          then ((v_anchor_date + v_protocol.recurrence_end_offset_days + time '23:59:59') at time zone v_tz) end,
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

        insert into public.schedules (
          participant_id, survey_id, trigger_time, status,
          recurrence, recurrence_end, window_start, window_end,
          expiry_minutes, expires_at
        ) values (
          p_participant_id, v_protocol.survey_id, v_trigger, 'pending',
          v_protocol.recurrence,
          case when v_protocol.recurrence_end_offset_days is not null
            then ((v_anchor_date + v_protocol.recurrence_end_offset_days + time '23:59:59') at time zone v_tz) end,
          v_protocol.window_start, v_protocol.window_end,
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
        v_protocol.recurrence,
        case when v_protocol.recurrence_end_offset_days is not null
          then ((v_anchor_date + v_protocol.recurrence_end_offset_days + time '23:59:59') at time zone v_tz) end,
        v_protocol.expiry_minutes,
        case when v_protocol.expiry_minutes is not null
          then v_trigger + (v_protocol.expiry_minutes * interval '1 minute') end
      );
    end if;
  end loop;
end;
$$;

-- Propagate expiry_minutes & respect participant timezone on recurring schedules
create or replace function public.handle_recurring_schedule()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_tz text;
  v_local_ts timestamp;
  next_trigger timestamptz;
  random_mins int;
  start_mins int;
  end_mins int;
begin
  if ((new.status = 'sent' and old.status is distinct from 'sent') or
      (new.status = 'completed' and old.status = 'pending'))
     and new.recurrence is not null and new.recurrence != 'none' then

    select coalesce(nullif(timezone, ''), 'Europe/Helsinki') into v_tz
    from public.participants where id = new.participant_id;
    v_tz := coalesce(v_tz, 'Europe/Helsinki');

    v_local_ts := new.trigger_time at time zone v_tz;
    loop
      case new.recurrence
        when 'hourly' then v_local_ts := v_local_ts + interval '1 hour';
        when 'daily' then v_local_ts := v_local_ts + interval '1 day';
        when 'weekly' then v_local_ts := v_local_ts + interval '1 week';
        when 'monthly' then v_local_ts := v_local_ts + interval '1 month';
        else exit;
      end case;
      next_trigger := v_local_ts at time zone v_tz;
      exit when next_trigger > current_timestamp;
    end loop;

    if new.recurrence_end is not null and next_trigger > new.recurrence_end then
      return new;
    end if;

    if new.window_start is not null and new.window_end is not null then
      start_mins := (extract(hour from new.window_start)::int * 60) + extract(minute from new.window_start)::int;
      end_mins := (extract(hour from new.window_end)::int * 60) + extract(minute from new.window_end)::int;
      random_mins := start_mins + floor(random() * greatest(1, end_mins - start_mins + 1))::int;
      v_local_ts := date_trunc('day', v_local_ts) + (random_mins * interval '1 minute');
      next_trigger := v_local_ts at time zone v_tz;
      if next_trigger <= current_timestamp then
        v_local_ts := v_local_ts + interval '1 day';
        next_trigger := v_local_ts at time zone v_tz;
      end if;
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

grant execute on function public.study_join_info(text) to anon, authenticated;
grant execute on function public.log_audit_event(uuid, text, text) to authenticated;
grant execute on function public.schedule_from_enrollment(uuid) to anon, authenticated;
grant execute on function public.add_study_member(uuid, text, text) to authenticated;
