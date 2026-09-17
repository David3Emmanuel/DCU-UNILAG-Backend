# Hardening notes

What was fixed relative to the reference build (`Desktop/David3Emmanuel`), and
what is knowingly still weak. The instruction was to *clone as-is and flag
appropriately* — so both columns matter.

## Fixed

| Issue in the reference build | What this build does |
| ---------------------------- | -------------------- |
| `src/index.ts` bootstrap empty — public-role permissions existed only as manually-clicked state in the CMS database, so a fresh clone 403'd on everything | `src/lib/permissions.ts` records the public role's grants on every boot. Only reads are public, plus the narrowly-scoped write actions that have their own validating controllers. See the Strapi defect below for why authorisation is *decided* elsewhere. |
| **Strapi 5.33.1 defect: the public role's content-API grants are unreadable.** `permission.findPublicPermissions()` — which the authentication strategy uses to build an anonymous visitor's ability — returns the plugin's own auth actions and none of the `api::` grants, even when the rows and their `up_permissions_role_lnk` links are correct in the database. Symptom: admin panel shows grants ticked, DB looks right, every public request 403s. | `src/lib/public-read.ts` wraps `auth.verify` and decides anonymous public reads from the route's own scope against an explicit allowlist of 28 public read actions. `GET`/`HEAD` only, and strictly never for a request carrying credentials. Writes and authenticated access are untouched. This is a workaround, not a fix — see below. |
| Draft reads rode the public role with no token | `app/lib/strapi.ts` sends `Authorization: Bearer $STRAPI_API_TOKEN` only for `status=draft`. The token is a server-only env var, never inlined into the browser bundle. |
| `/preview` compared the shared secret with `!==` and redirected to any URL | Constant-time comparison, and the redirect target must be a same-site path (`/…`, never `//…`). Cookie is `HttpOnly; SameSite=Lax; Max-Age=3600`. |
| Comments could be POSTed straight at the core collection route, so a submitter could set `approved: true` | A dedicated `comment.submit` controller accepts only `name`, `email`, `body`, `post` and forces `approved: false`. The moderation gate cannot be bypassed. |
| No `robots.txt` or `sitemap.xml` despite full SSR | Both exist, driven by `SITE_URL`. `robots.txt` disallows `/portal`, `/admin`, `/preview`, and the token routes. |
| Canonical URLs hardcoded and stale in one route | `app/lib/seo.ts` derives every canonical from `SITE_URL`. |
| `.env` was copied into the Docker build stage | `.env` and `.env.*` added to `.dockerignore`. |
| Two lockfiles, one stale, and the Dockerfile ran `npm ci` against the stale one | Single package manager (pnpm throughout); no `package-lock.json`. |
| No rate limiting on public write endpoints | `src/middlewares/rate-limit.ts` guards `POST` on `/api/comments`, `/api/post-stats`, `/api/join-requests`, `/api/registrations`. |
| Stock `strapi::cors` with no allowlist (any origin) | Explicit origin allowlist from `CORS_ORIGINS`. |
| Points/status history unenforceable | `points-ledger` and `review_events` are modelled as append-only, and every registration status change writes a `review_events` row with a mandatory note. |
| CSV export with no escaping | `adminExportCsv` quotes every cell, doubles inner quotes, and prefixes formula-triggering characters (`= + - @`) with an apostrophe. |
| Unused empty components and dead template files | `app/welcome/*` and unused `app/assets/*` removed. |

## Known weaknesses — read before launch

0. **The public-read fallback is a workaround for an upstream Strapi bug.**
   `src/lib/public-read.ts` documents the full diagnosis. In short: on Strapi
   5.33.1 the public role's content-API grants cannot be read back through any
   supported API — not the relation filter, not the role relation, not the
   permission service — so `auth.verify` is wrapped and anonymous reads are
   authorised from an explicit action allowlist instead.

   This is safe as written (GET/HEAD only, never for requests with credentials,
   and only for the 28 listed actions) but it is **not upstream behaviour**.
   When Strapi fixes the underlying lookup:

   1. Delete `src/lib/public-read.ts` and its call in `src/index.ts`.
   2. Verify each of the 28 actions in that file still resolves through
      `permission.findPublicPermissions()`. The list is the exact set of public
      reads to re-test.
   3. Re-run the smoke tests against `/api/tracks`, `/api/team-members`,
      `/api/community-events`, `/api/site-setting`, `/api/events`,
      `/api/themes`, `/api/departments`, `/api/sponsor-tiers` and `/api/posts`.

   Two approaches were tried and do not work — do not spend time re-attempting
   them: overriding `permission.findPublicPermissions` in `register()`, and a
   `src/extensions/users-permissions/strapi-server.js` override. The
   users-permissions service is a lazily-built factory keyed by name, so the
   strategy builds and keeps its own copy and never consults an override.

1. **Rate limiting is in-process.** `src/middlewares/rate-limit.ts` keeps buckets
   in a `Map`, which is correct for a single long-lived Railway container and
   wrong the moment there are two. Swap the store for Redis if this scales out.

2. **Likes are trivially inflatable.** `POST /api/post-stats/:slug/like` is
   public; dedupe is `localStorage` only. Fine for a blog reaction on a student
   community site — do not copy the pattern for anything that matters.

3. **The admin review surface uses one shared password.** This matches the build
   spec's explicit call that a role system is disproportionate for ≤50
   registrations. `ADMIN_PASSWORD` must be strong and rotated after the event.
   The member portal is a *different* auth model (magic links +
   `role_assignments`) and must not reuse this.

4. **`/register/edit/:token` is read-only in the UI.** The API
   (`PATCH /api/registrations/update`) is implemented and re-runs the full rule
   set, but the edit screen does not yet expose editing — it tells the user to
   email the Programs team. This is the most visible gap in the registration
   flow and is the first thing to finish (see `roadmap-status.md`).

5. **SMTP is unconfigured by default.** Without `SMTP_HOST`, sends are skipped
   and logged with an explicit `error` in `email_log`. This is deliberate: a dev
   environment should never silently pretend to have emailed anyone. But it
   means **no member gets a consent email until SMTP is set** — and the per-member
   email is the entire justification for building the registration site rather
   than using a form. Configure SMTP before opening registration.

6. **Turnstile is not wired.** The build spec's H13 names both a honeypot and a
   Cloudflare Turnstile token. Only the honeypot is implemented. A determined
   scripted attacker can still submit registrations; the `S4` IP-burst soft flag
   will surface them for a human, but the rate limiter is the only hard control.

7. **`PUBLIC_WRITE_RATE_LIMIT` is an unused env var.** The limiter reads its
   limits from middleware config, not that variable. Either wire it up or delete
   it — left in place so it isn't mistaken for a working control.

8. **No automated tests.** The rule engine is the one piece that genuinely
   warrants them (the build spec lists 18 acceptance scenarios). Nothing is
   tested beyond a manual pass. This is the highest-value next engineering task
   after the edit screen.

9. **Cloudinary credentials are shared with a personal project.** The
   `dcu-media` folder keeps assets separate, but the account is shared. Consider
   a dedicated account before launch.

10. **Data retention is unimplemented.** The roadmap requires a documented
    retention period and a deletion path for rosters and portfolios under
    Nigeria's NDPA. The schema supports it (`withdrawnAt`, consent booleans);
    nothing enforces a deletion date yet.
