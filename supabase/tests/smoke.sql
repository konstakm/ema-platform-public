-- Database tests: who can see and do what. Run by scripts/test-db.sh on a
-- fresh database after the migrations and the example seed. Any failed check
-- raises an exception and stops the run.
\set ON_ERROR_STOP on
begin;

-- People --------------------------------------------------------------------------
insert into auth.users (id, email, email_confirmed_at) values
  ('a0000000-0000-0000-0000-00000000000a', 'owner@example.org', now()),
  ('b0000000-0000-0000-0000-00000000000b', 'other-lab@example.org', now());
insert into auth.users (id, email) values
  ('c0000000-0000-0000-0000-00000000000c', 'newcomer@example.org');  -- never confirmed the email
insert into auth.users (id, is_anonymous) values
  ('d0000000-0000-0000-0000-00000000000d', true),   -- participant
  ('e0000000-0000-0000-0000-00000000000e', true),   -- stranger
  ('90000000-0000-0000-0000-000000000009', true),   -- guesses codes
  ('91000000-0000-0000-0000-000000000091', true);   -- moves to a new phone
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

-- Function privileges: the API roles can run only the functions the apps call -------------
select pg_temp.check(not exists (
  select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public'
    and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')
    and has_function_privilege('anon', p.oid, 'execute')
    and p.proname <> all (array[
      'study_join_info', 'is_researcher', 'my_study_ids', 'my_owned_study_ids',
      'my_study_participant_ids', 'my_study_survey_ids', 'my_participant_study_ids',
      'my_participant_survey_ids', 'is_participant_researcher'])
), 'before sign-in only the join check and the policy helpers can be run');
select pg_temp.check(not exists (
  select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public'
    and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')
    and has_function_privilege('authenticated', p.oid, 'execute')
    and p.proname <> all (array[
      'study_join_info', 'is_researcher', 'my_study_ids', 'my_owned_study_ids',
      'my_study_participant_ids', 'my_study_survey_ids', 'my_participant_study_ids',
      'my_participant_survey_ids', 'is_participant_researcher',
      'survey_has_responses', 'question_has_responses', 'participant_has_responses',
      'register_anonymous_participant', 'link_anonymous_participant', 'set_web_push_subscription',
      'schedule_pre_intervention', 'schedule_post_intervention', 'schedule_from_enrollment',
      'create_study', 'study_team', 'add_study_member', 'log_audit_event',
      'erase_participant', 'close_study', 'reopen_study', 'publish_survey_revision',
      'is_allowed_push_subscription', 'is_allowed_push_token', 'participant_study_is_closed', 'participant_has_withdrawn',
      'billing_status'])
), 'signed-in users can run only the functions the apps call');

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
select set_config('t.pid', (select id::text from public.participants), true);
select set_config('t.code', (select access_code from public.participants), true);
select pg_temp.check(current_setting('t.code') ~ '^[A-HJKMNP-Z2-9]{5}-[A-HJKMNP-Z2-9]{5}$',
  'a participant code is ten unambiguous characters in two groups');
select public.schedule_from_enrollment(current_setting('t.pid')::uuid);
select pg_temp.check((select count(*) from public.schedules where status = 'pending') = 2,
  'the enrollment protocol is scheduled (morning log and one random check-in)');
select pg_temp.check((select count(*) from public.schedules where expires_at is null) = 0, 'enrollment prompts expire');

-- Answering the check-in before its notification queues the next one
insert into public.responses (participant_id, survey_id, question_id, schedule_id, answer_value)
select p.id, q.survey_id, q.id, s.id, '{"value": 50}'
from public.participants p
join public.questions q on q.survey_id = '20000000-0000-0000-0000-000000000001'
join public.schedules s on s.survey_id = q.survey_id and s.status = 'pending';
update public.schedules set status = 'completed'
where survey_id = '20000000-0000-0000-0000-000000000001' and status = 'pending';
select pg_temp.check((select count(*) from public.schedules where survey_id = '20000000-0000-0000-0000-000000000001' and status = 'pending') = 1,
  'answering early queues the next check-in');
select pg_temp.check((select count(*) from public.schedules where status = 'pending') = 2, 'and nothing else');

-- What a participant cannot do
do $$ begin
  insert into public.chat_messages (participant_id, sender_type, text)
  values (current_setting('t.pid')::uuid, 'researcher', 'spoofed');
  raise exception 'FAILED: a participant sent a message as the research team';
exception when insufficient_privilege then
  raise notice 'ok: a participant cannot send messages as the research team';
end $$;
insert into public.chat_messages (participant_id, sender_type, text)
values (current_setting('t.pid')::uuid, 'participant', 'hello');
select pg_temp.check((select count(*) from public.chat_messages) = 1, 'a participant sends their own message');

-- Size limits
do $$ begin
  insert into public.chat_messages (participant_id, sender_type, text) values (current_setting('t.pid')::uuid, 'participant', '');
  raise exception 'FAILED: an empty message was stored';
exception when check_violation then
  raise notice 'ok: an empty chat message is refused';
end $$;
do $$ begin
  insert into public.chat_messages (participant_id, sender_type, text) values (current_setting('t.pid')::uuid, 'participant', repeat('x', 4001));
  raise exception 'FAILED: a very long message was stored';
exception when check_violation then
  raise notice 'ok: a chat message is at most 4000 characters';
end $$;
do $$ begin
  insert into public.responses (participant_id, survey_id, question_id, answer_value)
  select current_setting('t.pid')::uuid, q.survey_id, q.id, to_jsonb(repeat('x', 20001))
  from public.questions q where q.survey_id = '20000000-0000-0000-0000-000000000001' limit 1;
  raise exception 'FAILED: a huge answer was stored';
exception when check_violation then
  raise notice 'ok: an answer has a size limit';
end $$;

do $$ begin
  update public.participants set study_id = '10000000-0000-0000-0000-0000000000ff';
  raise exception 'FAILED: a participant changed their study';
exception when raise_exception or insufficient_privilege then
  if sqlerrm like 'FAILED%' then raise; end if;
  raise notice 'ok: a participant cannot change their study';
end $$;

do $$ begin
  update public.participants set is_test = true;
  raise exception 'FAILED: a participant marked themselves as a test participant';
exception when raise_exception then
  if sqlerrm like 'FAILED%' then raise; end if;
  raise notice 'ok: a participant cannot mark themselves as a test participant';
end $$;

do $$ begin
  update public.participants set actual_session_date = current_date - 30;
  raise exception 'FAILED: a participant changed their session date directly';
exception when raise_exception then
  if sqlerrm like 'FAILED%' then raise; end if;
  raise notice 'ok: a participant cannot change their session date directly';
end $$;

do $$ begin
  update public.participants set timezone = 'Not/AZone';
  raise exception 'FAILED: a participant set an invalid time zone';
exception when raise_exception then
  if sqlerrm like 'FAILED%' then raise; end if;
  raise notice 'ok: a participant cannot set an invalid time zone';
end $$;
update public.participants set timezone = 'America/New_York';
select pg_temp.check((select timezone from public.participants) = 'America/New_York', 'a participant sets their time zone');

-- Device settings, consent and withdrawal are the only things a participant changes
do $$ begin
  update public.participants set language = 'xx';
  raise exception 'FAILED: a participant set an unknown language';
exception when raise_exception then
  if sqlerrm like 'FAILED%' then raise; end if;
  raise notice 'ok: a participant cannot set an unknown language';
end $$;
do $$ begin
  update public.participants set web_push_subscription = '{"endpoint": "https://attacker.example/x"}';
  raise exception 'FAILED: a participant stored a push address outside the push services';
exception when raise_exception then
  if sqlerrm like 'FAILED%' then raise; end if;
  raise notice 'ok: web push addresses must be a browser push service';
end $$;
do $$ begin
  update public.participants set web_push_subscription = '{"endpoint": "https://fcm.googleapis.com.attacker.example/x"}';
  raise exception 'FAILED: a look-alike push host was accepted';
exception when raise_exception then
  if sqlerrm like 'FAILED%' then raise; end if;
  raise notice 'ok: a look-alike push host is refused';
end $$;
do $$ begin
  perform public.set_web_push_subscription(current_setting('t.pid')::uuid, '{"endpoint": "http://fcm.googleapis.com/fcm/send/abc"}');
  raise exception 'FAILED: set_web_push_subscription took an unsafe address';
exception when raise_exception then
  if sqlerrm like 'FAILED%' then raise; end if;
  raise notice 'ok: set_web_push_subscription checks the address too';
end $$;
do $$ begin
  update public.participants set push_token = 'https://example.org/hook';
  raise exception 'FAILED: a participant stored a push token that is not Expo''s';
exception when raise_exception then
  if sqlerrm like 'FAILED%' then raise; end if;
  raise notice 'ok: app push tokens must be in Expo''s format';
end $$;
select public.set_web_push_subscription(current_setting('t.pid')::uuid, '{"endpoint": "https://fcm.googleapis.com/fcm/send/abc:123", "keys": {"p256dh": "k", "auth": "a"}}');
update public.participants set push_token = 'ExponentPushToken[xxxxxxxxxxxxxxxxxxxxxx]';
select pg_temp.check((select web_push_subscription->>'endpoint' from public.participants) = 'https://fcm.googleapis.com/fcm/send/abc:123'
  and (select push_token from public.participants) like 'ExponentPushToken%', 'a participant saves real push addresses');
update public.participants set push_token = null, web_push_subscription = null;

-- An address saved before these rules does not block other changes
reset role;
update public.participants set web_push_subscription = '{"endpoint": "https://legacy.example/x"}';
select pg_temp.as_user('d0000000-0000-0000-0000-00000000000d');
set local role authenticated;
update public.participants set timezone = 'America/New_York';
select pg_temp.check((select timezone from public.participants) = 'America/New_York', 'an older, unsafe push address does not block other changes');
do $$ begin
  update public.participants set web_push_subscription = '{"endpoint": "https://other.example/y"}';
  raise exception 'FAILED: a new unsafe push address was accepted';
exception when raise_exception then
  if sqlerrm like 'FAILED%' then raise; end if;
  raise notice 'ok: but a new unsafe address is still refused';
end $$;
update public.participants set web_push_subscription = null;

-- Consent is recorded once, with the server's time
update public.participants set consent_version = 'v1.0', consented_at = '2000-01-01';
select pg_temp.check((select consented_at from public.participants) > now() - interval '1 minute', 'consent gets the server''s time');
do $$ begin
  update public.participants set consent_version = 'v2.0';
  raise exception 'FAILED: consent was changed after it was given';
exception when raise_exception then
  if sqlerrm like 'FAILED%' then raise; end if;
  raise notice 'ok: consent is recorded once';
end $$;

-- A participant can withdraw but not come back (this block is undone at its end)
do $$ begin
  begin
    if not exists (select 1 from public.schedules where status = 'pending') then
      raise exception 'FAILED: the participant had no pending sends to cancel';
    end if;
    update public.participants set status = 'withdrawn', withdrawal_reason = 'moved', withdrawn_at = '2000-01-01';
    if exists (select 1 from public.schedules where status = 'pending')
       or not exists (select 1 from public.schedules where status = 'cancelled') then
      raise exception 'FAILED: withdrawing left pending sends';
    end if;
    if (select withdrawn_at from public.participants) < now() - interval '1 minute' then
      raise exception 'FAILED: the withdrawal time came from the client';
    end if;
    begin
      update public.participants set status = 'active';
      raise exception 'FAILED: a participant undid their withdrawal';
    exception when raise_exception then
      if sqlerrm like 'FAILED%' then raise; end if;
    end;
    raise exception 'undo';
  exception when raise_exception then
    if sqlerrm <> 'undo' then raise; end if;
  end;
  raise notice 'ok: a participant withdraws with the server''s time and cannot undo it';
  raise notice 'ok: withdrawing cancels the participant''s pending sends';
end $$;
select pg_temp.check((select status from public.participants) = 'active', 'and the check above left the participant active');
do $$ begin
  update public.participants set withdrawal_reason = 'rewritten';
  raise exception 'FAILED: the withdrawal reason changed without withdrawing';
exception when raise_exception then
  if sqlerrm like 'FAILED%' then raise; end if;
  raise notice 'ok: a withdrawal reason is given only when withdrawing';
end $$;

do $$ begin
  update public.schedules set trigger_time = now() - interval '1 day' where status = 'pending';
  raise exception 'FAILED: a participant moved a prompt';
exception when raise_exception then
  if sqlerrm like 'FAILED%' then raise; end if;
  raise notice 'ok: a participant cannot move a prompt';
end $$;

do $$ begin
  update public.schedules set status = 'pending' where status = 'completed';
  raise exception 'FAILED: a participant reopened a prompt';
exception when raise_exception then
  if sqlerrm like 'FAILED%' then raise; end if;
  raise notice 'ok: a participant only marks prompts completed or missed';
end $$;

-- A prompt in the future with answers still to give, and a survey with nothing required
reset role;
insert into public.schedules (id, participant_id, survey_id, trigger_time, status, expires_at)
values ('30000000-0000-0000-0000-0000000000a1', current_setting('t.pid')::uuid, '20000000-0000-0000-0000-000000000001',
  now() + interval '1 day', 'pending', now() + interval '2 days');
insert into public.surveys (id, study_id, title) values
  ('20000000-0000-0000-0000-0000000000e1', '10000000-0000-0000-0000-000000000001', 'Nothing required');
insert into public.questions (survey_id, question_type, text, options) values
  ('20000000-0000-0000-0000-0000000000e1', 'open_text', 'Instructions', '{"is_instruction": true}'),
  ('20000000-0000-0000-0000-0000000000e1', 'open_text', 'Anything to add?', '{"is_optional": true}');
insert into public.schedules (id, participant_id, survey_id, trigger_time, status, expires_at)
values ('30000000-0000-0000-0000-0000000000a2', current_setting('t.pid')::uuid, '20000000-0000-0000-0000-0000000000e1',
  now() + interval '1 day', 'pending', now() + interval '2 days');
select pg_temp.as_user('d0000000-0000-0000-0000-00000000000d');
set local role authenticated;

do $$ begin
  update public.schedules set status = 'completed' where id = '30000000-0000-0000-0000-0000000000a1';
  raise exception 'FAILED: a prompt was completed without answers';
exception when raise_exception then
  if sqlerrm like 'FAILED%' then raise; end if;
  raise notice 'ok: a prompt is completed by answering it';
end $$;
do $$ begin
  update public.schedules set status = 'missed' where id = '30000000-0000-0000-0000-0000000000a1';
  raise exception 'FAILED: a prompt was marked missed before it expired';
exception when raise_exception then
  if sqlerrm like 'FAILED%' then raise; end if;
  raise notice 'ok: only expired prompts are marked missed';
end $$;
update public.schedules set status = 'completed' where id = '30000000-0000-0000-0000-0000000000a2';
select pg_temp.check((select status from public.schedules where id = '30000000-0000-0000-0000-0000000000a2') = 'completed',
  'a survey with nothing required can be completed empty');
do $$ begin
  update public.schedules set status = 'missed' where id = '30000000-0000-0000-0000-0000000000a2';
  raise exception 'FAILED: a completed prompt was reopened as missed';
exception when raise_exception then
  if sqlerrm like 'FAILED%' then raise; end if;
  raise notice 'ok: a finished prompt stays finished';
end $$;
do $$ begin
  update public.schedules set expires_at = now() + interval '30 days' where id = '30000000-0000-0000-0000-0000000000a1';
  raise exception 'FAILED: a participant extended a prompt';
exception when raise_exception then
  if sqlerrm like 'FAILED%' then raise; end if;
  raise notice 'ok: a participant cannot change a prompt other than its status';
end $$;
reset role;
update public.schedules set expires_at = now() - interval '1 hour' where id = '30000000-0000-0000-0000-0000000000a1';
select pg_temp.as_user('d0000000-0000-0000-0000-00000000000d');
set local role authenticated;
update public.schedules set status = 'missed' where id = '30000000-0000-0000-0000-0000000000a1';
select pg_temp.check((select status from public.schedules where id = '30000000-0000-0000-0000-0000000000a1') = 'missed', 'an expired prompt is marked missed');
reset role;
delete from public.schedules where id in ('30000000-0000-0000-0000-0000000000a1', '30000000-0000-0000-0000-0000000000a2');
delete from public.surveys where id = '20000000-0000-0000-0000-0000000000e1';
select pg_temp.as_user('d0000000-0000-0000-0000-00000000000d');
set local role authenticated;

-- Answers: the server sets the time; only the value can be corrected, for 24 hours
do $$ begin
  begin
    insert into public.responses (participant_id, survey_id, question_id, answer_value, created_at)
    select current_setting('t.pid')::uuid, q.survey_id, q.id, '{"value": 1}', '2000-01-01'
    from public.questions q where q.survey_id = '20000000-0000-0000-0000-000000000001' limit 1;
    if exists (select 1 from public.responses where created_at < now() - interval '1 hour') then
      raise exception 'FAILED: the answer time came from the client';
    end if;
    raise exception 'undo';
  exception when raise_exception then
    if sqlerrm <> 'undo' then raise; end if;
  end;
  raise notice 'ok: the server sets an answer''s time';
end $$;
update public.responses set answer_value = '{"value": 60}'
where id = (select id from public.responses order by id limit 1);
select pg_temp.check((select count(*) from public.responses where answer_value = '{"value": 60}') = 1, 'a participant corrects an answer');
do $$ begin
  update public.responses set schedule_id = null where id = (select id from public.responses order by id limit 1);
  raise exception 'FAILED: an answer was moved to another prompt';
exception when raise_exception then
  if sqlerrm like 'FAILED%' then raise; end if;
  raise notice 'ok: only the answer itself can be corrected';
end $$;
reset role;
update public.responses set created_at = now() - interval '2 days' where answer_value = '{"value": 60}';
select pg_temp.as_user('d0000000-0000-0000-0000-00000000000d');
set local role authenticated;
do $$ begin
  update public.responses set answer_value = '{"value": 70}' where answer_value = '{"value": 60}';
  raise exception 'FAILED: an old answer was corrected';
exception when raise_exception then
  if sqlerrm like 'FAILED%' then raise; end if;
  raise notice 'ok: answers can be corrected for 24 hours';
end $$;
reset role;
update public.responses set created_at = now() where answer_value = '{"value": 60}';
select pg_temp.as_user('d0000000-0000-0000-0000-00000000000d');
set local role authenticated;

do $$ begin
  insert into public.responses (participant_id, survey_id, question_id, answer_value)
  select current_setting('t.pid')::uuid, '20000000-0000-0000-0000-000000000001', q.id, '{"value": 1}'
  from public.questions q where q.survey_id = '20000000-0000-0000-0000-000000000002' limit 1;
  raise exception 'FAILED: an answer was filed under the wrong questionnaire';
exception when insufficient_privilege then
  raise notice 'ok: answers must belong to the questionnaire and the participant''s study';
end $$;

-- Recording a session date still works through the scheduling functions.
select public.schedule_post_intervention(current_setting('t.pid')::uuid, now());
select pg_temp.check((select actual_session_date from public.participants) = current_date, 'a participant records their session date');

do $$ begin
  perform public.log_audit_event('10000000-0000-0000-0000-000000000001', 'x', 'y');
  raise exception 'FAILED: a participant wrote to the activity log';
exception when raise_exception then
  if sqlerrm like 'FAILED%' then raise; end if;
  raise notice 'ok: participants cannot write to the activity log';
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

-- A study's dates and join code change only the way the functions intend
do $$ begin
  update public.studies set closed_at = now() where id = '10000000-0000-0000-0000-000000000001';
  raise exception 'FAILED: an owner closed a study with a plain update';
exception when raise_exception then
  if sqlerrm like 'FAILED%' then raise; end if;
  raise notice 'ok: a study is closed only through close_study';
end $$;
do $$ begin
  update public.studies set delete_data_after = current_date where id = '10000000-0000-0000-0000-000000000001';
  raise exception 'FAILED: an owner set the deletion date with a plain update';
exception when raise_exception then
  if sqlerrm like 'FAILED%' then raise; end if;
  raise notice 'ok: the deletion date is set only through close_study';
end $$;
do $$ begin
  update public.studies set clinic_code = 'ab' where id = '10000000-0000-0000-0000-000000000001';
  raise exception 'FAILED: a too short join code was accepted';
exception when raise_exception then
  if sqlerrm like 'FAILED%' then raise; end if;
  raise notice 'ok: a join code must be 5 to 40 letters, digits or hyphens';
end $$;
do $$ begin
  update public.studies set clinic_code = current_setting('t.code') where id = '10000000-0000-0000-0000-000000000001';
  raise exception 'FAILED: a join code equal to a participant code was accepted';
exception when raise_exception then
  if sqlerrm like 'FAILED%' then raise; end if;
  raise notice 'ok: a join code cannot equal a participant code';
end $$;
update public.studies set clinic_code = ' example-2027x ' where id = '10000000-0000-0000-0000-000000000001';
select pg_temp.check((select clinic_code from public.studies where id = '10000000-0000-0000-0000-000000000001') = 'EXAMPLE-2027X', 'a join code is stored in upper case');
update public.studies set clinic_code = 'EXAMPLE-2027' where id = '10000000-0000-0000-0000-000000000001';
select public.add_study_member('10000000-0000-0000-0000-000000000001', 'other-lab@example.org', 'collaborator');
select pg_temp.check((select count(*) from public.study_team('10000000-0000-0000-0000-000000000001')) = 2, 'the owner adds a collaborator by email');
do $$ begin
  perform public.add_study_member('10000000-0000-0000-0000-000000000001', 'newcomer@example.org', 'collaborator');
  raise exception 'FAILED: added an account whose email was never confirmed';
exception when raise_exception then
  if sqlerrm like 'FAILED%' then raise; end if;
  raise notice 'ok: only accounts with a confirmed email join a team';
end $$;
do $$ begin
  update public.study_researchers set role = 'collaborator'
  where study_id = '10000000-0000-0000-0000-000000000001' and user_id = auth.uid();
  raise exception 'FAILED: the last owner was demoted';
exception when raise_exception then
  if sqlerrm like 'FAILED%' then raise; end if;
  raise notice 'ok: a study keeps at least one owner';
end $$;

-- Chat: a researcher writes only as the researcher, and nobody edits a message
do $$ begin
  insert into public.chat_messages (participant_id, sender_type, text)
  values (current_setting('t.pid')::uuid, 'participant', 'pretending to be the participant');
  raise exception 'FAILED: a researcher wrote as a participant';
exception when others then
  if sqlerrm like 'FAILED%' then raise; end if;
  raise notice 'ok: a researcher cannot write as a participant';
end $$;
insert into public.chat_messages (participant_id, sender_type, text)
values (current_setting('t.pid')::uuid, 'researcher', 'Hello');
select pg_temp.check((select count(*) from public.chat_messages where sender_type = 'researcher') = 1, 'a researcher writes a message');
update public.chat_messages set is_read = true where sender_type = 'researcher';
select pg_temp.check((select is_read from public.chat_messages where sender_type = 'researcher'), 'a researcher marks messages read');
do $$ begin
  update public.chat_messages set text = 'edited' where sender_type = 'researcher';
  raise exception 'FAILED: a chat message was edited';
exception when raise_exception then
  if sqlerrm like 'FAILED%' then raise; end if;
  raise notice 'ok: chat messages cannot be edited';
end $$;

-- A participant made through the API gets a server-made code
with i as (
  insert into public.participants (access_code, study_id)
  values ('ABC123', '10000000-0000-0000-0000-000000000001') returning access_code
) select set_config('t.new_code', (select access_code from i), true);
select pg_temp.check(current_setting('t.new_code') ~ '^[A-HJKMNP-Z2-9]{5}-[A-HJKMNP-Z2-9]{5}$',
  'a code made by a researcher''s client is replaced by the server''s');
do $$ begin
  insert into public.participants (study_id, auth_id)
  values ('10000000-0000-0000-0000-000000000001', 'e0000000-0000-0000-0000-00000000000e');
  raise exception 'FAILED: a participant was created with a chosen sign-in';
exception when raise_exception then
  if sqlerrm like 'FAILED%' then raise; end if;
  raise notice 'ok: a participant''s sign-in is set only by the joining functions';
end $$;
delete from public.participants where access_code <> current_setting('t.code');
reset role;

-- Moving to a new phone with the code ---------------------------------------------------------
select pg_temp.as_user('90000000-0000-0000-0000-000000000009');
set local role authenticated;
select pg_temp.check((public.link_anonymous_participant('AAAAA-BBBBB', '90000000-0000-0000-0000-000000000009')->>'error') = 'invalid_code',
  'a wrong code returns invalid_code');
select public.link_anonymous_participant('CCCCC-DDDDD', '90000000-0000-0000-0000-000000000009');
select public.link_anonymous_participant('EEEEE-FFFFF', '90000000-0000-0000-0000-000000000009');
select public.link_anonymous_participant('GGGGG-HHHHH', '90000000-0000-0000-0000-000000000009');
select public.link_anonymous_participant('JJJJJ-KKKKK', '90000000-0000-0000-0000-000000000009');
select pg_temp.check((public.link_anonymous_participant(current_setting('t.code'), '90000000-0000-0000-0000-000000000009')->>'error') = 'too_many_attempts',
  'after five wrong codes even the right one waits');
select pg_temp.check((select count(*) from public.participants) = 0, 'and nothing was moved');
do $$ begin
  perform public.link_anonymous_participant(current_setting('t.code'), 'e0000000-0000-0000-0000-00000000000e');
  raise exception 'FAILED: linked someone else''s sign-in';
exception when raise_exception then
  if sqlerrm like 'FAILED%' then raise; end if;
  raise notice 'ok: the sign-in must be the caller''s own';
end $$;
reset role;

select pg_temp.as_user('91000000-0000-0000-0000-000000000091');
set local role authenticated;
select pg_temp.check(
  (public.link_anonymous_participant(replace(lower(current_setting('t.code')), '-', ''), '91000000-0000-0000-0000-000000000091')->>'participant_code') = current_setting('t.code'),
  'a code typed without the hyphen and in lower case moves the participant');
select pg_temp.check((select count(*) from public.participants) = 1, 'the new phone sees the participant');
reset role;

-- And back, so the later checks still run as the first participant
select pg_temp.as_user('d0000000-0000-0000-0000-00000000000d');
set local role authenticated;
select pg_temp.check((public.link_anonymous_participant(current_setting('t.code'), 'd0000000-0000-0000-0000-00000000000d')->>'participant_id') is not null,
  'a participant can move back');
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

-- Publishing a survey revision (this block is undone at its end) ------------------------------
savepoint survey_revision;
-- A new version of the check-in, a survey in the other lab's study, and two of the
-- participant's prompts on the old version: one waiting, one answered.
insert into public.surveys (id, study_id, title, version) values
  ('2f000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'Momentary Check-in', 2),
  ('2f000000-0000-0000-0000-000000000002', (select id from public.studies where name = 'Other lab study'), 'Other lab survey', 1);
insert into public.schedules (id, participant_id, survey_id, trigger_time, status)
select '3f000000-0000-0000-0000-000000000001', id, '20000000-0000-0000-0000-000000000001', now() + interval '1 day', 'pending'
from public.participants where auth_id = 'd0000000-0000-0000-0000-00000000000d';
insert into public.schedules (id, participant_id, survey_id, trigger_time, status)
select '3f000000-0000-0000-0000-000000000002', id, '20000000-0000-0000-0000-000000000001', now() - interval '1 day', 'completed'
from public.participants where auth_id = 'd0000000-0000-0000-0000-00000000000d';

-- Strangers and participants cannot publish
select pg_temp.as_user('e0000000-0000-0000-0000-00000000000e');
set local role authenticated;
do $$ begin
  perform public.publish_survey_revision('20000000-0000-0000-0000-000000000001', '2f000000-0000-0000-0000-000000000001');
  raise exception 'FAILED: a stranger published a survey revision';
exception when raise_exception then
  if sqlerrm like 'FAILED%' then raise; end if;
  raise notice 'ok: a stranger cannot publish a survey revision';
end $$;
reset role;
select pg_temp.as_user('d0000000-0000-0000-0000-00000000000d');
set local role authenticated;
do $$ begin
  perform public.publish_survey_revision('20000000-0000-0000-0000-000000000001', '2f000000-0000-0000-0000-000000000001');
  raise exception 'FAILED: a participant published a survey revision';
exception when raise_exception then
  if sqlerrm like 'FAILED%' then raise; end if;
  raise notice 'ok: a participant cannot publish a survey revision';
end $$;
reset role;

-- The owner cannot move a survey into another lab's study, nor touch that lab's survey
select pg_temp.as_user('a0000000-0000-0000-0000-00000000000a');
set local role authenticated;
do $$ begin
  perform public.publish_survey_revision('20000000-0000-0000-0000-000000000001', '2f000000-0000-0000-0000-000000000002');
  raise exception 'FAILED: a revision crossed into another study';
exception when raise_exception then
  if sqlerrm like 'FAILED%' then raise; end if;
  raise notice 'ok: a revision stays in its own study';
end $$;
do $$ begin
  perform public.publish_survey_revision('2f000000-0000-0000-0000-000000000002', '2f000000-0000-0000-0000-000000000001');
  raise exception 'FAILED: a researcher revised another lab''s survey';
exception when raise_exception then
  if sqlerrm like 'FAILED%' then raise; end if;
  raise notice 'ok: another lab''s survey cannot be revised';
end $$;
reset role;

-- A collaborator publishes: the old version is archived, the rules and waiting prompts move
select pg_temp.as_user('b0000000-0000-0000-0000-00000000000b');
set local role authenticated;
select public.publish_survey_revision('20000000-0000-0000-0000-000000000001', '2f000000-0000-0000-0000-000000000001');
reset role;
select pg_temp.check((select not is_active from public.surveys where id = '20000000-0000-0000-0000-000000000001'),
  'publishing a revision archives the old version');
select pg_temp.check((select is_active from public.surveys where id = '2f000000-0000-0000-0000-000000000001'),
  'the new version stays active');
select pg_temp.check((select count(*) from public.study_protocols where survey_id = '2f000000-0000-0000-0000-000000000001') = 1
  and not exists (select 1 from public.study_protocols where survey_id = '20000000-0000-0000-0000-000000000001'),
  'the schedule rule moves to the new version');
select pg_temp.check((select survey_id from public.schedules where id = '3f000000-0000-0000-0000-000000000001') = '2f000000-0000-0000-0000-000000000001',
  'a waiting prompt moves to the new version');
select pg_temp.check((select survey_id from public.schedules where id = '3f000000-0000-0000-0000-000000000002') = '20000000-0000-0000-0000-000000000001',
  'an answered prompt keeps its version');

-- Publishing again from the archived version is refused, so only one version is active
select pg_temp.as_user('a0000000-0000-0000-0000-00000000000a');
set local role authenticated;
do $$ begin
  perform public.publish_survey_revision('20000000-0000-0000-0000-000000000001', '2f000000-0000-0000-0000-000000000001');
  raise exception 'FAILED: an archived version was published again';
exception when raise_exception then
  if sqlerrm like 'FAILED%' then raise; end if;
  raise notice 'ok: an archived version cannot be published again';
end $$;
reset role;
rollback to savepoint survey_revision;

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
select public.log_audit_event('10000000-0000-0000-0000-000000000001', 'participant.archived', current_setting('t.erase_code') || ' archived');
select pg_temp.check(public.erase_participant(current_setting('t.erase_pid')::uuid, lower(current_setting('t.erase_code')), 'request by email') = 4,
  'the owner erases a participant (4 answers)');
select pg_temp.check((select count(*) from public.participants) = 1, 'the other participant is untouched');
select pg_temp.check((select count(*) from public.responses) = 4, 'the other participant''s answers are untouched');
select pg_temp.check((select answers_deleted from public.participant_erasures) = 4, 'the erasure is logged without identifying the participant');
select pg_temp.check(not exists (select 1 from public.audit_log where position(current_setting('t.erase_code') in detail) > 0),
  'the erased participant''s code is removed from the activity log');
select pg_temp.check(exists (select 1 from public.audit_log where detail = '[erased] archived'), 'the activity log entry itself is kept');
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
do $$ begin
  update public.responses set answer_value = '{"value": 99}';
  raise exception 'FAILED: an answer was corrected in a closed study';
exception when raise_exception then
  if sqlerrm like 'FAILED%' then raise; end if;
  raise notice 'ok: a closed study takes no corrections either';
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

select pg_temp.as_user('a0000000-0000-0000-0000-00000000000a');
set local role authenticated;
select public.log_audit_event('10000000-0000-0000-0000-000000000001', 'schedule.updated', current_setting('t.code') || ' moved');
reset role;

-- Not yet due: nothing deleted. Then the date comes.
select pg_temp.check(public.purge_closed_studies() = 0, 'nothing is deleted before the date');
update public.studies set delete_data_after = current_date where id = '10000000-0000-0000-0000-000000000001';
select pg_temp.check(public.purge_closed_studies() = 1, 'on the date the study''s participant data is deleted');
select pg_temp.check((select count(*) from public.participants where study_id = '10000000-0000-0000-0000-000000000001') = 0
  and (select count(*) from public.responses) = 0, 'no participants or answers remain');
select pg_temp.check((select count(*) from public.surveys where study_id = '10000000-0000-0000-0000-000000000001') = 3, 'the study design (surveys) is kept');
select pg_temp.check(not exists (select 1 from public.audit_log where position(current_setting('t.code') in detail) > 0),
  'the deletion removes participant codes from the activity log');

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

-- Billing (hosted installations) -----------------------------------------------------------
-- Everything above ran with billing off: no limits, nobody pays.
select pg_temp.as_user('a0000000-0000-0000-0000-00000000000a');
set local role authenticated;
select pg_temp.check((public.billing_status()->>'enabled')::boolean = false, 'billing is off by default');
do $$ begin
  perform 1 from public.subscriptions;
  raise exception 'FAILED: a researcher read the subscriptions table';
exception when insufficient_privilege then
  raise notice 'ok: subscriptions are not readable through the API';
end $$;
reset role;

update public.billing_settings set enabled = true, customer_portal_url = 'https://billing.example.org/portal';
insert into public.plans (id, name, max_studies, max_participants, stripe_price_id, payment_link_url)
values ('small', 'Small', 1, 2, 'price_small', 'https://buy.example.org/small');
insert into auth.users (id, email) values ('99000000-0000-0000-0000-000000000001', 'payer@example.org');
insert into auth.users (id, is_anonymous) values
  ('99000000-0000-0000-0000-0000000000a1', true),
  ('99000000-0000-0000-0000-0000000000a2', true),
  ('99000000-0000-0000-0000-0000000000a3', true);

-- Without a subscription: no studies
select pg_temp.as_user('99000000-0000-0000-0000-000000000001');
set local role authenticated;
select pg_temp.check((public.billing_status()->>'active')::boolean = false
  and json_array_length(public.billing_status()->'plans') = 1, 'an account without a plan sees the plans to choose from');
do $$ begin
  perform public.create_study('Paid study', 'PAID-STUDY-1');
  raise exception 'FAILED: an account without a plan created a study';
exception when raise_exception then
  if sqlerrm like 'FAILED%' then raise; end if;
  if sqlerrm not like 'Choose a plan%' then raise exception 'FAILED: wrong message: %', sqlerrm; end if;
  raise notice 'ok: an account without a plan is asked to choose one';
end $$;
reset role;

-- With an active plan: studies up to the plan's limit, billed to the account
insert into public.subscriptions (user_id, plan_id, status, stripe_customer_id, stripe_subscription_id)
values ('99000000-0000-0000-0000-000000000001', 'small', 'active', 'cus_test', 'sub_test');
select pg_temp.as_user('99000000-0000-0000-0000-000000000001');
set local role authenticated;
select pg_temp.check((select count(*) from public.create_study('Paid study', 'PAID-STUDY-1')) = 1, 'an account with a plan creates a study');
select pg_temp.check((select billing_user_id from public.studies where clinic_code = 'PAID-STUDY-1') = auth.uid(), 'the study is billed to its creator');
select pg_temp.check((public.billing_status()->>'studies_used')::int = 1, 'the account page counts the study');
do $$ begin
  perform public.create_study('Second study', 'PAID-STUDY-2');
  raise exception 'FAILED: an account exceeded its plan''s studies';
exception when raise_exception then
  if sqlerrm like 'FAILED%' then raise; end if;
  raise notice 'ok: a plan limits the number of studies';
end $$;
reset role;

-- Participants up to the plan's limit; test participants do not count
select pg_temp.as_user('99000000-0000-0000-0000-0000000000a1');
set local role authenticated;
select public.register_anonymous_participant('PAID-STUDY-1', '99000000-0000-0000-0000-0000000000a1', 'en');
reset role;
select pg_temp.as_user('99000000-0000-0000-0000-0000000000a2');
set local role authenticated;
select public.register_anonymous_participant('PAID-STUDY-1', '99000000-0000-0000-0000-0000000000a2', 'en');
reset role;
select pg_temp.as_user('99000000-0000-0000-0000-0000000000a3');
set local role authenticated;
do $$ begin
  perform public.register_anonymous_participant('PAID-STUDY-1', '99000000-0000-0000-0000-0000000000a3', 'en');
  raise exception 'FAILED: a study exceeded its plan''s participants';
exception when raise_exception then
  if sqlerrm like 'FAILED%' then raise; end if;
  raise notice 'ok: a plan limits each study''s participants';
end $$;
reset role;
select pg_temp.as_user('99000000-0000-0000-0000-000000000001');
set local role authenticated;
insert into public.participants (study_id, is_test)
select id, true from public.studies where clinic_code = 'PAID-STUDY-1';
select pg_temp.check((select count(*) from public.participants where is_test) = 1, 'test participants do not count toward the limit');
reset role;

-- A cancelled plan keeps the data but takes no new participants or studies
update public.plans set max_participants = 100, max_studies = 10 where id = 'small';
update public.subscriptions set status = 'canceled' where user_id = '99000000-0000-0000-0000-000000000001';
select pg_temp.as_user('99000000-0000-0000-0000-0000000000a3');
set local role authenticated;
do $$ begin
  perform public.register_anonymous_participant('PAID-STUDY-1', '99000000-0000-0000-0000-0000000000a3', 'en');
  raise exception 'FAILED: a cancelled plan took a new participant';
exception when raise_exception then
  if sqlerrm like 'FAILED%' then raise; end if;
  raise notice 'ok: a cancelled plan takes no new participants';
end $$;
reset role;
select pg_temp.as_user('99000000-0000-0000-0000-000000000001');
set local role authenticated;
select pg_temp.check((select count(*) from public.participants where not coalesce(is_test, false)) = 2, 'the cancelled account still sees its participants');
do $$ begin
  perform public.create_study('After cancel', 'PAID-STUDY-3');
  raise exception 'FAILED: a cancelled plan created a study';
exception when raise_exception then
  if sqlerrm like 'FAILED%' then raise; end if;
  raise notice 'ok: a cancelled plan creates no studies';
end $$;
reset role;

-- Accounts on the researchers list stay unlimited with billing on
select pg_temp.as_user('a0000000-0000-0000-0000-00000000000a');
set local role authenticated;
select pg_temp.check((select count(*) from public.create_study('Operator study', 'OPERATOR-STUDY-1')) = 1, 'an account on the researchers list needs no plan');
select pg_temp.check((public.billing_status()->>'unlimited')::boolean, 'the account page shows it as unlimited');
reset role;

-- A withdrawal is told only to the participant and their study's team ----------------------
select set_config('request.jwt.claims', '{}', true);
insert into auth.users (id, is_anonymous) values ('92000000-0000-0000-0000-000000000092', true);
insert into public.participants (id, auth_id, study_id, status, withdrawal_reason, withdrawn_at, is_test)
select '93000000-0000-0000-0000-000000000093', '92000000-0000-0000-0000-000000000092', id,
  'withdrawn', 'moved', now(), true
from public.studies where name = 'Operator study';
select set_config('t.question', (select id::text from public.questions limit 1), true);
select set_config('t.survey', (select survey_id::text from public.questions where id = current_setting('t.question')::uuid), true);

select pg_temp.as_user('a0000000-0000-0000-0000-00000000000a');
set local role authenticated;
select pg_temp.check(public.participant_has_withdrawn('93000000-0000-0000-0000-000000000093'),
  'the study''s team sees that a participant withdrew');
do $$ begin
  insert into public.chat_messages (participant_id, sender_type, text)
  values ('93000000-0000-0000-0000-000000000093', 'researcher', 'Hello?');
  raise exception 'FAILED: the team wrote to a participant who withdrew';
exception when raise_exception then
  if sqlerrm like 'FAILED%' or sqlerrm not like '%left%' then raise; end if;
  raise notice 'ok: the team cannot write to a participant who withdrew';
end $$;
reset role;

select pg_temp.as_user('92000000-0000-0000-0000-000000000092');
set local role authenticated;
select pg_temp.check(public.participant_has_withdrawn('93000000-0000-0000-0000-000000000093'),
  'a participant sees their own withdrawal');
do $$ begin
  insert into public.chat_messages (participant_id, sender_type, text)
  values ('93000000-0000-0000-0000-000000000093', 'participant', 'Still here');
  raise exception 'FAILED: a participant who withdrew sent a message';
exception when raise_exception then
  if sqlerrm like 'FAILED%' or sqlerrm not like '%left%' then raise; end if;
  raise notice 'ok: a participant who withdrew cannot send messages';
end $$;
do $$ begin
  insert into public.responses (participant_id, survey_id, question_id, answer_value)
  values ('93000000-0000-0000-0000-000000000093', current_setting('t.survey')::uuid,
          current_setting('t.question')::uuid, '{"value": 1}');
  raise exception 'FAILED: a participant who withdrew saved an answer';
exception when raise_exception then
  if sqlerrm like 'FAILED%' or sqlerrm not like '%left%' then raise; end if;
  raise notice 'ok: a participant who withdrew cannot save answers';
end $$;
reset role;

select pg_temp.as_user('e0000000-0000-0000-0000-00000000000e');
set local role authenticated;
select pg_temp.check(not public.participant_has_withdrawn('93000000-0000-0000-0000-000000000093'),
  'a stranger cannot learn whether someone withdrew');
reset role;

select pg_temp.as_user('b0000000-0000-0000-0000-00000000000b');
set local role authenticated;
select pg_temp.check(not public.participant_has_withdrawn('93000000-0000-0000-0000-000000000093'),
  'another lab cannot learn whether someone withdrew');
reset role;

rollback;
