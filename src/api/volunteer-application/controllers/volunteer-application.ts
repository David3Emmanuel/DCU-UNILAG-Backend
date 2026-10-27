import { factories } from '@strapi/strapi';
import {
  evaluateVolunteerApplication,
  sanitizeVolunteerPayload,
} from '../../../lib/volunteerRules';
import { clientIp } from '../../../lib/tokens';
import { isValidSession, readSessionCookie } from '../../../lib/admin-auth';
import { sendLoggedEmail, volunteerReceivedEmail } from '../../../lib/mailer';

const UID = 'api::volunteer-application.volunteer-application';

const STATUSES = [
  'new',
  'shortlisted',
  'interviewing',
  'accepted',
  'declined',
  'withdrawn',
] as const;

/** Gate for every admin action on this collection. */
function isAdmin(ctx: any): boolean {
  return isValidSession(readSessionCookie(ctx.request.headers?.cookie));
}

export default factories.createCoreController(UID, ({ strapi }) => ({
  /**
   * POST /api/volunteer-application
   *
   * The only public write path. Validation is server-authoritative; the browser
   * copy exists purely for fast feedback and is never trusted.
   */
  async create(ctx) {
    const raw = (ctx.request.body as any)?.data ?? ctx.request.body;
    const payload = sanitizeVolunteerPayload(raw);

    // Honeypot: store nothing, reveal nothing, look like success.
    if (payload.website && payload.website.trim().length > 0) {
      strapi.log.warn('[volunteers] Honeypot triggered; silently dropping.');
      return ctx.send({ ok: true, id: null, status: 'new', violations: [] });
    }

    const existing = await strapi.documents(UID).findMany({
      fields: ['email', 'matricNo'],
      limit: 2000,
    });

    const existingEmails = new Set<string>();
    const existingMatrics = new Set<string>();
    for (const row of existing as any[]) {
      if (row.email) existingEmails.add(String(row.email).trim().toLowerCase());
      if (row.matricNo) existingMatrics.add(String(row.matricNo).trim());
    }

    const verdict = evaluateVolunteerApplication(payload, {
      existingEmails,
      existingMatrics,
    });

    if (!verdict.ok) {
      return ctx.badRequest('Your application did not pass validation.', {
        violations: verdict.violations,
      });
    }

    const softNotes = verdict.violations
      .filter((v) => v.severity === 'soft')
      .map((v) => `[${v.id}] ${v.message}`);

    const created = await strapi.documents(UID).create({
      data: {
        fullName: payload.fullName,
        email: payload.email,
        phone: payload.phone || null,
        matricNo: payload.matricNo || null,
        departmentName: payload.departmentName || null,
        level: payload.level,
        firstChoiceTeam: payload.firstChoiceTeam,
        secondChoiceTeam: payload.secondChoiceTeam || null,
        contributions: payload.contributions ?? [],
        tools: payload.tools ?? [],
        experience: payload.experience || null,
        dcuExperience: payload.dcuExperience || null,
        hoursPerWeek: payload.hoursPerWeek,
        daysAvailable: payload.daysAvailable ?? [],
        finaleAvailability: payload.finaleAvailability,
        startAvailability: payload.startAvailability || null,
        // Both default off; never pre-selected on the client.
        consentContact: payload.consentContact === true,
        consentMedia: payload.consentMedia === true,
        status: 'new',
        reviewNote: softNotes.length > 0 ? softNotes.join('\n') : null,
        submittedAt: new Date().toISOString(),
        sourceIp: clientIp(ctx),
      } as never,
    });

    // Acknowledge immediately. The success screen only exists until the tab
    // closes, and "did that go through?" is the first thing people ask.
    // A failed send is logged by the outbox and never fails the application.
    await sendLoggedEmail({
      strapi,
      to: payload.email ?? '',
      ...volunteerReceivedEmail({
        fullName: payload.fullName ?? '',
        firstChoiceTeam: payload.firstChoiceTeam ?? '',
        secondChoiceTeam: payload.secondChoiceTeam,
        hoursPerWeek: payload.hoursPerWeek,
      }),
      template: 'volunteer.received',
    });

    return ctx.send({
      ok: true,
      id: (created as any).documentId,
      status: 'new',
      violations: verdict.violations,
    });
  },
  /**
   * GET /api/admin/volunteer-application?status=...
   */
  async adminList(ctx) {
    if (!isAdmin(ctx)) return ctx.unauthorized('Admin session required.');

    const status = typeof ctx.query?.status === 'string' ? ctx.query.status : '';
    const filters = status && (STATUSES as readonly string[]).includes(status)
      ? { status: { $eq: status } }
      : {};

    const rows = await strapi.documents(UID).findMany({
      filters: filters as never,
      sort: 'submittedAt:desc',
      limit: 500,
    });

    return ctx.send({
      ok: true,
      applications: (rows as any[]).map((row) => ({
        documentId: row.documentId,
        fullName: row.fullName,
        email: row.email,
        phone: row.phone,
        matricNo: row.matricNo,
        departmentName: row.departmentName,
        level: row.level,
        firstChoiceTeam: row.firstChoiceTeam,
        secondChoiceTeam: row.secondChoiceTeam,
        contributions: row.contributions ?? [],
        tools: row.tools ?? [],
        experience: row.experience,
        dcuExperience: row.dcuExperience,
        hoursPerWeek: row.hoursPerWeek,
        daysAvailable: row.daysAvailable ?? [],
        finaleAvailability: row.finaleAvailability,
        startAvailability: row.startAvailability,
        consentContact: row.consentContact,
        consentMedia: row.consentMedia,
        status: row.status,
        reviewNote: row.reviewNote,
        submittedAt: row.submittedAt,
      })),
    });
  },

  /**
   * PATCH /api/admin/volunteer-application/:documentId
   *
   * Every status change requires a note, matching the registration review
   * surface. There is no way to move a row silently.
   */
  async adminUpdateStatus(ctx) {
    if (!isAdmin(ctx)) return ctx.unauthorized('Admin session required.');

    const documentId = ctx.params?.documentId;
    if (!documentId) return ctx.badRequest('A documentId is required.');

    const body = (ctx.request.body as any)?.data ?? ctx.request.body ?? {};
    const status = String(body.status ?? '').trim();
    const note = String(body.note ?? '').trim();

    if (!(STATUSES as readonly string[]).includes(status)) {
      return ctx.badRequest(`Status must be one of: ${STATUSES.join(', ')}.`);
    }
    if (note.length < 3) {
      return ctx.badRequest('Add a short note explaining the change.');
    }

    const existing = await strapi.documents(UID).findOne({ documentId });
    if (!existing) return ctx.notFound();

    await strapi.documents(UID).update({
      documentId,
      data: { status, reviewNote: note } as never,
    });

    return ctx.send({ ok: true, documentId, status });
  },

  /**
   * DELETE /api/admin/volunteer-application/:documentId
   *
   * Exists so test rows and duplicates can be removed without the CMS panel.
   * The registration engine has no equivalent, which is why cleaning up its
   * test data needed the Strapi admin.
   */
  async adminDelete(ctx) {
    if (!isAdmin(ctx)) return ctx.unauthorized('Admin session required.');

    const documentId = ctx.params?.documentId;
    if (!documentId) return ctx.badRequest('A documentId is required.');

    const existing = await strapi.documents(UID).findOne({ documentId });
    if (!existing) return ctx.notFound();

    await strapi.documents(UID).delete({ documentId });

    return ctx.send({ ok: true, documentId, deleted: true });
  },
}));
