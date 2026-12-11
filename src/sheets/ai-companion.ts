/** Optional AI study companion: presents requests, caches bounded results, and sends only the selected study context. */
import { escHtml, getWorkerBase } from '../data/client';
import type { AppStore } from '../state/store';
import type { AiMode, Doc } from '../types/catalogue';
import { openSheet, closeSheet } from '../ui/dialog';
import { icon } from '../ui/icons';
import { showSnack } from '../ui/shell';

const LOCAL_CACHE_PREFIX = 'sgou_ai_cache_v3_';

const MODE_LABELS: Record<AiMode, string> = {
  malayalam: 'Malayalam',
  english: 'Simple English',
  questions: 'Exam Q&A',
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
  return getWorkerBase();
}

/** Safely format plain Markdown from Gemini/Worker response into clean HTML. */
function renderAiMarkup(raw: string): string {
  const lines = raw.replace(/\r\n/g, '\n').split('\n');
  let html = '';
  let inList = false;
  const inline = (s: string) =>
    escHtml(s)
      .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
      .replace(/`([^`]+)`/g, '<code class="mono">$1</code>');

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) {
      if (inList) { html += '</ul>'; inList = false; }
      continue;
    }
    if (/^#{1,4}\s+/.test(line)) {
      if (inList) { html += '</ul>'; inList = false; }
      html += `<p style="font-weight:700;margin-top:8px">${inline(line.replace(/^#{1,4}\s+/, ''))}</p>`;
    } else if (/^[-*]\s+/.test(line)) {
      if (!inList) { html += '<ul>'; inList = true; }
      html += `<li>${inline(line.replace(/^[-*]\s+/, ''))}</li>`;
    } else {
      if (inList) { html += '</ul>'; inList = false; }
      html += `<p>${inline(line)}</p>`;
    }
  }
  if (inList) html += '</ul>';
  return html || `<p>${escHtml(raw)}</p>`;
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
      ? `<button class="circle-btn" id="aiDockClose" aria-label="Close study companion">${icon('x', 's')}</button>`
      : '';

    const bodyHtml = `
      <div class="${dockEl ? 'ai-dock-body' : 'ai-sheet-body'}">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px">
          <b style="font-family:var(--sg-serif);font-size:19px;font-weight:400">Study Companion</b>
          <span style="display:flex;align-items:center;gap:6px">
            <span class="badge ok">${supporter?.passkey ? 'Study Pass' : `${q.remaining}/${q.limit} free`}</span>
            ${headerAction}
          </span>
        </div>
        <p class="sub" style="margin:6px 0 10px">${selectedText ? `Excerpt: \u201c${escHtml(selectedText.slice(0, 80))}${selectedText.length > 80 ? '\u2026' : ''}\u201d` : `${escHtml(doc.name)} \u00b7 Page ${page}`}</p>
        <div class="pills" role="group" aria-label="Study companion modes">
          ${(Object.keys(MODE_LABELS) as AiMode[]).map((m) => `<button class="fc" data-aim="${m}" aria-pressed="${mode === m}">${MODE_LABELS[m]}</button>`).join('')}
        </div>
        <div style="margin-top:12px">
        ${
          !hasAccess && !answer && !busy
            ? `<div class="card">
                 <b>Daily free limit reached</b>
                 <p class="sub" style="margin:4px 0 12px">Unlock 30-day Study Pass via UPI or upload receipt.</p>
                 <button class="btn block" id="aiUnlockBtn">Unlock Study Pass \u00b7 \u20b925</button>
                 <label class="btn out block" style="margin-top:8px" for="aiRcp">Verify Payment Screenshot</label>
                 <input id="aiRcp" type="file" accept="image/*" hidden>
                 <p class="sub" id="aiRcn" style="font-size:12px;margin-top:8px"></p>
                 <details class="dl-opts" style="margin-top:10px">
                   <summary>Already have a Study Passkey?</summary>
                   <div style="display:flex;gap:8px;margin-top:8px">
                     <input id="aiPassInp" class="field mono" placeholder="SGOU-XXXX" style="text-transform:uppercase">
                     <button class="btn sm" id="aiPassGo">Restore</button>
                   </div>
                 </details>
               </div>`
            : busy
              ? '<div class="shim"></div><div class="shim" style="width:85%"></div><div class="shim" style="width:60%"></div>'
              : errorMsg
                ? `<div class="warn-box">${icon('warn', 's')}<span>${escHtml(errorMsg)}</span></div><button class="btn tonal block" style="margin-top:10px" id="aiAskBtn">Try again</button>`
                : answer
                  ? `<div class="ai-out" lang="${mode === 'malayalam' ? 'ml' : 'en'}">${renderAiMarkup(answer)}</div>${hasAccess ? '<button class="btn out sm block" style="margin-top:10px" id="aiAskBtn">Regenerate</button>' : ''}`
                  : `<button class="btn block" id="aiAskBtn">${icon('spark', 's')}Explain ${selectedText ? 'Excerpt' : `Page ${page}`}</button>`
        }
        </div>
      </div>`;

    let host: HTMLElement;
    if (dockEl) {
      dockEl.hidden = false;
      dockEl.innerHTML = bodyHtml;
      host = dockEl;
      host.querySelector('#aiDockClose')?.addEventListener('click', () => {
        dockEl.hidden = true;
      });
    } else {
      host = openSheet(bodyHtml, keepSheet, 'Study Companion');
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

    host.querySelector('#aiPassGo')?.addEventListener('click', async () => {
      const code = (host.querySelector('#aiPassInp') as HTMLInputElement | null)?.value.trim().toUpperCase();
      const msgEl = host.querySelector('#aiRcn');
      if (!code || !msgEl) return;
      msgEl.textContent = 'Checking Passkey\u2026';
      try {
        const resp = await fetch(`${apiBase()}/api/support/restore-passkey`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ passkey: code })
        });
        const data = (await resp.json().catch(() => ({}))) as { success?: boolean; plan_type?: string; error?: string };
        if (resp.ok && data.success) {
          store.setSupporterPlan({ tier: data.plan_type || 'pass', passkey: code });
          showSnack('Study Pass restored');
          renderIntoTarget(true);
        } else {
          msgEl.textContent = data.error || 'Passkey not found or expired.';
        }
      } catch {
        msgEl.textContent = 'Unable to reach verification server.';
      }
    });

    host.querySelector('#aiRcp')?.addEventListener('change', async (e) => {
      const file = (e.target as HTMLInputElement).files?.[0];
      const msgEl = host.querySelector('#aiRcn');
      if (!file || !msgEl) return;
      try {
        const { base64, kb } = await compressScreenshotToBase64(file);
        msgEl.textContent = `Compressed (${kb} KB). Verifying\u2026`;
        const resp = await fetch(`${apiBase()}/api/support/verify-screenshot`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            screenshot_base64: base64,
            user_id: `user_${navigator.userAgent.slice(0, 15)}`
          })
        });
        const data = (await resp.json().catch(() => ({}))) as {
          success?: boolean;
          verified?: boolean;
          passkey?: string;
          plan_type?: string;
          error?: string;
          message?: string;
        };
        if (resp.ok && (data.success || data.verified) && data.passkey) {
          store.setSupporterPlan({ tier: data.plan_type || 'pass', passkey: data.passkey });
          showSnack(`Study Pass unlocked (${data.passkey})`);
          renderIntoTarget(true);
        } else {
          msgEl.textContent = data.error || data.message || 'Verification failed or screenshot unclear.';
        }
      } catch {
        msgEl.textContent = 'Could not verify screenshot right now.';
      }
    });

    host.querySelector('#aiAskBtn')?.addEventListener('click', async () => {
      const curQuota = store.getAiQuota();
      const sup = store.getSupporterPlan();
      if (!sup?.passkey && curQuota.remaining <= 0) {
        renderIntoTarget(true);
        return;
      }

      const cacheKey = await computeAiCacheKey(doc.code || doc.name, page, mode);

      // Tier 1 local cache (Zero-token burn unless regenerating on excerpt)
      if (!selectedText && !answer) {
        try {
          const cachedLocal = localStorage.getItem(`${LOCAL_CACHE_PREFIX}${cacheKey}`);
          if (cachedLocal) {
            answer = cachedLocal;
            if (!sup?.passkey) store.incrementAiQuota();
            renderIntoTarget(true);
            return;
          }
        } catch {
          // ignore localStorage read errors
        }
      }

      busy = true;
      errorMsg = '';
      answer = '';
      renderIntoTarget(true);

      try {
        if (!selectedText) {
          const cachedResp = await fetch(`${apiBase()}/api/ai-tutor?key=${encodeURIComponent(cacheKey)}`).catch(() => null);
          if (cachedResp && cachedResp.ok) {
            const cachedData = (await cachedResp.json().catch(() => ({}))) as {
              hit?: boolean;
              content_markdown?: string;
              explanation?: string;
              answer?: string;
            };
            const text = cachedData.content_markdown || cachedData.explanation || cachedData.answer;
            if (text) {
              answer = text;
              try { localStorage.setItem(`${LOCAL_CACHE_PREFIX}${cacheKey}`, text); } catch {}
              if (!sup?.passkey) store.incrementAiQuota();
              busy = false;
              renderIntoTarget(true);
              return;
            }
          }
        }

        const controller = new AbortController();
        const timer = window.setTimeout(() => controller.abort(), 22000);
        const genResp = await fetch(`${apiBase()}/api/ai-tutor/generate`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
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
        window.clearTimeout(timer);

        const genData = (await genResp.json().catch(() => ({}))) as {
          content_markdown?: string;
          explanation?: string;
          answer?: string;
          error?: string;
        };
        if (!genResp.ok) {
          throw new Error(genData.error || `AI service returned ${genResp.status}`);
        }
        const finalText = genData.content_markdown || genData.explanation || genData.answer || '';
        if (!finalText) {
          throw new Error('No explanation returned for this page.');
        }
        answer = finalText;
        if (!selectedText) {
          try { localStorage.setItem(`${LOCAL_CACHE_PREFIX}${cacheKey}`, finalText); } catch {}
        }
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
