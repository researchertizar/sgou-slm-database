/** Reusable optical-glass Facing Sheets download card (official SGOU 15m, 10m & 5m PDFs). */
import { FACING_SHEET_PACKS } from '../features/assignments/facing-templates';
import { Icon } from './Icon';
import { Stamp } from './Stamp';
import { showToast } from './Toast';

export function FacingSheetsCard({ compact = false }: { compact?: boolean }) {
  return (
    <section class="soft-card stack-sm panel-swap" aria-label="Official SGOU Facing Sheets">
      <div class="row-between" style={{ gap: '8px' }}>
        <div style={{ minWidth: 0 }}>
          <p class="t-kicker" style={{ margin: 0 }}>Official Forms</p>
          {!compact && <h2 class="t-head" style={{ marginTop: '2px' }}>Blank Facing Sheets</h2>}
        </div>
        <Stamp variant="ok">3 PDFs</Stamp>
      </div>

      <div class="hairline-list list-stagger">
        {FACING_SHEET_PACKS.map((pack) => (
          <div key={pack.id} class="list-row" style={{ gap: '10px', paddingLeft: 0, paddingRight: 0 }}>
            <span class="stat-ic tone-asg">
              <Icon name="paper" size="xs" filled />
            </span>
            <div class="list-row-main">
              <span class="list-row-title trunc-1">{pack.title}</span>
              <span class="list-row-meta trunc-1">
                {pack.formsLabel.replace('Form I & Form II', 'Form I & II')} · {pack.sizeLabel}
              </span>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '4px', flex: 'none' }}>
              <a
                href={pack.url}
                target="_blank"
                rel="noopener noreferrer"
                class="btn secondary sm"
                aria-label={`View ${pack.title}`}
              >
                View
              </a>
              <a
                href={pack.url}
                download={pack.filename}
                class="icon-btn sm-ic bordered"
                aria-label={`Download ${pack.title}`}
                title={`Download ${pack.filename}`}
                onClick={() => showToast(`Downloading ${pack.marks} Marks sheet`)}
              >
                <Icon name="dl" size="xs" />
              </a>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
