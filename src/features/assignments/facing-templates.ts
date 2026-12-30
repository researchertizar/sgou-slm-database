/** Declarative facing-sheet registry for all 4 SGOU variants (3 Theory + 1 Practical).
 *  When official PDFs are added under /assets/assignments/*.pdf, pdf-builder automatically
 *  composites onto those exact vector PDFs using the placements below. Until then, it draws
 *  a clean, clearly labeled A4 vector preview template so students can test the full workflow. */
import type { FacingTemplateId } from './types';

export interface FieldPlacement {
  x: number; // pdf-lib points from left edge
  y: number; // pdf-lib points from bottom edge
  maxWidth: number;
  fontSize: number;
  bold?: boolean;
}

export interface FacingExtraField {
  key: string;
  label: string;
  placeholder: string;
  placement: FieldPlacement;
}

export interface FacingTemplateConfig {
  id: FacingTemplateId;
  label: string;
  shortLabel: string;
  subtitle: string;
  pdfAssetPath: string;
  sourcePageIndex: number;
  defaultSetLabel: string;
  setLabelPresets: string[];
  accentTag: string;
  formHeader: string;
  hasOfficialPdf?: boolean;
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

// Standard A4 portrait in PDF points (595.276 x 841.890 pt).
// Text value column aligned cleanly right of labels (x = 228 pt).
const COMMON_FIELDS = {
  name: { x: 228, y: 586, maxWidth: 300, fontSize: 10.5, bold: true },
  enrollmentNo: { x: 228, y: 550, maxWidth: 300, fontSize: 10.5, bold: true },
  programme: { x: 228, y: 514, maxWidth: 300, fontSize: 10 },
  semester: { x: 228, y: 478, maxWidth: 300, fontSize: 10 },
  courseCode: { x: 228, y: 442, maxWidth: 300, fontSize: 10.5, bold: true },
  courseTitle: { x: 228, y: 406, maxWidth: 300, fontSize: 10 },
  centre: { x: 228, y: 370, maxWidth: 300, fontSize: 10 }
};

export const FACING_TEMPLATES: FacingTemplateConfig[] = [
  {
    id: 'theory-form-1',
    label: 'Theory Form I',
    shortLabel: 'Form I',
    subtitle: 'Descriptive',
    accentTag: 'Set 1',
    formHeader: 'ASSIGNMENT FACING SHEET — THEORY (FORM I)',
    pdfAssetPath: '/assets/assignments/theory-form-1.pdf',
    sourcePageIndex: 0,
    defaultSetLabel: 'SET 1 – Descriptive',
    setLabelPresets: ['SET 1 – Descriptive', 'SET 1', 'Assignment 1'],
    fields: COMMON_FIELDS,
    signatureRect: { x: 372, y: 158, width: 156, height: 48 },
    dateOrigin: { x: 112, y: 162, fontSize: 10.5 }
  },
  {
    id: 'theory-form-2',
    label: 'Theory Form II',
    shortLabel: 'Form II',
    subtitle: 'Analytical',
    accentTag: 'Set 2',
    formHeader: 'ASSIGNMENT FACING SHEET — THEORY (FORM II)',
    pdfAssetPath: '/assets/assignments/theory-form-2.pdf',
    sourcePageIndex: 0,
    defaultSetLabel: 'SET 2 – Analytical',
    setLabelPresets: ['SET 2 – Analytical', 'SET 2', 'Assignment 2'],
    fields: COMMON_FIELDS,
    signatureRect: { x: 372, y: 158, width: 156, height: 48 },
    dateOrigin: { x: 112, y: 162, fontSize: 10.5 }
  },
  {
    id: 'theory-form-3',
    label: 'Theory Form III',
    shortLabel: 'Form III',
    subtitle: 'Applied / Case',
    accentTag: 'Set 3',
    formHeader: 'ASSIGNMENT FACING SHEET — THEORY (FORM III)',
    pdfAssetPath: '/assets/assignments/theory-form-3.pdf',
    sourcePageIndex: 0,
    defaultSetLabel: 'SET 3 – Applied',
    setLabelPresets: ['SET 3 – Applied', 'SET 3', 'Assignment 3'],
    fields: COMMON_FIELDS,
    signatureRect: { x: 372, y: 158, width: 156, height: 48 },
    dateOrigin: { x: 112, y: 162, fontSize: 10.5 }
  },
  {
    id: 'practical',
    label: 'Practical Paper',
    shortLabel: 'Practical',
    subtitle: 'Lab / Record',
    accentTag: 'Lab',
    formHeader: 'PRACTICAL ASSIGNMENT / LAB RECORD SHEET',
    pdfAssetPath: '/assets/assignments/practical-paper.pdf',
    sourcePageIndex: 0,
    defaultSetLabel: 'Part A – Practical',
    setLabelPresets: ['Part A – Practical', 'Part B – Practical', 'Lab Record'],
    fields: COMMON_FIELDS,
    extraFields: [
      {
        key: 'batch',
        label: 'Batch / Cycle',
        placeholder: 'e.g. 2024 July Admission',
        placement: { x: 228, y: 334, maxWidth: 300, fontSize: 10 }
      },
      {
        key: 'recordTitle',
        label: 'Record / Lab Title',
        placeholder: 'e.g. Data Structures Lab Record',
        placement: { x: 228, y: 298, maxWidth: 300, fontSize: 10 }
      }
    ],
    signatureRect: { x: 372, y: 158, width: 156, height: 48 },
    dateOrigin: { x: 112, y: 162, fontSize: 10.5 }
  }
];

export function getFacingTemplate(id: FacingTemplateId): FacingTemplateConfig {
  return FACING_TEMPLATES.find((t) => t.id === id) ?? FACING_TEMPLATES[0]!;
}
