import { escHtml } from '../data/client';
import type { AppStore } from '../state/store';
import type { ComfortMode, Doc } from '../types/catalogue';
import { openSheet, closeSheet } from '../ui/dialog';
import { icon } from '../ui/icons';
import { copyToClipboard, showSnack } from '../ui/shell';
import { mountPdfDocument, type PdfController } from './pdf-engine';

export interface ReaderLaunchParams {
  docs: Doc[];
  index: number;
  initialPage: number;
  store: AppStore;
  isDesktop: () => boolean;
  onMoreActions: (doc: Doc) => void;
  onReportDoc: (doc: Doc) => void;
  onOpenAi: (doc: Doc, page: number, selectedText: string, pageText: string, dockEl: HTMLElement | null) => void;
  onClose: (silent?: boolean) => void;
}

const COMFORT_MODES: [ComfortMode, string, string][] = [
  ['normal', 'Normal', '#FFFFFF'],
  ['sepia', 'Sepia', '#F4E9CF'],
  ['dark', 'Dark', '#181C1B'],
  ['contrast', 'High contrast', '#FFFFFF']
];

export interface ActiveReaderHandle {
  isFullscreen: () => boolean;
  exitFullscreen: () => void;
  close: (silent?: boolean) => void;
  stepPage: (delta: number) => void;
  getCurrentDoc: () => Doc;
}

export function launchReader(params: ReaderLaunchParams): ActiveReaderHandle {
  const { docs, store, isDesktop, onMoreActions, onReportDoc, onOpenAi, onClose } = params;
  let docIndex = Math.max(0, Math.min(docs.length - 1, params.index));
  let currentPage = Math.max(1, params.initialPage);
  let totalPages = 1;
  let fullscreen = false;
  let controller: PdfController | null = null;
  let selectedText = '';

  const root = document.createElement('div');
  root.id = 'sgReader';
  root.className = 'reader';
  root.dataset.comfort = store.getComfort();
  document.body.appendChild(root);

  const renderChrome = () => {
    const doc = docs[docIndex]!;
    const kindLabel = doc.kind === 'book' ? 'Textbook' : 'Question paper';
    const sub = `${kindLabel}${doc.session ? ` \u00b7 ${doc.session}` : ''}`;

    root.innerHTML = `
      <div class="rtop" id="rTop">
        <button class="ib" id="rClose" aria-label="Close reader">${icon('x')}</button>
        <div class="ttl"><b>${escHtml(doc.name)}</b><span>${escHtml(sub)}</span></div>
        <button class="pgchip tap" id="rPageChip" aria-label="Jump to page">1 / 1</button>
        <button class="ib" id="rFull" aria-label="Full screen">${icon('full')}</button>
        <button class="ib" id="rMore" aria-label="More actions">${icon('dots')}</button>
      </div>
      <div class="rprog" id="rProgWrap"><i id="rProg"></i></div>
      <div class="rbody">
        <div class="rscroll" id="rScroll">
          ${doc.bad ? `<div class="rwarn" style="max-width:640px;margin:0 auto 12px"><div class="warn-box">${icon('warn')}<span><b>Wrong file on the university site.</b> ${escHtml(doc.bad)} <button class="txt" style="min-height:24px;padding:0 6px;color:inherit;text-decoration:underline" id="rWarnReport">Report</button></span></div></div>` : ''}
          <div id="rStatus" class="sub" style="text-align:center;color:var(--sg-reader-ink);padding:20px 0">Loading PDF\u2026</div>
          <div class="pages" id="rPages"></div>
        </div>
        <aside class="rai-dock" id="rAiDock" hidden aria-label="Study companion"></aside>
      </div>
      <div class="rtools" id="rTools">
        <button class="ib" id="rPrevDoc" aria-label="Previous file"${docIndex === 0 ? ' disabled style="opacity:.3"' : ''}>${icon('back')}</button>
        <span class="grp2">
          <button class="ib" id="rZoomOut" aria-label="Zoom out">${icon('minus')}</button>
          <button class="zc tap" id="rZoomChip" aria-label="Toggle fit width">100%</button>
          <button class="ib" id="rZoomIn" aria-label="Zoom in">${icon('plus')}</button>
        </span>
        <button class="ib" id="rComfort" aria-label="Reading colours">${icon('palette')}</button>
        <button class="ai" id="rAiBtn" aria-label="Study Companion AI">${icon('spark')}<span class="ai-lbl">Ask AI</span></button>
      </div>
      <button class="exitfs" id="rExitFs" hidden>Exit full screen</button>
      <div class="selpill" id="rSelPill" hidden>
        <button data-sel="copy" aria-label="Copy text">${icon('copy', 's')}<span>Copy</span></button>
        <button data-sel="web" aria-label="Search web">${icon('web', 's')}<span>Search</span></button>
        <button data-sel="ai" aria-label="Explain with AI">${icon('spark', 's')}<span>Explain</span></button>
      </div>`;

    wireChromeEvents(doc);
    void loadActiveDoc(doc);
  };

  const toggleFullscreen = (next?: boolean) => {
    fullscreen = next ?? !fullscreen;
    const rTop = root.querySelector('#rTop') as HTMLElement;
    const rProg = root.querySelector('#rProgWrap') as HTMLElement;
    const rTools = root.querySelector('#rTools') as HTMLElement;
    const rExit = root.querySelector('#rExitFs') as HTMLElement;
    rTop.hidden = fullscreen;
    rProg.hidden = fullscreen;
    rTools.hidden = fullscreen;
    rExit.hidden = !fullscreen;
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
          currentPage = page;
          totalPages = total;
          pageChip.textContent = `${page} / ${total}`;
          progBar.style.width = `${(page / Math.max(1, total)) * 100}%`;
          const kindLabel = doc.kind === 'book' ? 'Textbook' : 'Question paper';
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
    } catch (err) {
      statusEl.hidden = false;
      const reason = err instanceof Error && err.message && !/invalid pdf/i.test(err.message)
        ? err.message
        : 'Unable to stream PDF — check connection or retry.';
      statusEl.innerHTML = `
        <div class="rerr-card">
          <div class="modal-ico err" style="margin:0 auto 10px">${icon('warn', 's')}</div>
          <b>Could not load PDF</b>
          <p>${escHtml(reason)}</p>
          <div class="rerr-acts">
            <button class="btn sm" id="rRetry">${icon('sync', 's')}Retry</button>
            <button class="circle-btn sm" id="rErrReport" aria-label="Report PDF issue" title="Report issue">${icon('flag', 's')}</button>
            <a class="circle-btn sm" href="${escHtml(doc.url)}" target="_blank" rel="noopener" aria-label="Open original PDF URL" title="Open link">${icon('web', 's')}</a>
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
      `<h2>Page colour</h2><p class="sub">Easier on the eyes for long study sessions.</p><div role="radiogroup" style="margin-top:6px">${COMFORT_MODES.map(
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
        openComfortSheet(true);
      });
    });
  };

  const triggerAi = async (sel: string) => {
    const doc = docs[docIndex]!;
    const dockEl = isDesktop() ? (root.querySelector('#rAiDock') as HTMLElement) : null;
    if (dockEl && !dockEl.hidden && !sel) {
      dockEl.hidden = true;
      return;
    }
    const pageText = sel ? '' : (await controller?.getPageText(currentPage).catch(() => '')) || '';
    onOpenAi(doc, currentPage, sel, pageText, dockEl);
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
    } else if (!pill.matches(':hover')) {
      pill.hidden = true;
    }
  };
  document.addEventListener('selectionchange', onSelectionChange);

  const wireChromeEvents = (doc: Doc) => {
    root.querySelector('#rClose')?.addEventListener('click', () => close(false));
    root.querySelector('#rFull')?.addEventListener('click', () => toggleFullscreen());
    root.querySelector('#rExitFs')?.addEventListener('click', () => toggleFullscreen(false));
    root.querySelector('#rMore')?.addEventListener('click', () => onMoreActions(doc));
    root.querySelector('#rWarnReport')?.addEventListener('click', () => onReportDoc(doc));
    root.querySelector('#rPageChip')?.addEventListener('click', openJumpSheet);
    root.querySelector('#rComfort')?.addEventListener('click', () => openComfortSheet(false));
    root.querySelector('#rZoomIn')?.addEventListener('click', () => controller?.setScale(controller.getScale() + 0.25));
    root.querySelector('#rZoomOut')?.addEventListener('click', () => controller?.setScale(controller.getScale() - 0.25));
    root.querySelector('#rZoomChip')?.addEventListener('click', () => {
      if (!controller) return;
      const fw = controller.getFitWidthScale();
      const fh = controller.getFitHeightScale();
      const next = Math.abs(controller.getScale() - fw) < 0.08 ? fh : fw;
      controller.setScale(next);
    });
    root.querySelector('#rPages')?.addEventListener('dblclick', () => {
      if (!controller) return;
      const fw = controller.getFitWidthScale();
      const next = controller.getScale() > fw + 0.12 ? fw : Math.min(3.5, fw * 1.65);
      controller.setScale(next);
    });
    root.querySelector('#rPrevDoc')?.addEventListener('click', () => {
      if (docIndex > 0) {
        docIndex--;
        currentPage = 1;
        renderChrome();
      }
    });
    root.querySelector('#rAiBtn')?.addEventListener('click', () => void triggerAi(''));
    root.querySelectorAll('[data-sel]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const action = (btn as HTMLElement).dataset.sel;
        if (action === 'copy') void copyToClipboard(selectedText, 'Copied');
        else if (action === 'web') window.open(`https://www.google.com/search?q=${encodeURIComponent(selectedText)}`, '_blank', 'noopener');
        else if (action === 'ai') void triggerAi(selectedText);
      });
    });

    (root.querySelector('#rClose') as HTMLElement | null)?.focus();
  };

  const close = (silent = false) => {
    document.removeEventListener('selectionchange', onSelectionChange);
    controller?.destroy();
    closeSheet(true);
    root.remove();
    onClose(silent);
  };

  renderChrome();

  return {
    isFullscreen: () => fullscreen,
    exitFullscreen: () => toggleFullscreen(false),
    close,
    stepPage: (delta: number) => controller?.gotoPage(currentPage + delta),
    getCurrentDoc: () => docs[docIndex]!
  };
}
