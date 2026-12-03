import test from 'node:test';
import assert from 'node:assert/strict';
import { answeredAt, daysBetweenDates, localDate } from '../../web-dashboard/src/utils/studyTime.ts';

test('an answer just after midnight in Helsinki belongs to the new day', () => {
  assert.equal(localDate('2026-12-10T22:30:00Z', 'Europe/Helsinki'), '2026-12-11');
});

test('daylight saving time is taken from the time zone', () => {
  assert.equal(localDate('2027-06-10T21:30:00Z', 'Europe/Helsinki'), '2027-06-11');
});

test("the offset recorded with the answer wins over the participant's stored zone", () => {
  assert.equal(localDate('2026-12-10T22:30:00Z', 'Europe/Helsinki', -300), '2026-12-10');
});

test('a missing or unknown time zone falls back to Helsinki', () => {
  assert.equal(localDate('2026-12-10T22:30:00Z', null), '2026-12-11');
  assert.equal(localDate('2026-12-10T22:30:00Z', 'Not/AZone'), '2026-12-11');
});

test('study days are counted between local dates', () => {
  const enrolled = localDate('2026-12-10T10:00:00Z', 'Europe/Helsinki');
  const answered = localDate('2026-12-10T22:30:00Z', 'Europe/Helsinki');
  assert.equal(daysBetweenDates(enrolled, answered), 1);
});

test('an answer synced later keeps the time it was submitted', () => {
  assert.equal(answeredAt('2026-12-11T08:00:00Z', '2026-12-10T18:00:00Z'), '2026-12-10T18:00:00Z');
});

test('without a usable submission time the server time is used', () => {
  assert.equal(answeredAt('2026-12-11T08:00:00Z', null), '2026-12-11T08:00:00Z');
  assert.equal(answeredAt('2026-12-11T08:00:00Z', 'garbage'), '2026-12-11T08:00:00Z');
});

test('a submission time well after the server received it is a wrong device clock', () => {
  assert.equal(answeredAt('2026-12-11T08:00:00Z', '2026-12-11T09:00:00Z'), '2026-12-11T08:00:00Z');
});
