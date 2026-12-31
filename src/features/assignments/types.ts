/** Data models for the offline-first SGOU Scholar Assignment Studio. */

export type FacingMarks = 15 | 10 | 5;
export type FacingFormNo = 'I' | 'II';

export type FacingTemplateId =
  | 'form-1-15m'
  | 'form-2-15m'
  | 'form-1-10m'
  | 'form-2-10m'
  | 'form-1-5m'
  | 'form-2-5m'
  // Legacy aliases retained so existing IndexedDB drafts load seamlessly
  | 'theory-form-1'
  | 'theory-form-2'
  | 'theory-form-3'
  | 'practical';

export type PageRotation = 0 | 90 | 180 | 270;

export type ExportQuality = 'small' | 'balanced' | 'high';

export type StudioStep = 'details' | 'pages' | 'export';

export type ScanFilterMode =
  | 'original'
  | 'magic'
  | 'lighten'
  | 'noshadow'
  | 'gray'
  | 'bw'
  | 'eco';

export interface QuadPoint {
  x: number; // normalized 0..1
  y: number; // normalized 0..1
}

export type CropQuad = [QuadPoint, QuadPoint, QuadPoint, QuadPoint]; // TL, TR, BR, BL

export interface ScanAdjustments {
  brightness: number; // -50..50
  contrast: number;   // -50..50
  sharpness: number;  // 0..50
}

export type PdfFitMode = 'fit' | 'fill' | 'original';

export const DEFAULT_ADJUSTMENTS: ScanAdjustments = { brightness: 0, contrast: 0, sharpness: 0 };
export const FULL_QUAD: CropQuad = [
  { x: 0, y: 0 },
  { x: 1, y: 0 },
  { x: 1, y: 1 },
  { x: 0, y: 1 }
];

export interface StudentAssignmentProfile {
  name: string;
  enrollmentNo: string;
  programme: string;
  semester: string;
  regionalCentre?: string;
  centre: string;
  defaultSubmissionDate: string; // DD/MM/YYYY
  signatureMimeType?: 'image/png';
  updatedAt: number;
}

export interface AssignmentPage {
  id: string;
  kind: 'image' | 'pdf-page';
  sourceFileName: string;
  rotation: PageRotation;
  width: number;
  height: number;
  useEnhanced: boolean; // ALWAYS defaults to false (opt-in, non-destructive)
  hasEnhancedBlob: boolean;
  filterMode?: ScanFilterMode;
  adjustments?: ScanAdjustments;
  cropQuad?: CropQuad;
  createdAt: number;
}

export interface AssignmentDraft {
  id: string;
  templateId: FacingTemplateId;
  courseCode: string;
  courseTitle: string;
  setLabel: string;
  submissionDate: string; // DD/MM/YYYY
  includeTopicCover: boolean;
  topicPrompt: string;
  extraFields?: Record<string, string>;
  profileOverride?: Partial<StudentAssignmentProfile>;
  exportQuality: ExportQuality;
  pageFit?: PdfFitMode;
  includeWatermark?: boolean;
  pageOrder: string[];
  updatedAt: number;
}

export interface StudioPrefill {
  courseCode?: string;
  courseTitle?: string;
  programme?: string;
  semester?: string;
}

export function todayDisplayDate(now = new Date()): string {
  const d = String(now.getDate()).padStart(2, '0');
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const y = now.getFullYear();
  return `${d}/${m}/${y}`;
}

export function createEmptyProfile(programme = '', semester = ''): StudentAssignmentProfile {
  return {
    name: '',
    enrollmentNo: '',
    programme,
    semester,
    centre: '',
    defaultSubmissionDate: todayDisplayDate(),
    updatedAt: Date.now()
  };
}

export function isProfileComplete(
  profile: StudentAssignmentProfile | null,
  hasSignature: boolean
): boolean {
  if (!profile) return false;
  return Boolean(
    profile.name.trim() &&
      profile.enrollmentNo.trim() &&
      profile.programme.trim() &&
      profile.semester.trim() &&
      profile.centre.trim() &&
      hasSignature
  );
}

export function formatRelativeTime(ts: number, now = Date.now()): string {
  const diffSec = Math.max(0, Math.floor((now - ts) / 1000));
  if (diffSec < 60) return 'Just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const d = new Date(ts);
  return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
}
