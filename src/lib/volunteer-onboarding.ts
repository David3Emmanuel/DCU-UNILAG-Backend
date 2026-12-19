/**
 * Where a new volunteer goes after they accept: the WhatsApp group and the
 * community calendar.
 *
 * Env-overridable because both are things that get replaced when a group fills
 * or a calendar is recreated. The defaults are the current intake's links so a
 * send does not wait on Railway config.
 */

const DEFAULT_WHATSAPP =
  'https://chat.whatsapp.com/LCOUrlAPp9ZHk7f5v7mKIT?s=cl&p=a&iam=2';
const DEFAULT_CALENDAR = 'https://calendar.app.google/NqMCWR5dFePg13EW7';

export function volunteerLinks(): { whatsapp: string; calendar: string } {
  return {
    whatsapp: process.env.VOLUNTEER_WHATSAPP_URL || DEFAULT_WHATSAPP,
    calendar: process.env.VOLUNTEER_CALENDAR_URL || DEFAULT_CALENDAR,
  };
}
