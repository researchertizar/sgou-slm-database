import { escHtml } from '../data/client';
import type { AppStore } from '../state/store';
import { closeSheet, openSheet } from '../ui/dialog';
import { showSnack } from '../ui/shell';

const PARTNER_TIERS: [string, string][] = [
  ['Colleges & study centres', 'Bulk access and offline mirrors for campuses.'],
  ['Faculty & authors', 'Contribute solved question banks and Malayalam study guides.'],
  ['Publishers & sponsors', 'Ethical, non-tracking academic sponsorship.']
];

export function buildPartnerWhatsAppUrl(org: string, who: string, contact: string, tier: string): string {
  const msg = `SGOU Study Partner Inquiry\nTier: ${tier}\nOrganisation: ${org}\nContact: ${who}\nPhone: ${contact}`;
  return `https://wa.me/?text=${encodeURIComponent(msg)}`;
}

export function openPartnerSheet(store: AppStore, initialTier = PARTNER_TIERS[0]![0]): void {
  let tier = initialTier;

  const paint = (keep: boolean) => {
    const prevOrg = (document.getElementById('po') as HTMLInputElement | null)?.value ?? '';
    const prevWho = (document.getElementById('pw') as HTMLInputElement | null)?.value ?? '';
    const prevCon = (document.getElementById('pc') as HTMLInputElement | null)?.value ?? '';

    const html = `
      <h2>Partner with us</h2>
      <p class="sub">Tell us how you would like to help students.</p>
      <div role="radiogroup" aria-label="Partner type">
        ${PARTNER_TIERS.map(
          ([t, d]) =>
            `<button class="opt tap" style="margin-top:8px;padding:12px 14px" role="radio" aria-checked="${t === tier}" data-ptier="${escHtml(t)}"><span class="bd"><b style="font-size:.95rem;min-width:0">${escHtml(t)}</b><br><span class="sub" style="font-size:.8rem">${escHtml(d)}</span></span><span class="rad"></span></button>`
        ).join('')}
      </div>
      <label class="lb" for="po">Organisation</label>
      <input id="po" class="field" autocomplete="organization" value="${escHtml(prevOrg)}">
      <label class="lb" for="pw">Contact person</label>
      <input id="pw" class="field" autocomplete="name" value="${escHtml(prevWho)}">
      <label class="lb" for="pc">Phone or WhatsApp</label>
      <input id="pc" class="field" inputmode="tel" autocomplete="tel" value="${escHtml(prevCon)}">
      <button class="btn block" style="margin-top:16px" id="pSendBtn">Send inquiry</button>
      <a class="btn out block" style="margin-top:8px" id="pWaBtn" href="#" target="_blank" rel="noopener">Open in WhatsApp</a>`;

    const sh = openSheet(html, keep, 'Partner with us');
    sh.querySelectorAll('[data-ptier]').forEach((btn) => {
      btn.addEventListener('click', () => {
        tier = (btn as HTMLElement).dataset.ptier ?? PARTNER_TIERS[0]![0];
        paint(true);
      });
    });

    const readFields = () => ({
      org: (sh.querySelector('#po') as HTMLInputElement).value.trim(),
      who: (sh.querySelector('#pw') as HTMLInputElement).value.trim(),
      contact: (sh.querySelector('#pc') as HTMLInputElement).value.trim()
    });

    sh.querySelector('#pSendBtn')?.addEventListener('click', () => {
      const { org, who, contact } = readFields();
      if (!org || !who || !contact) {
        showSnack('Fill organisation, contact person and phone');
        return;
      }
      store.setLeads([{ org, who, contact, tier, t: Date.now() }, ...store.getLeads()]);
      closeSheet();
      showSnack('Inquiry saved on this device');
    });

    const wa = sh.querySelector('#pWaBtn') as HTMLAnchorElement | null;
    wa?.addEventListener('click', (e) => {
      const { org, who, contact } = readFields();
      if (!org || !who || !contact) {
        e.preventDefault();
        showSnack('Fill organisation, contact person and phone');
        return;
      }
      wa.href = buildPartnerWhatsAppUrl(org, who, contact, tier);
    });
  };

  paint(false);
}
