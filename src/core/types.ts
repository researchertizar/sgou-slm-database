/** Pure domain contracts for SGOU Scholar v3 (zero DOM imports). */
export type Level = 'FYUG' | 'UG' | 'PG';
export type DocKind = 'book' | 'paper';
export type WindowClass = 'compact' | 'medium' | 'expanded';
export type ThemeMode = 'system' | 'light' | 'dark';
export type ComfortMode = 'normal' | 'sepia' | 'dark' | 'contrast';
export type UiLang = 'en' | 'ml';
export type DeskTab = 'offline' | 'notes' | 'assignments';
export type NavTab = 'study' | 'explore' | 'desk' | 'settings';

export type Route =
  | { name: 'setup' }
  | { name: 'study' }
  | { name: 'explore'; level?: Level | 'star' | '' }
  | { name: 'programme'; progId: string; sem?: number }
  | { name: 'course'; code?: string; key?: string; prog?: string }
  | { name: 'search'; query?: string; assignmentNotice?: boolean }
  | { name: 'materialList'; kind: 'book' | 'paper' }
  | { name: 'desk'; tab: DeskTab }
  | { name: 'assignments' }
  | { name: 'assignmentEditor'; id: string }
  | { name: 'settings' }
  | { name: 'profile' }
  | { name: 'reader'; spec?: string; url?: string; title?: string; page?: number }
  | { name: 'notFound'; path: string };

export interface ReaderHighlight {
  id: string;
  spec: string;
  page: number;
  text: string;
  t: number;
}

export interface RawProgramme {
  id: string;
  n: string;
  s: string;
  l: Level;
  sem: [semNum: number, courses: [name: string, code: string, path: string][]][];
  p: [code: string, title: string, sem: number, sortYm: number, session: string, batch: string, path: string, badNote: string][];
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

export interface LocalReport {
  kind: 'feedback' | 'doc_issue' | 'font_issue';
  category: string;
  sentiment?: string;
  issue: string;
  note?: string;
  doc?: string;
  t: number;
}

export interface LocalLead {
  org: string;
  who: string;
  contact: string;
  tier: string;
  dist?: string;
  note?: string;
  t: number;
}
