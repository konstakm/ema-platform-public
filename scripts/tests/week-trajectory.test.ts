import test from 'node:test';
import assert from 'node:assert/strict';
import { buildWeek } from '../../web-dashboard/src/utils/weekTrajectory.ts';

// Saturday 5 December 2026, local time
const SATURDAY = new Date(2026, 11, 5, 12, 0);
const at = (day: number, hour = 12) => ({ created_at: new Date(2026, 11, day, hour).toISOString() });

test('the response chart always shows Monday to Sunday', () => {
  const week = buildWeek([], SATURDAY);
  assert.deepEqual(week.map((d) => d.date.getDay()), [1, 2, 3, 4, 5, 6, 0]);
  assert.equal(week[0].date.getDate(), 30);
  assert.equal(week[6].date.getDate(), 6);
});

test('days that have not happened yet are marked as future', () => {
  assert.deepEqual(buildWeek([], SATURDAY).map((d) => d.isFuture), [false, false, false, false, false, false, true]);
});

test('on a Sunday the week still starts on the previous Monday', () => {
  const week = buildWeek([], new Date(2026, 11, 6, 9, 0));
  assert.equal(week[0].date.getDate(), 30);
  assert.equal(week[6].isFuture, false);
});

test('responses are counted on the local calendar day', () => {
  const week = buildWeek([at(3, 0), at(3, 23), at(4), at(29)], SATURDAY);
  assert.deepEqual(week.map((d) => d.count), [0, 0, 0, 2, 1, 0, 0]);
});

test('the weekly count is submissions, not one per question', () => {
  const answer = (participant: string, schedule: string | null, day: number, hour = 12) => ({
    ...at(day, hour),
    participant_id: participant,
    schedule_id: schedule,
  });
  const week = buildWeek(
    [
      // One prompt answered with three questions
      answer('p1', 's1', 3), answer('p1', 's1', 3), answer('p1', 's1', 3),
      // Another person's prompt the same day
      answer('p2', 's2', 3),
      // A self-initiated entry: no prompt, its rows share the insert time
      answer('p1', null, 4, 9), answer('p1', null, 4, 9),
    ],
    SATURDAY
  );
  assert.equal(week.find((d) => d.date.getDate() === 3)?.count, 2);
  assert.equal(week.find((d) => d.date.getDate() === 4)?.count, 1);
});
