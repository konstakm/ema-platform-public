-- Study closing (20261202000000) combined with the later migrations, which
-- redefine the joining functions: put the closed-study checks back.

create or replace function public.study_join_info(p_code text)
returns table (
  id uuid,
  name text,
  institution_name text,
  schedule_mode text,
  anchor_label text,
  consent_version text,
  theme jsonb,
  safety_config jsonb,
  participant_texts jsonb
)
language sql stable security definer set search_path = public as $$
  select
    s.id,
    s.name,
    s.institution_name,
    s.schedule_mode,
    s.anchor_label,
    s.consent_version,
    s.theme,
    s.safety_config,
    s.participant_texts
  from public.studies s
  where s.clinic_code = upper(trim(p_code)) and s.closed_at is null;
$$;

create or replace function public.register_anonymous_participant(
  clinic_code text,
  p_auth_id uuid,
  p_language text default 'en'
)
returns json language plpgsql security definer set search_path = public as $$
declare
  new_code text;
  v_study_id uuid;
  v_participant_id uuid;
begin
  if auth.uid() is null or p_auth_id is distinct from auth.uid() then
    raise exception 'auth id must be the caller';
  end if;
  select id into v_study_id
  from public.studies
  where public.studies.clinic_code = upper(trim(register_anonymous_participant.clinic_code))
    and closed_at is null;
  if v_study_id is null then
    raise exception 'Invalid clinic code';
  end if;
  loop
    new_code := upper(substr(md5(random()::text || clock_timestamp()::text), 1, 6));
    begin
      insert into public.participants (access_code, auth_id, study_id, language)
      values (new_code, p_auth_id, v_study_id, p_language)
      returning id into v_participant_id;
      exit;
    exception when unique_violation then
      -- try another code
    end;
  end loop;
  return json_build_object(
    'participant_id', v_participant_id,
    'participant_code', new_code,
    'study_id', v_study_id
  );
end;
$$;

-- No new notifications for a closed study, whichever path creates the schedule.
create function public.cancel_schedules_of_closed_study()
returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if exists (
    select 1 from public.participants p join public.studies s on s.id = p.study_id
    where p.id = new.participant_id and s.closed_at is not null
  ) then
    new.status := 'cancelled';
  end if;
  return new;
end;
$$;
revoke all on function public.cancel_schedules_of_closed_study() from public, anon, authenticated;
create trigger schedules_cancel_for_closed_study
before insert on public.schedules
for each row execute function public.cancel_schedules_of_closed_study();
