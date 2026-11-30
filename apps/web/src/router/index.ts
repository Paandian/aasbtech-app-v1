import { ADMIN_AREA_PERMISSIONS, type AdminMasterEntity, type PermissionCode } from '@aasb/contracts';
import { createRouter, createWebHistory } from 'vue-router';

import { useAuthStore } from '../stores/auth';
import CasefileDetailView from '../views/CasefileDetailView.vue';
import CasefileListView from '../views/CasefileListView.vue';
import ForgotPasswordView from '../views/ForgotPasswordView.vue';
import LoginView from '../views/LoginView.vue';
import ResetPasswordView from '../views/ResetPasswordView.vue';

import type { RouterHistory } from 'vue-router';

declare module 'vue-router' {
  interface RouteMeta {
    requiresAuth?: boolean;
    guestOnly?: boolean;
    /** A single module permission. Absent means "the page itself decides". */
    permission?: PermissionCode;
    /** Any one of these permissions opens the page; used where two scopes share one screen. */
    anyPermission?: PermissionCode[];
    /** True on the admin branch: any admin permission opens the area, not just the module. */
    adminArea?: boolean;
    /** The ADM-2 entity this page edits; `AdminMasterView` reads it from the route. */
    masterEntity?: AdminMasterEntity;
    /** Labels for the planned-module page. */
    title?: string;
    description?: string;
  }
}

const master = () => import('../views/admin/AdminMasterView.vue');
const audit = () => import('../views/admin/AdminAuditView.vue');
const integrationsView = () => import('../views/admin/AdminIntegrationsView.vue');
const bulletinsView = () => import('../views/admin/AdminBulletinsView.vue');
const settingsView = () => import('../views/admin/AdminSettingsView.vue');
const emailView = () => import('../views/admin/AdminEmailView.vue');
const claimSettingsView = () => import('../views/admin/AdminClaimSettingsView.vue');
const maintenanceView = () => import('../views/admin/AdminMaintenanceView.vue');
const jobsView = () => import('../views/admin/AdminJobsView.vue');
const sessionsView = () => import('../views/admin/AdminSessionsView.vue');
const storageView = () => import('../views/admin/AdminStorageView.vue');
const statusView = () => import('../views/admin/AdminStatusView.vue');
const tenantView = () => import('../views/admin/AdminTenantView.vue');

export function createAppRouter(history: RouterHistory = createWebHistory()) {
  const router = createRouter({
    history,
    routes: [
      { path: '/', redirect: { name: 'welcome' }, meta: { requiresAuth: true } },
      {
        path: '/welcome',
        name: 'welcome',
        component: () => import('../views/WelcomeView.vue'),
        meta: { requiresAuth: true },
      },
      { path: '/casefiles', name: 'casefiles', component: CasefileListView, meta: { requiresAuth: true } },
      {
        path: '/my-tasks',
        name: 'my-tasks',
        component: () => import('../views/MyTasksView.vue'),
        meta: { requiresAuth: true },
      },
      {
        path: '/listing',
        name: 'listing',
        component: () => import('../views/ListingView.vue'),
        meta: { requiresAuth: true },
      },
      {
        path: '/listing/:dimension(branch|department)/:id(\\d+)',
        name: 'listing-group',
        component: () => import('../views/ListingView.vue'),
        meta: { requiresAuth: true },
      },
      {
        path: '/listing/:dimension(branch|department)/:id(\\d+)/:stage([A-Z]+)',
        name: 'listing-stage',
        component: () => import('../views/ListingStageView.vue'),
        meta: { requiresAuth: true },
      },
      {
        path: '/casefiles/search',
        name: 'casefile-search',
        component: CasefileListView,
        props: { advanced: true },
        meta: { requiresAuth: true },
      },
      { path: '/casefiles/:id(\\d+)', name: 'casefile', component: CasefileDetailView, meta: { requiresAuth: true } },
      {
        path: '/director',
        name: 'director-dashboard',
        component: () => import('../views/DirectorDashboardView.vue'),
        meta: { requiresAuth: true, permission: 'dashboard.director.view' },
      },
      {
        path: '/profile',
        name: 'profile',
        component: () => import('../views/ProfileView.vue'),
        meta: { requiresAuth: true },
      },
      {
        path: '/claims',
        name: 'claims',
        component: () => import('../views/ClaimsListView.vue'),
        meta: { requiresAuth: true, anyPermission: ['claim.read.own', 'claim.read.all'] },
      },
      {
        path: '/claims/bookkeeping',
        name: 'claims-bookkeeping',
        component: () => import('../views/ClaimsBookkeepingView.vue'),
        meta: { requiresAuth: true, anyPermission: ['claim.read.own', 'claim.read.all'] },
      },
      {
        path: '/claims/:id(\\d+)',
        name: 'claim',
        component: () => import('../views/ClaimDetailView.vue'),
        meta: { requiresAuth: true, anyPermission: ['claim.read.own', 'claim.read.all'] },
      },
      {
        path: '/reports/:code?',
        name: 'reports',
        component: () => import('../views/ReportsView.vue'),
        meta: { requiresAuth: true, permission: 'report.view' },
      },
      {
        path: '/admin',
        component: () => import('../views/admin/AdminLayout.vue'),
        meta: { requiresAuth: true, adminArea: true },
        children: [
          { path: '', name: 'admin', redirect: { name: 'admin-overview' } },
          {
            path: 'overview',
            name: 'admin-overview',
            component: () => import('../views/admin/AdminOverviewView.vue'),
          },
          {
            path: 'users',
            name: 'admin-users',
            component: () => import('../views/admin/AdminUsersView.vue'),
            meta: { permission: 'admin.users' },
          },
          {
            path: 'roles',
            name: 'admin-roles',
            component: () => import('../views/admin/AdminRolesView.vue'),
            meta: { permission: 'admin.users' },
          },
          {
            path: 'bulletins',
            name: 'admin-bulletins',
            component: bulletinsView,
            meta: {
              permission: 'admin.masterdata',
              title: 'Bulletins',
              description: 'Notices for the sign-in board and the signed-in workspace, with role and branch audiences.',
            },
          },
          {
            path: 'organisation/branches',
            name: 'admin-branches',
            component: master,
            meta: {
              permission: 'admin.masterdata',
              masterEntity: 'branch',
              title: 'Branches',
              description: 'Create and deactivate the firm’s branches and see how many users and files each one holds.',
            },
          },
          {
            path: 'organisation/departments',
            name: 'admin-departments',
            component: master,
            meta: {
              permission: 'admin.masterdata',
              masterEntity: 'department',
              title: 'Departments',
              description: 'The departments behind classifications, handlers and user postings.',
            },
          },
          {
            path: 'organisation/classifications',
            name: 'admin-classifications',
            component: master,
            meta: {
              permission: 'admin.masterdata',
              masterEntity: 'classification',
              title: 'File classifications',
              description: 'Classification codes inside a department, used by casefiles and TAT thresholds.',
            },
          },
          {
            path: 'organisation/states',
            name: 'admin-states',
            component: master,
            meta: {
              permission: 'admin.masterdata',
              masterEntity: 'state',
              title: 'States',
              description: 'State master data and the parent of each district.',
            },
          },
          {
            path: 'organisation/districts',
            name: 'admin-districts',
            component: master,
            meta: {
              permission: 'admin.masterdata',
              masterEntity: 'district',
              title: 'Districts',
              description: 'District codes within a state, used for the place of loss.',
            },
          },
          {
            path: 'insurance/insurers',
            name: 'admin-insurers',
            component: master,
            meta: {
              permission: 'admin.masterdata',
              masterEntity: 'insurer',
              title: 'Insurers',
              description: 'Insurer records, their handlers and effective-dated TAT rules.',
            },
          },
          {
            path: 'insurance/handlers',
            name: 'admin-handlers',
            component: master,
            meta: {
              permission: 'admin.masterdata',
              masterEntity: 'handler',
              title: 'Handlers',
              description: 'Claim handlers attached to an insurer and, optionally, a department.',
            },
          },
          {
            path: 'insurance/tat',
            name: 'admin-tat',
            component: master,
            meta: {
              permission: 'admin.masterdata',
              masterEntity: 'tat-threshold',
              title: 'TAT thresholds',
              description: 'Effective-dated alert and maximum days per insurer and file classification.',
            },
          },
          {
            path: 'documents/types',
            name: 'admin-document-types',
            component: master,
            meta: {
              permission: 'admin.masterdata',
              masterEntity: 'document-type',
              title: 'Document types',
              description: 'The bilingual type list behind the upload dialog.',
            },
          },
          {
            path: 'audit',
            name: 'admin-audit',
            component: audit,
            meta: {
              permission: 'admin.audit',
              title: 'Global audit',
              description:
                'Security, administration and casefile events across the tenant, with filters and redaction.',
            },
          },
          {
            path: 'integrations',
            name: 'admin-integrations',
            component: integrationsView,
            meta: {
              permission: 'integration.view',
              title: 'Integrations',
              description: 'Merimen batches and the rows waiting for an approve or reject decision.',
            },
          },
          {
            path: 'system/settings',
            name: 'admin-settings',
            component: settingsView,
            meta: {
              permission: 'admin.settings',
              title: 'Settings',
              description: 'Typed system settings with validation and an audit row for every change.',
            },
          },
          {
            path: 'system/tenant',
            name: 'admin-tenant',
            component: tenantView,
            meta: {
              permission: 'admin.settings',
              title: 'Tenant profile',
              description: 'The firm name, workspace slug and footer branding shared by every signed-in user.',
            },
          },
          {
            path: 'system/email',
            name: 'admin-email',
            component: emailView,
            meta: {
              permission: 'admin.settings',
              title: 'Email',
              description: 'The active mail transport, the sender identity and a test-email action.',
            },
          },
          {
            path: 'system/claim-settings',
            name: 'admin-claim-settings',
            component: claimSettingsView,
            meta: {
              permission: 'admin.settings',
              title: 'Claim settings',
              description: 'The timing and behaviour parameters behind the monthly claim workflow.',
            },
          },
          {
            path: 'system/maintenance',
            name: 'admin-maintenance',
            component: maintenanceView,
            meta: {
              permission: 'admin.settings',
              title: 'Maintenance',
              description: 'Toggle maintenance mode, set the message and the window, and keep sign-in available.',
            },
          },
          {
            path: 'system/jobs',
            name: 'admin-jobs',
            component: jobsView,
            meta: {
              permission: 'admin.jobs',
              title: 'Jobs & outbox',
              description: 'Job runs, their stats and errors, and retry for failed outbox work.',
            },
          },
          {
            path: 'system/sessions',
            name: 'admin-sessions',
            component: sessionsView,
            meta: {
              permission: 'admin.settings',
              title: 'Active sessions',
              description: 'Refresh-token families by user, device and address, with revoke.',
            },
          },
          {
            path: 'system/storage',
            name: 'admin-storage',
            component: storageView,
            meta: {
              permission: 'admin.settings',
              title: 'Storage health',
              description: 'Document counts, total size, missing bytes and duplicate hashes; read-only.',
            },
          },
          {
            path: 'system/status',
            name: 'admin-status',
            component: statusView,
            meta: {
              permission: 'admin.settings',
              title: 'System status',
              description: 'Health checks, database, worker last run, outbox backlog and release.',
            },
          },
        ],
      },
      { path: '/login', name: 'login', component: LoginView, meta: { guestOnly: true } },
      { path: '/forgot', name: 'forgot', component: ForgotPasswordView, meta: { guestOnly: true } },
      { path: '/reset', name: 'reset', component: ResetPasswordView, meta: { guestOnly: true } },
      { path: '/:pathMatch(.*)*', redirect: '/' },
    ],
    scrollBehavior: () => ({ top: 0 }),
  });

  /**
   * `restore()` has already run before the router is installed, so this is a cheap state check rather than a network
   * round trip on every navigation.
   */
  router.beforeEach((to) => {
    const auth = useAuthStore();

    if (to.meta.requiresAuth === true && !auth.isAuthenticated) {
      return { name: 'login', query: { redirect: to.fullPath } };
    }

    if (to.meta.guestOnly === true && auth.isAuthenticated) {
      return { name: 'welcome' };
    }

    /**
     * The permission is a convenience, not the security boundary: the API checks the same permission on every request.
     * A hidden route is still protected server-side.
     */
    if (to.meta.permission && !auth.hasPermission(to.meta.permission)) {
      return { name: 'casefiles' };
    }

    if (to.meta.anyPermission && !to.meta.anyPermission.some((permission) => auth.hasPermission(permission))) {
      return { name: 'casefiles' };
    }

    if (to.meta.adminArea === true && !ADMIN_AREA_PERMISSIONS.some((permission) => auth.hasPermission(permission))) {
      return { name: 'casefiles' };
    }

    return true;
  });

  return router;
}

export const router = createAppRouter();
