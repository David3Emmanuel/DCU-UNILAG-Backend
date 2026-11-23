/**
 * Public + admin routes for the registration engine.
 *
 * The core CRUD routes are intentionally not exposed: the wizard goes through
 * `create`/`validate`, edits through the token-gated `update`, and reads
 * through `lookup`. Nothing here allows an unauthenticated list or delete.
 *
 * Admin routes are session-gated inside the controller (shared password →
 * signed HttpOnly cookie; see lib/admin-auth.ts).
 */
export default {
  routes: [
    // ------------------------------------------------------------ public
    {
      method: 'POST',
      path: '/registrations',
      handler: 'api::event-registration.event-registration.create',
      config: { auth: false, policies: [], middlewares: [] },
    },
    {
      method: 'POST',
      path: '/registrations/validate',
      handler: 'api::event-registration.event-registration.validate',
      config: { auth: false, policies: [], middlewares: [] },
    },
    {
      method: 'GET',
      path: '/registrations/lookup',
      handler: 'api::event-registration.event-registration.lookup',
      config: { auth: false, policies: [], middlewares: [] },
    },
    {
      method: 'PATCH',
      path: '/registrations/update',
      handler: 'api::event-registration.event-registration.update',
      config: { auth: false, policies: [], middlewares: [] },
    },
    {
      method: 'POST',
      path: '/registrations/withdraw',
      handler: 'api::event-registration.event-registration.withdraw',
      config: { auth: false, policies: [], middlewares: [] },
    },

    // ------------------------------------------------------------- admin
    {
      method: 'POST',
      path: '/admin/session',
      handler: 'api::event-registration.event-registration.adminLogin',
      config: { auth: false, policies: [], middlewares: [] },
    },
    {
      method: 'DELETE',
      path: '/admin/session',
      handler: 'api::event-registration.event-registration.adminLogout',
      config: { auth: false, policies: [], middlewares: [] },
    },
    {
      method: 'GET',
      path: '/admin/session',
      handler: 'api::event-registration.event-registration.adminCheck',
      config: { auth: false, policies: [], middlewares: [] },
    },
    {
      method: 'GET',
      path: '/admin/registrations',
      handler: 'api::event-registration.event-registration.adminList',
      config: { auth: false, policies: [], middlewares: [] },
    },
    {
      method: 'GET',
      path: '/admin/registrations/export.csv',
      handler: 'api::event-registration.event-registration.adminExportCsv',
      config: { auth: false, policies: [], middlewares: [] },
    },
    {
      method: 'PATCH',
      path: '/admin/registrations/:documentId',
      handler: 'api::event-registration.event-registration.adminUpdateStatus',
      config: { auth: false, policies: [], middlewares: [] },
    },
    {
      method: 'POST',
      path: '/admin/email/drain',
      handler: 'api::event-registration.event-registration.adminDrainEmail',
      config: { auth: false, policies: [], middlewares: [] },
    },
    {
      method: 'POST',
      path: '/admin/email/send',
      handler: 'api::event-registration.event-registration.adminSendEmail',
      config: { auth: false, policies: [], middlewares: [] },
    },
    {
      method: 'POST',
      path: '/admin/email/test',
      handler: 'api::event-registration.event-registration.adminTestEmail',
      config: { auth: false, policies: [], middlewares: [] },
    },
    {
      method: 'POST',
      path: '/admin/auth/link',
      handler: 'api::event-registration.event-registration.adminIssueLoginLink',
      config: { auth: false, policies: [], middlewares: [] },
    },
  ],
};
