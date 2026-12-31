/** Real A4 Portrait (595.276 x 841.890 pt) PDF builder via lazy-loaded pdf-lib.
 *  Composites onto official PDFs under /assets/assignments/*.pdf when present,
 *  otherwise draws a clean clearly-labeled vector A4 preview template. */
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from 'pdf-lib';
import { getPageBlob, getSignatureBlob } from './drafts-db';
import { preparePageForPdf } from './enhance';
import { getFacingTemplate, type FieldPlacement } from './facing-templates';
import type { AssignmentDraft, AssignmentPage, StudentAssignmentProfile } from './types';

export const A4_WIDTH = 595.276;
export const A4_HEIGHT = 841.890;

/** Whisper-light bottom-right attribution mark for non-official pages (never stamped on official Facing Sheet p.1). */
function drawSubtleFooterMark(page: PDFPage, helv: PDFFont, helvBold: PDFFont, y = 9): void {
  const { width } = page.getSize();
  const label = 'SGOU Scholar';
  const labelSize = 6.4;
  const labelW = helv.widthOfTextAtSize(label, labelSize);
  const badgeSize = 8.4;
  const gap = 3.2;
  const rightPad = 14;
  const startX = width - rightPad - labelW - gap - badgeSize;
  const opacity = 0.34;

  // Tiny subtle spruce SG emblem
  page.drawRectangle({
    x: startX,
    y: y - 1.4,
    width: badgeSize,
    height: badgeSize,
    color: rgb(0.08, 0.27, 0.22),
    opacity: opacity * 0.85
  });
  page.drawText('SG', {
    x: startX + 1.1,
    y: y + 0.8,
    size: 4.5,
    font: helvBold,
    color: rgb(1, 1, 1),
    opacity: opacity + 0.12
  });
  page.drawText(label, {
    x: startX + badgeSize + gap,
    y: y + 0.4,
    size: labelSize,
    font: helv,
    color: rgb(0.32, 0.37, 0.35),
    opacity
  });
}

function sanitizeAscii(input: string): string {
  // Standard PDF WinAnsi fonts (Helvetica/Times) only cover Latin-1 safely.
  return input
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[^\x20-\xFF]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function titleCase(str: string): string {
  return str
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');
}

export function formatExportFilename(draft: AssignmentDraft): string {
  const code = (draft.courseCode || 'SGOU').trim().toUpperCase();
  const title = titleCase(draft.courseTitle || 'Assignment');
  const setShort = (draft.setLabel || 'Set 1').split(/[–-]/)[0]?.trim() || 'Set 1';
  const raw = `${code} - ${title} - ${setShort}.pdf`;
  return raw.replace(/[\\/:*?"<>|]/g, '').replace(/\s+/g, ' ').trim();
}

function drawFittedText(
  page: PDFPage,
  rawText: string,
  placement: FieldPlacement,
  font: PDFFont
): void {
  const text = sanitizeAscii(rawText);
  if (!text) return;
  let size = placement.fontSize;
  const minSingle = placement.wrap2 ? 8.2 : 6.5;
  while (size > minSingle && font.widthOfTextAtSize(text, size) > placement.maxWidth) {
    size -= 0.4;
  }
  if (placement.wrap2 && font.widthOfTextAtSize(text, size) > placement.maxWidth) {
    const lines = wrapTextLines(text, font, 8.2, placement.maxWidth).slice(0, 2);
    if (lines.length === 2) {
      let l2 = lines[1]!;
      while (l2.length > 3 && font.widthOfTextAtSize(l2, 8.2) > placement.maxWidth) {
        l2 = l2.slice(0, -1);
      }
      page.drawText(lines[0]!, { x: placement.x, y: placement.y + 4.4, size: 8.2, font, color: rgb(0.08, 0.08, 0.08) });
      page.drawText(l2, { x: placement.x, y: placement.y - 4.6, size: 8.2, font, color: rgb(0.08, 0.08, 0.08) });
      return;
    }
  }
  let out = text;
  if (font.widthOfTextAtSize(out, size) > placement.maxWidth) {
    while (out.length > 3 && font.widthOfTextAtSize(`${out}...`, size) > placement.maxWidth) {
      out = out.slice(0, -1);
    }
    out = `${out}...`;
  }
  page.drawText(out, {
    x: placement.x,
    y: placement.y,
    size,
    font,
    color: rgb(0.08, 0.08, 0.08)
  });
}

function wrapTextLines(text: string, font: PDFFont, size: number, maxWidth: number): string[] {
  const paragraphs = text.split(/\r?\n/);
  const lines: string[] = [];
  for (const para of paragraphs) {
    const clean = sanitizeAscii(para);
    if (!clean) {
      lines.push('');
      continue;
    }
    const words = clean.split(' ');
    let cur = '';
    for (const w of words) {
      const candidate = cur ? `${cur} ${w}` : w;
      if (font.widthOfTextAtSize(candidate, size) <= maxWidth) {
        cur = candidate;
      } else {
        if (cur) lines.push(cur);
        cur = w;
      }
    }
    if (cur) lines.push(cur);
  }
  return lines;
}

async function tryFetchOfficialTemplate(path: string): Promise<ArrayBuffer | null> {
  try {
    const res = await fetch(path, { cache: 'force-cache' });
    if (!res.ok) return null;
    const buf = await res.arrayBuffer();
    if (buf.byteLength < 8) return null;
    const h = new Uint8Array(buf, 0, 5);
    // Validate real PDF header (%PDF-) regardless of CDN content-type header
    if (h[0] !== 0x25 || h[1] !== 0x50 || h[2] !== 0x44 || h[3] !== 0x46 || h[4] !== 0x2d) return null;
    return buf;
  } catch {
    return null;
  }
}

export interface BuildPdfResult {
  bytes: Uint8Array;
  blob: Blob;
  filename: string;
  pageCount: number;
  usedOfficialTemplate: boolean;
}

export async function buildAssignmentPdf(
  draft: AssignmentDraft,
  profile: StudentAssignmentProfile,
  pagesById: Record<string, AssignmentPage>,
  onProgress?: (label: string) => void
): Promise<BuildPdfResult> {
  const tpl = getFacingTemplate(draft.templateId);
  const merged: StudentAssignmentProfile = {
    ...profile,
    ...(draft.profileOverride?.name?.trim() ? { name: draft.profileOverride.name } : {}),
    ...(draft.profileOverride?.enrollmentNo?.trim() ? { enrollmentNo: draft.profileOverride.enrollmentNo } : {}),
    ...(draft.profileOverride?.programme?.trim() ? { programme: draft.profileOverride.programme } : {}),
    ...(draft.profileOverride?.semester?.trim() ? { semester: draft.profileOverride.semester } : {}),
    ...(draft.profileOverride?.centre?.trim() ? { centre: draft.profileOverride.centre } : {})
  };

  onProgress?.('Preparing facing sheet…');
  const pdf = await PDFDocument.create();
  const helv = await pdf.embedFont(StandardFonts.Helvetica);
  const helvBold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const times = await pdf.embedFont(StandardFonts.TimesRoman);
  const timesBold = await pdf.embedFont(StandardFonts.TimesRomanBold);

  // Page 1: Facing Sheet (uses official PDF bytes when enabled in registry, otherwise clean vector preview template)
  const officialBytes = tpl.hasOfficialPdf ? await tryFetchOfficialTemplate(tpl.pdfAssetPath) : null;
  let p1: PDFPage;
  let usedOfficialTemplate = false;

  if (officialBytes) {
    const srcPdf = await PDFDocument.load(officialBytes);
    const [copied] = await pdf.copyPages(srcPdf, [Math.min(tpl.sourcePageIndex, srcPdf.getPageCount() - 1)]);
    p1 = pdf.addPage(copied);
    usedOfficialTemplate = true;
  } else {
    p1 = pdf.addPage([A4_WIDTH, A4_HEIGHT]);
    // Outer frame border
    p1.drawRectangle({
      x: 34,
      y: 34,
      width: A4_WIDTH - 68,
      height: A4_HEIGHT - 68,
      borderColor: rgb(0.18, 0.17, 0.16),
      borderWidth: 1.2
    });
    p1.drawRectangle({
      x: 40,
      y: 40,
      width: A4_WIDTH - 80,
      height: A4_HEIGHT - 80,
      borderColor: rgb(0.62, 0.60, 0.56),
      borderWidth: 0.5
    });

    // Header band
    const uni = 'SREE NARAYANA GURU OPEN UNIVERSITY';
    const uniW = timesBold.widthOfTextAtSize(uni, 17);
    p1.drawText(uni, { x: (A4_WIDTH - uniW) / 2, y: 742, size: 17, font: timesBold, color: rgb(0.08, 0.08, 0.08) });

    const loc = 'Kollam, Kerala - 691601  |  Assignment Submission';
    const locW = helv.widthOfTextAtSize(loc, 9.5);
    p1.drawText(loc, { x: (A4_WIDTH - locW) / 2, y: 722, size: 9.5, font: helv, color: rgb(0.32, 0.31, 0.29) });

    // Subtle divider + form header pill
    p1.drawLine({ start: { x: 64, y: 702 }, end: { x: A4_WIDTH - 64, y: 702 }, thickness: 1, color: rgb(0.65, 0.23, 0.12) });

    p1.drawRectangle({
      x: 64,
      y: 656,
      width: A4_WIDTH - 128,
      height: 30,
      color: rgb(0.96, 0.94, 0.92),
      borderColor: rgb(0.84, 0.80, 0.75),
      borderWidth: 0.8
    });
    const hdrW = helvBold.widthOfTextAtSize(tpl.formHeader, 11);
    p1.drawText(tpl.formHeader, {
      x: (A4_WIDTH - hdrW) / 2,
      y: 667,
      size: 11,
      font: helvBold,
      color: rgb(0.12, 0.12, 0.11)
    });

    // Subtle honest preview notice at top-right inside frame
    const note = 'PREVIEW TEMPLATE - VERIFY AGAINST OFFICIAL SGOU FACING SHEET';
    const noteW = helv.widthOfTextAtSize(note, 7.2);
    p1.drawText(note, {
      x: (A4_WIDTH - noteW) / 2,
      y: 634,
      size: 7.2,
      font: helv,
      color: rgb(0.54, 0.31, 0.03)
    });

    // Field rows table guide
    const labelRows: Array<[string, number]> = [
      ['Name of the Candidate', tpl.fields.name.y],
      ['Enrollment Number', tpl.fields.enrollmentNo.y],
      ['Programme', tpl.fields.programme.y],
      ['Semester', tpl.fields.semester.y],
      ['Course Code', tpl.fields.courseCode.y],
      ['Course Title', tpl.fields.courseTitle.y],
      ['Learner Support Centre', tpl.fields.centre.y]
    ];
    for (const ef of tpl.extraFields ?? []) {
      labelRows.push([ef.label, ef.placement.y]);
    }

    for (const [label, y] of labelRows) {
      p1.drawText(label, { x: 64, y, size: 10, font: helvBold, color: rgb(0.22, 0.21, 0.20) });
      p1.drawText(':', { x: 214, y, size: 10, font: helvBold, color: rgb(0.22, 0.21, 0.20) });
      p1.drawLine({
        start: { x: 226, y: y - 5 },
        end: { x: A4_WIDTH - 64, y: y - 5 },
        thickness: 0.5,
        color: rgb(0.80, 0.78, 0.74)
      });
    }

    // Bottom sign & date lines
    p1.drawText('Date of Submission :', { x: 64, y: 140, size: 9.5, font: helvBold, color: rgb(0.25, 0.24, 0.22) });
    p1.drawLine({ start: { x: 64, y: 155 }, end: { x: 224, y: 155 }, thickness: 0.6, color: rgb(0.55, 0.53, 0.50) });

    p1.drawText('Signature of the Candidate', { x: 382, y: 140, size: 9.5, font: helvBold, color: rgb(0.25, 0.24, 0.22) });
    p1.drawLine({ start: { x: 360, y: 155 }, end: { x: A4_WIDTH - 64, y: 155 }, thickness: 0.6, color: rgb(0.55, 0.53, 0.50) });

    const foot = 'Generated 100% offline with SGOU Scholar Assignment Studio';
    const footW = helv.widthOfTextAtSize(foot, 7.5);
    p1.drawText(foot, { x: (A4_WIDTH - footW) / 2, y: 58, size: 7.5, font: helv, color: rgb(0.50, 0.49, 0.46) });
  }

  // Fill fields (both official & preview template share exact coordinates)
  drawFittedText(p1, merged.name.toUpperCase(), tpl.fields.name, helvBold);
  drawFittedText(p1, merged.enrollmentNo.toUpperCase(), tpl.fields.enrollmentNo, helvBold);
  drawFittedText(p1, merged.programme, tpl.fields.programme, helv);
  drawFittedText(p1, merged.semester, tpl.fields.semester, helv);
  drawFittedText(p1, draft.courseCode.toUpperCase(), tpl.fields.courseCode, helvBold);
  drawFittedText(p1, draft.courseTitle.toUpperCase(), tpl.fields.courseTitle, helv);
  drawFittedText(p1, merged.centre, tpl.fields.centre, helv);

  for (const ef of tpl.extraFields ?? []) {
    const val = draft.extraFields?.[ef.key] ?? '';
    if (val.trim()) drawFittedText(p1, val, ef.placement, helv);
  }

  // Submission Date — crisp serif typography matching official SGOU form,
  // cleanly placed on the line directly beneath "Signature of the Candidate with date".
  if (draft.submissionDate.trim()) {
    const cleanDate = sanitizeAscii(draft.submissionDate);
    p1.drawText(`Date: ${cleanDate}`, {
      x: tpl.dateOrigin.x,
      y: tpl.dateOrigin.y,
      size: tpl.dateOrigin.fontSize,
      font: times,
      color: rgb(0.10, 0.10, 0.10)
    });
  }

  // Transparent signature PNG
  const sigBlob = await getSignatureBlob();
  if (sigBlob) {
    try {
      const sigBytes = new Uint8Array(await sigBlob.arrayBuffer());
      const sigImg = await pdf.embedPng(sigBytes);
      const r = tpl.signatureRect;
      const scale = Math.min(r.width / sigImg.width, r.height / sigImg.height);
      const dw = sigImg.width * scale;
      const dh = sigImg.height * scale;
      p1.drawImage(sigImg, {
        x: r.x + (r.width - dw) / 2,
        y: r.y + (r.height - dh) / 2,
        width: dw,
        height: dh
      });
    } catch {
      // Ignore corrupt signature blob gracefully
    }
  }

  // Page 2: Topic Cover (optional)
  if (draft.includeTopicCover) {
    onProgress?.('Adding topic cover page…');
    const p2 = pdf.addPage([A4_WIDTH, A4_HEIGHT]);
    p2.drawRectangle({
      x: 42,
      y: 42,
      width: A4_WIDTH - 84,
      height: A4_HEIGHT - 84,
      borderColor: rgb(0.80, 0.78, 0.74),
      borderWidth: 0.7
    });

    const heading = 'ASSIGNMENT';
    p2.drawText(heading, {
      x: (A4_WIDTH - helvBold.widthOfTextAtSize(heading, 34)) / 2,
      y: A4_HEIGHT - 165,
      size: 34,
      font: helvBold,
      color: rgb(0.09, 0.09, 0.09)
    });

    const ct = sanitizeAscii((draft.courseTitle || 'COURSE TITLE').toUpperCase());
    let ctSize = 14.5;
    while (ctSize > 10 && timesBold.widthOfTextAtSize(ct, ctSize) > 460) ctSize -= 0.5;
    p2.drawText(ct, {
      x: (A4_WIDTH - timesBold.widthOfTextAtSize(ct, ctSize)) / 2,
      y: A4_HEIGHT - 236,
      size: ctSize,
      font: timesBold,
      color: rgb(0.12, 0.12, 0.12)
    });

    if (draft.courseCode.trim()) {
      const code = sanitizeAscii(draft.courseCode.toUpperCase());
      p2.drawText(code, {
        x: (A4_WIDTH - helvBold.widthOfTextAtSize(code, 11.5)) / 2,
        y: A4_HEIGHT - 260,
        size: 11.5,
        font: helvBold,
        color: rgb(0.11, 0.35, 0.29)
      });
    }

    const sl = sanitizeAscii(draft.setLabel || tpl.defaultSetLabel);
    p2.drawText(sl, {
      x: (A4_WIDTH - timesBold.widthOfTextAtSize(sl, 13.5)) / 2,
      y: A4_HEIGHT - 294,
      size: 13.5,
      font: timesBold,
      color: rgb(0.20, 0.20, 0.20)
    });

    const tLbl = 'TOPIC';
    p2.drawText(tLbl, {
      x: (A4_WIDTH - helvBold.widthOfTextAtSize(tLbl, 13)) / 2,
      y: A4_HEIGHT - 344,
      size: 13,
      font: helvBold,
      color: rgb(0.09, 0.09, 0.09)
    });
    p2.drawLine({
      start: { x: (A4_WIDTH - 90) / 2, y: A4_HEIGHT - 352 },
      end: { x: (A4_WIDTH + 90) / 2, y: A4_HEIGHT - 352 },
      thickness: 1,
      color: rgb(0.11, 0.35, 0.29)
    });

    const promptLines = wrapTextLines(draft.topicPrompt || 'Topic / question prompt', timesBold, 12.5, 445);
    let cy = A4_HEIGHT - 384;
    for (const line of promptLines.slice(0, 18)) {
      if (line) {
        p2.drawText(line, {
          x: (A4_WIDTH - timesBold.widthOfTextAtSize(line, 12.5)) / 2,
          y: cy,
          size: 12.5,
          font: timesBold,
          color: rgb(0.14, 0.14, 0.14)
        });
      }
      cy -= 20;
    }
    if (draft.includeWatermark !== false) {
      drawSubtleFooterMark(p2, helv, helvBold, 14);
    }
  }

  // Pages 3..N: Handwritten / Imported Content Pages
  const includeWatermark = draft.includeWatermark !== false;
  const orderedIds = draft.pageOrder.filter((id) => Boolean(pagesById[id]));
  for (let i = 0; i < orderedIds.length; i++) {
    const pMeta = pagesById[orderedIds[i]!]!;
    onProgress?.(`Adding page ${i + 1} of ${orderedIds.length}…`);
    const variant = pMeta.useEnhanced && pMeta.hasEnhancedBlob ? 'enhanced' : 'original';
    const blob = (await getPageBlob(pMeta.id, variant)) ?? (await getPageBlob(pMeta.id, 'original'));
    if (!blob) continue;

    const prepared = await preparePageForPdf(blob, pMeta.rotation, draft.exportQuality);
    const img = await pdf.embedJpg(prepared.bytes);
    const fitMode = draft.pageFit ?? 'fit';
    let contentPage: PDFPage;
    if (fitMode === 'original') {
      const pageW = A4_WIDTH;
      const pageH = Math.max(200, Math.round((prepared.height / Math.max(1, prepared.width)) * A4_WIDTH));
      contentPage = pdf.addPage([pageW, pageH]);
      contentPage.drawImage(img, { x: 0, y: 0, width: pageW, height: pageH });
    } else {
      contentPage = pdf.addPage([A4_WIDTH, A4_HEIGHT]);
      const margin = fitMode === 'fill' ? 0 : 12;
      const availW = A4_WIDTH - margin * 2;
      const availH = A4_HEIGHT - margin * 2;
      const scale = Math.min(availW / prepared.width, availH / prepared.height);
      const dw = prepared.width * scale;
      const dh = prepared.height * scale;
      contentPage.drawImage(img, {
        x: (A4_WIDTH - dw) / 2,
        y: (A4_HEIGHT - dh) / 2,
        width: dw,
        height: dh
      });
    }
    if (includeWatermark) {
      drawSubtleFooterMark(contentPage, helv, helvBold, fitMode === 'fit' ? 4.5 : 8);
    }
  }

  onProgress?.('Finalizing PDF…');
  const bytes = await pdf.save();
  const ab = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
  const blob = new Blob([ab], { type: 'application/pdf' });
  const filename = formatExportFilename(draft);
  return { bytes, blob, filename, pageCount: pdf.getPageCount(), usedOfficialTemplate };
}

export function triggerPdfDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export function canSharePdfFile(): boolean {
  if (typeof navigator === 'undefined' || typeof navigator.canShare !== 'function') return false;
  try {
    const f = new File([new Uint8Array([37, 80, 68, 70])], 'test.pdf', { type: 'application/pdf' });
    return navigator.canShare({ files: [f] });
  } catch {
    return false;
  }
}

export async function sharePdfFile(blob: Blob, filename: string): Promise<boolean> {
  if (typeof navigator === 'undefined' || typeof navigator.share !== 'function') return false;
  const file = new File([blob], filename, { type: 'application/pdf' });
  if (typeof navigator.canShare === 'function' && !navigator.canShare({ files: [file] })) return false;
  await navigator.share({ files: [file], title: filename });
  return true;
}
