-- Universal Self-Serve EMA Platform Extension
-- Adds enrollment-based scheduling (no mandatory intervention session date),
-- expanded self-serve question types (likert, number, rating), prompt expiry windows,
-- and domain-neutral anchor labels.

-- 1. Studies: schedule_mode & custom anchor_label -------------------------------

alter table public.studies
  add column if not exists schedule_mode text not null default 'enrollment'
    check (schedule_mode in ('enrollment', 'anchor_event', 'manual')),
  add column if not exists anchor_label text;

-- 2. Questions: expanded question_type constraint ------------------------------

alter table public.questions
  drop constraint if exists questions_question_type_check;

alter table public.questions
  add constraint questions_question_type_check
  check (question_type in ('multiple_choice', 'slider', 'likert', 'number', 'rating', 'open_text'));

-- 3. Study Protocols & Schedules: enrollment phase + expiry_minutes -------------

alter table public.study_protocols
  drop constraint if exists study_protocols_phase_check;

alter table public.study_protocols
  add constraint study_protocols_phase_check
  check (phase in ('enrollment', 'pre_intervention', 'post_intervention'));

alter table public.study_protocols
  add column if not exists expiry_minutes integer check (expiry_minutes is null or expiry_minutes > 0);

alter table public.schedules
  add column if not exists expiry_minutes integer,
  add column if not exists expires_at timestamptz;

-- 4. Updated create_study & study_join_info ------------------------------------

drop function if exists public.create_study(text, text);

create function public.create_study(
  p_name text,
  p_clinic_code text,
  p_schedule_mode text default 'enrollment',
  p_anchor_label text default null
)
returns table (id uuid, name text, clinic_code text, schedule_mode text, anchor_label text)
language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
declare
  v_code text := upper(trim(p_clinic_code));
  v_mode text := coalesce(p_schedule_mode, 'enrollment');
  v_id uuid;
begin
  if not public.is_researcher() then
    raise exception 'Your account cannot create studies yet. Contact the platform administrator.';
  end if;
  if coalesce(trim(p_name), '') = '' then
    raise exception 'The study needs a name.';
  end if;
  if v_mode not in ('enrollment', 'anchor_event', 'manual') then
    raise exception 'Invalid schedule mode.';
  end if;
  if v_code !~ '^[A-Z0-9-]{5,40}$' then
    raise exception 'The join code must be 5 to 40 letters, digits or hyphens.';
  end if;
  if v_code ~ '^[0-9A-F]{6}$' then
    raise exception 'That code looks like a participant code. Use a longer code or include a hyphen, e.g. STUDY-2027.';
  end if;
  if exists (select 1 from public.studies s where s.clinic_code = v_code)
     or exists (select 1 from public.participants p where p.access_code = v_code) then
    raise exception 'That join code is already in use. Choose another.';
  end if;

  insert into public.studies (name, clinic_code, schedule_mode, anchor_label)
  values (trim(p_name), v_code, v_mode, nullif(trim(coalesce(p_anchor_label, '')), ''))
  returning studies.id into v_id;

  insert into public.study_researchers (study_id, user_id, role)
  values (v_id, auth.uid(), 'owner') on conflict do nothing;

  return query
    select s.id, s.name, s.clinic_code, s.schedule_mode, s.anchor_label
    from public.studies s where s.id = v_id;
end;
$$;

drop function if exists public.study_join_info(text);

create function public.study_join_info(p_code text)
returns table (
  id uuid,
  name text,
  schedule_mode text,
  anchor_label text,
  participant_texts jsonb
)
language sql stable security definer set search_path = public as $$
  select s.id, s.name, s.schedule_mode, s.anchor_label, s.participant_texts
  from public.studies s
  where s.clinic_code = upper(trim(p_code));
$$;

-- 5. Enrollment-based scheduler (Day 0 = participant enrollment date) -----------

create or replace function public.schedule_from_enrollment(p_participant_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_protocol record;
  v_anchor_date date := current_date;
  v_start_date date;
  v_trigger timestamptz;
  v_random_mins int;
  v_start_mins int;
  v_end_mins int;
  v_study_id uuid;
begin
  if not public.is_participant_researcher(p_participant_id) and not exists (
    select 1 from public.participants where id = p_participant_id and auth_id = auth.uid()
  ) then
    raise exception 'caller does not own this participant';
  end if;

  select study_id into v_study_id from public.participants where id = p_participant_id;
  delete from public.schedules where participant_id = p_participant_id and status = 'pending';

  for v_protocol in
    select * from public.study_protocols
    where phase = 'enrollment' and study_id = v_study_id
  loop
    v_start_date := greatest(current_date, v_anchor_date + coalesce(v_protocol.offset_days, 0));

    if v_protocol.time_of_day is not null then
      v_trigger := v_start_date + v_protocol.time_of_day;
      if v_trigger < now() then
        v_trigger := now();
      end if;
    elsif v_protocol.window_start is not null and v_protocol.window_end is not null then
      v_start_mins := (extract(hour from v_protocol.window_start) * 60) + extract(minute from v_protocol.window_start);
      v_end_mins := (extract(hour from v_protocol.window_end) * 60) + extract(minute from v_protocol.window_end);
      v_random_mins := v_start_mins + floor(random() * greatest(1, v_end_mins - v_start_mins + 1))::int;
      v_trigger := v_start_date + (v_random_mins * interval '1 minute');
    else
      v_trigger := now();
    end if;

    insert into public.schedules (
      participant_id,
      survey_id,
      trigger_time,
      status,
      recurrence,
      recurrence_end,
      window_start,
      window_end,
      expiry_minutes,
      expires_at
    )
    values (
      p_participant_id,
      v_protocol.survey_id,
      v_trigger,
      'pending',
      v_protocol.recurrence,
      case
        when v_protocol.recurrence_end_offset_days is not null
        then v_anchor_date + v_protocol.recurrence_end_offset_days
      end,
      v_protocol.window_start,
      v_protocol.window_end,
      v_protocol.expiry_minutes,
      case
        when v_protocol.expiry_minutes is not null
        then v_trigger + (v_protocol.expiry_minutes * interval '1 minute')
      end
    );
  end loop;
end;
$$;

grant execute on function public.study_join_info(text) to anon, authenticated;
grant execute on function public.schedule_from_enrollment(uuid) to anon, authenticated;
grant execute on function public.create_study(text, text, text, text) to authenticated;
