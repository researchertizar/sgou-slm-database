import { escHtml, LEVEL_INFO } from '../data/client';
import type { CatalogueIndex, Level } from '../types/catalogue';
import { icon } from '../ui/icons';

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
      <div class="logo">SG</div>
      <h1 style="font-size:2rem;line-height:1.15;margin:20px 0 8px;font-weight:700">Study material for SGOU students</h1>
      <p class="sub" style="max-width:36ch">Textbooks and previous question papers. Free and offline-ready. Tell us what you study and we set it up.</p>
      <h2 style="margin:26px 0 0;font-size:.95rem">What are you studying?</h2>
      <div role="radiogroup" aria-label="Degree">
        ${levels
          .map((lv) => {
            const count = index.programmes.filter((p) => p.l === lv).length;
            return `<button class="opt tap" role="radio" aria-checked="${ob.lv === lv}" data-ob-lv="${lv}"><b>${LEVEL_INFO[lv].label}</b><span class="bd"><span style="font-weight:600">${LEVEL_INFO[lv].group}</span><br><span class="sub">${count} programmes</span></span><span class="rad"></span></button>`;
          })
          .join('')}
      </div>
      <div style="flex:1"></div>
      <button class="btn block" style="margin-top:24px" data-act="obnext"${ob.lv ? '' : ' disabled'}>Continue</button>
      <button class="txt" style="margin:8px auto 0" data-act="obskip">Skip and browse everything</button>`;
  } else if (ob.step === 2) {
    const lv = ob.lv as Level;
    body = `
      <button class="ib" style="margin-left:-10px" data-act="obback" aria-label="Back">${icon('back')}</button>
      <h1 style="font-size:1.7rem;margin:4px 0 4px;font-weight:700">Pick your programme</h1>
      <p class="sub">${LEVEL_INFO[lv].desc}</p>
      <div role="radiogroup" aria-label="Programme" style="margin-top:8px">
        ${index.programmes
          .filter((p) => p.l === lv)
          .map(
            (p) =>
              `<button class="opt tap" style="margin-top:8px;padding:14px 16px" role="radio" aria-checked="${ob.pi === p.index}" data-ob-pi="${p.index}"><span class="bd"><span style="font-weight:600">${escHtml(p.s)}</span><br><span class="sub">${p.courses.length} subjects</span></span><span class="rad"></span></button>`
          )
          .join('')}
      </div>
      <div style="height:90px"></div>
      <div class="actbar" style="margin-top:auto"><button class="btn block" data-act="obnext"${ob.pi != null ? '' : ' disabled'}>Continue</button></div>`;
  } else {
    const prog = index.programmes[ob.pi ?? 0]!;
    body = `
      <button class="ib" style="margin-left:-10px" data-act="obback" aria-label="Back">${icon('back')}</button>
      <h1 style="font-size:1.7rem;margin:4px 0 4px;font-weight:700">Which semester?</h1>
      <p class="sub">${escHtml(prog.s)}. You can change this any time.</p>
      <div role="radiogroup" aria-label="Semester" style="display:grid;grid-template-columns:repeat(3,1fr);gap:12px;margin-top:20px">
        ${prog.semNums
          .map(
            (s) =>
              `<button class="opt tap" style="margin:0;justify-content:center;flex-direction:column;gap:2px;padding:20px 8px" role="radio" aria-checked="${ob.sem === s}" data-ob-sem="${s}"><b style="min-width:0;font-size:1.8rem">${s}</b><span class="sub" style="font-size:.78rem">${prog.courses.filter((c) => c.sem === s).length} subjects</span></button>`
          )
          .join('')}
      </div>
      <div style="flex:1"></div>
      <button class="btn block" style="margin-top:24px" data-act="obdone">Start studying</button>`;
  }

  return `<div class="px" style="min-height:100%;display:flex;flex-direction:column"><div class="ob" style="padding-top:22px;padding-bottom:24px;flex:1;display:flex;flex-direction:column">${body}</div></div>`;
}
