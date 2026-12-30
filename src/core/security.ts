/** Pure security, URL allowlisting, filename sanitization, and WinAnsi checks. */

export function escHtml(s: unknown): string {
  return String(s ?? '').replace(/[&<>"']/g, (ch) => {
    switch (ch) {
      case '&': return '&amp;';
      case '<': return '&lt;';
      case '>': return '&gt;';
      case '"': return '&quot;';
      case "'": return '&#39;';
      default: return ch;
    }
  });
}

export function safeFilename(name: string): string {
  return name.replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim();
}

/** Strict URL whitelist preventing javascript:/data: or arbitrary third-party hosts in ad-hoc /reader routes. */
export function isSafePdfUrl(rawUrl: string): boolean {
  const raw = (rawUrl || '').trim();
  if (!raw || raw.length > 2048) return false;
  if (raw.startsWith('/')) return !raw.startsWith('//');
  try {
    const u = new URL(raw);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return false;
    const host = u.hostname.toLowerCase();
    return (
      host === 'd198y4z1gpgoxg.cloudfront.net' ||
      host.endsWith('.cloudfront.net') ||
      host.endsWith('.sgou.ac.in') ||
      host === 'sgou.ac.in' ||
      host.endsWith('.workers.dev') ||
      host === 'localhost' ||
      host === '127.0.0.1'
    );
  } catch {
    return false;
  }
}

/** Detect whether a string can be safely encoded by pdf-lib standard WinAnsi fonts (Helvetica/TimesRoman). */
export function isWinAnsiEncodable(text: string): boolean {
  for (let i = 0; i < text.length; i++) {
    const cp = text.charCodeAt(i);
    if (cp === 0x0a || cp === 0x0d || cp === 0x09) continue;
    if (cp >= 0x20 && cp <= 0x7e) continue;
    if (cp >= 0xa0 && cp <= 0xff) continue;
    if (cp === 0x2013 || cp === 0x2014 || cp === 0x2018 || cp === 0x2019 || cp === 0x201c || cp === 0x201d || cp === 0x2022 || cp === 0x2026 || cp === 0x20ac) continue;
    return false;
  }
  return true;
}

export function getWorkerBase(): string {
  const cfg = (globalThis as unknown as { SGOU_CONFIG?: { PDF_PROXY_URL?: string } }).SGOU_CONFIG;
  return (cfg?.PDF_PROXY_URL ?? '').replace(/\/+$/, '');
}

export function isAiCompanionEnabled(): boolean {
  const cfg = (globalThis as unknown as { SGOU_CONFIG?: { FEATURES?: { AI_COMPANION?: boolean } } }).SGOU_CONFIG;
  return Boolean(cfg?.FEATURES?.AI_COMPANION);
}
