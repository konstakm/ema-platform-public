export function getParticipantAppUrl(): string {
  if (typeof process !== 'undefined' && process.env.NEXT_PUBLIC_PARTICIPANT_APP_URL) {
    return process.env.NEXT_PUBLIC_PARTICIPANT_APP_URL.replace(/\/$/, '');
  }
  return 'http://localhost:8081';
}

export function buildMagicJoinUrl(code: string): string {
  const base = getParticipantAppUrl();
  return `${base}/login?code=${encodeURIComponent(code)}`;
}
