-- Protocol prompts keep their clock time, in the participant's time zone, in
-- every phase.
--
-- 1. A fixed-time protocol that someone joins after its time no longer starts
--    "now": the next occurrence is computed from the previous one's clock
--    time, so a 07:00 diary started at 15:07 arrived at 15:07 for the whole
--    study. A recurring protocol now starts at its time the next day; a
--    one-off one is still sent at once, since a day later may be too late
--    (for example after the session it was meant to precede).
-- 2. The pre- and post-intervention phases still used the first version of
--    the scheduling code: clock times in the database's time zone (UTC on
--    Supabase), today's date in UTC, and no expiry. They now go through the
--    same code as the enrollment phase.
--
-- queue_protocol_schedules is internal: only the three phase functions call it.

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

-- Schedules the enrollment protocol from today (in the participant's time zone).
create or replace function public.schedule_from_enrollment(p_participant_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_protocol public.study_protocols;
  v_tz text;
  v_anchor_date date;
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
    perform public.queue_protocol_schedules(
      p_participant_id, v_protocol,
      greatest(v_anchor_date, v_anchor_date + coalesce(v_protocol.offset_days, 0)),
      case when v_protocol.recurrence_end_offset_days is not null
        then ((v_anchor_date + v_protocol.recurrence_end_offset_days + time '23:59:59') at time zone v_tz) end,
      v_tz);
  end loop;
end;
$$;

-- Schedules the pre-intervention protocol from the estimated session date.
create or replace function public.schedule_pre_intervention(p_participant_id uuid, p_estimated_date date)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_protocol public.study_protocols;
  v_tz text;
  v_today date;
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

  v_today := (now() at time zone v_tz)::date;
  update public.participants set estimated_session_date = p_estimated_date where id = p_participant_id;
  delete from public.schedules where participant_id = p_participant_id and status = 'pending';

  for v_protocol in
    select * from public.study_protocols
    where phase = 'pre_intervention' and study_id = v_study_id
  loop
    perform public.queue_protocol_schedules(
      p_participant_id, v_protocol,
      greatest(v_today, p_estimated_date + coalesce(v_protocol.offset_days, 0)),
      case when v_protocol.recurrence_end_offset_days is not null
        then ((p_estimated_date + v_protocol.recurrence_end_offset_days + time '23:59:59') at time zone v_tz) end,
      v_tz);
  end loop;
end;
$$;

-- Records the actual session date and schedules the post-intervention protocol.
create or replace function public.schedule_post_intervention(
  p_participant_id uuid, p_session_date timestamptz default current_timestamp)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_protocol public.study_protocols;
  v_tz text;
  v_today date;
  v_session_date date;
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

  v_today := (now() at time zone v_tz)::date;
  -- The session's calendar day where the participant is, not in UTC.
  v_session_date := (p_session_date at time zone v_tz)::date;
  update public.participants set actual_session_date = v_session_date where id = p_participant_id;
  delete from public.schedules where participant_id = p_participant_id and status = 'pending';

  for v_protocol in
    select * from public.study_protocols
    where phase = 'post_intervention' and study_id = v_study_id
  loop
    perform public.queue_protocol_schedules(
      p_participant_id, v_protocol,
      greatest(v_today, v_session_date + coalesce(v_protocol.offset_days, 0)),
      case when v_protocol.recurrence_end_offset_days is not null
        then ((v_session_date + v_protocol.recurrence_end_offset_days + time '23:59:59') at time zone v_tz) end,
      v_tz);
  end loop;
end;
$$;
