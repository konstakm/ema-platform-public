import test from 'node:test';
import assert from 'node:assert/strict';
import { checkShowIf } from '../../mobile-app/utils/surveyLogic.ts';
import { answerMatches, ruleProblem, sourceChoices } from '../../web-dashboard/src/utils/showIf.ts';

const YES_NO = ['Yes', 'No', 'Maybe'];
const KYLLA_EI = ['Kyllä', 'Ei', 'Ehkä'];

// [name, operator, rule value, answer, choices shown to the participant, expected]
const cases: [string, 'eq' | 'neq' | 'gte', string | number, unknown, string[] | undefined, boolean][] = [
  ['same language', 'eq', 'Yes', 'Yes', YES_NO, true],
  ['Finnish answer to an English rule', 'eq', 'Yes', 'Kyllä', KYLLA_EI, true],
  ['Finnish answer, not equal', 'neq', 'Yes', 'Kyllä', KYLLA_EI, false],
  ['another Finnish answer', 'eq', 'Yes', 'Ei', KYLLA_EI, false],
  ['multi-select includes the choice', 'eq', 'Yes', ['Maybe', 'Yes'], YES_NO, true],
  ['multi-select includes it, in Finnish', 'eq', 'Yes', ['Ehkä', 'Kyllä'], KYLLA_EI, true],
  ['multi-select with it is not "not equal"', 'neq', 'Yes', ['Yes', 'No'], YES_NO, false],
  ['multi-select without it', 'eq', 'Yes', ['No'], YES_NO, false],
  ['nothing selected', 'neq', 'Yes', [], YES_NO, false],
  ['number at the limit', 'gte', 4, 4, undefined, true],
  ['number below the limit', 'gte', 4, 3, undefined, false],
];

for (const [name, operator, value, answer, shown, expected] of cases) {
  test(`app: ${name}`, () => {
    const source = { id: 'a', options: { choices: shown }, baseChoices: shown && YES_NO };
    assert.equal(checkShowIf({ question_order: 0, operator, value }, [source], { a: answer }), expected);
  });
  test(`preview: ${name}`, () => {
    const rule = { question_order: 0, operator, value };
    assert.equal(answerMatches(rule, answer as never, shown, shown && YES_NO), expected);
  });
}

const choice = { type: 'multiple_choice', choices_en: ['Yes', 'No'], choices_fi: ['Kyllä', 'Ei'] };

test('choices are compared in English, or in Finnish when only that exists', () => {
  assert.deepEqual(sourceChoices(choice), ['Yes', 'No']);
  assert.deepEqual(sourceChoices({ ...choice, choices_en: ['', ''] }), ['Kyllä', 'Ei']);
});

test('a condition that can never be met is reported', () => {
  const rule = (operator: 'eq' | 'neq' | 'gte', value: string | number) => ({ question_order: 0, operator, value });
  assert.equal(ruleProblem(rule('eq', 'No'), choice), null);
  assert.match(ruleProblem(rule('eq', 'Nope'), choice)!, /choose which answer/);
  assert.match(ruleProblem(rule('gte', 'No'), choice)!, /choose which answer/);
  assert.match(ruleProblem(rule('eq', 'No'), { ...choice, choices_fi: ['', 'Ei'] })!, /both languages/);
  assert.match(ruleProblem(rule('gte', ''), { type: 'likert', choices_en: [], choices_fi: [] })!, /number/);
  assert.equal(ruleProblem(rule('neq', ''), { type: 'open_text', choices_en: [], choices_fi: [] }), null);
  assert.match(ruleProblem(rule('eq', 'x'), { type: 'instruction', choices_en: [], choices_fi: [] })!, /instruction/);
});
