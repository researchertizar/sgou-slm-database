import { escHtml } from '../data/client';
import type { AppStore } from '../state/store';
import type { CatalogueIndex } from '../types/catalogue';
import { icon } from '../ui/icons';
import { emptyState, subjectRow } from './shared';

export function renderLibrary(index: CatalogueIndex, store: AppStore, activeTab: 'saved' | 'recent' | 'dl'): string {
  const downloads = store.getDownloads();
  const tabs: ['saved' | 'recent' | 'dl', string][] = [
    ['saved', 'Saved'],
    ['recent', 'Recent'],
    ['dl', `Downloads${downloads.length ? ` (${downloads.length})` : ''}`]
  ];

  let body = '';
  if (activeTab === 'dl') {
    if (!downloads.length) {
      body = emptyState('dl', 'No downloads yet', 'Tap the download button on any textbook or paper. Downloaded files open without internet.');
    } else {
      const totalMb = (downloads.reduce((sum, d) => sum + d.sizeBytes, 0) / (1024 * 1024)).toFixed(1);
      body = `
        <div class="sh">${downloads.length} files \u00b7 ${totalMb} MB<span><button class="txt" data-act="chkupd" style="min-height:28px">Check updates</button><button class="txt" data-act="dlclear" style="min-height:28px">Clear all</button></span></div>
        <div class="sep">
          ${downloads
            .map((d, i) => {
              const mb = (d.sizeBytes / (1024 * 1024)).toFixed(1);
              return `<div class="dr"><button class="li tap" data-read="${escHtml(d.spec)}"><span class="lead sq ${d.kind === 'book' ? '' : 'paper'}">${icon(d.kind)}</span><span class="bd"><span class="t">${escHtml(d.fname)}.pdf</span><span class="s">${escHtml(d.prog)} \u00b7 ${mb} MB</span></span></button><button class="ib" data-act="dldel" data-i="${i}" aria-label="Delete ${escHtml(d.fname)}">${icon('trash')}</button></div>`;
            })
            .join('')}
        </div>`;
    }
  } else {
    const keys = activeTab === 'saved' ? store.getSaved() : store.getRecent().map((r) => r.k);
    const items = keys.map((k) => index.byKey.get(k)).filter((s): s is NonNullable<typeof s> => Boolean(s));
    if (items.length) {
      body = `<div class="sep" style="margin-top:6px">${items.map((s) => subjectRow(index, s, true)).join('')}</div>`;
      if (activeTab === 'recent') {
        body += '<button class="txt" style="margin-top:10px" data-act="clear">Clear history</button>';
      }
    } else {
      body = emptyState(
        activeTab === 'saved' ? 'mark' : 'book',
        activeTab === 'saved' ? 'Nothing saved yet' : 'No recent subjects',
        activeTab === 'saved' ? 'Tap the bookmark on a subject to keep it here.' : 'Subjects you open show up here.'
      );
    }
  }

  return `
    <div class="lt px"><h1>Library</h1></div>
    <div class="tabs" role="tablist">
      ${tabs.map(([id, label]) => `<button role="tab" data-lt="${id}" aria-selected="${activeTab === id}">${label}</button>`).join('')}
    </div>
    <div class="px">${body}</div>
    <div class="pad-b"></div>`;
}
