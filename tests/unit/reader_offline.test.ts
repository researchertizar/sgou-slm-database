import { describe, it, expect } from 'vitest';
import { clampScale, buildPdfSourceCandidates, getOptimalRasterScale } from '../../src/reader/pdf-engine';
import { hasEnoughStorage, OFFLINE_CACHE_NAME } from '../../src/offline/downloads';

describe('PDF.js engine helpers', () => {
  it('clamps zoom scales to [0.35, 3.5] and caps raster scale by memory tier', () => {
    expect(clampScale(0.1)).toBe(0.35);
    expect(clampScale(5)).toBe(3.5);
    expect(clampScale(1.5)).toBe(1.5);
    expect(getOptimalRasterScale(2.0, 2, 2, false)).toBeLessThanOrEqual(1.25);
    expect(getOptimalRasterScale(1.5, 2, 8, false)).toBe(3.0);
  });

  it('builds direct + Worker proxy fallback candidates for CloudFront PDFs', () => {
    const candidates = buildPdfSourceCandidates(
      'https://d198y4z1gpgoxg.cloudfront.net/uploads/slm/test.pdf',
      'https://sgou-pdf-proxy.researcher-tizar.workers.dev'
    );
    expect(candidates).toEqual([
      'https://d198y4z1gpgoxg.cloudfront.net/uploads/slm/test.pdf',
      'https://sgou-pdf-proxy.researcher-tizar.workers.dev?url=' +
        encodeURIComponent('https://d198y4z1gpgoxg.cloudfront.net/uploads/slm/test.pdf') +
        '&inline=1'
    ]);
  });
});

describe('Offline Cache Storage checks', () => {
  it('uses dedicated offline cache bucket and checks available quota', () => {
    expect(OFFLINE_CACHE_NAME).toBe('sgou-offline-docs');
    expect(hasEnoughStorage({ quota: 100_000_000, usage: 99_500_000 }, 2_000_000)).toBe(false);
    expect(hasEnoughStorage({ quota: 100_000_000, usage: 10_000_000 }, 2_000_000)).toBe(true);
  });
});
