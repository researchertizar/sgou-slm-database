import type { AppStore } from '../state/store';
import { closeSheet, openSheet } from '../ui/dialog';
import { icon } from '../ui/icons';
import { copyToClipboard } from '../ui/shell';

export const UPI_ID = 'ahayas.info@oksbi';
const SUPPORT_TIERS: [number, string][] = [
  [15, 'Chai'],
  [25, 'Pass'],
  [50, 'Notes'],
  [100, 'Semester']
];

export function buildUpiUri(amount: number): string {
  return `upi://pay?pa=${UPI_ID}&pn=Ahayas&am=${Math.max(1, Math.round(amount))}&cu=INR&tn=${encodeURIComponent('SGOU Study support')}`;
}

function generateQrSvg(data: string): string {
  try {
    const q = (window as unknown as { qrcode?: (n: number, lvl: string) => { addData(s: string): void; make(): void; createSvgTag(a: number, b: number): string } }).qrcode;
    if (!q) return '';
    const inst = q(0, 'M');
    inst.addData(data);
    inst.make();
    return inst.createSvgTag(4, 0);
  } catch {
    return '';
  }
}

export function openSupportSheet(store: AppStore, initialAmount = 25, onTrack?: (evt: string, meta?: Record<string, unknown>) => void): void {
  let amount = Math.max(1, Math.round(initialAmount));

  const paint = (keep: boolean) => {
    const uri = buildUpiUri(amount);
    const svg = generateQrSvg(uri);
    const isPreset = SUPPORT_TIERS.some(([v]) => v === amount);

    const html = `
      <h2>Support the project</h2>
      <p class="sub">Keeps SGOU study material free and ad-free. Entirely voluntary.</p>
      <div class="amt" role="group" aria-label="Amount">
        ${SUPPORT_TIERS.map(([v, label]) => `<button data-amt="${v}" aria-pressed="${amount === v}">\u20b9${v}<span>${label}</span></button>`).join('')}
      </div>
      <label class="lb" for="cam">Other amount</label>
      <input id="cam" class="field" type="number" inputmode="numeric" min="1" placeholder="\u20b9" value="${isPreset ? '' : amount}">
      <a class="btn block" style="margin-top:14px" id="upiPayLink" href="${uri}">${icon('heart')}Pay \u20b9${amount} with a UPI app</a>
      <p class="sub" style="font-size:.78rem;text-align:center;margin-top:4px">Google Pay, PhonePe, Paytm, BHIM, CRED</p>
      <div class="qr" aria-label="UPI QR code">${svg || '<span class="sub">QR loading\u2026</span>'}</div>
      <p class="sub" style="text-align:center;font-size:.8rem">Scan with any UPI app</p>
      <button class="btn out block" style="margin-top:10px" id="copyUpiBtn">${icon('copy')}Copy UPI ID \u00b7 ${UPI_ID}</button>
      <p class="sub" style="font-size:.78rem;margin-top:10px">PhonePe: save this QR to your gallery, then scan it from PhonePe\u2019s gallery option.</p>`;

    const sh = openSheet(html, keep, 'Support the project');
    sh.querySelectorAll('[data-amt]').forEach((btn) => {
      btn.addEventListener('click', () => {
        amount = Number((btn as HTMLElement).dataset.amt) || 25;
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
  };

  paint(false);
  onTrack?.('support_modal_open', { amount });
  void closeSheet; // referenced if needed by callers
}
