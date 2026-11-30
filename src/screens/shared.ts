import { escHtml, fullUrl, subjectMeta } from '../data/client';
import type { AppStore } from '../state/store';
import type { CatalogueIndex, Doc, Subject } from '../types/catalogue';
import { icon, type IconName } from '../ui/icons';

export function isDownloaded(store: AppStore, url: string): boolean {
  return store.getDownloads().some((d) => d.url === url);
}

export function subjectRow(index: CatalogueIndex, subject: Subject, showProg = false): string {
  const prog = index.programmes[subject.pi]!;
  const path = `/course/${encodeURIComponent(subject.code)}?prog=${encodeURIComponent(prog.id)}`;
  return `<button class="li tap" data-nav="${path}" data-subj-key="${escHtml(subject.key)}"><span class="lead sq">${icon('book')}</span><span class="bd"><span class="t">${escHtml(subject.name)}</span><span class="s">${escHtml(subject.code)}${showProg ? ` \u00b7 ${escHtml(prog.s)} \u00b7 Sem ${subject.sem}` : ''} \u00b7 ${escHtml(subjectMeta(subject))}</span></span>${icon('chev')}</button>`;
}

export function downloadIconButton(store: AppStore, doc: Doc): string {
  const on = isDownloaded(store, doc.url);
  return `<button class="ib dl${on ? ' done' : ''}" data-dl="${escHtml(doc.spec)}" aria-label="${on ? 'Downloaded. Manage ' : 'Download '}${escHtml(doc.title)}">${icon(on ? 'ok' : 'dl')}</button>`;
}

export function docRow(store: AppStore, doc: Doc): string {
  const leadCls = doc.kind === 'book' ? '' : 'paper';
  const title = doc.kind === 'paper' ? (doc.sub || 'Batch not listed') : 'Self-learning material';
  const subtitle = doc.kind === 'book' ? 'Official SGOU textbook \u00b7 PDF' : 'Question paper';
  const badge = doc.bad
    ? `<span class="chip err">${icon('warn', 's')}Wrong file on university site</span>`
    : isDownloaded(store, doc.url)
      ? '<span class="chip ok">Available offline</span>'
      : '';

  return `<div class="dr"><button class="li tap" data-read="${escHtml(doc.spec)}"><span class="lead sq ${leadCls}">${icon(doc.kind)}</span><span class="bd"><span class="t">${escHtml(title)}</span><span class="s">${escHtml(subtitle)}</span>${badge}</span></button>${downloadIconButton(store, doc)}</div>${doc.bad ? `<div class="warn-box">${icon('warn')}<span>${escHtml(doc.bad)} Check the other papers for this subject.</span></div>` : ''}`;
}

export function emptyState(ic: IconName, title: string, body: string, topPad = 44): string {
  return `<div class="empty" style="padding-top:${topPad}px">${icon(ic)}<b>${escHtml(title)}</b>${escHtml(body)}</div>`;
}

export function extraPaperRow(paper: { code: string; title: string; session: string; batch: string; path: string; bad: string; pi: number; xi: number }): string {
  const spec = `x|${paper.pi}|${paper.xi}`;
  const cleanBatch = paper.batch && paper.batch.trim().toUpperCase() !== 'N/A' ? paper.batch.trim() : '';
  const cleanTitle = paper.title && paper.title.trim().toUpperCase() !== 'N/A' ? paper.title.trim() : '';
  const cleanCode = paper.code && paper.code.trim().toUpperCase() !== 'N/A' ? paper.code.trim() : '';
  const sub = `${paper.session || 'Date not listed'}${cleanBatch ? ` \u00b7 ${cleanBatch}` : ''}`;
  return `<button class="li tap" data-read="${escHtml(spec)}"><span class="lead sq paper">${icon('paper')}</span><span class="bd"><span class="t">${escHtml(cleanTitle || cleanCode || 'Question paper')}</span><span class="s">${escHtml(sub)}</span>${paper.bad ? `<span class="chip err">${icon('warn', 's')}Wrong file on university site</span>` : ''}</span></button>`;
}

export function unmatchedPaperUrl(pathOrUrl: string): string {
  return fullUrl(pathOrUrl);
}
