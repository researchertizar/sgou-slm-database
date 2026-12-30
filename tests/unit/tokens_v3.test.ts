import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

function lum(hex: string): number {
  const h = hex.replace('#', '');
  const c = [0, 2, 4].map((i) => {
    const v = parseInt(h.slice(i, i + 2), 16) / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * c[0]! + 0.7152 * c[1]! + 0.0722 * c[2]!;
}

function contrast(a: string, b: string): number {
  const [hi, lo] = lum(a) >= lum(b) ? [lum(a), lum(b)] : [lum(b), lum(a)];
  return (hi + 0.05) / (lo + 0.05);
}

describe('OKLCH Malabar Spruce & Brass color system contrast & inline px safety', () => {
  const css = fs.readFileSync(path.resolve(__dirname, '../../src/design/tokens.css'), 'utf8');

  it('meets WCAG 2.2 AA 4.5:1 text & 3:1 control border contrast across all chromatic ramps in Light and Dark', () => {
    // Light theme (Archival Ivory & Malabar Spruce)
    expect(contrast('#141816', '#F8F6EF')).toBeGreaterThanOrEqual(4.5);
    expect(contrast('#404642', '#F8F6EF')).toBeGreaterThanOrEqual(4.5);
    expect(contrast('#5E635D', '#F8F6EF')).toBeGreaterThanOrEqual(4.5);
    expect(contrast('#5E635D', '#E9E7DF')).toBeGreaterThanOrEqual(4.5);
    expect(contrast('#74766F', '#F8F6EF')).toBeGreaterThanOrEqual(3.0);
    expect(contrast('#195345', '#FFFFFF')).toBeGreaterThanOrEqual(4.5);
    expect(contrast('#F8F6EF', '#1C594A')).toBeGreaterThanOrEqual(4.5);
    expect(contrast('#674E1C', '#F1ECE3')).toBeGreaterThanOrEqual(4.5);
    expect(contrast('#27459B', '#EBEDF1')).toBeGreaterThanOrEqual(4.5);
    expect(contrast('#22572D', '#E4F1E5')).toBeGreaterThanOrEqual(4.5);
    expect(contrast('#784317', '#F1EBE8')).toBeGreaterThanOrEqual(4.5);
    expect(contrast('#992B2D', '#F1EBEB')).toBeGreaterThanOrEqual(4.5);
    expect(contrast('#8E285B', '#F1EBED')).toBeGreaterThanOrEqual(4.5);

    // Dark theme (Smoked Obsidian Stone & Calm Spruce)
    expect(contrast('#F3F1EB', '#0C0F0D')).toBeGreaterThanOrEqual(4.5);
    expect(contrast('#D3D1CA', '#0C0F0D')).toBeGreaterThanOrEqual(4.5);
    expect(contrast('#B0AFA8', '#1F2321')).toBeGreaterThanOrEqual(4.5);
    expect(contrast('#7F8581', '#151917')).toBeGreaterThanOrEqual(3.0);
    expect(contrast('#71B8A4', '#151917')).toBeGreaterThanOrEqual(4.5);
    expect(contrast('#0C0F0D', '#71B8A4')).toBeGreaterThanOrEqual(4.5);
    expect(contrast('#67C6AC', '#1D2C27')).toBeGreaterThanOrEqual(4.5);
    expect(contrast('#E9BD68', '#2E271A')).toBeGreaterThanOrEqual(4.5);
    expect(contrast('#A6BAE8', '#1D2843')).toBeGreaterThanOrEqual(4.5);
    expect(contrast('#7DCD89', '#1C2B1E')).toBeGreaterThanOrEqual(4.5);
    expect(contrast('#EEB289', '#34251A')).toBeGreaterThanOrEqual(4.5);
    expect(contrast('#EAA29C', '#3B1D1C')).toBeGreaterThanOrEqual(4.5);
    expect(contrast('#E9A3BE', '#3A1D29')).toBeGreaterThanOrEqual(4.5);

    expect(css).toContain('--stone-50: #F8F6EF');
    expect(css).toContain('--stone-d-950: #0C0F0D');
    expect(css).toContain('--spruce-600: #1C594A');
    expect(css).toContain('--spruce-d-fill: #71B8A4');
  });

  it('forbids unitless non-zero numeric pixel properties in JSX inline styles (Preact 11)', () => {
    const pxProps = new Set([
      'gap', 'rowGap', 'columnGap',
      'margin', 'marginTop', 'marginRight', 'marginBottom', 'marginLeft',
      'padding', 'paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft',
      'width', 'height', 'minWidth', 'maxWidth', 'minHeight', 'maxHeight',
      'top', 'right', 'bottom', 'left', 'inset',
      'borderRadius', 'fontSize', 'letterSpacing'
    ]);
    const srcRoot = path.resolve(__dirname, '../../src');
    const offenders: string[] = [];
    const walk = (dir: string) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(full);
        else if (entry.name.endsWith('.tsx')) {
          const text = fs.readFileSync(full, 'utf8');
          for (const block of text.matchAll(/style=\{\{([\s\S]*?)\}\}/g)) {
            for (const m of block[1]!.matchAll(/\b([a-zA-Z]+)\s*:\s*(-?\d+(?:\.\d+)?)(?=[,\s}])/g)) {
              if (pxProps.has(m[1]!) && m[2] !== '0') {
                offenders.push(`${path.relative(srcRoot, full)}: ${m[0]}`);
              }
            }
          }
        }
      }
    };
    walk(srcRoot);
    expect(offenders, `Unitless inline px styles dropped by Preact 11:\n${offenders.join('\n')}`).toEqual([]);
  });
});
