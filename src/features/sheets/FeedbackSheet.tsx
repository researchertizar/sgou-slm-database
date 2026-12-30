/** Unified Feedback, Document Issue, and Unmapped PDF Font Reporter Sheet. */
import { useState } from 'preact/hooks';
import { Icon } from '../../components/Icon';
import { Sheet } from '../../components/Sheet';
import { showToast } from '../../components/Toast';
import type { Doc } from '../../core/types';
import { copyText } from '../../platform/clipboard';
import { submitFeedback, trackEvent } from '../../platform/telemetry';
import type { V3Store } from '../../state/store';

const DOC_ISSUES = [
  'Wrong document or syllabus mismatch',
  'Blank or corrupt PDF',
  'Incorrect date or subject code',
  'Other issue'
];
const FEEDBACK_CATS = [
  'App Experience & UI',
  'PDF Reader & Zoom',
  'Search & Catalogue',
  'Legacy Font / Text Copy',
  'Feature Idea',
  'Bug / Crash',
  'Missing Subject / PDF',
  'Other Feedback'
];

export function FeedbackSheet({
  store,
  doc,
  prefill,
  fontMeta,
  onClose
}: {
  store: V3Store;
  doc: Doc | null;
  prefill?: string;
  fontMeta?: { fontName?: string; page?: number };
  onClose: () => void;
}) {
  const isFont = Boolean(fontMeta);
  const isDoc = Boolean(doc) && !isFont;
  const options = isFont ? ['Legacy font / copy error'] : isDoc ? DOC_ISSUES : FEEDBACK_CATS;
  const [category, setCategory] = useState(options[0]!);
  const [sentiment, setSentiment] = useState<'Great' | 'Okay' | 'Needs work'>('Great');
  const [note, setNote] = useState(
    prefill || (isFont ? `Unmapped PDF font: ${fontMeta?.fontName || 'unknown'} (page ${fontMeta?.page ?? '?'})` : '')
  );
  const [contact, setContact] = useState('');
  const [attachDiag, setAttachDiag] = useState(true);
  const [busy, setBusy] = useState(false);

  const summaryText = () =>
    `SGOU Scholar ${isFont ? 'font report' : isDoc ? 'report' : 'feedback'}\nCategory: ${category}` +
    (doc ? `\nCourse: ${doc.name} (${doc.code || 'N/A'})\nFile: ${doc.kind}` : '') +
    (note ? `\nDetails: ${note}` : '') +
    (contact ? `\nContact: ${contact}` : '');

  const send = async () => {
    setBusy(true);
    const kind = isFont ? 'font_issue' : isDoc ? 'doc_issue' : 'feedback';
    const ok = await submitFeedback({
      kind,
      category,
      sentiment: !isDoc && !isFont ? sentiment : undefined,
      message: note.trim() || category,
      doc_spec: doc?.spec,
      doc_title: doc?.name,
      contact: contact.trim() || undefined,
      diagnostics: attachDiag
        ? { viewport: `${window.innerWidth}x${window.innerHeight}`, route: location.pathname, fontName: fontMeta?.fontName }
        : undefined
    });
    store.addReport({ kind, category, sentiment, issue: category, note: note.trim(), doc: doc?.spec, t: Date.now() });
    trackEvent(isDoc || isFont ? 'doc_report' : 'feedback_submit', { kind: isDoc || isFont ? 'doc_issue' : 'feedback' });
    setBusy(false);
    showToast(ok ? 'Sent! Thank you for helping improve SGOU Scholar.' : 'Saved locally — copy & share anytime.');
    onClose();
  };

  return (
    <Sheet
      title={isFont ? 'Report PDF Font' : isDoc ? 'Report Document Issue' : 'Send Feedback'}
      subtitle={doc ? `${doc.name} · ${doc.code}` : 'Help make SGOU Scholar better for every student'}
      onClose={onClose}
      footer={
        <>
          <button type="button" class="btn secondary sm" onClick={() => void copyText(summaryText(), 'Report copied')}>
            <Icon name="copy" size="xs" />
            <span>Copy</span>
          </button>
          <button type="button" class="btn primary" style={{ flex: 1 }} disabled={busy} onClick={() => void send()}>
            {busy ? 'Sending…' : 'Submit'}
          </button>
        </>
      }
    >
      {!isDoc && !isFont && (
        <div style={{ marginBottom: '12px' }}>
          <span class="field-label" style={{ marginTop: 0 }}>How does the app feel?</span>
          <div class="chips" role="radiogroup" aria-label="Experience rating">
            {(['Great', 'Okay', 'Needs work'] as const).map((s) => (
              <button key={s} type="button" class="chip" role="radio" aria-checked={sentiment === s} onClick={() => setSentiment(s)}>
                {s}
              </button>
            ))}
          </div>
        </div>
      )}

      <label class="field-label" htmlFor="fbCat">{isDoc ? 'Issue Type' : 'Category'}</label>
      <select id="fbCat" class="field" value={category} onChange={(e) => setCategory((e.currentTarget as HTMLSelectElement).value)}>
        {options.map((o) => <option key={o} value={o}>{o}</option>)}
      </select>

      <label class="field-label" htmlFor="fbNote">
        Details <span>{isFont ? 'No textbook content is sent' : 'Optional'}</span>
      </label>
      <textarea
        id="fbNote"
        class="field"
        value={note}
        placeholder="Describe what happened..."
        onInput={(e) => setNote((e.currentTarget as HTMLTextAreaElement).value)}
      />

      {!isDoc && !isFont && (
        <>
          <label class="field-label" htmlFor="fbContact">Email or phone <span>Optional</span></label>
          <input id="fbContact" class="field" value={contact} placeholder="For follow-up" onInput={(e) => setContact((e.currentTarget as HTMLInputElement).value)} />
        </>
      )}

      <label style={{ display: 'flex', alignItems: 'center', gap: '8px', marginTop: '12px', fontSize: '0.8rem', color: 'var(--ink-secondary)', cursor: 'pointer' }}>
        <input type="checkbox" checked={attachDiag} onChange={(e) => setAttachDiag((e.currentTarget as HTMLInputElement).checked)} />
        <span>Attach anonymous diagnostics (viewport, route, font ID only)</span>
      </label>
    </Sheet>
  );
}
