/*
 * `url` is the address Strapi believes it lives at, and Strapi REDIRECTS TO IT.
 *
 * A wrong value here does not merely produce wrong links: the admin panel
 * bounces every visitor to whatever URL is set. That makes a placeholder in an
 * env file actively harmful, because pasting one verbatim sends live traffic to
 * a domain that does not exist.
 *
 * So it is resolved in order of trustworthiness rather than defaulting to a
 * literal someone has to remember to replace:
 *
 *   1. PUBLIC_URL                explicit wins, for a custom domain
 *   2. RAILWAY_PUBLIC_DOMAIN     injected by Railway, always correct
 *   3. http://localhost:1337     local development
 *
 * Step 2 means a Railway deploy resolves correctly even when PUBLIC_URL is
 * never set, which is precisely the failure this exists to prevent.
 */
const resolvePublicUrl = (env) => {
  const explicit = env('PUBLIC_URL', '');
  if (explicit) return explicit;

  const railwayDomain = env('RAILWAY_PUBLIC_DOMAIN', '');
  if (railwayDomain) return `https://${railwayDomain}`;

  return 'http://localhost:1337';
};

export default ({ env }) => ({
  host: env('HOST', '0.0.0.0'),
  port: env.int('PORT', 1337),
  url: resolvePublicUrl(env),
  app: {
    keys: env.array('APP_KEYS'),
  },
  webhooks: {
    populateRelations: env.bool('WEBHOOKS_POPULATE_RELATIONS', false),
  },
});
