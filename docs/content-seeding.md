# Content seeding

`pnpm seed` (in the backend) loads real content from the Obsidian vault into the
CMS. It is idempotent by slug — re-running updates rather than duplicating.

Stop the dev server first; the script boots its own Strapi instance.

```bash
cd The-Data-Community-UNILAG-Backend
pnpm seed
```

## What it loads, and from where

| Seeded | Source in the vault |
| ------ | ------------------- |
| Site settings (mission, stats, socials) | `Hackathon Brief.md` §7.1, `Onboarding Recap.md` |
| Four tracks + learning outcomes + tools | `Onboarding Recap.md`, `Study Group Onboarding Agenda.md` §0:15 |
| Team roster (12 people, roles, LinkedIn) | `Training Team.md`, "Updated Team" table |
| Blog categories + tags | Invented to fit the content model; safe to rename |
| Four sponsor tiers with benefits | `Hackathon Brief.md` §7.4 |
| Departments dropdown | `Datathon Registration Form.md` A7 |
| UNILAG Datathon 1.0 (public page) | `DCU Datathon Timeline.md` + `Hackathon Brief.md` §2, §5.4 |
| Registrable event + rule config | `Datathon Registration Website — Build Spec.md` §6 |
| Themes: Transportation, Agriculture, Healthcare | `Datathon Registration Form.md` §4 lookup tables |

## Deliberate choices

**Dates come from the Timeline, not the Brief.** The Brief says registration
closes 27 June and the finale is 1 August 2026. The Timeline says 8 October and
31 October 2026, and is marked in the vault as superseding the Brief. The Brief's
dates are already in the past. The seed uses:

- Registration opens: 8 September 2026
- Registration closes: 8 October 2026, 11:59 PM WAT
- Hacking: 10–24 October 2026
- Physical finale: 31 October 2026

**Follower counts are not seeded.** The vault records 14 Instagram followers
against 188 on X and 63 on LinkedIn and flags the figure as implausible. The
screenshot supplied shows 15. Rather than publish a number nobody has verified,
the field is left empty and the sponsors page renders "—" until you fill it in.

**One person appears twice.** David Emmanuel is seeded once as Executive Lead and
again as Machine Learning Lead, because the vault's roster lists him in both
capacities and the `team` field is single-valued. If you'd rather he appear once,
delete the `executive` row — the ML Lead row is the one referenced by the
Machine Learning track.

**No sponsor logos.** No sponsor has committed yet, so `sponsor` is empty and the
home and sponsors pages render without the "Backed by" section. Add sponsors in
Strapi and they appear automatically.

**`app/lib/site-defaults.ts` mirrors the seeded settings.** This is not
duplication for its own sake: it is the fallback that lets the frontend render
real copy when the CMS is unreachable or unseeded, which is exactly what happens
on a fresh clone. If you change site settings in Strapi, the fallback stays
stale — but it is only ever used when Strapi has nothing to say.

## After seeding

1. Sign in at <http://localhost:1337/admin> and check **Content Manager**.
2. Upload the DCU logo to **Site Settings → logo** and to each `team-member.photo`
   you have images for.
3. Replace the placeholder blog categories if you want different ones.
4. Write the first post — the blog is empty, so the home page's blog section
   hides itself until you publish something.
