/** Declarative official SGOU Facing Sheet registry (6 real forms across 3 downloadable PDFs).
 *  Classified by Set (Set - 1 Descriptive / Set - 2 Analytics) and credit weight (6 / 4 / 2 credits).
 *  15 Marks (6 Credit) is the standard, most commonly used SGOU facing sheet. */
import type { FacingFormNo, FacingMarks, FacingTemplateId } from './types';

export interface FieldPlacement {
  x: number; // pdf-lib points from left edge
  y: number; // pdf-lib points from bottom edge
  maxWidth: number;
  fontSize: number;
  bold?: boolean;
  wrap2?: boolean;
}

export interface FacingExtraField {
  key: string;
  label: string;
  placeholder: string;
  placement: FieldPlacement;
}

export interface FacingSheetPack {
  id: string;
  marks: FacingMarks;
  credits: number;
  isStandard?: boolean;
  title: string;
  formsLabel: string;
  sizeLabel: string;
  filename: string;
  url: string;
}

export const FACING_SHEET_PACKS: FacingSheetPack[] = [
  {
    id: 'pack-15m',
    marks: 15,
    credits: 6,
    isStandard: true,
    title: '15 Marks · 6 Credit',
    formsLabel: 'Default · Set 1 & 2',
    sizeLabel: '139 KB',
    filename: 'SGOU-Facing-Sheet-15-Marks.pdf',
    url: '/assets/Facing_Sheets/SGOU-Facing-Sheet-15-Marks.pdf'
  },
  {
    id: 'pack-10m',
    marks: 10,
    credits: 4,
    title: '10 Marks · 4 Credit',
    formsLabel: 'Set 1 & Set 2',
    sizeLabel: '1.6 MB',
    filename: 'SGOU-Facing-Sheet-10-Marks.pdf',
    url: '/assets/Facing_Sheets/SGOU-Facing-Sheet-10-Marks.pdf'
  },
  {
    id: 'pack-5m',
    marks: 5,
    credits: 2,
    title: '5 Marks · 2 Credit',
    formsLabel: 'Set 1 & Set 2',
    sizeLabel: '1.6 MB',
    filename: 'SGOU-Facing-Sheet-5-Marks.pdf',
    url: '/assets/Facing_Sheets/SGOU-Facing-Sheet-5-Marks.pdf'
  }
];

export function creditsForMarks(marks: FacingMarks): number {
  if (marks === 15) return 6;
  if (marks === 10) return 4;
  return 2;
}

export interface FacingTemplateConfig {
  id: FacingTemplateId;
  marks: FacingMarks;
  credits: number;
  form: FacingFormNo;
  label: string;
  shortLabel: string;
  subtitle: string;
  pdfAssetPath: string;
  sourcePageIndex: number;
  defaultSetLabel: string;
  setLabelPresets: string[];
  accentTag: string;
  formHeader: string;
  hasOfficialPdf: boolean;
  fields: {
    name: FieldPlacement;
    enrollmentNo: FieldPlacement;
    programme: FieldPlacement;
    semester: FieldPlacement;
    courseCode: FieldPlacement;
    courseTitle: FieldPlacement;
    centre: FieldPlacement;
  };
  extraFields?: FacingExtraField[];
  signatureRect: { x: number; y: number; width: number; height: number };
  dateOrigin: { x: number; y: number; fontSize: number };
}

function makeFields(
  x: number,
  ys: [number, number, number, number, number, number, number]
): FacingTemplateConfig['fields'] {
  return {
    name: { x, y: ys[0], maxWidth: 222, fontSize: 10.5, bold: true },
    enrollmentNo: { x, y: ys[1], maxWidth: 222, fontSize: 10.5, bold: true },
    programme: { x, y: ys[2], maxWidth: 222, fontSize: 9.8, wrap2: true },
    semester: { x, y: ys[3], maxWidth: 222, fontSize: 10 },
    courseCode: { x, y: ys[4], maxWidth: 222, fontSize: 10.5, bold: true },
    courseTitle: { x, y: ys[5], maxWidth: 222, fontSize: 9.8, wrap2: true },
    centre: { x, y: ys[6], maxWidth: 222, fontSize: 9.5, wrap2: true }
  };
}

// Larger, natural signature span centered directly above "Signature of the Candidate with date",
// and clean serif "Date: DD/MM/YYYY" sitting neatly on the open line right below that label.
function makeSig(labelX: number, sigLabelTopY: number) {
  return {
    signatureRect: { x: labelX, y: sigLabelTopY + 4, width: 186, height: 39 },
    dateOrigin: { x: labelX, y: sigLabelTopY - 23, fontSize: 10 }
  };
}

export const FACING_TEMPLATES: FacingTemplateConfig[] = [
  {
    id: 'form-1-15m',
    marks: 15,
    credits: 6,
    form: 'I',
    label: 'Set - 1 Descriptive · 15m (6 Cr)',
    shortLabel: 'Set 1 · 15m',
    subtitle: 'Set - 1 Descriptive · Default',
    accentTag: '15m · 6Cr',
    formHeader: 'ASSIGNMENT SUBMISSION FORM - I',
    pdfAssetPath: '/assets/Facing_Sheets/SGOU-Facing-Sheet-15-Marks.pdf',
    sourcePageIndex: 0,
    defaultSetLabel: 'Set - 1 Descriptive (15m · 6 Credit)',
    setLabelPresets: ['Set - 1 Descriptive', 'Form I – 15 Marks', 'SET 1'],
    hasOfficialPdf: true,
    fields: makeFields(328, [654.3, 627.5, 600.7, 573.9, 547.1, 520.3, 493.5]),
    ...makeSig(315.4, 443.6)
  },
  {
    id: 'form-2-15m',
    marks: 15,
    credits: 6,
    form: 'II',
    label: 'Set - 2 Analytics · 15m (6 Cr)',
    shortLabel: 'Set 2 · 15m',
    subtitle: 'Set - 2 Analytics · Default',
    accentTag: '15m · 6Cr',
    formHeader: 'ASSIGNMENT SUBMISSION FORM - II',
    pdfAssetPath: '/assets/Facing_Sheets/SGOU-Facing-Sheet-15-Marks.pdf',
    sourcePageIndex: 1,
    defaultSetLabel: 'Set - 2 Analytics (15m · 6 Credit)',
    setLabelPresets: ['Set - 2 Analytics', 'Form II – 15 Marks', 'SET 2'],
    hasOfficialPdf: true,
    fields: makeFields(325, [655.8, 629.0, 602.2, 575.4, 548.6, 521.8, 495.0]),
    ...makeSig(312.5, 441.0)
  },
  {
    id: 'form-1-10m',
    marks: 10,
    credits: 4,
    form: 'I',
    label: 'Set - 1 Descriptive · 10m (4 Cr)',
    shortLabel: 'Set 1 · 10m',
    subtitle: 'Set - 1 Descriptive (4 Credit)',
    accentTag: '10m · 4Cr',
    formHeader: 'ASSIGNMENT SUBMISSION FORM - I',
    pdfAssetPath: '/assets/Facing_Sheets/SGOU-Facing-Sheet-10-Marks.pdf',
    sourcePageIndex: 0,
    defaultSetLabel: 'Set - 1 Descriptive (10m · 4 Credit)',
    setLabelPresets: ['Set - 1 Descriptive', 'Form I – 10 Marks', 'SET 1'],
    hasOfficialPdf: true,
    fields: makeFields(326, [646.3, 620.2, 594.9, 568.9, 542.9, 516.9, 490.9]),
    ...makeSig(312.5, 442.2)
  },
  {
    id: 'form-2-10m',
    marks: 10,
    credits: 4,
    form: 'II',
    label: 'Set - 2 Analytics · 10m (4 Cr)',
    shortLabel: 'Set 2 · 10m',
    subtitle: 'Set - 2 Analytics (4 Credit)',
    accentTag: '10m · 4Cr',
    formHeader: 'ASSIGNMENT SUBMISSION FORM - II',
    pdfAssetPath: '/assets/Facing_Sheets/SGOU-Facing-Sheet-10-Marks.pdf',
    sourcePageIndex: 1,
    defaultSetLabel: 'Set - 2 Analytics (10m · 4 Credit)',
    setLabelPresets: ['Set - 2 Analytics', 'Form II – 10 Marks', 'SET 2'],
    hasOfficialPdf: true,
    fields: makeFields(326, [647.6, 621.6, 595.6, 569.6, 543.5, 518.2, 492.2]),
    ...makeSig(312.5, 439.5)
  },
  {
    id: 'form-1-5m',
    marks: 5,
    credits: 2,
    form: 'I',
    label: 'Set - 1 Descriptive · 5m (2 Cr)',
    shortLabel: 'Set 1 · 5m',
    subtitle: 'Set - 1 Descriptive (2 Credit)',
    accentTag: '5m · 2Cr',
    formHeader: 'ASSIGNMENT SUBMISSION FORM - I',
    pdfAssetPath: '/assets/Facing_Sheets/SGOU-Facing-Sheet-5-Marks.pdf',
    // In the official 5-mark PDF, Form II is page 1 (index 0) and Form I is page 2 (index 1).
    sourcePageIndex: 1,
    defaultSetLabel: 'Set - 1 Descriptive (5m · 2 Credit)',
    setLabelPresets: ['Set - 1 Descriptive', 'Form I – 5 Marks', 'SET 1'],
    hasOfficialPdf: true,
    fields: makeFields(326, [652.9, 626.9, 600.9, 574.9, 548.2, 522.2, 496.2]),
    ...makeSig(312.5, 446.8)
  },
  {
    id: 'form-2-5m',
    marks: 5,
    credits: 2,
    form: 'II',
    label: 'Set - 2 Analytics · 5m (2 Cr)',
    shortLabel: 'Set 2 · 5m',
    subtitle: 'Set - 2 Analytics (2 Credit)',
    accentTag: '5m · 2Cr',
    formHeader: 'ASSIGNMENT SUBMISSION FORM - II',
    pdfAssetPath: '/assets/Facing_Sheets/SGOU-Facing-Sheet-5-Marks.pdf',
    sourcePageIndex: 0,
    defaultSetLabel: 'Set - 2 Analytics (5m · 2 Credit)',
    setLabelPresets: ['Set - 2 Analytics', 'Form II – 5 Marks', 'SET 2'],
    hasOfficialPdf: true,
    fields: makeFields(326, [647.6, 621.6, 595.6, 569.6, 543.5, 518.2, 492.2]),
    ...makeSig(312.5, 439.5)
  }
];

export function normalizeTemplateId(id: FacingTemplateId): FacingTemplateId {
  if (id === 'theory-form-1' || id === 'theory-form-3' || id === 'practical') return 'form-1-15m';
  if (id === 'theory-form-2') return 'form-2-15m';
  return id;
}

export function getFacingTemplate(id: FacingTemplateId): FacingTemplateConfig {
  const norm = normalizeTemplateId(id);
  return FACING_TEMPLATES.find((t) => t.id === norm) ?? FACING_TEMPLATES[0]!;
}

export function findTemplateByMarksForm(marks: FacingMarks, form: FacingFormNo): FacingTemplateConfig {
  return (
    FACING_TEMPLATES.find((t) => t.marks === marks && t.form === form) ?? FACING_TEMPLATES[0]!
  );
}
