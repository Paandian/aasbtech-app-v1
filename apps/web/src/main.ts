import '@fontsource-variable/inter';
import { VueQueryPlugin } from '@tanstack/vue-query';
import { createPinia } from 'pinia';
import { createApp } from 'vue';

import App from './App.vue';
import { router } from './router';
import { useAuthStore } from './stores/auth';

import './styles/tokens.css';
import './styles/base.css';
import './styles/admin.css';

const app = createApp(App);
const pinia = createPinia();

app.use(pinia);
app.use(VueQueryPlugin);

const auth = useAuthStore(pinia);

// Restore before the first navigation, so the guard never sees an unresolved session.
void auth.restore().finally(() => {
  app.use(router);
  app.mount('#app');
});
