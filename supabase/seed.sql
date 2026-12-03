-- Universal EMA Example Study (Domain-Neutral)
-- Join code: EXAMPLE-2027. Schedules start automatically upon enrollment (Day 0).

insert into public.studies (id, name, clinic_code, schedule_mode, participant_texts) values (
  '10000000-0000-0000-0000-000000000001',
  'Daily Wellbeing & Sleep Study',
  'EXAMPLE-2027',
  'enrollment',
  $json${
    "en": {
      "consent_title": "Daily Wellbeing & Sleep Study\nInformed Consent",
      "consent_body": "This is an example informed consent notice for a longitudinal EMA research study. Replace it in the dashboard (Protocols → your study → Consent & GDPR Texts) with your institution's ethics-approved text describing the study purpose, duration, voluntary participation, right to withdraw at any time, and investigator contact details.\n\nBy pressing \"I accept\" below, I confirm that I have read the study information and privacy notice and consent to participate.",
      "privacy_button": "Read the GDPR privacy notice",
      "accept_button": "I accept",
      "cancel_button": "Cancel",
      "privacy_title": "Privacy Notice (GDPR)",
      "privacy_body": "Replace this notice with your institution's data protection statement: controller identity, DPO contact, legal basis, de-identified storage under anonymous participant codes, retention period, and participant rights."
    },
    "fi": {
      "consent_title": "Arjen hyvinvointi- ja uniseurantatutkimus\nTietoon perustuva suostumus",
      "consent_body": "Tämä on esimerkki pitkittäisen EMA-päiväkirjatutkimuksen suostumustekstistä. Korvaa se hallintapaneelissa (Protocols → tutkimuksesi → Consent & GDPR Texts) tutkimuksesi hyväksytyllä tiedotteella.\n\nPainamalla \"Hyväksyn\" vahvistan lukeneeni tiedotteen ja tietosuojailmoituksen sekä haluavani osallistua.",
      "privacy_button": "Lue tietosuojailmoitus",
      "accept_button": "Hyväksyn",
      "cancel_button": "Peruuta",
      "privacy_title": "Tietosuojailmoitus",
      "privacy_body": "Korvaa tämä teksti organisaatiosi tietosuojailmoituksella: rekisterinpitäjä, yhteyshenkilö, käsittelyn oikeusperuste, anonyymi tunnistekoodi, säilytysaika ja tutkittavan oikeudet."
    }
  }$json$::jsonb
);

-- Surveys -------------------------------------------------------------------------

insert into public.surveys (id, study_id, title, description, trigger_type, event_label, translations) values
  ('20000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001',
   'Momentary Check-in', 'Four quick questions about your mood, energy, and stress right now.', 'scheduled', null,
   '{"fi": {"title": "Hetkellinen vireys- ja mielialakysely", "description": "Neljä nopeaa kysymystä tämänhetkisestä voinnistasi."}}'),
  ('20000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000001',
   'Morning Sleep & Recovery Log', 'Short morning diary on sleep duration and restfulness.', 'scheduled', null,
   '{"fi": {"title": "Aamuinen uni- ja palautumispäiväkirja", "description": "Lyhyt aamukysely unen kestosta ja palautumisesta."}}'),
  ('20000000-0000-0000-0000-000000000003', '10000000-0000-0000-0000-000000000001',
   'Log Momentary Note', 'Record a notable event, stressor, or activity whenever it happens.', 'event', 'Log Momentary Note',
   '{"fi": {"title": "Kirjaa oma havainto", "description": "Tallenna merkittävä arjen tilanne tai kuormitustekijä silloin kun se tapahtuu.", "event_label": "Kirjaa oma havainto"}}');

-- Survey 1: Momentary Check-in (slider + likert + conditional open_text)
insert into public.questions (survey_id, question_type, text, options, order_index, translations) values
  ('20000000-0000-0000-0000-000000000001', 'slider', 'How positive is your mood right now?',
   '{"min": 0, "max": 100, "minLabel": "Very low", "maxLabel": "Very positive"}', 0,
   '{"fi": {"text": "Kuinka hyvä mielialasi on juuri nyt?", "options": {"min": 0, "max": 100, "minLabel": "Erittäin matala", "maxLabel": "Erittäin hyvä"}}}'),
  ('20000000-0000-0000-0000-000000000001', 'slider', 'How energetic and focused do you feel?',
   '{"min": 0, "max": 100, "minLabel": "Exhausted", "maxLabel": "Fully alert"}', 1,
   '{"fi": {"text": "Kuinka virkeäksi ja keskittyneeksi tunnet olosi?", "options": {"min": 0, "max": 100, "minLabel": "Uupunut", "maxLabel": "Täysin virkeä"}}}'),
  ('20000000-0000-0000-0000-000000000001', 'likert', 'Right now, I feel stressed or overloaded.',
   '{"scale": 5, "minLabel": "Strongly disagree", "maxLabel": "Strongly agree"}', 2,
   '{"fi": {"text": "Tunnen itseni juuri nyt kuormittuneeksi tai stressaantuneeksi.", "options": {"scale": 5, "minLabel": "Täysin eri mieltä", "maxLabel": "Täysin samaa mieltä"}}}'),
  ('20000000-0000-0000-0000-000000000001', 'open_text', 'What is contributing most to your stress right now?',
   '{"is_optional": true, "show_if": {"question_order": 2, "operator": "gte", "value": 4}}', 3,
   '{"fi": {"text": "Mikä kuormittaa sinua tällä hetkellä eniten?"}}');

-- Survey 2: Morning Sleep Log (number + rating + multiple_choice)
insert into public.questions (survey_id, question_type, text, options, order_index, translations) values
  ('20000000-0000-0000-0000-000000000002', 'number', 'Approximately how many hours did you sleep last night?',
   '{"min": 0, "max": 16, "unit": "h"}', 0,
   '{"fi": {"text": "Kuinka monta tuntia nukuit suurin piirtein viime yönä?", "options": {"min": 0, "max": 16, "unit": "h"}}}'),
  ('20000000-0000-0000-0000-000000000002', 'rating', 'How restorative was your sleep overall?',
   '{"scale": 5, "minLabel": "Poor", "maxLabel": "Restorative"}', 1,
   '{"fi": {"text": "Kuinka palauttavaa unesi oli kokonaisuutena?", "options": {"scale": 5, "minLabel": "Heikko", "maxLabel": "Erittäin palauttava"}}}'),
  ('20000000-0000-0000-0000-000000000002', 'multiple_choice', 'Did you wake up during the night?',
   '{"choices": ["No awakenings", "Once briefly", "Several times"], "allowMultiple": false}', 2,
   '{"fi": {"text": "Heräilitkö yön aikana?", "options": {"choices": ["En heräillyt", "Kerran lyhyesti", "Useita kertoja"], "allowMultiple": false}}}');

-- Survey 3: Event-triggered Momentary Note
insert into public.questions (survey_id, question_type, text, options, order_index, translations) values
  ('20000000-0000-0000-0000-000000000003', 'multiple_choice', 'Where are you right now?',
   '{"choices": ["Home", "Work / Campus", "Commuting / Outdoors", "Social setting"], "allowMultiple": false}', 0,
   '{"fi": {"text": "Missä olet tällä hetkellä?", "options": {"choices": ["Kotona", "Töissä / Kampuksella", "Matkalla / Ulkona", "Sosiaalisessa tilanteessa"], "allowMultiple": false}}}'),
  ('20000000-0000-0000-0000-000000000003', 'open_text', 'Briefly describe what happened or how you reacted:',
   '{"is_optional": false}', 1,
   '{"fi": {"text": "Kuvaile lyhyesti tilannetta tai havaintoasi:"}}');

-- Enrollment-based Protocol (Day 0 -> Day 14) --------------------------------------
insert into public.study_protocols (study_id, survey_id, phase, offset_days, time_of_day, window_start, window_end, recurrence, recurrence_end_offset_days, expiry_minutes) values
  ('10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000002', 'enrollment', 0, '07:00', null, null, 'daily', 14, 180),
  ('10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', 'enrollment', 0, null, '09:00', '20:00', 'daily', 14, 90);
