/** Checks sheet markup and action contracts independently from browser presentation. */
import { describe, it, expect } from 'vitest';
import { buildUpiUri } from '../../src/sheets/support';
import { buildReportText } from '../../src/sheets/report';
import { buildPartnerWhatsAppUrl } from '../../src/sheets/partner';
import { computeAiCacheKey } from '../../src/sheets/ai-companion';
import type { Doc } from '../../src/types/catalogue';

const EMOJI_RE = /[\u{1F300}-\u{1F64F}\u{1F680}-\u{1F6FF}\u{1F900}-\u{1F9FF}\u{1FA70}-\u{1FAFF}]/u;

const SAMPLE_DOC: Doc = {
  spec: 'c|0-0|0',
  kind: 'book',
  title: 'Textbook',
  sub: 'Self-learning material',
  session: '',
  url: 'https://d198y4z1gpgoxg.cloudfront.net/uploads/slm/test.pdf',
  bad: '',
  code: 'B21EG01LC',
  name: 'Reading and Writing English',
  prog: 'B.A. Arabic',
  lv: 'UG',
  sem: 1,
  fname: 'B21EG01LC Reading and Writing English - Textbook'
};

describe('Support, report, partner, and AI helpers', () => {
  it('builds valid fixed and open-amount UPI payment deep links', () => {
    const uri = buildUpiUri(50);
    expect(uri).toContain('upi://pay?pa=ahayas.info@oksbi');
    expect(uri).toContain('am=50');
    expect(uri).toContain('cu=INR');

    const openUri = buildUpiUri(null);
    expect(openUri).toContain('upi://pay?pa=ahayas.info@oksbi');
    expect(openUri).not.toContain('am=');
    expect(openUri).toContain('cu=INR');
  });

  it('generates zero-emoji report text and partner WhatsApp link', () => {
    const rep = buildReportText(SAMPLE_DOC, 'Wrong document', 'Page 3 blank');
    expect(rep).toContain('B21EG01LC');
    expect(rep).toContain('Wrong document');
    expect(EMOJI_RE.test(rep)).toBe(false);

    const wa = buildPartnerWhatsAppUrl('ABC College', 'Dr. Rao', '+919999999999', 'Colleges & study centres');
    expect(wa.startsWith('https://wa.me/919544572262?text=')).toBe(true);
    expect(EMOJI_RE.test(decodeURIComponent(wa))).toBe(false);
  });

  it('produces deterministic AI cache keys per course, page, and mode', async () => {
    const k1 = await computeAiCacheKey('B21EG01LC', 12, 'malayalam');
    const k2 = await computeAiCacheKey('B21EG01LC', 12, 'malayalam');
    const k3 = await computeAiCacheKey('B21EG01LC', 13, 'malayalam');
    expect(k1).toBe(k2);
    expect(k1).not.toBe(k3);
    expect(k1.length).toBeGreaterThan(8);
  });
});
