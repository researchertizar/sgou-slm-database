/** Optional first-use programme and semester selection; the app remains navigable when onboarding is skipped. */
import { escHtml, LEVEL_INFO } from '../data/client';
import type { CatalogueIndex, Level } from '../types/catalogue';
import { brandMarkSvg, icon } from '../ui/icons';

export interface OnboardingState {
  step: 1 | 2 | 3;
  lv: Level | '';
  pi: number | null;
  sem: number;
}

export function renderOnboarding(index: CatalogueIndex, ob: OnboardingState): string {
  let body = '';
  if (ob.step === 1) {
    const levels: Level[] = ['FYUG', 'UG', 'PG'];
    body = `
      <div class="ob-head-row">
        <div class="logo">${brandMarkSvg()}</div>
        <span class="ob-step">Step 1 of 3</span>
      </div>
      <h1 class="ob-h1">Study material for SGOU students</h1>
      <p class="ob-sub">Textbooks and previous question papers. Free and offline-ready. Tell us what you study and we set it up.</p>
      <h2 class="ob-label">What are you studying?</h2>
      <div role="radiogroup" aria-label="Degree">
        ${levels
          .map((lv) => {
            const count = index.programmes.filter((p) => p.l === lv).length;
            return `<button class="opt tap" role="radio" aria-checked="${ob.lv === lv}" data-ob-lv="${lv}"><b>${LEVEL_INFO[lv].label}</b><span class="bd"><span class="bd-title">${LEVEL_INFO[lv].group}</span><span class="sub">${count} programmes</span></span><span class="rad"></span></button>`;
          })
          .join('')}
      </div>
      <div style="margin-top:20px;display:grid;gap:8px">
        <button class="btn block" data-act="obnext"${ob.lv ? '' : ' disabled'}>Continue</button>
        <button class="txt" style="margin:0 auto" data-act="obskip">Skip and browse everything</button>
      </div>`;
  } else if (ob.step === 2) {
    const lv = ob.lv as Level;
    body = `
      <div class="ob-head-row">
        <button class="ib" data-act="obback" aria-label="Back">${icon('back')}</button>
        <span class="ob-step">Step 2 of 3</span>
      </div>
      <h1 class="ob-h1">Pick your programme</h1>
      <p class="ob-sub">${LEVEL_INFO[lv].desc}</p>
      <div class="ob-grid" role="radiogroup" aria-label="Programme">
        ${index.programmes
          .filter((p) => p.l === lv)
          .map(
            (p) =>
              `<button class="opt tap" role="radio" aria-checked="${ob.pi === p.index}" data-ob-pi="${p.index}"><span class="bd"><span class="bd-title">${escHtml(p.s)}</span><span class="sub">${p.courses.length} subjects</span></span><span class="rad"></span></button>`
          )
          .join('')}
      </div>
      <div class="actbar"><button class="btn block" data-act="obnext"${ob.pi != null ? '' : ' disabled'}>Continue</button></div>`;
  } else {
    const prog = index.programmes[ob.pi ?? 0]!;
    body = `
      <div class="ob-head-row">
        <button class="ib" data-act="obback" aria-label="Back">${icon('back')}</button>
        <span class="ob-step">Step 3 of 3</span>
      </div>
      <h1 class="ob-h1">Which semester?</h1>
      <p class="ob-sub">${escHtml(prog.s)}. You can change this any time.</p>
      <div class="ob-sem-grid" role="radiogroup" aria-label="Semester">
        ${prog.semNums
          .map(
            (s) =>
              `<button class="opt tap" style="justify-content:center;flex-direction:column;gap:3px;padding:18px 8px" role="radio" aria-checked="${ob.sem === s}" data-ob-sem="${s}"><b style="min-width:0;font-size:1.75rem">${s}</b><span class="sub" style="font-size:.78rem">${prog.courses.filter((c) => c.sem === s).length} subjects</span></button>`
          )
          .join('')}
      </div>
      <button class="btn block" style="margin-top:22px" data-act="obdone">Start studying</button>`;
  }

  return `<div class="px ob-wrap"><div class="ob">${body}</div></div>`;
}
