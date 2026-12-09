import { escHtml } from '../data/client';
import type { AppStore } from '../state/store';
import type { CatalogueIndex } from '../types/catalogue';
import { icon } from '../ui/icons';
import { emptyState, subjectRow } from './shared';

export function renderLibrary(index: CatalogueIndex, store: AppStore, activeTab: 'saved' | 'recent' | 'dl'): string {
  const downloads = store.getDownloads();
  const tabs: ['saved' | 'recent' | 'dl', string][] = [
    ['saved', `Saved (${store.getSaved().length})`],
    ['recent', `Recent (${store.getRecent().length})`],
    ['dl', `Offline (${downloads.length})`]
  ];

  let body = '';
  if (activeTab === 'dl') {
    if (!downloads.length) {
      body = emptyState('dl', 'No offline downloads yet', 'Download any textbook or question paper to keep it ready offline.');
    } else {
      const totalBytes = downloads.reduce((sum, d) => sum + d.sizeBytes, 0);
      const totalMb = (totalBytes / (1024 * 1024)).toFixed(1);
      const largestFirst = downloads
        .map((d, origIdx) => ({ d, origIdx }))
        .sort((a, b) => b.d.sizeBytes - a.d.sizeBytes);
      body = `
        <div class="sec-head" style="margin-top:4px">
          <h2>${downloads.length} files \u00b7 ${totalMb} MB used</h2>
          <div style="display:flex;gap:10px">
            <button class="text-link" data-act="chkupd">Check updates</button>
            <button class="text-link" data-act="dlclear" style="color:var(--sg-error)">Clear all</button>
          </div>
        </div>
        <div>
          ${largestFirst
            .map(({ d, origIdx }) => {
              const mb = (d.sizeBytes / (1024 * 1024)).toFixed(1);
              return `
                <div class="doc-row">
                  <span class="doc-tag ${d.kind === 'book' ? 'slm' : 'pyq'}">${d.kind === 'book' ? 'SLM' : 'PYQ'}</span>
                  <button class="doc-main" style="text-align:left" data-read="${escHtml(d.spec)}">
                    <b>${escHtml(d.fname)}.pdf</b>
                    <small>${escHtml(d.prog)} \u00b7 ${mb} MB</small>
                  </button>
                  <button class="btn out sm" data-read="${escHtml(d.spec)}">Read</button>
                  <button class="circle-btn sm" data-act="dlrename" data-i="${origIdx}" aria-label="Rename ${escHtml(d.fname)}" title="Rename file">${icon('tune', 's')}</button>
                  <button class="circle-btn sm" data-act="dldel" data-i="${origIdx}" aria-label="Delete ${escHtml(d.fname)}" title="Delete">${icon('trash', 's')}</button>
                </div>`;
            })
            .join('')}
        </div>`;
    }
  } else {
    const keys = activeTab === 'saved' ? store.getSaved() : store.getRecent().map((r) => r.k);
    const items = keys.map((k) => index.byKey.get(k)).filter((s): s is NonNullable<typeof s> => Boolean(s));
    if (items.length) {
      body = `
        <div class="card-grid">${items.map((s) => subjectRow(index, s, true)).join('')}</div>
        ${activeTab === 'recent' ? '<button class="text-link" style="margin-top:14px" data-act="clear">Clear history</button>' : ''}`;
    } else {
      body = emptyState(
        activeTab === 'saved' ? 'mark' : 'book',
        activeTab === 'saved' ? 'Nothing saved yet' : 'No recent subjects',
        activeTab === 'saved' ? 'Tap Save on any subject to pin it here.' : 'Subjects you open appear here.'
      );
    }
  }

  return `
    <div class="px" style="padding-top:18px">
      <p class="over-kicker">Your Space</p>
      <h1 class="hero-h1">Library</h1>
      <div class="tabs" role="tablist" style="margin-top:10px">
        ${tabs.map(([id, label]) => `<button role="tab" data-lt="${id}" aria-selected="${activeTab === id}">${label}</button>`).join('')}
      </div>
      ${body}
    </div>
    <div class="pad-b"></div>`;
}
