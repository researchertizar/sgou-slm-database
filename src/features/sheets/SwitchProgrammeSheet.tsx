/** Switch Pinned Programme modal sheet. */
import { Icon } from '../../components/Icon';
import { Stamp } from '../../components/Stamp';
import { LEVEL_INFO, progMonogram } from '../../core/catalogue';
import type { CatalogueIndex } from '../../core/types';
import { Sheet } from '../../components/Sheet';
import type { V3Store } from '../../state/store';

export function SwitchProgrammeSheet({
  index,
  store,
  onClose,
  onExplore
}: {
  index: CatalogueIndex;
  store: V3Store;
  onClose: () => void;
  onExplore: () => void;
}) {
  const mine = store.mine.value;
  const starred = store.stars.value;
  const shown = starred.length ? index.programmes.filter((p) => starred.includes(p.index)) : index.programmes;

  return (
    <Sheet
      title="Switch Programme"
      subtitle="Pin a programme to your Study desk"
      onClose={onClose}
      footer={
        <button type="button" class="btn secondary block" onClick={() => { onClose(); onExplore(); }}>
          Browse all {index.counts.programmes} programmes
        </button>
      }
    >
      <div class="hairline-list" role="radiogroup" aria-label="Programmes">
        {shown.map((p) => {
          const active = mine === p.index;
          return (
            <button
              key={p.id}
              type="button"
              role="radio"
              aria-checked={active}
              class="list-row"
              onClick={() => {
                store.setMine(p.index);
                onClose();
              }}
            >
              <span class="stamp code" style={{ minWidth: '44px' }}>{progMonogram(p)}</span>
              <span class="list-row-main">
                <span class="list-row-title">{p.s}</span>
                <span class="list-row-meta">{LEVEL_INFO[p.l].full} · {p.courses.length} subjects</span>
              </span>
              {active && <Icon name="ok" size="sm" />}
            </button>
          );
        })}
      </div>
    </Sheet>
  );
}
