import { createHmac, timingSafeEqual } from 'node:crypto';
import { generateToken, hashToken } from './tokens';
import { sendLoggedEmail } from './mailer';
import { renderMagicLink } from './email-layout';

/**
 * Member authentication: magic links and the session cookie behind them.
 *
 * Deliberately separate from `admin-auth.ts`. That module carries a single
 * boolean — "is this reviewer authenticated" — while this one carries an
 * identity, so the study area can resolve roles and show the right track. The
 * HMAC payloads are domain-separated (`member:` prefix) so a member cookie can
 * never be replayed as an admin one, even though they share a secret.
 *
 * The link itself is never stored. Only its SHA-256 hash goes in the database,
 * which means no support tool can hand somebody a working link after the fact —
 * it can only issue a fresh one. `issueMagicLink` exists for exactly that, and
 * the admin route uses it.
 */

export const MEMBER_COOKIE_NAME = 'dcu_member';

/*
 * 30 days, not 7.
 *
 * Every re-authentication costs one email, and delivery runs against a hard
 * daily ceiling — so a short session would spend a meaningful slice of the
 * budget on people proving who they already are. The study area holds no
 * payment or personal-safety data, so a month-long cookie is proportionate.
 *
 * The cost is that a stolen cookie works for 30 days: there is no server-side
 * revocation, only clearing it locally.
 */
export const MEMBER_SESSION_SECONDS = 60 * 60 * 24 * 30;

/** Magic links expire fast: they travel through email, which is a shared channel. */
export const MAGIC_LINK_MINUTES = 15;

function sessionSecret(): string {
  return process.env.SESSION_SECRET || process.env.ADMIN_JWT_SECRET || '';
}

function siteUrl(): string {
  return (process.env.CLIENT_URL || 'http://localhost:5173').replace(/\/+$/, '');
}

/** Domain-separated HMAC, so the two cookie kinds are not interchangeable. */
function sign(payload: string): string {
  const key = sessionSecret();
  if (!key) return '';
  return createHmac('sha256', key).update(`member:${payload}`).digest('hex');
}

export function createMemberSession(accountId: number): string {
  const expires = Date.now() + MEMBER_SESSION_SECONDS * 1000;
  const payload = `${accountId}.${expires}`;
  return `${payload}.${sign(payload)}`;
}

export function verifyMemberSession(
  value: string | undefined | null,
): { accountId: number } | null {
  if (!value) return null;

  const parts = value.split('.');
  if (parts.length !== 3) return null;

  const [id, expires, signature] = parts;
  const expected = sign(`${id}.${expires}`);
  if (!expected || !timingSafeStringEqual(signature, expected)) return null;
  if (!(Number(expires) > Date.now())) return null;

  const accountId = Number(id);
  return Number.isFinite(accountId) ? { accountId } : null;
}

export function readMemberCookie(
  cookieHeader: string | null | undefined,
): string | undefined {
  if (!cookieHeader) return undefined;

  const match = cookieHeader
    .split(';')
    .map((c) => c.trim())
    .find((c) => c.startsWith(`${MEMBER_COOKIE_NAME}=`));

  return match
    ? decodeURIComponent(match.slice(MEMBER_COOKIE_NAME.length + 1))
    : undefined;
}

function timingSafeStringEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  return timingSafeEqual(Buffer.from(a), Buffer.from(b));
}

/**
 * The signed-in member for this request, or null.
 *
 * Resolves cookie → account → person, so a gated route can ask "who is this"
 * without re-implementing any of the verification.
 */
export async function currentMember(strapi: any, ctx: any): Promise<any | null> {
  const payload = verifyMemberSession(readMemberCookie(ctx.request.headers?.cookie));
  if (!payload) return null;

  const account = await strapi.db.query('api::account.account').findOne({
    where: { id: payload.accountId },
    populate: ['person'],
  });

  return account?.person ?? null;
}

export interface IssuedMagicLink {
  link: string;
  expiresAt: string;
  email: string;
  fullName: string;
}

/**
 * Issue a sign-in link for an existing person.
 *
 * Creates the `account` lazily on first request — most people in `person` will
 * never log in, and giving them all an empty credential record would be noise.
 * Returns `null` when no person holds that address, which callers must treat
 * as "respond exactly as though it worked".
 */
export async function issueMagicLink(
  strapi: any,
  rawEmail: string,
  options: { sendEmail?: boolean; next?: string } = {},
): Promise<IssuedMagicLink | null> {
  const email = String(rawEmail ?? '').trim().toLowerCase();
  if (!email) return null;

  const person = await strapi.db.query('api::person.person').findOne({
    where: { email },
  });
  if (!person) return null;

  let account = await strapi.db.query('api::account.account').findOne({
    where: { email },
  });

  if (!account) {
    account = await strapi.db.query('api::account.account').findOne({
      where: { person: person.id },
    });
  }

  if (!account) {
    account = await strapi.db.query('api::account.account').create({
      data: {
        email: person.email,
        person: person.id,
        lastLoginAt: null,
      },
    });
  } else if (!account.person) {
    // An account created before its person was linked.
    await strapi.db.query('api::account.account').update({
      where: { id: account.id },
      data: { person: person.id },
    });
  }

  const token = generateToken();
  const expiresAt = new Date(Date.now() + MAGIC_LINK_MINUTES * 60_000).toISOString();

  await strapi.db.query('api::account.account').update({
    where: { id: account.id },
    // Issuing a new link invalidates the previous one: overwriting the hash
    // means the older email stops working the moment this one is sent.
    data: {
      magicLinkTokenHash: hashToken(token),
      magicLinkExpiresAt: expiresAt,
      email: person.email,
    },
  });

  /*
   * A same-origin path to return to after signing in, e.g. a gated form.
   * Only a leading single slash is accepted, so `/…` cannot become `//evil.host`.
   */
  const next =
    options.next && options.next.startsWith('/') && !options.next.startsWith('//')
      ? options.next
      : '';

  const link = `${siteUrl()}/auth/verify?token=${encodeURIComponent(token)}${
    next ? `&next=${encodeURIComponent(next)}` : ''
  }`;

  if (options.sendEmail !== false) {
    await sendLoggedEmail({
      strapi,
      to: person.email,
      subject: 'Your Data Community UNILAG sign-in link',
      text: [
        `Hi ${person.fullName},`,
        ``,
        `Use this link to sign in to the study area. It expires in ${MAGIC_LINK_MINUTES} minutes, and only works once.`,
        ``,
        link,
        ``,
        `If you didn't ask for this, ignore it. Nothing changes, and the link expires on its own.`,
        ``,
        `Data Community UNILAG`,
      ].join('\n'),
      html: renderMagicLink({
        fullName: person.fullName,
        link,
        minutes: MAGIC_LINK_MINUTES,
      }),
      template: 'auth.magic_link',
      priority: 'auth',
    });
  }

  return {
    link,
    expiresAt,
    email: person.email,
    fullName: person.fullName,
  };
}
