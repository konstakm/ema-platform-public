-- A participant who withdraws is never sent anything again. The push
-- scheduler already skips anyone who is not active, but their pending
-- schedules stayed pending and showed up as "coming up" in the dashboard.
-- Withdrawing now cancels them, as closing a study does.
--
-- Only withdrawal: it is final. Archiving can be undone, and a restored
-- participant keeps the schedule they had.

create function public.cancel_sends_on_withdrawal()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  update public.schedules set status = 'cancelled'
  where participant_id = new.id and status = 'pending';
  return new;
end;
$$;

revoke all on function public.cancel_sends_on_withdrawal() from public, anon, authenticated;

create trigger trg_cancel_sends_on_withdrawal
after update of status on public.participants
for each row
when (new.status = 'withdrawn' and old.status is distinct from 'withdrawn')
execute function public.cancel_sends_on_withdrawal();

-- Participants who withdrew before this migration.
update public.schedules s set status = 'cancelled'
from public.participants p
where p.id = s.participant_id and p.status = 'withdrawn' and s.status = 'pending';
