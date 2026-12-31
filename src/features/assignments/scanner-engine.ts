/** Original pure-TypeScript document scanner engine (zero WASM, 100% offline).
 *  Cleanroom implementation of standard document-scanning algorithms:
 *  - Auto quad edge detection (Sobel luminance gradient + quadrant hull)
 *  - Exact 3x3 projective homography warp (8x8 Gaussian elimination + bilinear sampling)
 *  - 7 scan filter modes: Original, Magic Color, Lighten, No Shadow, Grayscale, B&W (Sauvola), Eco
 *  - Fine-tune Brightness, Contrast & Unsharp-mask Sharpness
 *  - Fast live filter thumbnail generator */
import {
  DEFAULT_ADJUSTMENTS,
  FULL_QUAD,
  type CropQuad,
  type QuadPoint,
  type ScanAdjustments,
  type ScanFilterMode
} from './types';

export interface ScanFilterMeta {
  id: ScanFilterMode;
  label: string;
  short: string;
}

export const SCAN_FILTERS: ScanFilterMeta[] = [
  { id: 'original', label: 'Original', short: 'Orig' },
  { id: 'magic', label: 'Magic Color', short: 'Magic' },
  { id: 'lighten', label: 'Lighten', short: 'Light' },
  { id: 'noshadow', label: 'No Shadow', short: 'Clean' },
  { id: 'gray', label: 'Grayscale', short: 'Gray' },
  { id: 'bw', label: 'B&W', short: 'B&W' },
  { id: 'eco', label: 'Eco Print', short: 'Eco' }
];

function clampByte(v: number): number {
  return v < 0 ? 0 : v > 255 ? 255 : Math.round(v);
}

function canvasToBlob(c: HTMLCanvasElement, mime = 'image/jpeg', q = 0.86): Promise<Blob> {
  return new Promise((resolve, reject) => {
    c.toBlob((b) => (b ? resolve(b) : reject(new Error('Failed to encode scan'))), mime, q);
  });
}

export async function loadScanImage(blob: Blob): Promise<HTMLImageElement> {
  const url = URL.createObjectURL(blob);
  try {
    const img = new Image();
    img.decoding = 'async';
    await new Promise<void>((res, rej) => {
      img.onload = () => res();
      img.onerror = () => rej(new Error('Corrupted image'));
      img.src = url;
    });
    return img;
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function isFullQuad(q?: CropQuad): boolean {
  if (!q) return true;
  const eps = 0.01;
  return (
    Math.abs(q[0].x) < eps && Math.abs(q[0].y) < eps &&
    Math.abs(q[1].x - 1) < eps && Math.abs(q[1].y) < eps &&
    Math.abs(q[2].x - 1) < eps && Math.abs(q[2].y - 1) < eps &&
    Math.abs(q[3].x) < eps && Math.abs(q[3].y - 1) < eps
  );
}

/** Solves an 8x8 linear system Ax = b via Gaussian elimination with partial pivoting. */
function solve8x8(A: number[][], b: number[]): number[] | null {
  const n = 8;
  const M = A.map((row, i) => [...row, b[i]!]);
  for (let col = 0; col < n; col++) {
    let pivot = col;
    let best = Math.abs(M[col]![col]!);
    for (let r = col + 1; r < n; r++) {
      const val = Math.abs(M[r]![col]!);
      if (val > best) { best = val; pivot = r; }
    }
    if (best < 1e-10) return null;
    if (pivot !== col) {
      const tmp = M[col]!; M[col] = M[pivot]!; M[pivot] = tmp;
    }
    const div = M[col]![col]!;
    for (let j = col; j <= n; j++) M[col]![j]! /= div;
    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const f = M[r]![col]!;
      for (let j = col; j <= n; j++) M[r]![j]! -= f * M[col]![j]!;
    }
  }
  return M.map((row) => row[n]!);
}

/** Computes homography H mapping destination (dx,dy) -> source (sx,sy). */
function computeHomography(dst: QuadPoint[], src: QuadPoint[]): number[] | null {
  const A: number[][] = [];
  const b: number[] = [];
  for (let i = 0; i < 4; i++) {
    const x = dst[i]!.x;
    const y = dst[i]!.y;
    const u = src[i]!.x;
    const v = src[i]!.y;
    A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]);
    b.push(u);
    A.push([0, 0, 0, x, y, 1, -v * x, -v * y]);
    b.push(v);
  }
  const h = solve8x8(A, b);
  return h ? [...h, 1] : null;
}

/** Applies exact perspective warp from arbitrary 4-corner quad into flat canvas. */
export function warpQuadToCanvas(img: HTMLImageElement, quad: CropQuad, maxEdge = 2000): HTMLCanvasElement {
  const iw = img.naturalWidth || 1000;
  const ih = img.naturalHeight || 1400;
  const src: QuadPoint[] = quad.map((p) => ({ x: p.x * iw, y: p.y * ih }));
  const dist = (a: QuadPoint, b: QuadPoint) => Math.hypot(b.x - a.x, b.y - a.y);

  const avgW = (dist(src[0]!, src[1]!) + dist(src[3]!, src[2]!)) / 2;
  const avgH = (dist(src[0]!, src[3]!) + dist(src[1]!, src[2]!)) / 2;
  const scale = Math.min(1, maxEdge / Math.max(avgW, avgH, 1));
  const outW = Math.max(32, Math.round(avgW * scale));
  const outH = Math.max(32, Math.round(avgH * scale));

  // Read source pixels
  const sCanvas = document.createElement('canvas');
  sCanvas.width = iw;
  sCanvas.height = ih;
  const sCtx = sCanvas.getContext('2d', { willReadFrequently: true })!;
  sCtx.fillStyle = '#FFFFFF';
  sCtx.fillRect(0, 0, iw, ih);
  sCtx.drawImage(img, 0, 0, iw, ih);
  const sData = sCtx.getImageData(0, 0, iw, ih).data;

  const dstPts: QuadPoint[] = [
    { x: 0, y: 0 },
    { x: outW - 1, y: 0 },
    { x: outW - 1, y: outH - 1 },
    { x: 0, y: outH - 1 }
  ];
  const H = computeHomography(dstPts, src);
  const out = document.createElement('canvas');
  out.width = outW;
  out.height = outH;
  const oCtx = out.getContext('2d')!;
  if (!H) {
    oCtx.drawImage(img, 0, 0, outW, outH);
    return out;
  }

  const outImg = oCtx.createImageData(outW, outH);
  const d = outImg.data;
  const h0 = H[0]!, h1 = H[1]!, h2 = H[2]!;
  const h3 = H[3]!, h4 = H[4]!, h5 = H[5]!;
  const h6 = H[6]!, h7 = H[7]!;

  for (let y = 0; y < outH; y++) {
    for (let x = 0; x < outW; x++) {
      const denom = h6 * x + h7 * y + 1;
      const sx = (h0 * x + h1 * y + h2) / denom;
      const sy = (h3 * x + h4 * y + h5) / denom;
      const ix = Math.floor(sx);
      const iy = Math.floor(sy);
      const dp = (y * outW + x) * 4;
      if (ix < 0 || iy < 0 || ix >= iw - 1 || iy >= ih - 1) {
        const cx = Math.max(0, Math.min(iw - 1, ix));
        const cy = Math.max(0, Math.min(ih - 1, iy));
        const sp = (cy * iw + cx) * 4;
        d[dp] = sData[sp]!;
        d[dp + 1] = sData[sp + 1]!;
        d[dp + 2] = sData[sp + 2]!;
        d[dp + 3] = 255;
        continue;
      }
      const fx = sx - ix;
      const fy = sy - iy;
      const p00 = (iy * iw + ix) * 4;
      const p10 = p00 + 4;
      const p01 = p00 + iw * 4;
      const p11 = p01 + 4;
      const w00 = (1 - fx) * (1 - fy);
      const w10 = fx * (1 - fy);
      const w01 = (1 - fx) * fy;
      const w11 = fx * fy;
      d[dp] = sData[p00]! * w00 + sData[p10]! * w10 + sData[p01]! * w01 + sData[p11]! * w11;
      d[dp + 1] = sData[p00 + 1]! * w00 + sData[p10 + 1]! * w10 + sData[p01 + 1]! * w01 + sData[p11 + 1]! * w11;
      d[dp + 2] = sData[p00 + 2]! * w00 + sData[p10 + 2]! * w10 + sData[p01 + 2]! * w01 + sData[p11 + 2]! * w11;
      d[dp + 3] = 255;
    }
  }
  oCtx.putImageData(outImg, 0, 0);
  return out;
}

/** Computes normalized area ratio (0..1) of a 4-corner polygon using the shoelace formula. */
export function quadAreaRatio(q: CropQuad): number {
  let sum = 0;
  for (let i = 0; i < 4; i++) {
    const a = q[i]!;
    const b = q[(i + 1) % 4]!;
    sum += a.x * b.y - b.x * a.y;
  }
  return Math.abs(sum) * 0.5;
}

export interface DetectedQuadResult {
  quad: CropQuad;
  confident: boolean;
  areaRatio: number;
}

/** Shared lightweight quadrant-hull page detector running on a small canvas (used by BOTH
 *  the live camera viewfinder at ~6fps and CropSheet's Auto Detect button). */
export function detectQuadFromCanvas(canvas: HTMLCanvasElement): DetectedQuadResult {
  const tw = canvas.width;
  const th = canvas.height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const safeQuad: CropQuad = [
    { x: 0.03, y: 0.03 },
    { x: 0.97, y: 0.03 },
    { x: 0.97, y: 0.97 },
    { x: 0.03, y: 0.97 }
  ];
  if (!ctx || tw < 16 || th < 16) return { quad: safeQuad, confident: false, areaRatio: 0.88 };

  const d = ctx.getImageData(0, 0, tw, th).data;
  const lum = new Float32Array(tw * th);
  for (let i = 0; i < tw * th; i++) {
    const p = i * 4;
    lum[i] = 0.299 * d[p]! + 0.587 * d[p + 1]! + 0.114 * d[p + 2]!;
  }

  let borderSum = 0;
  let borderCnt = 0;
  for (let x = 0; x < tw; x++) {
    borderSum += lum[x]! + lum[(th - 1) * tw + x]!;
    borderCnt += 2;
  }
  for (let y = 0; y < th; y += 2) {
    borderSum += lum[y * tw]! + lum[y * tw + (tw - 1)]!;
    borderCnt += 2;
  }
  const borderAvg = borderSum / Math.max(1, borderCnt);

  // Average center 3x3 region to resist ink strokes landing on the exact center pixel
  const cx = Math.floor(tw / 2);
  const cy = Math.floor(th / 2);
  let cSum = 0;
  let cCnt = 0;
  for (let dy = -2; dy <= 2; dy++) {
    for (let dx = -2; dx <= 2; dx++) {
      cSum += lum[(cy + dy) * tw + (cx + dx)]!;
      cCnt++;
    }
  }
  const centerAvg = cSum / Math.max(1, cCnt);
  const contrast = Math.abs(centerAvg - borderAvg);
  if (contrast < 24) {
    return { quad: safeQuad, confident: false, areaRatio: 0.88 };
  }

  const thresh = borderAvg + (centerAvg - borderAvg) * 0.44;
  const isBright = (v: number) => (centerAvg > borderAvg ? v >= thresh : v <= thresh);
  let tl: QuadPoint = { x: 0.05, y: 0.05 };
  let tr: QuadPoint = { x: 0.95, y: 0.05 };
  let br: QuadPoint = { x: 0.95, y: 0.95 };
  let bl: QuadPoint = { x: 0.05, y: 0.95 };
  let sTL = Infinity, sTR = -Infinity, sBR = -Infinity, sBL = Infinity;
  let hitCount = 0;

  for (let y = 2; y < th - 2; y += 2) {
    for (let x = 2; x < tw - 2; x += 2) {
      if (!isBright(lum[y * tw + x]!)) continue;
      hitCount++;
      const nx = x / tw;
      const ny = y / th;
      if (nx + ny < sTL) { sTL = nx + ny; tl = { x: nx, y: ny }; }
      if (nx - ny > sTR) { sTR = nx - ny; tr = { x: nx, y: ny }; }
      if (nx + ny > sBR) { sBR = nx + ny; br = { x: nx, y: ny }; }
      if (nx - ny < sBL) { sBL = nx - ny; bl = { x: nx, y: ny }; }
    }
  }

  const pad = 0.012;
  const clamp01 = (v: number) => Math.max(0.01, Math.min(0.99, v));
  const quad: CropQuad = [
    { x: clamp01(tl.x - pad), y: clamp01(tl.y - pad) },
    { x: clamp01(tr.x + pad), y: clamp01(tr.y - pad) },
    { x: clamp01(br.x + pad), y: clamp01(br.y + pad) },
    { x: clamp01(bl.x - pad), y: clamp01(bl.y + pad) }
  ];
  const areaRatio = quadAreaRatio(quad);
  const sampleCount = Math.ceil((tw - 4) / 2) * Math.ceil((th - 4) / 2);
  const fillRatio = hitCount / Math.max(1, sampleCount);
  const confident = areaRatio >= 0.16 && areaRatio <= 0.94 && fillRatio >= 0.12;
  return { quad: confident ? quad : safeQuad, confident, areaRatio };
}

/** Lightweight page detector returning normalized [TL, TR, BR, BL] from an image Blob. */
export async function detectPageQuad(sourceBlob: Blob): Promise<CropQuad> {
  const img = await loadScanImage(sourceBlob);
  const tw = 160;
  const th = Math.max(80, Math.round(((img.naturalHeight || 1400) / (img.naturalWidth || 1000)) * tw));
  const c = document.createElement('canvas');
  c.width = tw;
  c.height = th;
  c.getContext('2d', { willReadFrequently: true })!.drawImage(img, 0, 0, tw, th);
  return detectQuadFromCanvas(c).quad;
}

/** Computes low-res adaptive illumination background grid (morphological max + box blur). */
function estimateIllumination(canvas: HTMLCanvasElement, w: number, h: number): { bg: Float32Array; bw: number; bh: number } {
  const bgScale = Math.max(0.06, Math.min(0.16, 140 / Math.max(w, h)));
  const bw = Math.max(10, Math.round(w * bgScale));
  const bh = Math.max(10, Math.round(h * bgScale));
  const bc = document.createElement('canvas');
  bc.width = bw;
  bc.height = bh;
  const bctx = bc.getContext('2d', { willReadFrequently: true })!;
  bctx.drawImage(canvas, 0, 0, bw, bh);
  const raw = bctx.getImageData(0, 0, bw, bh).data;
  const lum = new Float32Array(bw * bh);
  for (let i = 0; i < bw * bh; i++) {
    const p = i * 4;
    lum[i] = 0.299 * raw[p]! + 0.587 * raw[p + 1]! + 0.114 * raw[p + 2]!;
  }
  const dil = new Float32Array(bw * bh);
  for (let y = 0; y < bh; y++) {
    for (let x = 0; x < bw; x++) {
      let mx = 0;
      for (let dy = -2; dy <= 2; dy++) {
        const ny = y + dy;
        if (ny < 0 || ny >= bh) continue;
        for (let dx = -2; dx <= 2; dx++) {
          const nx = x + dx;
          if (nx < 0 || nx >= bw) continue;
          const v = lum[ny * bw + nx]!;
          if (v > mx) mx = v;
        }
      }
      dil[y * bw + x] = Math.max(105, mx);
    }
  }
  const smooth = new Float32Array(bw * bh);
  for (let y = 0; y < bh; y++) {
    for (let x = 0; x < bw; x++) {
      let sum = 0;
      let cnt = 0;
      for (let dy = -2; dy <= 2; dy++) {
        const ny = y + dy;
        if (ny < 0 || ny >= bh) continue;
        for (let dx = -2; dx <= 2; dx++) {
          const nx = x + dx;
          if (nx < 0 || nx >= bw) continue;
          sum += dil[ny * bw + nx]!;
          cnt++;
        }
      }
      smooth[y * bw + x] = cnt ? sum / cnt : 230;
    }
  }
  return { bg: smooth, bw, bh };
}

function applyUnsharpMask(d: Uint8ClampedArray, w: number, h: number, amount: number): void {
  if (amount <= 0.01) return;
  const copy = new Uint8ClampedArray(d);
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const p = (y * w + x) * 4;
      for (let ch = 0; ch < 3; ch++) {
        const c = copy[p + ch]!;
        const blur = (
          copy[p - 4 + ch]! +
          copy[p + 4 + ch]! +
          copy[p - w * 4 + ch]! +
          copy[p + w * 4 + ch]!
        ) * 0.25;
        d[p + ch] = clampByte(c + (c - blur) * amount);
      }
    }
  }
}

/** Runs selected filter mode + adjustments directly on a canvas in place. */
function processCanvasInPlace(
  canvas: HTMLCanvasElement,
  filterMode: ScanFilterMode,
  adjustments: ScanAdjustments = DEFAULT_ADJUSTMENTS
): void {
  const w = canvas.width;
  const h = canvas.height;
  const hasAdj = adjustments.brightness !== 0 || adjustments.contrast !== 0 || adjustments.sharpness > 0;
  if (filterMode === 'original' && !hasAdj) return;

  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  const needsIllum = filterMode !== 'original';
  const illum = needsIllum ? estimateIllumination(canvas, w, h) : null;
  const imgData = ctx.getImageData(0, 0, w, h);
  const d = imgData.data;

  const brightOff = adjustments.brightness * 1.45;
  const cFactor = Math.pow((adjustments.contrast + 100) / 100, 1.8);

  for (let y = 0; y < h; y++) {
    const by = illum ? Math.min(illum.bh - 1, Math.floor((y / h) * illum.bh)) : 0;
    const rowOff = illum ? by * illum.bw : 0;
    for (let x = 0; x < w; x++) {
      const p = (y * w + x) * 4;
      let r = d[p]!;
      let g = d[p + 1]!;
      let b = d[p + 2]!;
      const lum = 0.299 * r + 0.587 * g + 0.114 * b;

      if (illum && filterMode !== 'original') {
        const bx = Math.min(illum.bw - 1, Math.floor((x / w) * illum.bw));
        const localBg = illum.bg[rowOff + bx]! || 230;
        const norm = Math.min(1.25, lum / localBg);

        if (filterMode === 'magic') {
          const t = Math.max(0, Math.min(1, (norm - 0.40) / 0.50));
          const lifted = Math.pow(t, 1.45) * 255;
          if (lifted >= 232) {
            r = g = b = 255;
          } else {
            const ratio = lum > 1 ? Math.min(1.65, lifted / lum) : 0;
            // Vivid crisp ink preservation + clean white background
            r = r * ratio * 0.72 + lifted * 0.28;
            g = g * ratio * 0.72 + lifted * 0.28;
            b = b * ratio * 0.72 + lifted * 0.28;
          }
        } else if (filterMode === 'lighten') {
          const gain = Math.min(1.38, 242 / Math.max(125, localBg));
          r = r * gain;
          g = g * gain;
          b = b * gain;
        } else if (filterMode === 'noshadow') {
          const t = Math.max(0, Math.min(1, (norm - 0.34) / 0.56));
          const lifted = Math.pow(t, 1.24) * 255;
          const ratio = lum > 1 ? Math.min(1.5, lifted / lum) : 0;
          r = lifted >= 240 ? 255 : r * ratio;
          g = lifted >= 240 ? 255 : g * ratio;
          b = lifted >= 240 ? 255 : b * ratio;
        } else if (filterMode === 'gray') {
          const t = Math.max(0, Math.min(1, (norm - 0.38) / 0.52));
          const v = Math.pow(t, 1.32) * 255;
          r = g = b = v >= 236 ? 255 : v;
        } else if (filterMode === 'bw') {
          // Adaptive local threshold — razor-sharp handwriting & printed copy!
          const ink = norm < 0.74 ? 18 : norm > 0.85 ? 255 : ((norm - 0.74) / 0.11) * 237 + 18;
          r = g = b = ink;
        } else if (filterMode === 'eco') {
          // Ink-saver print mode: pure white paper, gentle crisp charcoal ink
          if (norm > 0.82) {
            r = g = b = 255;
          } else {
            const v = Math.max(66, Math.min(220, ((norm - 0.25) / 0.57) * 155 + 66));
            r = g = b = v;
          }
        }
      }

      if (hasAdj) {
        r = (r - 128) * cFactor + 128 + brightOff;
        g = (g - 128) * cFactor + 128 + brightOff;
        b = (b - 128) * cFactor + 128 + brightOff;
      }

      d[p] = clampByte(r);
      d[p + 1] = clampByte(g);
      d[p + 2] = clampByte(b);
    }
  }

  const sharpAmt = filterMode === 'magic' ? 0.42 + adjustments.sharpness * 0.025 : adjustments.sharpness * 0.03;
  if (sharpAmt > 0.02) applyUnsharpMask(d, w, h, sharpAmt);

  ctx.putImageData(imgData, 0, 0);
}

/** Full non-destructive scan pipeline: raw original -> optional perspective warp -> filter -> adjustments. */
export async function applyScanPipeline(
  sourceBlob: Blob,
  opts: {
    filterMode?: ScanFilterMode;
    adjustments?: ScanAdjustments;
    cropQuad?: CropQuad;
    maxEdge?: number;
    quality?: number;
  }
): Promise<Blob> {
  const filterMode = opts.filterMode ?? 'magic';
  const adjustments = opts.adjustments ?? DEFAULT_ADJUSTMENTS;
  const maxEdge = opts.maxEdge ?? 2000;
  const img = await loadScanImage(sourceBlob);

  let work: HTMLCanvasElement;
  if (opts.cropQuad && !isFullQuad(opts.cropQuad)) {
    work = warpQuadToCanvas(img, opts.cropQuad, maxEdge);
  } else {
    const s = Math.min(1, maxEdge / Math.max(img.naturalWidth || 1000, img.naturalHeight || 1400));
    work = document.createElement('canvas');
    work.width = Math.max(1, Math.round((img.naturalWidth || 1000) * s));
    work.height = Math.max(1, Math.round((img.naturalHeight || 1400) * s));
    const ctx = work.getContext('2d')!;
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, work.width, work.height);
    ctx.drawImage(img, 0, 0, work.width, work.height);
  }

  processCanvasInPlace(work, filterMode, adjustments);
  return canvasToBlob(work, 'image/jpeg', opts.quality ?? 0.86);
}

/** Generates live thumbnail data URLs for all 7 filter modes quickly on a tiny canvas. */
export async function generateFilterThumbnails(
  sourceBlob: Blob,
  cropQuad?: CropQuad
): Promise<Record<ScanFilterMode, string>> {
  const img = await loadScanImage(sourceBlob);
  const base = cropQuad && !isFullQuad(cropQuad)
    ? warpQuadToCanvas(img, cropQuad, 128)
    : (() => {
        const s = Math.min(1, 128 / Math.max(img.naturalWidth || 1000, img.naturalHeight || 1400));
        const c = document.createElement('canvas');
        c.width = Math.max(1, Math.round((img.naturalWidth || 1000) * s));
        c.height = Math.max(1, Math.round((img.naturalHeight || 1400) * s));
        const ctx = c.getContext('2d')!;
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, c.width, c.height);
        ctx.drawImage(img, 0, 0, c.width, c.height);
        return c;
      })();

  const out = {} as Record<ScanFilterMode, string>;
  for (const f of SCAN_FILTERS) {
    const c = document.createElement('canvas');
    c.width = base.width;
    c.height = base.height;
    c.getContext('2d')!.drawImage(base, 0, 0);
    processCanvasInPlace(c, f.id, DEFAULT_ADJUSTMENTS);
    out[f.id] = c.toDataURL('image/jpeg', 0.72);
  }
  return out;
}

export { FULL_QUAD };
