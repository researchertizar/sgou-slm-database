/**
 * Per-font legacy PDF text decoder (ML-TT/FML Malayalam & KrutiDev/DevLys/Chanakya Devanagari)
 * with single-pass longest-match tokenization, Indic visual-to-logical reordering
 * (including Devanagari reph 'र्' & short-i 'ि', Malayalam pre-base 'െ/േ/ൈ/ൊ/ോ/ൗ'),
 * clean pass-through for Unicode Malayalam/Hindi/Sanskrit/Arabic/Tamil/Kannada,
 * and a runtime copy-quality safety gate.
 */

export type LegacyFontKind = 'none' | 'mltt' | 'krutidev' | 'unknown-legacy';

const MLTT_FONT_NAME_RE = /(?:ml[-_ ]?tt|fml[-_ ]?|revathi|karthika|manorama|indulekha|kaveri|malayalam\s*tt|gayathri[-_ ]?tt|ambili|jyothi|surya|nila)/i;
const KRUTI_FONT_NAME_RE = /(?:kruti|devlys|k010|chanakya|shusha|walkman[-_ ]?chanakya|agra|aparajita[-_ ]?legacy|shivaji)/i;

// Strict span-level fallback patterns (only matched on spans containing clear legacy signatures, NEVER English words)
const KRUTI_SPAN_RE = /(?:ºÉ|±É|Ê½|Eò|<Eò|iÉ|MÉ|VÉ|SÉ|xÉ|¨É|ªÉ|®Ò|Éä|Éè|Â¦|Æ|JÉ|\|É|ºÉÉÊ½)/;
const MLTT_SPAN_RE = /(?:aebmf|bqWnäv|tl-c-f|k-©m|in-em|bp-sS|§Ä|]m-Zm|\\-|N-cn|w-k-v|£m-c|kn-dm|cm-c|sN-bv)/;

// Pure Unicode script detectors — ALWAYS allowed through untouched!
const PURE_UNICODE_SCRIPT_RE = /[\u0600-\u06FF\u0900-\u097F\u0B80-\u0BFF\u0C80-\u0CFF\u0D00-\u0D7F]/;

// Single-pass ordered maps — NO duplicate keys! Longest multi-char tokens compiled first.
const KRUTIDEV_ENTRIES: ReadonlyArray<[string, string]> = [
  // Multi-word & high-frequency academic Hindi/Sanskrit phrases
  ['Ê½xnÒ', 'हिन्दी'],
  ['ºÉÉÊ½iªÉ', 'साहित्य'],
  ['<ÊiÉ½ÉºÉ', 'इतिहास'],
  ['|É¨ÉÙJÉ', 'प्रमुख'],
  ['Eò½ÉxÉÒ', 'कहानी'],
  ['EòlÉÉ', 'कथा'],
  ['=nÂ¦É´É', 'उद्भव'],
  ['Ê´ÉEòÉºÉ', 'विकास'],
  ['´ªÉÉEò®hÉ', 'व्याकरण'],
  ['+ÉÊnEòÉ±É', 'आदिकाल'],
  ['<EòÉ<Ç', 'इकाई'],
  ['®ÒÊiÉEòÉ±É', 'रीतिकाल'],
  ['¦ÉÊEiÉEòÉ±É', 'भक्तिकाल'],
  ['+ÉvÉÙÊxÉEò', 'आधुनिक'],
  ['EòÊ´ÉiÉÉ', 'कविता'],
  ['={ÉxªÉÉºÉ', 'उपन्यास'],
  ['xÉÉ]Eò', 'नाटक'],
  ['ÊxÉ¤ÉÆvÉ', 'निबंध'],
  ['¦ÉÉ¹ÉÉ', 'भाषा'],
  ['ºÉÆºEÞòÊiÉ', 'संस्कृति'],
  ['n¶ÉÇxÉ', 'दर्शन'],
  ['ºÉÉ®ÉÆ¶É', 'सारांश'],
  ['ºÉÆn¦ÉÇ', 'संदर्भ'],
  ['|É¶xÉ', 'प्रश्न'],
  ['=kÉ®', 'उत्तर'],
  ['JÉhb', 'खंड'],
  ['Ê´É¹ÉªÉ', 'विषय'],
  ['ºÉä', 'से'],
  ['EòÉ', 'का'],
  ['EòÒ', 'की'],
  ['Eäò', 'के'],
  ['iÉEò', 'तक'],
  ['¨ÉäÆ', 'में'],
  ['½Ò', 'ही'],
  ['±Éä', 'ले'],
  ['Éä', 'ो'],
  ['Éè', 'ौ'],
  ['+É', 'आ'],
  ['Eò', 'क'],
  ['JÉ', 'ख'],
  ['MÉ', 'ग'],
  ['?É', 'घ'],
  ['SÉ', 'च'],
  ['NÉ', 'छ'],
  ['VÉ', 'ज'],
  ['>É', 'झ'],
  ['iÉ', 'त'],
  ['lÉ', 'थ'],
  ['nÉ', 'दा'],
  ['vÉ', 'ध'],
  ['xÉ', 'न'],
  ['{É', 'प'],
  ['Qò', 'फ'],
  ['¤É', 'ब'],
  ['¦É', 'भ'],
  ['¨É', 'म'],
  ['ªÉ', 'य'],
  ['®', 'र'],
  ['±É', 'ल'],
  ['´É', 'व'],
  ['¶É', 'श'],
  ['¹É', 'ष'],
  ['ºÉ', 'स'],
  ['½', 'ह'],
  ['hÉ', 'ण'],
  ['b÷', 'ड़'],
  ['<', 'इ'],
  ['>', 'झ'],
  ['=', 'उ'],
  ['+', 'अ'],
  ['T', 'ट'],
  ['B', 'ठ'],
  ['M', 'ड'],
  ['k', 'ा'],
  ['É', 'ा'],
  ['Ê', '\uE000'], // visual pre-base short-i sentinel
  ['Ò', 'ी'],
  ['Ù', 'ु'],
  ['Ú', 'ू'],
  ['ä', 'े'],
  ['è', 'ै'],
  ['Æ', 'ं'],
  ['¡', 'ँ'],
  ['Ç', '\uE004'], // Devanagari visual post-cluster reph sentinel (reordered BEFORE cluster!)
  ['Â', '\u094d'], // halant / virama
  ['n', 'द'],
  ['v', 'ध'],
  ['i', 'त'],
  ['x', 'न'],
  ['l', 'थ'],
  ['{', 'प'],
  ['¤', 'ब'],
  ['¦', 'भ'],
  ['¨', 'म'],
  ['ª', 'य'],
  ['±', 'ल'],
  ['´', 'व'],
  ['¶', 'श'],
  ['¹', 'ष'],
  ['º', 'स'],
  ['S', 'च'],
  ['N', 'छ'],
  ['V', 'ज'],
  ['h', 'ण'],
  ['E', 'क्'],
  ['J', 'ख्'],
  ['G', 'ग्'],
  ['Q', 'फ'],
  ['K', 'ख'],
  ['|', 'प्र']
];

// Single-pass ML-TT (Revathi / Karthika / FML) table — zero duplicate keys!
const MLTT_ENTRIES: ReadonlyArray<[string, string]> = [
  // Verified high-frequency SGOU academic Malayalam words & suffixes
  ['aebmf', 'മലയാള'],
  ['bqWnäv', 'യൂണിറ്റ്'],
  ['k-©m', 'കലാ'],
  ['bp-sS', 'യുടെ'],
  ['tl-c-f', 'കേരള'],
  ['in-em', 'ഹിന്ദി'],
  ['§Ä', 'ങ്ങൾ'],
  ['äv', 'റ്റ്'],
  ['ss', '\uE003'], // visual pre-base ൈ sentinel (reordered cleanly after consonant cluster!)
  ['¶', 'ൾ'],
  ['¸', 'ൽ'],
  ['®', 'ർ'],
  ['¬', 'ൻ'],
  ['³', 'ൺ'],
  ['©', 'ല'],
  ['ª', 'വ'],
  ['«', 'ശ'],
  ['¯', 'ഷ'],
  ['°', 'സ'],
  ['±', 'ഹ'],
  ['²', 'ള'],
  ['´', 'ഴ'],
  ['µ', 'റ'],
  ['§', 'ങ്ങ'],
  ['Ä', 'ൾ'],
  ['W', 'ണി'],
  ['X', 'രി'],
  ['Z', 'ലി'],
  ['N', 'ണ'],
  ['Ö', 'ണ്ട'],
  ['×', 'ന്റ'],
  ['Ø', 'ന്ത'],
  ['Ù', 'മ്പ'],
  ['Ú', 'മ്മ'],
  ['Û', 'ല്ല'],
  ['Ü', 'വ്വ'],
  ['Ý', 'ശ്ശ'],
  ['Þ', 'സ്സ'],
  ['ß', 'ള്ള'],
  ['à', 'ക്ഷ'],
  ['k', 'ക'],
  ['J', 'ഖ'],
  ['K', 'ഗ'],
  ['L', 'ഘ'],
  ['M', 'ങ'],
  ['c', 'ച'],
  ['C', 'ഛ'],
  ['P', 'ജ'],
  ['Q', 'ഝ'],
  ['R', 'ഞ'],
  ['S', 'ട'],
  ['T', 'ഠ'],
  ['U', 'ഡ'],
  ['V', 'ഢ'],
  ['t', '\uE002'], // visual pre-base േ sentinel
  ['s', '\uE001'], // visual pre-base െ sentinel
  ['m', '\u0d3e'], // ാ
  ['n', '\u0d3f'], // ി
  ['o', '\u0d40'], // ീ
  ['p', '\u0d41'], // ു
  ['q', '\u0d42'], // ൂ
  ['r', '\u0d43'], // ൃ
  ['v', '\u0d4a'], // ൊ
  ['w', '\u0d4b'], // ോ
  ['x', '\u0d57'], // ൗ
  ['y', '\u0d4d'], // ്
  ['a', 'മ'],
  ['b', 'യ'],
  ['d', 'ല'],
  ['e', 'വ'],
  ['f', 'ശ'],
  ['g', 'ഷ'],
  ['h', 'സ'],
  ['i', 'ഹ'],
  ['j', 'ള'],
  ['l', 'ള'],
  ['u', 'ഴ'],
  ['z', 'റ']
];

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function buildSinglePassRegex(entries: ReadonlyArray<[string, string]>): { re: RegExp; map: Map<string, string> } {
  const map = new Map<string, string>();
  const keys: string[] = [];
  for (const [k, v] of entries) {
    if (!map.has(k)) {
      map.set(k, v);
      keys.push(k);
    }
  }
  keys.sort((a, b) => b.length - a.length);
  const re = new RegExp(keys.map(escapeRegExp).join('|'), 'g');
  return { re, map };
}

const KRUTI_COMPILED = buildSinglePassRegex(KRUTIDEV_ENTRIES);
const MLTT_COMPILED = buildSinglePassRegex(MLTT_ENTRIES);

function reorderDevanagari(text: string): string {
  // 1) Reorder visual pre-base short-i sentinel ('\uE000') after consonant cluster
  let out = text
    .replace(/\uE000([\u0915-\u0939\u0958-\u095f](?:\u094d[\u0915-\u0939\u0958-\u095f])*)/g, '$1\u093f')
    .replace(/\uE000/g, '\u093f');
  // 2) Reorder visual post-cluster reph ('\uE004') BEFORE preceding consonant cluster + matras
  out = out
    .replace(/([\u0915-\u0939\u0958-\u095f](?:\u094d[\u0915-\u0939\u0958-\u095f])*[\u093e-\u094c\u0901-\u0903]*)\uE004/g, '\u0930\u094d$1')
    .replace(/\uE004/g, '\u0930\u094d');
  // 3) Combine split matras
  out = out
    .replace(/\u093e\u0947/g, '\u094b')
    .replace(/\u093e\u0948/g, '\u094c')
    .replace(/\u0905\u093e/g, '\u0906');
  return out.normalize('NFC');
}

function reorderMalayalam(text: string): string {
  let out = text
    .replace(/\uE001([\u0d15-\u0d39](?:\u0d4d[\u0d15-\u0d39])*)\u0d3e/g, '$1\u0d4a')
    .replace(/\uE002([\u0d15-\u0d39](?:\u0d4d[\u0d15-\u0d39])*)\u0d3e/g, '$1\u0d4b')
    .replace(/\uE001([\u0d15-\u0d39](?:\u0d4d[\u0d15-\u0d39])*)\u0d57/g, '$1\u0d4c')
    .replace(/\uE001([\u0d15-\u0d39](?:\u0d4d[\u0d15-\u0d39])*)/g, '$1\u0d46')
    .replace(/\uE002([\u0d15-\u0d39](?:\u0d4d[\u0d15-\u0d39])*)/g, '$1\u0d47')
    .replace(/\uE003([\u0d15-\u0d39](?:\u0d4d[\u0d15-\u0d39])*)/g, '$1\u0d48')
    .replace(/\uE001/g, '\u0d46')
    .replace(/\uE002/g, '\u0d47')
    .replace(/\uE003/g, '\u0d48');
  return out.normalize('NFC');
}

/** Determine whether a single span belongs to a legacy non-Unicode Indic font. */
export function detectSpanFontKind(spanText: string, fontRealName?: string): LegacyFontKind {
  if (!spanText || !spanText.trim()) return 'none';
  if (PURE_UNICODE_SCRIPT_RE.test(spanText) && !MOJIBAKE_RESIDUE_RE.test(spanText)) {
    return 'none';
  }
  if (fontRealName) {
    if (MLTT_FONT_NAME_RE.test(fontRealName)) return 'mltt';
    if (KRUTI_FONT_NAME_RE.test(fontRealName)) return 'krutidev';
    if (/times|helvetica|arial|calibri|cambria|georgia|noto|lohit|rachana|meera|anjali|mangal|nirmala|kokila|utsaah|free|dejavu|liberation|roboto|inter|jakarta|courier|symbol/i.test(fontRealName)) {
      return 'none';
    }
  }
  if (KRUTI_SPAN_RE.test(spanText)) return 'krutidev';
  if (MLTT_SPAN_RE.test(spanText)) return 'mltt';
  return 'none';
}

export function decodeLegacySpan(raw: string, fontRealName?: string): { text: string; kind: LegacyFontKind } {
  const kind = detectSpanFontKind(raw, fontRealName);
  if (kind === 'none' || kind === 'unknown-legacy') return { text: raw, kind };
  if (kind === 'krutidev') {
    const mapped = raw.replace(KRUTI_COMPILED.re, (tok) => KRUTI_COMPILED.map.get(tok) ?? tok);
    return { text: reorderDevanagari(mapped), kind };
  }
  const mapped = raw.replace(MLTT_COMPILED.re, (tok) => MLTT_COMPILED.map.get(tok) ?? tok);
  return { text: reorderMalayalam(mapped), kind };
}

/** Backward-compatible helper for unit tests & string callers. */
export function decodeLegacyPdfString(raw: string, fontRealName?: string): string {
  return decodeLegacySpan(raw, fontRealName).text;
}

export interface TextContentNormalizationStats {
  legacySpans: number;
  decodedKinds: LegacyFontKind[];
  flaggedFonts: string[];
}

export function normalizeLegacyTextContent<T extends { items?: Array<{ str?: string; fontName?: string }> }>(
  content: T,
  fontResolver?: (fontName: string) => string | undefined
): T & { __legacyStats?: TextContentNormalizationStats } {
  const items = content?.items;
  if (!Array.isArray(items) || items.length === 0) return content;

  let legacySpans = 0;
  const kinds = new Set<LegacyFontKind>();
  const flaggedFonts = new Set<string>();

  for (const item of items) {
    if (typeof item.str !== 'string' || item.str.length === 0) continue;
    const realName = item.fontName && fontResolver ? fontResolver(item.fontName) : undefined;
    const { text, kind } = decodeLegacySpan(item.str, realName);
    if (kind !== 'none') {
      legacySpans++;
      kinds.add(kind);
      item.str = text;
      if (realName && hasSuspectMojibake(text)) flaggedFonts.add(realName);
    } else if (hasSuspectMojibake(item.str)) {
      legacySpans++;
      kinds.add('unknown-legacy');
      if (realName) flaggedFonts.add(realName);
    }
  }

  return Object.assign(content, {
    __legacyStats: {
      legacySpans,
      decodedKinds: Array.from(kinds),
      flaggedFonts: Array.from(flaggedFonts)
    }
  });
}

// High-confidence mojibake markers left over from unmapped KrutiDev / ML-TT / Latin-1-as-Indic encodings
const MOJIBAKE_RESIDUE_RE = /(?:[ÊÉ±º½¤¦¨ª«¬®¯°²³´µ¶·¸¹»¼½¾¿]{2,}|(?:[a-zA-Z]-){3,}[a-zA-Z]|[\u0080-\u009f]|\ufffd|tl-c-f|bqWnäv|ºÉÉÊ|EòÉ|iÉÉ)/;

export function hasSuspectMojibake(text: string): boolean {
  if (!text || text.length < 3) return false;
  return MOJIBAKE_RESIDUE_RE.test(text);
}

export interface CopyQualityResult {
  canCopy: boolean;
  reason?: 'legacy-mojibake' | 'replacement-chars';
  cleanText: string;
}

/**
 * Runtime Copy Safety Gate:
 *  - Pure English / valid Unicode Malayalam, Devanagari, Arabic, Sanskrit, Tamil, Kannada -> ALWAYS allowed (`canCopy: true`).
 *  - Unmapped legacy mojibake or replacement chars -> suppress Copy/Quote (`canCopy: false`) so broken
 *    text never lands in student notes, and invite a 1-tap Font Report!
 */
export function verifyDecodedTextQuality(selectedText: string): CopyQualityResult {
  const clean = (selectedText || '').normalize('NFC').trim();
  if (!clean) return { canCopy: false, cleanText: '' };
  if (clean.includes('\ufffd')) {
    return { canCopy: false, reason: 'replacement-chars', cleanText: clean };
  }
  if (MOJIBAKE_RESIDUE_RE.test(clean)) {
    return { canCopy: false, reason: 'legacy-mojibake', cleanText: clean };
  }
  return { canCopy: true, cleanText: clean };
}
