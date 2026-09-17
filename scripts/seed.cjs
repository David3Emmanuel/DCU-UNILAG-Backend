/**
 * `pnpm seed` entry point.
 *
 * Boots Strapi, runs the seed, exits. The seeding itself lives in
 * seed-data.cjs and is exported as seed(strapi).
 *
 * NOTE: this relies on compileStrapi() finding a compiled dist/. That only
 * exists if tsconfig.json emits, so "noEmit" must stay FALSE in the backend
 * tsconfig. With noEmit true, dist/ is never written and both this script and
 * `strapi console` fail with a misleading
 * "Cannot destructure property 'client' of 'db.config.connection'" - while
 * `pnpm develop` keeps working, because it compiles by its own path.
 *
 * If you hit that error it is this, not your DATABASE_URL:
 *     rm -rf dist .strapi/tsconfig.tsbuildinfo && pnpm build && pnpm seed
 */
async function run() {
  const { compileStrapi, createStrapi } = require('@strapi/strapi');
  const { seed } = require('./seed-data.cjs');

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

run();