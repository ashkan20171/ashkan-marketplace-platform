import { test, expect } from '@playwright/test';
import crypto from 'node:crypto';

test('user can register and reach the protected dashboard', async ({ page }) => {
  const email = `e2e-${crypto.randomUUID()}@example.test`;
  await page.goto('/login');
  await page.getByRole('button', { name: 'ثبت‌نام' }).click();
  await page.getByTestId('auth-name').fill('E2E User');
  await page.getByTestId('auth-email').fill(email);
  await page.getByTestId('auth-password').fill('TestPass123!');
  await page.getByTestId('auth-submit').click();
  await expect(page).toHaveURL(/\/dashboard/);
  await expect(page.getByRole('heading', { name: 'داشبورد من' })).toBeVisible();
  await expect(page.getByText('آگهی‌های من')).toBeVisible();
});

test('unauthenticated users are redirected from protected routes', async ({ page }) => {
  await page.goto('/dashboard');
  await expect(page).toHaveURL(/\/login/);
  await expect(page.getByRole('heading', { name: 'ورود به حساب' })).toBeVisible();
});
