# Data Community UNILAG — Backend

Strapi 5 CMS and API for the Data Community UNILAG platform. This repo is the
backend half; the public site, registration wizard, portal and admin surfaces
live in the sibling **`The-Data-Community-UNILAG-Frontend`** repo.

## Quick start

Requires **Node 20+** and **pnpm**.

```bash
pnpm install
cp .env.example .env      # then fill in the secrets — see below
pnpm develop              # http://localhost:1337   (admin at /admin)
```

The database defaults to **SQLite** locally (`DATABASE_CLIENT=sqlite`), so there
is nothing to install. Production uses Postgres on Railway.

### Secrets

`pnpm develop` will fail without secrets in `.env`. Generate them:

```bash
node -e "console.log(require('crypto').randomBytes(16).toString('base64'))"
```

One value each for `APP_KEYS` (four, comma-separated), `API_TOKEN_SALT`,
`ADMIN_JWT_SECRET`, `TRANSFER_TOKEN_SALT`, `ENCRYPTION_KEY`, `JWT_SECRET`,
`SESSION_SECRET`, plus a 64-hex `PREVIEW_SECRET` that must **match the
frontend's** value exactly.

Then create the first Strapi administrator at <http://localhost:1337/admin>.

### Seed the content

The CMS starts empty. To load the real content (tracks, team, Datathon 1.0,
sponsor tiers, departments, site settings):

```bash
pnpm seed        # stop the dev server first — the script boots its own Strapi
```

See `docs/content-seeding.md` for what it loads and where each item came from.

## What lives here

**32 content types** across four surfaces:

- **Public content** — `track`, `curriculum-week`, `team-member`,
  `community-event`, `sponsor`, `sponsor-tier`, `resource`, `join-request`,
  `site-setting`
- **Blog** — `post`, `category`, `tag`, `comment`, `post-stat`
- **Identity & portal** — `person`, `account`, `cohort`, `membership`,
  `role-assignment`, `program-session`, `challenge`, `submission`,
  `points-ledger`, `attendance-record`, `accountability-pair`
- **Registration engine** — `event`, `theme`, `department`,
  `event-registration`, `registration-member`, `review-event`, `email-log`

### The registration engine

`src/lib/rules.ts` is the authoritative implementation of the Datathon rule set:

- **Hard rules H1–H13** block submission — team size, track diversity, the
  non-data cap, study-group requirement, duplicate email/matric, team-name
  uniqueness, theme ranking, agreements, field formats, honeypot.
- **Soft flags S1–S4** accept the submission but route it to `query` for a
  human — a person on two teams, a near-duplicate team name, a possible roster
  swap, an IP burst.

Rule IDs trace back to the vault's build spec, so a dispute can be resolved by
reading the spec rather than the code.

`scripts/acceptance-test.ps1` exercises it end to end. Run
`node scripts/clear-test-registrations.cjs` first — the engine is stateful by
design (S1 and S4 are cross-registration checks), so leftover test data changes
later results.

## Two design rules the schema enforces

1. **`points-ledger` is append-only.** A member's score is `SUM(delta)`, never a
   stored column. Never update or delete a ledger row — post a correcting row.
2. **A person, an account, and a membership are three different things.**
   Conflating them is why community sites end up unable to represent alumni.

## Documentation

| Doc | Covers |
| --- | ------ |
| `docs/deployment.md` | Railway, Postgres, Cloudinary, env vars, first-run checklist |
| `docs/hardening.md` | Known weaknesses, and the Strapi 5.33 permissions defect + its workaround |
| `docs/content-seeding.md` | What the seed loads, and which source each item came from |
| `docs/open-questions.md` | Decisions still needing a human |
| `docs/roadmap-status.md` | What's live, what's scaffolded, what's next, and verified test results |

Design and frontend docs (brand tokens, the UI review) live in the frontend repo.

## Heads-up for whoever picks this up

`src/lib/public-read.ts` works around a genuine Strapi 5.33.1 bug: the public
role's content-API grants cannot be read back through any supported API, so
every public request 403s even when the rows and links are correct in the
database. The file documents the full diagnosis, two approaches that do *not*
work, and how to remove the workaround once Strapi fixes it. Read it before
"fixing" the permission setup.
