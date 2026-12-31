/** Declarative official SGOU Facing Sheet registry (6 real forms across 3 downloadable PDFs).
 *  Files live in /assets/Facing_Sheets/ and are synced to GitHub & dist/ verbatim.
 *  Coordinates were measured directly from each PDF's ':' column & signature baseline. */
import type { FacingFormNo, FacingMarks, FacingTemplateId } from './types';

export interface FieldPlacement {
  x: number; // pdf-lib points from left edge
  y: number; // pdf-lib points from bottom edge
  maxWidth: number;
  fontSize: number;
  bold?: boolean;
  wrap2?: boolean; // allow clean 2-line wrap for long programme/title/LSC names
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
  title: string;
  formsLabel: string;
  sizeLabel: string;
  formatLabel: string;
  filename: string;
  url: string;
}

export const FACING_SHEET_PACKS: FacingSheetPack[] = [
  {
    id: 'pack-15m',
    marks: 15,
    title: '15 Marks Facing Sheet',
    formsLabel: 'Form I & Form II',
    sizeLabel: '139 KB',
    formatLabel: 'Vector PDF',
    filename: 'SGOU-Facing-Sheet-15-Marks.pdf',
    url: '/assets/Facing_Sheets/SGOU-Facing-Sheet-15-Marks.pdf'
  },
  {
    id: 'pack-10m',
    marks: 10,
    title: '10 Marks Facing Sheet',
    formsLabel: 'Form I & Form II',
    sizeLabel: '1.6 MB',
    formatLabel: 'Official PDF',
    filename: 'SGOU-Facing-Sheet-10-Marks.pdf',
    url: '/assets/Facing_Sheets/SGOU-Facing-Sheet-10-Marks.pdf'
  },
  {
    id: 'pack-5m',
    marks: 5,
    title: '5 Marks Facing Sheet',
    formsLabel: 'Form I & Form II',
    sizeLabel: '1.6 MB',
    formatLabel: 'Official PDF',
    filename: 'SGOU-Facing-Sheet-5-Marks.pdf',
    url: '/assets/Facing_Sheets/SGOU-Facing-Sheet-5-Marks.pdf'
  }
];

export interface FacingTemplateConfig {
  id: FacingTemplateId;
  marks: FacingMarks;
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

function makeSig(x: number, sigLabelTopY: number) {
  return {
    signatureRect: { x, y: sigLabelTopY + 5, width: 128, height: 32 },
    dateOrigin: { x: x + 134, y: sigLabelTopY + 12, fontSize: 9 }
  };
}

export const FACING_TEMPLATES: FacingTemplateConfig[] = [
  {
    id: 'form-1-15m',
    marks: 15,
    form: 'I',
    label: 'Form I · 15 Marks',
    shortLabel: 'Form I · 15m',
    subtitle: 'Explanation of theory or idea',
    accentTag: '15m',
    formHeader: 'ASSIGNMENT SUBMISSION FORM - I',
    pdfAssetPath: '/assets/Facing_Sheets/SGOU-Facing-Sheet-15-Marks.pdf',
    sourcePageIndex: 0,
    defaultSetLabel: 'Form I – 15 Marks',
    setLabelPresets: ['Form I – 15 Marks', 'SET 1', 'Assignment 1'],
    hasOfficialPdf: true,
    fields: makeFields(328, [654.3, 627.5, 600.7, 573.9, 547.1, 520.3, 493.5]),
    ...makeSig(322, 443.6)
  },
  {
    id: 'form-2-15m',
    marks: 15,
    form: 'II',
    label: 'Form II · 15 Marks',
    shortLabel: 'Form II · 15m',
    subtitle: 'Critical inquiry & analysis',
    accentTag: '15m',
    formHeader: 'ASSIGNMENT SUBMISSION FORM - II',
    pdfAssetPath: '/assets/Facing_Sheets/SGOU-Facing-Sheet-15-Marks.pdf',
    sourcePageIndex: 1,
    defaultSetLabel: 'Form II – 15 Marks',
    setLabelPresets: ['Form II – 15 Marks', 'SET 2', 'Assignment 2'],
    hasOfficialPdf: true,
    fields: makeFields(325, [655.8, 629.0, 602.2, 575.4, 548.6, 521.8, 495.0]),
    ...makeSig(319, 441.0)
  },
  {
    id: 'form-1-10m',
    marks: 10,
    form: 'I',
    label: 'Form I · 10 Marks',
    shortLabel: 'Form I · 10m',
    subtitle: 'Explanation of theory or idea',
    accentTag: '10m',
    formHeader: 'ASSIGNMENT SUBMISSION FORM - I',
    pdfAssetPath: '/assets/Facing_Sheets/SGOU-Facing-Sheet-10-Marks.pdf',
    sourcePageIndex: 0,
    defaultSetLabel: 'Form I – 10 Marks',
    setLabelPresets: ['Form I – 10 Marks', 'SET 1', 'Assignment 1'],
    hasOfficialPdf: true,
    fields: makeFields(326, [646.3, 620.2, 594.9, 568.9, 542.9, 516.9, 490.9]),
    ...makeSig(320, 442.2)
  },
  {
    id: 'form-2-10m',
    marks: 10,
    form: 'II',
    label: 'Form II · 10 Marks',
    shortLabel: 'Form II · 10m',
    subtitle: 'Critical inquiry & analysis',
    accentTag: '10m',
    formHeader: 'ASSIGNMENT SUBMISSION FORM - II',
    pdfAssetPath: '/assets/Facing_Sheets/SGOU-Facing-Sheet-10-Marks.pdf',
    sourcePageIndex: 1,
    defaultSetLabel: 'Form II – 10 Marks',
    setLabelPresets: ['Form II – 10 Marks', 'SET 2', 'Assignment 2'],
    hasOfficialPdf: true,
    fields: makeFields(326, [647.6, 621.6, 595.6, 569.6, 543.5, 518.2, 492.2]),
    ...makeSig(320, 439.5)
  },
  {
    id: 'form-1-5m',
    marks: 5,
    form: 'I',
    label: 'Form I · 5 Marks',
    shortLabel: 'Form I · 5m',
    subtitle: 'Explanation of theory or idea',
    accentTag: '5m',
    formHeader: 'ASSIGNMENT SUBMISSION FORM - I',
    pdfAssetPath: '/assets/Facing_Sheets/SGOU-Facing-Sheet-5-Marks.pdf',
    // NOTE: In the official 5-mark PDF, Form II is page 1 (index 0) and Form I is page 2 (index 1).
    sourcePageIndex: 1,
    defaultSetLabel: 'Form I – 5 Marks',
    setLabelPresets: ['Form I – 5 Marks', 'SET 1', 'Assignment 1'],
    hasOfficialPdf: true,
    fields: makeFields(326, [652.9, 626.9, 600.9, 574.9, 548.2, 522.2, 496.2]),
    ...makeSig(320, 446.8)
  },
  {
    id: 'form-2-5m',
    marks: 5,
    form: 'II',
    label: 'Form II · 5 Marks',
    shortLabel: 'Form II · 5m',
    subtitle: 'Critical inquiry & analysis',
    accentTag: '5m',
    formHeader: 'ASSIGNMENT SUBMISSION FORM - II',
    pdfAssetPath: '/assets/Facing_Sheets/SGOU-Facing-Sheet-5-Marks.pdf',
    sourcePageIndex: 0,
    defaultSetLabel: 'Form II – 5 Marks',
    setLabelPresets: ['Form II – 5 Marks', 'SET 2', 'Assignment 2'],
    hasOfficialPdf: true,
    fields: makeFields(326, [647.6, 621.6, 595.6, 569.6, 543.5, 518.2, 492.2]),
    ...makeSig(320, 439.5)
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
