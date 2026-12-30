/** Optional 3-step onboarding — clean distraction-free layout, zero layout shift, sticky actions, scroll-to-top. */
import { useEffect, useState } from 'preact/hooks';
import { BrandMarkSvg, Icon } from '../../components/Icon';
import { LEVEL_INFO } from '../../core/catalogue';
import type { CatalogueIndex, Level } from '../../core/types';
import { t } from '../../platform/i18n';
import type { V3Store } from '../../state/store';

export function OnboardingScreen({
  index,
  store,
  onDone
}: {
  index: CatalogueIndex;
  store: V3Store;
  onDone: () => void;
}) {
  const lang = store.lang.value;
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [lv, setLv] = useState<Level | ''>('');
  const [pi, setPi] = useState<number | null>(null);
  const [sem, setSem] = useState(1);

  useEffect(() => {
    window.scrollTo({ top: 0, left: 0, behavior: 'auto' });
  }, [step]);

  const skip = () => {
    store.setSkipOnboarding(true);
    onDone();
  };

  const finish = () => {
    if (pi == null) return;
    if (!store.stars.value.includes(pi)) store.setStars([...store.stars.value, pi]);
    store.setMine(pi);
    store.setSemester(pi, sem);
    store.setSkipOnboarding(true);
    onDone();
  };

  return (
    <div class="onb-wrap view-enter" key={`onb-${step}`}>
      <div class="onb-head">
        {step > 1 ? (
          <button type="button" class="icon-btn bordered" onClick={() => setStep((step - 1) as 1 | 2)} aria-label={t('Back', lang)}>
            <Icon name="back" size="sm" />
          </button>
        ) : (
          <span class="brand-mark"><BrandMarkSvg /></span>
        )}
        <div class="onb-progress" aria-label={`Step ${step} of 3`}>
          {[1, 2, 3].map((n) => (
            <span key={n} class={n <= step ? 'onb-dot active' : 'onb-dot'} />
          ))}
        </div>
        <span class="t-sub t-mono">{step}/3</span>
      </div>

      {step === 1 && (
        <div class="onb-body stagger">
          <div>
            <h1 class="t-display">What are you studying?</h1>
            <p class="t-body" style={{ marginTop: '6px' }}>Pin your syllabus &amp; past papers to Study. Change anytime.</p>
          </div>
          <div class="onb-list" role="radiogroup" aria-label="Degree level">
            {(['FYUG', 'UG', 'PG'] as Level[]).map((level) => {
              const count = index.programmes.filter((p) => p.l === level).length;
              const selected = lv === level;
              return (
                <button
                  key={level}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  class={selected ? 'onb-opt selected' : 'onb-opt'}
                  onClick={() => { setLv(level); setPi(null); }}
                >
                  <span class="stamp slm">{LEVEL_INFO[level].label}</span>
                  <span class="list-row-main">
                    <span class="list-row-title">{LEVEL_INFO[level].group}</span>
                    <span class="list-row-meta">{count} programmes</span>
                  </span>
                  <span class={selected ? 'onb-check on' : 'onb-check'} aria-hidden="true">
                    <Icon name="ok" size="xs" />
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {step === 2 && lv && (
        <div class="onb-body stagger">
          <div>
            <h1 class="t-title">Pick your programme</h1>
            <p class="t-sub" style={{ marginTop: '4px' }}>{LEVEL_INFO[lv].desc}</p>
          </div>
          <div class="onb-list" role="radiogroup" aria-label="Programme">
            {index.programmes.filter((p) => p.l === lv).map((p) => {
              const selected = pi === p.index;
              return (
                <button
                  key={p.id}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  class={selected ? 'onb-opt selected' : 'onb-opt'}
                  onClick={() => {
                    setPi(p.index);
                    const sems = p.semNums;
                    if (!sems.includes(sem)) setSem(sems[0] ?? 1);
                  }}
                >
                  <span class="list-row-main">
                    <span class="list-row-title">{p.s}</span>
                    <span class="list-row-meta">{p.courses.length} subjects · {p.semNums.length} semesters</span>
                  </span>
                  <span class={selected ? 'onb-check on' : 'onb-check'} aria-hidden="true">
                    <Icon name="ok" size="xs" />
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {step === 3 && pi != null && (
        <div class="onb-body stagger">
          <div>
            <h1 class="t-title">Which semester?</h1>
            <p class="t-sub" style={{ marginTop: '4px' }}>{index.programmes[pi]?.s}</p>
          </div>
          <div class="onb-sem-grid" role="radiogroup" aria-label="Semester">
            {(index.programmes[pi]?.semNums ?? [1]).map((s) => {
              const selected = sem === s;
              const count = index.programmes[pi]?.courses.filter((c) => c.sem === s).length ?? 0;
              return (
                <button
                  key={s}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  class={selected ? 'onb-sem selected' : 'onb-sem'}
                  onClick={() => setSem(s)}
                >
                  <b class="t-mono">{s}</b>
                  <span class="t-sub">{count} subj</span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Sticky footer: Continue & Skip are ALWAYS visible above the fold */}
      <div class="onb-foot">
        {step === 1 && (
          <button type="button" class="btn primary block" disabled={!lv} onClick={() => setStep(2)}>
            {lv ? t('Continue', lang) : 'Choose a degree level'}
          </button>
        )}
        {step === 2 && (
          <button type="button" class="btn primary block" disabled={pi == null} onClick={() => setStep(3)}>
            {pi != null ? t('Continue', lang) : 'Choose a programme'}
          </button>
        )}
        {step === 3 && (
          <button type="button" class="btn primary block" onClick={finish}>
            Start studying
          </button>
        )}
        {step < 3 && (
          <button type="button" class="btn ghost block sm" onClick={skip}>
            {t('Skip', lang)}
          </button>
        )}
      </div>
    </div>
  );
}
