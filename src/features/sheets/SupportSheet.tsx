/** High-trust, psychology-grounded Support Sheet with bundled ES QR (zero global race bug). */
import { useMemo, useState } from 'preact/hooks';
import { Icon } from '../../components/Icon';
import { Sheet } from '../../components/Sheet';
import { showToast } from '../../components/Toast';
import { copyText } from '../../platform/clipboard';
import { buildQrPngBlob, buildQrSvg } from '../../platform/qr';
import { trackEvent } from '../../platform/telemetry';
import type { V3Store } from '../../state/store';
import {
  buildImpactCopy,
  buildUpiUri,
  DEFAULT_SUPPORT_AMOUNT,
  recordSupportEngaged,
  recordSupportPassiveDismiss,
  SUPPORT_TIERS,
  UPI_ID,
  type SupportContext
} from '../../state/support-state';

export function SupportSheet({
  store,
  context,
  onClose
}: {
  store: V3Store;
  context: SupportContext;
  onClose: () => void;
}) {
  const [customMode, setCustomMode] = useState(false);
  const [amount, setAmount] = useState<number | null>(DEFAULT_SUPPORT_AMOUNT);
  const uri = buildUpiUri(amount);

  const qrSvg = useMemo(() => {
    try {
      return buildQrSvg(uri, 4, 2);
    } catch {
      return '';
    }
  }, [uri]);

  const handleClose = () => {
    recordSupportPassiveDismiss(store);
    onClose();
  };

  const handleSaveQr = async () => {
    trackEvent('support_qr_download', { amount: amount ?? 0 });
    const blob = await buildQrPngBlob(uri);
    if (!blob) return showToast('Could not generate QR PNG');
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `sgou-scholar-support-${amount ?? 'any'}.png`;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 2500);
    showToast('QR saved — scan from GPay / PhonePe Gallery');
  };

  const handleShareQr = async () => {
    const blob = await buildQrPngBlob(uri);
    if (!blob) return copyText(UPI_ID, 'UPI ID copied');
    const file = new File([blob], 'sgou-scholar-upi.png', { type: 'image/png' });
    if (navigator.canShare?.({ files: [file] })) {
      await navigator.share({ title: 'Support SGOU Scholar', files: [file] }).catch(() => {});
    } else {
      await copyText(UPI_ID, 'UPI ID copied');
    }
  };

  return (
    <Sheet
      title="Support SGOU Scholar"
      subtitle="Voluntary UPI support · Hosting, PDF proxy & catalogue upkeep"
      onClose={handleClose}
      footer={
        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', width: '100%' }}>
          <a
            href={uri}
            class="btn primary block"
            onClick={() => {
              recordSupportEngaged(store);
              trackEvent('support_upi_click', { amount: amount ?? 0 });
            }}
          >
            <Icon name="heart" size="sm" />
            <span>{amount ? `Support ₹${amount} via UPI` : 'Open UPI App'}</span>
          </a>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <button
              type="button"
              class="text-link"
              style={{ fontSize: '0.78rem' }}
              onClick={() => {
                recordSupportEngaged(store);
                showToast('Thank you! Marked as Patron for 30 days.');
                onClose();
              }}
            >
              Already supported? Mark as Patron
            </button>
            <button type="button" class="btn ghost sm" onClick={handleClose}>
              Maybe later
            </button>
          </div>
        </div>
      }
    >
      <p class="t-body" style={{ marginBottom: '14px' }}>{buildImpactCopy(store, context)}</p>

      <div class="tier-grid" role="radiogroup" aria-label="Contribution amount">
        {SUPPORT_TIERS.map((tier) => (
          <button
            key={tier.amount}
            type="button"
            class="tier-btn"
            role="radio"
            aria-checked={!customMode && amount === tier.amount}
            onClick={() => {
              setCustomMode(false);
              setAmount(tier.amount);
            }}
          >
            <span>₹{tier.amount}</span>
            <small>{tier.tag ?? tier.label}</small>
          </button>
        ))}
        <button
          type="button"
          class="tier-btn"
          role="radio"
          aria-checked={customMode}
          onClick={() => {
            setCustomMode(true);
            setAmount(75);
          }}
        >
          <span>Any</span>
          <small>Custom</small>
        </button>
      </div>

      {customMode && (
        <div style={{ marginBottom: '14px' }}>
          <label class="field-label" htmlFor="supCustomAmt">
            Custom Amount (₹) <span>Leave blank to enter in UPI app</span>
          </label>
          <input
            id="supCustomAmt"
            class="field"
            type="number"
            inputMode="numeric"
            min={1}
            value={amount ?? ''}
            onInput={(e) => {
              const raw = (e.currentTarget as HTMLInputElement).value.trim();
              const parsed = raw ? Math.round(Number(raw)) : NaN;
              setAmount(Number.isFinite(parsed) && parsed >= 1 ? parsed : null);
            }}
          />
        </div>
      )}

      <div class="qr-wrap">
        {qrSvg ? (
          <div dangerouslySetInnerHTML={{ __html: qrSvg }} aria-label="UPI QR code" />
        ) : (
          <p class="t-sub">Copy the UPI ID below to pay in any app.</p>
        )}
        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap', justifyContent: 'center' }}>
          <span class="t-mono" style={{ fontSize: '0.8rem', color: '#4A4945' }}>{UPI_ID}</span>
          <button
            type="button"
            class="icon-btn"
            style={{ width: '32px', height: '32px', color: '#141413' }}
            onClick={() => {
              trackEvent('support_copy_upi', { amount: amount ?? 0 });
              void copyText(UPI_ID, `Copied ${UPI_ID}`);
            }}
            aria-label="Copy UPI ID"
          >
            <Icon name="copy" size="xs" />
          </button>
          <button
            type="button"
            class="icon-btn"
            style={{ width: '32px', height: '32px', color: '#141413' }}
            onClick={() => void handleSaveQr()}
            aria-label="Save QR PNG"
          >
            <Icon name="save" size="xs" />
          </button>
          <button
            type="button"
            class="icon-btn"
            style={{ width: '32px', height: '32px', color: '#141413' }}
            onClick={() => void handleShareQr()}
            aria-label="Share QR"
          >
            <Icon name="share" size="xs" />
          </button>
        </div>
      </div>
    </Sheet>
  );
}
