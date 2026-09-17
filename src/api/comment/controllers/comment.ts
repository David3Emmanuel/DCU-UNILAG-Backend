import { factories } from '@strapi/strapi';

const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

/**
 * Hardened comment submission.
 *
 * The reference project let the client POST straight at the core collection
 * route, which meant `approved` could be set by the submitter. This action
 * forces `approved: false` server-side and only accepts the three fields a
 * reader is allowed to control, so the moderation gate cannot be bypassed.
 */
export default factories.createCoreController('api::comment.comment', ({ strapi }) => ({
  async submit(ctx) {
    const body = (ctx.request.body ?? {}) as Record<string, unknown>;
    const data = (body.data ?? body) as Record<string, unknown>;

    const name = typeof data.name === 'string' ? data.name.trim() : '';
    const email = typeof data.email === 'string' ? data.email.trim() : '';
    const text = typeof data.body === 'string' ? data.body.trim() : '';
    const postDocumentId = typeof data.post === 'string' ? data.post : '';

    const errors: Record<string, string> = {};
    if (name.length < 2 || name.length > 80) errors.name = 'Enter your name (2–80 characters).';
    if (!EMAIL_RE.test(email)) errors.email = 'Enter a valid email address.';
    if (text.length < 4) errors.body = 'Your comment is too short.';
    if (text.length > 2000) errors.body = 'Comments are limited to 2000 characters.';
    if (!postDocumentId) errors.post = 'A post is required.';

    if (Object.keys(errors).length > 0) {
      return ctx.badRequest('Please correct the highlighted fields.', { errors });
    }

    const post = await strapi.documents('api::post.post').findOne({
      documentId: postDocumentId,
    });

    if (!post) {
      return ctx.notFound('Post not found.');
    }

    const created = await strapi.documents('api::comment.comment').create({
      data: {
        name,
        email,
        body: text,
        approved: false,
        post: postDocumentId,
      } as never,
    });

    // Never echo the stored email back to the client.
    return ctx.send({
      ok: true,
      id: created.documentId,
      message: 'Thanks — your comment will appear once a moderator approves it.',
    });
  },
}));
