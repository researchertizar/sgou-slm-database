import { describe, expect, it } from 'vitest';
import { decodeLegacyPdfString, normalizeLegacyTextContent } from '../../src/reader/legacy-fonts';

describe('legacy PDF text-layer decoder', () => {
  it('decodes KrutiDev Hindi strings to Unicode Devanagari', () => {
    const decoded = decodeLegacyPdfString('Ê½xnÒ ºÉÉÊ½iªÉ');
    expect(decoded).toContain('हिन्दी');
    expect(decoded).toContain('साहित्य');
  });

  it('decodes ML-TT Malayalam strings to Unicode Malayalam', () => {
    const decoded = decodeLegacyPdfString('aebmf bqWnäv');
    expect(decoded).toContain('മലയാള');
    expect(decoded).toContain('യൂണിറ്റ്');
  });

  it('leaves normal English text untouched', () => {
    const res = normalizeLegacyTextContent({ items: [{ str: 'Course Code: B21HD01DC' }] });
    expect(res.items[0]?.str).toBe('Course Code: B21HD01DC');
  });
});
