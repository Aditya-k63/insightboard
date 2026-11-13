import { expect, test } from '@playwright/test';

import { DEMO_EMAIL, DEMO_PASSWORD } from './fixtures';

test.describe('authentication', () => {
  test('redirects an anonymous visitor away from the dashboard', async ({ page }) => {
    await page.goto('/dashboard');

    await expect(page).toHaveURL(/\/login/);
    await expect(page.getByRole('link', { name: 'InsightBoard' })).toBeVisible();
    await expect(page.getByLabel('Email')).toBeVisible();
  });

  test('rejects invalid credentials', async ({ page }) => {
    await page.goto('/login');

    await page.getByLabel('Email').fill(DEMO_EMAIL);
    await page.getByLabel('Password').fill('definitely-wrong');
    await page.getByRole('button', { name: 'Sign in' }).click();

    // Next.js renders its own `role="alert"` route announcer, so the inline
    // error message is matched by its text instead.
    await expect(page.getByText('did not match any account')).toBeVisible();
    await expect(page).toHaveURL(/\/login/);
  });

  test('signs in with the seeded account', async ({ page }) => {
    await page.goto('/login');

    await page.getByLabel('Email').fill(DEMO_EMAIL);
    await page.getByLabel('Password').fill(DEMO_PASSWORD);
    await page.getByRole('button', { name: 'Sign in' }).click();

    await expect(page).toHaveURL(/\/dashboard/);
    await expect(page.getByRole('heading', { name: 'Projects' })).toBeVisible();
  });
});
