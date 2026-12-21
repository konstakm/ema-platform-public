-- Database tests: personal demo accounts. Run by scripts/test-db.sh after the other tests.
\set ON_ERROR_STOP on
begin;
select set_config('request.jwt.claims', '{}', true);

create function pg_temp.as_user(p_sub text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p_sub, 'role', 'authenticated')::text, true);
$$;
create function pg_temp.check(ok boolean, what text) returns void language plpgsql as $$
begin
  if not coalesce(ok, false) then raise exception 'FAILED: %', what; end if;
  raise notice 'ok: %', what;
end $$;
grant execute on all functions in schema pg_temp to authenticated, anon;

insert into auth.users (id, email, email_confirmed_at) values
  ('de000000-0000-0000-0000-000000000001', 'demo-one@demo.invalid', now()),
  ('de000000-0000-0000-0000-000000000002', 'demo-two@demo.invalid', now()),
  ('de000000-0000-0000-0000-000000000003', 'demo-three@demo.invalid', now()),
  ('de000000-0000-0000-0000-000000000004', 'demo-four@demo.invalid', now());
insert into auth.users (id, is_anonymous) values ('de000000-0000-0000-0000-0000000000aa', true);

-- Without demo accounts nothing changes -------------------------------------------
select pg_temp.check(not public.is_demo_study('10000000-0000-0000-0000-000000000001'), 'the example study is not a demo study');
select pg_temp.check(not public.demo_accounts_enabled(), 'demo accounts are off until switched on');
select pg_temp.as_user('de000000-0000-0000-0000-000000000001');
set local role authenticated;
do $$ begin
  update public.demo_settings set enabled = true;
  raise exception 'FAILED: a signed-in user switched demo accounts on';
exception when insufficient_privilege then raise notice 'ok: only the operator switches demo accounts on';
end $$;
reset role;
select set_config('request.jwt.claims', '{}', true);
update public.demo_settings set enabled = true;
select pg_temp.check(public.demo_accounts_enabled(), 'the operator can switch them on');

-- A sandbox is a copy of the example study with a week of activity ----------------
create temp table sandbox as
select * from public.create_demo_sandbox('de000000-0000-0000-0000-000000000001', 'net-1', '10000000-0000-0000-0000-000000000001');
grant select on sandbox to authenticated;

select pg_temp.check((select clinic_code ~ '^DEMO-[A-Z2-9]{6}$' from sandbox), 'the sandbox gets its own DEMO- join code');
select pg_temp.check((select expires_at between now() + interval '6 days 23 hours' and now() + interval '7 days 1 hour' from sandbox), 'it expires in 7 days');
select pg_temp.check((select count(*) from public.surveys where study_id = (select study_id from sandbox)) = 3, 'the surveys are copied');
select pg_temp.check((select count(*) from public.questions q join public.surveys s on s.id = q.survey_id where s.study_id = (select study_id from sandbox)) = 9, 'the questions are copied');
select pg_temp.check((select count(*) from public.study_protocols where study_id = (select study_id from sandbox)) = 2, 'the schedule is copied');
select pg_temp.check((select count(*) from public.participants where study_id = (select study_id from sandbox)) = 8, 'eight made-up participants');
select pg_temp.check((select count(*) from public.responses r join public.participants p on p.id = r.participant_id where p.study_id = (select study_id from sandbox)) > 50, 'with answers');
select pg_temp.check(not exists (select 1 from public.schedules s join public.participants p on p.id = s.participant_id
  where p.study_id = (select study_id from sandbox) and s.status not in ('completed', 'missed')), 'and nothing for the scheduler to send');
select pg_temp.check(not exists (select 1 from public.responses r join public.participants p on p.id = r.participant_id
  where p.study_id = (select study_id from sandbox) and r.created_at > now()), 'no answers in the future');
select pg_temp.check((select count(*) from public.chat_messages m join public.participants p on p.id = m.participant_id where p.study_id = (select study_id from sandbox)) = 3, 'and one chat');
select pg_temp.check(public.is_demo_study((select study_id from sandbox)), 'the copy is a demo study');
select pg_temp.check((select count(*) from public.participants where study_id = '10000000-0000-0000-0000-000000000001') = 0, 'the example study is untouched');

do $$ begin
  perform public.create_demo_sandbox('de000000-0000-0000-0000-000000000001', 'net-1', '10000000-0000-0000-0000-000000000001');
  raise exception 'FAILED: one account got two sandboxes';
exception when raise_exception then
  if sqlerrm like 'FAILED%' then raise; end if;
  raise notice 'ok: one sandbox per account';
end $$;

select pg_temp.check(has_table_privilege('authenticated', 'public.demo_accounts', 'select')
  and not has_table_privilege('authenticated', 'public.demo_accounts', 'update')
  and not has_table_privilege('anon', 'public.demo_accounts', 'select'),
  'signed-in users may read demo_accounts (own row, by policy) but not change it');

-- The demo account sees only its own study ---------------------------------------
select pg_temp.as_user('de000000-0000-0000-0000-000000000001');
set local role authenticated;
select pg_temp.check(public.is_researcher(), 'a demo account can create studies');
select pg_temp.check((select count(*) from public.studies) = 1, 'it sees only its own study');
select pg_temp.check((select count(*) from public.demo_accounts) = 1, 'and only its own expiry');
select pg_temp.check((select count(*) from public.responses) > 50, 'it can read its made-up answers');
do $$ begin
  perform public.create_demo_sandbox('de000000-0000-0000-0000-000000000002', null, '10000000-0000-0000-0000-000000000001');
  raise exception 'FAILED: a signed-in user made a sandbox';
exception when insufficient_privilege then raise notice 'ok: only the demo-start function makes sandboxes';
end $$;
do $$ begin
  perform public.cleanup_demo_accounts();
  raise exception 'FAILED: a signed-in user ran the cleanup';
exception when insufficient_privilege then raise notice 'ok: only the scheduled job runs the cleanup';
end $$;
do $$ begin
  update public.demo_accounts set expires_at = now() + interval '1 year';
  if found then raise exception 'FAILED: a demo account extended itself'; end if;
  raise notice 'ok: a demo account cannot extend itself';
exception when insufficient_privilege then raise notice 'ok: a demo account cannot extend itself';
end $$;

-- Up to 5 studies
select pg_temp.check((select count(*) from public.create_study('Second', 'DEMO-OWN-2')) = 1, 'a demo account can create a study');
select public.create_study('Third', 'DEMO-OWN-3');
select public.create_study('Fourth', 'DEMO-OWN-4');
select public.create_study('Fifth', 'DEMO-OWN-5');
do $$ begin
  perform public.create_study('Sixth', 'DEMO-OWN-6');
  raise exception 'FAILED: a demo account created a sixth study';
exception when raise_exception then
  if sqlerrm like 'FAILED%' then raise; end if;
  raise notice 'ok: a demo account has at most 5 studies';
end $$;
reset role;
select set_config('request.jwt.claims', '{}', true);

-- Limits on new demo accounts -----------------------------------------------------
select public.create_demo_sandbox('de000000-0000-0000-0000-000000000002', 'net-1', '10000000-0000-0000-0000-000000000001');
select public.create_demo_sandbox('de000000-0000-0000-0000-000000000003', 'net-1', '10000000-0000-0000-0000-000000000001');
select pg_temp.check(public.demo_refusal('net-1') like 'You have started three demos today%', 'three demos a day from one network');
select pg_temp.check(public.demo_refusal('net-2') is null, 'another network can still start one');
do $$ begin
  perform public.create_demo_sandbox('de000000-0000-0000-0000-000000000004', 'net-1', '10000000-0000-0000-0000-000000000001');
  raise exception 'FAILED: a fourth demo from one network';
exception when raise_exception then
  if sqlerrm like 'FAILED%' then raise; end if;
  raise notice 'ok: the sandbox refuses a fourth demo from one network';
end $$;

-- Cleanup after 7 days -------------------------------------------------------------
-- Someone joined the first sandbox on their phone.
insert into public.participants (study_id, auth_id)
values ((select study_id from sandbox), 'de000000-0000-0000-0000-0000000000aa');
update public.demo_accounts set expires_at = now() - interval '1 minute'
where user_id = 'de000000-0000-0000-0000-000000000001';

select pg_temp.check(public.cleanup_demo_accounts() = 1, 'the cleanup deletes the expired account');
select pg_temp.check(not exists (select 1 from auth.users where id = 'de000000-0000-0000-0000-000000000001'), 'its sign-in is gone');
select pg_temp.check(not exists (select 1 from public.studies where clinic_code like 'DEMO-OWN-%' or id = (select study_id from sandbox)), 'its studies are gone');
select pg_temp.check(not exists (select 1 from public.participants where study_id = (select study_id from sandbox)), 'their participants are gone');
select pg_temp.check(not exists (select 1 from auth.users where id = 'de000000-0000-0000-0000-0000000000aa'), 'the phone''s anonymous sign-in is gone');
select pg_temp.check(not exists (select 1 from public.researchers where user_id = 'de000000-0000-0000-0000-000000000001'), 'it is off the researchers list');
select pg_temp.check((select count(*) from public.demo_accounts) = 2, 'the other demo accounts stay');
select pg_temp.check(exists (select 1 from public.studies where id = '10000000-0000-0000-0000-000000000001'), 'the example study stays');
select pg_temp.check(public.cleanup_demo_accounts() = 0, 'a second run finds nothing');

rollback;
