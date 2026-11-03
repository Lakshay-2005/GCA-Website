import bcrypt from "bcryptjs";

// bcryptjs is pure JavaScript. On the small hosted instance one cost-12 compare took ~2.5 s of CPU
// (and blocked the event loop for the escalation jobs). Cost 10 is ~4x faster and still within
// OWASP guidance for bcrypt.
export const SALT_ROUNDS = 10;

export function hashPassword(plain: string): Promise<string> {
  return bcrypt.hash(plain, SALT_ROUNDS);
}

export function verifyPassword(plain: string, hash: string): Promise<boolean> {
  return bcrypt.compare(plain, hash);
}

/** True when a stored hash was made with a different cost and should be re-hashed after a successful login. */
export function needsRehash(hash: string): boolean {
  if (!/^\$2[aby]\$\d{2}\$/.test(hash)) return false;
  return bcrypt.getRounds(hash) !== SALT_ROUNDS;
}
