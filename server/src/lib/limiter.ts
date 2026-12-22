// Slow down password guessing: 10 tries per email and address every 10 minutes.
const attempts = new Map<string, { n: number; until: number }>();

export function tooManyAttempts(key: string): boolean {
  const now = Date.now();
  if (attempts.size > 10_000) attempts.clear();
  const a = attempts.get(key);
  if (!a || a.until < now) {
    attempts.set(key, { n: 1, until: now + 600_000 });
    return false;
  }
  return ++a.n > 10;
}
