-- Recurring prompts: keep chains alive and keep the minimum gap.
--
-- 1. A recurring prompt can leave 'pending' without ever being sent: it expired
--    while the scheduler was down or the participant was paused, or a later
--    prompt superseded it. That used to end the chain for good. 'missed' now
--    queues the next occurrence too; 'cancelled' still does not. prompted_at
--    keeps guarding against a second next occurrence for released retries.
-- 2. min_gap_minutes was only honoured on the first day. Multi-prompt schedules
--    now keep their whole stratum as the window plus the gap, and every later
--    occurrence is drawn at least that far from its neighbours. This is always
--    satisfiable when the gap is at most half the stratum length.

alter table public.schedules add column if not exists min_gap_minutes integer;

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
          expiry_minutes, expires_at, min_gap_minutes
        ) values (
          p_participant_id, v_protocol.survey_id, v_trigger, 'pending',
          v_protocol.recurrence, v_rec_end,
          -- The whole stratum: later days apply the gap against actual neighbours.
          (time '00:00' + ((v_start_mins + (v_i * v_slot_span)) * interval '1 minute')),
          (time '00:00' + (v_slot_end * interval '1 minute')),
          v_protocol.expiry_minutes,
          case when v_protocol.expiry_minutes is not null
            then v_trigger + (v_protocol.expiry_minutes * interval '1 minute') end,
          case when v_prompts > 1 then v_gap end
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
  v_gap interval;
  v_day timestamp;
  v_start timestamptz;
  v_end timestamptz;
  v_lo timestamptz;
  v_hi timestamptz;
begin
  if ((new.status = 'sent' and old.status is distinct from 'sent') or
      (new.status in ('completed', 'missed') and old.status = 'pending'))
     and old.prompted_at is null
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
      v_gap := new.min_gap_minutes * interval '1 minute';
      loop
        v_day := date_trunc('day', v_local_ts);
        v_start := (v_day + (start_mins * interval '1 minute')) at time zone v_tz;
        v_end := (v_day + (greatest(start_mins, end_mins) * interval '1 minute')) at time zone v_tz;
        v_lo := v_start;
        v_hi := v_end;

        -- Keep the minimum gap to the prompts on either side of this window.
        if v_gap is not null then
          select greatest(v_start, max(trigger_time) + v_gap) into v_lo
          from public.schedules
          where participant_id = new.participant_id and survey_id = new.survey_id
            and status <> 'cancelled'
            and trigger_time <= v_start and trigger_time > v_start - v_gap;

          select least(v_end, min(trigger_time) - v_gap) into v_hi
          from public.schedules
          where participant_id = new.participant_id and survey_id = new.survey_id
            and status <> 'cancelled'
            and trigger_time >= v_end and trigger_time < v_end + v_gap;

          -- Window too narrow for both gaps: stay inside the window.
          v_lo := least(v_lo, v_end);
          v_hi := greatest(v_hi, v_lo);
        end if;

        random_mins := floor(random() * (floor(extract(epoch from (v_hi - v_lo)) / 60) + 1))::int;
        next_trigger := v_lo + (random_mins * interval '1 minute');
        exit when next_trigger > current_timestamp;
        v_local_ts := v_local_ts + v_step;
      end loop;
    end if;

    if new.recurrence_end is not null and next_trigger > new.recurrence_end then
      return new;
    end if;

    insert into public.schedules (
      participant_id, survey_id, trigger_time, status,
      recurrence, recurrence_end, window_start, window_end,
      expiry_minutes, expires_at, min_gap_minutes
    ) values (
      new.participant_id, new.survey_id, next_trigger, 'pending',
      new.recurrence, new.recurrence_end, new.window_start, new.window_end,
      new.expiry_minutes,
      case when new.expiry_minutes is not null
        then next_trigger + (new.expiry_minutes * interval '1 minute') end,
      new.min_gap_minutes
    )
    on conflict do nothing;
  end if;
  return new;
end;
$$;
