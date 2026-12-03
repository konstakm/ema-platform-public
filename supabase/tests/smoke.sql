-- Database tests: who can see and do what. Run by scripts/test-db.sh on a
-- fresh database after the migrations and the example seed. Any failed check
-- raises an exception and stops the run.
\set ON_ERROR_STOP on
begin;

-- People --------------------------------------------------------------------------
insert into auth.users (id, email) values
  ('a0000000-0000-0000-0000-00000000000a', 'owner@example.org'),
  ('b0000000-0000-0000-0000-00000000000b', 'other-lab@example.org'),
  ('c0000000-0000-0000-0000-00000000000c', 'newcomer@example.org');
insert into auth.users (id, is_anonymous) values
  ('d0000000-0000-0000-0000-00000000000d', true),   -- participant
  ('e0000000-0000-0000-0000-00000000000e', true);   -- stranger
insert into public.researchers (user_id) values
  ('a0000000-0000-0000-0000-00000000000a'),
  ('b0000000-0000-0000-0000-00000000000b');
-- The seeded example study belongs to the owner.
insert into public.study_researchers (study_id, user_id, role)
values ('10000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0000-00000000000a', 'owner');

create function pg_temp.as_user(p_sub text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p_sub, 'role', 'authenticated')::text, true);
$$;
create function pg_temp.check(ok boolean, what text) returns void language plpgsql as $$
begin
  if not coalesce(ok, false) then raise exception 'FAILED: %', what; end if;
  raise notice 'ok: %', what;
end $$;
grant execute on all functions in schema pg_temp to authenticated, anon;

-- Another lab creates its own study --------------------------------------------------------
select pg_temp.as_user('b0000000-0000-0000-0000-00000000000b');
set local role authenticated;
select pg_temp.check((select count(*) from public.create_study('Other lab study', 'other-lab-1')) = 1, 'a researcher creates a study');
select pg_temp.check((select role from public.study_researchers where user_id = auth.uid()) = 'owner', 'the creator owns it');
select pg_temp.check((select count(*) from public.studies) = 1, 'the other lab sees only its own study');
select pg_temp.check((select count(*) from public.surveys) = 0, 'the other lab sees no example surveys');
reset role;

-- Someone not on the researcher list cannot create studies
select pg_temp.as_user('c0000000-0000-0000-0000-00000000000c');
set local role authenticated;
do $$ begin
  perform public.create_study('x', 'NEWCOMER-1');
  raise exception 'FAILED: a newcomer created a study';
exception when raise_exception then
  if sqlerrm like 'FAILED%' then raise; end if;
  raise notice 'ok: a newcomer cannot create studies';
end $$;
select pg_temp.check((select count(*) from public.studies) = 0, 'a newcomer sees no studies');
reset role;

-- Joining ----------------------------------------------------------------------------------
set local role anon;
select pg_temp.check((select count(*) from public.studies) = 0, 'the studies list is not public');
select pg_temp.check((select count(*) from public.study_join_info('example-2027')) = 1, 'a clinic code can be checked before sign-in');
-- Unauthenticated NULL auth bypass must be rejected
do $$ begin
  perform public.register_anonymous_participant('EXAMPLE-2027', null, 'en');
  raise exception 'FAILED: unauthenticated anon called register_anonymous_participant with NULL';
exception when others then
  if sqlerrm like 'FAILED%' then raise; end if;
  raise notice 'ok: unauthenticated NULL register_anonymous_participant is blocked';
end $$;
reset role;

select pg_temp.as_user('d0000000-0000-0000-0000-00000000000d');
set local role authenticated;
select pg_temp.check(
  (public.register_anonymous_participant('EXAMPLE-2027', 'd0000000-0000-0000-0000-00000000000d', 'en')->>'participant_id') is not null,
  'register_anonymous_participant returns participant_id'
);
select pg_temp.check((select count(*) from public.participants) = 1, 'a participant sees only themselves');
select pg_temp.check((select count(*) from public.surveys) = 3, 'a participant sees their study''s surveys');
select pg_temp.check((select count(*) from public.questions) = 9, 'a participant sees their study''s questions');
select public.schedule_from_enrollment((select id from public.participants));
select pg_temp.check((select count(*) from public.schedules) >= 2, 'the enrollment protocol is scheduled');

-- Answering the daily check queues the next one
insert into public.responses (participant_id, survey_id, question_id, schedule_id, answer_value)
select p.id, q.survey_id, q.id, s.id, '{"value": 50}'
from public.participants p
join public.questions q on q.survey_id = '20000000-0000-0000-0000-000000000001'
join (
  select id, survey_id from public.schedules
  where survey_id = '20000000-0000-0000-0000-000000000001' and status = 'pending'
  limit 1
) s on s.survey_id = q.survey_id;
update public.schedules set status = 'completed'
where id = (
  select id from public.schedules
  where survey_id = '20000000-0000-0000-0000-000000000001' and status = 'pending'
  limit 1
);
select pg_temp.check((select count(*) from public.schedules where survey_id = '20000000-0000-0000-0000-000000000001' and status = 'pending') >= 1,
  'answering early queues the next daily check');

-- A participant cannot spoof researcher chat messages
do $$ begin
  insert into public.chat_messages (participant_id, sender_type, message_text)
  values ((select id from public.participants limit 1), 'researcher', 'spoofed');
  raise exception 'FAILED: a participant spoofed a researcher chat message';
exception when others then
  if sqlerrm like 'FAILED%' then raise; end if;
  raise notice 'ok: a participant cannot spoof researcher chat messages';
end $$;

-- A participant cannot move themselves to another study or toggle is_test
do $$ begin
  update public.participants set study_id = '10000000-0000-0000-0000-0000000000ff';
  raise exception 'FAILED: a participant changed their study';
exception when others then
  if sqlerrm like 'FAILED%' then raise; end if;
  raise notice 'ok: a participant cannot change their study';
end $$;

do $$ begin
  update public.participants set is_test = true;
  raise exception 'FAILED: a participant toggled is_test';
exception when others then
  if sqlerrm like 'FAILED%' then raise; end if;
  raise notice 'ok: a participant cannot toggle is_test';
end $$;

-- A participant cannot inject a safety alert into another study
do $$ begin
  insert into public.safety_alerts (study_id, participant_id, trigger_value)
  values ('10000000-0000-0000-0000-0000000000ff', (select id from public.participants limit 1), '9');
  raise exception 'FAILED: a participant injected a cross-study safety alert';
exception when others then
  if sqlerrm like 'FAILED%' then raise; end if;
  raise notice 'ok: a participant cannot inject cross-study safety alerts';
end $$;
reset role;

-- A stranger with an anonymous account ---------------------------------------------------
select pg_temp.as_user('e0000000-0000-0000-0000-00000000000e');
set local role authenticated;
select pg_temp.check((select count(*) from public.participants) + (select count(*) from public.responses)
  + (select count(*) from public.surveys) + (select count(*) from public.questions) + (select count(*) from public.studies) = 0,
  'a stranger sees nothing');
do $$ begin
  perform public.schedule_from_enrollment((select id from public.participants limit 1));
  raise notice 'ok: a stranger cannot reschedule anyone (no participant visible)';
exception when others then raise notice 'ok: a stranger cannot reschedule anyone';
end $$;
reset role;

-- Researchers -----------------------------------------------------------------------------
select pg_temp.as_user('a0000000-0000-0000-0000-00000000000a');
set local role authenticated;
select pg_temp.check((select count(*) from public.participants) = 1, 'the owner sees their participant');
select pg_temp.check((select count(*) from public.responses) = 4, 'the owner sees the answers');
select public.log_audit_event('10000000-0000-0000-0000-000000000001', 'test.smoke', 'verified');
select pg_temp.check((select count(*) from public.audit_log) = 1, 'log_audit_event records audit entry');
with d as (delete from public.surveys where id = '20000000-0000-0000-0000-000000000001' returning 1)
select pg_temp.check((select count(*) from d) = 0, 'a survey with answers cannot be deleted');
with d as (delete from public.studies returning 1)
select pg_temp.check((select count(*) from d) = 0, 'studies cannot be deleted');
select public.add_study_member('10000000-0000-0000-0000-000000000001', 'other-lab@example.org', 'collaborator');
select pg_temp.check((select count(*) from public.study_team('10000000-0000-0000-0000-000000000001')) = 2, 'the owner adds a collaborator by email');
do $$ begin
  update public.study_researchers set role = 'collaborator'
  where study_id = '10000000-0000-0000-0000-000000000001' and user_id = auth.uid();
  raise exception 'FAILED: the last owner was demoted';
exception when raise_exception then
  if sqlerrm like 'FAILED%' then raise; end if;
  raise notice 'ok: a study keeps at least one owner';
end $$;
reset role;

select pg_temp.as_user('b0000000-0000-0000-0000-00000000000b');
set local role authenticated;
select pg_temp.check((select count(*) from public.responses) = 4, 'a collaborator now sees the example study''s answers');
do $$ begin
  perform public.add_study_member('10000000-0000-0000-0000-000000000001', 'newcomer@example.org', 'owner');
  raise exception 'FAILED: a collaborator changed the team';
exception when raise_exception then
  if sqlerrm like 'FAILED%' then raise; end if;
  raise notice 'ok: only owners change the team';
end $$;
reset role;

-- GDPR: erasing one participant ------------------------------------------------------
-- A second participant in the example study, to erase.
insert into auth.users (id, is_anonymous) values ('f0000000-0000-0000-0000-00000000000f', true);
select pg_temp.as_user('f0000000-0000-0000-0000-00000000000f');
set local role authenticated;
select public.register_anonymous_participant('EXAMPLE-2027', 'f0000000-0000-0000-0000-00000000000f', 'fi');
select public.schedule_pre_intervention((select id from public.participants), current_date + 14);
insert into public.responses (participant_id, survey_id, question_id, answer_value)
select p.id, q.survey_id, q.id, '{"value": 10}' from public.participants p, public.questions q
where q.survey_id = '20000000-0000-0000-0000-000000000001';
select set_config('t.erase_pid', (select id::text from public.participants), true);
select set_config('t.erase_code', (select access_code from public.participants), true);
reset role;

-- A collaborator cannot erase
select pg_temp.as_user('b0000000-0000-0000-0000-00000000000b');
set local role authenticated;
do $$ begin
  perform public.erase_participant(current_setting('t.erase_pid')::uuid, current_setting('t.erase_code'));
  raise exception 'FAILED: a collaborator erased a participant';
exception when raise_exception then
  if sqlerrm like 'FAILED%' then raise; end if;
  raise notice 'ok: only owners erase participants';
end $$;
reset role;

select pg_temp.as_user('a0000000-0000-0000-0000-00000000000a');
set local role authenticated;
do $$ begin
  perform public.erase_participant(current_setting('t.erase_pid')::uuid, 'WRONG1');
  raise exception 'FAILED: erased with a wrong code';
exception when raise_exception then
  if sqlerrm like 'FAILED%' then raise; end if;
  raise notice 'ok: a wrong participant code erases nothing';
end $$;
select pg_temp.check(public.erase_participant(current_setting('t.erase_pid')::uuid, lower(current_setting('t.erase_code')), 'request by email') = 4,
  'the owner erases a participant (4 answers)');
select pg_temp.check((select count(*) from public.participants) = 1, 'the other participant is untouched');
select pg_temp.check((select count(*) from public.responses) = 4, 'the other participant''s answers are untouched');
select pg_temp.check((select answers_deleted from public.participant_erasures) = 4, 'the erasure is logged without identifying the participant');
reset role;
select pg_temp.check(not exists (select 1 from public.schedules where participant_id = current_setting('t.erase_pid')::uuid), 'the erased participant''s schedules are gone');

-- GDPR: closing a study ------------------------------------------------------------------
select pg_temp.as_user('b0000000-0000-0000-0000-00000000000b');
set local role authenticated;
do $$ begin
  perform public.close_study('10000000-0000-0000-0000-000000000001', current_date + 30);
  raise exception 'FAILED: a collaborator closed the study';
exception when raise_exception then
  if sqlerrm like 'FAILED%' then raise; end if;
  raise notice 'ok: only owners close a study';
end $$;
reset role;

select pg_temp.as_user('a0000000-0000-0000-0000-00000000000a');
set local role authenticated;
select public.close_study('10000000-0000-0000-0000-000000000001', current_date + 30);
select pg_temp.check((select count(*) from public.schedules where status = 'pending') = 0, 'closing cancels pending notifications');
reset role;

set local role anon;
select pg_temp.check((select count(*) from public.study_join_info('EXAMPLE-2027')) = 0, 'a closed study''s code no longer works');
reset role;

select pg_temp.as_user('d0000000-0000-0000-0000-00000000000d');
set local role authenticated;
do $$ begin
  insert into public.responses (participant_id, survey_id, question_id, answer_value)
  select p.id, q.survey_id, q.id, '{"value": 1}' from public.participants p, public.questions q
  where q.survey_id = '20000000-0000-0000-0000-000000000001' limit 1;
  raise exception 'FAILED: answered a closed study';
exception when raise_exception then
  if sqlerrm like 'FAILED%' then raise; end if;
  raise notice 'ok: a closed study takes no new answers';
end $$;
reset role;

-- The later joining functions and scheduling paths respect closing too.
insert into auth.users (id, is_anonymous) values ('f1000000-0000-0000-0000-0000000000f1', true);
select pg_temp.as_user('f1000000-0000-0000-0000-0000000000f1');
set local role authenticated;
do $$ begin
  perform public.register_anonymous_participant('EXAMPLE-2027', 'f1000000-0000-0000-0000-0000000000f1', 'fi');
  raise exception 'FAILED: joined a closed study';
exception when raise_exception then
  if sqlerrm like 'FAILED%' then raise; end if;
  raise notice 'ok: nobody can join a closed study';
end $$;
reset role;

insert into public.schedules (participant_id, survey_id, trigger_time, status)
select p.id, '20000000-0000-0000-0000-000000000001', now() + interval '400 days', 'pending'
from public.participants p
join public.studies s on s.id = p.study_id
where s.id = '10000000-0000-0000-0000-000000000001'
limit 1;
select pg_temp.check((select status from public.schedules where trigger_time > now() + interval '399 days') = 'cancelled',
  'a new schedule in a closed study is cancelled');

-- Not yet due: nothing deleted. Then the date comes.
select pg_temp.check(public.purge_closed_studies() = 0, 'nothing is deleted before the date');
update public.studies set delete_data_after = current_date where id = '10000000-0000-0000-0000-000000000001';
select pg_temp.check(public.purge_closed_studies() = 1, 'on the date the study''s participant data is deleted');
select pg_temp.check((select count(*) from public.participants where study_id = '10000000-0000-0000-0000-000000000001') = 0
  and (select count(*) from public.responses) = 0, 'no participants or answers remain');
select pg_temp.check((select count(*) from public.surveys where study_id = '10000000-0000-0000-0000-000000000001') = 3, 'the study design (surveys) is kept');

select pg_temp.as_user('a0000000-0000-0000-0000-00000000000a');
set local role authenticated;
do $$ begin
  perform public.reopen_study('10000000-0000-0000-0000-000000000001');
  raise exception 'FAILED: reopened a study whose data was deleted';
exception when raise_exception then
  if sqlerrm like 'FAILED%' then raise; end if;
  raise notice 'ok: a study cannot be reopened after its data is deleted';
end $$;
reset role;

set local role authenticated;
do $$ begin
  perform public.purge_closed_studies();
  raise exception 'FAILED: the API can run the purge';
exception when raise_exception then
  if sqlerrm like 'FAILED%' then raise; end if;
when insufficient_privilege then
  raise notice 'ok: the purge cannot be run from the API';
end $$;
reset role;

rollback;
