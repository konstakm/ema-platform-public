-- One sign-in joins a study once.
--
-- register_anonymous_participant created a new participant on every call, so
-- going back from the participant code screen, a double tap on a slow
-- network, or a retry after a failed consent save left an orphaned first
-- participant: shown as never answering, counted against the plan limit and
-- in response rates. A second call from the same sign-in for the same study
-- now returns the participant it already has. The app also reuses its
-- anonymous sign-in instead of starting a new one for every try.
--
-- The result says whether consent is already recorded, since it is recorded
-- only once and a second attempt is refused.
--
-- Only an active participant is returned: one who withdrew stays withdrawn.
-- A transaction-level advisory lock on the caller makes two calls at the same
-- moment take turns, so both see the first one's row.

create or replace function public.register_anonymous_participant(
  clinic_code text,
  p_auth_id uuid,
  p_language text default 'en'
)
returns json language plpgsql security definer set search_path = '' as $$
declare
  v_study_id uuid;
  v_participant_id uuid;
  v_code text;
  v_consented boolean := false;
begin
  if auth.uid() is null or p_auth_id is distinct from auth.uid() then
    raise exception 'auth id must be the caller';
  end if;
  select s.id into v_study_id
  from public.studies s
  where s.clinic_code = upper(trim(register_anonymous_participant.clinic_code))
    and s.closed_at is null;
  if v_study_id is null then
    raise exception 'Invalid clinic code';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('register_anonymous_participant:' || p_auth_id::text, 0));

  select p.id, p.access_code, p.consented_at is not null
  into v_participant_id, v_code, v_consented
  from public.participants p
  where p.auth_id = p_auth_id and p.study_id = v_study_id and p.status = 'active'
  order by p.created_at
  limit 1;

  if v_participant_id is null then
    perform set_config('ema.trusted_update', 'on', true);
    insert into public.participants (auth_id, study_id, language)
    values (p_auth_id, v_study_id, p_language)
    returning id, access_code into v_participant_id, v_code;
    perform set_config('ema.trusted_update', '', true);
  end if;

  return json_build_object(
    'participant_id', v_participant_id,
    'participant_code', v_code,
    'study_id', v_study_id,
    -- Consent is recorded once: the app does not record it again.
    'consented', coalesce(v_consented, false)
  );
end;
$$;
