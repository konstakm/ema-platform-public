-- Scale scoring definitions (sum / mean, with reverse-coded items) per survey.
alter table public.surveys
  add column if not exists scales jsonb not null default '[]'::jsonb;

-- Study activity / audit log (who did what, when) ------------------------------
create table if not exists public.audit_log (
  id uuid primary key default gen_random_uuid(),
  study_id uuid not null references public.studies(id) on delete cascade,
  actor_email text,
  action text not null,
  detail text,
  created_at timestamptz not null default now()
);

create index if not exists audit_log_study_created_idx
  on public.audit_log (study_id, created_at desc);

alter table public.audit_log enable row level security;

create policy "Members can read their study's audit log" on public.audit_log
  for select to authenticated using (study_id in (select public.my_study_ids()));
create policy "Members can append to their study's audit log" on public.audit_log
  for insert to authenticated with check (study_id in (select public.my_study_ids()));
-- No update / delete policies: the log is append-only through the API.
