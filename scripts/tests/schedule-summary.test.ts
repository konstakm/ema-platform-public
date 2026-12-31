import test from 'node:test';
import assert from 'node:assert/strict';
import { summarizeSchedules } from '../../web-dashboard/src/utils/adherence.ts';

const NOW = Date.parse('2026-12-23T12:00:00Z');
const past = '2026-12-22T09:00:00Z';
const future = '2026-12-24T09:00:00Z';

test('sends still ahead are left out of the answer rate', () => {
  const s = summarizeSchedules(
    [
      { status: 'completed', trigger_time: past },
      { status: 'completed', trigger_time: past },
      { status: 'missed', trigger_time: past },
      { status: 'sent', trigger_time: past },
      { status: 'pending', trigger_time: future },
      { status: 'pending', trigger_time: future },
    ],
    NOW
  );
  assert.deepEqual(s, { due: 4, completed: 2, missed: 1, waiting: 1, upcoming: 2, rate: 50 });
});

test('a pending send whose time has passed is waiting, not upcoming', () => {
  const s = summarizeSchedules([{ status: 'pending', trigger_time: past }], NOW);
  assert.equal(s.waiting, 1);
  assert.equal(s.upcoming, 0);
});

test('cancelled sends do not count, and nothing due gives no rate', () => {
  const s = summarizeSchedules(
    [
      { status: 'cancelled', trigger_time: past },
      { status: 'pending', trigger_time: future },
    ],
    NOW
  );
  assert.deepEqual(s, { due: 0, completed: 0, missed: 0, waiting: 0, upcoming: 1, rate: null });
});
