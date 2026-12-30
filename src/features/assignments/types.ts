/** Data models for the offline-first SGOU Scholar Assignment Studio. */

export type FacingTemplateId =
  | 'theory-form-1'
  | 'theory-form-2'
  | 'theory-form-3'
  | 'practical';

export type PageRotation = 0 | 90 | 180 | 270;

export type ExportQuality = 'small' | 'balanced' | 'high';

export type StudioStep = 'details' | 'pages' | 'export';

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
