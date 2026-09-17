import { factories } from '@strapi/strapi';

/**
 * Post engagement counter.
 *
 * NOTE (known limitation, cloned from the reference project and flagged in
 * docs/hardening.md): this endpoint is `auth: false`, so it is publicly
 * writable with no per-visitor dedupe beyond the client's localStorage. It is
 * a like counter on a community blog, acceptable for now, but do not reuse
 * this pattern for anything that matters.
 */
export default factories.createCoreController('api::post-stat.post-stat', ({ strapi }) => ({
  async like(ctx) {
    const { slug } = ctx.params as { slug?: string };

    if (!slug || typeof slug !== 'string') {
      return ctx.badRequest('A post slug is required.');
    }

    const posts = await strapi.documents('api::post.post').findMany({
      filters: { slug: { $eq: slug } },
      status: 'published',
      limit: 1,
    });

    const post = posts[0];
    if (!post) {
      return ctx.notFound('Post not found.');
    }

    const existing = await strapi.documents('api::post-stat.post-stat').findMany({
      filters: { post: { documentId: { $eq: post.documentId } } },
      limit: 1,
    });

    let likeCount: number;

    /*
     * The `as never` casts on both writes below are not laziness, and they are
     * not masking a bad field name.
     *
     * `types/generated/` is NOT committed, so on a fresh clone Strapi compiles
     * the TypeScript BEFORE it has generated those types. In that window the
     * document service's `Input<...>` resolves without this content type's
     * attributes, and `likeCount` is reported as not existing even though the
     * schema declares it and the field works at runtime.
     *
     * The symptom is confusing: `pnpm typecheck` passes locally (generated
     * types present) and the SAME code errors on Railway (cold clone), which
     * makes it look like the two environments disagree about the schema. They
     * do not. The seed and the running server were both unaffected.
     */
    if (existing[0]) {
      const updated = await strapi.documents('api::post-stat.post-stat').update({
        documentId: existing[0].documentId,
        data: { likeCount: (existing[0].likeCount ?? 0) + 1 } as never,
      });
      likeCount = updated.likeCount ?? 0;
    } else {
      const created = await strapi.documents('api::post-stat.post-stat').create({
        data: {
          likeCount: 1,
          post: post.documentId,
        } as never,
      });
      likeCount = created.likeCount ?? 1;
    }

    return ctx.send({ likeCount });
  },
}));
