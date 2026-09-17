# Roadmap status

Where the build actually stands against the vault's
`DCU Platform — Architecture & Roadmap.md`. Updated as work lands.

Legend: **Live** = works end to end · **Partial** = exists but incomplete ·
**Scaffolded** = data model + honest placeholder page · **Not started**

## Public site — Live

| Surface | Status | Notes |
| ------- | ------ | ----- |
| Home | Live | Hero, stats, tracks, upcoming events, sponsors, blog preview, CTA. CMS-driven with a fallback so a fresh clone renders real copy. |
| About | Live | Mission, programme rhythm table, accountability, five teams, team summary. |
| Tracks + curriculum | Live | Index and per-track pages with lead, tools, learning outcomes, curriculum weeks, track resources. |
| Team | Live | Grouped by team, photos, LinkedIn. `isPublic` gates visibility. |
| Events + detail | Live | Upcoming/past split, key details, prizes, sponsors, registration CTA. |
| Sponsors | Live | Why-sponsor, audience metrics, four tiers with benefits, enquiry CTA. |
| Resources | Live | Grouped by category, filterable by track. |
| Blog | Live | Pagination, categories, tags, featured posts, moderated comments, likes, RSS. |
| Join | Live | Writes a `join-request`. **Nothing reviews them yet** — no admin UI for join requests; they sit in the CMS. |
| SEO | Live | Per-route meta, canonical from `SITE_URL`, `sitemap.xml`, `robots.txt`, RSS. |
| Strapi preview | Live | Draft/live toggle, hardened `/preview`, `frame-ancestors` CSP. |

## Registration engine — Partial

| Piece | Status | Notes |
| ----- | ------ | ----- |
| Rule engine | Live | H1–H13 hard, S1–S4 soft, in `src/lib/rules.ts` (authoritative) mirrored in `app/lib/rules.ts`. **Verified**: `scripts/acceptance-test.ps1` passes 11/11 with the exact rule IDs asserted. |
| Wizard | Live | Six steps, inline validation, live team-composition panel, `localStorage` autosave. |
| Server validation | Live | `POST /api/registrations` re-runs the full rule set; the client is never authoritative. |
| Consent emails | Live (needs SMTP) | Lead summary + per-member record and withdraw link. **Not sent until SMTP is configured** — sends are logged to `email_log` with an explicit error instead. |
| Edit by token | **Partial** | API works (`PATCH /api/registrations/update`, re-runs all rules). The UI is read-only and directs users to email the Programs team. |
| Withdraw by token | Live | Removes the member; collapses the team to `withdrawn` if it drops below minimum and alerts the lead. |
| Admin review | Live | Password-gated table, roster + rule verdict, status workflow requiring a note, CSV export. |
| Rate limiting | Live | In-process; see `hardening.md`. |
| Turnstile | Not started | Honeypot only. |
| Tests | **Partial** | 11 of the build spec's 18 scenarios are automated and passing (`scripts/acceptance-test.ps1`). The remaining 7 — deadline enforcement at 23:58 vs 00:01, edit-after-close, invalid/reused edit tokens, and member withdrawal collapsing a team — are not yet covered. Run with `scripts/clear-test-registrations.cjs` first; the engine is stateful by design. |

## Member portal — Scaffolded

Every dependency is modelled and seeded; the authenticated experience is not built.

| Module | Status | Backed by |
| ------ | ------ | --------- |
| Magic-link auth | Not started | `person`, `account`, `role-assignment` |
| Dashboard | Scaffolded | `program-session`, `challenge` |
| Materials | Scaffolded | `resource`, `program-session`, `track` |
| Challenges & submissions | Scaffolded | `challenge`, `submission`, `points-ledger` |
| Leaderboard | Scaffolded | `points-ledger`, `accountability-pair`, `membership` |
| Accountability pairs | Scaffolded | `accountability-pair`, `submission` |
| Sessions claim board | Scaffolded | `program-session` (the v5 "TBD" signal is now `status = placeholder`) |
| Attendance + self check-in | Not started | `attendance-record` |
| ICS calendar feed | Not started | `program-session` — DB is truth, Google Calendar subscribes |

## Admin surfaces — Partial

| Surface | Status | Notes |
| ------- | ------ | ----- |
| Registration review | Live | `/admin` on the frontend. |
| Strapi admin | Live | Full CRUD on all 32 content types out of the box. |
| Join-request review | Not started | Submissions land in the CMS; no dedicated queue. |
| Members / roles / cohorts | Not started | Editable in Strapi only. |
| Points adjustment | Not started | Rows can be added in Strapi with a reason; no UI. |

## Cross-cutting

| Concern | Status | Notes |
| ------- | ------ | ----- |
| Auth (portal) | Not started | Magic link via SMTP + signed HttpOnly cookie. |
| Auth (admin) | Live | Shared password + HMAC cookie. Event-scoped by design. |
| File storage | Live | Cloudinary, `dcu-media` folder. |
| Email | Live (needs SMTP) | Nodemailer provider + `email_log` table. |
| Audit | Live | `review_events`, `points-ledger`, `attendance-record` append-only by contract. |
| Privacy / NDPA | Partial | Consent booleans and `withdrawnAt` exist; retention period and deletion path do not. |
| Accessibility | Partial | Semantic landmarks, focus rings, `prefers-reduced-motion`, labelled inputs. No WCAG AA audit yet. |
| Analytics | Not started | Roadmap wants Plausible/Vercel Analytics, explicitly **not** Google Analytics. |
| Backups | Not started | Railway Postgres backups + a documented restore drill. |

## Suggested next order

1. **Configure SMTP and do a live dry run** with two real teams. The rule engine
   is now verified by an automated suite, but nothing has sent an actual email —
   and the per-member consent email is the entire justification for building a
   registration site rather than using a form.
2. **Finish the edit screen** (`/register/edit/:token`). The API is done and
   re-runs the full rule set; only the form is missing. It is the most visible
   gap in a flow that is otherwise complete.
3. **Cover the remaining 7 acceptance scenarios** — deadlines, token abuse and
   team collapse. These are the rules most likely to be wrong in ways the
   current suite cannot see.
4. **Join-request review queue**, so `/join` becomes a working funnel rather than
   a mailbox.
5. **Magic-link auth**, which unblocks every portal module at once.

## Verified working

Recorded so the next person does not have to re-derive it:

| Check | Result |
| ----- | ------ |
| Public API reads | 200 — `/api/tracks` (4), `/api/team-members` (12), `/api/community-events` (1), `/api/site-setting`, `/api/departments` (11), `/api/themes` (3), `/api/events` (1), `/api/sponsor-tiers` (4), `/api/posts`, `/api/categories` (4) |
| Public API writes | 403 — `POST /api/tracks` correctly refused |
| Registration rule engine | 11/11 acceptance scenarios, exact rule IDs asserted |
| Frontend routes | 19/19 return 200, including `rss.xml`, `sitemap.xml`, `robots.txt` and the 404 route |
| Seeded content on pages | Tracks, team roster, sponsor tiers, Datathon, departments and themes all render from the CMS; no fallback copy leaking |
| Both projects typecheck | `pnpm typecheck` clean in backend and frontend |
| Backend production build | `pnpm build` clean — all 32 content types compile |
