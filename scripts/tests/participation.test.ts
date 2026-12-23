import test from 'node:test';
import assert from 'node:assert/strict';
import { summarizeParticipation } from '../../web-dashboard/src/utils/participation.ts';

const people = [
  { id: 'a', access_code: 'AAA', status: 'active' },
  { id: 'b', access_code: 'BBB', status: 'active' },
  { id: 'gone', access_code: 'GONE', status: 'withdrawn' },
  { id: 'old', access_code: 'OLD', status: 'archived' },
];
const answer = (participant_id: string, schedule_id: string | null, created_at: string) => ({
  participant_id,
  schedule_id,
  created_at,
});

const schedules = [
  { participant_id: 'a', status: 'completed' },
  { participant_id: 'a', status: 'missed' },
  { participant_id: 'a', status: 'sent' },
  { participant_id: 'a', status: 'pending' },
  { participant_id: 'a', status: 'cancelled' },
  { participant_id: 'b', status: 'pending' },
];
const responses = [
  // one submission of three questions
  answer('a', 's1', '2026-12-01T09:00:00Z'),
  answer('a', 's1', '2026-12-01T09:00:00Z'),
  answer('a', 's1', '2026-12-01T09:00:00Z'),
  // a self-started submission without a schedule
  answer('a', null, '2026-12-03T10:00:00Z'),
  answer('a', null, '2026-12-03T10:00:00Z'),
  answer('old', 's9', '2026-11-01T10:00:00Z'),
];

test('answers are counted per submission, not per question', () => {
  const a = summarizeParticipation(people, schedules, responses).find((r) => r.id === 'a')!;
  assert.deepEqual(
    { answered: a.answered, missed: a.missed, open: a.open, upcoming: a.upcoming, lastAnswerAt: a.lastAnswerAt },
    { answered: 2, missed: 1, open: 1, upcoming: 1, lastAnswerAt: '2026-12-03T10:00:00Z' }
  );
});

test('people who have not answered come first', () => {
  assert.deepEqual(summarizeParticipation(people, schedules, responses).map((r) => r.code), ['BBB', 'AAA', 'OLD']);
});

test('withdrawn or archived people are listed only if they have data for this survey', () => {
  const codes = summarizeParticipation(people, schedules, responses).map((r) => r.code);
  assert.ok(codes.includes('OLD'));
  assert.ok(!codes.includes('GONE'));
});

test('a send still queued for a withdrawn person is not counted as coming up', () => {
  const queued = [
    { participant_id: 'gone', status: 'pending' },
    { participant_id: 'gone', status: 'pending' },
    { participant_id: 'old', status: 'pending' },
  ];
  const rows = summarizeParticipation(people, queued, []);
  assert.ok(!rows.some((r) => r.code === 'GONE'));
  assert.ok(!rows.some((r) => r.code === 'OLD'));
  assert.equal(rows.find((r) => r.code === 'AAA')?.upcoming, 0);
});
