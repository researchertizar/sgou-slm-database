/** Registry of 4 surgical, one-time, self-retiring contextual UX hints. */
export const HINT_IDS = {
  COURSE_CONTENTS: 'course_contents',
  READER_SWITCH: 'reader_switch',
  FIRST_BOOKMARK: 'first_bookmark',
  LEGACY_FONT: 'legacy_font'
} as const;

export type HintId = (typeof HINT_IDS)[keyof typeof HINT_IDS];
