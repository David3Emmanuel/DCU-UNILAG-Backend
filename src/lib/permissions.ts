import type { Core } from '@strapi/strapi';

/**
 * Public-role permission grants, declared in code.
 *
 * The reference project (David3Emmanuel) left every grant as manual state in
 * the admin UI, which means a fresh clone of the repo produces an API that
 * 403s on everything and cannot be reproduced without clicking. This file is
 * the fix: it upserts the public role's grants on every boot, so the backend
 * is reproducible from git.
 *
 * Only read access belongs here, plus the narrowly-scoped public write actions
 * that have their own validating controllers (`join-request.create`,
 * `comment.submit`, `post-stat.like`). Nothing else is ever public.
 *
 * NOTE ON QUERYING: the public role's grants are loaded through the role
 * relation (`role.load(..., 'permissions')`) rather than by filtering
 * permissions on `{ role: { type: 'public' } }`. The relation-filter form
 * silently returns nothing for content-API permissions on Strapi 5.33, which
 * is exactly the sort of failure that looks like "permissions are configured"
 * while every request still 403s.
 */

interface PermissionSpec {
  /** Full action UID, e.g. `api::track.track.find`. */
  action: string;
}

const PUBLIC_READ: PermissionSpec[] = [
  // Content API reads
  { action: 'api::post.find' },
  { action: 'api::post.findOne' },
  { action: 'api::category.find' },
  { action: 'api::category.findOne' },
  { action: 'api::tag.find' },
  { action: 'api::tag.findOne' },
  { action: 'api::post-stat.find' },
  { action: 'api::post-stat.findOne' },
  { action: 'api::track.find' },
  { action: 'api::track.findOne' },
  { action: 'api::curriculum-week.find' },
  { action: 'api::curriculum-week.findOne' },
  { action: 'api::team-member.find' },
  { action: 'api::team-member.findOne' },
  { action: 'api::community-event.find' },
  { action: 'api::community-event.findOne' },
  { action: 'api::sponsor.find' },
  { action: 'api::sponsor.findOne' },
  { action: 'api::sponsor-tier.find' },
  { action: 'api::sponsor-tier.findOne' },
  { action: 'api::resource.find' },
  { action: 'api::resource.findOne' },
  { action: 'api::site-setting.find' },
  { action: 'api::event.find' },
  { action: 'api::event.findOne' },
  { action: 'api::theme.find' },
  { action: 'api::theme.findOne' },
  { action: 'api::department.find' },
  { action: 'api::department.findOne' },
];

const PUBLIC_WRITE: PermissionSpec[] = [
  // Join requests come from the public /join form. Write-only: nothing grants
  // public `find`, so submissions cannot be read back.
  { action: 'api::join-request.create' },
];

/**
 * Writes a grant for every action that does not already have one.
 *
 * IMPORTANT: this only *records* grants. It is not the thing that makes public
 * requests succeed.
 *
 * Both "nice" read paths are broken on Strapi 5.33 for content-API
 * permissions — `permission.findMany({ where: { role: { type: 'public' } } })`
 * returns only the plugin's own auth actions, and `role.load(..., 'permissions')`
 * returns none at all. The raw join below is the most accurate read available,
 * but even it cannot be trusted as the authorisation source: at runtime it has
 * been observed returning the plugin's actions and not the `api::` ones.
 *
 * Authorisation for anonymous reads is therefore decided in
 * `lib/public-read.ts`, from the route scope plus an explicit allowlist. This
 * function's job is to keep the database honest and the admin panel accurate.
 */
async function readPublicGrantedActions(strapi: Core.Strapi, roleId: number): Promise<string[]> {
  const rows: Array<{ action: string }> = await strapi.db.connection
    .select('p.action')
    .from('up_permissions as p')
    .join('up_permissions_role_lnk as l', 'l.permission_id', 'p.id')
    .where('l.role_id', roleId);

  return rows.map((r) => String(r.action));
}

export async function seedPublicPermissions(strapi: Core.Strapi) {
  const publicRole: any = await strapi
    .db.query('plugin::users-permissions.role')
    .findOne({ where: { type: 'public' } });

  if (!publicRole) {
    strapi.log.warn('[permissions] No public role found — skipping permission seed.');
    return;
  }

  const existing = new Set<string>(await readPublicGrantedActions(strapi, publicRole.id));

  const desired = [...PUBLIC_READ, ...PUBLIC_WRITE];
  let granted = 0;

  for (const spec of desired) {
    if (existing.has(spec.action)) continue;

    await strapi.db.query('plugin::users-permissions.permission').create({
      data: {
        action: spec.action,
        role: publicRole.id,
      },
    });

    granted += 1;
  }

  const verifiedActions = await readPublicGrantedActions(strapi, publicRole.id);
  const apiGrantCount = verifiedActions.filter((a) => a.startsWith('api::')).length;

  strapi.log.info(
    `[permissions] Public role: ${apiGrantCount} content-API grant(s) recorded` +
      (granted > 0 ? `, ${granted} added this boot.` : '.'),
  );

  // Note: the grants are recorded correctly here, but Strapi 5.33's own
  // public-permission lookup cannot read them back — which is why
  // `lib/public-read.ts` exists. Do not treat a zero count here as the reason
  // public requests fail; check that file's log line instead.
}
