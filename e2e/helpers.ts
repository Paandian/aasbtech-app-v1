import { expect } from '@playwright/test';

import { E2E_PASSWORD } from './test-data';

import type { APIRequestContext, Page } from '@playwright/test';

type E2EUser = { email: string };

/** Sign in through the real form and wait until the shell is visible. */
export async function signIn(page: Page, user: E2EUser): Promise<void> {
  await page.goto('/login');
  await page.getByLabel('Email').fill(user.email);
  await page.getByLabel('Password').fill(E2E_PASSWORD);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('button', { name: 'Sign out' })).toBeVisible();
}

export async function signOut(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page).toHaveURL(/\/login/);
}

/** Get an access token for direct API permission checks without a browser session. */
export async function apiToken(request: APIRequestContext, user: E2EUser): Promise<string> {
  const response = await request.post('/api/v1/auth/signin', {
    data: { email: user.email, password: E2E_PASSWORD },
  });
  expect(response.status()).toBe(200);
  const body = (await response.json()) as { access_token?: unknown };
  if (typeof body.access_token !== 'string') throw new Error('Sign-in did not return an access token');
  return body.access_token;
}
