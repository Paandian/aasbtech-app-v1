import '@fontsource-variable/inter';
import { VueQueryPlugin } from '@tanstack/vue-query';
import { createPinia } from 'pinia';
import { createApp } from 'vue';

import { ApiError } from './api/client';
import App from './App.vue';
import { router } from './router';
import { useAuthStore } from './stores/auth';

import './styles/tokens.css';
import './styles/base.css';
import './styles/admin.css';

const app = createApp(App);
const pinia = createPinia();

app.use(pinia);
app.use(VueQueryPlugin, {
  queryClientConfig: {
    defaultOptions: {
      queries: {
        /** A 4xx is an answer, not a transient failure; retrying only delays the error the user needs to see. */
        retry: (failureCount, error) => {
          if (error instanceof ApiError && error.status < 500) return false;
          return failureCount < 2;
        },
      },
    },
  },
});

const auth = useAuthStore(pinia);

// Restore before the first navigation, so the guard never sees an unresolved session.
void auth.restore().finally(() => {
  app.use(router);
  app.mount('#app');
});
