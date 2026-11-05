/**
 * One-time copy from `status` to its replacement field.
 *
 * Strapi 5 reserves `status` as the Draft & Publish query parameter, and the
 * Content Manager will not render a user-defined field with that name. Renaming
 * it is the fix, but Strapi's schema sync drops a removed column — so the
 * rename has to happen in two deploys:
 *
 *   1. add `reviewStatus` (etc.) alongside `status`, copy the values across,
 *      and move the code to the new field. `status` is left frozen in place.
 *   2. once every row has been verified, remove `status` from the schemas.
 *
 * This runs on every boot, but only touches rows where the new field is still
 * null, so the second deploy makes it a no-op and it is safe to leave in place
 * until then.
 *
 * `strapi.db.query` rather than `documents` on purpose: it works on raw rows,
 * so a sanitisation change cannot silently skip the value being copied.
 */

const RENAMES = [
  { uid: 'api::attendance-record.attendance-record', from: 'status', to: 'attendanceStatus' },
  { uid: 'api::cohort.cohort', from: 'status', to: 'state' },
  { uid: 'api::community-event.community-event', from: 'status', to: 'eventState' },
  { uid: 'api::email-log.email-log', from: 'status', to: 'deliveryStatus' },
  { uid: 'api::event.event', from: 'status', to: 'registrationStatus' },
  { uid: 'api::event-registration.event-registration', from: 'status', to: 'reviewStatus' },
  { uid: 'api::join-request.join-request', from: 'status', to: 'reviewStatus' },
  { uid: 'api::membership.membership', from: 'status', to: 'standing' },
  { uid: 'api::program-session.program-session', from: 'status', to: 'claimStatus' },
  { uid: 'api::volunteer-application.volunteer-application', from: 'status', to: 'reviewStatus' },
] as const;

export async function backfillStatusFields(strapi: any): Promise<void> {
  for (const { uid, from, to } of RENAMES) {
    let rows: any[];

    try {
      rows = (await strapi.db.query(uid).findMany({ limit: 20000 })) as any[];
    } catch {
      // Content type not registered yet, or the attribute is missing.
      continue;
    }

    let copied = 0;

    for (const row of rows) {
      if (row[to] != null) continue;
      if (row[from] == null) continue;

      await strapi.db.query(uid).update({
        where: { id: row.id },
        data: { [to]: row[from] },
      });
      copied += 1;
    }

    if (copied > 0) {
      strapi.log.info(`[status-backfill] ${uid}: ${from} -> ${to} on ${copied} row(s)`);
    }
  }
}
