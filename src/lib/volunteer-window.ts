/**
 * When volunteer applications close.
 *
 * One value drives three things that must never disagree: the gate that rejects
 * submissions, the copy in the acknowledgment email, and the label on the form.
 * Before this, the date existed only as a string printed into an email, so the
 * form kept accepting applications after it had told people it was shut.
 *
 * `VOLUNTEER_CLOSES_AT` overrides the default so the window can move without a
 * deploy. An unparseable value falls back to the default rather than opening the
 * window indefinitely — a typo should not silently reopen recruitment.
 */

const DEFAULT_CLOSES_AT = '2026-11-06T23:59:00+01:00';

export function volunteerClosesAt(): Date {
  const raw = process.env.VOLUNTEER_CLOSES_AT || DEFAULT_CLOSES_AT;
  const parsed = new Date(raw);
  return Number.isNaN(parsed.getTime()) ? new Date(DEFAULT_CLOSES_AT) : parsed;
}

export function volunteerWindowOpen(now: Date = new Date()): boolean {
  return now.getTime() <= volunteerClosesAt().getTime();
}

/** "6 November", for the copy. Rendered in West Africa Time, as the site is. */
export function volunteerClosesLabel(): string {
  return volunteerClosesAt().toLocaleDateString('en-NG', {
    day: 'numeric',
    month: 'long',
    timeZone: 'Africa/Lagos',
  });
}
