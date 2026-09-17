import { seedPublicPermissions } from './lib/permissions';
import { installPublicReadFallback } from './lib/public-read';

export default {
  /**
   * Runs before the app starts and before plugin lifecycles. Must not touch
   * the database — Strapi has not synced its schema yet.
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
  },
};
