import { factories } from '@strapi/strapi';
import { sanitizeIdentity, validateIdentity } from '../../../lib/identity';
import { issueMagicLink } from '../../../lib/member-auth';

const UID = 'api::person.person';

export default factories.createCoreController(UID, ({ strapi }) => ({
  /**
   * POST /api/members
   *
   * The community intake. Creates or updates a `person`, and deliberately does
   * nothing else: no `account` (that appears at first login), no `membership`
   * (that appears when someone joins a study-group track). Not every community
   * member is on a track, and modelling it otherwise would put the whole
   * community in the leaderboard.
   *
   * Idempotent by email, so a second submission updates rather than failing —
   * the alternative is a dead end for anyone who signs up twice.
   */
  async createMember(ctx) {
    const raw = (ctx.request.body as any)?.data ?? ctx.request.body;
    const payload = sanitizeIdentity(raw);

    // Honeypot: store nothing, reveal nothing, look like success.
    if (payload.website) {
      strapi.log.warn('[members] Honeypot triggered; silently dropping.');
      return ctx.send({ ok: true, id: null, created: false });
    }

    const violations = validateIdentity(payload);

    // Consent gates storage, not identity — `person` holds the record, and we
    // should not hold one we were not given permission to hold.
    if ((raw as any)?.consentContact !== true) {
      violations.push({
        id: 'ID2',
        severity: 'hard',
        message: 'Tick the box to let us keep your details.',
        field: 'consentContact',
      });
    }

    if (violations.length > 0) {
      return ctx.badRequest('Your details did not pass validation.', { violations });
    }

    const existing = (await strapi.documents(UID).findMany({
      filters: { email: { $eqi: payload.email } },
      limit: 1,
    })) as any[];

    const data: Record<string, unknown> = {
      fullName: payload.fullName,
      email: payload.email,
      level: payload.level,
      consentContact: true,
      consentAt: new Date().toISOString(),
    };

    // Only overwrite what was supplied, so resubmitting a short form doesn't
    // erase a number they gave last time.
    for (const field of ['phone', 'matricNo', 'departmentName'] as const) {
      if (payload[field]) data[field] = payload[field];
    }

    let documentId: string;
    let created = false;

    if (existing[0]) {
      const updated = await strapi.documents(UID).update({
        documentId: existing[0].documentId,
        data: data as never,
      });
      documentId = (updated as any).documentId;
    } else {
      const row = await strapi.documents(UID).create({ data: data as never });
      documentId = (row as any).documentId;
      created = true;
    }

    /*
     * Joining and then continuing to a gated page should not need a second form
     * or a detour through /login. The address was just given, so issue the
     * sign-in link now and carry the destination into it.
     *
     * Deliberately only when there is somewhere to return to: a plain join is
     * someone who wants to be a member, not necessarily someone who wants to
     * sign in, and emailing all of them would be presumptuous and expensive.
     *
     * Note this trusts the address only to *send* to — the session still
     * requires clicking the link, so nobody can join as an address they do not
     * control and end up signed in.
     */
    const requestedNext = String((raw as any)?.next ?? '').trim();
    const next =
      requestedNext.startsWith('/') && !requestedNext.startsWith('//') ? requestedNext : '';

    const emailed = next
      ? Boolean(await issueMagicLink(strapi, payload.email, { next }))
      : false;

    return ctx.send({ ok: true, id: documentId, created, emailed });
  },
}));
