/**
 * Shared HTML shell for transactional email.
 *
 * Email clients are not browsers: no flexbox, no external stylesheets, no web
 * fonts, and images are blocked by default in plenty of them. So this is table
 * layout with inline styles only, and the brand mark is drawn with coloured
 * spans rather than served as an image — it survives images-off.
 *
 * Palette is taken from the site tokens, which came from the same flyer system:
 * paper #f4f4f8, ink #0c1014, soft ink #4a5261, brand green #28a444,
 * blue #0854c8, amber #f39c11. Open Sauce One is the site's typeface but it
 * cannot be relied on here, so the stack falls back to system sans.
 */

const PAPER = '#f4f4f8';
const INK = '#0c1014';
const INK_SOFT = '#4a5261';
const INK_FAINT = '#6b7280';
const GREEN = '#28a444';
const BLUE = '#0854c8';
const AMBER = '#f39c11';
const WHATSAPP_GREEN = '#25D366';
const BORDER = '#e3e5ee';

const FONT =
  "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif";

export interface EmailFact {
  label: string;
  value: string;
}

export interface EmailCta {
  label: string;
  url: string;
  background?: string;
}

export interface EmailOptions {
  preheader: string;
  heading: string;
  paragraphs: string[];
  facts?: EmailFact[];
  ctaLabel?: string;
  ctaUrl?: string;
  ctaBackground?: string;
  ctas?: EmailCta[];
  afterCta?: string[];
  footerNote?: string;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * The DCU mark: five bars on a shared baseline.
 *
 * Geometry is taken from `app/components/Logo.tsx`, whose values were measured
 * pixel by pixel from the designer's artwork: 387×296, bars 74/74/73/75/75
 * wide, heights 100%, 59%, 59%, 100%, 34%. Bars one through four are
 * contiguous with a single gap before the short fifth — an earlier version
 * spaced them evenly and cut white seams through the block.
 *
 * Bar two is flat green; only bar three ramps, teal to yellow. The gradient is
 * progressive enhancement over a flat teal fallback, since a client that
 * ignores gradients should still get the right colour rather than nothing.
 */
const MARK_BARS = [
  { h: 26, colour: '#0052CC', gradient: null, gapBefore: 0 },
  { h: 15, colour: '#28A745', gradient: null, gapBefore: 0 },
  { h: 15, colour: '#11C1DD', gradient: 'linear-gradient(90deg,#11C1DD,#F7DD5D)', gapBefore: 0 },
  { h: 26, colour: '#F39C12', gradient: null, gapBefore: 0 },
  { h: 9, colour: '#0052CC', gradient: null, gapBefore: 2 },
] as const;

function brandMark(): string {
  const bars = MARK_BARS.map((bar) => {
    const spacer = bar.gapBefore
      ? `<td style="width:${bar.gapBefore}px;font-size:0;line-height:0;">&nbsp;</td>`
      : '';

    return `${spacer}<td valign="bottom" style="width:6px;vertical-align:bottom;"><div style="height:${bar.h}px;background-color:${bar.colour};${
      bar.gradient ? `background-image:${bar.gradient};` : ''
    }font-size:0;line-height:0;">&nbsp;</div></td>`;
  }).join('');

  return `
  <table role="presentation" cellpadding="0" cellspacing="0" border="0">
    <tr>
      <td valign="bottom" style="vertical-align:bottom;">
        <table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>${bars}</tr></table>
      </td>
      <td style="vertical-align:bottom;padding-left:11px;">
        <div style="font-family:${FONT};font-size:15px;font-weight:700;color:${INK};line-height:1.05;letter-spacing:-0.02em;">Data Community</div>
        <div style="font-family:${FONT};font-size:9px;font-weight:600;color:${INK_FAINT};line-height:1.2;letter-spacing:0.2em;text-transform:uppercase;margin-top:2px;">UNILAG</div>
      </td>
    </tr>
  </table>`;
}

/** The dotted brand strip under the flyers, as a row of coloured cells. */
function brandStrip(): string {
  const colours = [GREEN, BLUE, AMBER, GREEN, BLUE, AMBER, GREEN, BLUE, AMBER, GREEN, BLUE, AMBER];
  const cells = colours
    .map(
      (colour) =>
        `<td width="8.33%" style="padding:0 3px;font-size:0;line-height:0;"><div style="height:8px;background:${colour};border-radius:2px;font-size:0;line-height:0;">&nbsp;</div></td>`,
    )
    .join('');

  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>${cells}</tr></table>`;
}

export function renderEmail(options: EmailOptions): string {
  const {
    preheader,
    heading,
    paragraphs,
    facts = [],
    ctaLabel,
    ctaUrl,
    ctaBackground = AMBER,
    ctas,
    afterCta = [],
    footerNote,
  } = options;

  const factsBlock =
    facts.length > 0
      ? `
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 24px 0;background:#fdf1dc;border-left:4px solid ${AMBER};border-radius:6px;">
        <tr>
          <td style="padding:18px 20px;">
            ${facts
              .map(
                (fact, index) => `
              <p style="margin:${index === 0 ? '0' : '10px'} 0 0 0;font-family:${FONT};font-size:15px;line-height:1.5;color:${INK};">
                <span style="color:${INK_FAINT};font-size:11px;text-transform:uppercase;letter-spacing:0.08em;display:block;">${escapeHtml(fact.label)}</span>
                <span style="font-weight:500;">${escapeHtml(fact.value)}</span>
              </p>`,
              )
              .join('')}
          </td>
        </tr>
      </table>`
      : '';

  const buttons: EmailCta[] =
    ctas && ctas.length > 0
      ? ctas
      : ctaLabel && ctaUrl
        ? [{ label: ctaLabel, url: ctaUrl, background: ctaBackground }]
        : [];

  const ctaBlock = buttons
    .map(
      (button, index) => `
      <table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:${index === 0 ? '28px 0 0 0' : '12px 0 0 0'};">
        <tr>
          <td style="background:${button.background ?? AMBER};border-radius:999px;">
            <a href="${escapeHtml(button.url)}" style="display:inline-block;padding:13px 26px;font-family:${FONT};font-size:15px;font-weight:600;color:${INK};text-decoration:none;">${escapeHtml(button.label)}</a>
          </td>
        </tr>
      </table>`,
    )
    .join('');

  const afterCtaBlock = afterCta
    .map(
      (text) =>
        `<p style="margin:16px 0 0 0;font-family:${FONT};font-size:14px;line-height:1.65;color:${INK_FAINT};">${text}</p>`,
    )
    .join('');

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light only">
<title>${escapeHtml(heading)}</title>
</head>
<body style="margin:0;padding:0;background:${PAPER};">
<div style="display:none;font-size:1px;color:${PAPER};line-height:1px;max-height:0;max-width:0;opacity:0;overflow:hidden;">${escapeHtml(preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${PAPER};">
  <tr>
    <td align="center" style="padding:28px 12px;">
      <table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" style="width:600px;max-width:600px;background:#ffffff;border-radius:14px;overflow:hidden;">
        <tr>
          <td style="padding:26px 32px 0 32px;">${brandMark()}</td>
        </tr>
        <tr>
          <td style="padding:28px 32px 0 32px;">
            <h1 style="margin:0;font-family:${FONT};font-size:25px;line-height:1.28;font-weight:700;color:${INK};letter-spacing:-0.02em;">${escapeHtml(heading)}</h1>
            <div style="width:56px;height:4px;background:${AMBER};border-radius:2px;margin:14px 0 0 0;font-size:0;line-height:0;">&nbsp;</div>
          </td>
        </tr>
        <tr>
          <td style="padding:22px 32px 0 32px;font-family:${FONT};font-size:16px;line-height:1.65;color:${INK_SOFT};">
            ${paragraphs
              .map(
                (text) =>
                  `<p style="margin:0 0 16px 0;font-family:${FONT};font-size:16px;line-height:1.65;color:${INK_SOFT};">${text}</p>`,
              )
              .join('')}
            ${factsBlock}
            ${ctaBlock}
            ${afterCtaBlock}
          </td>
        </tr>
        <tr>
          <td style="padding:26px 32px 22px 32px;">${brandStrip()}</td>
        </tr>
        <tr>
          <td style="padding:18px 32px 26px 32px;border-top:1px solid ${BORDER};">
            ${
              footerNote
                ? `<p style="margin:14px 0 0 0;font-family:${FONT};font-size:12px;line-height:1.6;color:${INK_FAINT};">${footerNote}</p>`
                : ''
            }
            <p style="margin:12px 0 0 0;font-family:${FONT};font-size:12px;line-height:1.6;color:${INK_FAINT};">
              Data Community, UNILAG · University of Lagos · <a href="https://www.datacommunityunilag.com" style="color:${BLUE};text-decoration:none;">datacommunityunilag.com</a>
            </p>
          </td>
        </tr>
      </table>
    </td>
  </tr>
</table>
</body>
</html>`;
}

/* ------------------------------------------------------------------ *
 * Volunteer application acknowledgment
 * ------------------------------------------------------------------ */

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

export function renderVolunteerReceived(args: {
  fullName: string;
  firstChoiceTeam: string;
  secondChoiceTeam?: string | null;
  hoursPerWeek?: string | null;
  closesOn: string;
  whatsappUrl?: string;
  ctaLabel?: string;
}): string {
  const { fullName, firstChoiceTeam, secondChoiceTeam, hoursPerWeek, closesOn, whatsappUrl } =
    args;

  const facts: EmailFact[] = [
    { label: 'First choice', value: TEAM_LABELS[firstChoiceTeam] ?? firstChoiceTeam },
  ];
  if (secondChoiceTeam) {
    facts.push({
      label: 'Second choice',
      value: TEAM_LABELS[secondChoiceTeam] ?? secondChoiceTeam,
    });
  }
  if (hoursPerWeek) {
    facts.push({ label: 'Time you can give', value: HOURS_LABELS[hoursPerWeek] ?? hoursPerWeek });
  }

  return renderEmail({
    preheader: `We have your volunteer application, ${fullName}.`,
    heading: `Thanks, ${fullName.split(' ')[0]}. Your application is in.`,
    paragraphs: [
      `You've applied to volunteer with Data Community, UNILAG. This email is your record that it arrived; nothing else is needed from you right now.`,
      `Applications close on ${escapeHtml(closesOn)}. Team leads read every one together, and you'll hear back by email, or on WhatsApp if you're in the community.`,
    ],
    facts,
    ctaLabel: whatsappUrl ? 'Join the WhatsApp community' : undefined,
    ctaUrl: whatsappUrl,
    footerNote:
      'You are receiving this because you applied to volunteer. Data Community, UNILAG keeps these details under the Nigeria Data Protection Act and does not share them with sponsors.',
  });
}

/* ------------------------------------------------------------------ *
 * Volunteer welcome (accepted)
 * ------------------------------------------------------------------ */

export function renderVolunteerWelcome(args: {
  fullName: string;
  team: string;
  whatsappUrl: string;
  calendarUrl: string;
}): string {
  const { fullName, team, whatsappUrl, calendarUrl } = args;
  const name = escapeHtml(fullName.trim()) || 'there';

  return renderEmail({
    preheader: `Welcome to the ${team} team.`,
    heading: `Welcome to the ${escapeHtml(team)} team, ${name}.`,
    paragraphs: [
      `Thank you for interviewing with us. We'd love to have you on the ${escapeHtml(team)} team.`,
      `Join the volunteer WhatsApp group to meet everyone, and add the community calendar so you don't miss a session.`,
      `We'll be in touch about onboarding and your first tasks.`,
    ],
    ctas: [
      { label: 'Join the WhatsApp group', url: whatsappUrl, background: WHATSAPP_GREEN },
      { label: 'Add the community calendar', url: calendarUrl, background: AMBER },
    ],
    afterCta: [
      `If a button doesn't work, copy these links:`,
      `<a href="${escapeHtml(whatsappUrl)}">${escapeHtml(whatsappUrl)}</a>`,
      `<a href="${escapeHtml(calendarUrl)}">${escapeHtml(calendarUrl)}</a>`,
    ],
    footerNote: 'Looking forward to working with you.',
  });
}

/* ------------------------------------------------------------------ *
 * Volunteer decline
 * ------------------------------------------------------------------ */

export function renderVolunteerDecline(args: { fullName: string }): string {
  const { fullName } = args;
  const name = escapeHtml(fullName.trim()) || 'there';

  return renderEmail({
    preheader: 'About your volunteer application.',
    heading: `Thank you, ${name}.`,
    paragraphs: [
      `Thank you for taking the time to interview with us. We've filled our volunteer teams for this session, and we're not able to offer you a place.`,
      `We really appreciate your interest, and we'd love to see you apply again next session.`,
    ],
    footerNote: 'Thank you for giving us your time.',
  });
}

/* ------------------------------------------------------------------ *
 * Sign-in link
 * ------------------------------------------------------------------ */

/* ------------------------------------------------------------------ *
 * Interview invitation
 * ------------------------------------------------------------------ */

export function renderVolunteerInvite(args: {
  fullName: string;
  team: string;
  bookingUrl: string;
}): string {
  const { fullName, team, bookingUrl } = args;
  const firstName = fullName.trim().split(' ')[0] || 'there';

  return renderEmail({
    preheader: `Your ${team} team interview. Pick a 15-minute slot.`,
    heading: `Let's talk, ${firstName}.`,
    paragraphs: [
      `We've read your volunteer application and we'd like to talk to you about joining the ${escapeHtml(team)} team.`,
      `It's a 15-minute conversation, not a formal interview. Pick whichever slot works for you.`,
    ],
    facts: [
      { label: 'Team', value: team },
      { label: 'Length', value: '15 minutes' },
    ],
    ctaLabel: 'Pick a time',
    ctaUrl: bookingUrl,
    footerNote:
      "Can't find a slot that works? Reply to this email and we'll sort one out.",
  });
}

export function renderMagicLink(args: {
  fullName: string;
  link: string;
  minutes: number;
}): string {
  const { fullName, link, minutes } = args;

  return renderEmail({
    preheader: `Your sign-in link. It expires in ${minutes} minutes.`,
    heading: 'Your sign-in link',
    paragraphs: [
      `Hi ${escapeHtml(fullName)}. Use the button below to sign in. The link expires in ${minutes} minutes and only works once.`,
      `If you didn't ask for this, ignore it. Nothing changes, and the link expires on its own.`,
    ],
    ctaLabel: 'Sign in',
    ctaUrl: link,
    footerNote:
      'You are receiving this because someone requested a sign-in link for this address. Data Community, UNILAG will never ask you for a password.',
  });
}
