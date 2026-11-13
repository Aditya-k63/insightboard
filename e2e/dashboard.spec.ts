import { expect, test } from '@playwright/test';

import { DEMO_API_KEY, DEMO_EMAIL, DEMO_PASSWORD } from './fixtures';

test.describe('analytics dashboard', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/login');
    await page.getByLabel('Email').fill(DEMO_EMAIL);
    await page.getByLabel('Password').fill(DEMO_PASSWORD);
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page).toHaveURL(/\/dashboard/);
  });

  test('renders the charts and the event stream for a project', async ({ page }) => {
    await page.getByRole('link', { name: 'Open dashboard' }).first().click();

    await expect(page.getByRole('heading', { name: 'Requests over time' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Top events' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Error rate' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Unique visitors' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Live event stream' })).toBeVisible();

    // Recharts renders an SVG once the container has been measured.
    await expect(page.locator('svg.recharts-surface').first()).toBeVisible();
  });

  test('switches the date range and keeps the project', async ({ page }) => {
    await page.getByRole('link', { name: 'Open dashboard' }).first().click();

    await page.getByRole('button', { name: 'Last 30 days' }).click();

    await expect(page).toHaveURL(/range=30d/);
    await expect(page.getByRole('heading', { name: 'Requests over time' })).toBeVisible();
  });
});

test.describe('ingestion API', () => {
  test('accepts a batch of events', async ({ request }) => {
    const response = await request.post('/api/v1/events', {
      headers: {
        Authorization: `Bearer ${DEMO_API_KEY}`,
        'Content-Type': 'application/json',
      },
      data: {
        events: [
          { name: 'e2e_page_view', properties: { path: '/e2e' }, visitorId: 'e2e-visitor' },
          { name: 'e2e_signup_completed', visitorId: 'e2e-visitor' },
        ],
      },
    });

    expect(response.status()).toBe(202);

    const body = (await response.json()) as { accepted: number; rejected: number };
    expect(body.accepted).toBe(2);
    expect(body.rejected).toBe(0);
  });

  test('rejects an invalid event but keeps the valid ones', async ({ request }) => {
    const response = await request.post('/api/v1/events', {
      headers: {
        Authorization: `Bearer ${DEMO_API_KEY}`,
        'Content-Type': 'application/json',
      },
      data: {
        events: [{ name: 'e2e_valid_event' }, { name: '' }],
      },
    });

    expect(response.status()).toBe(202);

    const body = (await response.json()) as {
      accepted: number;
      rejected: number;
      errors: { index: number; message: string }[];
    };
    expect(body.accepted).toBe(1);
    expect(body.rejected).toBe(1);
    expect(body.errors[0]?.index).toBe(1);
  });

  test('refuses an unauthenticated request', async ({ request }) => {
    const response = await request.post('/api/v1/events', {
      data: { events: [{ name: 'e2e_page_view' }] },
    });

    expect(response.status()).toBe(401);
  });
});
