import test from 'node:test';
import assert from 'node:assert/strict';
import { statusAfterFailedDelivery } from '../../supabase/functions/push-scheduler/retry.ts';

const trigger = Date.parse('2026-12-10T10:00:00Z');
const after = (minutes: number) => trigger + minutes * 60_000;

test('a failed delivery is retried during the first hour', () => {
  assert.equal(statusAfterFailedDelivery(after(5), trigger, after(180)), 'pending');
});

test('when retries run out, the prompt stays answerable until it expires', () => {
  assert.equal(statusAfterFailedDelivery(after(65), trigger, after(180)), null);
});

test('a prompt without expiry is never marked missed for a failed delivery', () => {
  assert.equal(statusAfterFailedDelivery(after(65), trigger, Infinity), null);
});

test('an expired prompt is missed', () => {
  assert.equal(statusAfterFailedDelivery(after(31), trigger, after(30)), 'missed');
});
