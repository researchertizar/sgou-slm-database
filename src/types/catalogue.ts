/** Shared domain contracts for catalogue records, student preferences, reading progress, and offline downloads. */
export type Level = 'FYUG' | 'UG' | 'PG';
export type DocKind = 'book' | 'paper';
export type WindowClass = 'compact' | 'medium' | 'expanded';
export type ThemeMode = 'system' | 'light' | 'dark';
export type ComfortMode = 'normal' | 'sepia' | 'dark' | 'contrast';
export type AiMode = 'malayalam' | 'english' | 'questions' | 'revision';
export type UiLang = 'en' | 'ml';

export interface ReaderHighlight {
  id: string;
  spec: string;
  page: number;
  text: string;
  t: number;
}

export interface StudentProfile {
  schemaVersion: 1;
  programmeIndex: number | null;
  semester: number | null;
  language: UiLang;
  examMode: boolean;
  theme: ThemeMode;
  comfort: ComfortMode;
  reminders: { enabled: boolean; days: number[]; localTime: string };
}

export interface StudyProgress {
  schemaVersion: 1;
  docSpec: string;
  currentPage: number;
  totalPages: number | null;
  lastUpdatedAt: number;
  completion: 'in_progress' | 'complete';
  bookmarks: number[];
  highlights: ReaderHighlight[];
}

export type RawCourseTuple = [name: string, code: string, path: string];
export type RawPaperTuple = [
  code: string,
  title: string,
  sem: number,
  sortYm: number,
  session: string,
  batch: string,
  path: string,
  badNote: string
];

export interface RawProgramme {
  id: string;
  n: string;
  s: string;
  l: Level;
  sem: [semNum: number, courses: RawCourseTuple[]][];
  p: RawPaperTuple[];
}

export interface PaperEntry {
  code: string;
  title: string;
  sem: number;
  sortYm: number;
  session: string;
  batch: string;
  path: string;
  bad: string;
  pi: number;
  xi: number;
}

export interface Subject {
  key: string;
  pi: number;
  ci: number;
  sem: number;
  name: string;
  code: string;
  path: string;
  papers: PaperEntry[];
}

export interface Programme {
  index: number;
  id: string;
  n: string;
  s: string;
  l: Level;
  semNums: number[];
  courses: Subject[];
  papers: PaperEntry[];
  extra: Record<number, PaperEntry[]>;
  unmatchedCount: number;
}

export interface Doc {
  spec: string;
  kind: DocKind;
  title: string;
  sub: string;
  session: string;
  url: string;
  bad: string;
  code: string;
  name: string;
  prog: string;
  lv: Level;
  sem: number;
  fname: string;
}

export interface CatalogueManifest {
  version: string;
  generatedAt: string;
  dataHash: string;
  cdnBase: string;
  counts: {
    programmes: number;
    books: number;
    papers: number;
    joinedPapers?: number;
    unmatchedPapers: number;
    flaggedPapers: number;
    undatedPapers?: number;
  };
}

export interface CatalogueIndex {
  programmes: Programme[];
  subjects: Subject[];
  byKey: Map<string, Subject>;
  byCode: Map<string, Subject>;
  byProgId: Map<string, Programme>;
  verifiedAt?: string;
  counts: {
    programmes: number;
    books: number;
    papers: number;
    unmatchedPapers: number;
    flaggedPapers: number;
  };
  docsOf: (subject: Subject) => Doc[];
  docFromSpec: (spec: string) => Doc | null;
}

export interface ReadingProgress {
  spec: string;
  title: string;
  sub: string;
  page: number;
  total: number;
  updatedAt?: number;
}

export interface DownloadRecord {
  url: string;
  fname: string;
  sizeBytes: number;
  prog: string;
  kind: DocKind;
  spec: string;
  t: number;
}
