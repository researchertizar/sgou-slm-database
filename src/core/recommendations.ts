/** Locally derived, explainable next study action. Zero network or account dependency. */
export interface StudyActionCandidate {
  spec: string;
  title: string;
  href: string;
  updatedAt?: number;
  page?: number;
  total?: number;
}

export interface NextAction extends StudyActionCandidate {
  type: 'resume' | 'exam-paper' | 'recent' | 'saved' | 'discover';
  reason: 'unfinished-reading' | 'exam-mode' | 'recent-activity' | 'saved-material' | 'discovery';
}

export interface NextActionInput {
  reading?: StudyActionCandidate | null;
  examMode?: boolean;
  examPapers?: StudyActionCandidate[];
  recent?: StudyActionCandidate[];
  saved?: StudyActionCandidate[];
}

function validCandidate(item: StudyActionCandidate | null | undefined): item is StudyActionCandidate {
  return Boolean(item && item.spec && item.title && item.href);
}

function newest(items: StudyActionCandidate[] = []): StudyActionCandidate | undefined {
  return items.filter(validCandidate).sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0))[0];
}

export function deriveNextAction(input: NextActionInput): NextAction {
  const reading = input.reading;
  if (
    validCandidate(reading) &&
    Number.isFinite(reading.page) &&
    Number.isFinite(reading.total) &&
    reading.page! >= 1 &&
    reading.total! > reading.page!
  ) {
    return { ...reading, type: 'resume', reason: 'unfinished-reading' };
  }

  if (input.examMode) {
    const paper = newest(input.examPapers);
    if (paper) return { ...paper, type: 'exam-paper', reason: 'exam-mode' };
  }

  const recent = newest(input.recent);
  if (recent) return { ...recent, type: 'recent', reason: 'recent-activity' };

  const saved = newest(input.saved);
  if (saved) return { ...saved, type: 'saved', reason: 'saved-material' };

  return { spec: '', title: 'Find your next study material', href: '/explore', type: 'discover', reason: 'discovery' };
}
