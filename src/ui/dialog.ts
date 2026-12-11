/** Native dialog/sheet lifecycle, including responsive presentation, drag dismissal, and cleanup. */
import type { WindowClass } from '../types/catalogue';

let sheetOpener: HTMLElement | null = null;
let currentGetWsc: () => WindowClass = () => 'compact';

export function projectDragOffset(curY: number, velocityPxPerSec: number, maxThrow = 400, decel = 0.998): number {
  const proj = ((velocityPxPerSec / 1000) * decel) / (1 - decel);
  return curY + Math.max(-maxThrow, Math.min(maxThrow, proj));
}

export function setDialogWindowClassGetter(fn: () => WindowClass): void {
  currentGetWsc = fn;
}

export function isSheetOpen(): boolean {
  return Boolean(document.getElementById('sgDialog'));
}

export function getSheetRoot(): HTMLElement | null {
  return document.querySelector('#sgDialog .sheet');
}

export function closeSheet(quiet = false): void {
  const dlg = document.getElementById('sgDialog') as HTMLDialogElement | null;
  if (!dlg) return;
  if (typeof dlg.close === 'function' && dlg.open) {
    dlg.close();
  }
  dlg.remove();
  if (!quiet && sheetOpener && document.contains(sheetOpener)) {
    try {
      sheetOpener.focus({ preventScroll: true });
    } catch {
      // ignore focus restore failure
    }
  }
  sheetOpener = null;
}

function wireDrag(dlg: HTMLDialogElement): void {
  const sheetEl = dlg.querySelector('.sheet') as HTMLElement | null;
  if (!sheetEl) return;

  let startX = 0;
  let startY = 0;
  let tracking = false;
  let engaged = false;
  let startedOnGrab = false;
  let pointerId: number | null = null;
  const pts: [number, number][] = [];

  const rubberBand = (offset: number): number => {
    const h = sheetEl.offsetHeight || 400;
    return (offset * h * 0.55) / (h + 0.55 * Math.abs(offset));
  };

  dlg.addEventListener('pointerdown', (e) => {
    if (currentGetWsc() !== 'compact') return;
    const target = e.target as HTMLElement | null;
    if (!target || !target.closest('[data-grab], .sheet')) return;
    if (target.closest('input, textarea, select, button, a, label, summary, [role="button"], [role="radio"]')) return;
    startedOnGrab = Boolean(target.closest('[data-grab]'));
    if (sheetEl.scrollTop > 0 && !startedOnGrab) return;

    tracking = true;
    engaged = false;
    pointerId = e.pointerId;
    startX = e.clientX;
    startY = e.clientY;
    pts.length = 0;
    pts.push([e.timeStamp, e.clientY]);
  });

  dlg.addEventListener('pointermove', (e) => {
    if (!tracking || e.pointerId !== pointerId) return;
    const dx = e.clientX - startX;
    const dy = e.clientY - startY;

    if (!engaged) {
      if (dy <= 8 || dy <= Math.abs(dx)) return;
      if (sheetEl.scrollTop > 0 && !startedOnGrab) {
        tracking = false;
        return;
      }
      engaged = true;
      sheetEl.classList.add('dragging');
      try {
        sheetEl.setPointerCapture(e.pointerId);
      } catch {
        // ignore
      }
    }

    pts.push([e.timeStamp, e.clientY]);
    if (pts.length > 6) pts.shift();
    sheetEl.style.transform = `translateY(${dy > 0 ? dy : rubberBand(dy)}px)`;
    const h = sheetEl.offsetHeight || 400;
    dlg.style.background = `rgba(0,0,0,${Math.max(0, 0.48 * (1 - Math.max(0, dy) / h))})`;
  });

  const endDrag = (e: PointerEvent) => {
    if (!tracking || e.pointerId !== pointerId) return;
    tracking = false;
    pointerId = null;
    if (!engaged) return;
    engaged = false;
    sheetEl.classList.remove('dragging');
    const match = sheetEl.style.transform.match(/translateY\(([-\d.]+)px\)/);
    const curY = match ? Number(match[1]) : 0;
    const first = pts[0];
    const last = pts[pts.length - 1];
    const dt = first && last ? last[0] - first[0] : 0;
    const velocity = dt >= 16 ? ((last![1] - first![1]) / dt) * 1000 : 0;
    const h = sheetEl.offsetHeight || 400;
    const projected = projectDragOffset(curY, velocity, h);
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    if (curY > 48 && projected > h * 0.42 && typeof sheetEl.animate === 'function') {
      const anim = sheetEl.animate(
        [{ transform: `translateY(${curY}px)` }, { transform: `translateY(${h}px)` }],
        { duration: reduced ? 1 : 200, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)', fill: 'forwards' }
      );
      anim.onfinish = () => closeSheet();
    } else if (curY > 48 && projected > h * 0.42) {
      closeSheet();
    } else {
      sheetEl.style.transform = '';
      dlg.style.background = '';
      if (curY && !reduced && typeof sheetEl.animate === 'function') {
        sheetEl.animate(
          [{ transform: `translateY(${curY}px)` }, { transform: 'translateY(0)' }],
          { duration: 260, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)' }
        );
      }
    }
  };

  dlg.addEventListener('pointerup', endDrag);
  dlg.addEventListener('pointercancel', endDrag);
}

/** Open or update the native `<dialog>` sheet/modal with Safari backdrop dismissal & focus return. */
export function openSheet(html: string, keepExisting = false, label = 'Panel'): HTMLElement {
  const existing = document.getElementById('sgDialog') as HTMLDialogElement | null;
  if (existing && keepExisting) {
    const inner = existing.querySelector('.sheet') as HTMLElement;
    inner.classList.remove('entering');
    inner.innerHTML = `<div class="grab" data-grab></div>${html}`;
    if (!inner.contains(document.activeElement)) {
      const heading = inner.querySelector('h2') as HTMLElement | null;
      if (heading) {
        heading.tabIndex = -1;
        heading.focus({ preventScroll: true });
      }
    }
    return inner;
  }

  const prevOpener = sheetOpener && document.body.contains(sheetOpener) ? sheetOpener : null;
  const active = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  const nextOpener = existing && existing.contains(active) ? prevOpener : active;
  closeSheet(true);
  sheetOpener = nextOpener;

  const dlg = document.createElement('dialog');
  dlg.id = 'sgDialog';
  dlg.className = 'scrim';
  dlg.setAttribute('aria-label', label);
  dlg.innerHTML = `<div class="sheet entering"><div class="grab" data-grab></div>${html}</div>`;
  const sheetEl = dlg.querySelector('.sheet') as HTMLElement;
  const finishEnter = () => sheetEl.classList.remove('entering');
  sheetEl.addEventListener('animationend', finishEnter, { once: true });
  window.setTimeout(finishEnter, 320);

  // Safari fallback: closedby is not supported in all WebKit releases
  dlg.addEventListener('click', (e) => {
    if (e.target === dlg) closeSheet();
  });
  dlg.addEventListener('cancel', (e) => {
    e.preventDefault();
    closeSheet();
  });

  document.body.appendChild(dlg);
  if (typeof dlg.showModal === 'function') {
    dlg.showModal();
  } else {
    dlg.setAttribute('open', '');
  }
  wireDrag(dlg);

  const heading = dlg.querySelector('h2') as HTMLElement | null;
  if (heading) {
    heading.tabIndex = -1;
    heading.focus({ preventScroll: true });
  }
  return dlg.querySelector('.sheet') as HTMLElement;
}
