/**
 * Lightweight client-side decoder for SGOU legacy-encoded PDF text layers
 * (KrutiDev Hindi/Sanskrit & ML-TT Malayalam) so text selection, copy, and
 * in-PDF search emit readable Unicode instead of raw ASCII glyph codes.
 */

const KRUTIDEV_DETECT_RE = /(?:Ê½|±É|ºÉ|\|É|¨É|Eò|<EòÉ|iÉÉ|MÉ|VÉ|SÉ|xÉ)/;
const MLTT_DETECT_RE = /(?:aebmf|bqWnäv|tl-c-f|k-©m|in-em|bp-sS)/;

const KRUTIDEV_MAP: Array<[string, string]> = [
  ['Ê½xnÒ', 'हिन्दी'],
  ['ºÉÉÊ½iªÉ', 'साहित्य'],
  ['|É¨ÉÙJÉ', 'प्रमुख'],
  ['Eò½ÉxÉÒ', 'कहानी'],
  ['EòlÉÉ', 'कथा'],
  ['=nÂ¦É´É', 'उद्भव'],
  ['Ê´ÉEòÉºÉ', 'विकास'],
  ['´ªÉÉEò®hÉ', 'व्याकरण'],
  ['+ÉÊnEòÉ±É', 'आदिकाल'],
  ['<EòÉ<Ç', 'इकाई'],
  ['k', 'क'],
  ['K', 'ख'],
  ['M', 'ग'],
  ['?', 'घ'],
  ['S', 'च'],
  ['N', 'छ'],
  ['V', 'ज'],
  ['>', 'झ'],
  ['T', 'ट'],
  ['B', 'ठ'],
  ['M', 'ड'],
  ['<', 'इ'],
  ['x', 'न'],
  ['i', 'त'],
  ['n', 'द'],
  ['v', 'ध'],
  ['{', 'प'],
  ['Q', 'फ'],
  ['¤', 'ब'],
  ['¦', 'भ'],
  ['¨', 'म'],
  ['ª', 'य'],
  ['®', 'र'],
  ['±', 'ल'],
  ['´', 'व'],
  ['¶', 'श'],
  ['¹', 'ष'],
  ['º', 'स'],
  ['½', 'ह'],
  ['É', 'ा'],
  ['Ê', 'ि'],
  ['Ò', 'ी'],
  ['Ù', 'ु'],
  ['Ú', 'ू'],
  ['ä', 'े'],
  ['è', 'ै'],
  ['Éä', 'ो'],
  ['Éè', 'ौ'],
  ['Æ', 'ं'],
  ['±É', 'ल'],
  ['Eò', 'क'],
  ['+É', 'आ'],
  ['+', 'अ']
];

const MLTT_MAP: Array<[string, string]> = [
  ['aebmf', 'മലയാള'],
  ['bqWnäv', 'യൂണിറ്റ്'],
  ['bqWnäv', 'യൂണിറ്റ്'],
  ['k-©m', 'കലാ'],
  ['bp-sS', 'യുടെ'],
  ['a', 'മ'],
  ['b', 'യ'],
  ['c', 'ര'],
  ['d', 'ല'],
  ['e', 'വ'],
  ['f', 'ശ'],
  ['g', 'ഷ'],
  ['h', 'സ'],
  ['i', 'ഹ'],
  ['k', 'ക'],
  ['l', 'ള'],
  ['m', 'ാ'],
  ['n', 'ി'],
  ['o', 'ീ'],
  ['p', 'ു'],
  ['q', 'ൂ'],
  ['r', 'ൃ'],
  ['s', 'െ'],
  ['t', 'േ'],
  ['v', 'ൊ'],
  ['w', 'ോ'],
  ['x', 'ൗ'],
  ['y', '്']
];

function applyTable(input: string, table: Array<[string, string]>): string {
  let out = input;
  for (const [src, dst] of table) {
    if (out.includes(src)) out = out.split(src).join(dst);
  }
  return out;
}

export function decodeLegacyPdfString(raw: string): string {
  if (!raw || raw.length < 2) return raw;
  if (KRUTIDEV_DETECT_RE.test(raw)) {
    return applyTable(raw, KRUTIDEV_MAP);
  }
  if (MLTT_DETECT_RE.test(raw)) {
    return applyTable(raw, MLTT_MAP);
  }
  return raw;
}

export function normalizeLegacyTextContent<T extends { items?: Array<{ str?: string }> }>(
  content: T
): T {
  const items = content?.items;
  if (!Array.isArray(items) || items.length === 0) return content;
  const sample = items
    .slice(0, 40)
    .map((it) => it.str || '')
    .join(' ');
  const isKruti = KRUTIDEV_DETECT_RE.test(sample);
  const isMltt = MLTT_DETECT_RE.test(sample);
  if (!isKruti && !isMltt) return content;

  const table = isKruti ? KRUTIDEV_MAP : MLTT_MAP;
  for (const item of items) {
    if (typeof item.str === 'string' && item.str.length > 0) {
      item.str = applyTable(item.str, table);
    }
  }
  return content;
}
