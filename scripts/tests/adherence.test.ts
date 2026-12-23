import test from 'node:test';
import assert from 'node:assert/strict';
import { computeAdherence } from '../../web-dashboard/src/utils/adherence.ts';

const NOW = Date.parse('2026-12-23T12:00:00Z');
const hoursAgo = (h: number) => new Date(NOW - h * 3600_000).toISOString();
const person = (id: string, status = 'active') => ({ id, access_code: id.toUpperCase(), status, created_at: hoursAgo(24 * 30) });
const missed = (participant: string, h: number) => ({ participant_id: participant, status: 'missed', trigger_time: hoursAgo(h), expires_at: null });
const done = (participant: string, h: number) => ({ participant_id: participant, status: 'completed', trigger_time: hoursAgo(h), expires_at: null });

test('surveys missed weeks ago do not flag someone who answers now', () => {
  const schedules = [missed('p1', 24 * 20), missed('p1', 24 * 19), ...Array.from({ length: 20 }, (_, i) => done('p1', 24 * i + 2))];
  const info = computeAdherence([person('p1')], schedules, [{ participant_id: 'p1', created_at: hoursAgo(2) }], NOW).get('p1');
  assert.equal(info?.missed, 2);
  assert.equal(info?.atRisk, false);
});

test('two surveys missed this week flag a reminder', () => {
  const schedules = [missed('p1', 30), missed('p1', 10), done('p1', 5)];
  const info = computeAdherence([person('p1')], schedules, [{ participant_id: 'p1', created_at: hoursAgo(5) }], NOW).get('p1');
  assert.equal(info?.atRisk, true);
});

test('a withdrawn participant is never "no answers in 48 h" or due a reminder', () => {
  const info = computeAdherence([person('p1', 'withdrawn')], [missed('p1', 30), missed('p1', 10)], [], NOW).get('p1');
  assert.equal(info?.inactive48h, false);
  assert.equal(info?.atRisk, false);
});
