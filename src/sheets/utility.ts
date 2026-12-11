/** Reusable action sheets for documents, downloads, storage, installs, settings, updates, and onboarding guidance. */
import { escHtml, formatApa, LEVEL_INFO, safeFilename } from '../data/client';
import { downloadForOffline, removeOfflineDownload, type SaveFileHandle } from '../offline/downloads';
import type { UpdateCheckResult } from '../pwa/updates';
import type { AppStore } from '../state/store';
import { trackEvent } from '../telemetry/analytics';
import type { CatalogueIndex, Doc, ThemeMode } from '../types/catalogue';
import { closeSheet, openSheet } from '../ui/dialog';
import { icon } from '../ui/icons';
import { applyTheme, copyToClipboard, showSnack } from '../ui/shell';

function showFloatingProgressCard(params: {
  fname: string;
  pct: number;
  loadedText: string;
  onCancel: () => void;
}): void {
  let host = document.getElementById('dpHost');
  if (!host) {
    host = document.createElement('div');
    host.id = 'dpHost';
    document.body.appendChild(host);
  }
  host.innerHTML = `
    <div class="dp-card" role="status" aria-live="polite">
      <div class="dp-head">
        <div class="modal-ico" style="width:32px;height:32px">${icon('dl', 's')}</div>
        <div class="dp-titles">
          <b>${params.pct >= 100 ? 'Saved offline' : 'Downloading PDF\u2026'}</b>
          <small>${escHtml(params.fname)}.pdf</small>
        </div>
        <button class="circle-btn" id="dpCancelBtn" aria-label="Cancel download" style="width:28px;height:28px">${icon('x', 's')}</button>
      </div>
      <div class="dp-track"><i style="width:${params.pct}%"></i></div>
      <div class="dp-meta"><span>${escHtml(params.loadedText)}</span><span>${params.pct}%</span></div>
    </div>`;
  host.querySelector('#dpCancelBtn')?.addEventListener('click', params.onCancel);
}

function clearFloatingProgressCard(): void {
  const host = document.getElementById('dpHost');
  if (host) host.innerHTML = '';
}

export function openDocActionsSheet(params: {
  store: AppStore;
  doc: Doc;
  onDownload: () => void;
  onReport: () => void;
  isFullscreen?: boolean;
  onToggleFullscreen?: () => void;
  onOpenBook?: () => void;
}): void {
  const { store, doc, onDownload, onReport, isFullscreen, onToggleFullscreen, onOpenBook } = params;
  const isDl = store.getDownloads().some((d) => d.url === doc.url);
  const kindLabel = doc.kind === 'book' ? 'Textbook' : 'Question paper';

  const html = `
    <div class="modal-head">
      <div class="modal-head-l">
        <div class="modal-ico">${icon(doc.kind, 's')}</div>
        <div><h2>${escHtml(doc.name)}</h2><p>${escHtml(`${doc.code ? `${doc.code} \u00b7 ` : ''}${kindLabel}${doc.session ? ` \u00b7 ${doc.session}` : ''}`)}</p></div>
      </div>
      <div style="display:flex;align-items:center;gap:6px">
        <a class="circle-btn sm" href="${escHtml(doc.url)}" target="_blank" rel="noopener" aria-label="Open original link" title="Open original URL">${icon('web', 's')}</a>
        <button class="circle-btn" id="daClose" aria-label="Close">${icon('x', 's')}</button>
      </div>
    </div>
    <div style="display:grid;gap:8px">
      ${onOpenBook ? `<button class="prog-row" id="daOpenBook"><span class="prog-mono">${icon('book', 's')}</span><span class="prog-main"><span><b>Open Textbook</b><small>Jump to matching SLM textbook</small></span></span></button>` : ''}
      ${onToggleFullscreen ? `<button class="prog-row" id="daFull"><span class="prog-mono">${icon('full', 's')}</span><span class="prog-main"><span><b>${isFullscreen ? 'Exit Full Screen' : 'Full Screen'}</b><small>Hide toolbars while reading (F)</small></span></span></button>` : ''}
      <button class="prog-row" id="daDl"><span class="prog-mono">${icon(isDl ? 'ok' : 'dl', 's')}</span><span class="prog-main"><span><b>${isDl ? 'Manage Offline Copy' : 'Download PDF'}</b><small>Save offline in Library</small></span></span></button>
      <button class="prog-row" id="daShare"><span class="prog-mono">${icon('share', 's')}</span><span class="prog-main"><span><b>Share Link</b><small>Copy or send document URL</small></span></span></button>
      <button class="prog-row" id="daCite"><span class="prog-mono">${icon('quote', 's')}</span><span class="prog-main"><span><b>Copy Citation</b><small>APA reference format</small></span></span></button>
      <button class="prog-row" id="daReport"><span class="prog-mono" style="background:var(--sg-error-c);color:var(--sg-error)">${icon('flag', 's')}</span><span class="prog-main"><span><b>Report Problem</b><small>Wrong file or blank PDF</small></span></span></button>
    </div>`;

  const sh = openSheet(html, false, 'File actions');
  sh.querySelector('#daClose')?.addEventListener('click', () => closeSheet());
  sh.querySelector('#daOpenBook')?.addEventListener('click', () => {
    closeSheet();
    onOpenBook?.();
  });
  sh.querySelector('#daFull')?.addEventListener('click', () => {
    closeSheet();
    onToggleFullscreen?.();
  });
  sh.querySelector('#daDl')?.addEventListener('click', onDownload);
  sh.querySelector('#daShare')?.addEventListener('click', () => {
    if (navigator.share) {
      void navigator.share({ title: doc.name, url: doc.url }).catch(() => {});
    } else {
      void copyToClipboard(doc.url, 'Link copied');
    }
    closeSheet();
  });
  sh.querySelector('#daCite')?.addEventListener('click', () => {
    void copyToClipboard(formatApa(doc), 'Citation copied');
    closeSheet();
  });
  sh.querySelector('#daReport')?.addEventListener('click', onReport);
}

export function openDownloadSheet(params: {
  store: AppStore;
  doc: Doc;
  onOpenDoc: (spec: string) => void;
  onAfterChange: () => void;
  onSuccessfulDownload?: () => void;
  onSupportNudge: () => void;
}): void {
  const { store, doc, onOpenDoc, onAfterChange, onSuccessfulDownload, onSupportNudge } = params;
  const existing = store.getDownloads().find((d) => d.url === doc.url);

  if (existing) {
    const mb = (existing.sizeBytes / (1024 * 1024)).toFixed(1);
    const sh = openSheet(
      `<div class="modal-head">
         <div class="modal-head-l">
           <div class="modal-ico">${icon('ok', 's')}</div>
           <div><h2>Saved Offline</h2><p>${escHtml(existing.fname)}.pdf \u00b7 ${mb} MB</p></div>
         </div>
         <button class="circle-btn" id="dlDoneClose" aria-label="Close">${icon('x', 's')}</button>
       </div>
       <div style="display:grid;gap:8px">
         <button class="prog-row" id="dlRead"><span class="prog-mono">${icon('book', 's')}</span><span class="prog-main"><span><b>Open in Reader</b><small>Works completely offline</small></span></span></button>
         <button class="prog-row" id="dlDel"><span class="prog-mono" style="background:var(--sg-error-c);color:var(--sg-error)">${icon('trash', 's')}</span><span class="prog-main"><span><b>Delete Offline Copy</b><small>Free up ${mb} MB storage</small></span></span></button>
       </div>`,
      false,
      'Saved Offline'
    );
    sh.querySelector('#dlDoneClose')?.addEventListener('click', () => closeSheet());
    sh.querySelector('#dlRead')?.addEventListener('click', () => {
      closeSheet();
      onOpenDoc(existing.spec || doc.spec);
    });
    sh.querySelector('#dlDel')?.addEventListener('click', async () => {
      await removeOfflineDownload(store, doc.url);
      closeSheet();
      showSnack('Download deleted');
      onAfterChange();
    });
    return;
  }

  const sh = openSheet(
    `<div class="modal-head">
       <div class="modal-head-l">
         <div class="modal-ico">${icon('dl', 's')}</div>
         <div><h2>Download PDF</h2><p>Save offline in Library \u00b7 Also exports a copy</p></div>
       </div>
       <button class="circle-btn" id="dlModalClose" aria-label="Close">${icon('x', 's')}</button>
     </div>
     <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
       <span class="badge soft mono">${escHtml(doc.code || doc.lv)}</span>
       <span class="badge ${doc.kind === 'book' ? 'slm' : 'pyq'}">${doc.kind === 'book' ? 'SLM' : 'PYQ'}</span>
       <span style="font-size:13.5px;font-weight:700">${escHtml(doc.name)}</span>
     </div>
     <details class="dl-opts">
       <summary>Rename file or choose folder</summary>
       <label class="lb" for="fn">File Name <span>Editable before saving</span></label>
       <div class="fname-wrap">
         <input id="fn" value="${escHtml(doc.fname)}" maxlength="120" autocomplete="off">
         <span class="fname-ext">.pdf</span>
       </div>
       <div class="dest-banner">
         <div class="modal-ico">${icon('dl', 's')}</div>
         <div style="flex:1;min-width:0">
           <b style="display:block;font-size:12.5px">Destination</b>
           <small class="sub">Offline App Storage + Device Downloads</small>
         </div>
         <button class="text-link" id="dlWhere">Help</button>
       </div>
     </details>
     <div class="modal-foot">
       <button class="btn out" id="dlFolderBtn">Choose Folder</button>
       <button class="btn" id="dlGo" style="flex:1">${icon('dl', 's')}Download PDF</button>
     </div>`,
    false,
    'Download Course Material'
  );

  sh.querySelector('#dlModalClose')?.addEventListener('click', () => closeSheet());
  sh.querySelector('#dlWhere')?.addEventListener('click', () => openStorageHelpSheet());

  const runDownload = async (pickFolder = false) => {
    const fnInput = sh.querySelector('#fn') as HTMLInputElement | null;
    const fname = safeFilename(fnInput?.value || '') || doc.fname;
    let fileHandle: SaveFileHandle | null = null;
    if (pickFolder) {
      const picker = (window as unknown as {
        showSaveFilePicker?: (opts: Record<string, unknown>) => Promise<SaveFileHandle>;
      }).showSaveFilePicker;
      if (picker) {
        try {
          fileHandle = await picker({
            suggestedName: `${fname}.pdf`,
            types: [{ description: 'PDF Document', accept: { 'application/pdf': ['.pdf'] } }]
          });
        } catch (err) {
          if (err instanceof DOMException && err.name === 'AbortError') return;
          fileHandle = null;
        }
      } else {
        showSnack('Folder picker unsupported here — saving to Downloads');
      }
    }

    const abortCtrl = new AbortController();

    closeSheet();
    showFloatingProgressCard({
      fname,
      pct: 5,
      loadedText: 'Connecting\u2026',
      onCancel: () => {
        abortCtrl.abort();
        clearFloatingProgressCard();
        showSnack('Download cancelled');
      }
    });

    const dlStart = performance.now();
    try {
      const { sizeBytes, savedToPickedFile } = await downloadForOffline({
        doc,
        fname,
        store,
        signal: abortCtrl.signal,
        fileHandle,
        onProgress: (loaded, total) => {
          const mb = (loaded / (1024 * 1024)).toFixed(1);
          const pct = total > 0 ? Math.min(99, Math.round((loaded / total) * 100)) : 60;
          const loadedText = total > 0 ? `${mb} / ${(total / (1024 * 1024)).toFixed(1)} MB` : `${mb} MB`;
          showFloatingProgressCard({
            fname,
            pct,
            loadedText,
            onCancel: () => {
              abortCtrl.abort();
              clearFloatingProgressCard();
              showSnack('Download cancelled');
            }
          });
        }
      });

      const mb = (sizeBytes / (1024 * 1024)).toFixed(1);
      trackEvent('document_download', {
        spec: doc.spec,
        kind: doc.kind,
        prog: doc.prog,
        size_bytes: sizeBytes,
        duration_ms: Math.round(performance.now() - dlStart),
        ok: true
      });
      onSuccessfulDownload?.();
      showFloatingProgressCard({
        fname,
        pct: 100,
        loadedText: `${mb} MB saved`,
        onCancel: clearFloatingProgressCard
      });
      window.setTimeout(clearFloatingProgressCard, 1200);
      onAfterChange();
      showSnack(savedToPickedFile ? `${fname}.pdf saved to selected folder` : `${fname}.pdf saved offline`);

      if (store.canShowSupportNudge()) {
        store.markSupportNudgeShown();
        window.setTimeout(onSupportNudge, 550);
      }
    } catch (err) {
      clearFloatingProgressCard();
      if (abortCtrl.signal.aborted) return;
      const msg = err instanceof Error ? err.message : 'Download failed';
      trackEvent('document_download', { spec: doc.spec, kind: doc.kind, prog: doc.prog, ok: false, error: msg.slice(0, 100) });
      showSnack(msg);
    }
  };

  sh.querySelector('#dlGo')?.addEventListener('click', () => void runDownload(false));
  sh.querySelector('#dlFolderBtn')?.addEventListener('click', () => void runDownload(true));
}

export function openStorageHelpSheet(tab: 'ios' | 'and' | 'pc' = detectInstallPlatform(), keep = false): void {
  const tabs: Record<'ios' | 'and' | 'pc', [string, string]> = {
    ios: ['iPhone / iPad', 'Open the Files app \u2192 Browse \u2192 On My iPhone \u2192 Downloads. Saved copies also open offline in Library \u2192 Offline.'],
    and: ['Android', 'Open Files \u2192 Downloads. In-app offline copies remain available inside Library \u2192 Offline.'],
    pc: ['Windows / Mac', 'PDF exports go to your browser\u2019s Downloads folder (Ctrl+J / Cmd+Shift+J). Offline copies stay cached in Library.']
  };
  const sh = openSheet(
    `<div class="modal-head">
       <div class="modal-head-l"><div><h2>Where files are saved</h2><p>Offline storage &amp; browser downloads</p></div></div>
       <button class="circle-btn" id="stClose" aria-label="Close">${icon('x', 's')}</button>
     </div>
     <div class="chips" style="margin:6px 0 12px">${(Object.keys(tabs) as ('ios' | 'and' | 'pc')[]).map((k) => `<button class="fc" data-stab="${k}" aria-pressed="${k === tab}">${tabs[k][0]}</button>`).join('')}</div>
     <p style="line-height:1.55">${tabs[tab][1]}</p>
     <button class="btn tonal block" style="margin-top:14px" id="stDone">Got it</button>`,
    keep,
    'Where files are saved'
  );
  sh.querySelector('#stClose')?.addEventListener('click', () => closeSheet());
  sh.querySelectorAll('[data-stab]').forEach((b) => b.addEventListener('click', () => openStorageHelpSheet((b as HTMLElement).dataset.stab as 'ios' | 'and' | 'pc', true)));
  sh.querySelector('#stDone')?.addEventListener('click', () => closeSheet());
}

export function detectInstallPlatform(): 'ios' | 'and' | 'pc' {
  const ua = navigator.userAgent || '';
  if (/iPad|iPhone|iPod/i.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)) return 'ios';
  if (/Android/i.test(ua)) return 'and';
  return 'pc';
}

export function openInstallHelpSheet(tab: 'ios' | 'and' | 'pc' = detectInstallPlatform(), keep = false): void {
  const tabs: Record<'ios' | 'and' | 'pc', [string, string]> = {
    ios: ['iPhone / iPad', 'Tap Share in Safari, then choose Add to Home Screen.'],
    and: ['Android', 'Tap the browser menu (\u22ee), then choose Install app.'],
    pc: ['Windows / Mac', 'Click the Install icon in the browser address bar or browser menu (\u22ee).']
  };
  const sh = openSheet(
    `<div class="modal-head">
       <div class="modal-head-l"><div><h2>Install for offline study</h2><p>Home screen PWA experience</p></div></div>
       <button class="circle-btn" id="inClose" aria-label="Close">${icon('x', 's')}</button>
     </div>
     <div class="chips" style="margin:6px 0 12px">${(Object.keys(tabs) as ('ios' | 'and' | 'pc')[]).map((k) => `<button class="fc" data-itab="${k}" aria-pressed="${k === tab}">${tabs[k][0]}</button>`).join('')}</div>
     <p style="line-height:1.55">${tabs[tab][1]}</p>
     <button class="btn tonal block" style="margin-top:14px" id="inDone">Got it</button>`,
    keep,
    'Install for offline study'
  );
  sh.querySelector('#inClose')?.addEventListener('click', () => closeSheet());
  sh.querySelectorAll('[data-itab]').forEach((b) => b.addEventListener('click', () => openInstallHelpSheet((b as HTMLElement).dataset.itab as 'ios' | 'and' | 'pc', true)));
  sh.querySelector('#inDone')?.addEventListener('click', () => closeSheet());
}

export function openThemeSheet(store: AppStore): void {
  const cur = store.getTheme();
  const opts: [ThemeMode, string][] = [['system', 'Match device'], ['light', 'Light'], ['dark', 'Dark']];
  const sh = openSheet(
    `<div class="modal-head">
       <div class="modal-head-l"><div><h2>Appearance</h2><p>Choose your preferred theme</p></div></div>
       <button class="circle-btn" id="thClose" aria-label="Close">${icon('x', 's')}</button>
     </div>
     <div role="radiogroup">${opts.map(([id, label]) => `<button class="rope" role="radio" aria-checked="${cur === id}" data-th="${id}"><span class="rad"></span><span>${label}</span></button>`).join('')}</div>`,
    false,
    'Appearance'
  );
  sh.querySelector('#thClose')?.addEventListener('click', () => closeSheet());
  sh.querySelectorAll('[data-th]').forEach((b) =>
    b.addEventListener('click', () => {
      const m = (b as HTMLElement).dataset.th as ThemeMode;
      store.setTheme(m);
      applyTheme(m);
      closeSheet();
      showSnack('Appearance updated');
    })
  );
}

export function openShortcutsSheet(): void {
  const keys: [string, string][] = [
    ['/', 'Focus Search (also Ctrl/Cmd + K)'],
    ['Ctrl + F', 'Find word inside open PDF'],
    ['T', 'Switch Light / Dark theme'],
    ['D', 'Open Offline Library'],
    ['J / K', 'Next / Previous page in Reader'],
    ['F', 'Toggle Reader fullscreen'],
    ['+ / -', 'Zoom in / out in Reader'],
    ['?', 'Show Keyboard shortcuts'],
    ['Esc', 'Close overlay, search, fullscreen, or Reader']
  ];
  const sh = openSheet(
    `<div class="modal-head">
       <div class="modal-head-l"><div><h2>Keyboard Shortcuts</h2><p>Fast navigation on desktop</p></div></div>
       <button class="circle-btn" id="kClose" aria-label="Close">${icon('x', 's')}</button>
     </div>
     <div>${keys.map(([k, desc]) => `<div class="doc-row"><span class="badge soft mono" style="min-width:66px;justify-content:center">${k}</span><span class="sub" style="color:var(--sg-ink)">${desc}</span></div>`).join('')}</div>`,
    false,
    'Keyboard shortcuts'
  );
  sh.querySelector('#kClose')?.addEventListener('click', () => closeSheet());
}

export interface UpdatesSheetOptions {
  index: CatalogueIndex;
  version: string;
  checkUpdates: () => Promise<UpdateCheckResult>;
  onApplyUpdate: () => void;
  onRefreshCache: () => void | Promise<void>;
}

export function openUpdatesSheet(opts: UpdatesSheetOptions): void {
  const { index, version, checkUpdates, onApplyUpdate, onRefreshCache } = opts;
  const sh = openSheet(
    `<div class="modal-head">
       <div class="modal-head-l"><div><h2>App Updates</h2><p>Version ${escHtml(version)}</p></div></div>
       <button class="circle-btn" id="uClose" aria-label="Close">${icon('x', 's')}</button>
     </div>
     <div class="dest-banner" id="uBanner"><span id="uIco" style="color:var(--sg-primary)">${icon('sync', 's')}</span><span id="ut">Checking for updates\u2026</span></div>
     <p class="sub" style="margin-top:10px">${index.counts.programmes} programmes \u00b7 ${index.counts.books.toLocaleString()} textbooks \u00b7 ${index.counts.papers.toLocaleString()} papers.</p>
     <button class="btn out block" style="margin-top:12px" id="uForce">Refresh App Cache</button>`,
    false,
    'Updates'
  );
  sh.querySelector('#uClose')?.addEventListener('click', () => closeSheet());

  const ut = sh.querySelector('#ut');
  const uIco = sh.querySelector<HTMLElement>('#uIco');
  const forceBtn = sh.querySelector<HTMLButtonElement>('#uForce');
  let mode: 'cache' | 'apply' = 'cache';

  forceBtn?.addEventListener('click', () => {
    if (!forceBtn) return;
    forceBtn.disabled = true;
    forceBtn.textContent = mode === 'apply' ? 'Updating\u2026' : 'Refreshing\u2026';
    if (mode === 'apply') {
      onApplyUpdate();
    } else {
      void onRefreshCache();
    }
  });

  void checkUpdates().then((res) => {
    if (!sh.isConnected) return;
    if (ut) ut.textContent = res.message;
    if (res.status === 'available') {
      mode = 'apply';
      if (uIco) {
        uIco.style.color = 'var(--sg-ok)';
        uIco.innerHTML = icon('ok', 's');
      }
      if (forceBtn) {
        forceBtn.className = 'btn primary block';
        forceBtn.textContent = 'Update & Restart Now';
      }
    } else if (res.status === 'error' && uIco) {
      uIco.style.color = 'var(--sg-error)';
      uIco.innerHTML = icon('warn', 's');
    }
  });
}

export function openSwitchProgrammeSheet(params: {
  index: CatalogueIndex;
  store: AppStore;
  onSelectMine: (pi: number) => void;
  onBrowse: () => void;
}): void {
  const { index, store, onSelectMine, onBrowse } = params;
  const mine = store.getMine();
  const list = store.getStars().slice();
  if (mine != null && !list.includes(mine)) list.unshift(mine);

  const sh = openSheet(
    `<div class="modal-head">
       <div class="modal-head-l"><div><h2>Switch Programme</h2><p>Quick switch between starred programmes</p></div></div>
       <button class="circle-btn" id="swClose" aria-label="Close">${icon('x', 's')}</button>
     </div>
     <div role="radiogroup">${list.map((pi) => {
       const p = index.programmes[pi];
       if (!p) return '';
       return `<button class="rope" role="radio" aria-checked="${mine === pi}" data-setmine="${pi}"><span class="rad"></span><span style="flex:1"><b>${escHtml(p.s)}</b> <span class="sub">${LEVEL_INFO[p.l].label}</span></span></button>`;
     }).join('')}</div>
     <div class="modal-foot">
       <button class="btn tonal block" id="swBrowse">Browse All Programmes</button>
     </div>`,
    false,
    'Pinned Programme'
  );
  sh.querySelector('#swClose')?.addEventListener('click', () => closeSheet());
  sh.querySelectorAll('[data-setmine]').forEach((b) =>
    b.addEventListener('click', () => {
      const pi = Number((b as HTMLElement).dataset.setmine);
      closeSheet();
      onSelectMine(pi);
    })
  );
  sh.querySelector('#swBrowse')?.addEventListener('click', () => {
    closeSheet();
    onBrowse();
  });
}

export function openQuickGuideSheet(step = 1, onDone?: () => void): void {
  const slides: Array<{ title: string; body: string }> = [
    {
      title: '1. Pin your programme & semester',
      body: 'Choose your degree and active semester once so Home focuses on the subjects and latest PYQs you are studying right now.'
    },
    {
      title: '2. Read, bookmark & save offline',
      body: 'Open any textbook or paper to jump chapters via Contents, bookmark exam pages, highlight quotes offline, or download an entire semester pack.'
    },
    {
      title: '3. Exam-Time Mode & WhatsApp share',
      body: 'Toggle Exam Mode before exams to see only current-semester books + recent papers, and share any subject directly via course link.'
    }
  ];
  const cur = slides[Math.max(0, Math.min(slides.length - 1, step - 1))]!;
  const sh = openSheet(
    `<div class="modal-head">
       <div class="modal-head-l"><div><h2>How to use SGOU Scholar</h2><p>Quick student tour (${step} of ${slides.length})</p></div></div>
       <button class="circle-btn" id="gdClose" aria-label="Close">${icon('x', 's')}</button>
     </div>
     <div style="padding:10px 0 14px">
       <h3 style="margin:0 0 6px;font-size:15.5px">${cur.title}</h3>
       <p class="sub" style="line-height:1.55;margin:0">${cur.body}</p>
     </div>
     <div class="modal-foot">
       ${step > 1 ? '<button class="btn out sm" id="gdPrev">Back</button>' : '<span></span>'}
       ${step < slides.length ? '<button class="btn sm" id="gdNext">Next</button>' : '<button class="btn sm" id="gdDone">Start studying</button>'}
     </div>`,
    step > 1,
    'How to use SGOU Scholar'
  );
  sh.querySelector('#gdClose')?.addEventListener('click', () => {
    closeSheet();
    onDone?.();
  });
  sh.querySelector('#gdPrev')?.addEventListener('click', () => openQuickGuideSheet(step - 1, onDone));
  sh.querySelector('#gdNext')?.addEventListener('click', () => openQuickGuideSheet(step + 1, onDone));
  sh.querySelector('#gdDone')?.addEventListener('click', () => {
    closeSheet();
    onDone?.();
  });
}

export function openLanguageSheet(store: AppStore, onChanged: () => void): void {
  const cur = store.getLang();
  const opts: ['en' | 'ml', string][] = [
    ['en', 'English'],
    ['ml', 'Malayalam UI Labels (\u0d2e\u0d32\u0d2f\u0d3e\u0d33\u0d02)']
  ];
  const sh = openSheet(
    `<div class="modal-head">
       <div class="modal-head-l"><div><h2>Interface Language</h2><p>Navigation &amp; study action labels</p></div></div>
       <button class="circle-btn" id="lgClose" aria-label="Close">${icon('x', 's')}</button>
     </div>
     <div role="radiogroup">${opts.map(([id, label]) => `<button class="rope" role="radio" aria-checked="${cur === id}" data-lang="${id}"><span class="rad"></span><span>${label}</span></button>`).join('')}</div>`,
    false,
    'Language'
  );
  sh.querySelector('#lgClose')?.addEventListener('click', () => closeSheet());
  sh.querySelectorAll('[data-lang]').forEach((b) =>
    b.addEventListener('click', () => {
      const next = ((b as HTMLElement).dataset.lang === 'ml' ? 'ml' : 'en') as 'en' | 'ml';
      store.setLang(next);
      document.documentElement.lang = next === 'ml' ? 'ml' : 'en';
      closeSheet();
      onChanged();
      showSnack(next === 'ml' ? 'Malayalam labels enabled' : 'English labels enabled');
    })
  );
}
