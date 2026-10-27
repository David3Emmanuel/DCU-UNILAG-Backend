import { factories } from '@strapi/strapi';
import {
  createMemberSession,
  issueMagicLink,
  readMemberCookie,
  verifyMemberSession,
} from '../../../lib/member-auth';
import { hashToken } from '../../../lib/tokens';
import { EMAIL_RE } from '../../../lib/identity';

const UID = 'api::account.account';

/** Roles held by an account, ignoring revoked ones. */
async function loadRoles(strapi: any, accountId: number) {
  const assignments = await strapi.db.query('api::role-assignment.role-assignment').findMany({
    where: { account: accountId, revokedAt: { $null: true } },
  });

  return (assignments as any[]).map((a) => ({
    role: a.role,
    scopeType: a.scopeType,
    scopeId: a.scopeId ?? null,
  }));
}

export default factories.createCoreController(UID, ({ strapi }) => ({
  /**
   * POST /api/auth/request-link
   *
   * Always answers `{ ok: true }` whether or not the address is known. Anything
   * else turns this endpoint into a way to test membership.
   */
  async requestLink(ctx) {
    const body = (ctx.request.body as any)?.data ?? ctx.request.body ?? {};
    const email = String(body.email ?? '').trim().toLowerCase();

    if (!EMAIL_RE.test(email)) {
      return ctx.badRequest('Enter a valid email address.');
    }

    const issued = await issueMagicLink(strapi, email, {
      next: String(body.next ?? '').slice(0, 200),
    });
    if (!issued) {
      strapi.log.info('[auth] link requested for an unknown address');
    }

    return ctx.send({ ok: true });
  },

  /**
   * GET /api/auth/verify?token=…
   *
   * Returns the session value rather than setting a cookie. The browser talks to
   * the frontend, not to Strapi, so the frontend sets the cookie on its own
   * domain and passes it back on later calls.
   */
  async verify(ctx) {
    const token = String(ctx.query?.token ?? '').trim();
    if (!token) return ctx.badRequest('A sign-in token is required.');

    const account = await strapi.db.query(UID).findOne({
      where: { magicLinkTokenHash: hashToken(token) },
      populate: ['person'],
    });

    if (!account) return ctx.unauthorized('That link is not valid.');

    if (
      !account.magicLinkExpiresAt ||
      new Date(account.magicLinkExpiresAt).getTime() < Date.now()
    ) {
      return ctx.unauthorized('That link has expired. Request a new one.');
    }

    await strapi.db.query(UID).update({
      where: { id: account.id },
      // Single use: clearing the hash makes a leaked link inert afterwards.
      data: {
        magicLinkTokenHash: null,
        magicLinkExpiresAt: null,
        lastLoginAt: new Date().toISOString(),
      },
    });

    return ctx.send({
      ok: true,
      session: createMemberSession(account.id),
      person: account.person
        ? { fullName: account.person.fullName, email: account.person.email }
        : null,
      roles: await loadRoles(strapi, account.id),
    });
  },

  /** GET /api/auth/session — who is this, from the cookie. */
  async session(ctx) {
    const payload = verifyMemberSession(readMemberCookie(ctx.request.headers?.cookie));
    if (!payload) return ctx.send({ authenticated: false });

    const account = await strapi.db.query(UID).findOne({
      where: { id: payload.accountId },
      populate: ['person'],
    });
    if (!account) return ctx.send({ authenticated: false });

    return ctx.send({
      authenticated: true,
      person: account.person
        ? { fullName: account.person.fullName, email: account.person.email }
        : null,
      roles: await loadRoles(strapi, account.id),
    });
  },
}));
