/** Guards theme bootstrap and static manifest/version wiring against regressions. */
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

function hexToLum(hex: string): number {
  const clean = hex.replace('#', '');
  const nums = [0, 2, 4].map((i) => {
    const c = parseInt(clean.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * nums[0]! + 0.7152 * nums[1]! + 0.0722 * nums[2]!;
}

function contrastRatio(a: string, b: string): number {
  const l1 = hexToLum(a);
  const l2 = hexToLum(b);
  const hi = Math.max(l1, l2);
  const lo = Math.min(l1, l2);
  return (hi + 0.05) / (lo + 0.05);
}

function extractDarkToken(css: string, name: string): string {
  const darkBlock = css.slice(css.indexOf(':root[data-theme="dark"]'));
  const match = darkBlock.match(new RegExp(`${name}:\\s*(#[0-9A-Fa-f]{6})`));
  if (!match?.[1]) throw new Error(`Missing dark token ${name}`);
  return match[1];
}

describe('Dark mode high-contrast palette & PWA manifest URL stability', () => {
  it('dark tokens provide crisp surface separation and strong WCAG contrast', () => {
    const css = fs.readFileSync(path.resolve(__dirname, '../../src/styles/tokens.css'), 'utf8');
    const bg = extractDarkToken(css, '--sg-bg');
    const card = extractDarkToken(css, '--sg-card');
    const s2 = extractDarkToken(css, '--sg-surface-2');
    const ink = extractDarkToken(css, '--sg-ink');
    const ink3 = extractDarkToken(css, '--sg-ink-3');
    const line = extractDarkToken(css, '--sg-line');
    const lineCtrl = extractDarkToken(css, '--sg-line-control');
    const primary = extractDarkToken(css, '--sg-primary');
    const onPrimary = extractDarkToken(css, '--sg-on-primary');

    // Surfaces must have visible elevation delta instead of near-identical muddy blacks
    expect(card.toUpperCase()).not.toBe(bg.toUpperCase());
    expect(contrastRatio(ink, card)).toBeGreaterThanOrEqual(15);
    expect(contrastRatio(ink3, s2)).toBeGreaterThanOrEqual(6.5);
    expect(contrastRatio(line, card)).toBeGreaterThanOrEqual(1.45);
    expect(contrastRatio(lineCtrl, card)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(primary, card)).toBeGreaterThanOrEqual(9.5);
    expect(contrastRatio(onPrimary, primary)).toBeGreaterThanOrEqual(8.5);
  });

  it('built dist/index.html keeps /manifest.json unhashed for WebAPK updates', () => {
    const root = path.resolve(__dirname, '../..');
    const distHtmlPath = path.join(root, 'dist', 'index.html');
    if (fs.existsSync(distHtmlPath)) {
      const distHtml = fs.readFileSync(distHtmlPath, 'utf8');
      expect(distHtml).toMatch(/href="\/manifest\.json(?:\?[^"]*)?"/);
      expect(distHtml).not.toMatch(/\/assets\/manifest-/);
    }
    const viteCfg = fs.readFileSync(path.join(root, 'vite.config.mts'), 'utf8');
    expect(viteCfg).toContain('/manifest.json');
  });
});
