-- Closing a study closes its open prompts too.
--
-- close_study cancelled pending prompts but left sent ones open. The app
-- still showed them, and an answer to one was refused by the closed-study
-- check, after which the app kept retrying it from its offline queue. Sent
-- prompts are now cancelled as well. Reopening a study does not restore
-- them, as with pending ones.

create or replace function public.close_study(p_study_id uuid, p_delete_data_after date)
returns void
language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from public.my_owned_study_ids() s where s = p_study_id) then
    raise exception 'Only the study''s owners can close it.';
  end if;
  if p_delete_data_after is null or p_delete_data_after < current_date then
    raise exception 'Choose a date, today or later, after which the participant data is deleted.';
  end if;
  update public.studies
  set closed_at = coalesce(closed_at, now()), delete_data_after = p_delete_data_after
  where id = p_study_id and data_deleted_at is null;
  if not found then
    raise exception 'This study''s data has already been deleted.';
  end if;
  update public.schedules set status = 'cancelled'
  where status in ('pending', 'sent')
    and participant_id in (select id from public.participants where study_id = p_study_id);
end;
$$;

-- Studies closed before this migration.
update public.schedules s set status = 'cancelled'
from public.participants p join public.studies st on st.id = p.study_id
where p.id = s.participant_id and st.closed_at is not null and s.status = 'sent';
