/**
 * Validation for volunteer applications.
 *
 * Identity is **not** validated here. The form requires a member session, so the
 * six identity fields are already on the linked `person` — asking for them again
 * was the duplication this file used to carry. What remains is the part the
 * member form does not cover: which team, what work, how much time.
 *
 * Severity mirrors the registration engine: `hard` blocks the write, `soft`
 * accepts but flags the row for a human.
 */

/*
 * The teams from the Call for Volunteers. `content` and `publicity` were split
 * out of the single "Content & Publicity" team; rows created before the split
 * still carry `publicity`.
 */
export const TEAMS = [
  'content',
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

export interface VolunteerViolation {
  id: string;
  severity: 'hard' | 'soft';
  message: string;
  field?: string;
}

export interface VolunteerPayload {
  firstChoiceTeam?: string;
  secondChoiceTeam?: string;
  contributions?: string[];
  tools?: string[];
  experience?: string;
  dcuExperience?: string;
  hoursPerWeek?: string;
  daysAvailable?: string[];
  consentContact?: boolean;
  consentMedia?: boolean;
  website?: string;
}

export interface VolunteerContext {
  /** The member applying, resolved from their session. */
  personId: number;
  /** People who already have an application on file. */
  existingPersonIds: Set<number>;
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
    firstChoiceTeam: asString(body.firstChoiceTeam),
    secondChoiceTeam: asString(body.secondChoiceTeam),
    contributions: asArray(body.contributions),
    tools: asArray(body.tools),
    experience: asString(body.experience),
    dcuExperience: asString(body.dcuExperience),
    hoursPerWeek: asString(body.hoursPerWeek),
    daysAvailable: asArray(body.daysAvailable),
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

  // V5, consent to be contacted is required, media consent is not
  if (!payload.consentContact) {
    hard('V5', 'We need your permission to contact you about your application.', 'consentContact');
  }

  // Soft flag: a second application from the same person, worth a human look.
  if (ctx.existingPersonIds.has(ctx.personId)) {
    soft('S1', 'This member already has an application on file.');
  }

  return { ok: !violations.some((v) => v.severity === 'hard'), violations };
}
