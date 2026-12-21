-- The on switch for personal demo accounts, kept in the database like
-- billing_settings, so a demo can be switched on with one SQL statement:
--
--   update public.demo_settings set enabled = true;
--
-- The demo-start function also accepts its secret DEMO_ACCOUNTS=on.

create table public.demo_settings (
  id boolean primary key default true check (id),  -- one row
  enabled boolean not null default false
);
insert into public.demo_settings (id) values (true);

alter table public.demo_settings enable row level security;
revoke all on public.demo_settings from public, anon, authenticated;
grant all on public.demo_settings to service_role;

create function public.demo_accounts_enabled()
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((select enabled from public.demo_settings), false);
$$;
revoke all on function public.demo_accounts_enabled() from public, anon, authenticated;
grant execute on function public.demo_accounts_enabled() to service_role;
