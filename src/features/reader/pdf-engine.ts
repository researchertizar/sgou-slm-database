/** Memory-safe PDF.js engine with ephemeral byte preview, adaptive RAM scaling, and per-font legacy decoding. */
import { getWorkerBase } from '../../core/security';
import { isPdfMagicHeader, OFFLINE_CACHE_NAME } from '../../state/offline';
import { normalizeLegacyTextContent, type TextContentNormalizationStats } from './legacy-fonts';

export const MIN_SCALE = 0.4;
export const MAX_SCALE = 3.2;
const RETAIN_RADIUS = 3;
const MAX_CONCURRENT_RENDERS = 2;

export function clampScale(s: number): number {
  return Math.min(Math.max(s, MIN_SCALE), MAX_SCALE);
}

export function getOptimalRasterScale(scale: number): number {
  const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
  const mem = typeof navigator !== 'undefined' ? ((navigator as unknown as { deviceMemory?: number }).deviceMemory ?? 4) : 4;
  const maxScale = mem <= 2 ? 1.25 : mem <= 4 ? 2.0 : 2.8;
  return Math.max(0.85, Math.min(scale * Math.min(dpr, mem <= 4 ? 1.75 : 2.25), maxScale));
}

export function isUnmeteredConnection(): boolean {
  const conn = typeof navigator !== 'undefined'
    ? (navigator as unknown as { connection?: { effectiveType?: string; saveData?: boolean } }).connection
    : undefined;
  if (!conn) return true;
  if (conn.saveData) return false;
  const eff = (conn.effectiveType || '').toLowerCase();
  return eff !== 'slow-2g' && eff !== '2g';
}

export function buildSourceCandidates(rawUrl: string): string[] {
  if (rawUrl.startsWith('blob:') || rawUrl.startsWith('data:')) return [rawUrl];
  // Same-origin bundled assets (e.g. /assets/Facing_Sheets/*.pdf) never need the remote proxy!
  if (rawUrl.startsWith('/') && !rawUrl.startsWith('//')) return [rawUrl];
  const base = getWorkerBase();
  const list: string[] = [];
  if (base) list.push(`${base}?url=${encodeURIComponent(rawUrl)}&inline=1`);
  else if (typeof location !== 'undefined' && (location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
    list.push(`/api/download?url=${encodeURIComponent(rawUrl)}&inline=1`);
  }
  list.push(rawUrl);
  return Array.from(new Set(list));
}

interface PdfPageLike {
  getViewport(opts: { scale: number }): { width: number; height: number; scale: number };
  render(opts: { canvasContext: CanvasRenderingContext2D; viewport: unknown }): { promise: Promise<void>; cancel?: () => void };
  getTextContent(): Promise<{ items: Array<{ str?: string; fontName?: string; transform?: number[] }> }>;
  commonObjs?: { has?: (id: string) => boolean; get?: (id: string) => { name?: string } | undefined };
}

const WATERMARK_RE = /^(?:sgou|sngou|sree\s*narayana.*|open\s*university|blended\s*format)$/i;

/** Removes diagonal/oversized watermark spans (e.g. centered rotated "SGOU") from selectable text & search
 *  without touching the underlying PDF bytes, so students copy body paragraphs cleanly. */
function stripWatermarkItems<T extends { str?: string; transform?: number[] }>(items: T[]): T[] {
  return items.filter((it) => {
    const s = (it.str || '').trim();
    const tr = it.transform;
    if (!s || !tr || tr.length < 4) return true;
    const a = tr[0] ?? 1;
    const b = tr[1] ?? 0;
    const size = Math.hypot(a, b);
    const angle = Math.abs(Math.atan2(b, a));
    const isRotated = angle > 0.18 && angle < Math.PI - 0.18;
    if (isRotated && size >= 28) return false;
    if (isRotated && WATERMARK_RE.test(s.replace(/\s+/g, ' '))) return false;
    if (size >= 44 && WATERMARK_RE.test(s.replace(/\s+/g, ' '))) return false;
    return true;
  });
}

/** Optional client-side visual watermark dimmer: gently lifts mid/light neutral-gray low-chroma
 *  watermark pixels toward paper white while preserving dark body ink and colored diagrams. */
function applySoftWatermarkDim(ctx: CanvasRenderingContext2D, w: number, h: number): void {
  try {
    const img = ctx.getImageData(0, 0, w, h);
    const d = img.data;
    for (let i = 0; i < d.length; i += 4) {
      const r = d[i]!;
      const g = d[i + 1]!;
      const b = d[i + 2]!;
      const lum = 0.299 * r + 0.587 * g + 0.114 * b;
      const chroma = Math.max(r, g, b) - Math.min(r, g, b);
      // Only target neutral low-saturation gray watermarks (never touch dark text or colorful figures!)
      if (chroma <= 24 && lum >= 134 && lum < 252) {
        const t = Math.min(1, (lum - 134) / 72);
        const lift = t * t * (3 - 2 * t);
        const target = Math.min(255, lum + (255 - lum) * (0.62 + 0.38 * lift));
        d[i] = target;
        d[i + 1] = target;
        d[i + 2] = target;
      }
    }
    ctx.putImageData(img, 0, 0);
  } catch {
    // ignore tainted canvas edge case
  }
}

interface PdfDocLike {
  numPages: number;
  getPage(n: number): Promise<PdfPageLike>;
  getOutline?: () => Promise<Array<{ title?: string; dest?: string | unknown[] | null; items?: unknown[] }> | null>;
  destroy(): Promise<void> | void;
}

interface PdfJsLike {
  GlobalWorkerOptions: { workerSrc: string };
  getDocument(src: Record<string, unknown>): { promise: Promise<PdfDocLike>; onProgress?: (p: { loaded: number; total: number }) => void };
  renderTextLayer(params: Record<string, unknown>): { promise: Promise<void> };
}

let pdfJsPromise: Promise<PdfJsLike> | null = null;

export function loadPdfJsRuntime(): Promise<PdfJsLike> {
  const w = window as unknown as { pdfjsLib?: PdfJsLike };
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
      reject(new Error('Failed to load PDF viewer runtime'));
    };
    document.head.appendChild(script);
  });
  return pdfJsPromise;
}

export function preloadPdfRuntime(): void {
  if (!isUnmeteredConnection()) return;
  void loadPdfJsRuntime().catch(() => {});
}

export interface PdfSearchMatch {
  page: number;
  occurrence: number;
  snippet: string;
}

export interface PdfController {
  totalPages: number;
  sourceKind: 'ephemeral' | 'offline' | 'proxy' | 'direct';
  getScale: () => number;
  setScale: (next: number) => void;
  getFitWidthScale: () => number;
  gotoPage: (pageNum: number) => void;
  setDimWatermark: (on: boolean) => void;
  searchInDocument: (query: string, signal: AbortSignal, onProgress: (hits: PdfSearchMatch[], done: boolean) => void) => Promise<PdfSearchMatch[]>;
  clearHighlights: () => void;
  destroy: () => void;
}

function makeFontResolver(page: PdfPageLike): (fontName: string) => string | undefined {
  return (fontName: string) => {
    try {
      const objs = page.commonObjs;
      if (!objs?.get) return undefined;
      if (objs.has && !objs.has(fontName)) return undefined;
      return objs.get(fontName)?.name;
    } catch {
      return undefined;
    }
  };
}

export async function mountPdfDocument(params: {
  url: string;
  sourceBytes?: Uint8Array;
  container: HTMLElement;
  pagesEl: HTMLElement;
  initialPage: number;
  dimWatermark?: boolean;
  onStatus: (msg: string) => void;
  onPageChange: (page: number, total: number) => void;
  onScaleChange: (scale: number) => void;
  onLegacyDetected?: (stats: TextContentNormalizationStats) => void;
}): Promise<PdfController> {
  const { url, sourceBytes, container, pagesEl, initialPage, onStatus, onPageChange, onScaleChange, onLegacyDetected } = params;
  let dimWm = Boolean(params.dimWatermark);
  const pdfjs = await loadPdfJsRuntime();

  let pdfDoc: PdfDocLike | null = null;
  let sourceKind: 'ephemeral' | 'offline' | 'proxy' | 'direct' = 'direct';

  if (sourceBytes && sourceBytes.byteLength > 0) {
    // Ephemeral preview (Assignment Studio): ZERO cache lookup, ZERO proxy!
    sourceKind = 'ephemeral';
    onStatus('Opening preview…');
    pdfDoc = await pdfjs.getDocument({ data: sourceBytes.slice() }).promise;
  } else {
    let offlineBytes: Uint8Array | null = null;
    if (!url.startsWith('blob:') && 'caches' in window) {
      try {
        const cache = await caches.open(OFFLINE_CACHE_NAME);
        const hit = (await cache.match(url)) || (await cache.match(decodeURIComponent(url)));
        if (hit) {
          onStatus('Opening offline copy…');
          const bytes = new Uint8Array(await hit.arrayBuffer());
          if (isPdfMagicHeader(bytes)) {
            offlineBytes = bytes;
            sourceKind = 'offline';
          } else {
            await cache.delete(url).catch(() => {});
          }
        }
      } catch {
        // fallback to network
      }
    }

    if (offlineBytes) {
      pdfDoc = await pdfjs.getDocument({ data: offlineBytes }).promise;
    } else {
      const candidates = buildSourceCandidates(url);
      let lastErr: unknown;
      for (let i = 0; i < candidates.length; i++) {
        const cand = candidates[i]!;
        try {
          onStatus(i === 0 ? 'Loading PDF…' : 'Retrying direct stream…');
          const task = pdfjs.getDocument({
            url: cand,
            rangeChunkSize: 262144,
            disableAutoFetch: !cand.startsWith('blob:'),
            disableStream: false,
            disableRange: cand.startsWith('blob:')
          });
          task.onProgress = (p) => {
            if (p.total > 0) onStatus(`Loading PDF: ${Math.min(100, Math.round((p.loaded / p.total) * 100))}%`);
          };
          pdfDoc = await task.promise;
          sourceKind = cand.startsWith('blob:') ? 'ephemeral' : cand.includes('workers.dev') || cand.startsWith('/api/download') ? 'proxy' : 'direct';
          break;
        } catch (err) {
          lastErr = err;
        }
      }
      if (!pdfDoc) throw lastErr instanceof Error ? lastErr : new Error('Could not open PDF');
    }
  }

  const totalPages = pdfDoc.numPages;
  const p1 = await pdfDoc.getPage(1);
  const vp1 = p1.getViewport({ scale: 1 });
  const baseW = vp1.width;
  const baseH = vp1.height;

  const getFitWidthScale = (): number => {
    const availW = Math.max(260, container.clientWidth - 24);
    const targetW = window.innerWidth >= 1024 ? Math.min(availW, 860) : availW;
    return clampScale(targetW / baseW);
  };

  let currentScale = window.innerWidth >= 1024 ? Math.min(getFitWidthScale(), 1.35) : getFitWidthScale();
  onScaleChange(currentScale);

  let destroyed = false;
  let reportedLegacy = false;
  const wraps: HTMLElement[] = [];
  const renderedScale = new Map<number, number>();
  const activeTasks = new Map<number, { cancel?: () => void }>();
  const queue: number[] = [];
  const queued = new Set<number>();
  let inFlight = 0;
  let centerPage = Math.max(1, Math.min(totalPages, initialPage));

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

  const evictFarPages = (focus: number) => {
    for (const [pg] of Array.from(renderedScale.entries())) {
      if (Math.abs(pg - focus) > RETAIN_RADIUS) {
        activeTasks.get(pg)?.cancel?.();
        activeTasks.delete(pg);
        const w = wraps[pg - 1];
        if (w) w.innerHTML = '';
        renderedScale.delete(pg);
      }
    }
  };

  const pumpQueue = () => {
    if (destroyed) return;
    while (inFlight < MAX_CONCURRENT_RENDERS && queue.length > 0) {
      const pg = queue.shift()!;
      queued.delete(pg);
      if (renderedScale.get(pg) === currentScale) continue;
      inFlight++;
      void renderPage(pg).finally(() => {
        inFlight--;
        pumpQueue();
      });
    }
  };

  const schedulePage = (pg: number, priority = false) => {
    if (destroyed || pg < 1 || pg > totalPages) return;
    if (renderedScale.get(pg) === currentScale || queued.has(pg)) return;
    queued.add(pg);
    if (priority) queue.unshift(pg);
    else queue.push(pg);
    pumpQueue();
  };

  const renderPage = async (pg: number) => {
    const wrap = wraps[pg - 1];
    if (!wrap || destroyed || !pdfDoc) return;
    try {
      const page = await pdfDoc.getPage(pg);
      if (destroyed) return;
      const cssVp = page.getViewport({ scale: currentScale });
      wrap.style.width = `${Math.floor(cssVp.width)}px`;
      wrap.style.height = `${Math.floor(cssVp.height)}px`;

      const rasterScale = getOptimalRasterScale(currentScale);
      const rVp = page.getViewport({ scale: rasterScale });
      const canvas = document.createElement('canvas');
      canvas.width = Math.ceil(rVp.width);
      canvas.height = Math.ceil(rVp.height);
      const ctx = canvas.getContext('2d', { alpha: false });
      if (!ctx) return;

      const task = page.render({ canvasContext: ctx, viewport: rVp });
      activeTasks.set(pg, task);
      await task.promise;
      activeTasks.delete(pg);
      if (destroyed) return;
      if (dimWm) applySoftWatermarkDim(ctx, canvas.width, canvas.height);

      const textLayer = document.createElement('div');
      textLayer.className = 'textLayer';
      textLayer.style.setProperty('--scale-factor', String(cssVp.scale));
      wrap.innerHTML = '';
      wrap.appendChild(canvas);
      wrap.appendChild(textLayer);
      renderedScale.set(pg, currentScale);

      const rawText = await page.getTextContent();
      const cleanedRaw = { ...rawText, items: stripWatermarkItems(rawText.items ?? []) };
      const normalized = normalizeLegacyTextContent(cleanedRaw, makeFontResolver(page));
      if (!reportedLegacy && normalized.__legacyStats && normalized.__legacyStats.legacySpans > 0) {
        reportedLegacy = true;
        onLegacyDetected?.(normalized.__legacyStats);
      }
      if (!destroyed && typeof pdfjs.renderTextLayer === 'function') {
        await pdfjs.renderTextLayer({
          textContentSource: normalized,
          container: textLayer,
          viewport: cssVp,
          textDivs: []
        }).promise.catch(() => {});
      }
    } catch {
      activeTasks.delete(pg);
    }
  };

  const refreshAround = (focus: number) => {
    centerPage = Math.max(1, Math.min(totalPages, focus));
    evictFarPages(centerPage);
    schedulePage(centerPage, true);
    schedulePage(centerPage + 1, false);
    schedulePage(centerPage - 1, false);
  };

  const onScroll = () => {
    const midY = container.scrollTop + container.clientHeight * 0.4;
    let best = centerPage;
    let bestDist = Infinity;
    for (let i = 0; i < wraps.length; i++) {
      const w = wraps[i]!;
      const top = w.offsetTop;
      const dist = Math.abs(top + w.offsetHeight * 0.5 - midY);
      if (dist < bestDist) {
        bestDist = dist;
        best = i + 1;
      }
    }
    if (best !== centerPage) {
      onPageChange(best, totalPages);
      refreshAround(best);
    }
  };

  container.addEventListener('scroll', onScroll, { passive: true });

  const gotoPage = (pg: number) => {
    const target = Math.max(1, Math.min(totalPages, pg));
    const w = wraps[target - 1];
    if (w) container.scrollTop = Math.max(0, w.offsetTop - 72);
    onPageChange(target, totalPages);
    refreshAround(target);
  };

  const setScale = (next: number) => {
    const clamped = clampScale(next);
    if (Math.abs(clamped - currentScale) < 0.01) return;
    currentScale = clamped;
    onScaleChange(currentScale);
    for (let i = 0; i < wraps.length; i++) {
      const w = wraps[i]!;
      w.style.width = `${Math.floor(baseW * currentScale)}px`;
      w.style.height = `${Math.floor(baseH * currentScale)}px`;
    }
    renderedScale.clear();
    refreshAround(centerPage);
  };

  const clearHighlights = () => {
    pagesEl.querySelectorAll('mark.pdf-match').forEach((m) => {
      const parent = m.parentNode;
      if (parent) parent.replaceChild(document.createTextNode(m.textContent || ''), m);
    });
  };

  const searchInDocument = async (
    query: string,
    signal: AbortSignal,
    onProgress: (hits: PdfSearchMatch[], done: boolean) => void
  ): Promise<PdfSearchMatch[]> => {
    const needle = query.trim().toLowerCase();
    if (!needle || !pdfDoc) {
      onProgress([], true);
      return [];
    }
    const hits: PdfSearchMatch[] = [];
    for (let p = 1; p <= totalPages; p++) {
      if (signal.aborted || destroyed) return hits;
      const page = await pdfDoc.getPage(p);
      const raw = await page.getTextContent();
      const norm = normalizeLegacyTextContent({ ...raw, items: stripWatermarkItems(raw.items ?? []) }, makeFontResolver(page));
      const fullText = (norm.items ?? []).map((it) => it.str || '').join(' ');
      const lower = fullText.toLowerCase();
      let idx = 0;
      let occ = 0;
      while ((idx = lower.indexOf(needle, idx)) !== -1) {
        hits.push({ page: p, occurrence: occ++, snippet: fullText.slice(Math.max(0, idx - 24), idx + needle.length + 32) });
        idx += needle.length;
      }
      if (p % 6 === 0) onProgress([...hits], false);
    }
    onProgress([...hits], true);
    return hits;
  };

  // Initial mount jump
  gotoPage(initialPage);

  return {
    totalPages,
    sourceKind,
    getScale: () => currentScale,
    setScale,
    getFitWidthScale,
    gotoPage,
    setDimWatermark: (on: boolean) => {
      if (dimWm === on) return;
      dimWm = on;
      renderedScale.clear();
      refreshAround(centerPage);
    },
    searchInDocument,
    clearHighlights,
    destroy: () => {
      destroyed = true;
      container.removeEventListener('scroll', onScroll);
      activeTasks.forEach((t) => t.cancel?.());
      activeTasks.clear();
      queue.length = 0;
      queued.clear();
      renderedScale.clear();
      void pdfDoc?.destroy();
    }
  };
}
