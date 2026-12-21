// Helpers for the demo-start function, kept apart so they can be tested with Node.

const LETTERS = "abcdefghijkmnopqrstuvwxyz23456789";

/**
 * A uniform random integer in [0, n), for n up to 2^31. Masks random words to
 * the smallest covering power of two and draws again when the value is too
 * large, so no value is likelier than another (as plain modulo would make).
 */
export function randomIndex(n: number): number {
  if (!Number.isInteger(n) || n < 1 || n > 2 ** 31) throw new RangeError("n out of range");
  let mask = 1;
  while (mask < n) mask *= 2;
  mask -= 1;
  const word = new Uint32Array(1);
  for (;;) {
    crypto.getRandomValues(word);
    const value = word[0] & mask;
    if (value < n) return value;
  }
}

/** Random lower-case letters and digits, without look-alikes (l, 0, 1). */
export function randomToken(length: number): string {
  return Array.from({ length }, () => LETTERS[randomIndex(LETTERS.length)]).join("");
}

/**
 * A 20-character password with upper- and lower-case letters, digits and a
 * symbol, so it meets any password rule the project sets.
 */
export function randomPassword(): string {
  const upper = "ABCDEFGHJKLMNPQRSTUVWXYZ";
  const lower = "abcdefghijkmnopqrstuvwxyz";
  const digits = "23456789";
  const symbols = "-_.!";
  const all = upper + lower + digits;
  const pick = (set: string) => set[randomIndex(set.length)];
  const chars = [pick(upper), pick(lower), pick(digits), pick(symbols)];
  while (chars.length < 20) chars.push(pick(all));
  // Shuffle so the guaranteed characters are not always first.
  for (let i = chars.length - 1; i > 0; i--) {
    const j = randomIndex(i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join("");
}

/**
 * The visitor's address as the platform's proxy reports it, or null. Prefers
 * the headers the proxy sets itself (Cloudflare's cf-connecting-ip, then
 * x-real-ip): a visitor can send their own X-Forwarded-For, so from that one
 * only the last entry, added by the proxy, is used.
 */
export function clientAddress(headers: Headers): string | null {
  const forwarded = headers.get("x-forwarded-for")?.split(",").map((a) => a.trim()).filter(Boolean);
  return headers.get("cf-connecting-ip")?.trim() || headers.get("x-real-ip")?.trim() || forwarded?.at(-1) || null;
}
