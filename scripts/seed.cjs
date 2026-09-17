/**
 * Seeds the CMS from the Obsidian vault.
 *
 * Run with the server stopped:  pnpm seed
 *
 * Sources:
 *  - 04 Communities & Volunteering/Data Community UNILAG/...
 *  - Hackathon Brief.md §3, §5.4, §7
 *  - DCU Datathon Timeline.md  (authoritative for dates — supersedes the Brief)
 *  - Training Team.md          (roster)
 *  - Onboarding Recap.md       (programme rhythm, track descriptions)
 *  - Datathon Registration Form.md §2 (departments)
 *
 * This is idempotent by slug: re-running updates rather than duplicating.
 */

/**
 * Entry point: compile the app, load it, run the seed, exit.
 *
 * `compileStrapi` is required because Strapi 5 loads TypeScript content types
 * from a compiled `.strapi` directory; without it the document service has no
 * schemas registered and every create fails.
 */
async function run() {
  const { compileStrapi, createStrapi } = require('@strapi/strapi');

  const appContext = await compileStrapi();
  const app = await createStrapi(appContext).load();

  try {
    await seed(app);
    app.log.info('[seed] Complete.');
    await app.destroy();
    process.exit(0);
  } catch (err) {
    app.log.error('[seed] Failed');
    console.error(err);
    await app.destroy().catch(() => {});
    process.exit(1);
  }
}

const TRACKS = [
  {
    name: 'Machine Learning',
    code: 'ml',
    order: 1,
    accentColor: '#1B4FC4',
    tagline: 'Models, algorithms, prediction',
    summary:
      'Build models that learn from data and make predictions. You start with the maths that actually matters, then move to training, evaluating and deploying real models.',
    whatYouLearn: [
      'Supervised and unsupervised learning',
      'Regression and classification from first principles',
      'Feature engineering and model evaluation',
      'Neural networks and when not to use them',
      'Deploying a model behind an API',
    ],
    tools: ['Python', 'scikit-learn', 'pandas', 'NumPy', 'Jupyter', 'TensorFlow'],
    leadName: 'David Emmanuel',
  },
  {
    name: 'Data Science',
    code: 'ds',
    order: 2,
    accentColor: '#2E9E4F',
    tagline: 'End-to-end analysis, statistics, storytelling',
    summary:
      'Take a question from raw data to a defensible answer. Statistics you can justify, analysis you can reproduce, and findings a non-technical audience can act on.',
    whatYouLearn: [
      'Exploratory data analysis that finds real signal',
      'Statistical inference and hypothesis testing',
      'Reproducible analysis notebooks',
      'Data storytelling and visualisation',
      'Capstone: a full analysis from question to recommendation',
    ],
    tools: ['Python', 'pandas', 'Matplotlib', 'Seaborn', 'Jupyter', 'SQL'],
    leadName: 'Sumayah Adegbite',
  },
  {
    name: 'Data Engineering',
    code: 'de',
    order: 3,
    accentColor: '#00A5A5',
    tagline: 'Pipelines, infrastructure, the data backbone',
    summary:
      'Build the plumbing everything else depends on. Ingestion, transformation, orchestration and storage — the work that decides whether analysis is possible at all.',
    whatYouLearn: [
      'Relational modelling and normalisation',
      'ETL and ELT pipeline design',
      'Orchestration and scheduling',
      'Working with APIs and messy sources',
      'Data quality checks and failure handling',
    ],
    tools: ['Python', 'SQL', 'PostgreSQL', 'Airflow', 'Docker', 'dbt'],
    leadName: 'Ray',
  },
  {
    name: 'Data Analysis',
    code: 'da',
    order: 4,
    accentColor: '#F0921E',
    tagline: 'Business insight, dashboards, SQL-heavy',
    summary:
      'Answer business questions with data and make the answer legible. Heavy SQL, dashboards people actually open, and the judgement to know what a number means.',
    whatYouLearn: [
      'SQL from basic selects to window functions',
      'Business metric definition and tracking',
      'Dashboard design that survives contact with users',
      'Cohort and funnel analysis',
      'Excel-to-SQL-to-Python without the drama',
    ],
    tools: ['SQL', 'Excel', 'Power BI', 'Tableau', 'Python', 'Google Sheets'],
    leadName: 'Sumayah 2',
  },
];

const TEAM = [
  { fullName: 'David Emmanuel', role: 'Lead; ML Lead', team: 'executive', order: 1, linkedin: 'https://www.linkedin.com/in/david3emmanuel' },
  { fullName: 'Ogunade Moses', role: 'Deputy Lead', team: 'executive', order: 2, linkedin: 'https://www.linkedin.com/in/moses-ogunade-863622345' },
  { fullName: 'David Emmanuel', role: 'Machine Learning Lead', team: 'training', order: 10, linkedin: 'https://www.linkedin.com/in/david3emmanuel' },
  { fullName: 'Sumayah Adegbite', role: 'Data Science Lead', team: 'training', order: 11, linkedin: 'https://www.linkedin.com/in/sumayahadegbite' },
  { fullName: 'Ray', role: 'Data Engineering Lead', team: 'training', order: 12 },
  { fullName: 'Sumayah 2', role: 'Data Analysis Lead', team: 'training', order: 13, linkedin: 'https://www.linkedin.com/in/sumayyah-adelopo-589069377' },
  { fullName: 'Zainab Awofeso', role: 'Machine Learning Mentor', team: 'training', order: 14, linkedin: 'https://www.linkedin.com/in/zaynab-awofeso/' },
  { fullName: 'Miriam Itopa Odeyiany', role: 'Data Science Mentor', team: 'training', order: 15, linkedin: 'https://www.linkedin.com/in/miriam-itopa-odeyiany' },
  { fullName: 'Ayodeji Dennis Ajayi', role: 'Data Engineering Mentor', team: 'training', order: 16, linkedin: 'https://www.linkedin.com/in/ayodeji-dennis-ajayi-' },
  { fullName: 'Elakhe Rosemary Omolegho', role: 'Facilitator', team: 'training', order: 17, linkedin: 'https://www.linkedin.com/in/rosemary-elakhe-3758672b0/' },
  { fullName: 'Divine', role: 'Data Science Deputy Lead', team: 'training', order: 18 },
  { fullName: 'Afolabi Mustapha', role: 'Facilitator', team: 'training', order: 19, linkedin: 'https://www.linkedin.com/in/mustapha-afolabi-796935337/' },
];

const CATEGORIES = [
  { name: 'Announcements', description: 'Programme updates, schedule changes and everything the whole cohort needs to read.', accentColor: '#1B4FC4' },
  { name: 'Session Recaps', description: 'What we covered in the Saturday execution sessions and the mentorship calls.', accentColor: '#2E9E4F' },
  { name: 'Datathon', description: 'Everything about UNILAG Datathon 1.0 — problem statements, timelines and results.', accentColor: '#F0921E' },
  { name: 'Members', description: 'Project showcases, capstone write-ups and member writing.', accentColor: '#00A5A5' },
];

const SPONSOR_TIERS = [
  {
    name: 'Title Sponsor',
    rank: 'title',
    amount: 1000000,
    slots: 1,
    order: 1,
    benefits: [
      'Event renamed: "UNILAG Datathon 1.0 powered by [Company]"',
      'Logo on all materials: banners, flyers, digital assets, certificates',
      'Dedicated speaking slot at opening and/or awards ceremony',
      'Named prize category or branded challenge track',
      'Booth / table at the physical finale',
      'Dedicated feature post across all platforms',
      'Access to participant CVs / portfolios (with consent)',
      'Verbal acknowledgment throughout the event',
    ],
  },
  {
    name: 'Gold Sponsor',
    rank: 'gold',
    amount: 500000,
    slots: 2,
    order: 2,
    benefits: [
      'Logo prominently on all event materials',
      'Speaking slot (5–10 minutes) at the finale',
      'Booth / table at the physical finale',
      'Feature post across all platforms',
      'Access to participant CVs / portfolios (with consent)',
      'Logo on participant certificates',
    ],
  },
  {
    name: 'Silver Sponsor',
    rank: 'silver',
    amount: 250000,
    slots: 3,
    order: 3,
    benefits: [
      'Logo on event materials and digital assets',
      'Social media mention and tag on event posts',
      'Brand mentioned during proceedings',
      'Logo on participant certificates',
    ],
  },
  {
    name: 'Bronze / Community Sponsor',
    rank: 'bronze',
    amount: 100000,
    slots: null,
    order: 4,
    benefits: [
      'Logo on digital event materials',
      'Social media mention',
      'Brand acknowledged at the event',
    ],
  },
];

const DEPARTMENTS = [
  'Computer Science',
  'Statistics',
  'Systems Engineering',
  'Electrical/Electronics Engineering',
  'Mechanical Engineering',
  'Civil Engineering',
  'Mathematics',
  'Actuarial Science',
  'Economics',
  'Business Administration',
  'Other',
];

const SITE_SETTINGS = {
  siteName: 'Data Community UNILAG',
  shortName: 'DCU',
  tagline: 'Technical development, not certificates.',
  mission:
    'A student-led community at the University of Lagos whose primary mission is Technical Development — building technically sound members through structured training, mentorship, and practical learning opportunities.',
  university: 'University of Lagos',
  location: 'Akoka, Lagos',
  contactEmail: 'hello@datacommunityunilag.com',
  cohortSize: 100,
  stats: [
    { label: 'Active cohort', value: '100', hint: '2025/2026 session' },
    { label: 'Tracks', value: '4', hint: 'ML · DS · DE · DA' },
    { label: 'Study group weeks', value: '8', hint: 'Hybrid, beginner-friendly' },
    { label: 'Expected to finish', value: '~50', hint: 'with a capstone project' },
  ],
  socials: [
    { platform: 'Instagram', handle: '@DataComUnilag', url: 'https://www.instagram.com/DataComUnilag/' },
    { platform: 'X', handle: '@DataComUnilag', url: 'https://x.com/DataComUnilag' },
    { platform: 'LinkedIn', handle: 'data-community-unilag', url: 'https://www.linkedin.com/company/data-community-unilag' },
  ],
};

/* ------------------------------------------------------------------ *
 * Helpers
 * ------------------------------------------------------------------ */

async function upsertBySlug(strapi, uid, slug, data) {
  const existing = await strapi.documents(uid).findMany({
    filters: { slug: { $eq: slug } },
    limit: 1,
  });

  if (existing[0]) {
    return strapi.documents(uid).update({ documentId: existing[0].documentId, data });
  }
  return strapi.documents(uid).create({ data });
}

async function publishIfSupported(strapi, uid, documentId) {
  try {
    await strapi.documents(uid).publish({ documentId });
  } catch {
    // Not a draftAndPublish type — nothing to do.
  }
}

/* ------------------------------------------------------------------ *
 * Seed
 * ------------------------------------------------------------------ */

async function seed(strapi) {
  strapi.log.info('[seed] Starting…');

  /* --- site settings ------------------------------------------------ */
  const existingSettings = await strapi.documents('api::site-setting.site-setting').findFirst();
  if (existingSettings) {
    await strapi
      .documents('api::site-setting.site-setting')
      .update({ documentId: existingSettings.documentId, data: SITE_SETTINGS });
  } else {
    await strapi.documents('api::site-setting.site-setting').create({ data: SITE_SETTINGS });
  }

  /* --- team --------------------------------------------------------- */
  const teamByName = new Map();
  for (const person of TEAM) {
    const slug = `${person.fullName.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${person.role
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')}`;

    const doc = await upsertBySlug(strapi, 'api::team-member.team-member', slug, {
      fullName: person.fullName,
      slug,
      role: person.role,
      team: person.team,
      linkedin: person.linkedin ?? null,
      order: person.order,
      isPublic: true,
    });

    await publishIfSupported(strapi, 'api::team-member.team-member', doc.documentId);

    // First occurrence wins for the helper map (lead lookups key on name).
    if (!teamByName.has(person.fullName)) teamByName.set(person.fullName, doc);
  }

  /* --- tracks + curriculum ------------------------------------------ */
  for (const track of TRACKS) {
    const lead = teamByName.get(track.leadName);

    const doc = await upsertBySlug(strapi, 'api::track.track', slugify(track.name), {
      name: track.name,
      slug: slugify(track.name),
      code: track.code,
      tagline: track.tagline,
      summary: track.summary,
      whatYouLearn: track.whatYouLearn,
      tools: track.tools,
      accentColor: track.accentColor,
      order: track.order,
      ...(lead ? { lead: lead.documentId } : {}),
    });

    await publishIfSupported(strapi, 'api::track.track', doc.documentId);
    strapi.log.info(`[seed] track: ${track.name}`);
  }

  /* --- categories + tags -------------------------------------------- */
  for (const category of CATEGORIES) {
    await upsertBySlug(strapi, 'api::category.category', slugify(category.name), {
      name: category.name,
      slug: slugify(category.name),
      description: category.description,
      accentColor: category.accentColor,
    });
  }

  for (const tagName of ['study groups', 'datathon', 'mentorship', 'capstone', 'challenge 0']) {
    await upsertBySlug(strapi, 'api::tag.tag', slugify(tagName), {
      name: tagName,
      slug: slugify(tagName),
    });
  }

  /* --- sponsor tiers ------------------------------------------------ */
  for (const tier of SPONSOR_TIERS) {
    await upsertBySlug(strapi, 'api::sponsor-tier.sponsor-tier', slugify(tier.name), {
      name: tier.name,
      slug: slugify(tier.name),
      rank: tier.rank,
      amount: tier.amount,
      slots: tier.slots,
      benefits: tier.benefits,
      order: tier.order,
    });
  }

  /* --- departments --------------------------------------------------- */
  for (let i = 0; i < DEPARTMENTS.length; i += 1) {
    const name = DEPARTMENTS[i];
    const existing = await strapi
      .documents('api::department.department')
      .findMany({ filters: { name: { $eq: name } }, limit: 1 });

    if (!existing[0]) {
      await strapi
        .documents('api::department.department')
        .create({ data: { name, active: true, order: i } });
    }
  }

  /* --- public events -------------------------------------------------- */
  const datathon = await upsertBySlug(strapi, 'api::community-event.community-event', 'unilag-datathon-1-0', {
    name: 'UNILAG Datathon 1.0',
    slug: 'unilag-datathon-1-0',
    kind: 'datathon',
    theme: 'Solving Nigeria with Data',
    format: 'hybrid',
    summary:
      'The annual end-of-session data hackathon and the flagship event of the 2025/2026 Training Team plan. Teams of 2–5 spend two weeks solving real, Nigeria-focused data problems, then present at a physical finale.',
    startsOn: '2026-10-10T09:00:00+01:00',
    endsOn: '2026-10-31T18:00:00+01:00',
    registrationOpensAt: '2026-09-08T00:00:00+01:00',
    registrationClosesAt: '2026-10-08T23:59:00+01:00',
    venue: 'Engineering Lecture Theatre, UNILAG',
    capacity: 150,
    registrationOpen: true,
    status: 'upcoming',
    highlights: [
      'Online hacking phase: 10–24 October 2026',
      'Physical finale: Saturday 31 October 2026',
      'Problem statements designed at Capstone level and vetted by Track Leads',
      'Teams span at least two tracks; at most one non-data member',
      'Mentors and industry judges from the Nigerian data ecosystem',
      'Certificates for all participants; prizes for the top three',
    ],
    prizes: [
      { position: '1st Place', prize: '₦600,000' },
      { position: '2nd Place', prize: '₦400,000' },
      { position: '3rd Place', prize: '₦300,000' },
      { position: 'Special Awards', prize: '₦200,000' },
    ],
    registrationUrl: '/register/unilag-datathon-1-0',
  });

  await publishIfSupported(strapi, 'api::community-event.community-event', datathon.documentId);

  /* --- registrable event + themes ------------------------------------- */
  const regEvent = await upsertBySlug(strapi, 'api::event.event', 'unilag-datathon-1-0', {
    name: 'UNILAG Datathon 1.0',
    slug: 'unilag-datathon-1-0',
    kind: 'datathon',
    theme: 'Solving Nigeria with Data',
    format: 'hybrid',
    summary: 'Team registration for UNILAG Datathon 1.0 — Solving Nigeria with Data.',
    opensAt: '2026-09-08T00:00:00+01:00',
    closesAt: '2026-10-08T23:59:00+01:00',
    startsOn: '2026-10-10T09:00:00+01:00',
    endsOn: '2026-10-31T18:00:00+01:00',
    capacity: 150,
    status: 'open',
    allowsTeams: true,
    allowsIndividuals: true,
    minTeamSize: 2,
    maxTeamSize: 5,
    maxNonDataMembers: 1,
    requiresTrackDiversity: true,
    requiresStudyGroup: true,
    showThemes: true,
    showAttendanceQuestion: true,
    publicEventPage: datathon.documentId,
  });

  const THEMES = [
    { name: 'Transportation', description: 'Mobility, traffic and transit problems in Lagos and beyond.' },
    { name: 'Agriculture', description: 'Food security, farm yields, supply chains and market access.' },
    { name: 'Healthcare', description: 'Access, outcomes, and health-system data across Nigeria.' },
  ];

  for (const theme of THEMES) {
    await upsertBySlug(strapi, 'api::theme.theme', slugify(theme.name), {
      name: theme.name,
      slug: slugify(theme.name),
      description: theme.description,
      capacity: 50,
      active: true,
      event: regEvent.documentId,
    });
  }

  strapi.log.info('[seed] Done.');
}

function slugify(value) {
  return String(value)
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

run();

