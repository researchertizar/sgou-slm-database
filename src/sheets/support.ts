import { escHtml } from '../data/client';
import type { AppStore } from '../state/store';
import { closeSheet, openSheet } from '../ui/dialog';
import { icon } from '../ui/icons';
import { copyToClipboard, showSnack } from '../ui/shell';

export const UPI_ID = 'ahayas.info@oksbi';
const SUPPORT_TIERS: [number, string, boolean?][] = [
  [15, 'Chai'],
  [25, 'Booster', true],
  [50, 'Scholar'],
  [100, 'Hero']
];

function apiBase(): string {
  const proxy = (window as unknown as { SGOU_CONFIG?: { PDF_PROXY_URL?: string } }).SGOU_CONFIG?.PDF_PROXY_URL;
  return location.hostname === 'localhost' || location.hostname === '127.0.0.1' ? '' : (proxy ?? '').replace(/\/+$/, '');
}

export function buildUpiUri(amount: number): string {
  return `upi://pay?pa=${UPI_ID}&pn=Ahayas&am=${Math.max(1, Math.round(amount))}&cu=INR&tn=${encodeURIComponent('SGOU Study support')}`;
}

type QrInstance = {
  addData(s: string): void;
  make(): void;
  createSvgTag(a: number, b: number): string;
  getModuleCount(): number;
  isDark(r: number, c: number): boolean;
};

function createQrInstance(data: string): QrInstance | null {
  try {
    const q = (window as unknown as { qrcode?: (n: number, lvl: string) => QrInstance }).qrcode;
    if (!q) return null;
    const inst = q(0, 'M');
    inst.addData(data);
    inst.make();
    return inst;
  } catch {
    return null;
  }
}

function qrCanvasBlob(data: string): Promise<Blob | null> {
  return new Promise((resolve) => {
    const qr = createQrInstance(data);
    if (!qr) return resolve(null);
    const n = qr.getModuleCount();
    const quiet = 6;
    const mod = 14;
    const size = (n + quiet * 2) * mod;
    const c = document.createElement('canvas');
    c.width = size;
    c.height = size;
    const ctx = c.getContext('2d');
    if (!ctx) return resolve(null);
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, size, size);
    ctx.fillStyle = '#000000';
    for (let r = 0; r < n; r++) {
      for (let col = 0; col < n; col++) {
        if (qr.isDark(r, col)) ctx.fillRect((quiet + col) * mod, (quiet + r) * mod, mod, mod);
      }
    }
    c.toBlob((blob) => resolve(blob), 'image/png');
  });
}

export function openSupportSheet(
  store: AppStore,
  initialAmount = 25,
  onTrack?: (evt: string, meta?: Record<string, unknown>) => void,
  context: 'home' | 'download' | 'ai' = 'home'
): void {
  let amount = Math.max(1, Math.round(initialAmount));
  let customMode = false;
  let passMode = false;
  let passStatus = '';

  const paint = (keep: boolean) => {
    const uri = buildUpiUri(amount);
    const qr = createQrInstance(uri);
    const svg = qr ? qr.createSvgTag(4, 0) : '';
    const intro =
      context === 'download'
        ? 'Your PDF is saved! Voluntary support keeps cloud servers &amp; syllabus updates free for SGOU students.'
        : 'Maintained independently by <b>Ahayas</b> as a free student utility. Voluntary contributions fund servers &amp; AI Study Pass.';

    const html = `
      <div class="modal-head">
        <div class="modal-head-l">
          <div class="modal-ico heart">${icon('heart', 's')}</div>
          <div><h2>Support SGOU Database</h2><p>Free &amp; ad-free student utility</p></div>
        </div>
        <button class="circle-btn" id="supCloseBtn" aria-label="Close">${icon('x', 's')}</button>
      </div>

      <div class="sup-intro">${intro}</div>

      <div class="amt" role="radiogroup" aria-label="Contribution amount">
        ${SUPPORT_TIERS.map(
          ([v, label, best]) => `
            <button data-amt="${v}" aria-pressed="${!customMode && amount === v}">
              ${best ? '<span class="amt-badge">Best</span>' : ''}
              \u20b9${v}<small>${label}</small>
            </button>`
        ).join('')}
        <button class="custom" data-amt="custom" aria-pressed="${customMode}">
          Any<small>Custom</small>
        </button>
      </div>

      ${customMode ? `<label class="lb" for="cam">Custom Amount (\u20b9)</label><input id="cam" class="field" type="number" inputmode="numeric" min="1" value="${amount}">` : ''}

      <div class="qr-card">
        <div class="qr-card-top">
          <span>Scan UPI QR</span>
          <div style="display:flex;gap:6px">
            <button class="btn out sm" id="shareQrBtn" style="height:28px;padding:0 10px;font-size:11.5px">${icon('share', 's')}Share</button>
            <button class="btn out sm" id="saveQrBtn" style="height:28px;padding:0 10px;font-size:11.5px">${icon('dl', 's')}Save PNG</button>
            <button class="btn out sm" id="copyUpiBtn" style="height:28px;padding:0 10px;font-size:11.5px">Copy ID</button>
          </div>
        </div>
        <div class="qr" aria-label="UPI QR code">${svg || '<span class="sub">Preparing QR\u2026</span>'}</div>
        <span class="mono" style="font-size:12px;color:var(--sg-ink-3)">${UPI_ID}</span>
      </div>

      ${passMode ? `
        <div style="margin-top:10px;padding:12px;border-radius:12px;background:var(--sg-surface-2)">
          <label class="lb" for="supPassInp" style="margin-top:0">Restore Study Passkey</label>
          <div style="display:flex;gap:8px">
            <input id="supPassInp" class="field mono" placeholder="SGOU-XXXX" style="text-transform:uppercase">
            <button class="btn" id="supPassGo">Verify</button>
          </div>
          ${passStatus ? `<p class="sub" style="margin-top:6px">${escHtml(passStatus)}</p>` : ''}
        </div>` : ''}

      <div class="modal-foot">
        <button class="btn out sm" id="supPassToggle">Passkey Restore</button>
        <a class="btn" id="upiPayLink" href="${uri}">${icon('heart', 's')}Support \u20b9${amount}</a>
      </div>`;

    const sh = openSheet(html, keep, 'Support SGOU Database');
    sh.querySelector('#supCloseBtn')?.addEventListener('click', () => closeSheet());
    sh.querySelectorAll('[data-amt]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const val = (btn as HTMLElement).dataset.amt;
        if (val === 'custom') {
          customMode = true;
        } else {
          customMode = false;
          amount = Number(val) || 25;
        }
        store.markSupportNudgeShown();
        paint(true);
      });
    });
    sh.querySelector('#cam')?.addEventListener('change', (e) => {
      const val = Math.round(Number((e.target as HTMLInputElement).value));
      if (val > 0) {
        amount = val;
        paint(true);
      }
    });
    sh.querySelector('#upiPayLink')?.addEventListener('click', () => {
      onTrack?.('support_upi_tap', { amount });
    });
    sh.querySelector('#copyUpiBtn')?.addEventListener('click', () => {
      onTrack?.('support_upi_copy', { amount });
      void copyToClipboard(UPI_ID, 'UPI ID copied');
    });
    sh.querySelector('#saveQrBtn')?.addEventListener('click', async () => {
      const blob = await qrCanvasBlob(uri);
      if (!blob) return showSnack('QR not ready yet');
      const u = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = u;
      a.download = `sgou-support-${amount}.png`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(u), 2000);
      showSnack('QR saved to device for Gallery scan');
    });
    sh.querySelector('#shareQrBtn')?.addEventListener('click', async () => {
      const blob = await qrCanvasBlob(uri);
      if (!blob) return showSnack('QR not ready yet');
      const file = new File([blob], 'sgou-upi-qr.png', { type: 'image/png' });
      if (navigator.canShare?.({ files: [file] })) {
        await navigator.share({ title: 'Support SGOU Academic', files: [file] }).catch(() => {});
      } else {
        void copyToClipboard(UPI_ID, 'UPI ID copied');
      }
    });
    sh.querySelector('#supPassToggle')?.addEventListener('click', () => {
      passMode = !passMode;
      passStatus = '';
      paint(true);
    });
    sh.querySelector('#supPassGo')?.addEventListener('click', async () => {
      const code = (sh.querySelector('#supPassInp') as HTMLInputElement | null)?.value.trim().toUpperCase();
      if (!code) return;
      passStatus = 'Checking Passkey\u2026';
      paint(true);
      try {
        const resp = await fetch(`${apiBase()}/api/support/restore-passkey`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ passkey: code })
        });
        const data = (await resp.json().catch(() => ({}))) as { success?: boolean; plan_type?: string; expires_at?: string; error?: string };
        if (resp.ok && data.success) {
          store.setSupporterPlan({ tier: data.plan_type || 'pass', passkey: code });
          closeSheet();
          showSnack('Study Pass restored!');
        } else {
          passStatus = data.error || 'Passkey not found or expired.';
          paint(true);
        }
      } catch {
        passStatus = 'Unable to reach verification server.';
        paint(true);
      }
    });
  };

  paint(false);
  onTrack?.('support_modal_open', { amount, context });
}
