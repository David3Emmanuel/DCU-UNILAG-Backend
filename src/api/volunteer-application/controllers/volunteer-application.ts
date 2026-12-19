import { factories } from '@strapi/strapi';
import {
  TEAMS,
  evaluateVolunteerApplication,
  sanitizeVolunteerPayload,
} from '../../../lib/volunteerRules';
import { clientIp } from '../../../lib/tokens';
import { isValidSession, readSessionCookie } from '../../../lib/admin-auth';
import { currentMember } from '../../../lib/member-auth';
import { sendLoggedEmail, volunteerReceivedEmail, volunteerInterviewInviteEmail, volunteerWelcomeEmail, volunteerDeclineEmail } from '../../../lib/mailer';
import { interviewBookingUrl, teamLabel } from '../../../lib/calcom';
import { volunteerLinks } from '../../../lib/volunteer-onboarding';
import { toCsv } from '../../../lib/csv';
import { volunteerClosesAt, volunteerClosesLabel, volunteerWindowOpen } from '../../../lib/volunteer-window';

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
    /*
     * The window closes on a date, and the server enforces it. The form's own
     * state is a convenience; without this check a direct POST would keep
     * creating applications long after the acknowledgement email told people
     * the window was shut.
     */
    if (!volunteerWindowOpen()) {
      return ctx.forbidden(
        `Volunteer applications closed on ${volunteerClosesLabel()}.`,
      );
    }

    /*
     * A member session is required. Identity comes from the linked `person`, so
     * this form never asks for a name or email — that was the duplication the
     * member form exists to remove.
     */
    const person = await currentMember(strapi, ctx);
    if (!person) {
      return ctx.unauthorized('Sign in to apply.');
    }

    const raw = (ctx.request.body as any)?.data ?? ctx.request.body;
    const payload = sanitizeVolunteerPayload(raw);

    // Honeypot: store nothing, reveal nothing, look like success.
    if (payload.website && payload.website.trim().length > 0) {
      strapi.log.warn('[volunteers] Honeypot triggered; silently dropping.');
      return ctx.send({ ok: true, id: null, status: 'new', violations: [] });
    }

    const prior = await strapi.db.query(UID).count({ where: { person: person.id } });
    const existingPersonIds = new Set<number>(prior > 0 ? [person.id] : []);

    const verdict = evaluateVolunteerApplication(payload, {
      personId: person.id,
      existingPersonIds,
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
        person: person.id,
        firstChoiceTeam: payload.firstChoiceTeam,
        secondChoiceTeam: payload.secondChoiceTeam || null,
        contributions: payload.contributions ?? [],
        tools: payload.tools ?? [],
        experience: payload.experience || null,
        dcuExperience: payload.dcuExperience || null,
        hoursPerWeek: payload.hoursPerWeek,
        daysAvailable: payload.daysAvailable ?? [],
        // Both default off; never pre-selected on the client.
        consentContact: payload.consentContact === true,
        consentMedia: payload.consentMedia === true,
        reviewStatus: 'new',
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
      to: person.email,
      ...volunteerReceivedEmail({
        fullName: person.fullName ?? '',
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
   * GET /api/volunteer-window
   *
   * Public state of the application window. The frontend reads this instead of
   * holding its own copy of the closing date, so the form cannot advertise an
   * open window that the server will reject.
   */
  async window(ctx) {
    return ctx.send({
      open: volunteerWindowOpen(),
      closesOn: volunteerClosesLabel(),
      closesAt: volunteerClosesAt().toISOString(),
    });
  },

  /**
   * GET /api/admin/volunteer-application?status=...
   */
  async adminList(ctx) {
    if (!isAdmin(ctx)) return ctx.unauthorized('Admin session required.');

    const status = typeof ctx.query?.status === 'string' ? ctx.query.status : '';
    const filters = status && (STATUSES as readonly string[]).includes(status)
      ? { reviewStatus: { $eq: status } }
      : {};

    const rows = await strapi.documents(UID).findMany({
      filters: filters as never,
      sort: 'submittedAt:desc',
      limit: 500,
      populate: ['person'],
    });

    return ctx.send({
      ok: true,
      applications: (rows as any[]).map((row) => ({
        documentId: row.documentId,
        // Identity lives on the person; this record only points at it.
        personId: row.person?.documentId ?? null,
        fullName: row.person?.fullName ?? null,
        email: row.person?.email ?? null,
        phone: row.person?.phone ?? null,
        matricNo: row.person?.matricNo ?? null,
        departmentName: row.person?.departmentName ?? null,
        level: row.person?.level ?? null,
        firstChoiceTeam: row.firstChoiceTeam,
        secondChoiceTeam: row.secondChoiceTeam,
        contributions: row.contributions ?? [],
        tools: row.tools ?? [],
        experience: row.experience,
        dcuExperience: row.dcuExperience,
        hoursPerWeek: row.hoursPerWeek,
        daysAvailable: row.daysAvailable ?? [],
        consentContact: row.consentContact,
        consentMedia: row.consentMedia,
        // Exposed as `status` so the REST contract stays put; the stored
        // attribute is `reviewStatus` because `status` is reserved by Strapi.
        status: row.reviewStatus,
        assignedTeam: row.assignedTeam,
        inviteSentForTeam: row.inviteSentForTeam,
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
    const assignedTeam = body.assignedTeam ? String(body.assignedTeam).trim() : '';

    if (!(STATUSES as readonly string[]).includes(status)) {
      return ctx.badRequest(`Status must be one of: ${STATUSES.join(', ')}.`);
    }
    if (note.length < 3) {
      return ctx.badRequest('Add a short note explaining the change.');
    }
    if (assignedTeam && !(TEAMS as readonly string[]).includes(assignedTeam)) {
      return ctx.badRequest(`assignedTeam must be one of: ${TEAMS.join(', ')}.`);
    }

    const existing: any = await strapi.documents(UID).findOne({
      documentId,
      populate: ['person'],
    });
    if (!existing) return ctx.notFound();

    /*
     * `assignedTeam` decides which team's booking link the invitation carries.
     * Omitted, it stays unset and the invite falls back to the applicant's first
     * choice; supplied, it re-targets the interview — and the lifecycle hook
     * re-sends the corrected link.
     */
    const data: Record<string, unknown> = { reviewStatus: status, reviewNote: note };
    if (assignedTeam) data.assignedTeam = assignedTeam;

    await strapi.documents(UID).update({
      documentId,
      data: data as never,
    });

    /*
     * Send the interview invitation from the route, not only the lifecycle hook.
     * The hook covers edits made in the admin panel; this covers every API
     * caller, and is the path the bulk shortlist uses. `inviteSentForTeam` keeps
     * the two from double-sending: whichever runs second sees the team already
     * recorded and skips.
     */
    let invited = false;

    if (status === 'shortlisted') {
      const target = assignedTeam || existing.assignedTeam || existing.firstChoiceTeam;
      const bookingUrl = interviewBookingUrl(target);
      const email = existing.person?.email;

      if (target && bookingUrl && email && existing.inviteSentForTeam !== target) {
        const result = await sendLoggedEmail({
          strapi,
          to: email,
          ...volunteerInterviewInviteEmail({
            fullName: existing.person?.fullName ?? '',
            team: teamLabel(target),
            bookingUrl,
          }),
          template: 'volunteer.interview_invite',
        });

        invited = Boolean((result as any)?.sent);

        if (invited) {
          await strapi.documents(UID).update({
            documentId,
            data: { inviteSentForTeam: target } as never,
          });
        }
      }
    }

    /*
     * Acceptance sends the welcome email, on the transition into `accepted` only.
     * `notify: false` exists for records accepted without mailing anyone (an
     * existing volunteer retained, for example).
     */
    let welcomed = false;

    if (
      status === 'accepted' &&
      body.notify !== false &&
      existing.reviewStatus !== 'accepted'
    ) {
      const target = assignedTeam || existing.assignedTeam || existing.firstChoiceTeam;
      const email = existing.person?.email;

      if (target && email) {
        const links = volunteerLinks();
        const result = await sendLoggedEmail({
          strapi,
          to: email,
          ...volunteerWelcomeEmail({
            fullName: existing.person?.fullName ?? '',
            team: teamLabel(target),
            whatsappUrl: links.whatsapp,
            calendarUrl: links.calendar,
          }),
          template: 'volunteer.welcome',
        });

        welcomed = Boolean((result as any)?.sent);
      }
    }

    let declined = false;

    if (
      status === 'declined' &&
      body.notify !== false &&
      existing.reviewStatus !== 'declined' &&
      existing.person?.email
    ) {
      const result = await sendLoggedEmail({
        strapi,
        to: existing.person.email,
        ...volunteerDeclineEmail({ fullName: existing.person?.fullName ?? '' }),
        template: 'volunteer.decline',
      });

      declined = Boolean((result as any)?.sent);
    }

    return ctx.send({ ok: true, documentId, status, invited, welcomed, declined });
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

  /**
   * GET /api/admin/volunteer-application/export.csv
   *
   * Every application joined to its person, as a spreadsheet. Identity comes
   * from `person`; only the volunteer answers live on the application itself.
   */
  async adminExportCsv(ctx) {
    if (!isAdmin(ctx)) return ctx.unauthorized('Admin session required.');

    const rows = (await strapi.documents(UID).findMany({
      sort: 'submittedAt:desc',
      limit: 2000,
      populate: ['person'],
    })) as any[];

    const headers = [
      'submitted_at',
      'name',
      'email',
      'phone',
      'matric_no',
      'department',
      'level',
      'first_choice_team',
      'second_choice_team',
      'contributions',
      'tools',
      'hours_per_week',
      'days_available',
      'experience',
      'dcu_experience',
      'consent_contact',
      'consent_media',
      'status',
      'review_note',
      'person_id',
    ];

    const body = rows.map((row) => [
      row.submittedAt,
      row.person?.fullName ?? '',
      row.person?.email ?? '',
      row.person?.phone ?? '',
      row.person?.matricNo ?? '',
      row.person?.departmentName ?? '',
      row.person?.level ?? '',
      row.firstChoiceTeam ?? '',
      row.secondChoiceTeam ?? '',
      row.contributions ?? [],
      row.tools ?? [],
      row.hoursPerWeek ?? '',
      row.daysAvailable ?? [],
      row.experience ?? '',
      row.dcuExperience ?? '',
      row.consentContact ? 'yes' : 'no',
      row.consentMedia ? 'yes' : 'no',
      row.reviewStatus ?? '',
      row.reviewNote ?? '',
      row.person?.documentId ?? '',
    ]);

    ctx.set('Content-Type', 'text/csv; charset=utf-8');
    ctx.set(
      'Content-Disposition',
      'attachment; filename="volunteer-applications.csv"',
    );
    return ctx.send(toCsv(headers, body));
  },
}));
