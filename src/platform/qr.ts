/** Pure-ES QR generator helper (eliminates deferred window.qrcode race condition). */
import qrcode from 'qrcode-generator';

export function buildQrSvg(data: string, cellSize = 4, margin = 2): string {
  const qr = qrcode(0, 'M');
  qr.addData(data);
  qr.make();
  return qr.createSvgTag({ cellSize, margin, scalable: true });
}

export function buildQrPngBlob(data: string): Promise<Blob | null> {
  return new Promise((resolve) => {
    try {
      const qr = qrcode(0, 'M');
      qr.addData(data);
      qr.make();
      const n = qr.getModuleCount();
      const quiet = 6;
      const mod = 14;
      const size = (n + quiet * 2) * mod;
      const canvas = document.createElement('canvas');
      canvas.width = size;
      canvas.height = size;
      const ctx = canvas.getContext('2d');
      if (!ctx) return resolve(null);
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, size, size);
      ctx.fillStyle = '#000000';
      for (let r = 0; r < n; r++) {
        for (let c = 0; c < n; c++) {
          if (qr.isDark(r, c)) ctx.fillRect((quiet + c) * mod, (quiet + r) * mod, mod, mod);
        }
      }
      canvas.toBlob((blob) => resolve(blob), 'image/png');
    } catch {
      resolve(null);
    }
  });
}
