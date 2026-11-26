import { execSync } from 'node:child_process';

/** Seed the disposable users/branch/notices before the browser suite. */
export default function globalSetup(): void {
  execSync('pnpm exec tsx scripts/e2e/fixtures.ts seed', { stdio: 'inherit' });
}
