/** Resource issue reports and student feedback form; payload construction is kept separate from sheet markup. */
import { escHtml } from '../data/client';
import type { AppStore } from '../state/store';
import { getRecentDiagnostics, submitFeedback, trackEvent } from '../telemetry/analytics';
import type { Doc } from '../types/catalogue';
import { closeSheet, openSheet } from '../ui/dialog';
import { icon } from '../ui/icons';
import { copyToClipboard, showSnack } from '../ui/shell';

const PARTNER_WA_PHONE = '919544572262';
const DOC_REPORT_TYPES = [
  'Wrong document or syllabus mismatch',
  'Blank or corrupt PDF',
  'Incorrect date or subject code',
  'Other issue'
];
const FEEDBACK_CATEGORIES = [
  'App Experience & UI',
  'PDF Reader & Zoom',
  'Search & Catalogue',
  'Feature Idea',
  'Bug / Crash',
  'Missing Subject / PDF',
  'Other Feedback'
];
const SENTIMENTS = ['Great', 'Okay', 'Needs work'] as const;

export function buildReportText(
  doc: Doc | null,
  issue: string,
  note: string,
  sentiment = '',
  contact = ''
): string {
  const kind = doc ? (doc.kind === 'book' ? 'Textbook' : 'Question paper') : '';
  return (
    `SGOU Scholar ${doc ? 'report' : 'feedback'}\nCategory: ${issue}` +
    (sentiment ? `\nExperience: ${sentiment}` : '') +
    (doc
      ? `\nSubject: ${doc.name} (${doc.code || 'N/A'})\nProgramme: ${doc.prog}\nFile: ${kind}${doc.sub && doc.kind !== 'book' ? ` - ${doc.sub}` : ''}\nLink: ${doc.url}`
      : '') +
    (note ? `\nDetails: ${note}` : '') +
    (contact ? `\nContact: ${contact}` : '')
  );
}

export function openReportSheet(store: AppStore, doc: Doc | null): void {
  const isDocReport = Boolean(doc);
  const kindLabel = doc ? (doc.kind === 'book' ? 'Textbook' : 'Question paper') : '';
  const options = isDocReport ? DOC_REPORT_TYPES : FEEDBACK_CATEGORIES;
  let sentiment = isDocReport ? '' : 'Great';

  const html = `
    <div class="modal-head">
      <div class="modal-head-l">
        <div class="modal-ico ${isDocReport ? 'err' : ''}">${icon(isDocReport ? 'flag' : 'info', 's')}</div>
        <div>
          <h2>${isDocReport ? 'Report Document Issue' : 'Send Feedback'}</h2>
          <p>${doc ? escHtml(`${doc.name} \u00b7 ${kindLabel}`) : 'Help improve SGOU Scholar'}</p>
        </div>
      </div>
      <button class="circle-btn" id="repCloseBtn" aria-label="Close">${icon('x', 's')}</button>
    </div>
    ${
      !isDocReport
        ? `<label class="lb">Overall experience</label>
           <div class="feed-pills" role="radiogroup" aria-label="Experience rating">
             ${SENTIMENTS.map((s) => `<button type="button" class="fc" role="radio" aria-checked="${sentiment === s}" data-sent="${s}">${s}</button>`).join('')}
           </div>`
        : ''
    }
    <label class="lb" for="rt">${isDocReport ? 'Issue Type' : 'Feedback Category'}</label>
    <select id="rt" class="field">
      ${options.map((t) => `<option value="${escHtml(t)}">${escHtml(t)}</option>`).join('')}
    </select>
    <label class="lb" for="rn">Details <span>${isDocReport ? 'Optional' : 'What worked or needs fixing?'}</span></label>
    <textarea id="rn" class="field" placeholder="${isDocReport ? 'e.g. Missing pages or wrong semester file...' : 'Tell us about reader speed, dark mode, search, or a missing syllabus...'}"></textarea>
    ${
      !isDocReport
        ? `<label class="lb" for="rc">Email or phone <span>Optional</span></label>
           <input id="rc" class="field" placeholder="For follow-up (optional)">`
        : ''
    }
    <label class="rope" style="font-size:12.5px;color:var(--sg-ink-2);cursor:pointer;min-height:38px;padding:6px 0 0">
      <input type="checkbox" id="rDiagChk" checked>
      <span>Attach anonymous diagnostics (build, viewport, recent errors)</span>
    </label>
    <div class="modal-foot">
      <div style="display:flex;gap:6px">
        <button class="btn out sm" type="button" id="rCopyBtn">${icon('copy', 's')}Copy</button>
        <a class="btn out sm" id="rWaBtn" href="#" target="_blank" rel="noopener">WhatsApp</a>
      </div>
      <button class="btn sm" type="button" id="rSendBtn">${isDocReport ? 'Submit Report' : 'Send Feedback'}</button>
    </div>`;

  const sh = openSheet(html, false, isDocReport ? 'Report Document Issue' : 'Send Feedback');
  sh.querySelector('#repCloseBtn')?.addEventListener('click', () => closeSheet());

  sh.querySelectorAll<HTMLButtonElement>('[data-sent]').forEach((btn) => {
    btn.addEventListener('click', () => {
      sentiment = btn.dataset.sent || 'Okay';
      sh.querySelectorAll('[data-sent]').forEach((b) => b.setAttribute('aria-checked', String(b === btn)));
    });
  });

  const getValues = () => {
    const issue = (sh.querySelector('#rt') as HTMLSelectElement | null)?.value ?? options[0]!;
    const note = (sh.querySelector('#rn') as HTMLTextAreaElement | null)?.value.trim() ?? '';
    const contact = (sh.querySelector('#rc') as HTMLInputElement | null)?.value.trim() ?? '';
    const attachDiag = Boolean((sh.querySelector('#rDiagChk') as HTMLInputElement | null)?.checked);
    return { issue, note, contact, attachDiag };
  };

  sh.querySelector('#rSendBtn')?.addEventListener('click', async () => {
    const sendBtn = sh.querySelector('#rSendBtn') as HTMLButtonElement | null;
    const { issue, note, contact, attachDiag } = getValues();
    if (!isDocReport && !note) {
      showSnack('Please add a brief note before sending');
      (sh.querySelector('#rn') as HTMLTextAreaElement | null)?.focus();
      return;
    }

    if (sendBtn) {
      sendBtn.disabled = true;
      sendBtn.textContent = 'Sending\u2026';
    }

    const diagnostics = attachDiag ? getRecentDiagnostics() : undefined;
    const serverRes = await submitFeedback({
      kind: isDocReport ? 'doc_issue' : 'feedback',
      category: issue,
      sentiment: sentiment || undefined,
      message: note || issue,
      doc_spec: doc?.spec,
      doc_title: doc ? `${doc.name} (${doc.code || ''})` : undefined,
      contact: contact || undefined,
      diagnostics
    });

    trackEvent(isDocReport ? 'doc_report' : 'feedback_submit', {
      category: issue,
      sentiment: sentiment || 'none',
      spec: doc?.spec || '',
      synced: serverRes.ok ? 1 : 0
    });

    const next = [
      {
        kind: (isDocReport ? 'doc_issue' : 'feedback') as 'feedback' | 'doc_issue',
        category: issue,
        sentiment: sentiment || undefined,
        issue,
        note,
        doc: doc ? `${doc.name} \u00b7 ${kindLabel}` : 'App Feedback',
        t: Date.now()
      },
      ...store.getReports()
    ].slice(0, 25);
    store.setReports(next);
    closeSheet();
    showSnack(serverRes.ok ? (isDocReport ? 'Issue submitted \u2014 thank you' : 'Thank you \u2014 feedback sent') : 'Saved on device (offline)');
  });

  sh.querySelector('#rCopyBtn')?.addEventListener('click', () => {
    const { issue, note, contact } = getValues();
    void copyToClipboard(buildReportText(doc, issue, note, sentiment, contact), 'Copied');
  });

  const wa = sh.querySelector('#rWaBtn') as HTMLAnchorElement | null;
  wa?.addEventListener('click', () => {
    const { issue, note, contact } = getValues();
    wa.href = `https://wa.me/${PARTNER_WA_PHONE}?text=${encodeURIComponent(buildReportText(doc, issue, note, sentiment, contact))}`;
  });
}
