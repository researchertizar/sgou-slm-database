import { escHtml } from '../data/client';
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
  const mine = store.getMine();
  const prog = mine != null ? index.programmes[mine] : undefined;
  const stars = store.getStars();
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
      <h1 class="hero-h1">More</h1>

      <div class="me-group-title">Study Preferences</div>
      <div class="card-grid">
        ${moreRow('grid', 'Pinned Programme', prog ? `${escHtml(prog.s)} \u00b7 Sem ${currentSemesterFor(index, store, prog.index)}${stars.length > 1 ? ` \u00b7 ${stars.length} starred` : ''}` : 'Choose programme', 'data-act="switch"')}
        ${moreRow('moon', 'Appearance', themeText, 'data-act="theme"')}
        ${moreRow('kbd', 'Keyboard Shortcuts', 'Desktop navigation &amp; reader keys', 'data-act="keys"', '', 'desk-only')}
      </div>

      <div class="me-group-title">Offline &amp; App</div>
      <div class="card-grid">
        ${installRow}
        ${moreRow('dl', 'Offline Storage &amp; Folders', 'Where files are saved on your device', 'data-act="storage"')}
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

      <div class="me-group-title">Community</div>
      <div class="card-grid">
        ${moreRow('heart', 'Support SGOU Scholar', 'Voluntary UPI contribution to support free hosting', 'data-act="support"', 'background:var(--sg-heart-c);color:var(--sg-heart)')}
        ${moreRow('org', 'Partner With Us', 'Colleges, tuitions &amp; institutional placements', 'data-act="partner"')}
        ${moreRow('info', 'Feedback', 'Share ideas, UI bugs, or missing PDFs', 'data-act="helpr"', 'background:var(--sg-brass-c);color:var(--sg-brass-ink)')}
      </div>

      <p class="sub" style="margin:20px 2px 0;font-size:12px">Built by Ahayas \u00b7 Independent student resource portal (${escHtml(version)}). Source PDFs originate from Sree Narayana Guru Open University.</p>
    </div>
    <div class="pad-b"></div>`;
}
