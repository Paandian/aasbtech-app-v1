/// <reference types="vite/client" />

import 'vue-router';

declare module 'vue-router' {
  interface RouteMeta {
    /** Requires a restored session; the guard sends anonymous visitors to /login. */
    requiresAuth?: boolean;
    /** Login, forgot and reset; a signed-in visitor is sent home instead. */
    guestOnly?: boolean;
  }
}
