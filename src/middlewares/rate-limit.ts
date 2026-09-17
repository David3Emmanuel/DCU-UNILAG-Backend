/**
 * Minimal in-memory rate limiter for public write endpoints.
 *
 * Scope: Strapi runs as a single long-lived Node server here (Railway, not
 * serverless), so a process-local Map is adequate. If this ever moves to a
 * serverless/multi-instance deployment, replace the store with Redis — the
 * interface is deliberately tiny so that swap is contained to this file.
 *
 * Flagged in docs/hardening.md: the counter resets on redeploy.
 */
const buckets = new Map();

const WINDOW_MS = 60_000;
// Sweep expired buckets so the Map cannot grow without bound.
const SWEEP_INTERVAL_MS = 5 * 60_000;

let lastSweep = Date.now();

function sweep(now) {
  if (now - lastSweep < SWEEP_INTERVAL_MS) return;
  lastSweep = now;
  for (const [key, bucket] of buckets) {
    if (now - bucket.start > WINDOW_MS) buckets.delete(key);
  }
}

function clientKey(ctx, prefix) {
  const forwarded = ctx.request.headers['x-forwarded-for'];
  const ip =
    (typeof forwarded === 'string' ? forwarded.split(',')[0].trim() : null) ||
    ctx.request.ip ||
    ctx.ip ||
    'unknown';
  return `${prefix}:${ip}`;
}

export default (config) => {
  const interval = config?.interval ?? WINDOW_MS;
  const max = config?.max ?? 60;
  const prefix = config?.prefix ?? 'rl';
  const only = Array.isArray(config?.only) ? config.only : [];

  const isProtected = (path) => only.some((p) => path.startsWith(p));

  return async (ctx, next) => {
    const method = ctx.request.method;

    // Only guard state-changing verbs on the listed paths.
    if (!isProtected(ctx.request.path) || !['POST', 'PUT', 'PATCH', 'DELETE'].includes(method)) {
      return next();
    }

    const now = Date.now();
    sweep(now);

    const key = clientKey(ctx, prefix);
    let bucket = buckets.get(key);

    if (!bucket || now - bucket.start > interval) {
      bucket = { start: now, count: 0 };
      buckets.set(key, bucket);
    }

    bucket.count += 1;

    const remaining = Math.max(0, max - bucket.count);
    const resetSeconds = Math.ceil((bucket.start + interval - now) / 1000);

    ctx.set('X-RateLimit-Limit', String(max));
    ctx.set('X-RateLimit-Remaining', String(remaining));
    ctx.set('X-RateLimit-Reset', String(resetSeconds));

    if (bucket.count > max) {
      ctx.set('Retry-After', String(resetSeconds));
      ctx.status = 429;
      ctx.body = {
        error: {
          status: 429,
          name: 'TooManyRequestsError',
          message: 'Too many requests. Please wait a moment and try again.',
        },
      };
      return;
    }

    return next();
  };
};
