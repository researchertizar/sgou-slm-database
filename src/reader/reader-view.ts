/** Reader presentation and controls; delegates PDF rendering to pdf-engine and persists progress through AppStore. */
import { escHtml, formatApa, isAiCompanionEnabled, isSafePdfUrl, normalizeBatch } from '../data/client';
import type { AppStore } from '../state/store';
import { pushDiagnosticError, trackEvent } from '../telemetry/analytics';
import type { ComfortMode, Doc } from '../types/catalogue';
import { openSheet, closeSheet } from '../ui/dialog';
import { icon } from '../ui/icons';
import { copyToClipboard, showSnack } from '../ui/shell';
import { mountPdfDocument, preloadPdfRuntime, type PdfController, type PdfOutlineItem, type PdfSearchMatch } from './pdf-engine';
import { loadCourseOutline } from '../practice/outline';
export { preloadPdfRuntime };

export interface ReaderLaunchParams {
  docs: Doc[];
  index: number;
  initialPage: number;
  store: AppStore;
  isDesktop: () => boolean;
  onMoreActions: (doc: Doc) => void;
  onReportDoc: (doc: Doc) => void;
  onOpenBookForPaper?: (paperDoc: Doc) => void;
  hasBookForPaper?: (paperDoc: Doc) => boolean;
  onSuccessfulRead?: () => void;
  onOpenAi: (doc: Doc, page: number, selectedText: string, pageText: string, dockEl: HTMLElement | null) => void;
  onClose: (silent?: boolean) => void;
}

const COMFORT_MODES: [ComfortMode, string, string][] = [
  ['normal', 'Normal', '#FFFFFF'],
  ['sepia', 'Sepia', '#F4E9CF'],
  ['dark', 'Dark', '#181B19'],
  ['contrast', 'High contrast', '#FFFFFF']
];

export interface ActiveReaderHandle {
  isFullscreen: () => boolean;
  exitFullscreen: () => void;
  toggleFullscreen: () => void;
  isFindOpen: () => boolean;
  openFind: () => void;
  closeFind: () => void;
  isSelectionOpen: () => boolean;
  clearSelection: () => void;
  toggleBookmark: () => void;
  openStudyNotes: () => void;
  zoomBy: (delta: number) => void;
  close: (silent?: boolean) => void;
  stepPage: (delta: number) => void;
  getCurrentDoc: () => Doc;
}

export function launchReader(params: ReaderLaunchParams): ActiveReaderHandle {
  const { docs, store, isDesktop, onMoreActions, onReportDoc, onOpenBookForPaper, hasBookForPaper, onSuccessfulRead, onOpenAi, onClose } = params;
  let docIndex = Math.max(0, Math.min(docs.length - 1, params.index));
  let currentPage = Math.max(1, params.initialPage);
  let totalPages = 1;
  let fullscreen = false;
  let controller: PdfController | null = null;
  let selectedText = '';
  let findOpen = false;
  let findMatches: PdfSearchMatch[] = [];
  let findIndex = -1;
  let findAbort: AbortController | null = null;
  let pageDwellStart = Date.now();
  let pageDwellPage = currentPage;
  let docDwellAccumSec = 0;
  const docPagesVisited = new Set<number>([currentPage]);
  let zoomDebounceTimer: number | undefined;
  const openerEl = document.activeElement instanceof HTMLElement ? document.activeElement : null;

  const root = document.createElement('div');
  root.id = 'sgReader';
  root.className = 'reader';
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-modal', 'true');
  root.setAttribute('aria-label', docs[docIndex]?.name || 'PDF Reader');
  root.dataset.comfort = store.getComfort();
  document.body.appendChild(root);

  // Accumulate page dwell in-memory across page turns; flush once per document on switch/close/hide
  const flushPageDwell = (commitNow = false) => {
    const doc = docs[docIndex];
    if (!doc) {
      pageDwellStart = Date.now();
      return;
    }
    if (document.visibilityState !== 'hidden') {
      const deltaSec = Math.round((Date.now() - pageDwellStart) / 100) / 10;
      if (deltaSec >= 1 && deltaSec <= 1800) {
        docDwellAccumSec += deltaSec;
        docPagesVisited.add(pageDwellPage);
      }
    }
    pageDwellStart = Date.now();

    if (commitNow && docDwellAccumSec >= 2) {
      const totalSec = Math.min(1800, Math.round(docDwellAccumSec * 10) / 10);
      docDwellAccumSec = 0;
      store.recordStudySeconds(totalSec);
      trackEvent('reader_page_dwell', {
        course_code: doc.code || doc.name,
        prog: doc.prog,
        lv: doc.lv,
        spec: doc.spec,
        page: pageDwellPage,
        pages_viewed: docPagesVisited.size,
        dwell_seconds: totalSec
      });
      docPagesVisited.clear();
    }
  };

  const trackSettledZoom = (scalePct: number) => {
    window.clearTimeout(zoomDebounceTimer);
    zoomDebounceTimer = window.setTimeout(() => {
      trackEvent('reader_zoom', { method: 'button', scale: scalePct });
    }, 1200);
  };

  const resetFindState = () => {
    findAbort?.abort();
    findAbort = null;
    findMatches = [];
    findIndex = -1;
    controller?.clearHighlights();
  };

  const toggleFindBar = (open?: boolean) => {
    findOpen = open ?? !findOpen;
    const bar = root.querySelector('#rSearchBar') as HTMLElement | null;
    const inp = root.querySelector('#rSearchInp') as HTMLInputElement | null;
    if (!bar) return;
    bar.hidden = !findOpen;
    if (findOpen) {
      inp?.focus();
      inp?.select();
    } else {
      resetFindState();
      const cnt = root.querySelector('#rSearchCnt');
      if (cnt) cnt.textContent = '';
    }
  };

  const openFileSwitcherSheet = () => {
    const html = `
      <div class="modal-head">
        <div class="modal-head-l">
          <div class="modal-ico">${icon('book', 's')}</div>
          <div><h2>Switch Document</h2><p>${docs.length} files in ${escHtml(docs[docIndex]?.code || 'subject')}</p></div>
        </div>
        <button class="circle-btn" id="rSwClose" aria-label="Close">${icon('x', 's')}</button>
      </div>
      <div role="radiogroup" aria-label="Subject documents">
        ${docs
          .map((d, i) => {
            const label = d.kind === 'book' ? 'SLM Textbook' : `Question paper \u00b7 ${normalizeBatch(d.sub || d.session || `Paper ${i}`)}`;
            const active = i === docIndex;
            return `<button class="rope tap" role="radio" aria-checked="${active}" data-sw-idx="${i}">
              <span class="doc-tag ${d.kind === 'book' ? 'slm' : 'pyq'}">${d.kind === 'book' ? 'SLM' : 'PYQ'}</span>
              <span style="flex:1;min-width:0;text-align:left"><b style="display:block;font-size:13.5px">${escHtml(label)}</b>${d.session ? `<small class="sub">${escHtml(d.session)}</small>` : ''}</span>
              <span class="rad"></span>
            </button>`;
          })
          .join('')}
      </div>
      <div class="modal-foot">
        <button class="btn out sm" id="rSwPrev"${docIndex <= 0 ? ' disabled' : ''}>Previous</button>
        <button class="btn sm" id="rSwNext"${docIndex >= docs.length - 1 ? ' disabled' : ''}>Next File</button>
      </div>`;

    const sh = openSheet(html, false, 'Switch Document');
    const selectIdx = (nextIdx: number) => {
      if (nextIdx < 0 || nextIdx >= docs.length || nextIdx === docIndex) {
        closeSheet();
        return;
      }
      flushPageDwell(true);
      selectedText = '';
      resetFindState();
      findOpen = false;
      docIndex = nextIdx;
      const targetDoc = docs[docIndex]!;
      currentPage = store.getDocPage(targetDoc.spec);
      trackEvent('reader_doc_switch', { spec: targetDoc.spec, index: docIndex, count: docs.length });
      closeSheet();
      renderChrome();
    };

    sh.querySelector('#rSwClose')?.addEventListener('click', () => closeSheet());
    sh.querySelector('#rSwPrev')?.addEventListener('click', () => selectIdx(docIndex - 1));
    sh.querySelector('#rSwNext')?.addEventListener('click', () => selectIdx(docIndex + 1));
    sh.querySelectorAll('[data-sw-idx]').forEach((btn) => {
      btn.addEventListener('click', () => selectIdx(Number((btn as HTMLElement).dataset.swIdx)));
    });
  };

  const renderChrome = () => {
    const doc = docs[docIndex]!;
    const aiEnabled = isAiCompanionEnabled();
    const kindLabel = doc.kind === 'book' ? 'Textbook' : 'Question paper';
    const sub = `${kindLabel}${doc.session ? ` \u00b7 ${doc.session}` : ''}`;
    root.setAttribute('aria-label', `${doc.name} PDF Reader`);

    root.innerHTML = `
      <div class="rtop" id="rTop">
        <button class="ib" id="rClose" aria-label="Close reader">${icon('x')}</button>
        ${docs.length > 1 ? `<button class="rdoc-switch tap" id="rDocSwitch" aria-label="Switch file (${docIndex + 1} of ${docs.length})">File ${docIndex + 1}/${docs.length} \u25be</button>` : ''}
        <div class="ttl"><b>${escHtml(doc.name)}</b><span>${escHtml(sub)}</span></div>
        <button class="ib" id="rOutline" aria-label="Contents, bookmarks &amp; highlights" title="Contents &amp; Bookmarks (O)">${icon('list')}</button>
        <button class="ib" id="rMore" aria-label="More actions">${icon('dots')}</button>
      </div>
      <div class="rprog" id="rProgWrap"><i id="rProg"></i></div>
      <div class="rsearchbar" id="rSearchBar" hidden>
        <input id="rSearchInp" class="rsearch-inp" type="search" placeholder="Find word in PDF\u2026" aria-label="Find word in PDF" autocomplete="off">
        <span class="rsearch-cnt" id="rSearchCnt"></span>
        <button class="circle-btn sm" id="rSearchPrev" aria-label="Previous match">${icon('back', 's')}</button>
        <button class="circle-btn sm" id="rSearchNext" aria-label="Next match">${icon('chev', 's')}</button>
        <button class="circle-btn sm" id="rSearchClose" aria-label="Close search">${icon('x', 's')}</button>
      </div>
      <div class="rbody">
        <div class="rscroll" id="rScroll">
          ${doc.bad ? `<div class="rwarn" style="max-width:640px;margin:0 auto 12px"><div class="warn-box">${icon('warn')}<span><b>Wrong file on the university site.</b> ${escHtml(doc.bad)} <button class="txt" style="min-height:24px;padding:0 6px;color:inherit;text-decoration:underline" id="rWarnReport">Report</button></span></div></div>` : ''}
          <div id="rStatus" class="sub" style="text-align:center;color:var(--sg-reader-ink);padding:20px 0">Loading PDF\u2026</div>
          <div class="pages" id="rPages"></div>
        </div>
        ${aiEnabled ? '<aside class="rai-dock" id="rAiDock" hidden aria-label="Study companion"></aside>' : ''}
      </div>
      <div class="rdock" id="rDock" role="toolbar" aria-label="PDF reading controls">
        <button class="pgchip tap" id="rPageChip" aria-label="Jump to page">1 / 1</button>
        <span class="rdock-sep" aria-hidden="true"></span>
        <span class="rdock-zoom">
          <button class="ib rdock-zbtn" id="rZoomOut" aria-label="Zoom out">${icon('minus')}</button>
          <button class="zc tap" id="rZoomChip" aria-label="Toggle fit width">100%</button>
          <button class="ib rdock-zbtn" id="rZoomIn" aria-label="Zoom in">${icon('plus')}</button>
        </span>
        <button class="ib" id="rBookmark" aria-label="Bookmark this page" title="Bookmark page (B)" aria-pressed="${store.getDocBookmarks(doc.spec).includes(currentPage)}">${icon('mark')}</button>
        <button class="ib" id="rSearchToggle" aria-label="Search words in PDF" title="Find in PDF (Ctrl+F)">${icon('search')}</button>
        <button class="ib" id="rComfort" aria-label="Reading colours">${icon('palette')}</button>
        ${aiEnabled ? `<button class="ai" id="rAiBtn" aria-label="Study Companion AI">${icon('spark')}<span class="ai-lbl">Ask AI</span></button>` : ''}
      </div>
      <button class="exitfs" id="rExitFs" hidden>Exit full screen</button>
      <div class="selpill" id="rSelPill" hidden>
        <button data-sel="copy" aria-label="Copy text">${icon('copy', 's')}<span>Copy</span></button>
        <button data-sel="quote" aria-label="Copy with citation">${icon('quote', 's')}<span>Quote</span></button>
        <button data-sel="highlight" aria-label="Save highlight offline">${icon('spark', 's')}<span>Highlight</span></button>
        <button data-sel="web" aria-label="Search web">${icon('web', 's')}<span>Search</span></button>
        ${aiEnabled ? `<button data-sel="ai" aria-label="Explain with AI">${icon('spark', 's')}<span>Explain</span></button>` : ''}
      </div>`;

    wireChromeEvents(doc);
    void loadActiveDoc(doc);
  };

  const toggleFullscreen = (next?: boolean) => {
    fullscreen = next ?? !fullscreen;
    root.dataset.fullscreen = fullscreen ? '1' : '0';
    const rTop = root.querySelector('#rTop') as HTMLElement & { inert: boolean };
    const rProg = root.querySelector('#rProgWrap') as HTMLElement;
    const rDock = root.querySelector('#rDock') as HTMLElement & { inert: boolean };
    const rSearchBar = root.querySelector('#rSearchBar') as HTMLElement;
    const rExit = root.querySelector('#rExitFs') as HTMLElement;
    rTop.hidden = fullscreen;
    rTop.inert = fullscreen;
    rProg.hidden = fullscreen;
    rDock.inert = fullscreen;
    if (fullscreen) rSearchBar.hidden = true;
    else rSearchBar.hidden = !findOpen;
    rExit.hidden = !fullscreen;
    if (fullscreen) rExit.focus();
  };

  const loadActiveDoc = async (doc: Doc) => {
    controller?.destroy();
    controller = null;
    const scrollEl = root.querySelector('#rScroll') as HTMLElement;
    const pagesEl = root.querySelector('#rPages') as HTMLElement;
    const statusEl = root.querySelector('#rStatus') as HTMLElement;
    const pageChip = root.querySelector('#rPageChip') as HTMLElement;
    const progBar = root.querySelector('#rProg') as HTMLElement;
    const zoomChip = root.querySelector('#rZoomChip') as HTMLElement;
    const loadStart = performance.now();

    try {
      controller = await mountPdfDocument({
        url: doc.url,
        container: scrollEl,
        pagesEl,
        initialPage: currentPage,
        onStatus: (msg) => {
          statusEl.textContent = msg;
        },
        onPageChange: (page, total) => {
          if (page !== pageDwellPage) {
            flushPageDwell();
            pageDwellPage = page;
          }
          currentPage = page;
          totalPages = total;
          pageChip.textContent = `${page} / ${total}`;
          progBar.style.width = `${(page / Math.max(1, total)) * 100}%`;
          const bmBtn = root.querySelector('#rBookmark');
          if (bmBtn) bmBtn.setAttribute('aria-pressed', String(store.getDocBookmarks(doc.spec).includes(page)));
          const kindLabel = doc.kind === 'book' ? 'Textbook' : 'Question paper';
          store.setDocPage(doc.spec, page);
          store.setContinueReading({
            spec: doc.spec,
            title: doc.name,
            sub: `${kindLabel}${doc.session ? ` \u00b7 ${doc.session}` : ''}`,
            page,
            total
          });
        },
        onScaleChange: (s) => {
          zoomChip.textContent = `${Math.round(s * 100)}%`;
        }
      });
      statusEl.hidden = true;
      onSuccessfulRead?.();
      const firstPageMs = Math.round(performance.now() - loadStart);
      trackEvent('reader_load', {
        spec: doc.spec,
        prog: doc.prog,
        lv: doc.lv,
        source: controller.sourceKind,
        first_page_ms: firstPageMs,
        pages: controller.totalPages
      });
      if (firstPageMs >= 3500) {
        trackEvent('pdf_slow_load', {
          spec: doc.spec,
          prog: doc.prog,
          lv: doc.lv,
          source: controller.sourceKind,
          first_page_ms: firstPageMs,
          pages: controller.totalPages
        });
      }
    } catch (err) {
      statusEl.hidden = false;
      const reason =
        err instanceof Error && err.message && !/invalid pdf/i.test(err.message)
          ? err.message
          : 'Unable to stream PDF \u2014 check connection or retry.';
      pushDiagnosticError('reader_error', reason, doc.spec);
      trackEvent('reader_error', { spec: doc.spec, message: reason.slice(0, 140) });
      const safeExternal = isSafePdfUrl(doc.url);
      statusEl.innerHTML = `
        <div class="rerr-card">
          <div class="modal-ico err" style="margin:0 auto 10px">${icon('warn', 's')}</div>
          <b>Could not load PDF</b>
          <p>${escHtml(reason)}</p>
          <div class="rerr-acts">
            <button class="btn sm" id="rRetry">${icon('sync', 's')}Retry</button>
            <button class="circle-btn sm" id="rErrReport" aria-label="Report PDF issue" title="Report issue">${icon('flag', 's')}</button>
            ${safeExternal ? `<a class="circle-btn sm" href="${escHtml(doc.url)}" target="_blank" rel="noopener" aria-label="Open original PDF URL" title="Open link">${icon('web', 's')}</a>` : ''}
          </div>
        </div>`;
      statusEl.querySelector('#rRetry')?.addEventListener('click', () => void loadActiveDoc(doc));
      statusEl.querySelector('#rErrReport')?.addEventListener('click', () => onReportDoc(doc));
    }
  };

  const openJumpSheet = () => {
    const sh = openSheet(
      `<h2>Go to page</h2><p class="sub">This file has ${totalPages} pages.</p><input id="jr" type="range" min="1" max="${totalPages}" value="${currentPage}" style="width:100%;accent-color:var(--sg-primary);margin:14px 0" aria-label="Page scrubber"><label class="lb" for="jn">Page number</label><input id="jn" class="field" type="number" inputmode="numeric" min="1" max="${totalPages}" value="${currentPage}"><div style="display:flex;gap:8px;margin-top:14px"><button class="btn out" style="flex:1" id="jCancel">Cancel</button><button class="btn" style="flex:1" id="jGo">Go</button></div>`,
      false,
      'Go to page'
    );
    const rng = sh.querySelector('#jr') as HTMLInputElement;
    const num = sh.querySelector('#jn') as HTMLInputElement;
    rng.addEventListener('input', () => { num.value = rng.value; });
    num.addEventListener('input', () => { rng.value = num.value; });
    sh.querySelector('#jCancel')?.addEventListener('click', () => closeSheet());
    sh.querySelector('#jGo')?.addEventListener('click', () => {
      const target = Number(num.value) || 1;
      closeSheet();
      controller?.gotoPage(target);
    });
  };

  const openComfortSheet = (keep = false) => {
    const cur = store.getComfort();
    const sh = openSheet(
      `<h2>Page colour</h2><p class="sub">Easier on the eyes for long study sessions.</p><div role="radiogroup" aria-label="Page colour mode" style="margin-top:6px">${COMFORT_MODES.map(
        ([id, label, swatch]) =>
          `<button class="rope tap" role="radio" aria-checked="${cur === id}" data-cm="${id}"><span class="sw" style="background:${swatch}"></span><span style="flex:1">${label}</span><span class="rad"></span></button>`
      ).join('')}</div>`,
      keep,
      'Page colour'
    );
    sh.querySelectorAll('[data-cm]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const mode = (btn as HTMLElement).dataset.cm as ComfortMode;
        store.setComfort(mode);
        root.dataset.comfort = mode;
        trackEvent('reader_comfort_change', { mode });
        openComfortSheet(true);
      });
    });
  };

  const triggerAi = async (sel: string) => {
    if (!isAiCompanionEnabled()) return;
    const doc = docs[docIndex]!;
    const dockEl = isDesktop() ? (root.querySelector('#rAiDock') as HTMLElement) : null;
    if (dockEl && !dockEl.hidden && !sel) {
      dockEl.hidden = true;
      return;
    }
    const pageText = sel ? '' : (await controller?.getPageText(currentPage).catch(() => '')) || '';
    onOpenAi(doc, currentPage, sel, pageText, dockEl);
  };

  const clearSelection = () => {
    selectedText = '';
    window.getSelection()?.removeAllRanges();
    const pill = root.querySelector('#rSelPill') as HTMLElement | null;
    if (pill) pill.hidden = true;
  };

  const onSelectionChange = () => {
    const pill = root.querySelector('#rSelPill') as HTMLElement | null;
    if (!pill) return;
    const sel = window.getSelection();
    const text = sel ? sel.toString().trim() : '';
    const node = sel?.anchorNode;
    const el = node ? (node.nodeType === 1 ? (node as Element) : node.parentElement) : null;
    if (text && el?.closest('.textLayer')) {
      selectedText = text;
      pill.hidden = false;
    } else if (!text) {
      selectedText = '';
      pill.hidden = true;
    }
  };
  document.addEventListener('selectionchange', onSelectionChange);

  const onTrapFocus = (e: KeyboardEvent) => {
    if (e.key !== 'Tab' || document.getElementById('sgDialog')) return;
    const focusables = Array.from(
      root.querySelectorAll<HTMLElement>('button:not([disabled]):not([hidden]), input:not([hidden]), a[href]')
    ).filter((el) => el.offsetParent !== null && !el.closest('[inert]'));
    if (!focusables.length) return;
    const first = focusables[0]!;
    const last = focusables[focusables.length - 1]!;
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  };
  root.addEventListener('keydown', onTrapFocus);

  const syncBookmarkBtn = (doc: Doc) => {
    const bmBtn = root.querySelector('#rBookmark');
    if (bmBtn) bmBtn.setAttribute('aria-pressed', String(store.getDocBookmarks(doc.spec).includes(currentPage)));
  };

  const toggleCurrentBookmark = () => {
    const doc = docs[docIndex];
    if (!doc) return;
    const { added } = store.toggleDocBookmark(doc.spec, currentPage);
    syncBookmarkBtn(doc);
    showSnack(added ? `Bookmarked page ${currentPage}` : `Removed bookmark on page ${currentPage}`);
    trackEvent('reader_bookmark_toggle', { spec: doc.spec, page: currentPage, added });
  };

  const openStudyDrawer = async (activeTab: 'toc' | 'bm' | 'hl' = 'toc', keep = false) => {
    const doc = docs[docIndex];
    if (!doc) return;
    const bookmarks = store.getDocBookmarks(doc.spec);
    const highlights = store.getDocHighlights(doc.spec);
    let outline: PdfOutlineItem[] = activeTab === 'toc' && controller ? await controller.getOutline() : [];
    if (outline.some((item) => /[\ufffd\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(item.title))) outline = [];
    if (activeTab === 'toc' && !outline.length && doc.kind === 'book' && doc.code) {
      outline = await loadCourseOutline(doc.code);
    }

    let listHtml = '';
    if (activeTab === 'toc') {
      listHtml = outline.length
        ? outline
            .map(
              (item) =>
                `<button class="doc-row" style="width:100%;text-align:left;padding-left:${12 + Math.min(3, item.level) * 14}px" data-rjump="${item.page ?? 1}">
                  <div class="doc-main"><b>${escHtml(item.title)}</b><small>${item.page ? `Page ${item.page}` : 'Section'}</small></div>
                </button>`
            )
            .join('')
        : '<p class="sub" style="padding:14px 2px">No embedded Table of Contents found in this PDF. Use Bookmarks or Go to page.</p>';
    } else if (activeTab === 'bm') {
      listHtml = bookmarks.length
        ? bookmarks
            .map(
              (p) =>
                `<div class="doc-row">
                  <button class="doc-main" style="text-align:left" data-rjump="${p}"><b>Page ${p}</b><small>Saved offline bookmark</small></button>
                  <button class="circle-btn sm" data-rbmdel="${p}" aria-label="Remove page ${p} bookmark">${icon('trash', 's')}</button>
                </div>`
            )
            .join('')
        : '<p class="sub" style="padding:14px 2px">Tap the bookmark icon in the floating bar (or press B) to save exam pages offline.</p>';
    } else {
      listHtml = highlights.length
        ? highlights
            .map(
              (h) =>
                `<div class="doc-row">
                  <button class="doc-main" style="text-align:left" data-rjump="${h.page}"><b>p. ${h.page}</b><small style="white-space:normal;line-height:1.4">\u201c${escHtml(h.text)}\u201d</small></button>
                  <button class="circle-btn sm" data-rhldel="${escHtml(h.id)}" aria-label="Delete highlight">${icon('trash', 's')}</button>
                </div>`
            )
            .join('')
        : '<p class="sub" style="padding:14px 2px">Select any text in the PDF and tap Highlight to save quotes offline.</p>';
    }

    const sh = openSheet(
      `<div class="modal-head">
         <div class="modal-head-l"><div><h2>Study Notes &amp; Contents</h2><p>${escHtml(doc.name)}</p></div></div>
         <button class="circle-btn" id="rNotesClose" aria-label="Close">${icon('x', 's')}</button>
       </div>
       <div class="tabs" role="tablist" style="margin:6px 0 10px">
         <button role="tab" data-rntab="toc" aria-selected="${activeTab === 'toc'}">Contents</button>
         <button role="tab" data-rntab="bm" aria-selected="${activeTab === 'bm'}">Bookmarks (${bookmarks.length})</button>
         <button role="tab" data-rntab="hl" aria-selected="${activeTab === 'hl'}">Highlights (${highlights.length})</button>
       </div>
       <div style="max-height:52vh;overflow:auto">${listHtml}</div>`,
      keep,
      'Study Notes & Contents'
    );
    sh.querySelector('#rNotesClose')?.addEventListener('click', () => closeSheet());
    sh.querySelectorAll('[data-rntab]').forEach((b) =>
      b.addEventListener('click', () => void openStudyDrawer((b as HTMLElement).dataset.rntab as 'toc' | 'bm' | 'hl', true))
    );
    sh.querySelectorAll('[data-rjump]').forEach((b) =>
      b.addEventListener('click', () => {
        const p = Number((b as HTMLElement).dataset.rjump) || 1;
        closeSheet();
        controller?.gotoPage(p);
      })
    );
    sh.querySelectorAll('[data-rbmdel]').forEach((b) =>
      b.addEventListener('click', () => {
        const p = Number((b as HTMLElement).dataset.rbmdel);
        store.toggleDocBookmark(doc.spec, p);
        syncBookmarkBtn(doc);
        void openStudyDrawer('bm', true);
      })
    );
    sh.querySelectorAll('[data-rhldel]').forEach((b) =>
      b.addEventListener('click', () => {
        const hid = (b as HTMLElement).dataset.rhldel || '';
        store.removeDocHighlight(doc.spec, hid);
        void openStudyDrawer('hl', true);
      })
    );
  };

  const wireChromeEvents = (doc: Doc) => {
    root.querySelector('#rClose')?.addEventListener('click', () => close(false));
    root.querySelector('#rDocSwitch')?.addEventListener('click', openFileSwitcherSheet);
    root.querySelector('#rOutline')?.addEventListener('click', () => void openStudyDrawer('toc'));
    root.querySelector('#rBookmark')?.addEventListener('click', toggleCurrentBookmark);
    root.querySelector('#rOpenBook')?.addEventListener('click', () => onOpenBookForPaper?.(doc));
    root.querySelector('#rFull')?.addEventListener('click', () => toggleFullscreen());
    root.querySelector('#rExitFs')?.addEventListener('click', () => toggleFullscreen(false));
    root.querySelector('#rMore')?.addEventListener('click', () => {
      if (doc.kind === 'paper' && hasBookForPaper?.(doc)) {
        // Expose Open Textbook & Fullscreen from More menu when needed
      }
      onMoreActions(doc);
    });
    root.querySelector('#rWarnReport')?.addEventListener('click', () => onReportDoc(doc));
    root.querySelector('#rPageChip')?.addEventListener('click', openJumpSheet);
    root.querySelector('#rComfort')?.addEventListener('click', () => openComfortSheet(false));
    root.querySelector('#rZoomIn')?.addEventListener('click', () => {
      if (!controller) return;
      const next = controller.getScale() + 0.25;
      controller.setScale(next);
      trackSettledZoom(Math.round(next * 100));
    });
    root.querySelector('#rZoomOut')?.addEventListener('click', () => {
      if (!controller) return;
      const next = controller.getScale() - 0.25;
      controller.setScale(next);
      trackSettledZoom(Math.round(next * 100));
    });
    root.querySelector('#rZoomChip')?.addEventListener('click', () => {
      if (!controller) return;
      const fw = controller.getFitWidthScale();
      const fh = controller.getFitHeightScale();
      const next = Math.abs(controller.getScale() - fw) < 0.08 ? fh : fw;
      controller.setScale(next);
    });
    root.querySelector('#rPages')?.addEventListener('dblclick', (e) => {
      if (!controller) return;
      const ev = e as MouseEvent;
      const fw = controller.getFitWidthScale();
      const next = controller.getScale() > fw + 0.12 ? fw : Math.min(3.5, fw * 1.65);
      controller.setScale(next, ev.clientX, ev.clientY);
    });

    // In-PDF Word Search wiring
    const searchInp = root.querySelector('#rSearchInp') as HTMLInputElement | null;
    const searchCnt = root.querySelector('#rSearchCnt') as HTMLElement | null;
    let searchDebounce: number | undefined;

    const stepMatch = (delta: number) => {
      if (!findMatches.length || !searchInp) return;
      findIndex = (findIndex + delta + findMatches.length) % findMatches.length;
      if (searchCnt) searchCnt.textContent = `${findIndex + 1} / ${findMatches.length}`;
      void controller?.focusMatch(searchInp.value, findMatches[findIndex] ?? null);
    };

    const runSearch = () => {
      if (!controller || !searchInp || !searchCnt) return;
      const q = searchInp.value.trim();
      findAbort?.abort();
      if (!q) {
        resetFindState();
        searchCnt.textContent = '';
        return;
      }
      findAbort = new AbortController();
      searchCnt.textContent = '\u2026';
      void controller.searchInDocument(q, findAbort.signal, (matches, done) => {
        findMatches = matches;
        if (!matches.length) {
          findIndex = -1;
          searchCnt.textContent = done ? '0 / 0' : '\u2026';
          return;
        }
        if (findIndex === -1) {
          findIndex = 0;
          void controller?.focusMatch(q, matches[0] ?? null);
        }
        searchCnt.textContent = `${findIndex + 1} / ${matches.length}${done ? '' : '+'}`;
        if (done) trackEvent('reader_pdf_search', { spec: doc.spec, matches: matches.length });
      });
    };

    root.querySelector('#rSearchToggle')?.addEventListener('click', () => toggleFindBar());
    root.querySelector('#rSearchClose')?.addEventListener('click', () => toggleFindBar(false));
    root.querySelector('#rSearchPrev')?.addEventListener('click', () => stepMatch(-1));
    root.querySelector('#rSearchNext')?.addEventListener('click', () => stepMatch(1));
    searchInp?.addEventListener('input', () => {
      findIndex = -1;
      window.clearTimeout(searchDebounce);
      searchDebounce = window.setTimeout(runSearch, 180);
    });
    searchInp?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        if (findMatches.length) stepMatch(e.shiftKey ? -1 : 1);
        else runSearch();
      }
    });

    root.querySelector('#rAiBtn')?.addEventListener('click', () => void triggerAi(''));
    root.querySelectorAll('[data-sel]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const action = (btn as HTMLElement).dataset.sel;
        const text = selectedText;
        if (!text) return;
        trackEvent('reader_selection_action', { action, spec: doc.spec });
        if (action === 'copy') {
          void copyToClipboard(text, 'Copied');
        } else if (action === 'quote') {
          const quote = `\u201c${text}\u201d\n\u2014 ${formatApa(doc)} (p. ${currentPage})`;
          void copyToClipboard(quote, 'Quote & citation copied');
        } else if (action === 'highlight') {
          store.addDocHighlight(doc.spec, currentPage, text);
          showSnack(`Saved highlight from p. ${currentPage}`);
        } else if (action === 'web') {
          window.open(`https://www.google.com/search?q=${encodeURIComponent(text)}`, '_blank', 'noopener');
        } else if (action === 'ai') {
          void triggerAi(text);
        }
        clearSelection();
      });
    });

    (root.querySelector('#rClose') as HTMLElement | null)?.focus();
  };

  const onVisHideDwell = () => {
    if (document.visibilityState === 'hidden') flushPageDwell(true);
  };
  document.addEventListener('visibilitychange', onVisHideDwell);

  const close = (silent = false) => {
    window.clearTimeout(zoomDebounceTimer);
    document.removeEventListener('visibilitychange', onVisHideDwell);
    flushPageDwell(true);
    findAbort?.abort();
    document.removeEventListener('selectionchange', onSelectionChange);
    root.removeEventListener('keydown', onTrapFocus);
    controller?.destroy();
    closeSheet(true);
    root.remove();
    if (openerEl && document.body.contains(openerEl)) openerEl.focus({ preventScroll: true });
    onClose(silent);
  };

  renderChrome();

  return {
    isFullscreen: () => fullscreen,
    exitFullscreen: () => toggleFullscreen(false),
    toggleFullscreen: () => toggleFullscreen(),
    isFindOpen: () => findOpen,
    openFind: () => toggleFindBar(true),
    closeFind: () => toggleFindBar(false),
    isSelectionOpen: () => Boolean(selectedText),
    clearSelection,
    toggleBookmark: toggleCurrentBookmark,
    openStudyNotes: () => void openStudyDrawer('toc'),
    zoomBy: (delta: number) => {
      if (!controller) return;
      controller.setScale(controller.getScale() + delta);
    },
    close,
    stepPage: (delta: number) => controller?.gotoPage(currentPage + delta),
    getCurrentDoc: () => docs[docIndex]!
  };
}
