/** "Show only if…" conditions. The participant app has its own copy of the matching (mobile-app/utils/surveyLogic.ts). */

export interface ShowIfRule {
  question_order: number;
  operator: 'eq' | 'neq' | 'gte' | 'lte';
  value: string | number;
}

interface SourceQuestion {
  type: string;
  choices_en: string[];
  choices_fi: string[];
}

const filled = (list: string[]) => list.map((c) => c.trim()).filter(Boolean);

/** The choices a condition is written against: the ones publishing stores as the base ones. */
export function sourceChoices(q: SourceQuestion): string[] {
  const en = filled(q.choices_en);
  return en.length >= 2 ? en : filled(q.choices_fi);
}

export function answerMatches(
  rule: ShowIfRule,
  answer: string | number | string[] | null | undefined,
  shownChoices?: string[],
  baseChoices?: string[]
): boolean {
  // A choice answer is the text the participant saw, which may be a translation.
  const sameList = shownChoices && baseChoices && shownChoices.length === baseChoices.length;
  const given = (Array.isArray(answer) ? answer : [answer])
    .filter((a) => a !== null && a !== undefined && a !== '')
    .map((a) => {
      const i = sameList ? shownChoices.indexOf(String(a)) : -1;
      return i >= 0 ? baseChoices![i] : String(a);
    });
  if (given.length === 0) return false;

  const includes = given.some((a) => a.toLowerCase() === String(rule.value).toLowerCase());
  const actual = Number(given[0]);
  const target = Number(rule.value);
  switch (rule.operator) {
    case 'eq':
      return includes;
    case 'neq':
      return !includes;
    case 'gte':
      return !isNaN(actual) && !isNaN(target) && actual >= target;
    case 'lte':
      return !isNaN(actual) && !isNaN(target) && actual <= target;
    default:
      return true;
  }
}

/** Why a condition could never be met, or null when it can. */
export function ruleProblem(rule: ShowIfRule, source: SourceQuestion): string | null {
  const equality = rule.operator === 'eq' || rule.operator === 'neq';
  if (source.type === 'instruction') return 'a condition cannot follow an instruction. Pick a question that is answered.';
  if (source.type === 'multiple_choice') {
    const wanted = String(rule.value).toLowerCase();
    if (!equality || !sourceChoices(source).some((c) => c.toLowerCase() === wanted)) {
      return 'choose which answer shows it.';
    }
    const length = Math.max(source.choices_en.length, source.choices_fi.length);
    const unpaired =
      filled(source.choices_en).length > 0 &&
      filled(source.choices_fi).length > 0 &&
      Array.from({ length }).some((_, i) => !source.choices_en[i]?.trim() !== !source.choices_fi[i]?.trim());
    return unpaired ? 'give every choice of the question it depends on a text in both languages.' : null;
  }
  if (source.type === 'open_text') return equality ? null : 'text can only be compared with equals or not equal.';
  return rule.value === '' || isNaN(Number(rule.value)) ? 'the condition needs a number.' : null;
}
