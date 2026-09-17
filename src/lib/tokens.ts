import crypto from 'node:crypto';

/**
 * Token helpers for the registration engine.
 *
 * Tokens are only ever stored as SHA-256 hashes, so a database dump does not
 * hand an attacker working edit/withdraw links. The raw token exists exactly
 * once — in the response and in the email.
 */

/** URL-safe random token. 32 bytes ≈ 43 chars of base64url. */
export function generateToken(): string {
  return crypto.randomBytes(32).toString('base64url');
}

export function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token, 'utf8').digest('hex');
}

/** Length-independent, constant-time comparison of two token hashes. */
export function tokensMatch(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

/** Normalise an IP for the `created_ip` abuse-triage column. */
export function clientIp(ctx: any): string {
  const forwarded = ctx?.request?.headers?.['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.length > 0) {
    return forwarded.split(',')[0].trim();
  }
  return ctx?.request?.ip ?? ctx?.ip ?? '';
}
