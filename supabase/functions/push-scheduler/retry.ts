// What happens to a claimed ('sent') schedule when nothing could be delivered.
// 'pending' releases it so the next cron run retries the push. Retries stop
// after an hour, but that does not close the response window: null leaves the
// row 'sent', answerable in the app until it expires or is superseded.
export const RETRY_WINDOW_MS = 60 * 60_000;

export function statusAfterFailedDelivery(
  nowMs: number,
  triggerMs: number,
  expiresAtMs: number
): "pending" | "missed" | null {
  if (nowMs >= expiresAtMs) return "missed";
  return nowMs - triggerMs < RETRY_WINDOW_MS ? "pending" : null;
}
