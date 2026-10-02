/**
 * Transactional email for the registration engine.
 *
 * Every send is logged to `email_log`, the vault's build spec calls this
 * "cheap insurance against 'we never got the email'", and when a team disputes
 * a decision in November this is the evidence.
 *
 * If SMTP is not configured the send is skipped but still logged with an
 * explanatory `error`, so a dev environment never silently pretends to have
 * emailed anybody.
 */

interface SendArgs {
  strapi: any;
  to: string;
  subject: string;
  text: string;
  html?: string;
  template: string;
  registrationDocumentId?: string;
}

export async function sendLoggedEmail({
  strapi,
  to,
  subject,
  text,
  html,
  template,
  registrationDocumentId,
}: SendArgs) {
  const logBase = {
    template,
    to,
    subject,
    sentAt: new Date().toISOString(),
    registration: registrationDocumentId ?? null,
  };

  if (!process.env.SMTP_HOST) {
    strapi.log.warn(`[email] SMTP not configured, skipping "${template}" to ${to}`);
    await strapi.documents('api::email-log.email-log').create({
      data: {
        ...logBase,
        error: 'SMTP not configured; email was not sent.',
      } as never,
    });
    return { sent: false };
  }

  try {
    await strapi.plugin('email').service('email').send({
      to,
      from: process.env.MAIL_FROM,
      replyTo: process.env.MAIL_REPLY_TO || process.env.MAIL_FROM,
      subject,
      text,
      html,
    });

    await strapi.documents('api::email-log.email-log').create({
      data: logBase as never,
    });

    return { sent: true };
  } catch (err: any) {
    strapi.log.error(`[email] Failed to send "${template}" to ${to}:`, err);
    await strapi.documents('api::email-log.email-log').create({
      data: { ...logBase, error: String(err?.message ?? err) } as never,
    });
    return { sent: false };
  }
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
      `, Data Community UNILAG`,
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
      `, Data Community UNILAG`,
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
      `, Data Community UNILAG`,
    ]
      .filter(Boolean)
      .join('\n'),
  };
}
