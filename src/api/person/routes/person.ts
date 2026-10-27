import { factories } from '@strapi/strapi';

/*
 * Public member intake, attached to the person router.
 *
 * `routes` is a getter on purpose. `createCoreRouter` resolves the content type
 * when the property is *read*, so spreading or reading it at module scope
 * evaluates before content types are registered and crashes with
 * "Cannot read properties of undefined (reading 'kind')" — which is what
 * `ts:generate-types` hits, because it loads compiled route modules directly.
 */
const customRoutes = [
  {
    method: 'POST',
    path: '/members',
    handler: 'api::person.person.createMember',
    config: { auth: false, policies: [], middlewares: [] },
  },
];

const core = factories.createCoreRouter('api::person.person');

export default {
  type: 'content-api',
  get routes() {
    // The union is a typing artefact across Strapi builds; resolve it here
    // rather than at module scope, so nothing evaluates before bootstrap.
    const coreRoutes = core.routes;
    const resolved = typeof coreRoutes === 'function' ? coreRoutes() : coreRoutes;
    return [...resolved, ...customRoutes];
  },
};
