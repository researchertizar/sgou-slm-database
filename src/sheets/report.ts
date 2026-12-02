import { escHtml } from '../data/client';
import type { AppStore } from '../state/store';
import type { Doc } from '../types/catalogue';
import { closeSheet, openSheet } from '../ui/dialog';
import { icon } from '../ui/icons';
import { copyToClipboard, showSnack } from '../ui/shell';

const PARTNER_WA_PHONE = '919544572262';
const REPORT_TYPES = [
  'Wrong document or syllabus mismatch',
  'Blank or corrupt PDF',
  'Incorrect date or subject code',
  'Other issue'
];

export function buildReportText(doc: Doc | null, issue: string, note: string): string {
  const kind = doc ? (doc.kind === 'book' ? 'Textbook' : 'Question paper') : '';
  return (
    `SGOU Scholar report\nIssue: ${issue}` +
    (doc
      ? `\nSubject: ${doc.name} (${doc.code || 'N/A'})\nProgramme: ${doc.prog}\nFile: ${kind}${doc.sub && doc.kind !== 'book' ? ` - ${doc.sub}` : ''}\nLink: ${doc.url}`
      : '') +
    (note ? `\nDetails: ${note}` : '')
  );
}

export function openReportSheet(store: AppStore, doc: Doc | null): void {
  const kindLabel = doc ? (doc.kind === 'book' ? 'Textbook' : 'Question paper') : '';
  const html = `
    <div class="modal-head">
      <div class="modal-head-l">
        <div class="modal-ico err">${icon('flag', 's')}</div>
        <div><h2>Report Document Issue</h2><p>${doc ? escHtml(`${doc.name} \u00b7 ${kindLabel}`) : 'General issue'}</p></div>
      </div>
      <button class="circle-btn" id="repCloseBtn" aria-label="Close">${icon('x', 's')}</button>
    </div>
    <label class="lb" for="rt">Issue Type</label>
    <select id="rt" class="field">
      ${REPORT_TYPES.map((t) => `<option value="${escHtml(t)}">${escHtml(t)}</option>`).join('')}
    </select>
    <label class="lb" for="rn">Description <span>Optional</span></label>
    <textarea id="rn" class="field" placeholder="e.g. Missing pages or incorrect exam year..."></textarea>
    <div class="modal-foot">
      <div style="display:flex;gap:6px">
        <button class="btn out sm" id="rCopyBtn">${icon('copy', 's')}Copy</button>
        <a class="btn out sm" id="rWaBtn" href="#" target="_blank" rel="noopener">WhatsApp</a>
      </div>
      <button class="btn sm" id="rSendBtn">Submit</button>
    </div>`;

  const sh = openSheet(html, false, 'Report Document Issue');
  sh.querySelector('#repCloseBtn')?.addEventListener('click', () => closeSheet());

  const getValues = () => {
    const issue = (sh.querySelector('#rt') as HTMLSelectElement | null)?.value ?? REPORT_TYPES[0]!;
    const note = (sh.querySelector('#rn') as HTMLTextAreaElement | null)?.value.trim() ?? '';
    return { issue, note };
  };

  sh.querySelector('#rSendBtn')?.addEventListener('click', () => {
    const { issue } = getValues();
    const next = [{ issue, doc: doc ? `${doc.name} \u00b7 ${kindLabel}` : 'General', t: Date.now() }, ...store.getReports()];
    store.setReports(next);
    closeSheet();
    showSnack('Report logged on this device');
  });

  sh.querySelector('#rCopyBtn')?.addEventListener('click', () => {
    const { issue, note } = getValues();
    void copyToClipboard(buildReportText(doc, issue, note), 'Report copied');
  });

  const wa = sh.querySelector('#rWaBtn') as HTMLAnchorElement | null;
  wa?.addEventListener('click', () => {
    const { issue, note } = getValues();
    wa.href = `https://wa.me/${PARTNER_WA_PHONE}?text=${encodeURIComponent(buildReportText(doc, issue, note))}`;
  });
}
