-- Personal demo accounts for a public demo installation.
--
-- A visitor presses "Start a demo" on the dashboard's sign-in page. The
-- demo-start edge function creates a sign-in for them and calls
-- create_demo_sandbox(), which gives the account its own copy of the example
-- study with a week of made-up answers. cleanup_demo_accounts(), run hourly by
-- pg_cron, deletes each account with everything in it 7 days later.
--
-- Nothing here does anything until demo accounts are switched on
-- (demo_settings, next migration): without them the quota trigger returns at once.
--
-- Limits that keep a free database healthy:
--   - at most 100 demo accounts at a time, 30 new ones an hour, and 3 a day
--     from one network; none when the database is over 350 MB;
--   - a demo account has at most 5 studies; a demo study at most 20 surveys,
--     60 questions a survey, 50 participants, 5000 schedules and 500
--     messages from the research team.

create table public.demo_accounts (
  user_id uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  -- Salted hash of the visitor's network address, for the daily limit. Deleted with the account.
  client_hash text
);
create index idx_demo_accounts_expires on public.demo_accounts (expires_at);
create index idx_demo_accounts_client on public.demo_accounts (client_hash, created_at);

alter table public.demo_accounts enable row level security;
create policy "Demo accounts can read their own expiry" on public.demo_accounts
  for select to authenticated using (user_id = (select auth.uid()));

-- Whether a study belongs to a demo account.
create function public.is_demo_study(p_study uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.study_researchers sr
    join public.demo_accounts d on d.user_id = sr.user_id
    where sr.study_id = p_study and sr.role = 'owner');
$$;

-- Why a new demo account cannot be made now, or null if it can.
create function public.demo_refusal(p_client_hash text)
returns text language plpgsql stable security definer set search_path = '' as $$
begin
  if p_client_hash is not null and (
    select count(*) from public.demo_accounts
    where client_hash = p_client_hash and created_at > now() - interval '24 hours') >= 3 then
    return 'You have started three demos today. Sign in with one of them, or try again tomorrow.';
  end if;
  if (select count(*) from public.demo_accounts where created_at > now() - interval '1 hour') >= 30 then
    return 'Many people are starting a demo right now. Please try again in an hour.';
  end if;
  if (select count(*) from public.demo_accounts) >= 100
     or pg_database_size(current_database()) > 350 * 1024 * 1024 then
    return 'The demo is full at the moment. Please try again tomorrow.';
  end if;
  return null;
end;
$$;

-- Usage caps for demo studies. Applies to everything written into them.
create function public.enforce_demo_quota()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_study uuid;
begin
  if not exists (select 1 from public.demo_accounts) then
    return new;
  end if;

  if tg_table_name = 'studies' then
    if auth.uid() is not null
       and exists (select 1 from public.demo_accounts where user_id = auth.uid())
       and (select count(*) from public.study_researchers
            where user_id = auth.uid() and role = 'owner') >= 5 then
      raise exception 'A demo account can have up to 5 studies.';
    end if;
    return new;
  end if;

  -- Each table names its study differently; read the row as JSON so one function serves all.
  if tg_table_name in ('surveys', 'participants') then
    v_study := (to_jsonb(new)->>'study_id')::uuid;
  elsif tg_table_name = 'questions' then
    select s.study_id into v_study from public.surveys s where s.id = (to_jsonb(new)->>'survey_id')::uuid;
  else
    select p.study_id into v_study from public.participants p where p.id = (to_jsonb(new)->>'participant_id')::uuid;
  end if;
  if v_study is null or not public.is_demo_study(v_study) then
    return new;
  end if;

  if tg_table_name = 'surveys'
     and (select count(*) from public.surveys where study_id = v_study) >= 20 then
    raise exception 'A demo study can have up to 20 surveys.';
  elsif tg_table_name = 'questions'
     and (select count(*) from public.questions where survey_id = (to_jsonb(new)->>'survey_id')::uuid) >= 60 then
    raise exception 'A survey in a demo study can have up to 60 questions.';
  elsif tg_table_name = 'participants'
     and (select count(*) from public.participants where study_id = v_study) >= 50 then
    raise exception 'This demo study is full.';
  elsif tg_table_name = 'schedules'
     and (select count(*) from public.schedules s join public.participants p on p.id = s.participant_id
          where p.study_id = v_study) >= 5000 then
    raise exception 'This demo study has reached its number of scheduled surveys.';
  elsif tg_table_name = 'chat_messages' and to_jsonb(new)->>'sender_type' = 'researcher'
     and (select count(*) from public.chat_messages m join public.participants p on p.id = m.participant_id
          where p.study_id = v_study and m.sender_type = 'researcher') >= 500 then
    raise exception 'This demo study has reached its number of messages.';
  end if;
  return new;
end;
$$;

create trigger trg_demo_quota before insert on public.studies
  for each row execute function public.enforce_demo_quota();
create trigger trg_demo_quota before insert on public.surveys
  for each row execute function public.enforce_demo_quota();
create trigger trg_demo_quota before insert on public.questions
  for each row execute function public.enforce_demo_quota();
create trigger trg_demo_quota before insert on public.participants
  for each row execute function public.enforce_demo_quota();
create trigger trg_demo_quota before insert on public.schedules
  for each row execute function public.enforce_demo_quota();
create trigger trg_demo_quota before insert on public.chat_messages
  for each row execute function public.enforce_demo_quota();

-- One made-up answer to a question, in the format the participant app saves.
-- p_level (0 to 100) is how the participant is doing, so their answers hang together.
create function public.demo_answer(p_type text, p_options jsonb, p_level numeric)
returns jsonb language plpgsql volatile set search_path = '' as $$
declare
  o jsonb := coalesce(p_options, '{}'::jsonb);
  lo numeric;
  hi numeric;
  scale integer;
  choices jsonb;
  pick jsonb;
  notes text[] := array[
    'Busy day at work', 'Deadline tomorrow', 'Slept badly', 'Long commute',
    'Argument with a friend', 'Too much coffee', 'Exam coming up', 'Nice walk outside',
    'Kids were ill', 'Meeting ran late', 'Felt rested today', 'Lots of emails'];
begin
  if p_type = 'slider' then
    lo := coalesce((o->>'min')::numeric, 0);
    hi := coalesce((o->>'max')::numeric, 100);
    return to_jsonb(round(greatest(lo, least(hi,
      lo + (hi - lo) * (p_level / 100) + (random() - 0.5) * (hi - lo) * 0.3))));
  elsif p_type in ('likert', 'rating') then
    scale := coalesce((o->>'scale')::integer, 5);
    return to_jsonb(greatest(1, least(scale, round(1 + (scale - 1) * (random() + random()) / 2)::integer)));
  elsif p_type = 'number' then
    lo := coalesce((o->>'min')::numeric, 0);
    hi := coalesce((o->>'max')::numeric, 10);
    return to_jsonb(round((lo + (hi - lo) * (0.3 + random() * 0.3)) * 2) / 2);
  elsif p_type = 'multiple_choice' then
    choices := o->'choices';
    if choices is null or jsonb_typeof(choices) <> 'array' or jsonb_array_length(choices) = 0 then
      return null;
    end if;
    pick := choices->(floor(random() * jsonb_array_length(choices))::integer);
    return case when coalesce((o->>'allowMultiple')::boolean, false) then jsonb_build_array(pick) else pick end;
  elsif p_type = 'open_text' then
    if coalesce((o->>'is_instruction')::boolean, false) then
      return null;
    end if;
    if (o ? 'show_if' or coalesce((o->>'is_optional')::boolean, false)) and random() > 0.35 then
      return null;
    end if;
    return to_jsonb(notes[1 + floor(random() * array_length(notes, 1))::integer]);
  end if;
  return null;
end;
$$;

-- A week of made-up participants, schedules, answers and one chat in a demo study.
create function public.seed_demo_activity(p_study uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_start date := current_date - 6;
  v_i integer;
  v_pid uuid;
  v_joined date;
  v_rate numeric;
  v_level numeric;
  v_rule record;
  v_survey record;
  v_q record;
  v_day integer;
  v_k integer;
  v_when timestamptz;
  v_at timestamptz;
  v_status text;
  v_sched uuid;
  v_value jsonb;
  v_first uuid;
begin
  for v_i in 1..8 loop
    v_joined := v_start + ((v_i - 1) % 4);
    insert into public.participants (study_id, status, language, created_at, consented_at, consent_version)
    select p_study, 'active', 'en', v_joined + time '08:00' + make_interval(mins => v_i * 7),
           v_joined + time '08:00' + make_interval(mins => v_i * 7), s.consent_version
    from public.studies s where s.id = p_study
    returning id into v_pid;
    v_first := coalesce(v_first, v_pid);
    v_rate := 0.55 + random() * 0.4;
    v_level := 35 + random() * 40;

    for v_rule in
      select sp.* from public.study_protocols sp join public.surveys sv on sv.id = sp.survey_id
      where sp.study_id = p_study and sv.is_active and sv.trigger_type = 'scheduled'
    loop
      for v_day in 0..6 loop
        continue when v_start + v_day < v_joined;
        for v_k in 1..least(greatest(coalesce(v_rule.prompts_per_day, 1), 1), 6) loop
          v_when := (v_start + v_day) + coalesce(v_rule.time_of_day,
            coalesce(v_rule.window_start, time '09:00')
            + random() * (coalesce(v_rule.window_end, time '20:00') - coalesce(v_rule.window_start, time '09:00')));
          continue when v_when > now() - interval '30 minutes';
          v_status := case when random() < v_rate then 'completed' else 'missed' end;
          insert into public.schedules (participant_id, survey_id, trigger_time, status, recurrence,
                                        expiry_minutes, expires_at, prompted_at)
          values (v_pid, v_rule.survey_id, v_when, v_status, 'none', v_rule.expiry_minutes,
                  v_when + make_interval(mins => coalesce(v_rule.expiry_minutes, 120)), v_when)
          returning id into v_sched;
          continue when v_status <> 'completed';
          v_at := v_when + make_interval(mins => 2 + floor(random() * 25)::integer);
          for v_q in select * from public.questions where survey_id = v_rule.survey_id order by order_index loop
            v_value := public.demo_answer(v_q.question_type, v_q.options, (v_level + (random() - 0.5) * 30)::numeric);
            continue when v_value is null;
            insert into public.responses (participant_id, survey_id, question_id, schedule_id, answer_value, created_at, paradata)
            values (v_pid, v_rule.survey_id, v_q.id, v_sched, jsonb_build_object('value', v_value), v_at,
                    jsonb_build_object('duration_ms', 2000 + floor(random() * 9000)::integer));
          end loop;
        end loop;
      end loop;
    end loop;

    -- Now and then a note the participant started themselves.
    for v_survey in select id from public.surveys where study_id = p_study and is_active and trigger_type = 'event' loop
      for v_k in 1..floor(random() * 3)::integer loop
        v_at := v_joined + time '10:00' + random() * (now() - (v_joined + time '10:00'));
        for v_q in select * from public.questions where survey_id = v_survey.id order by order_index loop
          v_value := public.demo_answer(v_q.question_type, v_q.options, v_level);
          continue when v_value is null;
          insert into public.responses (participant_id, survey_id, question_id, answer_value, created_at, paradata)
          values (v_pid, v_survey.id, v_q.id, jsonb_build_object('value', v_value), v_at,
                  jsonb_build_object('duration_ms', 4000 + floor(random() * 20000)::integer));
        end loop;
      end loop;
    end loop;
  end loop;

  if v_first is not null then
    insert into public.chat_messages (participant_id, sender_type, text, is_read, created_at) values
      (v_first, 'participant', 'Hi! I missed this morning''s survey. Is that a problem?', true, now() - interval '26 hours'),
      (v_first, 'researcher', 'No problem at all. Just answer the next one when it arrives. Thanks for letting us know!', true, now() - interval '25 hours'),
      (v_first, 'participant', 'Great, thank you!', false, now() - interval '24 hours');
  end if;
end;
$$;

-- Gives a new demo account its own copy of p_source (the example study) with a
-- week of made-up activity. Called by the demo-start function only.
create function public.create_demo_sandbox(p_user uuid, p_client_hash text, p_source uuid, p_days integer default 7)
returns table (study_id uuid, clinic_code text, expires_at timestamptz)
language plpgsql security definer set search_path = '' as $$
declare
  v_study uuid := gen_random_uuid();
  v_code text;
  v_expires timestamptz := now() + make_interval(days => p_days);
  v_reason text;
  v_map jsonb := '{}'::jsonb;
  v_survey record;
  v_new uuid;
begin
  -- One sandbox at a time, so the limits below hold.
  perform pg_advisory_xact_lock(hashtext('create_demo_sandbox'));
  if not exists (select 1 from auth.users where id = p_user) then
    raise exception 'No such user.';
  end if;
  if exists (select 1 from public.demo_accounts where user_id = p_user) then
    raise exception 'This account already has a demo.';
  end if;
  if not exists (select 1 from public.studies where id = p_source) then
    raise exception 'The demo''s example study is missing.';
  end if;
  v_reason := public.demo_refusal(p_client_hash);
  if v_reason is not null then
    raise exception '%', v_reason;
  end if;

  insert into public.demo_accounts (user_id, expires_at, client_hash) values (p_user, v_expires, p_client_hash);
  insert into public.researchers (user_id, note) values (p_user, 'Demo account, deleted with it')
  on conflict (user_id) do nothing;

  loop
    v_code := 'DEMO-' || (select string_agg(substr('ABCDEFGHJKLMNPQRSTUVWXYZ23456789', 1 + floor(random() * 32)::integer, 1), '')
                          from generate_series(1, 6));
    exit when not exists (select 1 from public.studies s where s.clinic_code = v_code)
          and not exists (select 1 from public.participants p where p.access_code = v_code);
  end loop;

  insert into public.studies
  select (jsonb_populate_record(null::public.studies, to_jsonb(s) || jsonb_build_object(
    'id', v_study, 'clinic_code', v_code, 'created_at', now(), 'closed_at', null,
    'delete_data_after', null, 'data_deleted_at', null, 'billing_user_id', null))).*
  from public.studies s where s.id = p_source;
  insert into public.study_researchers (study_id, user_id, role) values (v_study, p_user, 'owner');

  for v_survey in select * from public.surveys s where s.study_id = p_source order by s.created_at, s.id loop
    v_new := gen_random_uuid();
    v_map := v_map || jsonb_build_object(v_survey.id::text, v_new);
    insert into public.surveys
    select (jsonb_populate_record(null::public.surveys, to_jsonb(v_survey) || jsonb_build_object(
      'id', v_new, 'study_id', v_study, 'created_at', now()))).*;
  end loop;

  insert into public.questions
  select (jsonb_populate_record(null::public.questions, to_jsonb(q) || jsonb_build_object(
    'id', gen_random_uuid(), 'survey_id', v_map->>(q.survey_id::text)))).*
  from public.questions q where v_map ? q.survey_id::text;

  insert into public.study_protocols
  select (jsonb_populate_record(null::public.study_protocols, to_jsonb(sp) || jsonb_build_object(
    'id', gen_random_uuid(), 'study_id', v_study, 'survey_id', v_map->>(sp.survey_id::text), 'created_at', now()))).*
  from public.study_protocols sp where sp.study_id = p_source and v_map ? sp.survey_id::text;

  perform public.seed_demo_activity(v_study);

  return query select v_study, v_code, v_expires;
end;
$$;

-- Deletes demo accounts whose week is over, with their studies, the
-- participants who joined those studies and those participants' sign-ins.
-- Run hourly by pg_cron. Returns how many accounts it deleted.
create function public.cleanup_demo_accounts()
returns integer language plpgsql security definer set search_path = '' as $$
declare
  v_account record;
  v_study uuid;
  v_signins uuid[];
  v_count integer := 0;
begin
  for v_account in
    select user_id from public.demo_accounts where expires_at <= now() order by expires_at limit 50
  loop
    -- Studies this account owns whose every owner is an expired demo account.
    for v_study in
      select sr.study_id from public.study_researchers sr
      where sr.user_id = v_account.user_id and sr.role = 'owner'
        and not exists (
          select 1 from public.study_researchers o
          where o.study_id = sr.study_id and o.role = 'owner'
            and not exists (select 1 from public.demo_accounts d
                            where d.user_id = o.user_id and d.expires_at <= now()))
    loop
      select array_agg(p.auth_id) into v_signins
      from public.participants p join auth.users u on u.id = p.auth_id
      where p.study_id = v_study and u.is_anonymous;
      delete from public.participants where study_id = v_study;   -- answers, schedules and chat cascade
      delete from public.surveys where study_id = v_study;        -- questions and protocols cascade
      delete from public.studies where id = v_study;              -- team, audit log and erasures cascade
      delete from auth.users u
      where u.id = any(coalesce(v_signins, '{}')) and u.is_anonymous
        and not exists (select 1 from public.participants p where p.auth_id = u.id);
    end loop;
    delete from auth.users where id = v_account.user_id;           -- demo_accounts and researchers cascade
    v_count := v_count + 1;
  end loop;
  return v_count;
end;
$$;

revoke all on table public.demo_accounts from anon;
revoke insert, update, delete, truncate on table public.demo_accounts from authenticated;
-- Granted explicitly: newer Supabase projects no longer grant new tables to
-- signed-in users by default. The policy above limits it to their own row.
grant select on table public.demo_accounts to authenticated;
revoke all on function public.is_demo_study(uuid) from public, anon, authenticated;
revoke all on function public.demo_refusal(text) from public, anon, authenticated;
revoke all on function public.enforce_demo_quota() from public, anon, authenticated;
revoke all on function public.demo_answer(text, jsonb, numeric) from public, anon, authenticated;
revoke all on function public.seed_demo_activity(uuid) from public, anon, authenticated;
revoke all on function public.create_demo_sandbox(uuid, text, uuid, integer) from public, anon, authenticated;
revoke all on function public.cleanup_demo_accounts() from public, anon, authenticated;
grant execute on function public.demo_refusal(text) to service_role;
grant execute on function public.create_demo_sandbox(uuid, text, uuid, integer) to service_role;
