import { test, expect } from '@playwright/test';

test('homepage and public navigation render correctly', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: /خانه‌ای که دنبالش هستید/ })).toBeVisible();
  await page.getByRole('link', { name: 'ملک‌ها' }).click();
  await expect(page).toHaveURL(/\/properties/);
  await expect(page.getByRole('heading', { name: 'همه ملک‌ها' })).toBeVisible();
});

test('advanced search and calculator are usable', async ({ page }) => {
  await page.goto('/advanced');
  await expect(page.getByRole('heading', { name: 'جست‌وجوی پیشرفته' })).toBeVisible();
  await page.getByRole('button', { name: '♡ ذخیره جست‌وجو' }).click();
  await expect(page.getByText('✓ ذخیره شد')).toBeVisible();
  await page.goto('/calculator');
  await expect(page.getByRole('heading', { name: 'محاسبه‌گر اقساط' })).toBeVisible();
  await expect(page.getByText('قسط ماهانه تقریبی')).toBeVisible();
});
