import { seedPublicPermissions } from './lib/permissions';
import { installPublicReadFallback } from './lib/public-read';
import { backfillStatusFields } from './lib/status-backfill';

export default {
  /**
   * Runs before the app starts and before plugin lifecycles. Must not touch
   * the database, Strapi has not synced its schema yet.
   */
  register() {},

  /**
   * Runs once the app and schema are ready.
   *
   * Two things happen here, and both exist because the backend must be
   * reproducible from git rather than depending on clicks in the admin panel:
   *
   *   1. The public role's grants are declared in code (`lib/permissions.ts`).
   *   2. Anonymous access to public reads is repaired, because Strapi 5.33's
   *      own public-permission lookup does not return content-API grants
   *      (`lib/public-read.ts` documents the failure in full).
   */
  async bootstrap({ strapi }) {
    try {
      await seedPublicPermissions(strapi);
    } catch (err) {
      strapi.log.error('[bootstrap] Failed to seed public role permissions:', err);
    }

    try {
      installPublicReadFallback(strapi);
    } catch (err) {
      strapi.log.error('[bootstrap] Failed to install public-read fallback:', err);
    }

    /*
     * Copies `status` into its replacement field. `status` is reserved by
     * Strapi 5 and does not render in the admin panel; the column cannot simply
     * be renamed in place because schema sync drops removed columns, so this
     * runs between the two schema deploys. No-op once everything is copied.
     */
    try {
      await backfillStatusFields(strapi);
    } catch (err) {
      strapi.log.error('[bootstrap] Failed to backfill renamed status fields:', err);
    }
  },
};
