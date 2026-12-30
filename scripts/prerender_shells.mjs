/**
 * Build-time static SEO & GEO HTML shell prerenderer for SGOU Scholar v3.
 * Emits crawlable static HTML (unique title, meta description, canonical, OG, JSON-LD, semantic H1 & links)
 * for `/explore`, all 37 `/programme/:id`, and all 1,308 `/course/:code` routes so search & AI crawlers
 * get 100% real text with zero JS execution while SPA boots seamlessly.
 */
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const DIST = path.join(ROOT, 'dist');
const BASE_URL = 'https://sgou-slm-database.vercel.app';

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (ch) =>
    ch === '&' ? '&amp;' : ch === '<' ? '&lt;' : ch === '>' ? '&gt;' : ch === '"' ? '&quot;' : '&#39;'
  );
}

function injectPageMeta(template, { title, description, canonical, jsonLd, noscriptHtml }) {
  let html = template;
  html = html.replace(/<title>[\s\S]*?<\/title>/i, `<title>${esc(title)}</title>`);
  html = html.replace(/(<meta name="description" content=")[^"]*(")/i, `$1${esc(description)}$2`);
  html = html.replace(/(<meta property="og:title" content=")[^"]*(")/i, `$1${esc(title)}$2`);
  html = html.replace(/(<meta property="og:description" content=")[^"]*(")/i, `$1${esc(description)}$2`);
  html = html.replace(/(<meta property="og:url" content=")[^"]*(")/i, `$1${esc(canonical)}$2`);
  html = html.replace(/(<meta name="twitter:title" content=")[^"]*(")/i, `$1${esc(title)}$2`);
  html = html.replace(/(<meta name="twitter:description" content=")[^"]*(")/i, `$1${esc(description)}$2`);
  html = html.replace(/(<link rel="canonical" href=")[^"]*(")/i, `$1${esc(canonical)}$2`);
  if (jsonLd) {
    html = html.replace('</head>', `  <script type="application/ld+json">${JSON.stringify(jsonLd)}</script>\n</head>`);
  }
  if (noscriptHtml) {
    html = html.replace(/<noscript>[\s\S]*?<\/noscript>/i, `<noscript>${noscriptHtml}</noscript>`);
  }
  return html;
}

function writeShell(relDir, html) {
  const target = path.join(DIST, relDir, 'index.html');
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, html, 'utf8');
}

function main() {
  const templatePath = path.join(DIST, 'index.html');
  const dataPath = path.join(ROOT, 'data', 'data.json');
  if (!fs.existsSync(templatePath) || !fs.existsSync(dataPath)) {
    console.warn('[prerender_shells] Skipping (dist/index.html or data/data.json missing)');
    return;
  }
  const template = fs.readFileSync(templatePath, 'utf8');
  const data = JSON.parse(fs.readFileSync(dataPath, 'utf8'));

  // /explore
  const progLinks = data
    .map((p) => `<li><a href="/programme/${encodeURIComponent(p.id)}">${esc(p.s)} (${esc(p.l)})</a></li>`)
    .join('');
  writeShell(
    'explore',
    injectPageMeta(template, {
      title: 'Explore All SGOU Programmes | SGOU Scholar',
      description: `Browse all ${data.length} SGOU FYUG, UG, and PG programmes with free SLM textbooks and previous year question papers.`,
      canonical: `${BASE_URL}/explore`,
      noscriptHtml: `<main style="max-width:720px;margin:40px auto;padding:0 16px;font-family:system-ui,sans-serif"><h1>SGOU Programmes</h1><ul>${progLinks}</ul></main>`
    })
  );

  // 37 programme pages + unique course pages
  let progCount = 0;
  let courseCount = 0;
  const seenCodes = new Set();

  for (const p of data) {
    const courseItems = [];
    for (const [sem, courses] of p.sem) {
      for (const [cname, ccode] of courses) {
        const code = String(ccode || '').trim().toUpperCase();
        courseItems.push({ sem, name: cname, code });
        if (code && !seenCodes.has(code) && /^[A-Z0-9_-]{3,24}$/.test(code)) {
          seenCodes.add(code);
          const courseUrl = `${BASE_URL}/course/${encodeURIComponent(code)}`;
          const ld = {
            '@context': 'https://schema.org',
            '@type': 'Course',
            name: `${cname} (${code})`,
            courseCode: code,
            description: `${cname} (${code}) self-learning material textbook and previous question papers for ${p.s}, Semester ${sem} at Sree Narayana Guru Open University.`,
            provider: { '@type': 'Organization', name: 'Sree Narayana Guru Open University', sameAs: 'https://sgou.ac.in' },
            url: courseUrl
          };
          writeShell(
            path.join('course', code),
            injectPageMeta(template, {
              title: `${cname} (${code}) | SGOU Scholar`,
              description: `Read offline & download ${cname} (${code}) SLM textbook and past question papers for ${p.s} Semester ${sem}.`,
              canonical: courseUrl,
              jsonLd: ld,
              noscriptHtml: `<main style="max-width:720px;margin:40px auto;padding:0 16px;font-family:system-ui,sans-serif"><h1>${esc(cname)} (${esc(code)})</h1><p>${esc(p.s)} · ${esc(p.l)} · Semester ${sem}. Official SGOU textbook and previous year question papers.</p><p><a href="/programme/${encodeURIComponent(p.id)}?sem=${sem}">Back to ${esc(p.s)} Semester ${sem}</a></p></main>`
            })
          );
          courseCount++;
        }
      }
    }

    const progUrl = `${BASE_URL}/programme/${encodeURIComponent(p.id)}`;
    const listHtml = courseItems
      .map((c) => `<li>Sem ${c.sem}: <a href="/course/${encodeURIComponent(c.code)}">${esc(c.name)} (${esc(c.code)})</a></li>`)
      .join('');
    writeShell(
      path.join('programme', p.id),
      injectPageMeta(template, {
        title: `${p.s} | SGOU Scholar`,
        description: `${p.s} (${p.l}): browse ${courseItems.length} subjects, official SLM textbooks and previous question papers.`,
        canonical: progUrl,
        jsonLd: {
          '@context': 'https://schema.org',
          '@type': 'BreadcrumbList',
          itemListElement: [
            { '@type': 'ListItem', position: 1, name: 'SGOU Scholar', item: `${BASE_URL}/` },
            { '@type': 'ListItem', position: 2, name: 'Explore', item: `${BASE_URL}/explore` },
            { '@type': 'ListItem', position: 3, name: p.s, item: progUrl }
          ]
        },
        noscriptHtml: `<main style="max-width:720px;margin:40px auto;padding:0 16px;font-family:system-ui,sans-serif"><h1>${esc(p.s)}</h1><p>${esc(p.n)} · ${esc(p.l)} · ${courseItems.length} subjects.</p><ul>${listHtml}</ul></main>`
      })
    );
    progCount++;
  }

  console.log(`[prerender_shells] Generated /explore + ${progCount} programmes + ${courseCount} unique course SEO/GEO HTML shells.`);
}

main();
