import test from 'node:test';
import assert from 'node:assert/strict';
import { isBlank, isInvalidNumber, numberRange } from '../../mobile-app/utils/surveyLogic.ts';

test('isBlank treats whitespace-only text as no answer', () => {
  assert.equal(isBlank('   '), true);
  assert.equal(isBlank('\n\t'), true);
  assert.equal(isBlank(''), true);
  assert.equal(isBlank(null), true);
  assert.equal(isBlank(undefined), true);
  assert.equal(isBlank([]), true);
  assert.equal(isBlank(' ok '), false);
  assert.equal(isBlank(0), false);
  assert.equal(isBlank(['Home']), false);
});

test('numberRange uses the question limits, or the placeholder defaults', () => {
  assert.deepEqual(numberRange({ options: { min: 0, max: 16 } }), { min: 0, max: 16 });
  assert.deepEqual(numberRange({ options: {} }), { min: 0, max: 1000 });
  assert.deepEqual(numberRange({ options: { min: '2', max: '' } }), { min: 2, max: 1000 });
});

test('isInvalidNumber rejects out-of-range and unfinished answers', () => {
  const q = { options: { min: 0, max: 16 } };
  assert.equal(isInvalidNumber(25, q), true);
  assert.equal(isInvalidNumber(-1, q), true);
  assert.equal(isInvalidNumber('-', q), true);
  assert.equal(isInvalidNumber('4.', q), true);
  assert.equal(isInvalidNumber(0, q), false);
  assert.equal(isInvalidNumber(16, q), false);
  assert.equal(isInvalidNumber(7.5, q), false);
  assert.equal(isInvalidNumber(null, q), false);
});
