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

import { renderVolunteerReceived, renderVolunteerInvite, renderVolunteerWelcome, renderVolunteerDecline } from './email-layout';
import { volunteerClosesLabel } from './volunteer-window';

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
  return process.env.MAIL_FROM || '"Data Community, UNILAG" <hello@datacommunityunilag.com>';
}

function replyToAddress(): string | undefined {
  return process.env.MAIL_REPLY_TO || undefined;
}

function nextAttempt(attempts: number): string {
  const minutes = BACKOFF_MINUTES[Math.min(attempts, BACKOFF_MINUTES.length - 1)];
  return new Date(Date.now() + minutes * 60_000).toISOString();
}

/* ------------------------------------------------------------------ *
 * Daily ceiling
 *
 * Delivery runs against a hard per-day limit. An attempt that would exceed it
 * is *deferred*, not failed: nothing is wrong with the message, there is simply
 * no budget left today. A deferral leaves the row queued with `nextAttemptAt`
 * at the next midnight and spends no attempt, so its retry budget is intact.
 *
 * The boundary is West Africa Time midnight, which approximates the provider's
 * own window rather than matching it. Erring low is the safer direction.
 * ------------------------------------------------------------------ */

const WAT_OFFSET_MS = 60 * 60_000;

function dailyLimit(): number {
  const raw = Number(process.env.EMAIL_DAILY_LIMIT ?? 100);
  return Number.isFinite(raw) && raw > 0 ? raw : 100;
}

/** Midnight WAT today, as an ISO instant. */
function startOfWatDay(): string {
  const wat = new Date(Date.now() + WAT_OFFSET_MS);
  return new Date(
    Date.UTC(wat.getUTCFullYear(), wat.getUTCMonth(), wat.getUTCDate()) - WAT_OFFSET_MS,
  ).toISOString();
}

/** The next midnight WAT, used to park a deferred row. */
function nextWatMidnight(): string {
  const wat = new Date(Date.now() + WAT_OFFSET_MS);
  return new Date(
    Date.UTC(wat.getUTCFullYear(), wat.getUTCMonth(), wat.getUTCDate() + 1) - WAT_OFFSET_MS,
  ).toISOString();
}

async function countSentToday(strapi: any): Promise<number> {
  const count = await strapi.db.query(UID).count({
    where: { deliveryStatus: 'sent', sentAt: { $gte: startOfWatDay() } },
  });
  return Number(count) || 0;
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

  const limit = dailyLimit();
  const alreadySent = await countSentToday(strapi);

  if (alreadySent >= limit) {
    await strapi.documents(UID).update({
      documentId,
      data: {
        deliveryStatus: 'queued',
        error: `Daily limit of ${limit} reached; deferred to the next day.`,
        nextAttemptAt: nextWatMidnight(),
      } as never,
    });
    return { sent: false, queued: true, limit, sentToday: alreadySent };
  }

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
      deliveryStatus: 'failed',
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
      deliveryStatus: 'sent',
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
      deliveryStatus: 'failed',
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
      deliveryStatus: 'queued',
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
      deliveryStatus: { $in: ['queued', 'failed'] },
      attempts: { $lt: MAX_ATTEMPTS },
    },
    sort: ['priority:asc', 'sentAt:asc'],
    limit,
  });

  const due = (rows as any[]).filter(
    (row) => !row.nextAttemptAt || String(row.nextAttemptAt) <= now,
  );

  /*
   * The failure reason travels back with the result. Without it a drain reports
   * "considered 1, sent false" and the operator has to guess — which is exactly
   * how a provider's 422 for a reserved test domain stayed invisible.
   */
  const results: Array<{
    documentId: string;
    sent: boolean;
    queued?: boolean;
    error?: string;
  }> = [];

  for (const row of due) {
    const result = await deliverLogged(strapi, row);

    results.push(
      result.sent
        ? { documentId: row.documentId, sent: true }
        : result.queued
          ? {
              documentId: row.documentId,
              sent: false,
              queued: true,
              error: 'deferred: daily limit reached',
            }
          : { documentId: row.documentId, sent: false, error: result.error ?? 'unknown failure' },
    );

    // Ceiling reached — stop, rather than deferring every remaining row one at
    // a time and reporting the same reason N times.
    if (result.queued) break;
  }

  return {
    considered: due.length,
    results,
    sentToday: await countSentToday(strapi),
    limit: dailyLimit(),
  };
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
      `— Data Community, UNILAG`,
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
      `— Data Community, UNILAG`,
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
      `— Data Community, UNILAG`,
    ]
      .filter(Boolean)
      .join('\n'),
  };
}

/*
 * Volunteer recruitment.
 *
 * The closing date is not repeated here. It comes from `lib/volunteer-window`,
 * which is the same value the form gate enforces — so the email can no longer
 * promise a close the server does not apply.
 */

const TEAM_LABELS: Record<string, string> = {
  content: 'Content',
  publicity: 'Publicity',
  design: 'Design',
  sponsorship: 'Sponsorship',
  welfare: 'Welfare',
  training: 'Training',
  programs: 'Programs',
  'no-preference': 'No preference',
};

const HOURS_LABELS: Record<string, string> = {
  'one-two': '1–2 hours a week',
  'three-five': '3–5 hours a week',
  'five-ten': '5–10 hours a week',
  'ten-plus': '10+ hours a week',
};

/**
 * Sent the moment an application is stored.
 *
 * The point is that nobody is left wondering whether it arrived: the success
 * screen only exists until the tab closes, and this outlives it.
 */
export function volunteerReceivedEmail(args: {
  fullName: string;
  firstChoiceTeam: string;
  secondChoiceTeam?: string | null;
  hoursPerWeek?: string | null;
}) {
  const { fullName, firstChoiceTeam, secondChoiceTeam, hoursPerWeek } = args;

  const siteUrl = (process.env.CLIENT_URL || 'http://localhost:5173').replace(/\/+$/, '');

  /*
   * No fallback to `/join`. The recipient of this email applied through a form
   * that requires membership, so they have already joined — sending them back
   * to the join page is nonsense. With no group configured the CTA is simply
   * omitted.
   */
  void siteUrl;
  const communityUrl = process.env.COMMUNITY_WHATSAPP_URL;

  return {
    subject: 'We have your volunteer application',
    text: [
      `Hi ${fullName},`,
      ``,
      `Your application to volunteer with Data Community, UNILAG is in.`,
      ``,
      `First choice: ${TEAM_LABELS[firstChoiceTeam] ?? firstChoiceTeam}`,
      secondChoiceTeam
        ? `Second choice: ${TEAM_LABELS[secondChoiceTeam] ?? secondChoiceTeam}`
        : '',
      hoursPerWeek ? `Time you can give: ${HOURS_LABELS[hoursPerWeek] ?? hoursPerWeek}` : '',
      ``,
      `Applications close on ${volunteerClosesLabel()}. Team leads read every one together, and you'll hear from us by email, or on WhatsApp if you're in the community.`,
      ``,
      `If any of that is wrong, reply to this email and we'll fix it.`,
      ``,
      `Data Community, UNILAG`,
    ]
      .filter(Boolean)
      .join('\n'),
    html: renderVolunteerReceived({
      fullName,
      firstChoiceTeam,
      secondChoiceTeam,
      hoursPerWeek,
      closesOn: volunteerClosesLabel(),
      whatsappUrl: communityUrl,
    }),
  };
}

/**
 * Interview invitation, sent when an application is marked shortlisted.
 *
 * The booking URL is passed in rather than derived here, so the team-to-cal.com
 * mapping lives in one place (`lib/calcom`) instead of being implied by a string
 * pattern.
 */
export function volunteerInterviewInviteEmail(args: {
  fullName: string;
  team: string;
  bookingUrl: string;
}) {
  const { fullName, team, bookingUrl } = args;
  const firstName = fullName.trim().split(' ')[0] || 'there';

  return {
    subject: `Your ${team} interview at Data Community, UNILAG`,
    text: [
      `Hi ${firstName},`,
      ``,
      `We've read your volunteer application and we'd like to talk to you about joining the ${team} team.`,
      ``,
      `It's a 15-minute conversation, not a formal interview. Pick whichever slot works for you:`,
      ``,
      bookingUrl,
      ``,
      `If none of the slots work, reply to this email and we'll sort one out.`,
      ``,
      `Data Community, UNILAG`,
    ].join('\n'),
    html: renderVolunteerInvite({ fullName, team, bookingUrl }),
  };
}

/**
 * Acceptance email, sent once the team decisions are made.
 *
 * Carries the WhatsApp invite and the community calendar, the two things a new
 * volunteer needs before their first task.
 */
export function volunteerWelcomeEmail(args: {
  fullName: string;
  team: string;
  whatsappUrl: string;
  calendarUrl: string;
}) {
  const { fullName, team, whatsappUrl, calendarUrl } = args;

  return {
    subject: `Welcome to the ${team} team!`,
    text: [
      `Hi ${fullName},`,
      ``,
      `Thank you for interviewing with us. We'd love to have you on the ${team} team.`,
      ``,
      `Join the volunteer WhatsApp group to meet everyone:`,
      whatsappUrl,
      ``,
      `Add the community calendar so you don't miss a session:`,
      calendarUrl,
      ``,
      `We'll be in touch about onboarding and your first tasks.`,
      ``,
      `Looking forward to working with you.`,
      ``,
      `Data Community, UNILAG`,
    ].join('\n'),
    html: renderVolunteerWelcome({ fullName, team, whatsappUrl, calendarUrl }),
  };
}

/**
 * Decline email, sent once the team decisions are made.
 */
export function volunteerDeclineEmail(args: { fullName: string }) {
  const { fullName } = args;

  return {
    subject: 'Your volunteer application',
    text: [
      `Hi ${fullName},`,
      ``,
      `Thank you for taking the time to interview with us. We've filled our volunteer teams for this session, and we're not able to offer you a place.`,
      ``,
      `We really appreciate your interest, and we'd love to see you apply again next session.`,
      ``,
      `Data Community, UNILAG`,
    ].join('\n'),
    html: renderVolunteerDecline({ fullName }),
  };
}
