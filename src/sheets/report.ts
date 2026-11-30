import { escHtml } from '../data/client';
import type { AppStore } from '../state/store';
import type { Doc } from '../types/catalogue';
import { closeSheet, openSheet } from '../ui/dialog';
import { icon } from '../ui/icons';
import { copyToClipboard, showSnack } from '../ui/shell';

const REPORT_TYPES = [
  'Wrong document or syllabus mismatch',
  'Blank or corrupt PDF',
  'Incorrect date or subject code',
  'Something else'
];

export function buildReportText(doc: Doc | null, issue: string, note: string): string {
  const kind = doc ? (doc.kind === 'book' ? 'Textbook' : 'Question paper') : '';
  return (
    `SGOU Study report\nIssue: ${issue}` +
    (doc
      ? `\nSubject: ${doc.name} (${doc.code || 'N/A'})\nProgramme: ${doc.prog}\nFile: ${kind}${doc.sub && doc.kind !== 'book' ? ` - ${doc.sub}` : ''}\nLink: ${doc.url}`
      : '') +
    (note ? `\nDetails: ${note}` : '')
  );
}

export function openReportSheet(store: AppStore, doc: Doc | null): void {
  const kindLabel = doc ? (doc.kind === 'book' ? 'Textbook' : 'Question paper') : '';
  const html = `
    <h2>Report a problem</h2>
    <p class="sub">${doc ? escHtml(`${doc.name} \u00b7 ${kindLabel}`) : 'General issue'}</p>
    <div role="radiogroup" aria-label="What is wrong?" style="margin-top:6px">
      ${REPORT_TYPES.map((t, i) => `<label class="rope"><input type="radio" name="rt" value="${escHtml(t)}"${i === 0 ? ' checked' : ''}><span>${escHtml(t)}</span></label>`).join('')}
    </div>
    <textarea id="rn" class="field" placeholder="Add details (optional)" aria-label="Details"></textarea>
    <button class="btn block" style="margin-top:14px" id="rSendBtn">Send report</button>
    <div style="display:flex;gap:8px;margin-top:8px">
      <button class="btn out" style="flex:1" id="rCopyBtn">${icon('copy')}Copy</button>
      <a class="btn out" style="flex:1" id="rWaBtn" href="#" target="_blank" rel="noopener">WhatsApp</a>
    </div>`;

  const sh = openSheet(html, false, 'Report a problem');
  const getValues = () => {
    const issue = (sh.querySelector('input[name="rt"]:checked') as HTMLInputElement | null)?.value ?? REPORT_TYPES[0]!;
    const note = (sh.querySelector('#rn') as HTMLTextAreaElement | null)?.value.trim() ?? '';
    return { issue, note };
  };

  sh.querySelector('#rSendBtn')?.addEventListener('click', () => {
    const { issue } = getValues();
    const next = [{ issue, doc: doc ? `${doc.name} \u00b7 ${kindLabel}` : 'General', t: Date.now() }, ...store.getReports()];
    store.setReports(next);
    closeSheet();
    showSnack('Report saved on this device');
  });

  sh.querySelector('#rCopyBtn')?.addEventListener('click', () => {
    const { issue, note } = getValues();
    void copyToClipboard(buildReportText(doc, issue, note), 'Report copied');
  });

  const wa = sh.querySelector('#rWaBtn') as HTMLAnchorElement | null;
  wa?.addEventListener('click', () => {
    const { issue, note } = getValues();
    wa.href = `https://wa.me/?text=${encodeURIComponent(buildReportText(doc, issue, note))}`;
  });
}
