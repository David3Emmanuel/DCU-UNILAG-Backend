const getPreviewPathname = (uid: string, { document }: { locale?: string; document: any }): string | null => {
  if (!document) return null;

  switch (uid) {
    case 'api::post.post':
      return document.slug ? `/blog/${document.slug}` : '/blog';
    case 'api::track.track':
      return document.slug ? `/tracks/${document.slug}` : '/tracks';
    case 'api::community-event.community-event':
      return document.slug ? `/events/${document.slug}` : '/events';
    case 'api::team-member.team-member':
      return '/team';
    case 'api::resource.resource':
      return '/resources';
    default:
      return null;
  }
};

export default ({ env }) => {
  const clientUrl = env('CLIENT_URL', 'http://localhost:5173');
  const previewSecret = env('PREVIEW_SECRET');

  return {
    auth: {
      secret: env('ADMIN_JWT_SECRET'),
    },
    apiToken: {
      salt: env('API_TOKEN_SALT'),
    },
    transfer: {
      token: {
        salt: env('TRANSFER_TOKEN_SALT'),
      },
    },
    secrets: {
      encryptionKey: env('ENCRYPTION_KEY'),
    },
    flags: {
      nps: env.bool('FLAG_NPS', false),
      promoteEE: env.bool('FLAG_PROMOTE_EE', false),
    },
    preview: {
      enabled: true,
      config: {
        allowedOrigins: clientUrl,
        async handler(uid, { documentId, locale, status }) {
          const document = await strapi.documents(uid as any).findOne({ documentId });
          const pathname = getPreviewPathname(uid, { locale, document });

          if (!pathname) return null;

          const urlSearchParams = new URLSearchParams({
            url: pathname,
            secret: previewSecret,
            status,
          });

          return `${clientUrl}/preview?${urlSearchParams}`;
        },
      },
    },
  };
};
