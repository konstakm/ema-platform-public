// Which choice an answer to a choice question stands for, whatever language it was given in.
// Kept free of imports so the unit tests (scripts/tests) can load it directly.

interface ChoiceQuestion {
  options: { choices?: string[] } | null;
  translations: Record<string, { options?: { choices?: string[] } }> | null;
}

function singleOptionIndex(q: ChoiceQuestion, value: string): number | null {
  const normalized = value.trim().toLowerCase();
  const lists: (string[] | undefined)[] = [q.options?.choices];
  if (q.translations && typeof q.translations === 'object') {
    for (const tr of Object.values(q.translations)) {
      if (tr?.options?.choices) lists.push(tr.options.choices);
    }
  }
  for (const list of lists) {
    if (!list) continue;
    const exact = list.indexOf(value);
    if (exact >= 0) return exact;
    const fuzzy = list.findIndex((c) => c.trim().toLowerCase() === normalized);
    if (fuzzy >= 0) return fuzzy;
  }
  return null;
}

export function optionIndex(q: ChoiceQuestion, value: unknown): number | string | null {
  if (typeof value === 'string') return singleOptionIndex(q, value);
  if (Array.isArray(value)) {
    const indices = value
      .map((item) => (typeof item === 'string' ? singleOptionIndex(q, item) : null))
      .filter((idx): idx is number => idx !== null);
    return indices.length > 0 ? indices.join(' | ') : null;
  }
  return null;
}

/** The answer as written in the survey's base language (English, or Finnish when there is no English). */
export function choiceInBaseLanguage(q: ChoiceQuestion, value: unknown): string | null {
  const given = (Array.isArray(value) ? value : [value]).filter((v): v is string => typeof v === 'string' && v !== '');
  const base = given.map((v) => {
    const i = singleOptionIndex(q, v);
    return (i === null ? undefined : q.options?.choices?.[i]) ?? v;
  });
  return base.length > 0 ? base.join(' | ') : null;
}
