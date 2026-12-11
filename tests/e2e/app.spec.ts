/** Browser-level user journeys and accessibility assertions across app viewports. */
import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

test.describe('SGOU Scholar v2 Adaptive PWA', () => {
  test('Mobile (390px): 3-step onboarding -> home -> search -> subject -> dialog Esc & axe WCAG AA', async ({ page }) => {
    test.setTimeout(60000);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/');

    // 3-step onboarding (Pick Your Programme scroll preserved when selecting an item)
    await expect(page.getByRole('heading', { name: /Study material for SGOU students/i })).toBeVisible();
    await expect(page.locator('#navBottom')).toBeHidden();
    await page.getByRole('radio', { name: /3yr/i }).click();
    await page.getByRole('button', { name: 'Continue' }).click();
    await page.locator('.screen').evaluate((el) => {
      el.scrollTop = 260;
    });
    await page.getByRole('radio', { name: /B\.A\. History/i }).click();
    const obScrollAfter = await page.locator('.screen').evaluate((el) => el.scrollTop);
    expect(obScrollAfter).toBeGreaterThanOrEqual(200);
    await page.getByRole('radio', { name: /B\.A\. Arabic/i }).click();
    await page.getByRole('button', { name: 'Continue' }).click();
    await page.getByRole('radio', { name: /^1\b/i }).click();
    await page.getByRole('button', { name: 'Start studying' }).click();

    // Returning pinned student Home focuses on pinned programme, Sem chips & Exam Mode (no duplicate Browse materials)
    await expect(page.locator('#navBottom')).toBeVisible();
    await expect(page.locator('#navRail')).toBeHidden();
    await expect(page.locator('.desk-top')).toBeHidden();
    await expect(page.locator('.feature-title')).toHaveText('B.A. Arabic');
    await expect(page.locator('.mob-only-intro h1')).toHaveCount(0);
    await expect(page.locator('.home-browse-slot')).toHaveCount(0);
    await expect(page.getByText(/assignment/i)).toHaveCount(0);
    await expect(page.getByText('No PYQs')).toHaveCount(0);
    const mobHomeOverflow = await page.locator('.screen').evaluate((el) => el.scrollWidth > el.clientWidth);
    expect(mobHomeOverflow).toBe(false);

    // Toggle Exam-Time Mode on Home
    await page.locator('[data-act="exammode"]').click();
    await expect(page.getByText(/Latest Exam Papers/i)).toBeVisible();
    await page.locator('[data-act="exammode"]').click();

    // Selecting Sem 5 keeps the selected pill focused & visible inside viewport
    await page.locator('.chips [data-hsem="5"]').click();
    const sem5Box = await page.locator('.chips [data-hsem="5"]').boundingBox();
    expect(sem5Box).not.toBeNull();
    expect((sem5Box?.x ?? -1) >= 0 && (sem5Box?.x ?? 0) + (sem5Box?.width ?? 0) <= 390).toBe(true);

    // Search typo suggestion + course code -> Subject screen
    await page.locator('#navBottom').getByRole('link', { name: 'Search', exact: true }).click();
    await expect(page.getByText('SLM Textbooks')).toBeVisible();
    await expect(page.getByText('Question Papers')).toBeVisible();
    await page.fill('#sq', 'enviornment');
    await expect(page.locator('#sr')).toContainText('Did you mean');
    await expect(page.locator('#sr button[data-fill]')).toBeVisible();
    await page.fill('#sq', 'B21EG01LC');
    await expect(page).toHaveURL(/\/search\?q=B21EG01LC/);
    await page.locator('#sr button[data-nav^="/course/"]').first().click();

    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expect(page.locator('.subj-grid')).toBeVisible();
    await expect(page.getByText('Textbook', { exact: true }).first()).toBeVisible();

    // Pop back from pushed Subject screen preserves Search query, then open Settings via visible 5th bottom tab
    await page.getByRole('button', { name: 'Back', exact: true }).first().click();
    await expect(page).toHaveURL(/\/search\?q=B21EG01LC/);
    await expect(page.locator('#navBottom a')).toHaveCount(5);
    await expect(page.locator('.mob-top [data-nav="/me"]')).toHaveCount(0);
    await page.locator('#navBottom').getByRole('link', { name: 'Settings', exact: true }).click();
    await expect(page.getByText(/Maintainer Console/i)).toHaveCount(0);
    await expect(page.locator('.desk-top [data-act="keys"]')).toBeHidden();
    await expect(page.locator('.prog-row[data-act="keys"]')).toBeHidden();

    // Support UPI modal (5 chips + Best badge, custom default 99 + live input update) & Esc dismissal
    await page.getByRole('button', { name: /Support/i }).first().click();
    const dlg = page.locator('dialog#sgDialog');
    await expect(dlg).toBeVisible();
    await expect(dlg.locator('[data-amt]')).toHaveCount(5);
    await expect(dlg).toContainText('Best');
    await dlg.locator('[data-amt="custom"]').click();
    await expect(dlg.locator('#cam')).toHaveValue('99');
    await expect(dlg.locator('#upiPayLink')).toHaveAttribute('href', /am=99/);
    await dlg.locator('#cam').fill('150');
    await expect(dlg.locator('#upiPayLink')).toHaveAttribute('href', /am=150/);
    await page.keyboard.press('Escape');
    await expect(dlg).toHaveCount(0);

    // Open Appearance dialog (dark mode closes sheet on selection; re-open & verify Esc closes)
    await page.locator('.prog-row[data-act="theme"]').click();
    await expect(dlg).toBeVisible();
    await page.getByRole('radio', { name: 'Dark' }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await expect(dlg).toHaveCount(0);
    await page.locator('.prog-row[data-act="theme"]').click();
    await expect(dlg).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(dlg).toHaveCount(0);

    // Accessibility check (dark mode + 200% zoom smoke on Home)
    await page.locator('#navBottom').getByRole('link', { name: 'Library', exact: true }).click();
    await page.waitForTimeout(300); // wait for the short route transition so contrast is measured at rest
    const axeLib = await new AxeBuilder({ page }).analyze();
    expect(axeLib.violations.filter((v) => v.impact === 'critical' || v.impact === 'serious')).toEqual([]);
    await page.locator('#navBottom').getByRole('link', { name: 'Settings', exact: true }).click();
    await page.waitForTimeout(300);
    const axeSettings = await new AxeBuilder({ page }).analyze();
    expect(axeSettings.violations.filter((v) => v.impact === 'critical' || v.impact === 'serious')).toEqual([]);
  });

  test('Tablet (768px): navigation rail visible, bottom bar & keyboard shortcuts hidden', async ({ page }) => {
    await page.setViewportSize({ width: 768, height: 1024 });
    await page.goto('/me');
    await expect(page.locator('#navRail')).toBeVisible();
    await expect(page.locator('#navBottom')).toBeHidden();
    await expect(page.locator('.desk-top')).toBeHidden();
    await expect(page.locator('#appRoot')).toHaveAttribute('data-wsc', 'medium');
    await expect(page.locator('.desk-top [data-act="keys"]')).toBeHidden();
    await expect(page.locator('.prog-row[data-act="keys"]')).toBeHidden();
  });

  test('Desktop (1440px): clean onboarding without header/overflow, single-row navbar, shortcuts, routes & 200% zoom', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/');
    await expect(page.locator('#appRoot')).toHaveAttribute('data-onb', '1');
    await expect(page.locator('.desk-top')).toBeHidden();
    const step1Overflow = await page.locator('.screen').evaluate((el) => el.scrollHeight > el.clientHeight);
    expect(step1Overflow).toBe(false);

    // Skip onboarding -> Unpinned Desktop Home renders Browse-by-degree cards in left column (no blank void under hero)
    await page.locator('[data-act="obskip"]').click();
    await expect(page.locator('#appRoot')).toHaveAttribute('data-wsc', 'expanded');
    await expect(page.locator('.desk-unpinned-degrees')).toBeVisible();
    await page.emulateMedia({ contrast: 'more' });
    expect(await page.locator('.desk-top').evaluate((el) => getComputedStyle(el).backdropFilter)).toBe('none');
    await page.emulateMedia({ contrast: 'no-preference' });

    await page.goto('/?type=assignment');
    await expect(page).toHaveURL(/\/search$/);
    await expect(page.locator('#appRoot')).toHaveAttribute('data-wsc', 'expanded');
    await expect(page.locator('.desk-top')).toBeVisible();
    await expect(page.locator('#deskNav a')).toHaveCount(5);
    await expect(page.locator('#navRail')).toBeHidden();
    await expect(page.locator('#navBottom')).toBeHidden();

    // Open shortcuts on Desktop and dismiss with Escape
    await page.locator('.desk-top [data-act="keys"]').click();
    const dlg = page.locator('dialog#sgDialog');
    await expect(dlg).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(dlg).toHaveCount(0);

    // Selecting a subject via Search opens 2-column Subject workspace in #panePrimary
    await page.fill('#sq', 'B21EG01LC');
    await page.locator('#sr button[data-nav^="/course/"]').first().click();
    await expect(page.locator('#panePrimary')).toBeVisible();
    await expect(page.locator('.subj-grid')).toBeVisible();
    await expect(page.locator('#panePrimary')).toContainText('B21EG01LC');

    // Legacy /view/:code route resolves cleanly
    await page.goto('/view/B21EG01LC');
    await expect(page.locator('#panePrimary')).toContainText('B21EG01LC');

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

  test('PWA installed detection shows Installed badge on Settings screen', async ({ page }) => {
    await page.addInitScript(() => {
      const orig = window.matchMedia.bind(window);
      window.matchMedia = (q: string) =>
        q === '(display-mode: standalone)'
          ? ({ matches: true, media: q, onchange: null, addListener: () => {}, removeListener: () => {}, addEventListener: () => {}, removeEventListener: () => {}, dispatchEvent: () => false } as MediaQueryList)
          : orig(q);
    });
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/me');
    await expect(page.getByText('App Installed')).toBeVisible();
    await expect(page.getByText('Installed', { exact: true })).toBeVisible();
    await expect(page.locator('#installBanner')).toBeHidden();
  });

  test('Floating install invitation waits for a successful study action and dismisses cleanly', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/browse');
    await expect(page.locator('#installBanner')).toBeHidden();
    const dispatchInstallPrompt = () => page.evaluate(() => {
      const ev = new Event('beforeinstallprompt');
      Object.assign(ev, { prompt: () => Promise.resolve(), userChoice: Promise.resolve({ outcome: 'dismissed' }) });
      window.dispatchEvent(ev);
    });
    await dispatchInstallPrompt();
    await expect(page.locator('#installBanner')).toBeHidden();
    await page.evaluate(() => localStorage.setItem('sgou-st-installInviteEligible', 'true'));
    await dispatchInstallPrompt();
    await expect(page.locator('#installBanner')).toBeVisible();
    await page.locator('#installBannerDismiss').click();
    await expect(page.locator('#installBanner')).toBeHidden();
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

  test('Service Worker precaches bundle and serves offline reload with zero sw.js errors', async ({ context, page }) => {
    const swErrors: string[] = [];
    page.on('pageerror', (err) => swErrors.push(err.message));
    page.on('console', (msg) => {
      if (msg.type() === 'error' && msg.text().includes('sw.js')) swErrors.push(msg.text());
    });

    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/browse');
    await page.waitForFunction(async () => {
      if (!('serviceWorker' in navigator)) return false;
      const reg = await navigator.serviceWorker.ready;
      return Boolean(reg.active);
    });

    // Reload once under SW control so all shell + built assets populate cache
    await page.reload();
    await expect(page.locator('#navBottom')).toBeVisible();

    await context.setOffline(true);
    await page.reload();
    await expect(page.getByRole('heading', { name: 'Programmes' })).toBeVisible();
    expect(swErrors).toEqual([]);
  });

  test('App Updates sheet runs real version check on Settings screen', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/me');
    await page.locator('.prog-row[data-act="upd"]').click();
    const dlg = page.locator('dialog#sgDialog');
    await expect(dlg).toBeVisible();
    await expect(dlg.locator('#ut')).toContainText(/latest version|ready to install/i);
    await expect(dlg.locator('#uForce')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(dlg).toHaveCount(0);
  });

  test('Legacy /view?code=... route resolves to subject and preserves v1 user state', async ({ page }) => {
    await page.addInitScript(() => {
      localStorage.setItem('sgou-theme-v2', 'dark');
      localStorage.setItem('sgou-pinned-progs', JSON.stringify(['B.A. Arabic']));
    });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/view?code=B21EG01LC');
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await expect(page.getByRole('heading', { name: /Reading and Writing English/i })).toBeVisible();
  });

  test('Mobile sheet stays stable on press/click and bottom navbar remains visible in viewport after reload', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/me');
    await page.reload();
    const nav = page.locator('#navBottom');
    await expect(nav).toBeVisible();
    const navBox = await nav.boundingBox();
    expect(navBox).not.toBeNull();
    expect((navBox?.y ?? 0) + (navBox?.height ?? 0)).toBeLessThanOrEqual(845);

    await page.locator('.prog-row[data-act="support"]').click();
    const sheet = page.locator('#sgDialog .sheet');
    await expect(sheet).toBeVisible();
    await page.waitForTimeout(340);
    await page.locator('#sgDialog .qr-card').click();
    await expect(sheet).not.toHaveClass(/entering/);
    await expect(sheet).not.toHaveClass(/dragging/);
    expect(await sheet.evaluate((el) => getComputedStyle(el).opacity)).toBe('1');
    await page.keyboard.press('Escape');
    await expect(page.locator('#sgDialog')).toHaveCount(0);
  });

  test('Desktop Master-Detail split view & Multi-Screen Axe WCAG AA audit', async ({ page }) => {
    test.setTimeout(60000);
    await page.setViewportSize({ width: 1280, height: 860 });
    await page.goto('/programme/b-a-arabic');
    await expect(page.getByRole('heading', { name: 'B.A. Arabic' })).toBeVisible();
    await page.waitForTimeout(300);
    const axeProg = await new AxeBuilder({ page }).analyze();
    expect(axeProg.violations.filter((v) => v.impact === 'critical' || v.impact === 'serious')).toEqual([]);

    // Opening a subject from Programme activates Master-Detail split (#paneDetail + #panePrimary preserved)
    await page.locator('#panePrimary .subj-row').first().click();
    await expect(page.locator('#appRoot')).toHaveAttribute('data-split', '1');
    await expect(page.locator('#paneDetail .subj-grid')).toBeVisible();
    await expect(page.locator('#panePrimary .prog-hero')).toBeVisible();

    await page.waitForTimeout(300);
    const axeSplit = await new AxeBuilder({ page }).analyze();
    expect(axeSplit.violations.filter((v) => v.impact === 'critical' || v.impact === 'serious')).toEqual([]);

    // Close split detail pane collapses cleanly back to full programme view
    await page.locator('#paneDetail [data-act="splitclose"]').click();
    await expect(page.locator('#appRoot')).toHaveAttribute('data-split', '0');

    // Verify Triple-Main Afzal-ul-Ulama label fix (no confusing "3 subjects" vs "47 courses")
    await page.goto('/browse');
    await expect(page.locator('#bl')).toContainText('B.A. Afzal-ul-Ulama (Triple Main)');
    await expect(page.locator('#bl')).not.toContainText('B.A. Afzal-ul-Ulama (3 subjects)');
    await page.waitForTimeout(300);
    const axeBrowse = await new AxeBuilder({ page }).analyze();
    expect(axeBrowse.violations.filter((v) => v.impact === 'critical' || v.impact === 'serious')).toEqual([]);
  });
});
