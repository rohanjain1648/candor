import { expect, test } from '@playwright/test';

test('a demo model goes from photo check to a measured look', async ({ page }) => {
  await page.goto('/fit?with=model');
  await page.getByRole('button', { name: /Coach example/ }).click();

  // The pose model runs in the browser and reviews the photo before anything is sent.
  await expect(page.getByRole('heading', { name: 'This photo will work' })).toBeVisible({ timeout: 60_000 });
  await expect(page.getByText('Arms relaxed, away from body')).toBeVisible();
  await page.getByRole('button', { name: 'Use this photo' }).click();
  await expect(page).toHaveURL(/\/rack$/, { timeout: 30_000 });

  // Picking starts the render at once; the card shows it counting.
  const trench = page.locator('article[data-garment="camel-trench"]');
  await trench.getByRole('button', { name: 'Try it on' }).click();
  await expect(page.getByRole('complementary', { name: 'In the fitting room' })).toBeVisible();
  const seeLook = trench.getByRole('link', { name: 'See the look' });
  await expect(seeLook).toBeVisible({ timeout: 30_000 });
  await seeLook.click();

  await expect(page.getByRole('img', { name: /AI-generated preview of Coach example wearing the camel belted trench/ })).toBeVisible();
  await expect(page.getByText(/AI-generated try-on by Clothsy AI/)).toBeVisible();
  // The fidelity check finishes on the device and gives a verdict.
  await expect(page.getByText(/Trustworthy|Mostly faithful|Check details|couldn.t be measured/).first()).toBeVisible({ timeout: 60_000 });
  await expect(page.getByRole('heading', { name: 'Time' })).toBeVisible();
  await expect(page.getByText(/ready before you opened it|You opened it early/)).toBeVisible();

  // Saved on the device: the look survives a reload.
  await page.reload();
  await expect(page.getByRole('img', { name: /AI-generated preview of Coach example/ })).toBeVisible({ timeout: 30_000 });

  // The engine room counts the render and the garment that was sent ahead of time.
  await page.goto('/engine');
  await expect(page.getByText('Simulated: no API calls, no credits used')).toBeVisible();
  await expect(page.getByText('Pick to finished image, median')).toBeVisible({ timeout: 15_000 });
});

test('the camera coach starts and asks someone to step in', async ({ page }) => {
  await page.goto('/fit');
  await page.getByRole('button', { name: /Use my camera/ }).click();
  await expect(page.getByLabel('Your camera')).toBeVisible();
  // The fake camera shows a test pattern, so there is nobody to find.
  await expect(page.getByText('Step into the frame').first()).toBeVisible({ timeout: 60_000 });
  await expect(page.getByRole('button', { name: 'Take it now' })).toBeEnabled();
});

test('the landing demo scores a drifting colour live', async ({ page }) => {
  await page.goto('/');
  const slider = page.getByLabel('Drag to make the render drift');
  await slider.fill('0');
  await expect(page.getByText('Colour matches the product photo.')).toBeVisible();
  await slider.fill('100');
  await expect(page.getByText(/Shown darker/).first()).toBeVisible();
  await expect(page.getByRole('heading', { name: 'A real reading' })).toBeVisible();
});

test('privacy notes state where the photo goes and allow deleting everything', async ({ page }) => {
  await page.goto('/privacy');
  await expect(page.getByText(/keeps uploaded photos for up to 35 days/)).toBeVisible();
  await page.getByRole('button', { name: 'Delete my photo and looks' }).click();
  await page.getByRole('button', { name: 'Yes, delete them' }).click();
  await expect(page.getByText('Deleted. Nothing from Candor is left in this browser.')).toBeVisible();
});
