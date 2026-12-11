/** Student support sheet, UPI payment URI generation, and QR presentation. */
import { escHtml, getWorkerBase } from '../data/client';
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

export function buildUpiUri(amount: number | null): string {
  const base = `upi://pay?pa=${UPI_ID}&pn=Ahayas`;
  if (amount != null && Number.isFinite(amount) && amount >= 1) {
    return `${base}&am=${Math.round(amount)}&cu=INR&tn=${encodeURIComponent('SGOU Scholar support')}`;
  }
  return `${base}&cu=INR&tn=${encodeURIComponent('SGOU Scholar support')}`;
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
  let amount: number | null = Math.max(1, Math.round(initialAmount));
  let customMode = false;
  const openedAt = Date.now();
  let engagedPayment = false;

  const paint = (keep: boolean) => {
    const uri = buildUpiUri(amount);
    const qr = createQrInstance(uri);
    const svg = qr ? qr.createSvgTag(4, 0) : '';
    const subtitle =
      context === 'download'
        ? 'PDF saved offline \u00b7 Voluntary support keeps servers free'
        : 'Independent student resource \u00b7 Voluntary UPI support';

    const html = `
      <div class="modal-head">
        <div class="modal-head-l">
          <div class="modal-ico heart">${icon('heart', 's')}</div>
          <div><h2>Support SGOU Scholar</h2><p>${subtitle}</p></div>
        </div>
        <button class="circle-btn" id="supCloseBtn" aria-label="Close">${icon('x', 's')}</button>
      </div>

      <div class="amt" role="radiogroup" aria-label="Contribution amount">
        ${SUPPORT_TIERS.map(
          ([v, label, best]) => `
            <button data-amt="${v}" role="radio" aria-checked="${!customMode && amount === v}">
              ${best ? '<span class="amt-badge">Best</span>' : ''}
              \u20b9${v}<small>${label}</small>
            </button>`
        ).join('')}
        <button class="custom" data-amt="custom" role="radio" aria-checked="${customMode}">
          Any<small>Custom</small>
        </button>
      </div>

      ${
        customMode
          ? `<label class="lb" for="cam">Custom Amount (\u20b9) <span>Or leave blank to enter in UPI app</span></label>
             <input id="cam" class="field" type="number" inputmode="numeric" min="1" placeholder="Enter in UPI app" value="${amount ?? ''}">`
          : ''
      }

      <div class="qr-card">
        <div class="qr-card-top">
          <span>Scan UPI QR</span>
          <div style="display:flex;gap:6px">
            <button class="circle-btn sm" id="shareQrBtn" type="button" aria-label="Share UPI QR" title="Share QR">${icon('share', 's')}</button>
            <button class="circle-btn sm" id="saveQrBtn" type="button" aria-label="Save QR PNG" title="Save QR PNG">${icon('save', 's')}</button>
            <button class="circle-btn sm" id="copyUpiBtn" type="button" aria-label="Copy UPI ID" title="Copy UPI ID">${icon('copy', 's')}</button>
          </div>
        </div>
        <div class="qr" id="supQrBox" aria-label="UPI QR code">${svg || '<span class="sub">Preparing QR\u2026</span>'}</div>
        <span class="mono" style="font-size:12px;color:var(--sg-ink-3)">${UPI_ID}</span>
      </div>

      <div class="modal-foot">
        <a class="btn block" id="upiPayLink" href="${uri}">${icon('heart', 's')}<span id="upiPayLabel">${amount ? `Support \u20b9${amount}` : 'Open UPI App'}</span></a>
      </div>`;

    const sh = openSheet(html, keep, 'Support SGOU Scholar');
    const currentUri = () => buildUpiUri(amount);

    sh.querySelector('#supCloseBtn')?.addEventListener('click', () => {
      onTrack?.('support_modal_dismiss', {
        context,
        amount: amount ?? 0,
        reason: 'close_btn',
        has_engaged_payment: engagedPayment,
        dwell_ms: Date.now() - openedAt
      });
      closeSheet();
    });
    sh.querySelectorAll('[data-amt]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const val = (btn as HTMLElement).dataset.amt;
        if (val === 'custom') {
          customMode = true;
          amount = 99;
        } else {
          customMode = false;
          amount = Number(val) || 25;
        }
        onTrack?.('support_amount_select', { amount: amount ?? 0, context, custom: customMode });
        store.markSupportNudgeShown();
        paint(true);
        if (val === 'custom') {
          const cam = getQrInput();
          cam?.focus();
          cam?.select();
        }
      });
    });

    const getQrInput = () => sh.querySelector('#cam') as HTMLInputElement | null;
    getQrInput()?.addEventListener('input', (e) => {
      const raw = (e.target as HTMLInputElement).value.trim();
      const parsed = raw ? Math.round(Number(raw)) : NaN;
      amount = Number.isFinite(parsed) && parsed >= 1 ? parsed : null;
      const nextUri = currentUri();
      const nextQr = createQrInstance(nextUri);
      const qrBox = sh.querySelector('#supQrBox');
      if (qrBox && nextQr) {
        qrBox.innerHTML = nextQr.createSvgTag(4, 0);
      }
      const payLink = sh.querySelector('#upiPayLink') as HTMLAnchorElement | null;
      const payLabel = sh.querySelector('#upiPayLabel');
      if (payLink) payLink.href = nextUri;
      if (payLabel) payLabel.textContent = amount ? `Support \u20b9${amount}` : 'Open UPI App';
    });

    sh.querySelector('#upiPayLink')?.addEventListener('click', () => {
      engagedPayment = true;
      onTrack?.('support_upi_click', { amount: amount ?? 0, context, dwell_ms: Date.now() - openedAt });
    });
    sh.querySelector('#copyUpiBtn')?.addEventListener('click', () => {
      engagedPayment = true;
      onTrack?.('support_copy_upi', { amount: amount ?? 0, context, dwell_ms: Date.now() - openedAt });
      void copyToClipboard(UPI_ID, `UPI ID copied: ${UPI_ID}`);
    });
    sh.querySelector('#saveQrBtn')?.addEventListener('click', async () => {
      engagedPayment = true;
      onTrack?.('support_qr_download', { amount: amount ?? 0, context, dwell_ms: Date.now() - openedAt });
      const blob = await qrCanvasBlob(currentUri());
      if (!blob) return showSnack('QR not ready yet');
      const u = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = u;
      a.download = `sgou-support-${amount ?? 'any'}.png`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(u), 2000);
      showSnack('QR saved to device for Gallery scan');
    });
    sh.querySelector('#shareQrBtn')?.addEventListener('click', async () => {
      const blob = await qrCanvasBlob(currentUri());
      if (!blob) return showSnack('QR not ready yet');
      const file = new File([blob], 'sgou-upi-qr.png', { type: 'image/png' });
      if (navigator.canShare?.({ files: [file] })) {
        await navigator.share({ title: 'Support SGOU Scholar', files: [file] }).catch(() => {});
      } else {
        void copyToClipboard(UPI_ID, 'UPI ID copied');
      }
    });
  };

  paint(false);
  onTrack?.('support_modal_open', { amount: amount ?? 0, context });
  void getWorkerBase;
}
