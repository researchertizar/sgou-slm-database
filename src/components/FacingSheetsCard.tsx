/** Reusable optical-glass Facing Sheets card (15m/6Cr standard, 10m/4Cr, 5m/2Cr).
 *  "View" opens strictly inside our in-app ReaderView with offline caching; download saves locally. */
import type { Doc } from '../core/types';
import { FACING_SHEET_PACKS } from '../features/assignments/facing-templates';
import { Icon } from './Icon';
import { Stamp } from './Stamp';
import { showToast } from './Toast';

export function FacingSheetsCard({
  onViewDoc,
  onDownloadDoc
}: {
  onViewDoc?: (doc: Doc) => void;
  onDownloadDoc?: (doc: Doc) => void;
}) {
  const toDoc = (pack: (typeof FACING_SHEET_PACKS)[number]): Doc => ({
    spec: `f|${pack.id}`,
    kind: 'book',
    title: `${pack.title} Facing Sheet`,
    name: `${pack.title} (${pack.formsLabel})`,
    sub: pack.formsLabel,
    session: '',
    bad: '',
    url: pack.url,
    fname: pack.filename,
    prog: 'SGOU Official Forms',
    code: `${pack.marks}M-${pack.credits}CR`,
    lv: 'UG',
    sem: 0
  });

  return (
    <section class="soft-card stack-sm panel-swap" aria-label="Official SGOU Facing Sheets">
      <div class="row-between" style={{ gap: '8px' }}>
        <div style={{ minWidth: 0 }}>
          <p class="t-kicker" style={{ margin: 0 }}>Official Forms</p>
          <h2 class="t-head" style={{ marginTop: '2px' }}>Blank Facing Sheets</h2>
        </div>
        <Stamp variant="ok">3 PDFs</Stamp>
      </div>

      <div class="hairline-list list-stagger">
        {FACING_SHEET_PACKS.map((pack) => {
          const doc = toDoc(pack);
          return (
            <div key={pack.id} class="list-row" style={{ gap: '10px', paddingLeft: 0, paddingRight: 0 }}>
              <span class={`stat-ic ${pack.isStandard ? 'tone-ok' : 'tone-asg'}`}>
                <Icon name="paper" size="xs" filled />
              </span>
              <div class="list-row-main">
                <span class="list-row-title trunc-1">{pack.title}</span>
                <span class="list-row-meta trunc-1">
                  {pack.formsLabel} · {pack.sizeLabel}
                </span>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '4px', flex: 'none' }}>
                {onViewDoc ? (
                  <button
                    type="button"
                    class="btn secondary sm"
                    aria-label={`View ${pack.title}`}
                    onClick={() => onViewDoc(doc)}
                  >
                    View
                  </button>
                ) : (
                  <a href={pack.url} class="btn secondary sm" aria-label={`View ${pack.title}`}>
                    View
                  </a>
                )}
                {onDownloadDoc ? (
                  <button
                    type="button"
                    class="icon-btn sm-ic bordered"
                    aria-label={`Save ${pack.title} offline`}
                    title={`Save ${pack.filename} offline`}
                    onClick={() => onDownloadDoc(doc)}
                  >
                    <Icon name="dl" size="xs" />
                  </button>
                ) : (
                  <a
                    href={pack.url}
                    download={pack.filename}
                    class="icon-btn sm-ic bordered"
                    aria-label={`Download ${pack.title}`}
                    onClick={() => showToast(`Downloading ${pack.marks} Marks sheet`)}
                  >
                    <Icon name="dl" size="xs" />
                  </a>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
