-- Whether a participant has withdrawn is told only to that participant and
-- their study's team.
--
-- participant_has_withdrawn must stay callable by signed-in users, because the
-- answer and chat triggers that use it run as the caller. It answered for any
-- participant id, so anyone signed in who knew another participant's id could
-- learn whether that person had left their study. It now answers false to
-- everyone else.
--
-- The triggers are unaffected: a participant saving their own answer or
-- message, or a researcher writing to a participant of their study, gets the
-- real answer, and anyone else is already refused by the row-level policies.

create or replace function public.participant_has_withdrawn(p_participant_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.participants p
    where p.id = p_participant_id
      and (p.status = 'withdrawn' or p.withdrawn_at is not null)
      and (p.auth_id = (select auth.uid()) or public.is_participant_researcher(p.id))
  );
$$;
