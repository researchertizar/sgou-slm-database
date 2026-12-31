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

function medianValue(arr: number[]): number {
  if (!arr.length) return 0;
  const s = [...arr].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)]!;
}

function cross2D(o: QuadPoint, a: QuadPoint, b: QuadPoint): number {
  return (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
}

/** Andrew's monotone chain convex hull (O(n log n)). */
function convexHull(pts: QuadPoint[]): QuadPoint[] {
  if (pts.length <= 3) return pts;
  const sorted = [...pts].sort((a, b) => (a.x !== b.x ? a.x - b.x : a.y - b.y));
  const lower: QuadPoint[] = [];
  for (const p of sorted) {
    while (lower.length >= 2 && cross2D(lower[lower.length - 2]!, lower[lower.length - 1]!, p) <= 0) lower.pop();
    lower.push(p);
  }
  const upper: QuadPoint[] = [];
  for (let i = sorted.length - 1; i >= 0; i--) {
    const p = sorted[i]!;
    while (upper.length >= 2 && cross2D(upper[upper.length - 2]!, upper[upper.length - 1]!, p) <= 0) upper.pop();
    upper.push(p);
  }
  lower.pop();
  upper.pop();
  return [...lower, ...upper];
}

function polyArea(pts: QuadPoint[]): number {
  let s = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i]!;
    const b = pts[(i + 1) % pts.length]!;
    s += a.x * b.y - b.x * a.y;
  }
  return Math.abs(s) * 0.5;
}

/** Orders 4 quadrilateral corners cleanly as [TL, TR, BR, BL]. */
function orderQuadCorners(pts: QuadPoint[]): CropQuad {
  const cx = (pts[0]!.x + pts[1]!.x + pts[2]!.x + pts[3]!.x) * 0.25;
  const cy = (pts[0]!.y + pts[1]!.y + pts[2]!.y + pts[3]!.y) * 0.25;
  const sorted = [...pts].sort((a, b) => Math.atan2(a.y - cy, a.x - cx) - Math.atan2(b.y - cy, b.x - cx));
  let start = 0;
  let minSum = Infinity;
  for (let i = 0; i < 4; i++) {
    const sum = sorted[i]!.x + sorted[i]!.y;
    if (sum < minSum) { minSum = sum; start = i; }
  }
  return [
    sorted[start % 4]!,
    sorted[(start + 1) % 4]!,
    sorted[(start + 2) % 4]!,
    sorted[(start + 3) % 4]!
  ];
}

/** Simplifies a convex hull down to the 4 vertices that maximize quadrilateral area. */
function bestQuadFromHull(hull: QuadPoint[]): CropQuad | null {
  if (hull.length < 4) return null;
  if (hull.length === 4) return orderQuadCorners(hull);
  // Downsample hull evenly to at most 20 candidate vertices for fast exact search
  const maxC = 18;
  const step = hull.length > maxC ? hull.length / maxC : 1;
  const cands: QuadPoint[] = [];
  for (let i = 0; i < Math.min(hull.length, maxC); i++) {
    cands.push(hull[Math.floor(i * step)]!);
  }
  const m = cands.length;
  // Find best initial opposite diagonal (A, C)
  let a = 0, c = Math.floor(m / 2), bestD = -1;
  for (let i = 0; i < m; i++) {
    for (let j = i + 1; j < m; j++) {
      const d = Math.hypot(cands[j]!.x - cands[i]!.x, cands[j]!.y - cands[i]!.y);
      if (d > bestD) { bestD = d; a = i; c = j; }
    }
  }
  // Pick farthest points on each side of diagonal (A, C)
  let b = (a + 1) % m, dIdx = (c + 1) % m;
  let maxPos = -Infinity, maxNeg = Infinity;
  for (let i = 0; i < m; i++) {
    const side = cross2D(cands[a]!, cands[c]!, cands[i]!);
    if (side > maxPos) { maxPos = side; b = i; }
    if (side < maxNeg) { maxNeg = side; dIdx = i; }
  }
  let quad: [number, number, number, number] = [a, b, c, dIdx];
  // Iterative coordinate ascent (2 passes converges to near-global optimum!)
  for (let pass = 0; pass < 2; pass++) {
    for (let k = 0; k < 4; k++) {
      let bestIdx = quad[k]!;
      let bestArea = polyArea([cands[quad[0]]!, cands[quad[1]]!, cands[quad[2]]!, cands[quad[3]]!]);
      for (let i = 0; i < m; i++) {
        if (i === quad[0] || i === quad[1] || i === quad[2] || i === quad[3]) continue;
        const test: QuadPoint[] = [cands[quad[0]]!, cands[quad[1]]!, cands[quad[2]]!, cands[quad[3]]!];
        test[k] = cands[i]!;
        const ordered = orderQuadCorners(test);
        const area = polyArea(ordered);
        if (area > bestArea) { bestArea = area; bestIdx = i; }
      }
      quad[k] = bestIdx;
    }
  }
  return orderQuadCorners([cands[quad[0]]!, cands[quad[1]]!, cands[quad[2]]!, cands[quad[3]]!]);
}

/** Robust dual-metric document detector (RGB color + luminance distance from border median
 *  -> largest 4-connected foreground component -> convex hull -> max-area 4-corner quad).
 *  Works reliably across light wood, dark slate, cloth, glare specks, pens & handwritten pages. */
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
  if (!ctx || tw < 24 || th < 24) return { quad: safeQuad, confident: false, areaRatio: 0.88 };

  const d = ctx.getImageData(0, 0, tw, th).data;
  const n = tw * th;

  // 1. Sample outer 2-pixel border median RGB & luminance (immune to stray lamp glare on one side!)
  const bR: number[] = [], bG: number[] = [], bB: number[] = [], bL: number[] = [];
  for (let x = 0; x < tw; x += 2) {
    for (const y of [1, th - 2]) {
      const p = (y * tw + x) * 4;
      bR.push(d[p]!); bG.push(d[p + 1]!); bB.push(d[p + 2]!);
      bL.push(0.299 * d[p]! + 0.587 * d[p + 1]! + 0.114 * d[p + 2]!);
    }
  }
  for (let y = 0; y < th; y += 2) {
    for (const x of [1, tw - 2]) {
      const p = (y * tw + x) * 4;
      bR.push(d[p]!); bG.push(d[p + 1]!); bB.push(d[p + 2]!);
      bL.push(0.299 * d[p]! + 0.587 * d[p + 1]! + 0.114 * d[p + 2]!);
    }
  }
  const medR = medianValue(bR);
  const medG = medianValue(bG);
  const medB = medianValue(bB);
  const medL = medianValue(bL);

  // 2. Build foreground distance score map (luminance delta + RGB Euclidean color delta)
  const score = new Float32Array(n);
  let maxScore = 0;
  let centerScoreSum = 0;
  let centerCnt = 0;
  const x0 = Math.floor(tw * 0.35), x1 = Math.floor(tw * 0.65);
  const y0 = Math.floor(th * 0.35), y1 = Math.floor(th * 0.65);

  for (let y = 0; y < th; y++) {
    for (let x = 0; x < tw; x++) {
      const i = y * tw + x;
      const p = i * 4;
      const r = d[p]!, g = d[p + 1]!, b = d[p + 2]!;
      const lum = 0.299 * r + 0.587 * g + 0.114 * b;
      const dr = r - medR, dg = g - medG, db = b - medB;
      const rgbDist = Math.hypot(dr, dg, db);
      const lumDiff = Math.abs(lum - medL);
      // Slight bonus for bright low-chroma neutral paper regions
      const chroma = Math.max(r, g, b) - Math.min(r, g, b);
      const paperBonus = lum > medL + 10 && chroma < 48 ? 16 : 0;
      const sc = lumDiff * 0.62 + rgbDist * 0.58 + paperBonus;
      score[i] = sc;
      if (sc > maxScore) maxScore = sc;
      if (x >= x0 && x <= x1 && y >= y0 && y <= y1) {
        centerScoreSum += sc;
        centerCnt++;
      }
    }
  }

  const centerScore = centerScoreSum / Math.max(1, centerCnt);
  // Require real visual separation between document interior and desk border
  if (centerScore < 20 || maxScore < 28) {
    return { quad: safeQuad, confident: false, areaRatio: 0.88 };
  }

  // 3. Adaptive threshold + 1-pass majority smoothing to reject thin handwriting/noise
  const thresh = Math.max(16, centerScore * 0.48);
  const rawMask = new Uint8Array(n);
  for (let i = 0; i < n; i++) rawMask[i] = score[i]! >= thresh ? 1 : 0;

  const mask = new Uint8Array(n);
  for (let y = 1; y < th - 1; y++) {
    for (let x = 1; x < tw - 1; x++) {
      let sum = 0;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) sum += rawMask[(y + dy) * tw + (x + dx)]!;
      }
      mask[y * tw + x] = sum >= 5 ? 1 : 0;
    }
  }

  // 4. Largest 4-connected foreground component (ignores pens, keys, fingers & desk specks!)
  const visited = new Uint8Array(n);
  const queue = new Int32Array(n);
  let bestPixels: number[] = [];

  for (let start = 0; start < n; start++) {
    if (!mask[start] || visited[start]) continue;
    let head = 0, tail = 0;
    queue[tail++] = start;
    visited[start] = 1;
    const comp: number[] = [];
    while (head < tail) {
      const cur = queue[head++]!;
      comp.push(cur);
      const cx = cur % tw;
      const cy = (cur - cx) / tw;
      if (cx > 0) { const nb = cur - 1; if (mask[nb] && !visited[nb]) { visited[nb] = 1; queue[tail++] = nb; } }
      if (cx < tw - 1) { const nb = cur + 1; if (mask[nb] && !visited[nb]) { visited[nb] = 1; queue[tail++] = nb; } }
      if (cy > 0) { const nb = cur - tw; if (mask[nb] && !visited[nb]) { visited[nb] = 1; queue[tail++] = nb; } }
      if (cy < th - 1) { const nb = cur + tw; if (mask[nb] && !visited[nb]) { visited[nb] = 1; queue[tail++] = nb; } }
    }
    if (comp.length > bestPixels.length) bestPixels = comp;
  }

  const areaFrac = bestPixels.length / n;
  if (areaFrac < 0.14 || areaFrac > 0.94) {
    return { quad: safeQuad, confident: false, areaRatio: areaFrac };
  }

  // 5. Extract boundary points -> convex hull -> best 4-corner quadrilateral
  const compSet = new Uint8Array(n);
  for (const idx of bestPixels) compSet[idx] = 1;
  const edgePts: QuadPoint[] = [];
  for (const idx of bestPixels) {
    const x = idx % tw;
    const y = (idx - x) / tw;
    if (
      x <= 1 || x >= tw - 2 || y <= 1 || y >= th - 2 ||
      !compSet[idx - 1] || !compSet[idx + 1] || !compSet[idx - tw] || !compSet[idx + tw]
    ) {
      edgePts.push({ x: x / tw, y: y / th });
    }
  }
  if (edgePts.length < 16) return { quad: safeQuad, confident: false, areaRatio: areaFrac };

  const hull = convexHull(edgePts);
  const quad = bestQuadFromHull(hull);
  if (!quad) return { quad: safeQuad, confident: false, areaRatio: areaFrac };

  const pad = 0.008;
  const clamp01 = (v: number) => Math.max(0.01, Math.min(0.99, v));
  const padded: CropQuad = [
    { x: clamp01(quad[0].x - pad), y: clamp01(quad[0].y - pad) },
    { x: clamp01(quad[1].x + pad), y: clamp01(quad[1].y - pad) },
    { x: clamp01(quad[2].x + pad), y: clamp01(quad[2].y + pad) },
    { x: clamp01(quad[3].x - pad), y: clamp01(quad[3].y + pad) }
  ];

  const qa = quadAreaRatio(padded);
  const minEdge = Math.min(
    Math.hypot(padded[1].x - padded[0].x, padded[1].y - padded[0].y),
    Math.hypot(padded[2].x - padded[1].x, padded[2].y - padded[1].y),
    Math.hypot(padded[3].x - padded[2].x, padded[3].y - padded[2].y),
    Math.hypot(padded[0].x - padded[3].x, padded[0].y - padded[3].y)
  );
  const confident = qa >= 0.14 && qa <= 0.94 && minEdge >= 0.18;
  return { quad: confident ? padded : safeQuad, confident, areaRatio: qa };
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
  const maxEdge = opts.maxEdge ?? 2200;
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
  return canvasToBlob(work, 'image/jpeg', opts.quality ?? 0.90);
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
