/**
 * Validation for volunteer applications.
 *
 * Deliberately separate from `lib/rules.ts`. That engine encodes the Datathon's
 * team-composition rules, which share no fields with a volunteer application;
 * generalising it would mean threading a second schema through every check to
 * save nothing. Eight checks is not enough duplication to justify a framework.
 *
 * Severity mirrors the registration engine: `hard` blocks the write, `soft`
 * accepts but flags the row for a human.
 */

/*
 * The six teams from the Call for Volunteers flyer. `publicity` is the stored
 * value for "Content & Publicity" — kept as-is so existing rows stay valid.
 */
export const TEAMS = [
  'publicity',
  'design',
  'sponsorship',
  'welfare',
  'training',
  'programs',
] as const;
export type Team = (typeof TEAMS)[number];

export const CONTRIBUTIONS = [
  'design',
  'logistics',
  'welfare',
  'social',
  'teaching',
  'sponsorship',
  'writing',
] as const;

export const TOOLS = [
  'canva-figma',
  'google-workspace',
  'notion',
  'sheets',
  'python-sql',
  'video-editing',
  'none-yet',
] as const;

export const HOURS = ['one-two', 'three-five', 'five-ten', 'ten-plus'] as const;
export const DAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const;
export const START = ['immediately', 'after-exams', 'next-semester'] as const;
export const FINALE = ['yes', 'no', 'unsure'] as const;

/*
 * Shared identity patterns live in lib/identity.ts, because the member form
 * asks the same six questions. Re-exported so callers of this module keep
 * importing them from here.
 */
export { NAME_RE, EMAIL_RE, PHONE_RE, MATRIC_RE } from './identity';
import { NAME_RE, EMAIL_RE, PHONE_RE, MATRIC_RE } from './identity';

export interface VolunteerViolation {
  id: string;
  severity: 'hard' | 'soft';
  message: string;
  field?: string;
}

export interface VolunteerPayload {
  fullName?: string;
  email?: string;
  phone?: string;
  matricNo?: string;
  departmentName?: string;
  level?: string;
  firstChoiceTeam?: string;
  secondChoiceTeam?: string;
  contributions?: string[];
  tools?: string[];
  experience?: string;
  dcuExperience?: string;
  hoursPerWeek?: string;
  daysAvailable?: string[];
  finaleAvailability?: string;
  startAvailability?: string;
  consentContact?: boolean;
  consentMedia?: boolean;
  website?: string;
}

export interface VolunteerContext {
  /** Emails and matrics already on file, lower-cased and trimmed. */
  existingEmails: Set<string>;
  existingMatrics: Set<string>;
}

export interface VolunteerVerdict {
  ok: boolean;
  violations: VolunteerViolation[];
}

const asString = (value: unknown): string => (typeof value === 'string' ? value.trim() : '');

const asArray = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : [];

/** Trim every string field and coerce the lists, so callers see one shape. */
export function sanitizeVolunteerPayload(raw: unknown): VolunteerPayload {
  const body = (raw ?? {}) as Record<string, unknown>;

  return {
    fullName: asString(body.fullName),
    email: asString(body.email).toLowerCase(),
    phone: asString(body.phone),
    matricNo: asString(body.matricNo),
    departmentName: asString(body.departmentName),
    level: asString(body.level),
    firstChoiceTeam: asString(body.firstChoiceTeam),
    secondChoiceTeam: asString(body.secondChoiceTeam),
    contributions: asArray(body.contributions),
    tools: asArray(body.tools),
    experience: asString(body.experience),
    dcuExperience: asString(body.dcuExperience),
    hoursPerWeek: asString(body.hoursPerWeek),
    daysAvailable: asArray(body.daysAvailable),
    finaleAvailability: asString(body.finaleAvailability),
    startAvailability: asString(body.startAvailability),
    consentContact: body.consentContact === true,
    consentMedia: body.consentMedia === true,
    website: asString(body.website),
  };
}

const inList = (value: string, list: readonly string[]) => list.includes(value);

export function evaluateVolunteerApplication(
  payload: VolunteerPayload,
  ctx: VolunteerContext,
): VolunteerVerdict {
  const violations: VolunteerViolation[] = [];

  const hard = (id: string, message: string, field?: string) =>
    violations.push({ id, severity: 'hard', message, field });
  const soft = (id: string, message: string) =>
    violations.push({ id, severity: 'soft', message });

  // V1, identity
  if (!NAME_RE.test(payload.fullName ?? '')) {
    hard('V1', 'Enter your full name as it should appear on a certificate.', 'fullName');
  }
  if (!EMAIL_RE.test(payload.email ?? '')) {
    hard('V1', 'Enter a valid email address.', 'email');
  }
  if (payload.phone && !PHONE_RE.test(payload.phone)) {
    hard('V1', 'Enter a valid Nigerian number, e.g. 08031234567.', 'phone');
  }
  if (payload.matricNo && !MATRIC_RE.test(payload.matricNo)) {
    hard('V1', 'Matric number must be 8–10 digits.', 'matricNo');
  }
  if (!inList(payload.level ?? '', ['l100', 'l200', 'l300', 'l400', 'l500', 'other'])) {
    hard('V1', 'Select your level.', 'level');
  }

  // V2, team preference
  if (!inList(payload.firstChoiceTeam ?? '', TEAMS)) {
    hard('V2', 'Pick a first-choice team.', 'firstChoiceTeam');
  }
  if (
    payload.secondChoiceTeam &&
    payload.secondChoiceTeam !== 'no-preference' &&
    !inList(payload.secondChoiceTeam, TEAMS)
  ) {
    hard('V2', 'Pick a valid second choice.', 'secondChoiceTeam');
  }
  if (
    payload.secondChoiceTeam &&
    payload.secondChoiceTeam !== 'no-preference' &&
    payload.secondChoiceTeam === payload.firstChoiceTeam
  ) {
    hard('V2', 'Your second choice must differ from your first.', 'secondChoiceTeam');
  }

  // V3, what they want to do
  const contributions = payload.contributions ?? [];
  if (contributions.length === 0) {
    hard('V3', 'Choose at least one kind of work.', 'contributions');
  }
  const unknownContribution = contributions.find((c) => !inList(c, CONTRIBUTIONS));
  if (unknownContribution) {
    hard('V3', 'Unrecognised contribution type.', 'contributions');
  }

  if ((payload.tools ?? []).some((t) => !inList(t, TOOLS))) {
    hard('V3', 'Unrecognised tool.', 'tools');
  }

  // V4, commitment
  if (!inList(payload.hoursPerWeek ?? '', HOURS)) {
    hard('V4', 'Tell us roughly how many hours a week you can give.', 'hoursPerWeek');
  }
  if ((payload.daysAvailable ?? []).some((d) => !inList(d, DAYS))) {
    hard('V4', 'Unrecognised day.', 'daysAvailable');
  }
  if (!inList(payload.finaleAvailability ?? '', FINALE)) {
    hard('V4', 'Let us know about the finale.', 'finaleAvailability');
  }
  if (payload.startAvailability && !inList(payload.startAvailability, START)) {
    hard('V4', 'Unrecognised start date.', 'startAvailability');
  }

  // V5, consent to be contacted is required, media consent is not
  if (!payload.consentContact) {
    hard('V5', 'We need your permission to contact you about your application.', 'consentContact');
  }

  // Soft flags: already on file, worth a human look but not a rejection.
  if (payload.email && ctx.existingEmails.has(payload.email)) {
    soft('S1', 'This email already has an application on file.');
  }
  if (payload.matricNo && ctx.existingMatrics.has(payload.matricNo)) {
    soft('S1', 'This matric number already has an application on file.');
  }

  return { ok: !violations.some((v) => v.severity === 'hard'), violations };
}
