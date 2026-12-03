-- 11. Recurrence: create the next occurrence only once per schedule ------------
-- push-scheduler releases a schedule back to 'pending' when delivery fails so the
-- next cron run retries it. prompted_at stays set on release, and the guard below
-- stops the retry (pending -> sent again) from inserting a second next occurrence.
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
