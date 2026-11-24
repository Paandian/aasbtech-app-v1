import vue from '@vitejs/plugin-vue';
import { defineConfig } from 'vite';

const api = 'http://127.0.0.1:8080';

/**
 * Development proxies the API so the browser sees one origin and the refresh cookie stays same-site. In production
 * Nginx serves the built assets and proxies the same paths; no CORS is needed either way.
 */
export default defineConfig({
  plugins: [vue()],
  server: {
    port: 5173,
    proxy: {
      '/api': api,
      '/healthz': api,
      '/readyz': api,
    },
  },
  build: {
    target: 'es2022',
  },
});
