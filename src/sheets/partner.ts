/** Partner inquiry sheet and safe WhatsApp deep-link construction. */
import { escHtml } from '../data/client';
import type { AppStore } from '../state/store';
import { trackEvent } from '../telemetry/analytics';
import { closeSheet, openSheet } from '../ui/dialog';
import { icon } from '../ui/icons';
import { showSnack } from '../ui/shell';

const PARTNER_WA_PHONE = '919544572262';
const CATEGORIES = [
  'Degree Tuition (B.Com, BCA, BA, BBA, M.Com)',
  'Kerala PSC & Govt Exams',
  'IT, Coding & Data Science',
  'Study Abroad & Languages',
  'Academic Publisher / Books'
];
const DISTRICTS = [
  'All Kerala',
  'Malappuram',
  'Kollam',
  'Ernakulam',
  'Kozhikode',
  'Thiruvananthapuram',
  'Thrissur / Palakkad / Kannur'
];

export function buildPartnerWhatsAppUrl(org: string, who: string, contact: string, tier: string, district = 'All Kerala', note = ''): string {
  const msg =
    `SGOU Scholar Partner Inquiry\n` +
    `Institution: ${org}\nCategory: ${tier}\nDistrict: ${district}\nContact: ${who} (${contact})` +
    (note ? `\nNote: ${note}` : '');
  return `https://wa.me/${PARTNER_WA_PHONE}?text=${encodeURIComponent(msg)}`;
}

export function openPartnerSheet(store: AppStore): void {
  const html = `
    <div class="modal-head">
      <div class="modal-head-l">
        <div class="modal-ico">${icon('org', 's')}</div>
        <div><h2>Institution Partnership</h2><p>Academic placements &amp; coaching inquiries</p></div>
      </div>
      <button class="circle-btn" id="pCloseBtn" aria-label="Close">${icon('x', 's')}</button>
    </div>
    <label class="lb" for="po">Institution Name *</label>
    <input id="po" class="field" placeholder="Tuition center / Academy" autocomplete="organization">
    <label class="lb" for="pCat">Category *</label>
    <select id="pCat" class="field">${CATEGORIES.map((c) => `<option value="${escHtml(c)}">${escHtml(c)}</option>`).join('')}</select>
    <label class="lb" for="pDist">District / Reach *</label>
    <select id="pDist" class="field">${DISTRICTS.map((d) => `<option value="${escHtml(d)}">${escHtml(d)}</option>`).join('')}</select>
    <label class="lb" for="pw">Contact Person *</label>
    <input id="pw" class="field" placeholder="Your name" autocomplete="name">
    <label class="lb" for="pc">WhatsApp / Phone *</label>
    <input id="pc" class="field" inputmode="tel" placeholder="+91 ..." autocomplete="tel">
    <label class="lb" for="pNotes">Note <span>Optional</span></label>
    <textarea id="pNotes" class="field" placeholder="Specific courses or requirements..."></textarea>
    <div class="modal-foot">
      <button class="btn out" id="pSaveBtn">Save Locally</button>
      <a class="btn" id="pWaBtn" href="#" target="_blank" rel="noopener">Continue to WhatsApp</a>
    </div>`;

  const sh = openSheet(html, false, 'Institution Partnership');
  sh.querySelector('#pCloseBtn')?.addEventListener('click', () => closeSheet());

  const readFields = () => ({
    org: (sh.querySelector('#po') as HTMLInputElement).value.trim(),
    cat: (sh.querySelector('#pCat') as HTMLSelectElement).value,
    dist: (sh.querySelector('#pDist') as HTMLSelectElement).value,
    who: (sh.querySelector('#pw') as HTMLInputElement).value.trim(),
    contact: (sh.querySelector('#pc') as HTMLInputElement).value.trim(),
    note: (sh.querySelector('#pNotes') as HTMLTextAreaElement).value.trim()
  });

  sh.querySelector('#pSaveBtn')?.addEventListener('click', () => {
    const f = readFields();
    if (!f.org || !f.contact) {
      showSnack('Enter institution name and phone number');
      return;
    }
    store.setLeads([{ org: f.org, who: f.who || f.org, contact: f.contact, tier: f.cat, dist: f.dist, note: f.note, t: Date.now() }, ...store.getLeads()]);
    trackEvent('partner_inquiry', { org: f.org, tier: f.cat, district: f.dist, channel: 'save' });
    closeSheet();
    showSnack('Inquiry submitted & saved');
  });

  const wa = sh.querySelector('#pWaBtn') as HTMLAnchorElement | null;
  wa?.addEventListener('click', (e) => {
    const f = readFields();
    if (!f.org || !f.contact) {
      e.preventDefault();
      showSnack('Enter institution name and phone number');
      return;
    }
    store.setLeads([{ org: f.org, who: f.who || f.org, contact: f.contact, tier: f.cat, dist: f.dist, note: f.note, t: Date.now() }, ...store.getLeads()]);
    trackEvent('partner_inquiry', { org: f.org, tier: f.cat, district: f.dist, channel: 'whatsapp' });
    wa.href = buildPartnerWhatsAppUrl(f.org, f.who || f.org, f.contact, f.cat, f.dist, f.note);
  });
}
