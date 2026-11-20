import { interviewBookingUrl, teamLabel } from '../../../../lib/calcom';
import { sendLoggedEmail, volunteerInterviewInviteEmail } from '../../../../lib/mailer';

/**
 * Interview invitation, fired by the status change itself.
 *
 * A lifecycle hook rather than a controller branch, because the review happens
 * in the Strapi admin panel — a send wired into the PATCH route would stay
 * silent exactly where the work is done. The hook fires for every writer: the
 * panel, the API, and any bulk script.
 *
 * It only fires on the *transition* into `shortlisted`, so re-saving an
 * application, editing a note, or re-running a bulk update sends nothing twice.
 *
 * `event.state` carries the pre-update row from the before hook to the after
 * hook — that is the only way to know what the status was.
 */

const UID = 'api::volunteer-application.volunteer-application';

function strapiInstance(): any {
  return (globalThis as any).strapi;
}

export default {
  async beforeUpdate(event: any) {
    const documentId = event.params?.where?.documentId;
    if (!documentId) return;

    try {
      const previous = await strapiInstance()
        .documents(UID)
        .findOne({ documentId, populate: ['person'] });

      event.state = { ...(event.state ?? {}), previousRecord: previous ?? null };
    } catch {
      // A failed lookup must not block the update itself.
      event.state = { ...(event.state ?? {}), previousRecord: null };
    }
  },

  async afterUpdate(event: any) {
    const previous = event.state?.previousRecord;
    const updated = event.result;
    if (!previous || !updated) return;

    // Only the transition into `shortlisted`.
    if (previous.reviewStatus === 'shortlisted') return;
    if (updated.reviewStatus !== 'shortlisted') return;

    const person = previous.person ?? updated.person;
    const email = person?.email;
    if (!email) return;

    const team = updated.firstChoiceTeam ?? previous.firstChoiceTeam;
    const bookingUrl = interviewBookingUrl(team);
    if (!bookingUrl) return;

    try {
      await sendLoggedEmail({
        strapi: strapiInstance(),
        to: email,
        ...volunteerInterviewInviteEmail({
          fullName: person.fullName ?? '',
          team: teamLabel(team),
          bookingUrl,
        }),
        template: 'volunteer.interview_invite',
      });
    } catch (err: any) {
      // The status change already happened; a mail failure is recorded by the
      // outbox and must not be reported as a failed update.
      strapiInstance().log.error(
        `[volunteers] interview invite failed for ${email}: ${String(err?.message ?? err)}`,
      );
    }
  },
};
