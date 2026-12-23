function evalCondition(
  rule: { question_order: number; operator: string; value: any },
  allQuestions: any[],
  answers: Record<string, any>
): boolean {
  const depQ = allQuestions[rule.question_order];
  if (!depQ) return true;
  // A choice answer is the text the participant saw, which may be a translation;
  // conditions are written in the base language.
  const shown: string[] = depQ.options?.choices ?? [];
  const base: string[] = depQ.baseChoices ?? [];
  const given = [answers[depQ.id]]
    .flat()
    .filter((a) => a !== null && a !== undefined && a !== '')
    .map((a) => {
      const i = shown.length === base.length ? shown.indexOf(a) : -1;
      return i >= 0 ? base[i] : a;
    });
  if (given.length === 0) return false;

  const includes = given.some((a) => String(a).toLowerCase() === String(rule.value).toLowerCase());
  const actualNum = Number(given[0]);
  const targetNum = Number(rule.value);

  switch (rule.operator) {
    case 'eq':
      return includes;
    case 'neq':
      return !includes;
    case 'gt':
      return !isNaN(actualNum) && !isNaN(targetNum) && actualNum > targetNum;
    case 'lt':
      return !isNaN(actualNum) && !isNaN(targetNum) && actualNum < targetNum;
    case 'gte':
      return !isNaN(actualNum) && !isNaN(targetNum) && actualNum >= targetNum;
    case 'lte':
      return !isNaN(actualNum) && !isNaN(targetNum) && actualNum <= targetNum;
    default:
      return true;
  }
}

export function checkShowIf(
  showIf: any,
  allQuestions: any[],
  answers: Record<string, any>
): boolean {
  if (!showIf) return true;
  if (Array.isArray(showIf.all)) {
    return showIf.all.every((r: any) => evalCondition(r, allQuestions, answers));
  }
  if (Array.isArray(showIf.any)) {
    return showIf.any.some((r: any) => evalCondition(r, allQuestions, answers));
  }
  return evalCondition(showIf, allQuestions, answers);
}

/** Replaces {{q1}}, {{q2}}, ... tokens with prior answers (1-based question index). */
export function resolvePiping(
  text: string,
  allQuestions: any[],
  answers: Record<string, any>
): string {
  if (!text || !text.includes('{{')) return text;
  return text.replace(/\{\{\s*q(\d+)\s*\}\}/gi, (_match, numStr) => {
    const idx = Number(numStr) - 1;
    const q = allQuestions[idx];
    if (!q) return '';
    const val = answers[q.id];
    if (val === null || val === undefined || val === '') return '—';
    return Array.isArray(val) ? val.join(', ') : String(val);
  });
}

/** True when a question has no usable answer (null, undefined, empty selection or text with only whitespace). */
export function isBlank(v: any): boolean {
  if (Array.isArray(v)) return v.length === 0;
  if (typeof v === 'string') return v.trim() === '';
  return v === null || v === undefined;
}

/** Limits a number question accepts; the same defaults the input shows in its placeholder. */
export function numberRange(q: any): { min: number; max: number } {
  const limit = (v: any, fallback: number) => {
    const n = typeof v === 'string' && v.trim() === '' ? NaN : Number(v ?? NaN);
    return Number.isFinite(n) ? n : fallback;
  };
  return { min: limit(q?.options?.min, 0), max: limit(q?.options?.max, 1000) };
}

/** True when a number answer is unfinished (such as "-" or "4.") or outside the question's limits. */
export function isInvalidNumber(v: any, q: any): boolean {
  if (isBlank(v)) return false;
  const { min, max } = numberRange(q);
  return typeof v !== 'number' || !Number.isFinite(v) || v < min || v > max;
}
