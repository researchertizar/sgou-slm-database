import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

test.describe('SGOU Study v2 Adaptive PWA', () => {
  test('Mobile (390px): 3-step onboarding -> home -> search -> subject -> dialog Esc & axe WCAG AA', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/');

    // 3-step onboarding
    await expect(page.getByRole('heading', { name: /Study material for SGOU students/i })).toBeVisible();
    await page.getByRole('radio', { name: /3-year/i }).click();
    await page.getByRole('button', { name: 'Continue' }).click();
    await page.getByRole('radio', { name: /B\.A\. Arabic/i }).click();
    await page.getByRole('button', { name: 'Continue' }).click();
    await page.getByRole('radio', { name: /^1\b/i }).click();
    await page.getByRole('button', { name: 'Start studying' }).click();

    // Home shows personalized programme & computed counts without assignments
    await expect(page.locator('#navBottom')).toBeVisible();
    await expect(page.locator('#navRail')).toBeHidden();
    await expect(page.getByRole('heading', { name: 'B.A. Arabic' })).toBeVisible();
    await expect(page.getByText('1,308 textbooks')).toBeVisible();
    await expect(page.getByText(/assignment/i)).toHaveCount(0);

    // Search by course code -> Subject screen
    await page.locator('#navBottom').getByRole('link', { name: 'Search', exact: true }).click();
    await expect(page.getByText('All textbooks')).toBeVisible();
    await expect(page.getByText('All question papers')).toBeVisible();
    await page.fill('#sq', 'B21EG01LC');
    await page.locator('#sr button[data-nav^="/course/"]').first().click();

    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expect(page.getByText('Textbook', { exact: true })).toBeVisible();

    // Open Me -> Appearance dialog (dark mode) and verify Esc closes
    await page.locator('#navBottom').getByRole('link', { name: 'Me', exact: true }).click();
    await page.getByRole('button', { name: /Appearance/i }).click();
    const dlg = page.locator('dialog#sgDialog');
    await expect(dlg).toBeVisible();
    await page.getByRole('radio', { name: 'Dark' }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');

    // Open shortcuts and dismiss with Escape
    await page.getByRole('button', { name: /Keyboard shortcuts/i }).click();
    await expect(dlg).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(dlg).toHaveCount(0);

    // Accessibility check (dark mode)
    const axe = await new AxeBuilder({ page }).analyze();
    const critical = axe.violations.filter((v) => v.impact === 'critical' || v.impact === 'serious');
    expect(critical).toEqual([]);
  });

  test('Tablet (768px): navigation rail visible, bottom bar hidden', async ({ page }) => {
    await page.setViewportSize({ width: 768, height: 1024 });
    await page.goto('/browse');
    await expect(page.locator('#navRail')).toBeVisible();
    await expect(page.locator('#navBottom')).toBeHidden();
    await expect(page.locator('#appRoot')).toHaveAttribute('data-wsc', 'medium');
  });

  test('Desktop (1440px): sidebar, top bar, master-detail split, legacy routes & 200% zoom', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/?type=assignment');
    await expect(page).toHaveURL(/\/search$/);
    await expect(page.locator('#appRoot')).toHaveAttribute('data-wsc', 'expanded');
    await expect(page.locator('.desk-top')).toBeVisible();

    // Browse opens split-pane master-detail when selecting a subject via Search
    await page.fill('#sq', 'B21EG01LC');
    await page.locator('#sr button[data-nav^="/course/"]').first().click();
    await expect(page.locator('#paneDetail')).toBeVisible();
    await expect(page.locator('#paneDetail')).toContainText('B21EG01LC');

    // Legacy /view/:code route resolves cleanly
    await page.goto('/view/B21EG01LC');
    await expect(page.locator('#paneDetail')).toContainText('B21EG01LC');

    // 200% text scaling check without horizontal overflow
    await page.evaluate(() => {
      document.documentElement.style.fontSize = '200%';
    });
    const hasHorizOverflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
    expect(hasHorizOverflow).toBe(false);

    const axe = await new AxeBuilder({ page }).analyze();
    const critical = axe.violations.filter((v) => v.impact === 'critical' || v.impact === 'serious');
    expect(critical).toEqual([]);
  });

  test('Offline status banner reacts to offline/online transitions', async ({ context, page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/browse');
    await expect(page.locator('#offbar')).toBeHidden();
    await context.setOffline(true);
    await page.evaluate(() => window.dispatchEvent(new Event('offline')));
    await expect(page.locator('#offbar')).toBeVisible();
    await context.setOffline(false);
    await page.evaluate(() => window.dispatchEvent(new Event('online')));
    await expect(page.locator('#offbar')).toBeHidden();
  });
});
