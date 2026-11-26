import { execSync } from 'node:child_process';

/** Remove the fixture users, branch, notices and their audit rows even when a spec failed. */
export default function globalTeardown(): void {
  execSync('pnpm exec tsx scripts/e2e/fixtures.ts cleanup', { stdio: 'inherit' });
}
