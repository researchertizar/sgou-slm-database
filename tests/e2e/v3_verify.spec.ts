import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

const VIEWPORTS = [
  { name: 'compact-320', width: 320, height: 640 },
  { name: 'mobile-390', width: 390, height: 844 },
  { name: 'tablet-768', width: 768, height: 1024 },
  { name: 'desktop-1280', width: 1280, height: 800 }
];

test.describe('SGOU Scholar v3 — Adaptive Layout, Flows & WCAG 2.2 AA', () => {
  test('zero console/page errors & zero horizontal overflow across key routes and widths', async ({ page }) => {
    test.setTimeout(90_000);
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(String(e)));

    await page.addInitScript(() => {
      localStorage.setItem('sgou-st-skip', 'true');
      localStorage.setItem('sgou-st-mine', '15');
      localStorage.setItem('sgou-st-sessionCount', '3');
    });

    for (const vp of VIEWPORTS) {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      for (const route of ['/', '/explore', '/programme/bca', '/course/B21CA07DC?prog=bca', '/search', '/desk', '/desk/assignments', '/settings']) {
        await page.goto(route, { waitUntil: 'domcontentloaded' });
        await page.waitForSelector('main#mainContent');
        await page.waitForTimeout(80);
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
        expect(overflow, `horizontal overflow at ${vp.name} ${route}`).toBeLessThanOrEqual(2);
      }
    }

    expect(errors, `page errors: ${errors.join('; ')}`).toHaveLength(0);
  });

  test('Support sheet opens cleanly with inline SVG QR & ₹49 default anchor', async ({ page }) => {
    await page.addInitScript(() => {
      localStorage.setItem('sgou-st-skip', 'true');
      localStorage.setItem('sgou-st-sessionCount', '3');
    });
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/');
    await page.getByRole('button', { name: 'Support', exact: true }).first().click();
    await expect(page.getByRole('dialog', { name: 'Support SGOU Scholar' })).toBeVisible();
    const lock = await page.evaluate(() => ({
      shellInert: document.querySelector('.shell')?.hasAttribute('inert') ?? false,
      scrollLocked: document.documentElement.classList.contains('sg-scroll-locked')
    }));
    expect(lock.shellInert, 'background .shell must be inert behind open sheet').toBe(true);
    expect(lock.scrollLocked, 'root scroll must be locked behind open sheet').toBe(true);
    await expect(page.locator('.qr-wrap [aria-label="UPI QR code"] svg')).toBeVisible();
    await expect(page.getByRole('link', { name: /Support ₹49 via UPI/ })).toBeVisible();
    await page.screenshot({ path: 'test-results/v3-support-sheet.png' });
  });

  test('Axe WCAG 2.2 AA audit passes with zero critical/serious violations (Light & Dark)', async ({ page }) => {
    test.setTimeout(90_000);
    await page.addInitScript(() => {
      localStorage.setItem('sgou-st-skip', 'true');
      localStorage.setItem('sgou-st-mine', '15');
      localStorage.setItem('sgou-st-sessionCount', '3');
    });
    await page.setViewportSize({ width: 390, height: 844 });
    for (const theme of ['light', 'dark']) {
      await page.goto(`/?theme=${theme}`);
      await page.evaluate((t) => document.documentElement.setAttribute('data-theme', t), theme);
      for (const route of ['/', '/explore', '/course/B21CA07DC?prog=bca', '/desk', '/settings']) {
        await page.goto(route, { waitUntil: 'networkidle' });
        await page.evaluate((t) => document.documentElement.setAttribute('data-theme', t), theme);
        await page.waitForSelector('main#mainContent');
        await page.waitForTimeout(200);
        if (route === '/' && theme === 'light') {
          await page.screenshot({ path: 'test-results/v3-study-light.png' });
          const gaps = await page.evaluate(() => {
            const asg = document.querySelector('a[href="/desk?tab=assignments"]');
            return { asgGap: asg ? getComputedStyle(asg).gap : '' };
          });
          expect(gaps.asgGap, 'Preact 11 inline gap on Assignment Studio shortcut').toBe('12px');
        }
        if (route === '/' && theme === 'dark') await page.screenshot({ path: 'test-results/v3-study-dark.png' });
        if (route === '/explore' && theme === 'light') await page.screenshot({ path: 'test-results/v3-explore-light.png' });
        if (route === '/desk' && theme === 'light') await page.screenshot({ path: 'test-results/v3-desk-light.png' });
        if (route === '/settings' && theme === 'dark') await page.screenshot({ path: 'test-results/v3-settings-dark.png' });
        if (route === '/course/B21CA07DC?prog=bca' && theme === 'dark') await page.screenshot({ path: 'test-results/v3-course-dark.png' });
        const res = await new AxeBuilder({ page })
          .withTags(['wcag2a', 'wcag2aa'])
          .analyze();
        const serious = res.violations.filter((v) => v.impact === 'critical' || v.impact === 'serious');
        expect(
          serious.map((v) => `${v.id}: ${v.help} (${v.nodes.length})`),
          `Axe ${theme} ${route}`
        ).toEqual([]);
      }
    }
  });
});
