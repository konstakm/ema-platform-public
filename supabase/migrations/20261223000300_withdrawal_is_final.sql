-- Withdrawing from a study is final.
--
-- 1. A participant could not come back on their own, but a researcher's update
--    passed: status could be set back to active (or completed) with a direct
--    API call, after which the code worked again and new prompts were sent.
--    Now no one can move a withdrawn participant to another status except
--    archived, and archiving one restores it as withdrawn, as the dashboard
--    already does. withdrawn_at is the mark: it is set on withdrawal and
--    cannot be cleared.
-- 2. Withdrawing cancelled pending prompts but left sent ones open: they were
--    still answerable and later turned into missed prompts in the
--    participant's figures. They are now cancelled as well.
-- 3. A withdrawn participant could still save and correct answers. Answers are
--    refused from the moment of withdrawal. Answers saved before it are kept.
--
-- A deliberate correction by the database owner (for example a withdrawal
-- recorded by mistake) can disable trg_keep_withdrawal_final for that update.

-- 1. Status ---------------------------------------------------------------------------------

create function public.keep_withdrawal_final()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.status = 'withdrawn' then
    new.withdrawn_at := coalesce(new.withdrawn_at, old.withdrawn_at, now());
  end if;
  if old.status = 'withdrawn' or old.withdrawn_at is not null then
    if new.status not in ('withdrawn', 'archived') then
      raise exception 'A participant who withdrew cannot take part again.';
    end if;
    new.withdrawn_at := coalesce(old.withdrawn_at, new.withdrawn_at, now());
  end if;
  return new;
end;
$$;

revoke all on function public.keep_withdrawal_final() from public, anon, authenticated;

create trigger trg_keep_withdrawal_final
before update on public.participants
for each row execute function public.keep_withdrawal_final();

-- Participants who withdrew before withdrawn_at was always set: the mark is
-- what keeps an archived one withdrawn when restored.
update public.participants set withdrawn_at = coalesce(withdrawn_at, now())
where status = 'withdrawn' and withdrawn_at is null;

-- 2. Prompts --------------------------------------------------------------------------------

create or replace function public.cancel_sends_on_withdrawal()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  update public.schedules set status = 'cancelled'
  where participant_id = new.id and status in ('pending', 'sent');
  return new;
end;
$$;

update public.schedules s set status = 'cancelled'
from public.participants p
where p.id = s.participant_id and p.status = 'withdrawn' and s.status = 'sent';

-- 3. Answers --------------------------------------------------------------------------------

-- Participants cannot read every participant row through every path, so the
-- check goes through a function that can (like participant_study_is_closed).
create function public.participant_has_withdrawn(p_participant_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.participants p
    where p.id = p_participant_id and (p.status = 'withdrawn' or p.withdrawn_at is not null)
  );
$$;
revoke all on function public.participant_has_withdrawn(uuid) from public, anon;
grant execute on function public.participant_has_withdrawn(uuid) to authenticated;

create or replace function public.guard_response_change()
returns trigger language plpgsql security invoker set search_path = '' as $$
begin
  if current_user not in ('anon', 'authenticated') then
    return new;
  end if;
  if public.participant_has_withdrawn(new.participant_id) then
    raise exception 'You have left this study, so it takes no more answers from you.';
  end if;
  if tg_op = 'INSERT' then
    new.created_at := now();
    return new;
  end if;
  if (to_jsonb(new) - array['answer_value', 'paradata']) is distinct from (to_jsonb(old) - array['answer_value', 'paradata']) then
    raise exception 'Only the answer itself can be corrected.';
  end if;
  if old.created_at < now() - interval '24 hours' then
    raise exception 'Answers can be corrected for 24 hours.';
  end if;
  if public.participant_study_is_closed(old.participant_id) then
    raise exception 'This study is closed and takes no new answers.';
  end if;
  return new;
end;
$$;
