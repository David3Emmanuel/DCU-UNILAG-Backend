/**
 * Transactional email: a write-first outbox, then delivery over Resend's HTTP
 * API.
 *
 * Two deliberate choices:
 *
 * 1. **Every send is written to `email_log` before any provider call**, with
 *    `status: 'queued'`. A crash between the two leaves a queued row rather than
 *    a silently lost email, and `drainEmailQueue` can retry it later. Nothing is
 *    sent that isn't already on the record.
 *
 * 2. **HTTP, not SMTP.** Railway's outbound SMTP is unverified and port 587 is
 *    blocked on some hosts. `api.resend.com` over HTTPS has no such dependency,
 *    so delivery can't be defeated by a network policy.
 *
 * Priority exists because a single FIFO queue starves the important mail: a
 * magic-link that expires in minutes must not sit behind 400 confirmations.
 * `auth` drains before `bulk`.
 */

const RESEND_ENDPOINT = 'https://api.resend.com/emails';
const MAX_ATTEMPTS = 4;

/** Exponential backoff, in minutes, indexed by attempt count. */
const BACKOFF_MINUTES = [1, 5, 30, 120];

const UID = 'api::email-log.email-log';

export type EmailPriority = 'auth' | 'bulk';

interface SendArgs {
  strapi: any;
  to: string;
  subject: string;
  text: string;
  html?: string;
  template: string;
  registrationDocumentId?: string;
  priority?: EmailPriority;
}

function fromAddress(): string {
  return process.env.MAIL_FROM || 'Data Community UNILAG <hello@datacommunityunilag.com>';
}

function replyToAddress(): string | undefined {
  return process.env.MAIL_REPLY_TO || undefined;
}

function nextAttempt(attempts: number): string {
  const minutes = BACKOFF_MINUTES[Math.min(attempts, BACKOFF_MINUTES.length - 1)];
  return new Date(Date.now() + minutes * 60_000).toISOString();
}

/**
 * Attempt delivery for one already-logged row.
 *
 * Returns `{ sent: true }` only when the provider accepted the message. Every
 * other outcome writes a reason, so a failure is never indistinguishable from
 * a success in the record.
 */
export async function deliverLogged(strapi: any, row: any) {
  const documentId = row.documentId;
  const attempts = Number(row.attempts ?? 0) + 1;

  const mark = async (data: Record<string, unknown>) => {
    await strapi.documents(UID).update({
      documentId,
      data: { attempts, lastAttemptAt: new Date().toISOString(), ...data } as never,
    });
  };

  const apiKey = process.env.RESEND_API_KEY;

  if (!apiKey) {
    strapi.log.warn('[email] RESEND_API_KEY not set; leaving queued.');
    await mark({
      status: 'failed',
      error: 'RESEND_API_KEY is not configured; nothing was sent.',
      nextAttemptAt: nextAttempt(attempts),
    });
    return { sent: false };
  }

  try {
    const response = await fetch(RESEND_ENDPOINT, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: fromAddress(),
        to: [row.to],
        subject: row.subject ?? '(no subject)',
        text: row.bodyText ?? '',
        ...(row.bodyHtml ? { html: row.bodyHtml } : {}),
        ...(replyToAddress() ? { reply_to: replyToAddress() } : {}),
      }),
    });

    const body: any = await response.json().catch(() => ({}));

    if (!response.ok) {
      throw new Error(
        body?.message || body?.error?.message || `Resend returned ${response.status}`,
      );
    }

    await mark({
      status: 'sent',
      providerId: body?.id ? String(body.id) : null,
      sentAt: new Date().toISOString(),
      error: null,
      nextAttemptAt: null,
    });

    return { sent: true, providerId: body?.id ?? null };
  } catch (err: any) {
    const message = String(err?.message ?? err);
    strapi.log.error(`[email] delivery failed for "${row.template}": ${message}`);

    const exhausted = attempts >= MAX_ATTEMPTS;
    await mark({
      status: 'failed',
      error: exhausted ? `${message} (gave up after ${attempts} attempts)` : message,
      nextAttemptAt: exhausted ? null : nextAttempt(attempts),
    });

    return { sent: false, error: message };
  }
}

/**
 * Write to the outbox, then attempt delivery immediately.
 *
 * The immediate attempt keeps latency low for confirmations and magic links;
 * a failure leaves the row queued-or-retryable rather than lost.
 */
export async function sendLoggedEmail({
  strapi,
  to,
  subject,
  text,
  html,
  template,
  registrationDocumentId,
  priority = 'bulk',
}: SendArgs) {
  const row = await strapi.documents(UID).create({
    data: {
      template,
      to,
      subject,
      bodyText: text,
      bodyHtml: html ?? null,
      priority,
      status: 'queued',
      attempts: 0,
      registration: registrationDocumentId ?? null,
    } as never,
  });

  return deliverLogged(strapi, row);
}

/**
 * Retry everything that is queued or waiting for its next attempt.
 *
 * `auth` before `bulk` — the enum sorts alphabetically and that happens to be
 * the order we want, so the sort stays readable at the call site.
 */
export async function drainEmailQueue(strapi: any, limit = 25) {
  const now = new Date().toISOString();

  const rows = await strapi.documents(UID).findMany({
    filters: {
      status: { $in: ['queued', 'failed'] },
      attempts: { $lt: MAX_ATTEMPTS },
    },
    sort: ['priority:asc', 'sentAt:asc'],
    limit,
  });

  const due = (rows as any[]).filter(
    (row) => !row.nextAttemptAt || String(row.nextAttemptAt) <= now,
  );

  const results: Array<{ documentId: string; sent: boolean }> = [];
  for (const row of due) {
    const result = await deliverLogged(strapi, row);
    results.push({ documentId: row.documentId, sent: result.sent });
  }

  return { considered: due.length, results };
}

/* ------------------------------------------------------------------ *
 * Templates
 * ------------------------------------------------------------------ */

export function teamSummaryEmail(args: {
  leadName: string;
  teamName: string;
  eventName: string;
  memberCount: number;
  editUrl: string;
  /** Strapi returns DateTimeValue, which is a Date or an ISO string. */
  closesAt?: string | Date | null;
  whatsappUrl?: string;
}) {
  const { leadName, teamName, eventName, memberCount, editUrl, closesAt, whatsappUrl } = args;

  return {
    subject: `${teamName} · registration received for ${eventName}`,
    text: [
      `Hi ${leadName},`,
      ``,
      `We've received your registration for ${eventName}.`,
      ``,
      `Team: ${teamName}`,
      `Members: ${memberCount}`,
      closesAt
        ? `You can edit your roster until ${new Date(closesAt).toLocaleString('en-NG', {
            timeZone: 'Africa/Lagos',
          })}.`
        : '',
      ``,
      `Edit your registration: ${editUrl}`,
      whatsappUrl ? `Participant WhatsApp group: ${whatsappUrl}` : '',
      ``,
      `If you didn't submit this, reply to this email immediately.`,
      ``,
      `— Data Community UNILAG`,
    ]
      .filter(Boolean)
      .join('\n'),
  };
}

export function memberConsentEmail(args: {
  memberName: string;
  teamName: string;
  leadName: string;
  eventName: string;
  details: string[];
  withdrawUrl: string;
}) {
  const { memberName, teamName, leadName, eventName, details, withdrawUrl } = args;

  return {
    subject: `You've been registered on ${teamName} for ${eventName}`,
    text: [
      `Hi ${memberName},`,
      ``,
      `${leadName} has registered you as part of the team "${teamName}" for ${eventName}.`,
      ``,
      `Your details as submitted:`,
      ...details.map((line) => `  · ${line}`),
      ``,
      `If any of this is wrong, or you did not agree to take part, withdraw here:`,
      withdrawUrl,
      ``,
      `This is the record we hold. Nothing else about you has been shared with anyone.`,
      ``,
      `— Data Community UNILAG`,
    ].join('\n'),
  };
}

export function statusChangeEmail(args: {
  leadName: string;
  teamName: string;
  eventName: string;
  toStatus: string;
  note?: string | null;
}) {
  const { leadName, teamName, eventName, toStatus, note } = args;

  const readable: Record<string, string> = {
    confirmed: 'confirmed',
    query: 'flagged for review',
    ineligible: 'marked ineligible',
    withdrawn: 'withdrawn',
  };

  return {
    subject: `${teamName} · your ${eventName} registration is ${readable[toStatus] ?? toStatus}`,
    text: [
      `Hi ${leadName},`,
      ``,
      `Your registration for ${eventName} (team "${teamName}") has been ${readable[toStatus] ?? toStatus}.`,
      note ? `\nNote from the review team:\n${note}` : '',
      ``,
      `— Data Community UNILAG`,
    ]
      .filter(Boolean)
      .join('\n'),
  };
}
