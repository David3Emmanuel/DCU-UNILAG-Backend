/**
 * Volunteer application routes.
 *
 * Core CRUD is not exposed. The form posts to `create`; review happens through
 * the session-gated admin routes. Nothing unauthenticated can list, edit or
 * delete an application.
 *
 * Admin routes are session-gated inside the controller, reusing the same shared
 * password and signed cookie as registration review (see lib/admin-auth.ts).
 */
export default {
  routes: [
    // ------------------------------------------------------------ public
    {
      method: 'POST',
      path: '/volunteer-application',
      handler: 'api::volunteer-application.volunteer-application.create',
      config: { auth: false, policies: [], middlewares: [] },
    },
    {
      method: 'GET',
      path: '/volunteer-window',
      handler: 'api::volunteer-application.volunteer-application.window',
      config: { auth: false, policies: [], middlewares: [] },
    },

    // ------------------------------------------------------------- admin
    {
      method: 'GET',
      path: '/admin/volunteer-application',
      handler: 'api::volunteer-application.volunteer-application.adminList',
      config: { auth: false, policies: [], middlewares: [] },
    },
    {
      method: 'GET',
      path: '/admin/volunteer-application/export.csv',
      handler: 'api::volunteer-application.volunteer-application.adminExportCsv',
      config: { auth: false, policies: [], middlewares: [] },
    },
    {
      method: 'PATCH',
      path: '/admin/volunteer-application/:documentId',
      handler: 'api::volunteer-application.volunteer-application.adminUpdateStatus',
      config: { auth: false, policies: [], middlewares: [] },
    },
    {
      method: 'DELETE',
      path: '/admin/volunteer-application/:documentId',
      handler: 'api::volunteer-application.volunteer-application.adminDelete',
      config: { auth: false, policies: [], middlewares: [] },
    },
  ],
};
