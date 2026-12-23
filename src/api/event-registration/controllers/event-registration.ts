import { factories } from '@strapi/strapi';
import {
  evaluateRegistration,
  normalizeTeamName,
  type EventRulesConfig,
  type RegistrationPayload,
  type RosterEntry,
} from '../../../lib/rules';
import { clientIp, generateToken, hashToken } from '../../../lib/tokens';
import {
  checkPassword,
  clearSessionCookie,
  createSessionValue,
  isValidSession,
  readSessionCookie,
  sessionCookie,
} from '../../../lib/admin-auth';
import {
  drainEmailQueue,
  memberConsentEmail,
  sendLoggedEmail,
  statusChangeEmail,
  teamSummaryEmail,
  volunteerReceivedEmail,
  volunteerInterviewInviteEmail,
  volunteerWelcomeEmail,
  volunteerDeclineEmail,
} from '../../../lib/mailer';
import { interviewBookingUrl, teamLabel } from '../../../lib/calcom';
import { volunteerLinks } from '../../../lib/volunteer-onboarding';
import { issueMagicLink } from '../../../lib/member-auth';
import { renderMagicLink } from '../../../lib/email-layout';
import { toCsv } from '../../../lib/csv';

const SITE_URL = () => (process.env.CLIENT_URL || 'http://localhost:5173').replace(/\/+$/, '');

/** Gate for every /admin/* action. */
function isAdmin(ctx: any): boolean {
  return isValidSession(readSessionCookie(ctx.request.headers?.cookie));
}

/**
 * Sample content for previewing a template through the real outbox.
 *
 * Sending it to yourself is the only honest preview: it exercises the same
 * rendering, the same provider and the same mail client that a real applicant
 * will see, rather than a browser approximation of them.
 */
function buildTestEmail(template: string): { subject: string; text: string; html?: string } {
  if (template === 'volunteer.received') {
    return volunteerReceivedEmail({
      fullName: 'Amaka Okonkwo',
      firstChoiceTeam: 'sponsorship',
      secondChoiceTeam: 'publicity',
      hoursPerWeek: 'three-five',
    });
  }

  if (template === 'volunteer.interview_invite') {
    return volunteerInterviewInviteEmail({
      fullName: 'Amaka Okonkwo',
      team: teamLabel('programs'),
      bookingUrl: interviewBookingUrl('programs') ?? '',
    });
  }

  if (template === 'volunteer.welcome') {
    const links = volunteerLinks();
    return volunteerWelcomeEmail({
      fullName: 'Amaka Okonkwo',
      team: 'Content',
      whatsappUrl: links.whatsapp,
      calendarUrl: links.calendar,
    });
  }

  if (template === 'volunteer.decline') {
    return volunteerDeclineEmail({ fullName: 'Amaka Okonkwo' });
  }

  if (template === 'auth.magic_link') {
    const link = `${SITE_URL()}/auth/verify?token=PREVIEW-TOKEN`;
    return {
      subject: 'Your Data Community, UNILAG sign-in link',
      text: [
        'Hi Amaka,',
        '',
        'Use this link to sign in. It expires in 15 minutes, and only works once.',
        '',
        link,
        '',
        "If you didn't ask for this, ignore it. Nothing changes, and the link expires on its own.",
        '',
        'Data Community, UNILAG',
      ].join('\n'),
      html: renderMagicLink({ fullName: 'Amaka Okonkwo', link, minutes: 15 }),
    };
  }

  return {
    subject: 'Data Community, UNILAG · test send',
    text: [
      'This is a test send from the Data Community, UNILAG site.',
      '',
      'If you are reading it, the outbox, Resend and the sending domain are all working.',
      '',
      'Data Community, UNILAG',
    ].join('\n'),
  };
}

/**
 * Loads the rule configuration for an event plus the cross-registration
 * context the soft flags need.
 */
async function loadRuleContext(strapi: any, event: any, ip: string) {
  const registrations = await strapi
    .documents('api::event-registration.event-registration')
    .findMany({
      filters: { event: { documentId: { $eq: event.documentId } } },
      populate: { members: true },
      limit: 500,
    });

  const dayAgo = Date.now() - 24 * 60 * 60 * 1000;

  const existingTeamNames: string[] = [];
  const conflictingEmails = new Set<string>();
  const conflictingMatrics = new Set<string>();
  const confirmedRoster = new Map<string, string>();
  let recentIpCount = 0;

  for (const reg of registrations) {
    if (reg.teamName) existingTeamNames.push(String(reg.teamName));

    const isConfirmed = reg.reviewStatus === 'confirmed';

    for (const member of reg.members ?? []) {
      if (member.email) conflictingEmails.add(String(member.email).trim().toLowerCase());
      if (member.matricNo) conflictingMatrics.add(String(member.matricNo).trim());
      if (isConfirmed && member.matricNo) {
        confirmedRoster.set(String(member.matricNo).trim(), String(member.fullName ?? ''));
      }
    }

    if (ip && reg.createdIp === ip && reg.createdAt && new Date(reg.createdAt).getTime() > dayAgo) {
      recentIpCount += 1;
    }
  }

  const config: EventRulesConfig = {
    minTeamSize: event.minTeamSize ?? 2,
    maxTeamSize: event.maxTeamSize ?? 5,
    maxNonDataMembers: event.maxNonDataMembers ?? 1,
    requiresTrackDiversity: event.requiresTrackDiversity !== false,
    requiresStudyGroup: event.requiresStudyGroup !== false,
    allowsTeams: event.allowsTeams !== false,
    allowsIndividuals: event.allowsIndividuals !== false,
    closesAt: event.closesAt ?? null,
    showThemes: event.showThemes !== false,
  };

  return {
    config,
    existingTeamNames,
    conflictingEmails,
    conflictingMatrics,
    confirmedRoster,
    recentIpCount,
    botCheckPassed: true,
  };
}

/** Strip anything the client shouldn't be able to set, and normalise types. */
function sanitizePayload(raw: any): RegistrationPayload {
  const members: RosterEntry[] = Array.isArray(raw?.members)
    ? raw.members.slice(0, 10).map((m: any, i: number) => ({
        position: Number(m?.position ?? i + 1),
        isLead: Boolean(m?.isLead),
        fullName: String(m?.fullName ?? '').slice(0, 80),
        email: String(m?.email ?? '').slice(0, 160),
        phone: String(m?.phone ?? '').slice(0, 20),
        matricNo: String(m?.matricNo ?? '').slice(0, 12),
        departmentName: String(m?.departmentName ?? '').slice(0, 120),
        level: String(m?.level ?? '').slice(0, 8),
        track: String(m?.track ?? ''),
        inStudyGroup: Boolean(m?.inStudyGroup),
      }))
    : [];

  return {
    eventSlug: String(raw?.eventSlug ?? ''),
    type: raw?.type === 'individual' ? 'individual' : 'team',
    teamName: raw?.teamName ? String(raw.teamName).slice(0, 60) : undefined,
    leadName: String(raw?.leadName ?? '').slice(0, 80),
    leadEmail: String(raw?.leadEmail ?? '').slice(0, 160),
    leadPhone: String(raw?.leadPhone ?? '').slice(0, 20),
    themeRank1: raw?.themeRank1 ? String(raw.themeRank1) : undefined,
    themeRank2: raw?.themeRank2 ? String(raw.themeRank2) : undefined,
    themeRank3: raw?.themeRank3 ? String(raw.themeRank3) : undefined,
    attendance: raw?.attendance ? String(raw.attendance) : undefined,
    accessibilityNeeds: raw?.accessibilityNeeds
      ? String(raw.accessibilityNeeds).slice(0, 500)
      : undefined,
    portfolioLinks: raw?.portfolioLinks ? String(raw.portfolioLinks).slice(0, 1000) : undefined,
    consentSponsorCv: Boolean(raw?.consentSponsorCv),
    consentMedia: Boolean(raw?.consentMedia),
    agreeRules: Boolean(raw?.agreeRules),
    agreeEligibility: Boolean(raw?.agreeEligibility),
    agreeDeadlines: Boolean(raw?.agreeDeadlines),
    members,
    website: raw?.website ? String(raw.website) : '',
  };
}

export default factories.createCoreController(
  'api::event-registration.event-registration',
  ({ strapi }) => ({
    /**
     * POST /api/registrations
     *
     * Runs the full rule set and creates the registration + roster. Returns only
     * the raw edit token; what's stored is its SHA-256 hash.
     */
    async create(ctx) {
      const raw = (ctx.request.body as any)?.data ?? ctx.request.body;
      const payload = sanitizePayload(raw);

      // H13 honeypot: accept the request shape but store nothing and do not
      // reveal that the submission was detected.
      if (payload.website && payload.website.trim().length > 0) {
        strapi.log.warn('[registrations] Honeypot triggered; silently dropping.');
        return ctx.send({ ok: true, id: null, editToken: null, status: 'submitted', violations: [] });
      }

      const events = await strapi.documents('api::event.event').findMany({
        filters: { slug: { $eq: payload.eventSlug } },
        populate: { themes: true },
        limit: 1,
      });

      const event = events[0];
      if (!event) return ctx.badRequest('That event could not be found.');

      const ip = clientIp(ctx);
      const ruleCtx = await loadRuleContext(strapi, event, ip);
      const verdict = evaluateRegistration(payload, ruleCtx);

      if (!verdict.ok) {
        return ctx.badRequest('Your registration did not pass validation.', {
          violations: verdict.violations,
        });
      }

      const editToken = generateToken();
      const memberTokens = payload.members.map(() => generateToken());

      const created = await strapi
        .documents('api::event-registration.event-registration')
        .create({
          data: {
            event: event.documentId,
            type: payload.type,
            teamName: payload.teamName ?? null,
            teamNameNormalized: payload.teamName ? normalizeTeamName(payload.teamName) : null,
            reviewStatus: verdict.status,
            leadName: payload.leadName,
            leadEmail: payload.leadEmail,
            leadPhone: payload.leadPhone,
            themeRank1: payload.themeRank1 ?? null,
            themeRank2: payload.themeRank2 ?? null,
            themeRank3: payload.themeRank3 ?? null,
            attendance: payload.attendance ?? null,
            accessibilityNeeds: payload.accessibilityNeeds ?? 'N/A',
            portfolioLinks: payload.portfolioLinks ?? null,
            consentSponsorCv: payload.consentSponsorCv,
            consentMedia: payload.consentMedia,
            agreeRules: payload.agreeRules,
            agreeEligibility: payload.agreeEligibility,
            agreeDeadlines: payload.agreeDeadlines,
            editTokenHash: hashToken(editToken),
            createdIp: ip,
            submittedAt: new Date().toISOString(),
          } as never,
        });

      for (let i = 0; i < payload.members.length; i += 1) {
        const member = payload.members[i];
        await strapi.documents('api::registration-member.registration-member').create({
          data: {
            registration: created.documentId,
            position: member.position,
            isLead: member.isLead,
            fullName: member.fullName,
            email: member.email,
            phone: member.phone,
            matricNo: member.matricNo,
            departmentName: member.departmentName,
            level: member.level || null,
            track: member.track,
            inStudyGroup: member.inStudyGroup,
            memberTokenHash: hashToken(memberTokens[i]),
          } as never,
        });
      }

      // Audit trail: the submission itself is a review event.
      await strapi.documents('api::review-event.review-event').create({
        data: {
          registration: created.documentId,
          actor: 'system',
          fromStatus: null,
          toStatus: verdict.status,
          note:
            verdict.violations.length > 0
              ? verdict.violations.map((v) => `[${v.id}] ${v.message}`).join('\n')
              : 'Passed all hard rules with no soft flags.',
        } as never,
      });

      const site = SITE_URL();
      const editUrl = `${site}/register/edit/${editToken}`;

      const summary = teamSummaryEmail({
        leadName: payload.leadName,
        teamName: payload.teamName ?? payload.leadName,
        eventName: event.name,
        memberCount: payload.members.length,
        editUrl,
        closesAt: event.closesAt,
        whatsappUrl: process.env.PARTICIPANT_WHATSAPP_URL,
      });

      await sendLoggedEmail({
        strapi,
        to: payload.leadEmail,
        subject: summary.subject,
        text: summary.text,
        template: 'registration.submitted.lead',
        registrationDocumentId: created.documentId,
      });

      // Email every member. This is the point of the build, it is what makes
      // consent real and it is the thing a Google Form cannot do.
      for (let i = 0; i < payload.members.length; i += 1) {
        const member = payload.members[i];
        if (!member.email) continue;

        const consent = memberConsentEmail({
          memberName: member.fullName,
          teamName: payload.teamName ?? 'your team',
          leadName: payload.leadName,
          eventName: event.name,
          details: [
            `Name: ${member.fullName}`,
            `Email: ${member.email}`,
            `Phone: ${member.phone}`,
            `Matric: ${member.matricNo}`,
            `Department: ${member.departmentName}`,
            `Level: ${member.level}`,
            `Track: ${member.track}`,
            `In study group: ${member.inStudyGroup ? 'yes' : 'no'}`,
          ],
          withdrawUrl: `${site}/register/withdraw/${memberTokens[i]}`,
        });

        await sendLoggedEmail({
          strapi,
          to: member.email,
          subject: consent.subject,
          text: consent.text,
          template: 'registration.submitted.member',
          registrationDocumentId: created.documentId,
        });
      }

      return ctx.send({
        ok: true,
        id: created.documentId,
        editToken,
        status: verdict.status,
        violations: verdict.violations,
      });
    },

    /**
     * POST /api/registrations/validate
     *
     * Dry run for the wizard. Uses the same engine as `create`, so the client
     * can never be told something is fine and then have it rejected.
     */
    async validate(ctx) {
      const raw = (ctx.request.body as any)?.data ?? ctx.request.body;
      const payload = sanitizePayload(raw);

      const events = await strapi.documents('api::event.event').findMany({
        filters: { slug: { $eq: payload.eventSlug } },
        limit: 1,
      });

      const event = events[0];
      if (!event) return ctx.badRequest('That event could not be found.');

      const ruleCtx = await loadRuleContext(strapi, event, clientIp(ctx));
      return ctx.send(evaluateRegistration(payload, ruleCtx));
    },

    /**
     * GET /api/registrations/lookup?token=...
     *
     * 404 on anything invalid, never confirms whether a token merely exists.
     */
    async lookup(ctx) {
      const token = String((ctx.query as any)?.token ?? '');
      if (!token) return ctx.notFound();

      const found = await strapi
        .documents('api::event-registration.event-registration')
        .findMany({
          filters: { editTokenHash: { $eq: hashToken(token) } },
          populate: { members: true, event: true },
          limit: 1,
        });

      const registration = found[0];
      if (!registration) return ctx.notFound();

      return ctx.send({ ok: true, registration });
    },

    /**
     * PATCH /api/registrations/update
     * Body: { token, ...payload }
     *
     * Re-runs the entire rule set. Editing stays open until the event closes.
     */
    async update(ctx) {
      const body = (ctx.request.body as any)?.data ?? ctx.request.body;
      const token = String(body?.token ?? '');
      if (!token) return ctx.notFound();

      const found = await strapi
        .documents('api::event-registration.event-registration')
        .findMany({
          filters: { editTokenHash: { $eq: hashToken(token) } },
          populate: { members: true },
          limit: 1,
        });

      const existing = found[0];
      if (!existing) return ctx.notFound();

      const events = await strapi.documents('api::event.event').findMany({
        filters: { slug: { $eq: String(body?.eventSlug ?? '') } },
        limit: 1,
      });
      const event = events[0];
      if (!event) return ctx.badRequest('That event could not be found.');

      const payload = sanitizePayload({ ...body, eventSlug: event.slug });
      const ruleCtx = await loadRuleContext(strapi, event, clientIp(ctx));
      const verdict = evaluateRegistration(payload, ruleCtx);

      if (!verdict.ok) {
        return ctx.badRequest('Your changes did not pass validation.', {
          violations: verdict.violations,
        });
      }

      await strapi.documents('api::event-registration.event-registration').update({
        documentId: existing.documentId,
        data: {
          type: payload.type,
          teamName: payload.teamName ?? null,
          teamNameNormalized: payload.teamName ? normalizeTeamName(payload.teamName) : null,
          reviewStatus: verdict.status,
          leadName: payload.leadName,
          leadEmail: payload.leadEmail,
          leadPhone: payload.leadPhone,
          themeRank1: payload.themeRank1 ?? null,
          themeRank2: payload.themeRank2 ?? null,
          themeRank3: payload.themeRank3 ?? null,
          attendance: payload.attendance ?? null,
          accessibilityNeeds: payload.accessibilityNeeds ?? 'N/A',
          portfolioLinks: payload.portfolioLinks ?? null,
          consentSponsorCv: payload.consentSponsorCv,
          consentMedia: payload.consentMedia,
        } as never,
      });

      // Replace the roster wholesale: easier to reason about than diffing, and
      // the roster is at most five rows.
      for (const member of existing.members ?? []) {
        await strapi
          .documents('api::registration-member.registration-member')
          .delete({ documentId: (member as any).documentId });
      }

      for (const member of payload.members) {
        await strapi.documents('api::registration-member.registration-member').create({
          data: {
            registration: existing.documentId,
            position: member.position,
            isLead: member.isLead,
            fullName: member.fullName,
            email: member.email,
            phone: member.phone,
            matricNo: member.matricNo,
            departmentName: member.departmentName,
            level: member.level || null,
            track: member.track,
            inStudyGroup: member.inStudyGroup,
          } as never,
        });
      }

      await strapi.documents('api::review-event.review-event').create({
        data: {
          registration: existing.documentId,
          actor: 'lead (edit token)',
          fromStatus: existing.reviewStatus,
          toStatus: verdict.status,
          note: 'Roster edited by the lead before the deadline.',
        } as never,
      });

      return ctx.send({ ok: true, status: verdict.status, violations: verdict.violations });
    },

    /**
     * POST /api/registrations/withdraw
     * Body: { token } · a member token.
     */
    async withdraw(ctx) {
      const body = (ctx.request.body as any)?.data ?? ctx.request.body;
      const token = String(body?.token ?? '');
      if (!token) return ctx.notFound();

      const matches = await strapi
        .documents('api::registration-member.registration-member')
        .findMany({
          filters: { memberTokenHash: { $eq: hashToken(token) } },
          populate: { registration: { populate: { members: true, event: true } } },
          limit: 1,
        });

      const member = matches[0];
      if (!member) return ctx.notFound();

      await strapi.documents('api::registration-member.registration-member').update({
        documentId: member.documentId,
        data: { withdrawnAt: new Date().toISOString() } as never,
      });

      const registration = (member as any).registration;
      const remaining = (registration?.members ?? []).filter(
        (m: any) => m.documentId !== member.documentId && !m.withdrawnAt,
      );

      const minSize = registration?.event?.minTeamSize ?? 2;
      const teamCollapsed = registration?.type === 'team' && remaining.length < minSize;

      if (teamCollapsed) {
        await strapi.documents('api::event-registration.event-registration').update({
          documentId: registration.documentId,
          data: { reviewStatus: 'withdrawn' } as never,
        });
      }

      await strapi.documents('api::review-event.review-event').create({
        data: {
          registration: registration.documentId,
          actor: `member (${member.fullName})`,
          fromStatus: registration.reviewStatus,
          toStatus: teamCollapsed ? 'withdrawn' : registration.reviewStatus,
          note: `${member.fullName} withdrew from the roster.`,
        } as never,
      });

      if (registration?.leadEmail) {
        const alert = statusChangeEmail({
          leadName: registration.leadName ?? 'there',
          teamName: registration.teamName ?? 'your team',
          eventName: registration.event?.name ?? 'the event',
          toStatus: teamCollapsed ? 'withdrawn' : registration.reviewStatus,
          note: `${member.fullName} has withdrawn from your team.${
            teamCollapsed
              ? ` The team is now below the minimum size of ${minSize}, so the whole entry has been withdrawn.`
              : ''
          }`,
        });

        await sendLoggedEmail({
          strapi,
          to: registration.leadEmail,
          subject: alert.subject,
          text: alert.text,
          template: 'registration.withdrawal.lead',
          registrationDocumentId: registration.documentId,
        });
      }

      return ctx.send({ ok: true, teamCollapsed });
    },

    /* ------------------------------------------------------------------ *
     * Admin surface (session-authenticated via the shared admin password)
     * ------------------------------------------------------------------ */

    /** POST /api/admin/session  { password } */
    async adminLogin(ctx) {
      const body = (ctx.request.body as any)?.data ?? ctx.request.body;
      const password = String(body?.password ?? '');

      if (!(await checkPassword(password))) {
        // Deliberately vague: do not distinguish "wrong password" from
        // "no password configured".
        return ctx.unauthorized('Incorrect password.');
      }

      ctx.set('Set-Cookie', sessionCookie(createSessionValue()));
      return ctx.send({ ok: true });
    },

    /** DELETE /api/admin/session */
    async adminLogout(ctx) {
      ctx.set('Set-Cookie', clearSessionCookie());
      return ctx.send({ ok: true });
    },

    /** GET /api/admin/session */
    async adminCheck(ctx) {
      const session = readSessionCookie(ctx.request.headers.cookie);
      return ctx.send({ ok: true, authenticated: isValidSession(session) });
    },

    /** GET /api/admin/registrations?status=... */
    async adminList(ctx) {
      if (!isAdmin(ctx)) return ctx.unauthorized();

      const status = (ctx.query as any)?.status;

      const registrations = await strapi
        .documents('api::event-registration.event-registration')
        .findMany({
          // The query param is `status` (public shape); the stored attribute is
          // `reviewStatus` because Strapi reserves `status`.
          filters: status
            ? ({ reviewStatus: { $eq: String(status) } } as never)
            : ({} as never),
          populate: { members: true, event: true },
          sort: ['submittedAt:desc'],
          limit: 200,
        });

      return ctx.send({
        ok: true,
        registrations: registrations.map((reg: any) => {
          const active = (reg.members ?? []).filter((m: any) => !m.withdrawnAt);
          return {
            ...reg,
            // The admin page reads `status`; expose it under that name so the
            // REST contract is unchanged by the storage rename.
            status: reg.reviewStatus,
            memberCount: active.length,
            dataTracks: [
              ...new Set(active.filter((m: any) => m.track !== 'non_data').map((m: any) => m.track)),
            ],
            nonDataCount: active.filter((m: any) => m.track === 'non_data').length,
          };
        }),
      });
    },

    /** PATCH /api/admin/registrations/:documentId */
    async adminUpdateStatus(ctx) {
      if (!isAdmin(ctx)) return ctx.unauthorized();

      const { documentId } = ctx.params as { documentId: string };
      const body = (ctx.request.body as any)?.data ?? ctx.request.body;
      const toStatus = String(body?.status ?? '');
      const note = body?.note ? String(body.note) : null;
      const actor = String(body?.actor ?? 'admin');

      const allowed = ['submitted', 'query', 'confirmed', 'ineligible', 'withdrawn'];
      if (!allowed.includes(toStatus)) {
        return ctx.badRequest(`status must be one of: ${allowed.join(', ')}`);
      }

      const existing: any = await strapi
        .documents('api::event-registration.event-registration')
        .findOne({ documentId, populate: { event: true } });

      if (!existing) return ctx.notFound();

      await strapi.documents('api::event-registration.event-registration').update({
        documentId,
        data: { reviewStatus: toStatus } as never,
      });

      await strapi.documents('api::review-event.review-event').create({
        data: {
          registration: documentId,
          actor,
          fromStatus: existing.reviewStatus,
          toStatus,
          note,
        } as never,
      });

      if (existing.leadEmail && ['confirmed', 'query', 'ineligible'].includes(toStatus)) {
        const mail = statusChangeEmail({
          leadName: existing.leadName ?? 'there',
          teamName: existing.teamName ?? 'your team',
          eventName: existing.event?.name ?? 'the event',
          toStatus,
          note,
        });

        await sendLoggedEmail({
          strapi,
          to: existing.leadEmail,
          subject: mail.subject,
          text: mail.text,
          template: `registration.status.${toStatus}`,
          registrationDocumentId: documentId,
        });
      }

      return ctx.send({ ok: true });
    },

    /**
     * GET /api/admin/registrations/export.csv
     *
     * Spreadsheet of the confirmed set. CSV injection is neutralised by
     * prefixing formula-triggering characters with an apostrophe.
     */
    async adminExportCsv(ctx) {
      if (!isAdmin(ctx)) return ctx.unauthorized();

      const registrations = await strapi
        .documents('api::event-registration.event-registration')
        .findMany({
          filters: { reviewStatus: { $eq: 'confirmed' } },
          populate: { members: true, event: true },
          sort: ['teamName:asc'],
          limit: 1000,
        });

      const headers = [
        'team_name',
        'type',
        'status',
        'member_position',
        'is_lead',
        'full_name',
        'email',
        'phone',
        'matric_no',
        'department',
        'level',
        'track',
        'in_study_group',
        'lead_email',
      ];

      const rows: string[][] = [];

      for (const reg of registrations as any[]) {
        const members = (reg.members ?? []).filter((m: any) => !m.withdrawnAt);
        for (const member of members) {
          rows.push([
            reg.teamName ?? '',
            reg.type,
            reg.reviewStatus,
            String(member.position),
            member.isLead ? 'yes' : 'no',
            member.fullName,
            member.email,
            member.phone,
            member.matricNo,
            member.departmentName,
            member.level,
            member.track,
            member.inStudyGroup ? 'yes' : 'no',
            reg.leadEmail ?? '',
          ]);
        }
      }

      const csv = toCsv(headers, rows);

      ctx.set('Content-Type', 'text/csv; charset=utf-8');
      ctx.set('Content-Disposition', 'attachment; filename="registrations-confirmed.csv"');
      return ctx.send(csv);
    },

    /**
     * POST /api/admin/email/drain
     *
     * Retries anything queued or waiting for its next attempt, `auth` before
     * `bulk`. Safe to call on a schedule: the outbox is the source of truth, so
     * a duplicate call sends nothing twice — a row only leaves `queued` once it
     * has been marked `sent` or `failed`.
     */
    async adminDrainEmail(ctx) {
      if (!isAdmin(ctx)) return ctx.unauthorized('Admin session required.');

      const result = await drainEmailQueue(strapi, 25);
      return ctx.send({ ok: true, ...result });
    },

    /**
     * POST /api/admin/email/test
     *
     * One message through the real outbox, so deliverability can be verified
     * without waiting for a registration or an application.
     */
    async adminTestEmail(ctx) {
      if (!isAdmin(ctx)) return ctx.unauthorized('Admin session required.');

      const body = (ctx.request.body as any)?.data ?? ctx.request.body ?? {};
      const to = String(body.to ?? '').trim();
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(to)) {
        return ctx.badRequest('Provide a valid `to` address.');
      }

      const template = String(body.template ?? 'system.test');
      const preview = buildTestEmail(template);

      const result = await sendLoggedEmail({
        strapi,
        to,
        subject: preview.subject,
        text: preview.text,
        html: preview.html,
        template: `test.${template}`,
      });

      return ctx.send({ ok: true, template, ...result });
    },

    /**
     * POST /api/admin/email/send
     *
     * Send arbitrary copy through the outbox. One-off messages to applicants
     * (a scheduling correction, a decision) get the same logging, retry and
     * daily ceiling as templated mail, instead of going through someone's
     * personal inbox where nothing records that it was sent.
     */
    async adminSendEmail(ctx) {
      if (!isAdmin(ctx)) return ctx.unauthorized('Admin session required.');

      const body = (ctx.request.body as any)?.data ?? ctx.request.body ?? {};
      const to = String(body.to ?? '').trim();
      const subject = String(body.subject ?? '').trim();
      const text = String(body.text ?? '').trim();
      const html = body.html ? String(body.html) : undefined;

      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(to)) {
        return ctx.badRequest('Provide a valid `to` address.');
      }
      if (!subject || !text) {
        return ctx.badRequest('Provide `subject` and `text`.');
      }

      const result = await sendLoggedEmail({
        strapi,
        to,
        subject,
        text,
        html,
        template: 'admin.custom',
      });

      return ctx.send({ ok: true, to, ...result });
    },

    /**
     * POST /api/admin/auth/link
     *
     * Issues a fresh sign-in link for a member and returns it, without sending
     * email. This is the support path for "I never got the link", and the way to
     * test sign-in when delivery is suspect.
     *
     * It has to *issue* rather than reveal: only the token's hash is stored, so
     * nothing can hand back a link that was already emailed.
     */
    async adminIssueLoginLink(ctx) {
      if (!isAdmin(ctx)) return ctx.unauthorized('Admin session required.');

      const body = (ctx.request.body as any)?.data ?? ctx.request.body ?? {};
      const email = String(body.email ?? '').trim().toLowerCase();
      if (!email) return ctx.badRequest('Provide an email address.');

      const issued = await issueMagicLink(strapi, email, { sendEmail: false });
      if (!issued) return ctx.notFound('No member holds that address.');

      return ctx.send({ ok: true, ...issued });
    },
  }),
);

