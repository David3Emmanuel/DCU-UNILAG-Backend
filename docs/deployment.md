# Deployment

Two services, one database, one media bucket. Self-hosted Strapi on Railway
(per your choice), Postgres on Railway, Cloudinary for uploads.

```
Browser
  │
  ├──► Frontend (React Router 7 SSR, Node server)   ── env: VITE_STRAPI_URL, SITE_URL
  │         │
  │         └── server-side fetches + /preview + Strapi preview iframe
  │
  └──► Backend (Strapi 5, Node)                      ── env: see below
            ├──► Postgres (Railway)                   DATABASE_URL
            └──► Cloudinary (folder: dcu-media)       CLOUDINARY_*
```

## 1. Postgres on Railway

Create a Postgres service. Railway exposes `DATABASE_URL` and, on the private
network, `DATABASE_PRIVATE_URL`. The backend prefers the private URL when present
(see `config/database.ts`), so intra-project traffic never leaves Railway.

You do **not** need to run migrations by hand, Strapi syncs its schema on boot in
development. For production, see "Schema in production" below.

## 2. Backend on Railway

Point a Railway service at the `The-Data-Community-UNILAG-Backend` directory.

- **Build:** `pnpm install --frozen-lockfile && pnpm build`
- **Start:** `pnpm start`
- **Node:** 20 or 22 (the `engines` field allows `>=20 <=24`)

### Required environment variables

```ini
NODE_ENV=production
HOST=0.0.0.0
PORT=1337
PUBLIC_URL=https://<your-strapi-domain>

# Postgres
DATABASE_CLIENT=postgres
DATABASE_URL=${{Postgres.DATABASE_URL}}      # or DATABASE_PRIVATE_URL
DATABASE_SSL=false                            # true if connecting over the public proxy

# Secrets, generate fresh ones. Never reuse the local values.
APP_KEYS=<4 comma-separated base64 secrets>
API_TOKEN_SALT=<base64>
ADMIN_JWT_SECRET=<base64>
TRANSFER_TOKEN_SALT=<base64>
ENCRYPTION_KEY=<base64>
JWT_SECRET=<base64>

# Media, keep DCU assets out of any other project's folder
CLOUDINARY_NAME=<cloud name>
CLOUDINARY_KEY=<api key>
CLOUDINARY_SECRET=<api secret>
CLOUDINARY_FOLDER=dcu-media

# Frontend + preview
CLIENT_URL=https://<your-frontend-domain>
CORS_ORIGINS=https://<your-frontend-domain>
PREVIEW_SECRET=<64-hex>                       # MUST match the frontend

# Admin review surface
ADMIN_PASSWORD=<strong, unique>
SESSION_SECRET=<64-hex>

# Email, required before opening registration
SMTP_HOST=smtp.resend.com
SMTP_PORT=587
SMTP_USER=resend
SMTP_PASS=<resend api key>
MAIL_FROM=Data Community UNILAG <hello@yourdomain>
MAIL_REPLY_TO=hello@yourdomain
PARTICIPANT_WHATSAPP_URL=<whatsapp group invite>
```

`PUBLIC_URL` matters: Strapi builds absolute media URLs from it, and a wrong
value produces images that 404 in production while working locally.

## 3. Frontend on Vercel

The frontend deploys to **Vercel**. Note that the Dockerfile in the repo is a
**Railway/Node pattern** (`react-router build` produces `build/server/index.js`,
served by `react-router-serve`). Vercel does not use it. Vercel runs the app on
its own runtime and needs to know this is a React Router 7 framework app.

- **Root directory:** `The-Data-Community-UNILAG-Frontend` if you deploy from the
  monorepo-ish parent; otherwise the repo root.
- **Build command:** `pnpm build`
- **Install command:** `pnpm install --frozen-lockfile`
- **Output:** Vercel's React Router preset handles `build/client` and
  `build/server` itself. Do **not** set a Start command.

> **Verify this before you trust it.** React Router 7 SSR on Vercel may need its
> preset wired into `react-router.config.ts` rather than being auto-detected. If
> the first deploy 404s or renders nothing, that is the cause, and the fix is
> adding the Vercel preset to the config, not changing the build command. I have
> not deployed this and cannot confirm which applies, so treat the framework
> preset Vercel detects as the thing to check first.

### Environment variables

Set these in **Vercel → Project → Settings → Environment Variables**, for
Production *and* Preview:

```ini
VITE_STRAPI_URL=https://<your-railway-strapi-domain>
PREVIEW_SECRET=<the same 64-hex value as the backend>
```

`VITE_*` values are **inlined at build time**, so they must be present in the
build environment. The client's own `SITE_URL` therefore derives from the deploy
host rather than from a var, which is why `VITE_SITE_URL` is absent above.

`PREVIEW_SECRET` is read at runtime via `process.env`, so it must be a real
runtime variable, not a build one. It must match the backend exactly or the
Strapi preview button will 401.

### What the environment does not fix

`app/lib/env.ts` reads `process.env` inside a module that client components
import. That is guarded, and on Vercel's Node runtime the guard resolves
correctly. If you later deploy to a pure edge runtime, re-check that file first:
an undefined `process` there throws during module init and no page hydrates,
while the server-rendered HTML still looks perfect.

### Environment variables

```ini
VITE_STRAPI_URL=https://<your-strapi-domain>
VITE_SITE_URL=https://<your-frontend-domain>
PREVIEW_SECRET=<same 64-hex as the backend>
STRAPI_API_TOKEN=<Strapi API token, server-side only>
```

> `VITE_*` values are **inlined at build time**. Set them in the build
> environment, not only at runtime. `PREVIEW_SECRET` and `STRAPI_API_TOKEN` are
> read at runtime via `process.env`, so they must be real runtime variables.

`STRAPI_API_TOKEN` is what lets the blog loader read draft content during preview.
Create it in Strapi: *Settings → API Tokens → Create new API Token*, type
**Read-only**, and grant it `post` find/findOne. Without it, preview shows the
published version and the draft banner lies.

## 4. Strapi API token for preview

1. Strapi admin → **Settings → API Tokens → Create new API Token**
2. Name: `frontend-preview`, Type: **Read-only**, Duration: unlimited (or per session)
3. Copy the token into the frontend's `STRAPI_API_TOKEN`

## 5. First-run checklist

- [ ] Backend deployed and reachable at `PUBLIC_URL`
- [ ] Strapi admin user created (first visit to `/admin`)
- [ ] `STRAPI_API_TOKEN` created and set on the frontend
- [ ] `PREVIEW_SECRET` identical in both services
- [ ] `pnpm seed` run against production (or content entered by hand)
- [ ] SMTP configured and a test registration submitted end to end
- [ ] Cloudinary showing uploads under `dcu-media/`
- [ ] `robots.txt` and `sitemap.xml` reachable and pointing at the real domain
- [ ] `/admin` reachable from the frontend and the shared password changed from
      any value used during development

## 6. Schema in production

Strapi auto-syncs collection schemas on boot, which is convenient but means an
accidental field deletion destroys a column. Once real roster data exists:

1. Set `NODE_ENV=production` so auto-sync is restricted.
2. Generate migrations before changing any content type:
   `pnpm strapi migration:generate` (Strapi 5). Review and commit them.
3. Take a Railway backup before deploying a schema change.

## 7. Backups

Railway's Postgres service supports automated backups. Enable them, then actually
run a restore drill once, an untested backup is not a backup. The roadmap lists
"a documented restore drill" as a Phase 8 exit criterion.
