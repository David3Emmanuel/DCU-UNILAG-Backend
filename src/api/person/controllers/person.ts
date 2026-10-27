import { factories } from '@strapi/strapi';
import { sanitizeIdentity, validateIdentity } from '../../../lib/identity';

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

    if (existing[0]) {
      const updated = await strapi.documents(UID).update({
        documentId: existing[0].documentId,
        data: data as never,
      });
      return ctx.send({ ok: true, id: (updated as any).documentId, created: false });
    }

    const created = await strapi.documents(UID).create({ data: data as never });
    return ctx.send({ ok: true, id: (created as any).documentId, created: true });
  },
}));
