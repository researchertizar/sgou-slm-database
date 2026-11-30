import { escHtml } from '../data/client';
import type { AppStore } from '../state/store';
import type { CatalogueIndex } from '../types/catalogue';
import { icon, type IconName } from '../ui/icons';
import { topBarHtml } from '../ui/shell';
import { currentSemesterFor } from './home';

function menuRow(ic: IconName, title: string, sub: string, attrs: string): string {
  return `<button class="li tap" ${attrs}><span class="lead">${icon(ic)}</span><span class="bd"><span class="t">${title}</span>${sub ? `<span class="s">${sub}</span>` : ''}</span>${icon('chev')}</button>`;
}

export function renderMe(index: CatalogueIndex, store: AppStore, version: string): string {
  const mine = store.getMine();
  const prog = mine != null ? index.programmes[mine] : undefined;
  const stars = store.getStars();
  const themeLabels = { system: 'Match device', light: 'Light', dark: 'Dark' };
  const themeText = themeLabels[store.getTheme()];

  return `
    <div class="lt px"><h1>Me</h1></div>
    <div class="px">
      <div class="grp">
        ${menuRow('grid', 'My programmes', prog ? `${escHtml(prog.s)} \u00b7 Sem ${currentSemesterFor(index, store, prog.index)}${stars.length > 1 ? ` \u00b7 ${stars.length} starred` : ''}` : 'Not set', 'data-act="switch"')}
        ${menuRow('moon', 'Appearance', themeText, 'data-act="theme"')}
        ${menuRow('phone', 'Install app', 'Study offline from your home screen', 'data-act="install"')}
        ${menuRow('dl', 'Where files are saved', 'Offline storage and browser downloads', 'data-act="storage"')}
      </div>
      <div class="grp">
        ${menuRow('heart', 'Support the project', 'Free and ad-free. Voluntary', 'data-act="support"')}
        ${menuRow('org', 'Partner with us', 'Colleges, faculty, publishers', 'data-act="partner"')}
      </div>
      <div class="grp">
        ${menuRow('sync', 'Check for updates', escHtml(version), 'data-act="upd"')}
        ${menuRow('kbd', 'Keyboard shortcuts', 'For tablet and desktop', 'data-act="keys"')}
        ${menuRow('flag', 'Report a problem', 'Wrong or broken file', 'data-act="helpr"')}
      </div>
      <div class="grp">
        ${menuRow('info', 'Platform architecture', 'Adaptive layout and feature overview', 'data-nav="/me/review"')}
        ${menuRow('chart', 'Maintainer tools', 'Catalogue health, reports, leads', 'data-nav="/me/maintainer"')}
      </div>
      <p class="sub" style="margin:20px 4px;font-size:.8rem">Independent student project, not run by Sree Narayana Guru Open University. Files come from the university\u2019s own servers. Built by Ahayas.</p>
    </div>
    <div class="pad-b"></div>`;
}

export function renderReview(index: CatalogueIndex): string {
  const rows: [string, string, string][] = [
    ['Adaptive shell', 'Mobile (<600px) bottom bar & sheets', 'Tablet (600\u20131023px) rail; Desktop (>=1024px) sidebar + master-detail + docked AI'],
    ['Subject screen', 'One scrolling view per subject', 'Official textbook + past papers grouped by session (newest first)'],
    ['Assignments', 'Discontinued', 'Removed due to unreliable upstream university updates'],
    ['PDF Reader', 'Vendored PDF.js + text layer', 'Pinch/wheel zoom, comfort modes, text selection bar, CloudFront proxy fallback'],
    ['Offline storage', 'Real Cache Storage', 'Streamed downloads stored in sgou-offline-docs with storage quota checks']
  ];

  return `
    ${topBarHtml('Platform architecture', '/me')}
    <div class="px" style="padding-top:12px">
      <p class="sub">SGOU Study v2 unifies ${index.counts.programmes} programmes, ${index.counts.books.toLocaleString()} textbooks, and ${index.counts.papers.toLocaleString()} question papers into one adaptive PWA.</p>
      <div class="sh">Architecture summary</div>
      <div style="overflow-x:auto">
        <table class="cov">
          <thead><tr><th>Area</th><th>Mobile / Core</th><th>Tablet & Desktop</th></tr></thead>
          <tbody>${rows.map((r) => `<tr><td><b>${r[0]}</b></td><td class="sub">${r[1]}</td><td>${r[2]}</td></tr>`).join('')}</tbody>
        </table>
      </div>
    </div>
    <div class="pad-b"></div>`;
}

export function renderMaintainer(index: CatalogueIndex, store: AppStore): string {
  const noPapers = index.subjects.filter((s) => !s.papers.length).length;
  const unmet = store.getUnmetSearches();
  const reports = store.getReports();
  const leads = store.getLeads();

  return `
    ${topBarHtml('Maintainer tools', '/me')}
    <div class="px" style="padding-top:10px">
      <div class="sh">Catalogue health</div>
      <div class="grp">
        <div class="stat" style="padding:10px 0">
          <div><b>${index.counts.books.toLocaleString()}</b><span>textbooks</span></div>
          <div><b>${index.counts.papers.toLocaleString()}</b><span>papers</span></div>
          <div><b>${index.counts.programmes}</b><span>programmes</span></div>
        </div>
        <div class="stat" style="padding:4px 0 12px">
          <div><b>${index.counts.flaggedPapers}</b><span>flagged wrong files</span></div>
          <div><b>${noPapers}</b><span>subjects without papers</span></div>
          <div><b>${index.counts.unmatchedPapers}</b><span>papers not matched to a subject</span></div>
        </div>
      </div>

      <div class="sh">Unmet searches (${unmet.length})</div>
      ${unmet.length ? `<div class="sep">${unmet.map((u) => `<div class="li" style="min-height:48px"><span class="bd"><span class="t">${escHtml(u.q)}</span><span class="s">${new Date(u.t).toLocaleString()}</span></span></div>`).join('')}</div>` : '<p class="sub">Searches with zero hits on this device appear here.</p>'}

      <div class="sh">Reports (${reports.length})</div>
      ${reports.length ? `<div class="sep">${reports.map((r) => `<div class="li" style="min-height:48px"><span class="bd"><span class="t">${escHtml(r.issue)}</span><span class="s">${escHtml(r.doc)} \u00b7 ${new Date(r.t).toLocaleString()}</span></span></div>`).join('')}</div>` : '<p class="sub">No reports recorded on this device.</p>'}

      <div class="sh">Partner leads (${leads.length})</div>
      ${leads.length ? `<div class="sep">${leads.map((l) => `<div class="li" style="min-height:48px"><span class="bd"><span class="t">${escHtml(l.org)} \u00b7 ${escHtml(l.tier)}</span><span class="s">${escHtml(l.who)} \u00b7 ${escHtml(l.contact)}</span></span></div>`).join('')}</div>` : '<p class="sub">No leads recorded on this device.</p>'}

      <div class="sh">Live Analytics Cockpit</div>
      <a class="btn tonal block" style="margin-top:8px" href="/admin/dashboard.html" target="_blank" rel="noopener">Open Admin Analytics Dashboard</a>
    </div>
    <div class="pad-b"></div>`;
}
