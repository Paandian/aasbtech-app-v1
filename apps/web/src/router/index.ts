import { createRouter, createWebHistory } from 'vue-router';

import { useAuthStore } from '../stores/auth';
import ForgotPasswordView from '../views/ForgotPasswordView.vue';
import HomeView from '../views/HomeView.vue';
import LoginView from '../views/LoginView.vue';
import ResetPasswordView from '../views/ResetPasswordView.vue';

import type { RouterHistory } from 'vue-router';

export function createAppRouter(history: RouterHistory = createWebHistory()) {
  const router = createRouter({
    history,
    routes: [
      { path: '/', name: 'home', component: HomeView, meta: { requiresAuth: true } },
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
      return { name: 'home' };
    }

    return true;
  });

  return router;
}

export const router = createAppRouter();
