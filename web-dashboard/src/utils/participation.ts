export interface ParticipationRow {
  id: string;
  code: string;
  /** Submissions, not single question answers. */
  answered: number;
  missed: number;
  /** Delivered and still waiting for an answer. */
  open: number;
  /** Queued for later. */
  upcoming: number;
  lastAnswerAt: string | null;
}

interface Person {
  id: string;
  access_code: string;
  status?: string | null;
}

const COUNTED = { missed: 'missed', sent: 'open', pending: 'upcoming' } as const;

/** Who has answered one survey. People without any answer are listed first. */
export function summarizeParticipation(
  participants: Person[],
  schedules: { participant_id: string; status: string }[],
  responses: { participant_id: string; schedule_id?: string | null; created_at: string }[]
): ParticipationRow[] {
  const rows = new Map<string, ParticipationRow>(
    participants.map((p) => [
      p.id,
      { id: p.id, code: p.access_code, answered: 0, missed: 0, open: 0, upcoming: 0, lastAnswerAt: null },
    ])
  );
  const withData = new Set<string>();
  const hidden = new Set(
    participants.filter((p) => p.status === 'withdrawn' || p.status === 'archived').map((p) => p.id)
  );

  for (const s of schedules) {
    const row = rows.get(s.participant_id);
    const key = COUNTED[s.status as keyof typeof COUNTED];
    if (!row || !key) continue;
    // A withdrawn or archived person is never sent anything again: a send still
    // queued for them is not "coming up".
    if (key === 'upcoming' && hidden.has(row.id)) continue;
    row[key] += 1;
    withData.add(row.id);
  }

  // Every question of one submission shares the schedule, or the insert time.
  const submissions = new Set<string>();
  for (const r of responses) {
    const row = rows.get(r.participant_id);
    if (!row) continue;
    withData.add(row.id);
    if (!row.lastAnswerAt || Date.parse(r.created_at) > Date.parse(row.lastAnswerAt)) row.lastAnswerAt = r.created_at;
    const key = `${r.participant_id}|${r.schedule_id || r.created_at}`;
    if (submissions.has(key)) continue;
    submissions.add(key);
    row.answered += 1;
  }

  return [...rows.values()]
    .filter((row) => !hidden.has(row.id) || withData.has(row.id))
    .sort((a, b) => Number(a.answered > 0) - Number(b.answered > 0) || a.code.localeCompare(b.code));
}

export interface Submission<T> {
  key: string;
  participantId: string;
  createdAt: string;
  items: T[];
}

/** The answers one person sent together, in the order the rows arrive. */
export function groupSubmissions<T extends { participant_id: string; schedule_id?: string | null; created_at: string }>(rows: T[]) {
  const groups = new Map<string, Submission<T>>();
  for (const row of rows) {
    const key = `${row.participant_id}|${row.schedule_id || row.created_at}`;
    const group = groups.get(key);
    if (group) group.items.push(row);
    else groups.set(key, { key, participantId: row.participant_id, createdAt: row.created_at, items: [row] });
  }
  return [...groups.values()];
}
