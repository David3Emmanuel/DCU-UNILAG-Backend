import { factories } from '@strapi/strapi';

/*
 * Member authentication routes, attached to the account router.
 *
 * `routes` is a getter because `createCoreRouter` resolves the content type when
 * the property is read — evaluating it at module scope runs before content types
 * are registered and crashes `ts:generate-types`.
 */
const customRoutes = [
  {
    method: 'POST',
    path: '/auth/request-link',
    handler: 'api::account.account.requestLink',
    config: { auth: false, policies: [], middlewares: [] },
  },
  {
    method: 'GET',
    path: '/auth/verify',
    handler: 'api::account.account.verify',
    config: { auth: false, policies: [], middlewares: [] },
  },
  {
    method: 'GET',
    path: '/auth/session',
    handler: 'api::account.account.session',
    config: { auth: false, policies: [], middlewares: [] },
  },
];

const core = factories.createCoreRouter('api::account.account');

export default {
  type: 'content-api',
  get routes() {
    const coreRoutes = core.routes;
    const resolved = typeof coreRoutes === 'function' ? coreRoutes() : coreRoutes;
    return [...resolved, ...customRoutes];
  },
};
