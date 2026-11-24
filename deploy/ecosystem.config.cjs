const path = require('node:path');

const root = path.resolve(__dirname, '..');

/**
 * PM2 layout for staging and production. One API instance to start (the host is ~4 GB and MySQL shares it), one worker
 * — the boot requeue assumes exactly one worker. The API and worker read `.env` from the repository root.
 */
module.exports = {
  apps: [
    {
      name: 'aasb-api',
      cwd: root,
      script: 'apps/api/dist/server.js',
      instances: 1,
      exec_mode: 'fork',
      env: { NODE_ENV: 'production' },
      kill_timeout: 5000,
      max_memory_restart: '350M',
      time: true,
    },
    {
      name: 'aasb-worker',
      cwd: root,
      script: 'apps/api/dist/worker/worker.js',
      instances: 1,
      exec_mode: 'fork',
      env: { NODE_ENV: 'production' },
      // The outbox loop can be sleeping when the signal arrives; give the current batch time to finish.
      kill_timeout: 10000,
      max_memory_restart: '250M',
      time: true,
    },
  ],
};
