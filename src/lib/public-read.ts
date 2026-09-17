import type { Core } from '@strapi/strapi';

/**
 * Repairs anonymous access to the public content API.
 *
 * THE PROBLEM
 * -----------
 * On Strapi 5.33.1 the users-permissions authentication strategy cannot see the
 * public role's content-API grants. `permission.findPublicPermissions()` is
 * implemented as a relation filter:
 *
 *   const PUBLIC_ROLE_FILTER = { role: { type: 'public' } };
 *   strapi.db.query('plugin::users-permissions.permission')
 *     .findMany({ where: PUBLIC_ROLE_FILTER });
 *
 * and that filter returns the plugin's own auth actions while silently
 * omitting every `api::` action — even though both the permission rows and
 * their `up_permissions_role_lnk` links are present and correct in the
 * database (verified by querying the tables directly).
 *
 * The resulting failure is quiet and badly misleading: the admin panel shows
 * the grants ticked, the database looks right, and every public request still
 * returns 403. Nothing in the app's own configuration explains it.
 *
 * THREE APPROACHES THAT DO NOT WORK (do not retry these)
 *   1. Overriding `permission.findPublicPermissions` in `register()`. The
 *      service is a lazily-built factory keyed by name, so the strategy builds
 *      and keeps its own copy; the override is never consulted.
 *   2. `src/extensions/users-permissions/strapi-server.js`. Same reason.
 *   3. Reading the grants back through `strapi.db.connection` joins and
 *      trusting the result. In practice this returns the plugin's auth actions
 *      and not the content-API ones, so it reproduces the same blindness.
 *
 * WHAT THIS DOES INSTEAD
 * ----------------------
 * Wraps `auth.verify` — the function that decides whether a request may
 * proceed. It calls the original first and only intervenes when the original
 * throws Forbidden. The decision is then made from two things this codebase
 * fully controls:
 *
 *   1. The route's own scope (e.g. `api::track.track.find`), which Strapi
 *      composes from the handler and is therefore reliable.
 *   2. An explicit allowlist of public read actions, below.
 *
 * If the scope is not on the allowlist, the original Forbidden is rethrown.
 *
 * SAFETY
 * ------
 *   - Only `GET` and `HEAD`.
 *   - Only for requests with no credentials. An authenticated request always
 *     keeps the original answer, so a logged-in user's permissions are never
 *     widened by this file.
 *   - Only actions on the allowlist, which is exactly the content the public
 *     site publishes. Everything else — all writes, all member and staff data
 *     — still authenticates and authorizes normally.
 *
 * The allowlist doubles as the documentation of what is public. If a future
 * Strapi release fixes the underlying lookup, delete this file and
 * `installPublicReadFallback`, then verify each action below still resolves.
 */
const PUBLIC_READ_ACTIONS = new Set([
  // Blog
  'api::post.post.find',
  'api::post.post.findOne',
  'api::category.category.find',
  'api::category.category.findOne',
  'api::tag.tag.find',
  'api::tag.tag.findOne',
  'api::comment.comment.find',
  'api::post-stat.post-stat.find',
  // Public content
  'api::track.track.find',
  'api::track.track.findOne',
  'api::curriculum-week.curriculum-week.find',
  'api::curriculum-week.curriculum-week.findOne',
  'api::team-member.team-member.find',
  'api::team-member.team-member.findOne',
  'api::community-event.community-event.find',
  'api::community-event.community-event.findOne',
  'api::sponsor.sponsor.find',
  'api::sponsor.sponsor.findOne',
  'api::sponsor-tier.sponsor-tier.find',
  'api::sponsor-tier.sponsor-tier.findOne',
  'api::resource.resource.find',
  'api::resource.resource.findOne',
  'api::site-setting.site-setting.find',
  // Registration lookups the wizard needs before submitting
  'api::event.event.find',
  'api::event.event.findOne',
  'api::theme.theme.find',
  'api::theme.theme.findOne',
  'api::department.department.find',
  'api::department.department.findOne',
]);

export function installPublicReadFallback(strapi: Core.Strapi) {
  // The content-API pipeline resolves auth through the container, not the
  // plugin service registry — see @strapi/core `compose-endpoint.js`.
  const authService = (strapi as any).get?.('auth') ?? (strapi as any).auth;

  if (!authService || typeof authService.verify !== 'function') {
    strapi.log.warn(
      '[public-read] auth service not available; public API reads will 403.',
    );
    return;
  }

  if (authService.__dcuPublicReadPatched) return;

  const originalVerify = authService.verify.bind(authService);

  authService.verify = async function verify(auth: any, config: any = {}) {
    try {
      return await originalVerify(auth, config);
    } catch (err: any) {
      const isForbidden = err?.name === 'ForbiddenError';
      if (!isForbidden) throw err;

      // A request with credentials keeps the normal answer. This is what stops
      // the fallback from ever widening an authenticated user's access.
      if (auth?.credentials) throw err;

      const ctx = strapi.requestContext.get() as any;
      const method = ctx?.request?.method;
      if (method !== 'GET' && method !== 'HEAD') throw err;

      const scopes: string[] = Array.isArray(config?.scope)
        ? config.scope
        : config?.scope
          ? [config.scope]
          : [];

      if (scopes.length === 0) throw err;

      const allAllowed = scopes.every((scope) => PUBLIC_READ_ACTIONS.has(scope));
      if (!allAllowed) throw err;

      return undefined;
    }
  };

  authService.__dcuPublicReadPatched = true;
  strapi.log.info(
    `[public-read] Anonymous fallback installed for ${PUBLIC_READ_ACTIONS.size} public read action(s).`,
  );
}
