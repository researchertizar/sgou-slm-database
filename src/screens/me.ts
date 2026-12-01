import { escHtml } from '../data/client';
import type { AppStore } from '../state/store';
import type { CatalogueIndex } from '../types/catalogue';
import { icon, type IconName } from '../ui/icons';
import { topBarHtml } from '../ui/shell';
import { currentSemesterFor } from './home';

function moreRow(ic: IconName, title: string, sub: string, attrs: string, icoStyle = ''): string {
  return `
    <button class="prog-row" ${attrs} style="text-align:left">
      <span class="prog-mono" style="${icoStyle}">${icon(ic, 's')}</span>
      <span class="prog-main" style="flex:1"><span><b>${title}</b><small>${sub}</small></span></span>
      <span style="color:var(--sg-ink-3)">${icon('chev', 's')}</span>
    </button>`;
}

export function renderMe(index: CatalogueIndex, store: AppStore, version: string): string {
  const mine = store.getMine();
  const prog = mine != null ? index.programmes[mine] : undefined;
  const stars = store.getStars();
  const themeLabels = { system: 'Match device', light: 'Light', dark: 'Dark' };
  const themeText = themeLabels[store.getTheme()];

  return `
    <div class="px" style="padding-top:18px">
      <p class="over-kicker">Settings &amp; Community</p>
      <h1 class="hero-h1">More</h1>
      <div class="card-grid" style="margin-top:12px">
        ${moreRow('grid', 'Pinned Programme', prog ? `${escHtml(prog.s)} \u00b7 Sem ${currentSemesterFor(index, store, prog.index)}${stars.length > 1 ? ` \u00b7 ${stars.length} starred` : ''}` : 'Choose programme', 'data-act="switch"')}
        ${moreRow('moon', 'Appearance', themeText, 'data-act="theme"')}
        ${moreRow('heart', 'Support SGOU Academic', 'Voluntary UPI contribution &amp; Study Pass', 'data-act="support"', 'background:var(--sg-heart-c);color:var(--sg-heart)')}
        ${moreRow('org', 'Partner With Us', 'Colleges, tuitions &amp; institutional placements', 'data-act="partner"')}
        ${moreRow('dl', 'Offline Storage &amp; Folders', 'Where files are saved on your device', 'data-act="storage"')}
        ${moreRow('phone', 'Install App', 'Add to home screen for offline use', 'data-act="install"')}
        ${moreRow('sync', 'Check for Updates', `Build ${escHtml(version)}`, 'data-act="upd"')}
        ${moreRow('kbd', 'Keyboard Shortcuts', 'Desktop &amp; tablet navigation keys', 'data-act="keys"')}
        ${moreRow('flag', 'Report a Problem', 'Flag broken, missing, or mismatched PDFs', 'data-act="helpr"', 'background:var(--sg-error-c);color:var(--sg-error)')}
        ${moreRow('chart', 'Maintainer Console', 'Unmet searches, reports &amp; live analytics', 'data-nav="/me/maintainer"')}
      </div>
      <p class="sub" style="margin:20px 2px 0;font-size:12px">Independent student resource portal by Ahayas. Source PDFs originate from Sree Narayana Guru Open University.</p>
    </div>
    <div class="pad-b"></div>`;
}

export function renderMaintainer(index: CatalogueIndex, store: AppStore): string {
  const noPapers = index.subjects.filter((s) => !s.papers.length).length;
  const unmet = store.getUnmetSearches();
  const reports = store.getReports();
  const leads = store.getLeads();

  return `
    <div class="mob-push-only">${topBarHtml('Maintainer', '/me')}</div>
    <div class="px" style="padding-top:14px">
      <div class="crumb desk-crumb"><button data-nav="/me">More</button> <span>/</span> <span>Maintainer Console</span></div>
      <h1 class="hero-h1">Maintainer Console</h1>
      <div class="card-grid cols-3" style="margin-top:12px">
        <div class="card"><b>${index.counts.books.toLocaleString()}</b><p class="sub">SLM Textbooks</p></div>
        <div class="card"><b>${index.counts.papers.toLocaleString()}</b><p class="sub">Question Papers (${index.counts.flaggedPapers} flagged)</p></div>
        <div class="card"><b>${noPapers}</b><p class="sub">Subjects without PYQs \u00b7 ${index.counts.unmatchedPapers} unmatched</p></div>
      </div>

      <div class="sec-head"><h2>Unmet searches (${unmet.length})</h2></div>
      ${unmet.length ? `<div class="card">${unmet.map((u) => `<div style="padding:6px 0;border-bottom:1px solid var(--sg-line)"><b>${escHtml(u.q)}</b> <span class="sub">\u00b7 ${new Date(u.t).toLocaleString()}</span></div>`).join('')}</div>` : '<p class="sub">None recorded on this device.</p>'}

      <div class="sec-head"><h2>Reports (${reports.length})</h2></div>
      ${reports.length ? `<div class="card">${reports.map((r) => `<div style="padding:6px 0;border-bottom:1px solid var(--sg-line)"><b>${escHtml(r.issue)}</b> <span class="sub">\u00b7 ${escHtml(r.doc)}</span></div>`).join('')}</div>` : '<p class="sub">No reports recorded on this device.</p>'}

      <div class="sec-head"><h2>Partner leads (${leads.length})</h2></div>
      ${leads.length ? `<div class="card">${leads.map((l) => `<div style="padding:6px 0;border-bottom:1px solid var(--sg-line)"><b>${escHtml(l.org)}</b> <span class="sub">\u00b7 ${escHtml(l.tier)} (${escHtml(l.contact)})</span></div>`).join('')}</div>` : '<p class="sub">No leads recorded on this device.</p>'}

      <a class="btn tonal" style="margin-top:18px" href="/admin/dashboard.html" target="_blank" rel="noopener">Open Live Analytics Dashboard</a>
    </div>
    <div class="pad-b"></div>`;
}

export function renderReview(index: CatalogueIndex): string {
  return renderMaintainer(index, {
    getUnmetSearches: () => [],
    getReports: () => [],
    getLeads: () => []
  } as unknown as AppStore);
}
