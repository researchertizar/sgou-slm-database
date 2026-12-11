/** Student settings presentation for preferences, privacy, study goals, and install/update status. */
import { escHtml } from '../data/client';
import { uiLabel } from '../i18n/labels';
import type { AppStore } from '../state/store';
import type { CatalogueIndex } from '../types/catalogue';
import { icon, type IconName } from '../ui/icons';
import { currentSemesterFor } from './home';

function moreRow(ic: IconName, title: string, sub: string, attrs: string, icoStyle = '', extraClass = ''): string {
  return `
    <button class="prog-row${extraClass ? ` ${extraClass}` : ''}" ${attrs} style="text-align:left">
      <span class="prog-mono" style="${icoStyle}">${icon(ic, 's')}</span>
      <span class="prog-main" style="flex:1"><span><b>${title}</b><small>${sub}</small></span></span>
      <span style="color:var(--sg-ink-3)">${icon('chev', 's')}</span>
    </button>`;
}

export type InstallState = 'installed' | 'prompt' | 'help';

export function renderMe(
  index: CatalogueIndex,
  store: AppStore,
  version: string,
  installState: InstallState = 'help',
  updateAvailable = false
): string {
  const lang = store.getLang();
  const mine = store.getMine();
  const prog = mine != null ? index.programmes[mine] : undefined;
  const stars = store.getStars();
  const examMode = store.getExamMode();
  const telemetryOff = store.getTelemetryOptOut();
  const themeLabels = { system: 'Match device', light: 'Light', dark: 'Dark' };
  const themeText = themeLabels[store.getTheme()];

  const installRow =
    installState === 'installed'
      ? moreRow('ok', 'App Installed <span class="badge ok" style="margin-left:6px">Installed</span>', 'SGOU Scholar is installed on this device', 'data-act="install"', 'background:var(--sg-ok-c);color:var(--sg-ok)')
      : installState === 'prompt'
        ? moreRow('phone', 'Install App', 'One-tap install for offline study', 'data-act="install"', 'background:var(--sg-primary-c);color:var(--sg-primary)')
        : moreRow('phone', 'Install App', 'Add to home screen for offline use', 'data-act="install"');

  return `
    <div class="px" style="padding-top:18px">
      <p class="over-kicker">Settings &amp; Community</p>
      <h1 class="hero-h1">${escHtml(uiLabel('Settings', lang))}</h1>

      <div class="me-group-title">Study Preferences</div>
      <div class="card-grid">
        ${moreRow('grid', 'Pinned Programme', prog ? `${escHtml(prog.s)} \u00b7 Sem ${currentSemesterFor(index, store, prog.index)}${stars.length > 1 ? ` \u00b7 ${stars.length} starred` : ''}` : 'Choose programme', 'data-act="switch"')}
        ${moreRow('paper', 'Exam-Time Mode', examMode ? 'On \u2014 focused current semester & latest papers' : 'Off \u2014 tap to focus Home on active semester exam prep', 'data-act="exammode"', examMode ? 'background:var(--sg-primary-c);color:var(--sg-primary)' : '')}
        ${moreRow('aa', 'Interface Language', lang === 'ml' ? 'Malayalam UI Labels (\u0d2e\u0d32\u0d2f\u0d3e\u0d33\u0d02)' : 'English', 'data-act="lang"')}
        ${moreRow('moon', 'Appearance', themeText, 'data-act="theme"')}
        ${moreRow('kbd', 'Keyboard Shortcuts', 'Desktop navigation &amp; reader keys', 'data-act="keys"', '', 'desk-only')}
      </div>
      <div class="me-group-title">Study Goals</div>
      <div class="card-grid">
        <section class="prog-row" aria-labelledby="weeklyGoalLabel" style="display:block">
          <b id="weeklyGoalLabel">Optional weekly reading goal</b>
          <p class="sub" style="margin:5px 0 10px">Time counts only after at least 30 seconds of active reading. There are no streaks or visit rewards.</p>
          <div role="group" aria-label="Weekly reading goal">
            ${[0, 60, 90, 150, 300].map((minutes) => `<button class="fc" data-goal="${minutes}" aria-pressed="${store.getWeeklyGoalMinutes() === minutes}">${minutes === 0 ? 'Off' : `${minutes} min`}</button>`).join(' ')}
          </div>
        </section>
      </div>

      <div class="me-group-title">Offline &amp; Privacy</div>
      <div class="card-grid">
        ${installRow}
        ${moreRow('dl', 'Offline Storage &amp; Folders', 'Where files are saved on your device', 'data-act="storage"')}
        ${moreRow('info', 'Usage measurement', telemetryOff ? 'Detailed events are off; aggregate counts remain. Prior linked data deletion is requested when online.' : 'On by default; short-lived study flow and service-health events', 'data-act="telemetrytoggle"')}
        <p class="sub me-privacy-note" style="margin:8px 2px 0;font-size:12px">No account or cross-visit ID is used. Search text and full query URLs are not sent. When detailed measurement is off, only unlinked event counts by route category are sent; the service may still process connection metadata to deliver the request.</p>
        ${moreRow(
          'sync',
          updateAvailable
            ? 'App Update Ready <span class="badge ok" style="margin-left:6px">Update ready</span>'
            : 'Check for Updates',
          updateAvailable ? `New version ready \u00b7 Build ${escHtml(version)}` : `Version ${escHtml(version)}`,
          'data-act="upd"',
          updateAvailable ? 'background:var(--sg-ok-c);color:var(--sg-ok)' : ''
        )}
      </div>

      <div class="me-group-title">Community &amp; Help</div>
      <div class="card-grid">
        ${moreRow('book', 'How to Use Guide', '3-step quick walkthrough for new students', 'data-act="guide"')}
        ${moreRow('heart', 'Support SGOU Scholar', 'Voluntary UPI contribution to support free hosting', 'data-act="support"', 'background:var(--sg-heart-c);color:var(--sg-heart)')}
        ${moreRow('org', 'Partner With Us', 'Colleges, tuitions &amp; institutional placements', 'data-act="partner"')}
        ${moreRow('info', 'Feedback', 'Share ideas, UI bugs, or missing PDFs', 'data-act="helpr"', 'background:var(--sg-brass-c);color:var(--sg-brass-ink)')}
      </div>

      <p class="sub" style="margin:20px 2px 0;font-size:12px">Built by Ahayas \u00b7 Independent student resource portal (${escHtml(version)}). Source PDFs originate from Sree Narayana Guru Open University.</p>
    </div>
    <div class="pad-b"></div>`;
}
