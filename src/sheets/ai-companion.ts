import { escHtml } from '../data/client';
import type { AppStore } from '../state/store';
import type { AiMode, Doc } from '../types/catalogue';
import { openSheet, closeSheet } from '../ui/dialog';
import { icon } from '../ui/icons';
import { showSnack } from '../ui/shell';

const MODE_LABELS: Record<AiMode, string> = {
  malayalam: 'Explain in Malayalam',
  english: 'Simple English',
  questions: 'Exam Questions',
  revision: 'Revision'
};

export async function computeAiCacheKey(courseCode: string, pageNum: number, mode: AiMode): Promise<string> {
  const input = `${courseCode || 'DOC'}:p${pageNum}:${mode}`;
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const bytes = new TextEncoder().encode(input);
    const digest = await crypto.subtle.digest('SHA-256', bytes);
    return Array.from(new Uint8Array(digest))
      .slice(0, 12)
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return `fnv-${(h >>> 0).toString(16)}`;
}

function apiBase(): string {
  const proxy = (window as unknown as { SGOU_CONFIG?: { PDF_PROXY_URL?: string } }).SGOU_CONFIG?.PDF_PROXY_URL;
  return location.hostname === 'localhost' || location.hostname === '127.0.0.1' ? '' : (proxy ?? '').replace(/\/+$/, '');
}

function renderAiMarkup(text: string): string {
  return text
    .split(/\n{2,}/)
    .map((p) => `<p>${escHtml(p.trim()).replace(/\n/g, '<br>')}</p>`)
    .join('');
}

async function compressScreenshotToBase64(file: File): Promise<{ base64: string; kb: number }> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = () => reject(new Error('Could not read image'));
      i.src = url;
    });
    const maxDim = 720;
    const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(img.width * scale);
    canvas.height = Math.round(img.height * scale);
    const ctx = canvas.getContext('2d');
    ctx?.drawImage(img, 0, 0, canvas.width, canvas.height);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.65);
    const base64 = dataUrl.split(',')[1] ?? '';
    return { base64, kb: Math.round((base64.length * 0.75) / 1024) };
  } finally {
    URL.revokeObjectURL(url);
  }
}

export interface AiCompanionParams {
  store: AppStore;
  doc: Doc;
  page: number;
  selectedText: string;
  pageText: string;
  dockEl: HTMLElement | null;
  onUnlockSupport: () => void;
}

export function openAiCompanion(params: AiCompanionParams): void {
  const { store, doc, page, selectedText, pageText, dockEl, onUnlockSupport } = params;
  let mode: AiMode = store.getAiMode();
  let busy = false;
  let answer = '';
  let errorMsg = '';

  const renderIntoTarget = (keepSheet: boolean) => {
    const q = store.getAiQuota();
    const supporter = store.getSupporterPlan();
    const hasAccess = Boolean(supporter?.passkey) || q.remaining > 0;
    const contextSnippet = selectedText || pageText;

    const headerAction = dockEl
      ? `<button class="ib" id="aiDockClose" aria-label="Close study companion">${icon('x')}</button>`
      : '';

    const html = `
      <div style="display:flex;justify-content:space-between;align-items:center;gap:8px">
        <h2 style="margin:0;font-size:1.2rem">Study companion</h2>
        <span style="display:flex;align-items:center;gap:6px">
          <span class="chip ok" style="margin:0">${supporter?.passkey ? 'Study Pass' : `${q.remaining} of ${q.limit} free today`}</span>
          ${headerAction}
        </span>
      </div>
      <p class="sub" style="margin:6px 0">${selectedText ? `Selected: \u201c${escHtml(selectedText.slice(0, 90))}${selectedText.length > 90 ? '\u2026' : ''}\u201d` : `${escHtml(doc.name)} \u00b7 page ${page}`}</p>
      <div class="pills" role="group" aria-label="Study companion modes">
        ${(Object.keys(MODE_LABELS) as AiMode[]).map((m) => `<button class="fc" data-aim="${m}" aria-pressed="${mode === m}">${MODE_LABELS[m]}</button>`).join('')}
      </div>
      ${
        !hasAccess && !answer && !busy
          ? `<div class="card" style="margin-top:10px">
               <b>You have used today\u2019s free questions</b>
               <p class="sub" style="margin:4px 0 12px">Unlock unlimited questions with a Study Pass (\u20b925), or come back tomorrow.</p>
               <button class="btn block" id="aiUnlockBtn">Unlock with Study Pass \u00b7 \u20b925</button>
               <label class="btn out block" style="margin-top:8px" for="aiRcp">Upload payment screenshot</label>
               <input id="aiRcp" type="file" accept="image/*" hidden>
               <p class="sub" id="aiRcn" style="font-size:.8rem;margin-top:8px"></p>
             </div>`
          : busy
            ? '<div class="shim"></div><div class="shim" style="width:85%"></div><div class="shim" style="width:60%"></div>'
            : errorMsg
              ? `<div class="warn-box">${icon('warn')}<span>${escHtml(errorMsg)}</span></div><button class="btn tonal block" style="margin-top:10px" id="aiAskBtn">Try again</button>`
              : answer
                ? `<div class="ai-out" lang="${mode === 'malayalam' ? 'ml' : 'en'}">${renderAiMarkup(answer)}</div>${hasAccess ? '<button class="btn tonal block" style="margin-top:10px" id="aiAskBtn">Explain again</button>' : ''}`
                : `<div class="empty" style="padding:20px 8px 10px">${icon('spark')}<b>Pick a mode, then ask</b>Explains this page or selected text using SGOU\u2019s syllabus context.</div><button class="btn block" id="aiAskBtn">${icon('spark')}Explain this ${selectedText ? 'text' : 'page'}</button>`
      }`;

    let host: HTMLElement;
    if (dockEl) {
      dockEl.hidden = false;
      dockEl.innerHTML = html;
      host = dockEl;
      host.querySelector('#aiDockClose')?.addEventListener('click', () => {
        dockEl.hidden = true;
      });
    } else {
      host = openSheet(html, keepSheet, 'Study companion');
    }

    host.querySelectorAll('[data-aim]').forEach((btn) => {
      btn.addEventListener('click', () => {
        mode = (btn as HTMLElement).dataset.aim as AiMode;
        store.setAiMode(mode);
        answer = '';
        errorMsg = '';
        renderIntoTarget(true);
      });
    });

    host.querySelector('#aiUnlockBtn')?.addEventListener('click', () => {
      if (!dockEl) closeSheet();
      onUnlockSupport();
    });

    host.querySelector('#aiRcp')?.addEventListener('change', async (e) => {
      const file = (e.target as HTMLInputElement).files?.[0];
      const msgEl = host.querySelector('#aiRcn');
      if (!file || !msgEl) return;
      try {
        const { base64, kb } = await compressScreenshotToBase64(file);
        msgEl.textContent = `Compressed to ${kb} KB. Verifying\u2026`;
        const resp = await fetch(`${apiBase()}/api/support/verify-screenshot`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            screenshot_base64: base64,
            user_id: `user_${navigator.userAgent.slice(0, 15)}`
          })
        });
        const data = (await resp.json().catch(() => ({}))) as { verified?: boolean; passkey?: string; message?: string };
        if (resp.ok && data.verified && data.passkey) {
          store.setSupporterPlan({ tier: 'pass', passkey: data.passkey });
          showSnack('Study Pass unlocked');
          renderIntoTarget(true);
        } else {
          msgEl.textContent = data.message || 'Verification pending or invalid screenshot.';
        }
      } catch {
        msgEl.textContent = 'Could not verify screenshot right now. Please try again.';
      }
    });

    host.querySelector('#aiAskBtn')?.addEventListener('click', async () => {
      const curQuota = store.getAiQuota();
      const sup = store.getSupporterPlan();
      if (!sup?.passkey && curQuota.remaining <= 0) {
        renderIntoTarget(true);
        return;
      }

      busy = true;
      errorMsg = '';
      answer = '';
      renderIntoTarget(true);

      try {
        const cacheKey = await computeAiCacheKey(doc.code || doc.name, page, mode);
        const cachedResp = await fetch(`${apiBase()}/api/ai-tutor?key=${encodeURIComponent(cacheKey)}`).catch(() => null);
        if (cachedResp && cachedResp.ok) {
          const cachedData = (await cachedResp.json().catch(() => ({}))) as { explanation?: string; answer?: string };
          const text = cachedData.explanation || cachedData.answer;
          if (text) {
            answer = text;
            if (!sup?.passkey) store.incrementAiQuota();
            busy = false;
            renderIntoTarget(true);
            return;
          }
        }

        const genResp = await fetch(`${apiBase()}/api/ai-tutor/generate`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            course_code: doc.code,
            course_title: doc.name,
            unit_number: doc.sem,
            page_number: page,
            cache_key: cacheKey,
            prompt_type: mode,
            unit_text: contextSnippet.slice(0, 4000),
            passkey: sup?.passkey ?? ''
          })
        });
        const genData = (await genResp.json().catch(() => ({}))) as { explanation?: string; answer?: string; error?: string };
        if (!genResp.ok) {
          throw new Error(genData.error || `AI service returned ${genResp.status}`);
        }
        answer = genData.explanation || genData.answer || 'No explanation returned for this page.';
        if (!sup?.passkey) store.incrementAiQuota();
      } catch (err) {
        errorMsg = err instanceof Error ? err.message : 'Unable to reach AI companion.';
      } finally {
        busy = false;
        renderIntoTarget(true);
      }
    });
  };

  renderIntoTarget(false);
}
