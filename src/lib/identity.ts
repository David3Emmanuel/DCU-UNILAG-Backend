/**
 * Shared identity fields.
 *
 * Six fields get asked for in more than one place: the volunteer application,
 * the member form, and eventually the Datathon roster. They are the same six
 * questions, so the patterns and the checks live here rather than being
 * re-typed per form — that is how `Join Request.department` ended up as the one
 * variant of `departmentName` that nothing else understood.
 *
 * These fields describe a human, not a login. Nothing here creates an account.
 */

export const NAME_RE = /^[A-Za-z][A-Za-z'\- ]{2,60}$/;
export const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
/** Nigerian mobile, local or international form. */
export const PHONE_RE = /^(\+234|0)[789][01]\d{8}$/;
export const MATRIC_RE = /^\d{8,10}$/;

export const LEVELS = ['l100', 'l200', 'l300', 'l400', 'l500', 'other'] as const;
export type Level = (typeof LEVELS)[number];

export interface IdentityPayload {
  fullName: string;
  email: string;
  phone: string;
  matricNo: string;
  departmentName: string;
  level: string;
  /** Honeypot. A real person never fills this. */
  website: string;
}

export interface IdentityViolation {
  id: string;
  severity: 'hard' | 'soft';
  message: string;
  field: string;
}

const asString = (value: unknown): string => (typeof value === 'string' ? value.trim() : '');

export function sanitizeIdentity(raw: unknown): IdentityPayload {
  const body = (raw ?? {}) as Record<string, unknown>;

  return {
    fullName: asString(body.fullName),
    email: asString(body.email).toLowerCase(),
    phone: asString(body.phone),
    matricNo: asString(body.matricNo),
    departmentName: asString(body.departmentName),
    level: asString(body.level),
    website: asString(body.website),
  };
}

/**
 * The six checks every intake form needs.
 *
 * Messages are written for the person filling the form, since both callers
 * surface them straight into the UI.
 */
export function validateIdentity(payload: IdentityPayload): IdentityViolation[] {
  const violations: IdentityViolation[] = [];
  const fail = (message: string, field: string) =>
    violations.push({ id: 'ID1', severity: 'hard', message, field });

  if (!NAME_RE.test(payload.fullName)) {
    fail('Enter your full name as it should appear on a certificate.', 'fullName');
  }
  if (!EMAIL_RE.test(payload.email)) {
    fail('Enter a valid email address.', 'email');
  }
  if (payload.phone && !PHONE_RE.test(payload.phone)) {
    fail('Enter a valid Nigerian number, e.g. 08031234567.', 'phone');
  }
  if (payload.matricNo && !MATRIC_RE.test(payload.matricNo)) {
    fail('Matric number must be 8–10 digits.', 'matricNo');
  }
  if (!(LEVELS as readonly string[]).includes(payload.level)) {
    fail('Select your level.', 'level');
  }

  return violations;
}
