/**
 * Interview booking links, one cal.com event type per team.
 *
 * The slugs are hardcoded rather than derived from the team value. They happen
 * to follow `{team}-team-interview` today, but the Programs event was created as
 * `data-community-interviews` and only later renamed — a derived URL would have
 * 404'd every Programs applicant, and Programs is the largest group. Keep the
 * mapping explicit so a reorganisation on cal.com cannot silently break a send.
 */

const DEFAULT_PROFILE = 'https://cal.com/data-community-unilag-wcqblj';

const SLUGS: Record<string, string> = {
  design: 'design-team-interview',
  programs: 'programs-team-interview',
  publicity: 'publicity-team-interview',
  // Content has no cal.com event type of its own yet, so it shares Publicity's.
  // Replace this the moment a Content event type exists.
  content: 'publicity-team-interview',
  sponsorship: 'sponsorship-team-interview',
  training: 'training-team-interview',
  welfare: 'welfare-team-interview',
};

function profileUrl(): string {
  return (process.env.CALCOM_PROFILE_URL || DEFAULT_PROFILE).replace(/\/+$/, '');
}

/** The booking URL for a team, or null when that team has no event type yet. */
export function interviewBookingUrl(team: string | null | undefined): string | null {
  if (!team) return null;
  const slug = SLUGS[team];
  return slug ? `${profileUrl()}/${slug}` : null;
}

/** Human label for a team value, used in the email copy. */
const TEAM_LABELS: Record<string, string> = {
  content: 'Content',
  design: 'Design',
  programs: 'Programs',
  publicity: 'Publicity',
  sponsorship: 'Sponsorship',
  training: 'Training',
  welfare: 'Welfare',
};

export function teamLabel(team: string | null | undefined): string {
  if (!team) return 'your team';
  return TEAM_LABELS[team] ?? team;
}
