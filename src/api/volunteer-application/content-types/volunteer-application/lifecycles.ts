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

/**
 * Send one invitation. Returns whether it was accepted.
 *
 * A mail failure must never surface as a failed status change — the review step
 * already happened, and the outbox has recorded the reason.
 */
async function sendInterviewInvite(args: {
  email: string;
  fullName: string;
  team: string;
  bookingUrl: string;
}): Promise<boolean> {
  try {
    const result = await sendLoggedEmail({
      strapi: strapiInstance(),
      to: args.email,
      ...volunteerInterviewInviteEmail({
        fullName: args.fullName,
        team: teamLabel(args.team),
        bookingUrl: args.bookingUrl,
      }),
      template: 'volunteer.interview_invite',
    });

    return Boolean((result as any)?.sent);
  } catch (err: any) {
    strapiInstance().log.error(
      `[volunteers] interview invite failed for ${args.email}: ${String(err?.message ?? err)}`,
    );
    return false;
  }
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

    /*
     * The team the interviewee is being sent to. `assignedTeam` wins over the
     * applicant's first choice, because the booking link is a promise about who
     * will interview them — and teams have vastly different capacity. First
     * choice is the fallback so a bulk shortlist needs no extra decisions.
     */
    const target = updated.assignedTeam ?? updated.firstChoiceTeam;
    if (!target) return;

    const becameShortlisted =
      previous.reviewStatus !== 'shortlisted' && updated.reviewStatus === 'shortlisted';
    const reassigned =
      previous.reviewStatus === 'shortlisted' &&
      updated.reviewStatus === 'shortlisted' &&
      previous.assignedTeam !== updated.assignedTeam;

    if (!becameShortlisted && !reassigned) return;

    // Already invited to exactly this team: re-saving sends nothing.
    if (updated.inviteSentForTeam === target) return;

    const person = previous.person ?? updated.person;
    const email = person?.email;
    if (!email) return;

    const bookingUrl = interviewBookingUrl(target);
    if (!bookingUrl) return;

    const sent = await sendInterviewInvite({
      email,
      fullName: person.fullName ?? '',
      team: target,
      bookingUrl,
    });

    /*
     * Record which team was invited. Writing this fires the lifecycle again;
     * the guard above skips it because neither the status nor the assignment
     * changed, so it terminates after one extra no-op pass.
     */
    if (sent) {
      await strapiInstance()
        .documents(UID)
        .update({ documentId: updated.documentId, data: { inviteSentForTeam: target } });
    }
  },
};
