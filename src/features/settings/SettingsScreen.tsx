/** Settings screen (/settings): grouped optical-glass panels, unified PageHead, clean single Appearance control. */
import { SegmentedControl, ToggleSwitch } from '../../components/Controls';
import { Icon, type IconName } from '../../components/Icon';
import { PageHead } from '../../components/PageHead';
import { SlidingTabs } from '../../components/SlidingTabs';
import { Stamp } from '../../components/Stamp';
import type { CatalogueIndex, ThemeMode, UiLang } from '../../core/types';
import { t } from '../../platform/i18n';
import { isDarkResolved } from '../../platform/theme';
import type { V3Store } from '../../state/store';
import { isActivePatron } from '../../state/support-state';

function Row({
  icon,
  tone,
  filled,
  title,
  sub,
  badge,
  right,
  onClick
}: {
  icon: IconName;
  tone?: 'slm' | 'pyq' | 'asg' | 'ok';
  filled?: boolean;
  title: string;
  sub?: string;
  badge?: string;
  right?: preact.ComponentChildren;
  onClick?: () => void;
}) {
  const content = (
    <>
      <span class={`stat-ic ${tone ? `tone-${tone}` : 'tone-neutral'}`}>
        <Icon name={icon} size="xs" filled={filled} />
      </span>
      <span class="list-row-main">
        <span class="list-row-title" style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <span class="trunc-1">{title}</span>
          {badge && <Stamp variant="ok">{badge}</Stamp>}
        </span>
        {sub && <span class="list-row-meta trunc-1">{sub}</span>}
      </span>
      {right ?? <span class="row-chev"><Icon name="chev" size="sm" /></span>}
    </>
  );
  return onClick ? (
    <button type="button" class="list-row" onClick={onClick}>{content}</button>
  ) : (
    <div class="list-row">{content}</div>
  );
}

export function SettingsScreen({
  index,
  store,
  version,
  updateReady,
  installed,
  onOpenSupport,
  onOpenPartner,
  onOpenFeedback,
  onOpenSwitchProgramme,
  onToggleTheme,
  onSetTheme,
  onInstall,
  onCheckUpdates,
  onOpenGuide
}: {
  index: CatalogueIndex;
  store: V3Store;
  version: string;
  updateReady: boolean;
  installed: boolean;
  onOpenSupport: () => void;
  onOpenPartner: () => void;
  onOpenFeedback: (prefill?: string) => void;
  onOpenSwitchProgramme: () => void;
  onToggleTheme?: () => void;
  onSetTheme?: (next: ThemeMode) => void;
  onInstall: () => void;
  onCheckUpdates: () => void;
  onOpenGuide: () => void;
}) {
  const lang = store.lang.value;
  const mine = store.mine.value;
  const prog = mine != null ? index.programmes[mine] : undefined;
  const patron = isActivePatron(store);
  const weeklyGoal = store.weeklyGoalMinutes.value;
  const weekMins = Math.floor(store.getStudyWeekSeconds() / 60);
  const goalPct = weeklyGoal > 0 ? Math.min(100, Math.round((weekMins / weeklyGoal) * 100)) : 0;
  const dark = isDarkResolved(store.theme.value);

  const changeTheme = (next: ThemeMode) => {
    if (onSetTheme) onSetTheme(next);
    else store.setTheme(next);
  };

  return (
    <div class="stack-md settings-page-wrap">
      <PageHead
        kicker={t('Account', lang)}
        title={t('Settings', lang)}
        themeKey={store.theme.value}
        dark={dark}
        onOpenSupport={onOpenSupport}
        onToggleTheme={() => (onToggleTheme ? onToggleTheme() : changeTheme(dark ? 'light' : 'dark'))}
      />

      <div class="settings-desk-grid">
        {/* Column 1: Preferences */}
        <section>
          <p class="t-kicker" style={{ marginBottom: '6px' }}>{t('Preferences', lang)}</p>
          <div class="group-glass">
            <div class="hairline-list">
            <Row
              icon="user"
              tone="asg"
              filled={Boolean(store.studentName.value.trim())}
              title={t('Your Name', lang)}
              sub={t('Shown in Study greeting', lang)}
              right={
                <input
                  type="text"
                  class="studio-input"
                  style={{ width: '146px', padding: '7px 10px', fontSize: '0.84rem', borderRadius: '10px', background: 'var(--surface-recessed)', border: '1px solid var(--og-border)' }}
                  placeholder="First name…"
                  aria-label="Your name"
                  value={store.studentName.value}
                  onInput={(e) => store.setStudentName((e.target as HTMLInputElement).value)}
                />
              }
            />
            <Row
              icon="pin"
              tone="slm"
              filled
              title={t('Pinned Programme', lang)}
              sub={prog ? `${prog.s} · Sem ${store.getSemester(prog.index, prog.semNums[0] ?? 1)}` : 'None selected'}
              onClick={onOpenSwitchProgramme}
            />
            <Row
              icon="bolt"
              tone="pyq"
              filled={store.examMode.value}
              title={t('Exam Mode', lang)}
              sub={store.examMode.value ? t('Current semester PYQs', lang) : t('Normal study view', lang)}
              right={
                <ToggleSwitch
                  checked={store.examMode.value}
                  label={t('Exam Mode', lang)}
                  onChange={(v) => store.setExamMode(v)}
                />
              }
            />
            <Row
              icon="aa"
              tone="asg"
              title={t('Language', lang)}
              right={
                <div style={{ width: '144px', flex: 'none' }}>
                  <SegmentedControl<UiLang>
                    ariaLabel="UI Language"
                    value={lang}
                    options={[
                      { value: 'en', label: 'EN' },
                      { value: 'ml', label: 'മലയാളം' }
                    ]}
                    onChange={(v) => store.setLang(v)}
                  />
                </div>
              }
            />
            {/* Unified liquid-glass pill selector — matches Language row identically! */}
            <Row
              icon={dark ? 'moon' : 'sun'}
              title={t('Appearance', lang)}
              sub={store.theme.value === 'system' ? t('Auto (system)', lang) : dark ? t('Dark', lang) : t('Light', lang)}
              right={
                <div style={{ width: lang === 'ml' ? '184px' : '154px', flex: 'none' }}>
                  <SegmentedControl<'light' | 'dark'>
                    ariaLabel={t('Appearance', lang)}
                    value={dark ? 'dark' : 'light'}
                    options={[
                      { value: 'light', label: lang === 'ml' ? t('LightShort', lang) : t('Light', lang), icon: 'sun' },
                      { value: 'dark', label: lang === 'ml' ? t('DarkShort', lang) : t('Dark', lang), icon: 'moon' }
                    ]}
                    onChange={(v) => changeTheme(v)}
                  />
                </div>
              }
            />
            <Row
              icon="sync"
              title={t('Match system theme', lang)}
              sub={t('Auto switch with device', lang)}
              right={
                <ToggleSwitch
                  checked={store.theme.value === 'system'}
                  label="Match system theme"
                  onChange={(on) => changeTheme(on ? 'system' : (dark ? 'dark' : 'light'))}
                />
              }
            />
          </div>
        </div>
      </section>

      {/* Column 2: Weekly Goal, App & Privacy, Community */}
      <div class="stack-md">
      <section class="soft-card stack-sm">
        <div class="row-between">
          <div>
            <b style={{ fontSize: '0.94rem' }}>{t('Weekly Goal', lang)}</b>
            <p class="t-sub">{weeklyGoal > 0 ? `${weekMins}m / ${weeklyGoal}m` : t('Off', lang)}</p>
          </div>
          {weeklyGoal > 0 && (
            <span key={goalPct} class="num-pop">
              <Stamp variant={goalPct >= 100 ? 'ok' : 'code'}>{goalPct}%</Stamp>
            </span>
          )}
        </div>
        {weeklyGoal > 0 && (
          <div class="progress-track panel-swap">
            <i style={{ width: `${Math.max(2, goalPct)}%` }} />
          </div>
        )}
        <SlidingTabs<number>
          ariaLabel={t('Weekly Goal', lang)}
          role="group"
          fullWidth
          value={weeklyGoal}
          items={[0, 60, 90, 150, 300].map((m) => ({ value: m, label: m === 0 ? t('Off', lang) : `${m}m` }))}
          onChange={(m) => store.setWeeklyGoalMinutes(m)}
        />
      </section>

      {/* Grouped optical-glass App & Privacy panel */}
      <section>
        <p class="t-kicker" style={{ marginBottom: '6px' }}>{t('App & Privacy', lang)}</p>
        <div class="group-glass">
          <div class="hairline-list">
            {!installed && (
              <Row icon="phone" tone="ok" title={t('Install App', lang)} sub={t('Add to home screen', lang)} onClick={onInstall} />
            )}
            <Row
              icon="info"
              title={t('Usage stats', lang)}
              sub={t('Anonymous · zero personal data', lang)}
              right={
                <ToggleSwitch
                  checked={!store.telemetryOptOut.value}
                  label="Anonymous usage stats"
                  onChange={(on) => store.setTelemetryOptOut(!on)}
                />
              }
            />
            <Row
              icon="sync"
              title={t('Check for Updates', lang)}
              sub={version}
              badge={updateReady ? 'Ready' : undefined}
              onClick={onCheckUpdates}
            />
          </div>
        </div>
      </section>

      {/* Grouped optical-glass Community panel */}
      <section>
        <p class="t-kicker" style={{ marginBottom: '6px' }}>{t('More', lang)}</p>
        <div class="group-glass">
          <div class="hairline-list">
            <Row
              icon="heart"
              tone={patron ? 'ok' : 'slm'}
              filled
              title={patron ? 'Patron · Thank you' : t('Support SGOU Scholar', lang)}
              sub={t('Voluntary UPI', lang)}
              onClick={onOpenSupport}
            />
            <Row icon="book" title={t('How to Use Guide', lang)} onClick={onOpenGuide} />
            <Row icon="flag" title={t('Feedback', lang)} sub={t('Bugs or missing PDFs', lang)} onClick={() => onOpenFeedback()} />
            <Row icon="org" title={t('Partner With Us', lang)} onClick={onOpenPartner} />
          </div>
        </div>
      </section>
      </div>
      </div>

      <p class="t-sub" style={{ textAlign: 'center', fontSize: '0.72rem' }}>
        SGOU Scholar by Ahayas · {version}
      </p>
    </div>
  );
}
