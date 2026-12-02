import { getWorkerBase } from '../data/client';
import { isPdfMagicHeader, OFFLINE_CACHE_NAME } from '../offline/downloads';

export const MIN_SCALE = 0.35;
export const MAX_SCALE = 3.5;

export function clampScale(scale: number): number {
  return Math.min(Math.max(scale, MIN_SCALE), MAX_SCALE);
}

export function getOptimalRasterScale(
  scale: number,
  dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1,
  memoryTier = typeof navigator !== 'undefined' ? ((navigator as unknown as { deviceMemory?: number }).deviceMemory ?? 4) : 4,
  isMobile = typeof window !== 'undefined' ? window.innerWidth < 768 : false
): number {
  const maxScale = memoryTier <= 2 ? 1.25 : memoryTier <= 4 ? 1.5 : isMobile ? 3.0 : 4.0;
  const target = Math.min(scale * Math.min(dpr, memoryTier <= 4 ? 1.5 : 2.5), maxScale);
  return Math.max(target, 0.75);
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

interface PdfPageProxyLike {
  getViewport(opts: { scale: number }): { width: number; height: number; scale: number };
  render(opts: { canvasContext: CanvasRenderingContext2D; viewport: unknown }): { promise: Promise<void>; cancel?: () => void };
  getTextContent(): Promise<{ items: Array<{ str?: string }> }>;
}

interface PdfDocumentLike {
  numPages: number;
  getPage(num: number): Promise<PdfPageProxyLike>;
  destroy(): Promise<void> | void;
}

interface PdfJsLibLike {
  GlobalWorkerOptions: { workerSrc: string };
  getDocument(src: Record<string, unknown>): { promise: Promise<PdfDocumentLike>; onProgress?: (p: { loaded: number; total: number }) => void };
  renderTextLayer(params: Record<string, unknown>): { promise: Promise<void> };
}

let pdfJsPromise: Promise<PdfJsLibLike> | null = null;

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
        reject(new Error('PDF.js failed to initialize'));
        return;
      }
      w.pdfjsLib.GlobalWorkerOptions.workerSrc = '/pdfjs/pdf.worker.min.js';
      resolve(w.pdfjsLib);
    };
    script.onerror = () => reject(new Error('Failed to load PDF.js bundle'));
    document.head.appendChild(script);
  });
  return pdfJsPromise;
}

export interface PdfController {
  totalPages: number;
  getScale: () => number;
  setScale: (nextScale: number, focalX?: number | null, focalY?: number | null) => void;
  getFitWidthScale: () => number;
  getFitHeightScale: () => number;
  gotoPage: (pageNum: number) => void;
  getPageText: (pageNum: number) => Promise<string>;
  destroy: () => void;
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
  if ('caches' in window) {
    try {
      const cache = await caches.open(OFFLINE_CACHE_NAME);
      const match = (await cache.match(url)) || (await cache.match(decodeURIComponent(url)));
      if (match) {
        onStatus('Opening offline copy\u2026');
        const bytes = new Uint8Array(await match.arrayBuffer());
        if (isPdfMagicHeader(bytes)) {
          offlineBytes = bytes;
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
        onStatus(i === 0 ? 'Loading PDF\u2026' : 'Retrying via edge proxy\u2026');
        const task = pdfjsLib.getDocument({
          url: candidates[i],
          rangeChunkSize: 65536,
          disableAutoFetch: false,
          disableStream: false
        });
        task.onProgress = (p) => {
          if (p.total > 0) {
            onStatus(`Loading PDF: ${Math.min(100, Math.round((p.loaded / p.total) * 100))}%`);
          }
        };
        pdfDoc = await task.promise;
        break;
      } catch (err) {
        lastErr = err;
      }
    }
    if (!pdfDoc) throw lastErr instanceof Error ? lastErr : new Error('Could not open PDF');
  }

  const totalPages = pdfDoc.numPages;
  const firstPage = await pdfDoc.getPage(1);
  const baseViewport = firstPage.getViewport({ scale: 1 });
  const baseW = baseViewport.width;
  const baseH = baseViewport.height;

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

  const wraps: HTMLElement[] = [];
  const renderedScale = new Map<number, number>();
  const rendering = new Set<number>();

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

  const renderPage = async (pageNum: number) => {
    if (!pdfDoc || rendering.has(pageNum)) return;
    const wrap = wraps[pageNum - 1];
    if (!wrap) return;
    if (renderedScale.get(pageNum) === currentScale && wrap.querySelector('canvas')) return;

    rendering.add(pageNum);
    try {
      const page = await pdfDoc.getPage(pageNum);
      const rasterScale = getOptimalRasterScale(currentScale);
      const viewport = page.getViewport({ scale: rasterScale });
      const textViewport = page.getViewport({ scale: currentScale });

      const canvas = document.createElement('canvas');
      canvas.width = Math.floor(viewport.width);
      canvas.height = Math.floor(viewport.height);
      const ctx = canvas.getContext('2d');
      if (ctx) {
        await page.render({ canvasContext: ctx, viewport }).promise;
      }

      const textLayer = document.createElement('div');
      textLayer.className = 'textLayer';
      textLayer.style.setProperty('--scale-factor', String(textViewport.scale));

      wrap.innerHTML = '';
      wrap.appendChild(canvas);
      wrap.appendChild(textLayer);

      try {
        const textContent = await page.getTextContent();
        await pdfjsLib.renderTextLayer({
          textContentSource: textContent,
          container: textLayer,
          viewport: textViewport,
          textDivs: []
        }).promise;
      } catch {
        // non-fatal if text layer fails on scanned PDF
      }

      renderedScale.set(pageNum, currentScale);
    } finally {
      rendering.delete(pageNum);
    }
  };

  let rerenderTimer: number | undefined;
  const renderVisibleWindow = () => {
    const top = container.scrollTop;
    const bottom = top + container.clientHeight;
    let firstVisible = 1;
    let found = false;

    for (let i = 0; i < wraps.length; i++) {
      const w = wraps[i]!;
      const wt = w.offsetTop;
      const wb = wt + w.offsetHeight;
      if (wb >= top && wt <= bottom) {
        if (!found) {
          firstVisible = i + 1;
          found = true;
        }
        const from = Math.max(1, i);
        const to = Math.min(totalPages, i + 2);
        for (let p = from; p <= to; p++) void renderPage(p);
      }
    }
    onPageChange(firstVisible, totalPages);
  };

  const setScale = (nextScale: number, _focalX?: number | null, _focalY?: number | null) => {
    const clamped = clampScale(nextScale);
    if (Math.abs(clamped - currentScale) < 0.005) return;
    const ratio = clamped / currentScale;
    currentScale = clamped;
    const w = Math.floor(baseW * currentScale);
    const h = Math.floor(baseH * currentScale);
    wraps.forEach((wrap) => {
      wrap.style.width = `${w}px`;
      wrap.style.height = `${h}px`;
    });
    container.scrollLeft = Math.max(0, container.scrollLeft * ratio);
    container.scrollTop = Math.max(0, container.scrollTop * ratio);
    onScaleChange(currentScale);

    window.clearTimeout(rerenderTimer);
    rerenderTimer = window.setTimeout(() => {
      renderedScale.clear();
      renderVisibleWindow();
    }, 120);
  };

  const gotoPage = (pageNum: number) => {
    const p = Math.max(1, Math.min(totalPages, pageNum));
    const wrap = wraps[p - 1];
    if (wrap) {
      container.scrollTop = Math.max(0, wrap.offsetTop - 8);
      renderVisibleWindow();
    }
  };

  // Pinch & wheel zoom handlers
  let initialPinchDist = 0;
  let initialPinchScale = currentScale;
  const onTouchStart = (e: TouchEvent) => {
    if (e.touches.length === 2) {
      initialPinchDist = Math.hypot(
        e.touches[0]!.clientX - e.touches[1]!.clientX,
        e.touches[0]!.clientY - e.touches[1]!.clientY
      );
      initialPinchScale = currentScale;
    }
  };
  const onTouchMove = (e: TouchEvent) => {
    if (e.touches.length === 2 && initialPinchDist > 0) {
      e.preventDefault();
      const dist = Math.hypot(
        e.touches[0]!.clientX - e.touches[1]!.clientX,
        e.touches[0]!.clientY - e.touches[1]!.clientY
      );
      setScale(initialPinchScale * (dist / initialPinchDist));
    }
  };
  const onTouchEnd = () => {
    initialPinchDist = 0;
  };
  const onWheel = (e: WheelEvent) => {
    if (e.ctrlKey || e.metaKey) {
      e.preventDefault();
      const factor = Math.exp(-e.deltaY * 0.004);
      setScale(currentScale * factor, e.clientX, e.clientY);
    }
  };

  container.addEventListener('scroll', renderVisibleWindow, { passive: true });
  container.addEventListener('touchstart', onTouchStart, { passive: true });
  container.addEventListener('touchmove', onTouchMove, { passive: false });
  container.addEventListener('touchend', onTouchEnd, { passive: true });
  container.addEventListener('wheel', onWheel, { passive: false });

  if (initialPage > 1) {
    requestAnimationFrame(() => gotoPage(initialPage));
  } else {
    renderVisibleWindow();
  }

  return {
    totalPages,
    getScale: () => currentScale,
    setScale,
    getFitWidthScale,
    getFitHeightScale,
    gotoPage,
    getPageText: async (pageNum: number) => {
      if (!pdfDoc) return '';
      const page = await pdfDoc.getPage(Math.max(1, Math.min(totalPages, pageNum)));
      const content = await page.getTextContent();
      return content.items.map((it) => it.str || '').join(' ').replace(/\s+/g, ' ').trim();
    },
    destroy: () => {
      window.clearTimeout(rerenderTimer);
      container.removeEventListener('scroll', renderVisibleWindow);
      container.removeEventListener('touchstart', onTouchStart);
      container.removeEventListener('touchmove', onTouchMove);
      container.removeEventListener('touchend', onTouchEnd);
      container.removeEventListener('wheel', onWheel);
      void pdfDoc?.destroy();
      pdfDoc = null;
    }
  };
}
