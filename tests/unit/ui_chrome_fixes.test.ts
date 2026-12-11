/** Regression checks for shared navigation, dialogs, responsive chrome, and prior UI fixes. */
import { describe, it, expect, beforeEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { openSheet, closeSheet, projectDragOffset } from '../../src/ui/dialog';

function dispatchPointer(el: EventTarget, type: string, props: { clientX?: number; clientY?: number; pointerId?: number } = {}) {
  const ev = new Event(type, { bubbles: true, cancelable: true }) as PointerEvent;
  Object.defineProperty(ev, 'clientX', { value: props.clientX ?? 100 });
  Object.defineProperty(ev, 'clientY', { value: props.clientY ?? 200 });
  Object.defineProperty(ev, 'pointerId', { value: props.pointerId ?? 1 });
  el.dispatchEvent(ev);
}

describe('Sheet stability & mobile bottom navbar viewport lock', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
    closeSheet(true);
  });

  it('uses one-shot .sheet.entering animation and pins .app-root to viewport without 100dvh clipping', () => {
    const css = fs.readFileSync(path.resolve(__dirname, '../../src/styles/app.css'), 'utf8');
    // Base .sheet must NOT hold sgUp (otherwise toggling .dragging replays fade-from-0 flicker on tap)
    const sheetBlock = css.slice(css.indexOf('.sheet {'), css.indexOf('.sheet.entering'));
    expect(sheetBlock).not.toContain('sgUp');
    expect(css).toContain('.sheet.entering');

    // .app-root must be fixed to inset:0 (not 100dvh inside 100% body overflow:hidden)
    const appRootBlock = css.slice(css.indexOf('.app-root {'), css.indexOf('.main-col {'));
    expect(appRootBlock).toContain('position: fixed');
    expect(appRootBlock).toContain('inset: 0');
    expect(appRootBlock).not.toContain('100dvh');
  });

  it('does not enter dragging state or alter transform on normal tap inside sheet', () => {
    const sh = openSheet('<h2>Test Sheet</h2><p id="sheetText">Tap anywhere here</p>', false, 'Test');
    const p = sh.querySelector('#sheetText')!;

    // Animation runs once via .entering, and stops cleanly after animationend
    expect(sh.classList.contains('entering')).toBe(true);
    sh.dispatchEvent(new Event('animationend'));
    expect(sh.classList.contains('entering')).toBe(false);

    // Tapping text inside sheet (0-2px jitter) must NEVER add .dragging or set transform
    dispatchPointer(p, 'pointerdown', { clientX: 120, clientY: 220, pointerId: 1 });
    expect(sh.classList.contains('dragging')).toBe(false);
    dispatchPointer(p, 'pointermove', { clientX: 120, clientY: 222, pointerId: 1 });
    expect(sh.classList.contains('dragging')).toBe(false);
    expect(sh.style.transform).toBe('');
    dispatchPointer(p, 'pointerup', { clientX: 120, clientY: 222, pointerId: 1 });
    expect(sh.classList.contains('dragging')).toBe(false);
    expect(sh.classList.contains('entering')).toBe(false);
  });

  it('engages drag only after deliberate downward pull (> 8px) and clears cleanly on release', () => {
    const sh = openSheet('<h2>Drag Test</h2><div class="qr-card" id="area">Card</div>', false, 'Drag');
    sh.dispatchEvent(new Event('animationend'));
    const area = sh.querySelector('#area')!;

    dispatchPointer(area, 'pointerdown', { clientX: 100, clientY: 150, pointerId: 2 });
    dispatchPointer(area, 'pointermove', { clientX: 100, clientY: 175, pointerId: 2 });
    expect(sh.classList.contains('dragging')).toBe(true);
    expect(sh.style.transform).toBe('translateY(25px)');

    dispatchPointer(area, 'pointerup', { clientX: 100, clientY: 175, pointerId: 2 });
    expect(sh.classList.contains('dragging')).toBe(false);
    expect(sh.style.transform).toBe('');
  });

  it('computes Apple exponential flick projection and includes reduced-transparency/high-contrast/container CSS', () => {
    expect(projectDragOffset(25, 0, 400)).toBe(25);
    const flicked = projectDragOffset(40, 1200, 400);
    expect(flicked).toBeGreaterThan(350);
    expect(flicked).toBeLessThanOrEqual(440);

    const tokensCss = fs.readFileSync(path.resolve(__dirname, '../../src/styles/tokens.css'), 'utf8');
    const appCss = fs.readFileSync(path.resolve(__dirname, '../../src/styles/app.css'), 'utf8');
    expect(tokensCss).toContain('prefers-reduced-transparency: reduce');
    expect(tokensCss).toContain('prefers-contrast: more');
    expect(appCss).toContain('grid-template-columns: repeat(5, 1fr)');
    expect(appCss).toContain('container-type: inline-size');
    expect(appCss).toContain('min-height: var(--sg-hit)');
  });
});
