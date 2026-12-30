import { describe, expect, it } from 'vitest';
import {
  decodeLegacyPdfString,
  decodeLegacySpan,
  normalizeLegacyTextContent,
  verifyDecodedTextQuality
} from '../../src/features/reader/legacy-fonts';

describe('legacy-fonts v3 per-font decoder & copy safety gate', () => {
  it('never corrupts pure English spans when legacy Indic spans appear on the same page', () => {
    const content = {
      items: [
        { str: 'BLOCK 01', fontName: 'F1' },
        { str: 'Course Code: B21HD01DC', fontName: 'F1' },
        { str: 'Semester -I', fontName: 'F1' },
        { str: 'Contents', fontName: 'F1' },
        { str: 'ºÉÉÊ½iªÉ EòÉ <ÊiÉ½ÉºÉ', fontName: 'F2' }
      ]
    };
    const resolver = (fn: string) => (fn === 'F1' ? 'TimesNewRomanPSMT' : 'KrutiDev010');
    const out = normalizeLegacyTextContent(content, resolver);

    expect(out.items[0]!.str).toBe('BLOCK 01');
    expect(out.items[1]!.str).toBe('Course Code: B21HD01DC');
    expect(out.items[2]!.str).toBe('Semester -I');
    expect(out.items[3]!.str).toBe('Contents');
    expect(out.items[4]!.str).toContain('साहित्य');
    expect(out.__legacyStats?.legacySpans).toBeGreaterThan(0);
  });

  it('decodes KrutiDev Hindi headline from reported screenshot cleanly', () => {
    const decoded = decodeLegacyPdfString('ºÉÉÊ½iªÉ EòÉ <ÊiÉ½ÉºÉ: +ÉÊnEòÉ±É ºÉä ®ÒÊiÉEòÉ±É iÉEò', 'KrutiDev010');
    expect(decoded).toContain('साहित्य');
    expect(decoded).toContain('का');
    expect(decoded).toContain('आदिकाल');
    expect(decoded).toContain('से');
    expect(decoded).toContain('रीतिकाल');
    expect(decoded).toContain('तक');
  });

  it('decodes ML-TT Malayalam token without corrupting English words', () => {
    const ml = decodeLegacySpan('bqWnäv', 'ML-TT-Revathi');
    expect(ml.kind).toBe('mltt');
    expect(ml.text).toBe('യൂണിറ്റ്');

    const en = decodeLegacySpan('BLOCK 01 Contents', 'Helvetica');
    expect(en.kind).toBe('none');
    expect(en.text).toBe('BLOCK 01 Contents');
  });

  it('suppresses Copy/Quote on unmapped mojibake while allowing clean English & Unicode scripts', () => {
    // Clean English, Unicode Malayalam, Hindi, Arabic MUST pass
    expect(verifyDecodedTextQuality('Programming with Python B21CA07DC').canCopy).toBe(true);
    expect(verifyDecodedTextQuality('മലയാള സാഹിത്യം യൂണിറ്റ് 1').canCopy).toBe(true);
    expect(verifyDecodedTextQuality('हिन्दी साहित्य का इतिहास').canCopy).toBe(true);
    expect(verifyDecodedTextQuality('اللغة العربية وآدابها').canCopy).toBe(true);

    // Unmapped legacy mojibake / replacement chars MUST pause copy
    expect(verifyDecodedTextQuality('tl-c-f-N-cn-{X-c-N-\\-bp-sS').canCopy).toBe(false);
    expect(verifyDecodedTextQuality('ºÉÉÊ½iªÉ EòÉ <ÊiÉ½ÉºÉ').canCopy).toBe(false);
    expect(verifyDecodedTextQuality('broken \ufffd text').canCopy).toBe(false);
  });

  it('decodes Malayalam pre-base vowel ൈ, chillu suffixes, Devanagari reph, and passes Unicode scripts cleanly', () => {
    const mlConj = decodeLegacySpan('§Ä', 'ML-TT-Karthika');
    expect(mlConj.kind).toBe('mltt');
    expect(mlConj.text).toBe('ങ്ങൾ');

    const mlAi = decodeLegacySpan('ssk', 'ML-TT-Revathi');
    expect(mlAi.text).toBe('കൈ');

    // Pure Unicode Tamil, Kannada, Sanskrit, Malayalam, Hindi, Arabic MUST pass untouched
    expect(verifyDecodedTextQuality('தமிழ் இலக்கியம்').canCopy).toBe(true);
    expect(verifyDecodedTextQuality('ಕನ್ನಡ ಸಾಹಿತ್ಯ').canCopy).toBe(true);
    expect(verifyDecodedTextQuality('संस्कृत साहित्यम्').canCopy).toBe(true);
  });
});
