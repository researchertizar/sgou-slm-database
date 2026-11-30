const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const ROOT_DIR = path.resolve(__dirname, '..');

function getMetaContent(html, nameOrProp) {
  const regex = new RegExp(`<meta\\s+[^>]*?(?:name|property)=["']${nameOrProp}["'][^>]*?content=["']([^"']*)["']`, 'i');
  const match = html.match(regex);
  if (match) return match[1];
  const altRegex = new RegExp(`<meta\\s+[^>]*?content=["']([^"']*)["'][^>]*?(?:name|property)=["']${nameOrProp}["']`, 'i');
  const altMatch = html.match(altRegex);
  return altMatch ? altMatch[1] : null;
}

function getJsonLd(html) {
  const regex = /<script\s+type=["']application\/ld\+json["']>([\s\S]*?)<\/script>/gi;
  const results = [];
  let match;
  while ((match = regex.exec(html)) !== null) {
    results.push(JSON.parse(match[1]));
  }
  return results;
}

test('SEO SERP Audit: Meta description length <= 160 chars & UTF-8 clean', () => {
  const indexHtml = fs.readFileSync(path.join(ROOT_DIR, 'index.html'), 'utf-8');
  const desc = getMetaContent(indexHtml, 'description');
  assert.ok(desc, 'index.html must have meta description');
  assert.ok(desc.length <= 160, `meta description too long (${desc.length})`);
  assert.ok(desc.length >= 50, `meta description too short (${desc.length})`);
  assert.ok(!indexHtml.includes('â€”') && !indexHtml.includes('â€¢'), 'index.html must not contain mojibake');
  assert.ok(!/assignment/i.test(indexHtml), 'index.html metadata must not advertise removed assignments');
});

test('SEO Entity Graph: Schema.org Organization and WebSite nodes present', () => {
  const indexHtml = fs.readFileSync(path.join(ROOT_DIR, 'index.html'), 'utf-8');
  const jsonLdBlocks = getJsonLd(indexHtml);
  assert.ok(jsonLdBlocks.length > 0, 'index.html must contain JSON-LD');
  const graph = jsonLdBlocks[0]['@graph'] || jsonLdBlocks;
  const orgNode = graph.find((node) => node['@type'] === 'Organization');
  assert.ok(orgNode, 'Organization node must exist');
  assert.strictEqual(orgNode.name, 'SGOU Academic Database');
  assert.ok(Array.isArray(orgNode.sameAs) && orgNode.sameAs.length > 0);
  const websiteNode = graph.find((node) => node['@type'] === 'WebSite');
  assert.ok(websiteNode, 'WebSite node must exist');
  assert.strictEqual(websiteNode.publisher['@id'], 'https://sgou-slm-database.vercel.app/#organization');
});

test('Zero-Emoji Compliance and Build-Injected Service Worker', () => {
  const swContent = fs.readFileSync(path.join(ROOT_DIR, 'sw.js'), 'utf-8');
  assert.ok(swContent.includes('__SGOU_APP_VERSION__'), 'sw.js must use build-injected version token');
  assert.ok(swContent.includes('sgou-offline-docs'), 'sw.js must preserve offline PDF cache bucket');

  const manifest = JSON.parse(fs.readFileSync(path.join(ROOT_DIR, 'data', 'manifest.json'), 'utf-8'));
  const distSwPath = path.join(ROOT_DIR, 'dist', 'sw.js');
  if (fs.existsSync(distSwPath)) {
    const distSw = fs.readFileSync(distSwPath, 'utf-8');
    assert.ok(distSw.includes(manifest.version), 'dist/sw.js must contain manifest version');
  }

  const emojiRegex = /[\u{1F300}-\u{1F9FF}]|[\u{2600}-\u{26FF}]|[\u{2700}-\u{27BF}]/u;
  for (const file of [path.join(ROOT_DIR, 'index.html'), path.join(ROOT_DIR, 'sw.js')]) {
    const content = fs.readFileSync(file, 'utf-8');
    assert.ok(!emojiRegex.test(content), `${path.basename(file)} must contain zero emojis`);
  }
});
