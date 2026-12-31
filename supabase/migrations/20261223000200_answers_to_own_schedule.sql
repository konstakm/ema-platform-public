-- An answer may belong only to the participant's own prompt.
--
-- The answer policies checked the participant, the survey and the question,
-- but not schedule_id. A participant who knew another participant's prompt id
-- could save answers to it; since (schedule_id, question_id) is unique, the
-- owner's own answers then collided with those rows and were refused, so they
-- never reached the server. The prompt must now be the participant's own.
-- Event-contingent answers (no schedule_id) are unchanged.
--
-- The survey is not matched to the prompt's: publishing a new survey version
-- moves sent prompts to it while the app may still be answering the old one,
-- and refusing those answers would strand them in the offline queue.
--
-- The subquery reads schedules as the caller, and participants can read their
-- own schedules, so this needs no helper function.

drop policy "Participants can insert own responses" on public.responses;
create policy "Participants can insert own responses" on public.responses
  for insert with check (
    exists (
      select 1
      from public.participants p
      join public.surveys s on s.id = responses.survey_id and s.study_id = p.study_id
      join public.questions q on q.id = responses.question_id and q.survey_id = s.id
      where p.id = responses.participant_id and p.auth_id = (select auth.uid())
        and (responses.schedule_id is null or exists (
          select 1 from public.schedules sc
          where sc.id = responses.schedule_id
            and sc.participant_id = p.id
        ))
    )
  );

drop policy "Participants can update own responses" on public.responses;
create policy "Participants can update own responses" on public.responses
  for update
  using (participant_id in (select id from public.participants where auth_id = (select auth.uid())))
  with check (
    exists (
      select 1
      from public.participants p
      join public.surveys s on s.id = responses.survey_id and s.study_id = p.study_id
      join public.questions q on q.id = responses.question_id and q.survey_id = s.id
      where p.id = responses.participant_id and p.auth_id = (select auth.uid())
        and (responses.schedule_id is null or exists (
          select 1 from public.schedules sc
          where sc.id = responses.schedule_id
            and sc.participant_id = p.id
        ))
    )
  );
