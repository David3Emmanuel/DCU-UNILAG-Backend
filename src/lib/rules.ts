/**
 * Datathon registration rule engine (server — authoritative).
 *
 * This is the copy that decides. The frontend has a mirror of it in
 * `app/lib/rules.ts` for instant wizard feedback, but every submission is
 * re-evaluated here and this verdict is the one that counts.
 *
 * Rule IDs (H1–H13, S1–S4) trace back to
 * `Datathon Registration Website — Build Spec.md` §6 so a dispute can be
 * resolved by reading the spec rather than the code.
 */

export const TRACK_LABELS: Record<string, string> = {
  ml: 'Machine Learning',
  ds: 'Data Science',
  de: 'Data Engineering',
  da: 'Data Analysis',
  non_data: 'Non-data role',
};

export const DATA_TRACKS = ['ml', 'ds', 'de', 'da'];

export const PHONE_RE = /^(\+234|0)[789][01]\d{8}$/;
export const MATRIC_RE = /^\d{8,10}$/;
export const NAME_RE = /^[A-Za-z][A-Za-z'\- ]{2,60}$/;
export const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
export const TEAM_NAME_RE = /^[A-Za-z0-9][A-Za-z0-9 '\-]{1,29}$/;

export interface RosterEntry {
  position: number;
  isLead: boolean;
  fullName: string;
  email: string;
  phone: string;
  matricNo: string;
  departmentName: string;
  level: string;
  track: string;
  inStudyGroup: boolean;
}

export interface RegistrationPayload {
  eventSlug: string;
  type: 'team' | 'individual';
  teamName?: string;
  leadName: string;
  leadEmail: string;
  leadPhone: string;
  themeRank1?: string;
  themeRank2?: string;
  themeRank3?: string;
  attendance?: string;
  accessibilityNeeds?: string;
  portfolioLinks?: string;
  consentSponsorCv: boolean;
  consentMedia: boolean;
  agreeRules: boolean;
  agreeEligibility: boolean;
  agreeDeadlines: boolean;
  members: RosterEntry[];
  website?: string;
}

export interface RuleViolation {
  id: string;
  severity: 'hard' | 'soft';
  message: string;
  field?: string;
}

export interface RuleVerdict {
  ok: boolean;
  status: 'submitted' | 'query' | 'ineligible';
  violations: RuleViolation[];
}

export interface EventRulesConfig {
  minTeamSize: number;
  maxTeamSize: number;
  maxNonDataMembers: number;
  requiresTrackDiversity: boolean;
  requiresStudyGroup: boolean;
  allowsTeams: boolean;
  allowsIndividuals: boolean;
  closesAt: string | null;
  showThemes: boolean;
}

export interface RuleContext {
  config: EventRulesConfig;
  existingTeamNames: string[];
  conflictingEmails: Set<string>;
  conflictingMatrics: Set<string>;
  confirmedRoster: Map<string, string>;
  recentIpCount: number;
  botCheckPassed: boolean;
  now?: Date;
}

export function normalizeTeamName(name: string): string {
  return (name ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
}

export function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;

  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);

  for (let i = 1; i <= a.length; i++) {
    const curr = [i];
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(curr[j - 1] + 1, prev[j] + 1, prev[j - 1] + cost);
    }
    prev = curr;
  }

  return prev[b.length];
}

export function activeMembers(members: RosterEntry[]): RosterEntry[] {
  return (members ?? []).filter((m) => m?.fullName?.trim() || m?.email?.trim());
}

export function dataMembers(members: RosterEntry[]): RosterEntry[] {
  return activeMembers(members).filter((m) => m.track !== 'non_data');
}

export function distinctDataTracks(members: RosterEntry[]): string[] {
  return [...new Set(dataMembers(members).map((m) => m.track))];
}

export function evaluateRegistration(
  payload: RegistrationPayload,
  ctx: RuleContext,
): RuleVerdict {
  const violations: RuleViolation[] = [];
  const now = ctx.now ?? new Date();
  const cfg = ctx.config;

  const hard = (id: string, message: string, field?: string) =>
    violations.push({ id, severity: 'hard', message, field });
  const soft = (id: string, message: string, field?: string) =>
    violations.push({ id, severity: 'soft', message, field });

  const members = activeMembers(payload.members);
  const isTeam = payload.type === 'team';

  /* ----------------------------- hard blocks ---------------------------- */

  // H1 — registration window
  if (cfg.closesAt && now.getTime() > new Date(cfg.closesAt).getTime()) {
    hard('H1', 'Registration for this event has closed.');
  }

  // H13 — honeypot (silent drop is handled by the controller)
  if (payload.website && payload.website.trim().length > 0) {
    hard('H13', 'Submission rejected.');
  }

  // H2 — team size / individual availability
  if (isTeam) {
    if (!cfg.allowsTeams) {
      hard('H2', 'Team registration is not open for this event.');
    } else if (members.length < cfg.minTeamSize || members.length > cfg.maxTeamSize) {
      hard('H2', `Teams must have ${cfg.minTeamSize}–${cfg.maxTeamSize} members.`, 'members');
    }
  } else if (!cfg.allowsIndividuals) {
    hard('H2', 'Individual registration is not open for this event.');
  }

  // H3 — exactly one lead
  if (members.filter((m) => m.isLead).length !== 1) {
    hard('H3', 'A team must have exactly one lead.', 'members');
  }

  // H4 / H5 / H6
  const nonData = members.filter((m) => m.track === 'non_data');

  if (nonData.length > cfg.maxNonDataMembers) {
    hard(
      'H5',
      `Only ${cfg.maxNonDataMembers} member${
        cfg.maxNonDataMembers === 1 ? '' : 's'
      } from outside the study groups ${
        cfg.maxNonDataMembers === 1 ? 'is' : 'are'
      } allowed per team.`,
      'members',
    );
  }

  // H4 — track diversity.
  //
  // Build spec §6 nuance: a 2-person team with one data member and one non-data
  // member has only ONE data track. The spec recommends treating it as valid
  // because the rule targets monotrack *data* teams. Implemented that way; see
  // docs/open-questions.md for the outstanding ruling from Training.
  if (cfg.requiresTrackDiversity && dataMembers(members).length > 1) {
    if (distinctDataTracks(members).length < 2) {
      hard('H4', 'Your team is all one track. Teams must span at least two tracks.', 'members');
    }
  }

  // H6 — study group
  if (cfg.requiresStudyGroup) {
    const offenders = dataMembers(members).filter((m) => !m.inStudyGroup);
    if (offenders.length > 0) {
      hard(
        'H6',
        `Every member in a data role must be in the study group programme. Check: ${offenders
          .map((m) => m.fullName || 'unnamed member')
          .join(', ')}.`,
        'members',
      );
    }
  }

  // H7 / H8 — duplicates within the registration
  const seenEmails = new Set<string>();
  const seenMatrics = new Set<string>();
  for (const member of members) {
    const email = member.email?.trim().toLowerCase();
    if (email) {
      if (seenEmails.has(email)) hard('H7', 'The same email appears twice on this team.', 'members');
      seenEmails.add(email);
    }
    const matric = member.matricNo?.trim();
    if (matric) {
      if (seenMatrics.has(matric)) {
        hard('H8', 'The same matric number appears twice on this team.', 'members');
      }
      seenMatrics.add(matric);
    }
  }

  // H9 + team-name format
  if (isTeam) {
    const raw = (payload.teamName ?? '').trim();
    if (!raw) {
      hard('H9', 'A team name is required.', 'teamName');
    } else {
      if (!TEAM_NAME_RE.test(raw)) {
        hard(
          'H12',
          'Team name must be 2–30 characters using letters, numbers, spaces, apostrophes or hyphens.',
          'teamName',
        );
      }
      if (ctx.existingTeamNames.map(normalizeTeamName).includes(normalizeTeamName(raw))) {
        hard('H9', 'That team name is taken.', 'teamName');
      }
    }
  }

  // H10 — theme ranks
  if (cfg.showThemes) {
    const ranks = [payload.themeRank1, payload.themeRank2, payload.themeRank3].filter(Boolean) as string[];
    if (ranks.length < 1) hard('H10', 'Rank at least one theme.', 'themeRank1');
    if (ranks.length !== new Set(ranks).size) {
      hard('H10', 'The same theme cannot be ranked twice.', 'themeRank2');
    }
  }

  // H11 — agreements
  if (!payload.agreeRules || !payload.agreeEligibility || !payload.agreeDeadlines) {
    hard('H11', 'All three agreements must be accepted.', 'agreements');
  }

  // H12 — field formats
  members.forEach((m, i) => {
    const row = `Member ${i + 1}`;
    if (!NAME_RE.test((m.fullName ?? '').trim())) {
      hard('H12', `${row}: enter a full name (letters, spaces, apostrophes, hyphens).`, 'members');
    }
    if (!EMAIL_RE.test((m.email ?? '').trim())) {
      hard('H12', `${row}: enter a valid email address.`, 'members');
    }
    if (!PHONE_RE.test((m.phone ?? '').trim())) {
      hard(
        'H12',
        `${row}: enter a valid Nigerian number, e.g. 08031234567 or +2348031234567.`,
        'members',
      );
    }
    if (!MATRIC_RE.test((m.matricNo ?? '').trim())) {
      hard('H12', `${row}: matric number must be 8–10 digits.`, 'members');
    }
  });

  if (payload.leadEmail && !EMAIL_RE.test(payload.leadEmail.trim())) {
    hard('H12', 'Enter a valid lead email address.', 'leadEmail');
  }
  if (payload.leadPhone && !PHONE_RE.test(payload.leadPhone.trim())) {
    hard('H12', 'Enter a valid lead phone number.', 'leadPhone');
  }

  /* ------------------------------ soft flags ---------------------------- */

  if (!ctx.botCheckPassed) {
    soft('S0', 'Automated bot check did not pass; a human should confirm this entry.');
  }

  for (const m of members) {
    const email = (m.email ?? '').trim().toLowerCase();
    const matric = (m.matricNo ?? '').trim();
    if (ctx.conflictingEmails.has(email) || (matric && ctx.conflictingMatrics.has(matric))) {
      soft(
        'S1',
        `${m.fullName || 'A member'} also appears on another registration. This needs a human decision.`,
        'members',
      );
    }
  }

  if (isTeam && payload.teamName) {
    const normalized = normalizeTeamName(payload.teamName);
    const near = ctx.existingTeamNames.find(
      (existing) => levenshtein(normalizeTeamName(existing), normalized) <= 2,
    );
    if (near) soft('S2', `Team name is very close to the existing team "${near}".`);
  }

  for (const m of members) {
    const matric = (m.matricNo ?? '').trim();
    if (!matric) continue;
    const confirmedName = ctx.confirmedRoster.get(matric);
    if (confirmedName && confirmedName.toLowerCase() !== (m.fullName ?? '').trim().toLowerCase()) {
      soft(
        'S3',
        `Matric ${matric} is on a confirmed roster as "${confirmedName}" but is listed here as "${m.fullName}". Possible roster swap.`,
      );
    }
  }

  if (ctx.recentIpCount >= 5) {
    soft('S4', `${ctx.recentIpCount} registrations from this IP in 24h. Possible abuse.`);
  }

  const hasHard = violations.some((v) => v.severity === 'hard');
  const hasSoft = violations.some((v) => v.severity === 'soft');

  return {
    ok: !hasHard,
    status: hasHard ? 'ineligible' : hasSoft ? 'query' : 'submitted',
    violations,
  };
}

export default {
  evaluateRegistration,
  normalizeTeamName,
  levenshtein,
  activeMembers,
  dataMembers,
  distinctDataTracks,
  PHONE_RE,
  MATRIC_RE,
  NAME_RE,
  EMAIL_RE,
  TEAM_NAME_RE,
};
