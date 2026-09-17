import { createHmac, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

/**
 * Shared-password admin auth for the registration review surface.
 *
 * The build spec is explicit that a role system is disproportionate for an
 * event with <=50 registrations, so reviewers authenticate with a single
 * password from the environment and receive a signed, HttpOnly cookie.
 *
 * This is the right tradeoff for an event, and explicitly NOT the right model
 * for the member portal — that uses magic links and `role_assignments`.
 */

const scryptAsync = promisify(scrypt);

const COOKIE_NAME = 'dcu_admin';
const SESSION_SECONDS = 60 * 60 * 8;

function sessionSecret(): string {
  return process.env.SESSION_SECRET || process.env.ADMIN_JWT_SECRET || '';
}

/**
 * Constant-time password check against ADMIN_PASSWORD.
 *
 * Both sides are run through scrypt with the same salt so the comparison is
 * over equal-length buffers and takes about the same time either way.
 */
export async function checkPassword(candidate: string): Promise<boolean> {
  const expected = process.env.ADMIN_PASSWORD || '';
  if (!expected || !candidate) return false;

  const salt = 'dcu-admin-fixed-salt';
  const [a, b] = await Promise.all([
    scryptAsync(candidate, salt, 32) as Promise<Buffer>,
    scryptAsync(expected, salt, 32) as Promise<Buffer>,
  ]);

  return timingSafeEqual(a, b);
}

/**
 * Session value: an expiry plus an HMAC over it.
 *
 * Deliberately dependency-free — no JWT library needed for a single boolean
 * fact. If this ever needs per-user roles, swap it for a real signed token.
 */
export function createSessionValue(): string {
  const expires = Date.now() + SESSION_SECONDS * 1000;
  const payload = String(expires);
  return `${payload}.${sign(payload)}`;
}

export function isValidSession(value: string | undefined | null): boolean {
  if (!value) return false;

  const [payload, sig] = value.split('.');
  if (!payload || !sig) return false;

  const expected = sign(payload);
  if (!expected || !timingSafeStringEqual(sig, expected)) return false;

  return Number(payload) > Date.now();
}

export function sessionCookie(value: string): string {
  return `${COOKIE_NAME}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_SECONDS}`;
}

export function clearSessionCookie(): string {
  return `${COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`;
}

export function readSessionCookie(
  cookieHeader: string | null | undefined,
): string | undefined {
  if (!cookieHeader) return undefined;

  const match = cookieHeader
    .split(';')
    .map((c) => c.trim())
    .find((c) => c.startsWith(`${COOKIE_NAME}=`));

  return match ? decodeURIComponent(match.slice(COOKIE_NAME.length + 1)) : undefined;
}

function sign(payload: string): string {
  const key = sessionSecret();
  if (!key) return '';
  return createHmac('sha256', key).update(payload).digest('hex');
}

function timingSafeStringEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  return timingSafeEqual(Buffer.from(a), Buffer.from(b));
}
