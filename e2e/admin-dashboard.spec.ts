import { expect, test } from '@playwright/test';

import { apiToken, signIn, signOut } from './helpers';
import { E2E_BULLETINS, E2E_USERS } from './test-data';

/**
 * ADM-8's committed browser flow. The fixtures create three known users and three notices, so this file can prove the
 * admin write path, the public/signed-in notice split, the audit trail and the super-only boundary end to end.
 */
test.describe.configure({ mode: 'serial' });

test('a super admin creates a user and a bulletin and the audit feed records it', async ({ page }) => {
  await signIn(page, E2E_USERS.super);

  await page.goto('/admin/users');
  await expect(page.getByRole('heading', { name: 'Users & access' })).toBeVisible();
  await page.getByRole('button', { name: 'Create user' }).click();

  const userDialog = page.getByRole('dialog', { name: 'Create user' });
  await userDialog.getByLabel('Username').fill(E2E_USERS.ui.username);
  await userDialog.getByLabel('Full name').fill(E2E_USERS.ui.full_name);
  await userDialog.getByLabel('Email').fill(E2E_USERS.ui.email);
  await userDialog.getByRole('checkbox', { name: 'Adjuster', exact: true }).check();
  await userDialog.getByRole('checkbox', { name: 'E2E HQ' }).check();
  await userDialog.getByRole('button', { name: 'Create user' }).click();

  await expect(page.locator('.admin-banner')).toContainText('created and the invitation was sent');

  await page.goto('/admin/bulletins');
  await page.getByRole('button', { name: 'New bulletin' }).click();

  const bulletinDialog = page.getByRole('dialog', { name: 'New bulletin' });
  await bulletinDialog.getByLabel('Title').fill(E2E_BULLETINS.ui);
  await bulletinDialog.getByLabel('Body').fill('Created by the committed Playwright admin flow.');
  await bulletinDialog.getByLabel('Severity').selectOption('warning');
  await bulletinDialog.getByRole('button', { name: 'Publish bulletin' }).click();

  await expect(page.locator('.admin-banner')).toContainText('Bulletin created.');

  await page.goto('/admin/audit');
  const actionFilter = page.getByRole('searchbox', { name: 'Filter by action code' });
  await actionFilter.fill('ADMIN_BULLETIN_CREATED');
  await actionFilter.press('Enter');
  await expect(page.getByRole('cell', { name: /Bulletin created/ }).first()).toBeVisible();

  await signOut(page);
});

test('the sign-in board shows published tenant-wide notices only', async ({ page }) => {
  await page.goto('/login');
  const board = page.locator('.signin-board');

  await expect(board).toContainText(E2E_BULLETINS.everyone);
  await expect(board).toContainText(E2E_BULLETINS.ui);
  await expect(board).not.toContainText(E2E_BULLETINS.managers);
  await expect(board).not.toContainText(E2E_BULLETINS.adjusters);
});

test('a manager gets the scoped feed and super-only routes are refused', async ({ page, request }) => {
  await signIn(page, E2E_USERS.manager);

  const notices = page.locator('.workspace-bulletins');
  await expect(notices).toContainText(E2E_BULLETINS.everyone);
  await expect(notices).toContainText(E2E_BULLETINS.managers);
  await expect(notices).not.toContainText(E2E_BULLETINS.adjusters);
  await expect(page.getByRole('navigation', { name: 'Primary' }).getByRole('link', { name: 'Admin' })).toHaveCount(0);

  const managerToken = await apiToken(request, E2E_USERS.manager);
  const managerResponse = await request.get('/api/v1/admin/status', {
    headers: { Authorization: `Bearer ${managerToken}` },
  });
  expect(managerResponse.status()).toBe(403);

  const adminToken = await apiToken(request, E2E_USERS.admin);
  const adminSystem = await request.get('/api/v1/admin/status', {
    headers: { Authorization: `Bearer ${adminToken}` },
  });
  expect(adminSystem.status()).toBe(403);

  const adminUsers = await request.get('/api/v1/admin/users?page=1&page_size=5', {
    headers: { Authorization: `Bearer ${adminToken}` },
  });
  expect(adminUsers.status()).toBe(200);
});
