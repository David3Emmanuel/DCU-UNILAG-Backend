import { factories } from '@strapi/strapi';

export default {
  routes: [
    {
      method: 'POST',
      path: '/comments',
      handler: 'api::comment.comment.submit',
      config: {
        auth: false,
        policies: [],
        middlewares: [],
      },
    },
  ],
};
