-- Optional participant withdrawal reason & timestamp for protocol optimization
alter table public.participants
  add column if not exists withdrawal_reason text,
  add column if not exists withdrawn_at timestamptz;
