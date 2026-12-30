/** Clean Share Sheet: WhatsApp, Copy Link, Copy Code, APA Citation, and Native Share. */
import { Icon } from '../../components/Icon';
import { Sheet } from '../../components/Sheet';
import { Stamp } from '../../components/Stamp';
import { copyText } from '../../platform/clipboard';

export function ShareSheet({
  title,
  code,
  meta,
  url,
  citation,
  onClose
}: {
  title: string;
  code: string;
  meta: string;
  url: string;
  citation?: string;
  onClose: () => void;
}) {
  const shareText = `${code} — ${title} (${meta})\nFree official textbook & past papers: ${url}`;
  const waHref = `https://wa.me/?text=${encodeURIComponent(shareText)}`;
  const canNative = typeof navigator !== 'undefined' && typeof navigator.share === 'function';

  return (
    <Sheet title="Share" subtitle={code} onClose={onClose}>
      <div class="share-preview">
        <div class="row-wrap">
          <Stamp variant="code">{code}</Stamp>
          <Stamp variant="slm">SLM</Stamp>
        </div>
        <b dir="auto" style={{ fontSize: '0.98rem', color: 'var(--ink-primary)' }}>{title}</b>
        <span class="t-sub">{meta}</span>
      </div>

      <div class="share-actions">
        <a
          class="btn primary block"
          href={waHref}
          target="_blank"
          rel="noopener noreferrer"
          onClick={onClose}
        >
          <Icon name="share" size="sm" />
          <span>Share on WhatsApp</span>
        </a>

        <div class="share-grid">
          <button type="button" class="btn secondary sm" onClick={() => void copyText(url, 'Link copied')}>
            <Icon name="copy" size="xs" />
            <span>Copy link</span>
          </button>
          <button type="button" class="btn secondary sm" onClick={() => void copyText(code, `${code} copied`)}>
            <Icon name="mark" size="xs" />
            <span>Copy code</span>
          </button>
          {citation && (
            <button type="button" class="btn secondary sm" onClick={() => void copyText(citation, 'APA citation copied')}>
              <Icon name="quote" size="xs" />
              <span>Copy APA</span>
            </button>
          )}
          {canNative && (
            <button
              type="button"
              class="btn secondary sm"
              onClick={() => {
                void navigator.share({ title: `${code} — ${title}`, text: shareText, url }).catch(() => {});
                onClose();
              }}
            >
              <Icon name="share" size="xs" />
              <span>More apps</span>
            </button>
          )}
        </div>
      </div>
    </Sheet>
  );
}
