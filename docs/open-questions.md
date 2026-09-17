# Open questions

Decisions that need a human — from the community, from Training, or from you.
These are pulled from the vault's own "Open decisions" sections plus what surfaced
during the build. Each one names where it blocks something.

## Blocking, needs an answer before launch

### 1. H4's degenerate case — is a single track + a non-data member "diverse"?

The rule: a team must not be made up entirely of one track. The ambiguity: a
two-person team of one data-role member plus one non-data member has only **one**
data track. Is that diverse?

**What I implemented:** treated as **valid**. The build spec recommends this
reading ("the rule targets monotrack *data* teams"), and hard-rejecting a
two-person team for the sin of having zero diversity among one person is absurd.

**Why it still needs confirming:** the spec itself says *"Confirm with Training
before you encode it — this is the one rule with no obviously correct reading."*
It is encoded now. If Training disagrees, the change is the `dataMembers(members).length > 1`
guard in `src/lib/rules.ts` and `app/lib/rules.ts`.

### 2. SMTP provider and the from-address

No member consent email goes out until SMTP is configured
(`SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM`). Resend's free
tier over SMTP is sufficient.

Also unresolved: does `datacommunityunilag.com` exist as a mailbox? The vault's
build spec flags the event inbox as a placeholder to confirm before publishing.

### 3. Domain and hosting

No domain has been confirmed. `SITE_URL` and `VITE_SITE_URL` are placeholders.
Everything derives from them, so this is a one-line change — but it must be
settled before the site is publicised to sponsors.

### 4. The logo

`docs/logo.svg` is a **faithful SVG redraw** of the 400×400 JPG you supplied, not
the designer's original vector. It is good enough to build against and should be
replaced with the real asset before launch. Same for the brand palette in
`docs/brand.md` — the values were sampled from the logo and the Instagram grid,
not issued by Design.

## Important, does not block

### 5. Roster freezing and substitutions

Editing is open until the deadline. After that, can teams substitute members at
all? If yes, that needs a change-request flow, which is extra scope. Currently
there is no post-deadline change path except an admin editing in Strapi — which
breaks the "one write path" rule and should not be relied on.

### 6. Theme capacity — enforced or advisory?

`theme.capacity` exists and is seeded at 50 per theme. Nothing enforces it at
submit. Auto-enforcement risks rejecting a team for the theme they most wanted;
advisory means you balance by hand after registration closes. Recommendation:
advisory with the rank shown in the admin review table.

### 7. One shared individual pool for Datathon and DataKnights?

If both events run an individual-matching path, you would be matching twice.
Decide whether individuals live in one shared pool or per event.

### 8. Data retention period

How long are rosters and portfolio links kept after the event? Sponsor CV access
is consent-gated, so there needs to be a stated deletion date and a way to honour
withdrawals. The schema supports it but nothing enforces it.

### 9. Public leaderboard, or members-only?

The roadmap flags this as a decision requiring care with students — "shaming-adjacent
features need care". My default is members-only.

### 10. Who administers this after you?

Succession determines how much admin UI is mandatory. Everything is currently
editable in the Strapi admin panel, which is a workable handover surface, but the
roadmap's answer changes how much custom admin UI is worth building.

### 11. Is the platform one cohort or all future cohorts?

Assumed **all cohorts from the start** (cheap now, expensive to retrofit).
Confirm.

### 12. Does the portal replace Google Classroom or sit beside it?

Replacing means owning assignment tracking and grading — significant extra scope.

## Verified during the build

- **Instagram follower count.** The vault records 14 followers alongside 188 on X
  and 63 on LinkedIn. The screenshot you supplied shows **15 followers** and the
  handle `@datacomunilag` (lowercase), while the vault records `@DataComUnilag`.
  Instagram handles are case-insensitive, so both work — but the follower figure
  is plausible and the vault's own warning ("for a community of 100 active
  members, 14 is implausible") can be relaxed. The seeded `site-setting` carries
  no follower counts, so nothing false is published.
- **Datathon dates.** The Hackathon Brief says 27 June / 1 August 2026; the
  Datathon Timeline says 8 October / 31 October 2026. The **Timeline wins** — it
  is marked in the vault as superseding the Brief, and the Registration Form spec
  follows it. The seed uses 8 Oct (closes) and 31 Oct (finale).
