import { escHtml, formatApa, formatMla, LEVEL_INFO, safeFilename } from '../data/client';
import { downloadForOffline, removeOfflineDownload } from '../offline/downloads';
import type { AppStore } from '../state/store';
import type { CatalogueIndex, Doc, ThemeMode } from '../types/catalogue';
import { closeSheet, openSheet } from '../ui/dialog';
import { icon } from '../ui/icons';
import { applyTheme, copyToClipboard, showSnack } from '../ui/shell';

export function openDocActionsSheet(params: {
  store: AppStore;
  doc: Doc;
  onDownload: () => void;
  onReport: () => void;
}): void {
  const { store, doc, onDownload, onReport } = params;
  const isDl = store.getDownloads().some((d) => d.url === doc.url);
  const kindLabel = doc.kind === 'book' ? 'Textbook' : 'Question paper';

  const html = `
    <h2>${escHtml(doc.name)}</h2>
    <p class="sub">${escHtml(`${kindLabel}${doc.session ? ` \u00b7 ${doc.session}` : ''}${doc.kind === 'paper' ? ` \u00b7 ${doc.sub}` : ''}`)}</p>
    <p class="sub" style="font-size:.8rem;margin:2px 0 8px">${escHtml(`${doc.code ? `${doc.code} \u00b7 ` : ''}${doc.prog} \u00b7 ${LEVEL_INFO[doc.lv].label} \u00b7 Semester ${doc.sem}`)}</p>
    <button class="li tap" id="daDl"><span class="lead">${icon('dl')}</span><span class="bd"><span class="t">${isDl ? 'Downloaded. Manage' : 'Download'}</span><span class="s">Save for offline study</span></span></button>
    <a class="li tap" href="${escHtml(doc.url)}" target="_blank" rel="noopener"><span class="lead">${icon('web')}</span><span class="bd"><span class="t">Open PDF in browser</span></span></a>
    <button class="li tap" id="daShare"><span class="lead">${icon('share')}</span><span class="bd"><span class="t">Share link</span><span class="s">Copy or share this file</span></span></button>
    <button class="li tap" id="daApa"><span class="lead">${icon('quote')}</span><span class="bd"><span class="t">Copy citation (APA)</span><span class="s" style="overflow-wrap:anywhere">${escHtml(formatApa(doc))}</span></span></button>
    <button class="li tap" id="daMla"><span class="lead">${icon('quote')}</span><span class="bd"><span class="t">Copy citation (MLA)</span><span class="s" style="overflow-wrap:anywhere">${escHtml(formatMla(doc))}</span></span></button>
    <button class="li tap" id="daReport"><span class="lead">${icon('flag')}</span><span class="bd"><span class="t">Report a problem</span><span class="s">Wrong file, blank PDF, wrong date</span></span></button>`;

  const sh = openSheet(html, false, 'File actions');
  sh.querySelector('#daDl')?.addEventListener('click', onDownload);
  sh.querySelector('#daShare')?.addEventListener('click', () => {
    if (navigator.share) {
      void navigator.share({ title: doc.name, url: doc.url }).catch(() => {});
    } else {
      void copyToClipboard(doc.url, 'Link copied');
    }
    closeSheet();
  });
  sh.querySelector('#daApa')?.addEventListener('click', () => {
    void copyToClipboard(formatApa(doc), 'APA citation copied');
    closeSheet();
  });
  sh.querySelector('#daMla')?.addEventListener('click', () => {
    void copyToClipboard(formatMla(doc), 'MLA citation copied');
    closeSheet();
  });
  sh.querySelector('#daReport')?.addEventListener('click', onReport);
}

export function openDownloadSheet(params: {
  store: AppStore;
  doc: Doc;
  onOpenDoc: (spec: string) => void;
  onAfterChange: () => void;
  onSupportNudge: () => void;
}): void {
  const { store, doc, onOpenDoc, onAfterChange, onSupportNudge } = params;
  const existing = store.getDownloads().find((d) => d.url === doc.url);

  if (existing) {
    const mb = (existing.sizeBytes / (1024 * 1024)).toFixed(1);
    const sh = openSheet(
      `<h2>Downloaded</h2><p class="sub">${escHtml(existing.fname)}.pdf \u00b7 ${mb} MB</p>
       <button class="li tap" id="dlRead"><span class="lead">${icon('book')}</span><span class="bd"><span class="t">Open</span><span class="s">Read from offline storage</span></span></button>
       <button class="li tap" id="dlDel"><span class="lead">${icon('trash')}</span><span class="bd"><span class="t">Delete download</span><span class="s">Free up space</span></span></button>`,
      false,
      'Downloaded'
    );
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

  let abortCtrl: AbortController | null = null;
  const sh = openSheet(
    `<h2>Download</h2>
     <p class="sub">${escHtml(doc.name)} \u00b7 ${doc.kind === 'book' ? 'Textbook' : 'Question paper'}</p>
     <label class="lb" for="fn">File name</label>
     <div style="display:flex;align-items:center;gap:8px"><input id="fn" class="field" value="${escHtml(doc.fname)}" maxlength="120"><span class="sub" style="font-weight:600">.pdf</span></div>
     <p class="sub" style="font-size:.82rem;margin-top:10px">Saves in offline app storage and downloads to your device. <button class="txt" style="min-height:24px;padding:0 4px" id="dlWhere">Where?</button></p>
     <div id="dlst"></div>
     <button class="btn block" style="margin-top:14px" id="dlGo">${icon('dl')}Download PDF</button>`,
    false,
    'Download'
  );

  sh.querySelector('#dlWhere')?.addEventListener('click', () => openStorageHelpSheet());
  sh.querySelector('#dlGo')?.addEventListener('click', async () => {
    const fnInput = sh.querySelector('#fn') as HTMLInputElement;
    const goBtn = sh.querySelector('#dlGo') as HTMLButtonElement;
    const statusBox = sh.querySelector('#dlst') as HTMLElement;
    const fname = safeFilename(fnInput.value) || doc.fname;

    goBtn.hidden = true;
    fnInput.disabled = true;
    statusBox.innerHTML = `<div class="pbar" aria-hidden="true"><i id="dlPb"></i></div><div style="display:flex;justify-content:space-between;margin-top:8px"><span class="sub" id="dlPt">Connecting\u2026</span><button class="txt" style="min-height:28px" id="dlCancel">Cancel</button></div>`;

    abortCtrl = new AbortController();
    statusBox.querySelector('#dlCancel')?.addEventListener('click', () => {
      abortCtrl?.abort();
      closeSheet();
      showSnack('Download cancelled');
    });

    try {
      const { sizeBytes } = await downloadForOffline({
        doc,
        fname,
        store,
        signal: abortCtrl.signal,
        onProgress: (loaded, total) => {
          const pb = statusBox.querySelector('#dlPb') as HTMLElement | null;
          const pt = statusBox.querySelector('#dlPt') as HTMLElement | null;
          const mb = (loaded / (1024 * 1024)).toFixed(1);
          if (total > 0) {
            const pct = Math.min(100, Math.round((loaded / total) * 100));
            if (pb) pb.style.width = `${pct}%`;
            if (pt) pt.textContent = `${pct}% \u00b7 ${mb} of ${(total / (1024 * 1024)).toFixed(1)} MB`;
          } else {
            if (pb) pb.style.width = '60%';
            if (pt) pt.textContent = `Downloading \u00b7 ${mb} MB`;
          }
        }
      });

      const mb = (sizeBytes / (1024 * 1024)).toFixed(1);
      const showNudge = store.canShowSupportNudge();
      if (showNudge) store.markSupportNudgeShown();

      const doneSh = openSheet(
        `<h2>Saved</h2><p class="sub">${escHtml(fname)}.pdf \u00b7 ${mb} MB. Opens offline.</p>
         <button class="li tap" id="dlReadNow"><span class="lead">${icon('book')}</span><span class="bd"><span class="t">Open</span><span class="s">Read it now</span></span></button>
         ${
           showNudge
             ? `<div class="card" style="margin-top:12px"><b>Keep this free for everyone</b><p class="sub" style="margin:4px 0 10px">Optional. Students chip in so SGOU material stays free and ad-free.</p><div style="display:flex;gap:8px"><button class="btn sm" id="dlSup">${icon('heart', 's')}Support</button><button class="btn sm out" id="dlNudgeOff">Not now</button></div></div>`
             : '<button class="btn tonal block" style="margin-top:12px" id="dlDone">Done</button>'
         }`,
        true,
        'Saved'
      );
      doneSh.querySelector('#dlReadNow')?.addEventListener('click', () => {
        closeSheet();
        onOpenDoc(doc.spec);
      });
      doneSh.querySelector('#dlSup')?.addEventListener('click', onSupportNudge);
      doneSh.querySelector('#dlNudgeOff')?.addEventListener('click', () => closeSheet());
      doneSh.querySelector('#dlDone')?.addEventListener('click', () => closeSheet());
      onAfterChange();
    } catch (err) {
      if (abortCtrl.signal.aborted) return;
      fnInput.disabled = false;
      goBtn.hidden = false;
      statusBox.innerHTML = `<div class="warn-box">${icon('warn')}<span>${escHtml(err instanceof Error ? err.message : 'Download failed')}</span></div>`;
    }
  });
}

export function openStorageHelpSheet(tab: 'ios' | 'and' | 'pc' = 'ios', keep = false): void {
  const tabs: Record<'ios' | 'and' | 'pc', [string, string]> = {
    ios: ['iPhone / iPad', 'Open the Files app, tap Browse \u2192 On My iPhone \u2192 Downloads. Saved copies also open inside Library \u2192 Downloads offline.'],
    and: ['Android', 'Open Files \u2192 Downloads. Saved copies also open inside Library \u2192 Downloads offline.'],
    pc: ['Windows / Mac', 'Exported PDFs go to your browser\u2019s Downloads folder (Ctrl+J / Cmd+Shift+J). In-app offline copies stay in Library \u2192 Downloads.']
  };
  const sh = openSheet(
    `<h2>Where files are saved</h2><div class="chips" style="margin:8px 0">${(Object.keys(tabs) as ('ios' | 'and' | 'pc')[]).map((k) => `<button class="fc" data-stab="${k}" aria-pressed="${k === tab}">${tabs[k][0]}</button>`).join('')}</div><p style="line-height:1.55">${tabs[tab][1]}</p><button class="btn tonal block" style="margin-top:14px" id="stDone">Got it</button>`,
    keep,
    'Where files are saved'
  );
  sh.querySelectorAll('[data-stab]').forEach((b) => b.addEventListener('click', () => openStorageHelpSheet((b as HTMLElement).dataset.stab as 'ios' | 'and' | 'pc', true)));
  sh.querySelector('#stDone')?.addEventListener('click', () => closeSheet());
}

export function openInstallHelpSheet(tab: 'ios' | 'and' | 'pc' = 'ios', keep = false): void {
  const tabs: Record<'ios' | 'and' | 'pc', [string, string]> = {
    ios: ['iPhone / iPad', 'Tap Share in Safari, then Add to Home Screen.'],
    and: ['Android', 'Tap the browser menu (\u22ee), then Install app.'],
    pc: ['Windows / Mac', 'Click the Install icon in the browser address bar.']
  };
  const sh = openSheet(
    `<h2>Install for offline study</h2><p class="sub">Open the app from your home screen. Downloaded files work with no internet.</p><div class="chips" style="margin:8px 0">${(Object.keys(tabs) as ('ios' | 'and' | 'pc')[]).map((k) => `<button class="fc" data-itab="${k}" aria-pressed="${k === tab}">${tabs[k][0]}</button>`).join('')}</div><p style="line-height:1.55">${tabs[tab][1]}</p><button class="btn tonal block" style="margin-top:14px" id="inDone">Got it</button>`,
    keep,
    'Install for offline study'
  );
  sh.querySelectorAll('[data-itab]').forEach((b) => b.addEventListener('click', () => openInstallHelpSheet((b as HTMLElement).dataset.itab as 'ios' | 'and' | 'pc', true)));
  sh.querySelector('#inDone')?.addEventListener('click', () => closeSheet());
}

export function openThemeSheet(store: AppStore): void {
  const cur = store.getTheme();
  const opts: [ThemeMode, string][] = [['system', 'Match device'], ['light', 'Light'], ['dark', 'Dark']];
  const sh = openSheet(
    `<h2>Appearance</h2><div role="radiogroup" style="margin-top:6px">${opts.map(([id, label]) => `<button class="rope tap" role="radio" aria-checked="${cur === id}" data-th="${id}"><span class="rad"></span><span>${label}</span></button>`).join('')}</div>`,
    false,
    'Appearance'
  );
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
    ['/', 'Focus search (also Ctrl/Cmd + K)'],
    ['T', 'Switch light / dark theme'],
    ['D', 'Open Downloads'],
    ['J / K', 'Next / previous page in Reader'],
    ['?', 'Show keyboard shortcuts'],
    ['Esc', 'Close dialog, exit fullscreen, or close Reader']
  ];
  openSheet(
    `<h2>Keyboard shortcuts</h2><div style="margin-top:8px">${keys.map(([k, desc]) => `<div class="li" style="min-height:48px"><span class="cbadge" style="min-width:68px;text-align:center">${k}</span><span class="bd">${desc}</span></div>`).join('')}</div>`,
    false,
    'Keyboard shortcuts'
  );
}

export function openUpdatesSheet(index: CatalogueIndex, version: string, onReload: () => void): void {
  const sh = openSheet(
    `<h2>Updates</h2><div class="card" style="margin-top:8px;display:flex;gap:12px;align-items:center"><span style="color:var(--sg-primary)">${icon('sync')}</span><span id="ut">Checking\u2026</span></div><p class="sub" style="margin-top:10px">Version ${escHtml(version)}. Catalogue: ${index.counts.books.toLocaleString()} textbooks, ${index.counts.papers.toLocaleString()} papers.</p><button class="btn out block" style="margin-top:12px" id="uForce">Clear shell cache & reload</button>`,
    false,
    'Updates'
  );
  window.setTimeout(() => {
    const ut = sh.querySelector('#ut');
    if (ut) ut.textContent = 'You have the latest version.';
  }, 600);
  sh.querySelector('#uForce')?.addEventListener('click', onReload);
}

export function openSwitchProgrammeSheet(params: {
  index: CatalogueIndex;
  store: AppStore;
  onSelectMine: (pi: number) => void;
  onSetup: () => void;
  onBrowse: () => void;
}): void {
  const { index, store, onSelectMine, onSetup, onBrowse } = params;
  const mine = store.getMine();
  const list = store.getStars().slice();
  if (mine != null && !list.includes(mine)) list.unshift(mine);

  const sh = openSheet(
    `<h2>Your programmes</h2><p class="sub">Starred programmes. Pick the one Home shows.</p><div role="radiogroup" style="margin-top:6px">${list.map((pi) => {
      const p = index.programmes[pi];
      if (!p) return '';
      return `<button class="rope tap" role="radio" aria-checked="${mine === pi}" data-setmine="${pi}"><span class="rad"></span><span style="flex:1">${escHtml(p.s)} <span class="sub">${LEVEL_INFO[p.l].label}</span></span></button>`;
    }).join('')}</div><button class="btn tonal block" style="margin-top:12px" id="swSetup">Set up with semester</button><button class="btn out block" style="margin-top:8px" id="swBrowse">Browse programmes to star</button>`,
    false,
    'Your programmes'
  );
  sh.querySelectorAll('[data-setmine]').forEach((b) =>
    b.addEventListener('click', () => {
      const pi = Number((b as HTMLElement).dataset.setmine);
      closeSheet();
      onSelectMine(pi);
    })
  );
  sh.querySelector('#swSetup')?.addEventListener('click', () => {
    closeSheet();
    onSetup();
  });
  sh.querySelector('#swBrowse')?.addEventListener('click', () => {
    closeSheet();
    onBrowse();
  });
}
