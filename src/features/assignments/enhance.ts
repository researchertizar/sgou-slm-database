/** Pure TypeScript canvas helpers: non-destructive scan enhancement, signature background removal,
 *  thumbnails, rotation baking, PDF page splitting via bundled PDF.js, and sample notebook pages. */
import { loadPdfJsRuntime } from '../reader/pdf-engine';
import type { ExportQuality, PageRotation } from './types';

function clampByte(v: number): number {
  return v < 0 ? 0 : v > 255 ? 255 : Math.round(v);
}

function canvasToBlob(canvas: HTMLCanvasElement, mime = 'image/jpeg', quality = 0.82): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error('Failed to encode image'))),
      mime,
      quality
    );
  });
}

async function loadImageFromBlob(blob: Blob): Promise<HTMLImageElement> {
  const url = URL.createObjectURL(blob);
  try {
    const img = new Image();
    img.decoding = 'async';
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error('Unsupported or corrupted image file'));
      img.src = url;
    });
    return img;
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function readImageSize(blob: Blob): Promise<{ width: number; height: number; thumb: Blob }> {
  const img = await loadImageFromBlob(blob);
  const width = img.naturalWidth || 1000;
  const height = img.naturalHeight || 1400;
  const maxThumb = 420;
  const scale = Math.min(1, maxThumb / Math.max(width, height));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(width * scale));
  c.height = Math.max(1, Math.round(height * scale));
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.drawImage(img, 0, 0, c.width, c.height);
  const thumb = await canvasToBlob(c, 'image/jpeg', 0.72);
  return { width, height, thumb };
}

/** Opt-in illumination normalization + contrast stretch (CamScanner-style, zero WASM). */
export async function enhanceDocumentBlob(sourceBlob: Blob): Promise<Blob> {
  const img = await loadImageFromBlob(sourceBlob);
  const srcW = img.naturalWidth || 1000;
  const srcH = img.naturalHeight || 1400;
  const maxEdge = 2000;
  const s = Math.min(1, maxEdge / Math.max(srcW, srcH));
  const w = Math.max(1, Math.round(srcW * s));
  const h = Math.max(1, Math.round(srcH * s));

  const work = document.createElement('canvas');
  work.width = w;
  work.height = h;
  const ctx = work.getContext('2d', { willReadFrequently: true })!;
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(img, 0, 0, w, h);

  // 1) Low-res background estimation via box-blurred downscale (approximates paper illumination).
  const bgScale = Math.max(0.06, Math.min(0.16, 160 / Math.max(w, h)));
  const bw = Math.max(12, Math.round(w * bgScale));
  const bh = Math.max(12, Math.round(h * bgScale));
  const bgCanvas = document.createElement('canvas');
  bgCanvas.width = bw;
  bgCanvas.height = bh;
  const bctx = bgCanvas.getContext('2d', { willReadFrequently: true })!;
  bctx.drawImage(work, 0, 0, bw, bh);
  const bgRaw = bctx.getImageData(0, 0, bw, bh).data;
  const bgLum = new Float32Array(bw * bh);
  for (let i = 0; i < bw * bh; i++) {
    const p = i * 4;
    bgLum[i] = 0.299 * bgRaw[p]! + 0.587 * bgRaw[p + 1]! + 0.114 * bgRaw[p + 2]!;
  }
  // 2-pass morphological max (dilates paper past dark handwriting strokes) + gentle smooth.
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
          const v = bgLum[ny * bw + nx]!;
          if (v > mx) mx = v;
        }
      }
      dil[y * bw + x] = Math.max(110, mx);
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

  // 2) Divide pixels by local paper illumination & stretch ink contrast cleanly.
  const imgData = ctx.getImageData(0, 0, w, h);
  const d = imgData.data;
  for (let y = 0; y < h; y++) {
    const by = Math.min(bh - 1, Math.floor((y / h) * bh));
    const rowOff = by * bw;
    for (let x = 0; x < w; x++) {
      const bx = Math.min(bw - 1, Math.floor((x / w) * bw));
      const localBg = smooth[rowOff + bx]! || 230;
      const p = (y * w + x) * 4;
      const r = d[p]!;
      const g = d[p + 1]!;
      const b = d[p + 2]!;
      const lum = 0.299 * r + 0.587 * g + 0.114 * b;
      const norm = Math.min(1.2, lum / localBg);
      const blackPt = 0.42;
      const whitePt = 0.90;
      const t = Math.max(0, Math.min(1, (norm - blackPt) / (whitePt - blackPt)));
      const lifted = Math.pow(t, 1.38) * 255;
      if (lifted >= 234) {
        d[p] = 255;
        d[p + 1] = 255;
        d[p + 2] = 255;
      } else {
        // Preserve subtle blue/black ink hue while flattening paper shadows
        const ratio = lum > 1 ? Math.min(1.6, lifted / lum) : 0;
        const mix = 0.42; // blend crisp grayscale contrast with gentle ink hue
        d[p] = clampByte(lifted * (1 - mix) + r * ratio * mix);
        d[p + 1] = clampByte(lifted * (1 - mix) + g * ratio * mix);
        d[p + 2] = clampByte(lifted * (1 - mix) + b * ratio * mix);
      }
    }
  }
  ctx.putImageData(imgData, 0, 0);
  return canvasToBlob(work, 'image/jpeg', 0.86);
}

/** Signature photo background removal + alpha matting + tight auto-crop. */
export async function cleanSignatureBlob(
  sourceBlob: Blob,
  strength: 'light' | 'normal' | 'strong' = 'normal'
): Promise<Blob> {
  const img = await loadImageFromBlob(sourceBlob);
  const maxW = 900;
  const s = Math.min(1, maxW / Math.max(img.naturalWidth || 600, img.naturalHeight || 200));
  const w = Math.max(1, Math.round((img.naturalWidth || 600) * s));
  const h = Math.max(1, Math.round((img.naturalHeight || 200) * s));
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(img, 0, 0, w, h);

  const id = ctx.getImageData(0, 0, w, h);
  const d = id.data;
  const lums: number[] = [];
  for (let i = 0; i < d.length; i += 16) {
    lums.push(0.299 * d[i]! + 0.587 * d[i + 1]! + 0.114 * d[i + 2]!);
  }
  lums.sort((a, b) => a - b);
  const paperLum = Math.max(140, lums[Math.floor(lums.length * 0.78)] ?? 220);

  const lowCut = strength === 'light' ? 0.16 : strength === 'strong' ? 0.34 : 0.25;
  const highCut = strength === 'light' ? 0.42 : strength === 'strong' ? 0.56 : 0.48;

  let minX = w;
  let minY = h;
  let maxX = 0;
  let maxY = 0;
  let found = false;

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const p = (y * w + x) * 4;
      const lum = 0.299 * d[p]! + 0.587 * d[p + 1]! + 0.114 * d[p + 2]!;
      const darkness = Math.max(0, 1 - lum / paperLum);
      if (darkness < lowCut) {
        d[p + 3] = 0;
      } else {
        const aNorm = Math.min(1, (darkness - lowCut) / (highCut - lowCut));
        const a = Math.round(aNorm * 255);
        // Deepen ink slightly to crisp dark blue-black
        d[p] = clampByte(d[p]! * 0.45 + 18 * 0.55);
        d[p + 1] = clampByte(d[p + 1]! * 0.45 + 26 * 0.55);
        d[p + 2] = clampByte(d[p + 2]! * 0.45 + 52 * 0.55);
        d[p + 3] = a;
        if (a > 40) {
          found = true;
          if (x < minX) minX = x;
          if (y < minY) minY = y;
          if (x > maxX) maxX = x;
          if (y > maxY) maxY = y;
        }
      }
    }
  }
  ctx.putImageData(id, 0, 0);

  if (!found) return canvasToBlob(c, 'image/png');
  const pad = 12;
  const cx = Math.max(0, minX - pad);
  const cy = Math.max(0, minY - pad);
  const cw = Math.min(w - cx, maxX - minX + pad * 2);
  const ch = Math.min(h - cy, maxY - minY + pad * 2);
  const out = document.createElement('canvas');
  out.width = Math.max(1, cw);
  out.height = Math.max(1, ch);
  out.getContext('2d')!.drawImage(c, cx, cy, cw, ch, 0, 0, cw, ch);
  return canvasToBlob(out, 'image/png');
}

/** Bake rotation + resize + JPEG compression for final A4 PDF export. */
export async function preparePageForPdf(
  blob: Blob,
  rotation: PageRotation,
  quality: ExportQuality
): Promise<{ bytes: Uint8Array; width: number; height: number }> {
  const maxEdge = quality === 'small' ? 1600 : quality === 'high' ? 2480 : 2000;
  const jpegQ = quality === 'small' ? 0.58 : quality === 'high' ? 0.90 : 0.76;

  const img = await loadImageFromBlob(blob);
  const rawW = img.naturalWidth || 1000;
  const rawH = img.naturalHeight || 1400;
  const s = Math.min(1, maxEdge / Math.max(rawW, rawH));
  const dw = Math.max(1, Math.round(rawW * s));
  const dh = Math.max(1, Math.round(rawH * s));
  const swap = rotation === 90 || rotation === 270;

  const c = document.createElement('canvas');
  c.width = swap ? dh : dw;
  c.height = swap ? dw : dh;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.translate(c.width / 2, c.height / 2);
  ctx.rotate((rotation * Math.PI) / 180);
  ctx.drawImage(img, -dw / 2, -dh / 2, dw, dh);

  const outBlob = await canvasToBlob(c, 'image/jpeg', jpegQ);
  const buf = await outBlob.arrayBuffer();
  return { bytes: new Uint8Array(buf), width: c.width, height: c.height };
}

/** Split an imported multi-page PDF into editable image pages using bundled PDF.js. */
export async function splitPdfIntoPageBlobs(
  file: File,
  onProgress?: (done: number, total: number) => void
): Promise<Array<{ blob: Blob; thumb: Blob; width: number; height: number; name: string }>> {
  const pdfjs = await loadPdfJsRuntime();
  const data = new Uint8Array(await file.arrayBuffer());
  const doc = await pdfjs.getDocument({ data }).promise;
  const total = Math.min(doc.numPages, 40);
  const out: Array<{ blob: Blob; thumb: Blob; width: number; height: number; name: string }> = [];
  const baseName = file.name.replace(/\.pdf$/i, '');

  for (let i = 1; i <= total; i++) {
    onProgress?.(i, total);
    const page = await doc.getPage(i);
    const baseVp = page.getViewport({ scale: 1 });
    const renderScale = Math.min(2.0, 1800 / Math.max(baseVp.width, baseVp.height));
    const vp = page.getViewport({ scale: Math.max(1.0, renderScale) });
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(vp.width));
    c.height = Math.max(1, Math.round(vp.height));
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, c.width, c.height);
    await page.render({ canvasContext: ctx, viewport: vp }).promise;
    const blob = await canvasToBlob(c, 'image/jpeg', 0.84);
    const ts = Math.min(1, 420 / Math.max(c.width, c.height));
    const tc = document.createElement('canvas');
    tc.width = Math.max(1, Math.round(c.width * ts));
    tc.height = Math.max(1, Math.round(c.height * ts));
    tc.getContext('2d')!.drawImage(c, 0, 0, tc.width, tc.height);
    const thumb = await canvasToBlob(tc, 'image/jpeg', 0.72);
    out.push({ blob, thumb, width: c.width, height: c.height, name: `${baseName} p.${i}` });
  }
  try { await doc.destroy(); } catch { /* ignore */ }
  return out;
}

/** Generates a realistic slightly-shadowed ruled notebook sample page so users can test Enhance, Rotate & Export immediately. */
export async function createSampleNotebookPage(pageNum: number, courseTitle: string): Promise<{ blob: Blob; thumb: Blob; width: number; height: number }> {
  const w = 1000;
  const h = 1414;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;

  // Warm slightly uneven paper lighting (demonstrates opt-in shadow cleanup visibly!)
  const grad = ctx.createLinearGradient(0, 0, w, h);
  grad.addColorStop(0, '#F5F2EA');
  grad.addColorStop(0.55, '#E4DFD3');
  grad.addColorStop(1, '#CBC3B2');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // Margin + ruled lines
  ctx.strokeStyle = 'rgba(182, 84, 72, 0.35)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(124, 0);
  ctx.lineTo(124, h);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(72, 108, 152, 0.28)';
  ctx.lineWidth = 1.5;
  for (let y = 132; y < h - 70; y += 52) {
    ctx.beginPath();
    ctx.moveTo(56, y);
    ctx.lineTo(w - 56, y);
    ctx.stroke();
  }

  // Simulated pen header & lines
  ctx.fillStyle = '#1E2D52';
  ctx.font = 'italic 30px Georgia, serif';
  ctx.fillText(`Sample Sheet ${pageNum} — ${courseTitle}`, 146, 118);

  ctx.fillStyle = '#24345C';
  ctx.font = 'italic 24px Georgia, serif';
  const lines = pageNum === 1
    ? [
        '1. Introduction & Core Definition',
        'Digital channels enable measurable two-way engagement',
        'across search, social, content, and email touchpoints.',
        '',
        'Key Characteristics:',
        '• Audience segmentation & real-time targeting',
        '• Lower customer acquisition cost vs print media',
        '• Instant feedback loops via analytics metrics',
        '',
        'Note: Tap Enhance (sparkle) to compare shadow cleanup',
        'against this original slightly shaded notebook sheet.'
      ]
    : [
        '2. Applied Framework & Evaluation',
        'An effective campaign aligns objective, channel mix,',
        'creative message, and conversion measurement clearly.',
        '',
        'Primary KPIs Tracked:',
        '• Reach, Impressions & Click-Through Rate (CTR)',
        '• Cost Per Lead (CPL) & Return on Ad Spend (ROAS)',
        '• Retention rate across repeat learner cohorts',
        '',
        'Conclusion:',
        'Structured reporting turns raw traffic into actionable',
        'decisions for sustainable institutional growth.'
      ];
  lines.forEach((line, idx) => {
    ctx.fillText(line, 148, 180 + idx * 52);
  });

  // Page footer
  ctx.fillStyle = 'rgba(30, 45, 82, 0.65)';
  ctx.font = '20px Georgia, serif';
  ctx.fillText(`Page ${pageNum}`, w - 150, h - 42);

  const blob = await canvasToBlob(c, 'image/jpeg', 0.84);
  const { width, height, thumb } = await readImageSize(blob);
  return { blob, thumb, width, height };
}
