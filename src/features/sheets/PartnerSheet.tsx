/** B2B Partner With Us inquiry sheet (colleges, tuition centres, study groups). */
import { useState } from 'preact/hooks';
import { Icon } from '../../components/Icon';
import { Sheet } from '../../components/Sheet';
import { showToast } from '../../components/Toast';
import { trackEvent } from '../../platform/telemetry';
import type { V3Store } from '../../state/store';

const PARTNER_WA = '919544572262';

export function PartnerSheet({ store, onClose }: { store: V3Store; onClose: () => void }) {
  const [org, setOrg] = useState('');
  const [who, setWho] = useState('');
  const [contact, setContact] = useState('');
  const [tier, setTier] = useState('Programme Placement');
  const [note, setNote] = useState('');

  const submit = () => {
    if (!org.trim() || !contact.trim()) {
      showToast('Please enter organisation and contact details');
      return;
    }
    store.addLead({ org: org.trim(), who: who.trim(), contact: contact.trim(), tier, note: note.trim(), t: Date.now() });
    trackEvent('partner_inquiry', { status: 'ok' });
    const msg = encodeURIComponent(`SGOU Scholar Partner Inquiry\nOrg: ${org}\nName: ${who}\nContact: ${contact}\nInterest: ${tier}\n${note}`);
    window.open(`https://wa.me/${PARTNER_WA}?text=${msg}`, '_blank', 'noopener');
    showToast('Inquiry ready on WhatsApp');
    onClose();
  };

  return (
    <Sheet
      title="Partner With Us"
      subtitle="Colleges, tuition centres & study groups"
      onClose={onClose}
      footer={
        <button type="button" class="btn primary block" onClick={submit}>
          <Icon name="share" size="sm" />
          <span>Continue on WhatsApp</span>
        </button>
      }
    >
      <p class="t-sub" style={{ marginBottom: '8px' }}>Reach SGOU students cleanly without intrusive banner ads or popups.</p>
      <label class="field-label" htmlFor="ptOrg">Institution / Centre *</label>
      <input id="ptOrg" class="field" value={org} onInput={(e) => setOrg((e.currentTarget as HTMLInputElement).value)} />
      <label class="field-label" htmlFor="ptWho">Your name</label>
      <input id="ptWho" class="field" value={who} onInput={(e) => setWho((e.currentTarget as HTMLInputElement).value)} />
      <label class="field-label" htmlFor="ptCon">Phone / Email *</label>
      <input id="ptCon" class="field" value={contact} onInput={(e) => setContact((e.currentTarget as HTMLInputElement).value)} />
      <label class="field-label" htmlFor="ptTier">Placement interest</label>
      <select id="ptTier" class="field" value={tier} onChange={(e) => setTier((e.currentTarget as HTMLSelectElement).value)}>
        <option>Programme Placement</option>
        <option>Regional Tuition Listing</option>
        <option>Institutional Sponsorship</option>
      </select>
      <label class="field-label" htmlFor="ptNote">Message <span>Optional</span></label>
      <textarea id="ptNote" class="field" value={note} onInput={(e) => setNote((e.currentTarget as HTMLTextAreaElement).value)} />
    </Sheet>
  );
}
