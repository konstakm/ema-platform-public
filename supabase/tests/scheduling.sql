-- Database tests: recurring prompts. Run by scripts/test-db.sh after smoke.sql.
\set ON_ERROR_STOP on
begin;
select set_config('request.jwt.claims', '{}', true);

create or replace function pg_temp.check(ok boolean, what text) returns void language plpgsql as $$
begin
  if not coalesce(ok, false) then raise exception 'FAILED: %', what; end if;
  raise notice 'ok: %', what;
end $$;

insert into public.studies (id, name, clinic_code)
values ('90000000-0000-0000-0000-000000000001', 'Scheduling tests', 'SCHED-TEST');
insert into public.surveys (id, study_id, title)
select ('91000000-0000-0000-0000-00000000000' || n)::uuid, '90000000-0000-0000-0000-000000000001', 'Survey ' || n
from generate_series(1, 6) n;
insert into public.participants (id, study_id, access_code, timezone)
values ('92000000-0000-0000-0000-000000000001', '90000000-0000-0000-0000-000000000001', 'SCHED1', 'Europe/Helsinki');

create function pg_temp.pending(p_survey int) returns bigint language sql as $$
  select count(*) from public.schedules
  where survey_id = ('91000000-0000-0000-0000-00000000000' || p_survey)::uuid
    and status = 'pending' and trigger_time > now();
$$;
create function pg_temp.due(p_survey int, p_recurrence text) returns uuid language sql as $$
  insert into public.schedules (participant_id, survey_id, trigger_time, status, recurrence)
  values ('92000000-0000-0000-0000-000000000001',
          ('91000000-0000-0000-0000-00000000000' || p_survey)::uuid,
          now() - interval '2 hours', 'pending', p_recurrence)
  returning id;
$$;

-- A prompt that expires before it was ever sent must not end the chain ---------
select pg_temp.due(1, 'daily');
update public.schedules set status = 'missed'
where survey_id = '91000000-0000-0000-0000-000000000001' and status = 'pending';
select pg_temp.check(pg_temp.pending(1) = 1, 'a prompt missed before sending still queues the next one');

-- A released retry that ends up missed queues nothing extra --------------------
select pg_temp.due(2, 'daily');
update public.schedules set status = 'sent', prompted_at = now()
where survey_id = '91000000-0000-0000-0000-000000000002' and status = 'pending' and trigger_time <= now();
update public.schedules set status = 'pending'
where survey_id = '91000000-0000-0000-0000-000000000002' and status = 'sent';
update public.schedules set status = 'missed'
where survey_id = '91000000-0000-0000-0000-000000000002' and status = 'pending' and trigger_time <= now();
select pg_temp.check(pg_temp.pending(2) = 1, 'a retried prompt queues the next one only once');

-- Cancelling and one-off prompts queue nothing --------------------------------
select pg_temp.due(3, 'daily');
update public.schedules set status = 'cancelled'
where survey_id = '91000000-0000-0000-0000-000000000003';
select pg_temp.check(pg_temp.pending(3) = 0, 'a cancelled prompt does not recur');
select pg_temp.due(4, 'none');
update public.schedules set status = 'missed'
where survey_id = '91000000-0000-0000-0000-000000000004';
select pg_temp.check(pg_temp.pending(4) = 0, 'a missed one-off prompt does not recur');

-- Minimum gap holds on every day, not only the first ---------------------------
insert into public.study_protocols
  (study_id, survey_id, phase, offset_days, window_start, window_end, recurrence, prompts_per_day, min_gap_minutes)
values ('90000000-0000-0000-0000-000000000001', '91000000-0000-0000-0000-000000000005',
        'enrollment', 1, '09:00', '21:00', 'daily', 3, 90);

do $$
declare
  v_id uuid;
  v_auth uuid;
  r record;
  i int;
begin
  for i in 1..150 loop
    v_id := gen_random_uuid();
    v_auth := gen_random_uuid();
    insert into auth.users (id, is_anonymous) values (v_auth, true);
    insert into public.participants (id, study_id, access_code, timezone, auth_id)
    values (v_id, '90000000-0000-0000-0000-000000000001', 'G' || lpad(i::text, 5, '0'), 'Europe/Helsinki', v_auth);
    perform set_config('request.jwt.claims', json_build_object('sub', v_auth)::text, true);
    perform public.schedule_from_enrollment(v_id);
    perform set_config('request.jwt.claims', '{}', true);
    -- Walk the chains forward: send and answer the oldest unsent prompt.
    for r in 1..18 loop
      update public.schedules set status = 'sent', prompted_at = now()
      where id = (select id from public.schedules
                  where participant_id = v_id and status = 'pending'
                  order by trigger_time limit 1);
      update public.schedules set status = 'completed'
      where participant_id = v_id and status = 'sent';
    end loop;
  end loop;
end $$;

create temp view gaps as
select participant_id,
       (trigger_time at time zone 'Europe/Helsinki')::date as day,
       trigger_time - lag(trigger_time) over (
         partition by participant_id, (trigger_time at time zone 'Europe/Helsinki')::date
         order by trigger_time) as gap,
       (trigger_time at time zone 'Europe/Helsinki')::time as local_time
from public.schedules
where survey_id = '91000000-0000-0000-0000-000000000005';

select pg_temp.check((select count(*) from gaps where gap is not null) > 1000, 'several days of prompts were generated');
select pg_temp.check((select count(*) from gaps where gap < interval '90 minutes') = 0,
  'prompts on the same day are at least 90 minutes apart');
select pg_temp.check((select count(*) from gaps where local_time < '09:00' or local_time > '21:00') = 0,
  'prompts stay inside the sampling window');
select pg_temp.check(
  (select count(*) from (select 1 from public.schedules
     where survey_id = '91000000-0000-0000-0000-000000000005'
     group by participant_id, (trigger_time at time zone 'Europe/Helsinki')::date
     having count(*) > 3) x) = 0,
  'no day gets more than three prompts');
select pg_temp.check(
  (select count(distinct (window_start, window_end)) from public.schedules
    where survey_id = '91000000-0000-0000-0000-000000000005') = 3,
  'every participant keeps the same three strata on every day');

-- The gap also holds against a later prompt that was queued first --------------
do $$
declare
  v_day date := (now() at time zone 'Europe/Helsinki')::date;
  v_id uuid;
  v_bad int := 0;
  i int;
begin
  for i in 1..100 loop
    delete from public.schedules where survey_id = '91000000-0000-0000-0000-000000000006';
    insert into public.schedules (participant_id, survey_id, trigger_time, status)
    values ('92000000-0000-0000-0000-000000000001', '91000000-0000-0000-0000-000000000006',
            ((v_day + 2 + time '13:05') at time zone 'Europe/Helsinki'), 'pending');
    insert into public.schedules (participant_id, survey_id, trigger_time, status,
                                  recurrence, window_start, window_end, min_gap_minutes)
    values ('92000000-0000-0000-0000-000000000001', '91000000-0000-0000-0000-000000000006',
            ((v_day + 1 + time '10:00') at time zone 'Europe/Helsinki'), 'pending',
            'daily', '09:00', '13:00', 90)
    returning id into v_id;
    update public.schedules set status = 'sent' where id = v_id;
    select v_bad + count(*) into v_bad from public.schedules
    where survey_id = '91000000-0000-0000-0000-000000000006'
      and recurrence = 'daily' and status = 'pending'
      and (trigger_time at time zone 'Europe/Helsinki') > (v_day + 2 + time '11:35');
  end loop;
  perform pg_temp.check(v_bad = 0, 'a prompt keeps its distance from the next one on that day');
end $$;

-- Archiving can be undone, so it keeps the schedule; withdrawing cancels it.
do $$
declare
  v_before bigint := (select count(*) from public.schedules
                      where participant_id = '92000000-0000-0000-0000-000000000001' and status = 'pending');
begin
  perform pg_temp.check(v_before > 0, 'the test participant has pending sends');
  update public.participants set status = 'archived' where id = '92000000-0000-0000-0000-000000000001';
  perform pg_temp.check((select count(*) from public.schedules
                         where participant_id = '92000000-0000-0000-0000-000000000001' and status = 'pending') = v_before,
    'archiving keeps pending sends');
  update public.participants set status = 'withdrawn' where id = '92000000-0000-0000-0000-000000000001';
  perform pg_temp.check(not exists (select 1 from public.schedules
                         where participant_id = '92000000-0000-0000-0000-000000000001' and status = 'pending'),
    'withdrawing cancels every pending send');
end $$;

rollback;
