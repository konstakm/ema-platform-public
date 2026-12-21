import test from 'node:test';
import assert from 'node:assert/strict';
import { clientAddress, randomIndex, randomPassword, randomToken } from '../../supabase/functions/demo-start/demo.ts';

test('demo sign-in names use only unambiguous lower-case letters and digits', () => {
  for (let i = 0; i < 200; i++) assert.match(randomToken(10), /^[a-km-z2-9]{10}$/);
});

test('demo passwords meet a strict password rule', () => {
  for (let i = 0; i < 200; i++) {
    const p = randomPassword();
    assert.equal(p.length, 20);
    assert.match(p, /[A-Z]/);
    assert.match(p, /[a-z]/);
    assert.match(p, /[0-9]/);
    assert.match(p, /[-_.!]/);
  }
  assert.notEqual(randomPassword(), randomPassword());
});

test("the visitor's address is the first one the proxy reports", () => {
  assert.equal(clientAddress(new Headers({ 'x-forwarded-for': '203.0.113.7, 10.0.0.1' })), '203.0.113.7');
  assert.equal(clientAddress(new Headers({ 'x-real-ip': '198.51.100.2' })), '198.51.100.2');
  assert.equal(clientAddress(new Headers()), null);
});

test('random indexes stay in range and reach every value', () => {
  for (const n of [1, 2, 4, 33, 57]) {
    const seen = new Set<number>();
    for (let i = 0; i < 4000; i++) {
      const v = randomIndex(n);
      assert.ok(Number.isInteger(v) && v >= 0 && v < n);
      seen.add(v);
    }
    assert.equal(seen.size, n);
  }
  assert.throws(() => randomIndex(0), RangeError);
});
