# Live social stats for Data Community UNILAG — API feasibility (2026)

Research date: current session. Target: display live follower counts + recent posts for
Instagram `@datacomunilag`, X `@DataComUnilag`, LinkedIn `data-community-unilag`.

---

## 1. Bottom line (decision-ready)

| Platform | Automatable for free? | Official route | Cost | Effort | Verdict |
|---|---|---|---|---|---|
| **X** | **Yes — near-free** | `GET /2/users/by/username/:username` (app-only Bearer) + `GET /2/users/:id/tweets` | ~$0.01/profile read; ~**$0.30–0.60/month** polling 1 account daily | Low (1–2 h) | **Automate.** Cheapest, best-documented. Needs a card + purchased credits. |
| **Instagram** | **Yes, if you convert to Creator/Business** | Instagram API with **Instagram Login** (no Facebook Page needed) on *your own* account | $0 API; free | Medium (½–1 day + OAuth + token refresh) | **Automate own account.** No app review needed at Standard Access. Reading *other* accounts is not free/easy. |
| **LinkedIn** | **No (practically)** | `GET /rest/networkSizes/urn:li:organization:{id}?edgeType=COMPANY_FOLLOWED_BY_MEMBER` | $0 API, but Community Management API approval | High (approval process, unresolved permission question) | **Do not automate now. Manual entry + "last updated".** |

**Recommended architecture:** one CMS object `socialStats` with manual fields as the always-present
baseline, an optional server-side job that overwrites each platform's number when its integration
exists, and a rendered **"Last updated <date>"** per platform. Never call these APIs from the
browser — tokens must stay server-side.

---

## 2. Instagram

### 2.1 The Basic Display API is dead

- Meta announced on **4 Sept 2024** that Instagram Basic Display API would stop working on
  **4 December 2024**, and that *"all Instagram Basic Display API requests will fail from that day
  onwards."* Meta also wrote: *"After December 4th, 2024, there will no longer be a set of
  Instagram APIs for consumer developer apps."*
- Consequence: **personal Instagram accounts are no longer supported by any public Meta API.**
  Anything that claims to read a personal account is scraping or showing stale cache.
- Source (official): https://developers.facebook.com/blog/post/2024/09/04/update-on-instagram-basic-display-api/
  (corroborated by https://documentation.fynd.com/commerce/docs/extensions/available-extensions/deprecation-instagram-basic-display-api.md)

### 2.2 Reading an account you do NOT own/control

**Only one official path: Business Discovery.**

```
GET https://graph.facebook.com/v23.0/{your-ig-user-id}
  ?fields=business_discovery.username(datacomunilag){followers_count,media_count,media.limit(6){caption,media_url,permalink,timestamp}}
  &access_token={token}
```

Hard constraints (all of them matter):

- The **calling** account must be an Instagram **Business or Creator** account you administer.
- The **target** must also be a Business or Creator account and public.
  Personal accounts are not discoverable.
- Permissions: with **Facebook Login** — `instagram_basic` (+ `pages_show_list`,
  `pages_read_engagement`; `instagram_manage_insights` for insight fields). With **Instagram
  Login** — `instagram_business_basic`.
- **Advanced Access + Meta App Review** is required, because the target account has no role on your
  app. That means: app review submission, business verification, a screencast, typically
  **1–4 weeks per round and 2–3 rounds** (reported cycle).
- Rate limit commonly documented as **200 calls/hour per connected Instagram account**.
  *I could not re-open the official Meta rate-limit page in this session to reconfirm the number in
  2026 — treat 200/hr as "widely reported, verify before relying on it."*

**Verdict for a student club: not worth it.** It is free in dollars, expensive in review friction,
and you'd be reading your own account anyway.

### 2.3 Reading an account you DO administer (the realistic route)

```
GET https://graph.instagram.com/v23.0/{ig-user-id}?fields=id,username,followers_count,media_count
GET https://graph.instagram.com/v23.0/{ig-user-id}/media?fields=id,caption,media_type,permalink,timestamp,thumbnail_url&limit=6
```

- Permissions (Instagram Login): `instagram_business_basic`.
- **Standard Access covers accounts that have a role on your Meta app** — so for a single club
  account whose admin is also an app admin/tester, **no App Review is required**. This is the key
  unlock. (Advanced Access is only needed to act on accounts with no role on the app.)
- **Free tier: yes** — Meta's Graph API has **no per-request fee**. The real cost is setup time.
- Rate limit: ~200 calls/hour/account (same caveat as above).
- **Precondition:** `@datacomunilag` must be converted from a Personal to a **Creator or Business**
  account. The conversion is free and takes a few taps. With the **Instagram Login** flow you do
  **not** need to create/attach a Facebook Page (that was the old Facebook-Login requirement).
- Token hygiene: use a long-lived token and refresh it (60-day cycle) or you will silently break.

### 2.4 Unofficial / scraping routes — grey area, do not use

- `instaloader`, `snscrape`-style libraries, and commercial "Instagram data APIs" all work by
  reverse-engineering Instagram's private/internal endpoints or driving logged-in sessions.
- **Legal status is a genuine grey area, not clearly legal or illegal:**
  - In the US, *hiQ Labs v. LinkedIn* (9th Cir. 2022) held that scraping *publicly available* data
    is not "without authorization" under the **CFAA**. That is a criminal-statute holding only —
    it says nothing about **breach of contract**.
  - Meta's ToS explicitly prohibit automated collection, and Meta enforces technically (IP ranges,
    login walls, session invalidation) as well as legally.
  - Jurisdictions differ (EU/GDPR and others are materially stricter than the US).
- **Operational reality:** they break whenever the frontend changes, get IP-blocked without
  residential proxies, and carry account-suspension risk. A student club has no appetite for a
  legal letter or a banned club account.
- **Position:** treat as off-limits for a public club website. Third-party providers with free
  credits (CreatorCrawl ~50 free credits, ScrapeCreators ~100 free credits) are the same
  scrape-based model with a nicer invoice; the free credits are a sample, not a free tier.

---

## 3. X (Twitter)

### 3.1 There is no free tier in 2026

Official X developer docs now describe **only** two products: **Pay-per-use** and **Enterprise**.
The pricing page states plainly: *"The X API uses pay-per-usage pricing. No subscriptions—pay only
for what you use."* No free read allowance is listed anywhere in the docs.

Secondary reporting (Sorsa, updated July 2026) states the legacy free tier was folded into
pay-per-use on **6 Feb 2026**, that previously-active "Legacy Free" users were migrated with a
one-time **$10 voucher**, and that today only verified **public-utility / "for-good"** apps keep
free scaled access. *I could not find an official X page that states the retirement date explicitly
— the official docs simply no longer list a free tier. Treat the date as secondary-sourced.*

The old free tier was in any case **write-oriented** (post creation, no usable reads, no search) —
it was never able to read follower counts.

### 3.2 Can you read follower count with an app-only Bearer token?

**Yes — the endpoint is not gated, but every read is billed.**

```
GET https://api.x.com/2/users/by/username/DataComUnilag?user.fields=public_metrics,description
Authorization: Bearer <APP_BEARER_TOKEN>
```

- The endpoint's declared security schemes include **`BearerToken` (app-only)** — so yes, an
  app-only bearer token works. You do **not** need user-context OAuth for the public count.
- `followers_count` comes from the **`public_metrics`** user field.
- **Billing:** `User: Read = $0.010 per resource`. One lookup = one user resource = **$0.01**.
- **Deduplication:** the same resource requested twice within the same **24-hour UTC** window is
  charged once. So polling once a day costs **$0.01/day ≈ $0.30/month** for one account.
- **Recent posts:** `GET /2/users/:id/tweets?max_results=5&tweet.fields=created_at,public_metrics`
  → billed as `Post: Read = $0.005 per post`. Five posts/day ≈ $0.025/day ≈ **$0.75/month**.
  If the `id` is your own account and you own the developer app, this qualifies for **Owned Reads**
  at **$0.001 per resource** — i.e. ~$0.005/day.
- **Pay-per-use cap:** 3 million post reads per monthly billing cycle.
- Credits must be **purchased upfront** in the Developer Console; requests are blocked at zero
  balance. Auto-recharge and spending limits are available. *I could not confirm whether there is a
  minimum credit purchase — flag this before committing.*

### 3.3 Rate limits (official table, docs.x.com)

| Endpoint | Per app | Per user |
|---|---|---|
| `GET /2/users/by/username/:username` | 300 / 15 min | 900 / 15 min |
| `GET /2/users/:id/tweets` | 10,000 / 15 min | 900 / 15 min |
| `GET /2/users/me` | — | 75 / 15 min |

Rate limits and billing are **separate**: you can be within rate limits and still be billed, and to
hit a rate limit at no extra cost. There is no monthly fee to sign up.

### 3.4 Verdict

**Automate X.** It is the only platform here where you can be fully official, fully documented, and
pay under $1/month. The only prerequisites are a developer account, an app, **a payment card**, and
a small credit top-up.

---

## 4. LinkedIn

### 4.1 Yes, there is a follower-count endpoint

```
GET https://api.linkedin.com/rest/networkSizes/urn:li:organization:{ORG_ID}?edgeType=COMPANY_FOLLOWED_BY_MEMBER
Authorization: Bearer <MEMBER_TOKEN>
X-Restli-Protocol-Version: 2.0.0
Linkedin-Version: 202603
```

Response: `{"firstDegreeSize": 219145}`

- `networkSizes` returns the number of first-degree connections (followers) **for any
  organization**. This is exactly the number you want.
- The `edgeType` value is **version-sensitive**: `COMPANY_FOLLOWED_BY_MEMBER` for v202305+;
  `CompanyFollowedByMember` for ≤ v202304. They are not retro-compatible.
- The endpoint is protected by **3-legged OAuth** — a member must authorize your app.
- Resolve the org ID first:
  `GET https://api.linkedin.com/rest/organizations?q=vanityName&vanityName=data-community-unilag`

There is a richer alternative, **Follower Statistics**:

```
GET https://api.linkedin.com/v2/organizationalEntityFollowerStatistics?q=organizationalEntity&organizationalEntity=urn:li:organization:{ORG_ID}
```

→ returns `organicFollowerCount` / `paidFollowerCount`. This one **definitively requires
`rw_organization_admin` and the authenticated member must hold the `ADMINISTRATOR` role** on the
org.

### 4.2 What it takes to be allowed to call it

- LinkedIn's **Community Management API** is the product that grants the org permissions
  (`r_organization_admin`, `rw_organization_admin`, `r_organization_followers`,
  `r_organization_social`, …).
- Good news: it is **not a restricted API** — LinkedIn's page says it is *"available to all
  developers approved for Community Management API access"*, applied for through the standard
  process. (By contrast, Audience Insights / Media Planning are restricted, and Company
  Intelligence is closed to new applicants.)
- Access tiers:
  - **Development (default, auto-provisioned):** **500 API calls per app per 24h** and
    **100 calls per member per 24h**; BATCH_GET disallowed; webhooks disabled. Way more than enough
    for one lookup a day.
  - **Standard (must be applied for separately):** no restrictions. You do not need this.
- **`networkSizes` permission question — UNRESOLVED.** The Organization Lookup page lists
  `rw_organization_admin` / `r_compliance` as the API's permissions, but the "Retrieve Organization
  Follower Count" section itself lists no permission. Historically `networkSizes` has been
  callable with a plain member token, and several integration vendors document it with no special
  org-admin role. **I could not confirm this for 2026 from official docs.** This is the single
  highest-leverage unknown: if `networkSizes` works with a basic member token, LinkedIn becomes a
  medium-effort integration; if it needs `rw_organization_admin`, it needs Community Management API
  approval plus the club's LinkedIn Page **ADMINISTRATOR** role.
  **Recommendation: spend 30 minutes testing it with a throwaway app's member token before planning
  any LinkedIn work.**

### 4.3 Unauthenticated route

**None.** There is no legitimate public/unauthenticated LinkedIn endpoint for company follower
counts. LinkedIn's ToS explicitly prohibit scraping, and unlike the Meta/X scraping grey area,
LinkedIn has litigated aggressively: *hiQ Labs v. LinkedIn* ultimately ended in LinkedIn's favour
on the contract claim (consent judgment, 2022). Do not scrape LinkedIn.

### 4.4 Approval difficulty for a small student community

Achievable but bureaucratic, and it is a *club-level* dependency, not a developer-level one:

- Requires a LinkedIn Developer app linked to a **LinkedIn Page** the club controls.
- Requires the applicant to hold an **ADMINISTRATOR** role on `data-community-unilag`.
- Requires a real company/org identity for the app; a student club passes, but approval is manual.
- Realistically days-to-weeks, plus renewal/maintenance.

**Verdict: not worth it for a once-a-day follower number.** The payoff (one integer) does not
justify the process, especially while the permission question is open.

---

## 5. Legitimate fallbacks (concrete, per platform)

| Option | Instagram | X | LinkedIn |
|---|---|---|---|
| **Manual CMS field + "Last updated" date** | ✅ Recommended baseline | ✅ Baseline if no card | ✅ **Recommended** |
| **Official API, own account** | ✅ Instagram Login, no app review | ✅ ~$0.30–0.60/mo | ⚠️ possible, approval-heavy |
| **Official embed widget** | Post embeds work (`blockquote.instagram-media` + `embed.js`) but show **posts, not follower counts**; profile embeds were removed | Follow-button widget exists; whether it still renders a live follower count is **unconfirmed** | Company page "Follow" button — shows no count |
| **Third-party aggregator free tier** | CreatorCrawl (50 free credits), ScrapeCreators (100 free credits), Apify (~$5/mo credit) — all scrape-based | Sorsa (100 free requests), xpoz, etc. | CreatorCrawl/EnsembleData (paid) |
| **Scraping / unofficial libs** | ❌ grey area, ToS violation, unstable | ❌ ToS violation, breaks constantly | ❌ Don't — LinkedIn litigates |

**On aggregators:** none of them are official, all charge per call, the "free tiers" are samples
(50–100 calls) that expire, and you inherit their ToS exposure. For a club with no budget and one
developer, they add a dependency and a bill without removing the compliance question. The one
honest exception is using a paid aggregator's *starter* pack if you specifically need
multi-platform numbers and have ~$30–50/yr — but that still isn't the official route.

**The genuinely honest fallback is a manual number with a visible date.** It is not a defeat: a
"188 followers · updated 3 days ago" is more truthful than a stale scraped number presented as live.

---

## 6. Final recommendation for Data Community UNILAG

### Do this

1. **Ship the manual baseline first (day 1).** A `socialStats` object in the CMS:
   `{ platform, handle, url, followers, lastUpdated }` per platform, rendered with a "Last updated"
   label. This ships immediately, never breaks, and is the fallback for every platform.
2. **Automate X.** Create a developer app + buy a small credit top-up (~$5 lasts years at
   $0.01–0.04/day). A scheduled server job (daily) calls
   `GET /2/users/by/username/DataComUnilag?user.fields=public_metrics` and
   `GET /2/users/:id/tweets?max_results=5`. Write the results into `socialStats` and bump
   `lastUpdated`. Cache server-side; revalidate daily.
   - Fallback if no payment card is available to the club: keep X manual too. The blocker is
     billing, not engineering.
3. **Automate Instagram — conditionally on the account type.** Convert `@datacomunilag` to a
   **Creator** account (free, and worth doing regardless). Create a Meta app with **Instagram API
   with Instagram Login**, request `instagram_business_basic`, authorize the club's own account, and
   read `followers_count` + `/media`. Because the account has a role on the app, Standard Access
   should apply and **no App Review is needed**. Budget half a day, plus token-refresh handling.
   If the club doesn't want to own a Meta app/token, leave Instagram manual.
4. **Keep LinkedIn manual.** Do not start the Community Management API process for one number.
   Optionally, spend 30 minutes testing whether `networkSizes` accepts a plain member token; if it
   does and it is stable, revisit — otherwise leave it.
5. **Never call these APIs from the browser.** All calls go through a server route/cron; tokens live
   in server env vars. Client-side calls leak tokens and break on CORS.

### Don't do this

- Don't use `instaloader` or any scraper-backed service for a public club website.
- Don't submit a Meta App Review for Business Discovery just to read your own account.
- Don't present manually-entered numbers without a "last updated" date.
- Don't build a "live" ticker that calls three APIs on every page view — you will hit rate limits
  and burn X credits.

### Practical cost summary

| Platform | Route | Monthly cost | Dev effort | Ongoing |
|---|---|---|---|---|
| X | Pay-per-use, daily poll | **~$0.30–0.60** | 1–2 h | trivial |
| Instagram | Instagram Login, own account | **$0** | ½–1 day | token refresh every ~60 days |
| LinkedIn | none (manual) | $0 | 15 min | manual edit |
| **Total** | | **< $1/month** | ~1–2 days | low |

---

## 7. Sources

**Official**
- Meta — Update on Instagram Basic Display API (4 Sept 2024): https://developers.facebook.com/blog/post/2024/09/04/update-on-instagram-basic-display-api/
- Meta — Instagram API with Instagram Login: https://developers.facebook.com/docs/instagram-platform/instagram-api-with-instagram-login
- Meta — Instagram API with Facebook Login / Business Discovery: https://developers.facebook.com/docs/instagram-platform/instagram-api-with-facebook-login/business-discovery
- X — About the X API (pay-per-usage): https://docs.x.com/x-api/getting-started/about-x-api
- X — Pricing and credits: https://docs.x.com/x-api/getting-started/pricing
- X — Rate limits: https://docs.x.com/x-api/fundamentals/rate-limits
- X — Get Users by Username (schema + security schemes): https://docs.x.com/x-api/users/get-user-by-username
- LinkedIn — Organization Lookup (incl. Retrieve Organization Follower Count): https://learn.microsoft.com/en-us/linkedin/marketing/community-management/organizations/organization-lookup-api
- LinkedIn — Organization Network Size: https://learn.microsoft.com/en-us/linkedin/marketing/community-management/organizations/organization-network-size
- LinkedIn — Increasing Access (permissions, tiers, Community Management API): https://learn.microsoft.com/en-us/linkedin/marketing/increasing-access

**Secondary (used only where official pages were unreachable)**
- Storrito — Instagram API Changes in 2026: https://storrito.com/resources/instagram-api-2026/
- Fynd — Deprecation of Instagram Basic Display API: https://documentation.fynd.com/commerce/docs/extensions/available-extensions/deprecation-instagram-basic-display-api.md
- CreatorCrawl — Instagram API Cost and Pricing in 2026: https://creatorcrawl.com/blog/instagram-api-pricing-comparison/
- Sorsa — Is the Twitter (X) API Free in 2026?: https://api.sorsa.io/blog/is-twitter-api-free
- Gigazine — X API pay-per-use announcement (Feb 2026): https://gigazine.net/gsc_news/en/20260209-x-api-pay-per-use
- One — Retrieve an Organization's Follower Count: https://www.withone.ai/knowledge/linked-in/conn_mod_def%3A%3AGKRUZNmQdc0%3A%3Ac_Kog9SUT6OJfwU1s16vLg

## 8. Explicitly unconfirmed

1. **Instagram Business Discovery rate limit in 2026** — "200 calls/hour per IG account" is widely
   reported; I could not re-open Meta's official rate-limit page this session.
2. **X free-tier retirement date** — no official X page states it. Official docs simply no longer
   list any free tier; the 6 Feb 2026 date and $10 migration voucher come from secondary reporting.
3. **Whether X pay-per-use has a minimum credit purchase** — not stated in the docs I read.
4. **Whether LinkedIn `networkSizes` requires `rw_organization_admin` / org-admin role** — the
   official page is ambiguous. Test empirically before planning LinkedIn work.
5. **Whether X's follow-button widget still renders a live follower count** — unverified.
6. **Instagram embedded profile widgets** — post embeds survive; a follower-count profile widget
   does not appear to exist. Unverified beyond the post-embed case.
