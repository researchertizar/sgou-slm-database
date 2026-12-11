/** Checks reader/offline cache contracts, especially URL keys and range-compatible behavior. */
import fs from 'node:fs';
import path from 'node:path';
import { describe, it, expect } from 'vitest';
import { clampScale, buildPdfSourceCandidates, getOptimalRasterScale, preloadPdfRuntime } from '../../src/reader/pdf-engine';
import { hasEnoughStorage, isPdfMagicHeader, OFFLINE_CACHE_NAME, resolveDownloadUrl } from '../../src/offline/downloads';

describe('PDF.js engine helpers', () => {
  it('exposes lazy preloadPdfRuntime and configures range streaming with disableAutoFetch: true', () => {
    expect(typeof preloadPdfRuntime).toBe('function');
    const engineSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/reader/pdf-engine.ts'), 'utf8');
    expect(engineSrc).toContain('disableAutoFetch: true');
    expect(engineSrc).toContain('rangeChunkSize: 262144');
    const workerSrc = fs.readFileSync(path.resolve(process.cwd(), 'cloudflare-worker/worker.js'), 'utf8');
    expect(workerSrc).toContain("request.method !== 'GET' && request.method !== 'HEAD'");
    expect(workerSrc).toContain('if (!bypassFullCache)');
  });
  it('clamps zoom scales to [0.35, 3.5] and caps raster scale by memory tier', () => {
    expect(clampScale(0.1)).toBe(0.35);
    expect(clampScale(5)).toBe(3.5);
    expect(clampScale(1.5)).toBe(1.5);
    expect(getOptimalRasterScale(2.0, 2, 2, false)).toBeLessThanOrEqual(1.25);
    expect(getOptimalRasterScale(1.5, 2, 8, false)).toBe(3.0);
  });

  it('prefers Worker proxy first (eliminating CORS error) and keeps direct CloudFront fallback', () => {
    const candidates = buildPdfSourceCandidates(
      'https://d198y4z1gpgoxg.cloudfront.net/uploads/slm/test.pdf',
      'https://sgou-pdf-proxy.researcher-tizar.workers.dev'
    );
    expect(candidates).toEqual([
      'https://sgou-pdf-proxy.researcher-tizar.workers.dev?url=' +
        encodeURIComponent('https://d198y4z1gpgoxg.cloudfront.net/uploads/slm/test.pdf') +
        '&inline=1',
      'https://d198y4z1gpgoxg.cloudfront.net/uploads/slm/test.pdf'
    ]);
  });
});

describe('Offline Cache Storage checks', () => {
  it('uses dedicated offline cache bucket and checks available quota', () => {
    expect(OFFLINE_CACHE_NAME).toBe('sgou-offline-docs');
    expect(hasEnoughStorage({ quota: 100_000_000, usage: 99_500_000 }, 2_000_000)).toBe(false);
    expect(hasEnoughStorage({ quota: 100_000_000, usage: 10_000_000 }, 2_000_000)).toBe(true);
  });

  it('routes downloads through configured PDF proxy even on local preview host and rejects non-PDF bytes', () => {
    const prev = (globalThis as unknown as { SGOU_CONFIG?: { PDF_PROXY_URL?: string } }).SGOU_CONFIG;
    (globalThis as unknown as { SGOU_CONFIG?: { PDF_PROXY_URL?: string } }).SGOU_CONFIG = {
      PDF_PROXY_URL: 'https://sgou-pdf-proxy.researcher-tizar.workers.dev'
    };
    expect(resolveDownloadUrl('https://d198y4z1gpgoxg.cloudfront.net/uploads/slm/test.pdf')).toBe(
      'https://sgou-pdf-proxy.researcher-tizar.workers.dev?url=' +
        encodeURIComponent('https://d198y4z1gpgoxg.cloudfront.net/uploads/slm/test.pdf')
    );
    (globalThis as unknown as { SGOU_CONFIG?: { PDF_PROXY_URL?: string } }).SGOU_CONFIG = prev;

    const pdfBytes = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x37]); // %PDF-1.7
    const htmlBytes = new TextEncoder().encode('<!DOCTYPE html><html></html>');
    expect(isPdfMagicHeader(pdfBytes)).toBe(true);
    expect(isPdfMagicHeader(htmlBytes)).toBe(false);
  });
});
