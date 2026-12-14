import test from 'node:test';
import assert from 'node:assert/strict';
import { choiceInBaseLanguage, optionIndex } from '../../web-dashboard/src/utils/choiceAnswer.ts';

const q = { options: { choices: ['Home', 'Work'] }, translations: { fi: { options: { choices: ['Koti', 'Työ'] } } } };

test('the same choice reads the same whatever language it was answered in', () => {
  assert.equal(choiceInBaseLanguage(q, 'Work'), 'Work');
  assert.equal(choiceInBaseLanguage(q, 'Työ'), 'Work');
  assert.equal(optionIndex(q, 'Työ'), 1);
});

test('every selection of a multi-select is translated', () => {
  assert.equal(choiceInBaseLanguage(q, ['Työ', 'Koti']), 'Work | Home');
  assert.equal(optionIndex(q, ['Työ', 'Koti']), '1 | 0');
});

test('an answer that matches no choice is kept as it was', () => {
  assert.equal(choiceInBaseLanguage(q, 'Mökki'), 'Mökki');
  assert.equal(choiceInBaseLanguage(q, ['Työ', 'Mökki']), 'Work | Mökki');
  assert.equal(choiceInBaseLanguage({ options: null, translations: null }, 'x'), 'x');
});

test('no answer stays empty', () => {
  assert.equal(choiceInBaseLanguage(q, null), null);
  assert.equal(choiceInBaseLanguage(q, []), null);
});
