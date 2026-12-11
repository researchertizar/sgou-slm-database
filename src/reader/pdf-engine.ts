/** PDF.js adapter: resolves sources and schedules bounded page rendering, text search, and outline extraction. */
import { getWorkerBase } from '../data/client';
import { isPdfMagicHeader, OFFLINE_CACHE_NAME } from '../offline/downloads';
import { normalizeLegacyTextContent } from './legacy-fonts';

export const MIN_SCALE = 0.35;
export const MAX_SCALE = 3.5;
const RENDER_OVERSCAN = 1;
const RETAIN_RADIUS = 4;
const MAX_CONCURRENT_RENDERS = 2;
const SEARCH_BATCH_SIZE = 6;
const GEOM_BATCH_SIZE = 8;

export function clampScale(scale: number): number {
  return Math.min(Math.max(scale, MIN_SCALE), MAX_SCALE);
}

export function getOptimalRasterScale(
  scale: number,
  dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1,
  memoryTier = typeof navigator !== 'undefined' ? ((navigator as unknown as { deviceMemory?: number }).deviceMemory ?? 4) : 4,
  isMobile = typeof window !== 'undefined' ? window.innerWidth < 768 : false
): number {
  const maxScale = memoryTier <= 2 ? 1.25 : memoryTier <= 4 ? 2.0 : isMobile ? 3.0 : 4.0;
  const target = Math.min(scale * Math.min(dpr, memoryTier <= 4 ? 1.75 : 2.5), maxScale);
  return Math.max(target, 0.85);
}

export function buildPdfSourceCandidates(rawUrl: string, proxyBase?: string): string[] {
  const candidates: string[] = [];
  const base = (proxyBase ?? '').replace(/\/+$/, '');
  if (base) {
    candidates.push(`${base}?url=${encodeURIComponent(rawUrl)}&inline=1`);
  } else if (typeof window !== 'undefined' && (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1')) {
    candidates.push(`/api/download?url=${encodeURIComponent(rawUrl)}&inline=1`);
  }
  candidates.push(rawUrl);
  return Array.from(new Set(candidates));
}

export interface PdfSearchMatch {
  page: number;
  occurrenceInPage: number;
  snippet: string;
}

export interface PdfOutlineItem {
  title: string;
  page: number | null;
  level: number;
}

export function isUnmeteredConnection(
  conn: { effectiveType?: string; saveData?: boolean } | undefined = typeof navigator !== 'undefined'
    ? (navigator as unknown as { connection?: { effectiveType?: string; saveData?: boolean } }).connection
    : undefined
): boolean {
  if (!conn) return true;
  if (conn.saveData) return false;
  const eff = (conn.effectiveType || '').toLowerCase();
  return eff !== 'slow-2g' && eff !== '2g';
}

interface PdfPageProxyLike {
  getViewport(opts: { scale: number }): { width: number; height: number; scale: number };
  render(opts: { canvasContext: CanvasRenderingContext2D; viewport: unknown }): { promise: Promise<void>; cancel?: () => void };
  getTextContent(): Promise<{ items: Array<{ str?: string }> }>;
}

interface PdfOutlineRawNode {
  title?: string;
  dest?: string | unknown[] | null;
  items?: PdfOutlineRawNode[];
}

interface PdfDocumentLike {
  numPages: number;
  getPage(num: number): Promise<PdfPageProxyLike>;
  getOutline?: () => Promise<PdfOutlineRawNode[] | null>;
  getDestination?: (id: string) => Promise<unknown[] | null>;
  getPageIndex?: (ref: unknown) => Promise<number>;
  destroy(): Promise<void> | void;
}

interface PdfJsLibLike {
  GlobalWorkerOptions: { workerSrc: string };
  getDocument(src: Record<string, unknown>): { promise: Promise<PdfDocumentLike>; onProgress?: (p: { loaded: number; total: number }) => void };
  renderTextLayer(params: Record<string, unknown>): { promise: Promise<void> };
}

let pdfJsPromise: Promise<PdfJsLibLike> | null = null;

export function preloadPdfRuntime(): Promise<PdfJsLibLike> | null {
  if (typeof window === 'undefined' || typeof document === 'undefined') return null;
  if (!document.querySelector('link[data-pdf-worker-preload]')) {
    const link = document.createElement('link');
    link.rel = 'prefetch';
    link.as = 'script';
    link.href = '/pdfjs/pdf.worker.min.js';
    link.setAttribute('data-pdf-worker-preload', '1');
    document.head.appendChild(link);
  }
  return loadPdfJs().catch(() => null as unknown as PdfJsLibLike);
}

function loadPdfJs(): Promise<PdfJsLibLike> {
  const w = window as unknown as { pdfjsLib?: PdfJsLibLike };
  if (w.pdfjsLib) {
    w.pdfjsLib.GlobalWorkerOptions.workerSrc = '/pdfjs/pdf.worker.min.js';
    return Promise.resolve(w.pdfjsLib);
  }
  if (pdfJsPromise) return pdfJsPromise;
  pdfJsPromise = new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = '/pdfjs/pdf.min.js';
    script.onload = () => {
      if (!w.pdfjsLib) {
        pdfJsPromise = null;
        reject(new Error('PDF.js failed to initialize'));
        return;
      }
      w.pdfjsLib.GlobalWorkerOptions.workerSrc = '/pdfjs/pdf.worker.min.js';
      resolve(w.pdfjsLib);
    };
    script.onerror = () => {
      pdfJsPromise = null;
      script.remove();
      reject(new Error('Failed to load PDF.js bundle'));
    };
    document.head.appendChild(script);
  });
  return pdfJsPromise;
}

export interface PdfController {
  totalPages: number;
  sourceKind: 'offline' | 'proxy' | 'direct';
  getScale: () => number;
  setScale: (nextScale: number, focalX?: number | null, focalY?: number | null) => void;
  getFitWidthScale: () => number;
  getFitHeightScale: () => number;
  gotoPage: (pageNum: number) => void;
  getPageText: (pageNum: number) => Promise<string>;
  getOutline: () => Promise<PdfOutlineItem[]>;
  searchInDocument: (
    query: string,
    signal: AbortSignal,
    onMatches: (matches: PdfSearchMatch[], done: boolean) => void
  ) => Promise<PdfSearchMatch[]>;
  focusMatch: (query: string, match: PdfSearchMatch | null) => Promise<void>;
  clearHighlights: () => void;
  getRenderedPageCount: () => number;
  destroy: () => void;
}

export function highlightTextLayerMatches(
  textLayer: HTMLElement,
  query: string,
  activeOccurrence = -1
): number {
  const spans = Array.from(textLayer.querySelectorAll('span'));
  const needle = query.trim().toLowerCase();
  let occurrence = 0;

  for (const span of spans) {
    const orig = span.dataset.rawText ?? span.textContent ?? '';
    if (!span.dataset.rawText) span.dataset.rawText = orig;
    if (!needle || !orig.toLowerCase().includes(needle)) {
      if (span.querySelector('mark')) span.textContent = orig;
      continue;
    }

    const lower = orig.toLowerCase();
    span.textContent = '';
    let pos = 0;
    while (pos < orig.length) {
      const idx = lower.indexOf(needle, pos);
      if (idx === -1) {
        span.appendChild(document.createTextNode(orig.slice(pos)));
        break;
      }
      if (idx > pos) {
        span.appendChild(document.createTextNode(orig.slice(pos, idx)));
      }
      const mark = document.createElement('mark');
      mark.className = occurrence === activeOccurrence ? 'pdf-match active' : 'pdf-match';
      mark.textContent = orig.slice(idx, idx + needle.length);
      span.appendChild(mark);
      occurrence++;
      pos = idx + needle.length;
    }
  }
  return occurrence;
}

export async function mountPdfDocument(params: {
  url: string;
  container: HTMLElement;
  pagesEl: HTMLElement;
  initialPage: number;
  onStatus: (msg: string) => void;
  onPageChange: (page: number, total: number) => void;
  onScaleChange: (scale: number) => void;
}): Promise<PdfController> {
  const { url, container, pagesEl, initialPage, onStatus, onPageChange, onScaleChange } = params;
  const pdfjsLib = await loadPdfJs();

  let offlineBytes: Uint8Array | null = null;
  let sourceKind: 'offline' | 'proxy' | 'direct' = 'direct';

  if ('caches' in window) {
    try {
      const cache = await caches.open(OFFLINE_CACHE_NAME);
      const match = (await cache.match(url)) || (await cache.match(decodeURIComponent(url)));
      if (match) {
        onStatus('Opening offline copy\u2026');
        const bytes = new Uint8Array(await match.arrayBuffer());
        if (isPdfMagicHeader(bytes)) {
          offlineBytes = bytes;
          sourceKind = 'offline';
        } else {
          await cache.delete(url).catch(() => {});
        }
      }
    } catch {
      // fall through to network
    }
  }

  let pdfDoc: PdfDocumentLike | null = null;
  if (offlineBytes) {
    pdfDoc = await pdfjsLib.getDocument({ data: offlineBytes }).promise;
  } else {
    const candidates = buildPdfSourceCandidates(url, getWorkerBase());
    let lastErr: unknown;
    for (let i = 0; i < candidates.length; i++) {
      try {
        const cand = candidates[i]!;
        onStatus(i === 0 ? 'Loading PDF\u2026' : 'Retrying direct stream\u2026');
        const task = pdfjsLib.getDocument({
          url: cand,
          rangeChunkSize: 262144,
          disableAutoFetch: true,
          disableStream: false,
          disableRange: false
        });
        task.onProgress = (p) => {
          if (p.total > 0) {
            onStatus(`Loading PDF: ${Math.min(100, Math.round((p.loaded / p.total) * 100))}%`);
          }
        };
        pdfDoc = await task.promise;
        sourceKind = cand.includes('workers.dev') || cand.startsWith('/api/download') ? 'proxy' : 'direct';
        break;
      } catch (err) {
        lastErr = err;
      }
    }
    if (!pdfDoc) throw lastErr instanceof Error ? lastErr : new Error('Could not open PDF');
  }

  const totalPages = pdfDoc.numPages;
  const firstPage = await pdfDoc.getPage(1);
  const firstVp = firstPage.getViewport({ scale: 1 });
  const baseW = firstVp.width;
  const baseH = firstVp.height;
  const pageDims: Array<{ w: number; h: number }> = Array.from({ length: totalPages }, () => ({ w: baseW, h: baseH }));
  const measuredPages = new Set<number>([1]);

  const getFitWidthScale = (): number => {
    const availW = Math.max(280, container.clientWidth - 32);
    const maxW = window.innerWidth >= 1024 ? Math.min(availW, 860) : availW;
    return clampScale(maxW / baseW);
  };

  const getFitHeightScale = (): number => {
    const availH = Math.max(320, container.clientHeight - 32);
    return clampScale(availH / baseH);
  };

  let currentScale = window.innerWidth >= 1024 ? Math.min(getFitWidthScale(), 1.35) : getFitWidthScale();
  onScaleChange(currentScale);

  let destroyed = false;
  const wraps: HTMLElement[] = [];
  const renderedScale = new Map<number, number>();
  const activeTasks = new Map<number, { cancel?: () => void }>();
  const queuedSet = new Set<number>();
  const renderQueue: number[] = [];
  let inFlightCount = 0;
  let lastCenterPage = Math.max(1, initialPage);

  let activeSearchQuery = '';
  let activeSearchMatchPage = -1;
  let activeSearchOcc = -1;
  const pageTextCache = new Map<number, string>();

  pagesEl.innerHTML = '';
  for (let p = 1; p <= totalPages; p++) {
    const wrap = document.createElement('div');
    wrap.className = 'pdf-page-wrap';
    wrap.dataset.page = String(p);
    wrap.style.width = `${Math.floor(baseW * currentScale)}px`;
    wrap.style.height = `${Math.floor(baseH * currentScale)}px`;
    pagesEl.appendChild(wrap);
    wraps.push(wrap);
  }

  const syncWrapSize = (pageNum: number) => {
    const wrap = wraps[pageNum - 1];
    const dim = pageDims[pageNum - 1];
    if (!wrap || !dim) return;
    wrap.style.width = `${Math.floor(dim.w * currentScale)}px`;
    wrap.style.height = `${Math.floor(dim.h * currentScale)}px`;
  };

  // Lazy batched geometry probe so mixed portrait/landscape pages never distort
  let geomCursor = 2;
  let geomTimer: number | undefined;
  const scheduleGeometryBatch = () => {
    if (destroyed || !pdfDoc || geomCursor > totalPages) return;
    geomTimer = window.setTimeout(async () => {
      if (destroyed || !pdfDoc) return;
      const end = Math.min(totalPages, geomCursor + GEOM_BATCH_SIZE - 1);
      for (let p = geomCursor; p <= end; p++) {
        if (destroyed || !pdfDoc) return;
        if (!measuredPages.has(p)) {
          try {
            const pg = await pdfDoc.getPage(p);
            const vp = pg.getViewport({ scale: 1 });
            pageDims[p - 1] = { w: vp.width, h: vp.height };
            measuredPages.add(p);
            syncWrapSize(p);
          } catch {
            // ignore page geom probe failure
          }
        }
      }
      geomCursor = end + 1;
      scheduleGeometryBatch();
    }, 60);
  };
  scheduleGeometryBatch();

  const evictFarPages = (center: number) => {
    for (const [pageNum] of renderedScale) {
      if (Math.abs(pageNum - center) > RETAIN_RADIUS) {
        const wrap = wraps[pageNum - 1];
        if (wrap) {
          const oldCanvas = wrap.querySelector('canvas');
          if (oldCanvas) {
            oldCanvas.width = 0;
            oldCanvas.height = 0;
          }
          wrap.replaceChildren();
        }
        renderedScale.delete(pageNum);
      }
    }
    for (const [pageNum, task] of activeTasks) {
      if (Math.abs(pageNum - center) > RETAIN_RADIUS) {
        try {
          task.cancel?.();
        } catch {
          // ignore cancellation errors
        }
        activeTasks.delete(pageNum);
      }
    }
  };

  const renderPage = async (pageNum: number) => {
    if (destroyed || !pdfDoc) return;
    const wrap = wraps[pageNum - 1];
    if (!wrap) return;
    const scaleSnapshot = currentScale;
    if (renderedScale.get(pageNum) === scaleSnapshot && wrap.querySelector('canvas')) return;

    try {
      const page = await pdfDoc.getPage(pageNum);
      if (destroyed) return;
      if (!measuredPages.has(pageNum)) {
        const vp1 = page.getViewport({ scale: 1 });
        pageDims[pageNum - 1] = { w: vp1.width, h: vp1.height };
        measuredPages.add(pageNum);
        syncWrapSize(pageNum);
      }

      const rasterScale = getOptimalRasterScale(scaleSnapshot);
      const viewport = page.getViewport({ scale: rasterScale });
      const textViewport = page.getViewport({ scale: scaleSnapshot });

      // Double-buffered offscreen canvas so existing canvas never flashes white during zoom
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.floor(viewport.width));
      canvas.height = Math.max(1, Math.floor(viewport.height));
      const ctx = canvas.getContext('2d', { alpha: false });
      if (ctx) {
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        const task = page.render({ canvasContext: ctx, viewport });
        activeTasks.set(pageNum, task);
        await task.promise;
        activeTasks.delete(pageNum);
      }

      if (destroyed || currentScale !== scaleSnapshot) {
        canvas.width = 0;
        canvas.height = 0;
        return;
      }

      const textLayer = document.createElement('div');
      textLayer.className = 'textLayer';
      textLayer.style.setProperty('--scale-factor', String(textViewport.scale));

      try {
        const textContent = normalizeLegacyTextContent(await page.getTextContent());
        if (destroyed) return;
        const plain = textContent.items.map((it) => it.str || '').join(' ').replace(/\s+/g, ' ').trim();
        pageTextCache.set(pageNum, plain);

        await pdfjsLib.renderTextLayer({
          textContentSource: textContent,
          container: textLayer,
          viewport: textViewport,
          textDivs: []
        }).promise;
        if (activeSearchQuery) {
          highlightTextLayerMatches(
            textLayer,
            activeSearchQuery,
            activeSearchMatchPage === pageNum ? activeSearchOcc : -1
          );
        }
      } catch {
        // non-fatal if text layer fails on scanned PDF
      }

      const prevCanvas = wrap.querySelector('canvas');
      if (prevCanvas) {
        prevCanvas.width = 0;
        prevCanvas.height = 0;
      }
      wrap.replaceChildren(canvas, textLayer);
      renderedScale.set(pageNum, scaleSnapshot);
    } catch {
      activeTasks.delete(pageNum);
    }
  };

  const pumpQueue = () => {
    if (destroyed) return;
    while (inFlightCount < MAX_CONCURRENT_RENDERS && renderQueue.length > 0) {
      // Focused rendering priority: closest to viewport center first
      renderQueue.sort((a, b) => Math.abs(a - lastCenterPage) - Math.abs(b - lastCenterPage));
      const nextPage = renderQueue.shift()!;
      queuedSet.delete(nextPage);
      if (Math.abs(nextPage - lastCenterPage) > RETAIN_RADIUS) continue;
      inFlightCount++;
      void renderPage(nextPage).finally(() => {
        inFlightCount--;
        pumpQueue();
      });
    }
  };

  const enqueuePage = (pageNum: number) => {
    if (destroyed || queuedSet.has(pageNum) || activeTasks.has(pageNum)) return;
    const wrap = wraps[pageNum - 1];
    if (renderedScale.get(pageNum) === currentScale && wrap?.querySelector('canvas')) return;
    queuedSet.add(pageNum);
    renderQueue.push(pageNum);
  };

  let rerenderTimer: number | undefined;
  let scrollRaf: number | undefined;
  const prefetchedPages = new Set<number>([1]);
  const prefetchAhead = (afterPage: number) => {
    if (destroyed || !pdfDoc || sourceKind === 'offline' || !isUnmeteredConnection()) return;
    const start = Math.min(totalPages, afterPage + RENDER_OVERSCAN + 1);
    const end = Math.min(totalPages, start + 1);
    for (let p = start; p <= end; p++) {
      if (prefetchedPages.has(p)) continue;
      prefetchedPages.add(p);
      void pdfDoc.getPage(p).catch(() => {});
    }
  };

  const computeVisibleWindow = () => {
    const top = container.scrollTop;
    const height = container.clientHeight || 600;
    const bottom = top + height;
    const mid = top + height / 2;

    let firstVisible = 1;
    let lastVisible = 1;
    let found = false;
    let bestMid = 1;
    let bestDist = Infinity;

    for (let i = 0; i < wraps.length; i++) {
      const w = wraps[i]!;
      const wt = w.offsetTop;
      const wh = w.offsetHeight;
      const wb = wt + wh;
      const dist = Math.abs(wt + wh / 2 - mid);
      if (dist < bestDist) {
        bestDist = dist;
        bestMid = i + 1;
      }
      if (wb >= top && wt <= bottom) {
        if (!found) {
          firstVisible = i + 1;
          found = true;
        }
        lastVisible = i + 1;
      }
    }

    lastCenterPage = bestMid;
    const from = Math.max(1, firstVisible - RENDER_OVERSCAN);
    const to = Math.min(totalPages, lastVisible + RENDER_OVERSCAN);
    for (let p = from; p <= to; p++) enqueuePage(p);
    evictFarPages(lastCenterPage);
    pumpQueue();
    prefetchAhead(lastVisible);
    onPageChange(firstVisible, totalPages);
  };

  const onScroll = () => {
    if (scrollRaf) return;
    scrollRaf = requestAnimationFrame(() => {
      scrollRaf = undefined;
      computeVisibleWindow();
    });
  };

  const setScale = (nextScale: number, focalX?: number | null, focalY?: number | null) => {
    const clamped = clampScale(nextScale);
    if (Math.abs(clamped - currentScale) < 0.005) return;
    const ratio = clamped / currentScale;

    const rect = container.getBoundingClientRect();
    const fx = typeof focalX === 'number' ? focalX - rect.left : container.clientWidth / 2;
    const fy = typeof focalY === 'number' ? focalY - rect.top : container.clientHeight / 2;
    const docAnchorX = container.scrollLeft + fx;
    const docAnchorY = container.scrollTop + fy;

    currentScale = clamped;
    for (let p = 1; p <= totalPages; p++) syncWrapSize(p);

    container.scrollLeft = Math.max(0, docAnchorX * ratio - fx);
    container.scrollTop = Math.max(0, docAnchorY * ratio - fy);
    onScaleChange(currentScale);

    window.clearTimeout(rerenderTimer);
    rerenderTimer = window.setTimeout(() => {
      renderedScale.clear();
      computeVisibleWindow();
    }, 110);
  };

  const gotoPage = (pageNum: number) => {
    const p = Math.max(1, Math.min(totalPages, pageNum));
    const wrap = wraps[p - 1];
    if (wrap) {
      container.scrollTop = Math.max(0, wrap.offsetTop - 8);
      computeVisibleWindow();
    }
  };

  const getPageText = async (pageNum: number): Promise<string> => {
    const p = Math.max(1, Math.min(totalPages, pageNum));
    const cached = pageTextCache.get(p);
    if (cached !== undefined) return cached;
    if (!pdfDoc) return '';
    const page = await pdfDoc.getPage(p);
    const content = normalizeLegacyTextContent(await page.getTextContent());
    const text = content.items.map((it) => it.str || '').join(' ').replace(/\s+/g, ' ').trim();
    pageTextCache.set(p, text);
    return text;
  };

  const searchInDocument = async (
    query: string,
    signal: AbortSignal,
    onMatches: (matches: PdfSearchMatch[], done: boolean) => void
  ): Promise<PdfSearchMatch[]> => {
    const clean = query.trim();
    activeSearchQuery = clean;
    if (!clean) {
      activeSearchMatchPage = -1;
      activeSearchOcc = -1;
      wraps.forEach((w) => {
        const tl = w.querySelector('.textLayer') as HTMLElement | null;
        if (tl) highlightTextLayerMatches(tl, '', -1);
      });
      onMatches([], true);
      return [];
    }

    const needle = clean.toLowerCase();
    const matches: PdfSearchMatch[] = [];

    for (let start = 1; start <= totalPages; start += SEARCH_BATCH_SIZE) {
      if (signal.aborted || destroyed) return matches;
      const end = Math.min(totalPages, start + SEARCH_BATCH_SIZE - 1);
      for (let p = start; p <= end; p++) {
        if (signal.aborted || destroyed) return matches;
        const text = await getPageText(p);
        const lower = text.toLowerCase();
        let pos = 0;
        let occ = 0;
        while (pos < lower.length) {
          const idx = lower.indexOf(needle, pos);
          if (idx === -1) break;
          const s = Math.max(0, idx - 24);
          const e = Math.min(text.length, idx + needle.length + 28);
          matches.push({ page: p, occurrenceInPage: occ, snippet: text.slice(s, e) });
          occ++;
          pos = idx + needle.length;
        }
      }
      onMatches(matches.slice(), end >= totalPages);
      // Yield between batches so reader scroll & typing stay responsive
      await new Promise((r) => window.setTimeout(r, 0));
    }

    wraps.forEach((w, idx) => {
      const tl = w.querySelector('.textLayer') as HTMLElement | null;
      if (tl) highlightTextLayerMatches(tl, clean, idx + 1 === activeSearchMatchPage ? activeSearchOcc : -1);
    });
    return matches;
  };

  const focusMatch = async (query: string, match: PdfSearchMatch | null): Promise<void> => {
    activeSearchQuery = query.trim();
    if (!match || !activeSearchQuery) {
      activeSearchMatchPage = -1;
      activeSearchOcc = -1;
      return;
    }
    activeSearchMatchPage = match.page;
    activeSearchOcc = match.occurrenceInPage;
    gotoPage(match.page);
    await renderPage(match.page);
    const wrap = wraps[match.page - 1];
    const tl = wrap?.querySelector('.textLayer') as HTMLElement | null;
    if (tl) {
      highlightTextLayerMatches(tl, activeSearchQuery, match.occurrenceInPage);
      const activeMark = tl.querySelector('mark.pdf-match.active') as HTMLElement | null;
      activeMark?.scrollIntoView({ block: 'center', behavior: 'auto' });
    }
  };

  const clearHighlights = () => {
    activeSearchQuery = '';
    activeSearchMatchPage = -1;
    activeSearchOcc = -1;
    wraps.forEach((w) => {
      const tl = w.querySelector('.textLayer') as HTMLElement | null;
      if (tl) highlightTextLayerMatches(tl, '', -1);
    });
  };

  // Pinch & wheel focal zoom handlers
  let initialPinchDist = 0;
  let initialPinchScale = currentScale;
  let pinchMidX: number | null = null;
  let pinchMidY: number | null = null;

  const onTouchStart = (e: TouchEvent) => {
    if (e.touches.length === 2) {
      const t0 = e.touches[0]!;
      const t1 = e.touches[1]!;
      initialPinchDist = Math.hypot(t0.clientX - t1.clientX, t0.clientY - t1.clientY);
      initialPinchScale = currentScale;
      pinchMidX = (t0.clientX + t1.clientX) / 2;
      pinchMidY = (t0.clientY + t1.clientY) / 2;
    }
  };
  const onTouchMove = (e: TouchEvent) => {
    if (e.touches.length === 2 && initialPinchDist > 0) {
      e.preventDefault();
      const t0 = e.touches[0]!;
      const t1 = e.touches[1]!;
      const dist = Math.hypot(t0.clientX - t1.clientX, t0.clientY - t1.clientY);
      pinchMidX = (t0.clientX + t1.clientX) / 2;
      pinchMidY = (t0.clientY + t1.clientY) / 2;
      setScale(initialPinchScale * (dist / initialPinchDist), pinchMidX, pinchMidY);
    }
  };
  const onTouchEnd = () => {
    initialPinchDist = 0;
    pinchMidX = null;
    pinchMidY = null;
  };
  const onWheel = (e: WheelEvent) => {
    if (e.ctrlKey || e.metaKey) {
      e.preventDefault();
      const factor = Math.exp(-e.deltaY * 0.004);
      setScale(currentScale * factor, e.clientX, e.clientY);
    }
  };

  container.addEventListener('scroll', onScroll, { passive: true });
  container.addEventListener('touchstart', onTouchStart, { passive: true });
  container.addEventListener('touchmove', onTouchMove, { passive: false });
  container.addEventListener('touchend', onTouchEnd, { passive: true });
  container.addEventListener('wheel', onWheel, { passive: false });

  if (initialPage > 1) {
    requestAnimationFrame(() => gotoPage(initialPage));
  } else {
    computeVisibleWindow();
  }

  const getOutline = async (): Promise<PdfOutlineItem[]> => {
    if (!pdfDoc?.getOutline) return [];
    try {
      const tree = await pdfDoc.getOutline();
      if (!tree || !tree.length) return [];
      const flat: PdfOutlineItem[] = [];
      const walk = async (nodes: PdfOutlineRawNode[], level: number) => {
        for (const n of nodes) {
          if (flat.length >= 120) return;
          let page: number | null = null;
          try {
            let destArr: unknown[] | null = null;
            if (typeof n.dest === 'string' && pdfDoc?.getDestination) {
              destArr = await pdfDoc.getDestination(n.dest);
            } else if (Array.isArray(n.dest)) {
              destArr = n.dest;
            }
            if (destArr?.[0] != null && pdfDoc?.getPageIndex) {
              const idx = await pdfDoc.getPageIndex(destArr[0]);
              if (Number.isInteger(idx) && idx >= 0) page = idx + 1;
            }
          } catch {
            // ignore unresolvable outline destination
          }
          if (n.title?.trim()) flat.push({ title: n.title.trim(), page, level });
          if (n.items?.length) await walk(n.items, level + 1);
        }
      };
      await walk(tree, 0);
      return flat;
    } catch {
      return [];
    }
  };

  return {
    totalPages,
    sourceKind,
    getScale: () => currentScale,
    setScale,
    getFitWidthScale,
    getFitHeightScale,
    gotoPage,
    getPageText,
    getOutline,
    searchInDocument,
    focusMatch,
    clearHighlights,
    getRenderedPageCount: () => renderedScale.size,
    destroy: () => {
      destroyed = true;
      window.clearTimeout(rerenderTimer);
      window.clearTimeout(geomTimer);
      if (scrollRaf) cancelAnimationFrame(scrollRaf);
      for (const task of activeTasks.values()) {
        try {
          task.cancel?.();
        } catch {
          // ignore
        }
      }
      activeTasks.clear();
      for (const wrap of wraps) {
        const cv = wrap.querySelector('canvas');
        if (cv) {
          cv.width = 0;
          cv.height = 0;
        }
      }
      renderedScale.clear();
      container.removeEventListener('scroll', onScroll);
      container.removeEventListener('touchstart', onTouchStart);
      container.removeEventListener('touchmove', onTouchMove);
      container.removeEventListener('touchend', onTouchEnd);
      container.removeEventListener('wheel', onWheel);
      void pdfDoc?.destroy();
      pdfDoc = null;
    }
  };
}
