// Vite config and static-bundle plugin: copies public files and injects hashed asset/version metadata into sw.js.
import { defineConfig, type Plugin } from 'vite';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const STATIC_DIRS = ['data', 'assets', 'pdfjs', 'sitemaps', 'admin'];
const SKIP_FILES = new Set(['telemetry.db', '.wrangler', 'pyq_audit_report.json']);
const STATIC_FILES = [
  'manifest.json',
  '404.html',
  '503.html',
  'offline.html',
  'robots.txt',
  'sitemap.xml',
  'opensearch.xml',
  'llms.txt',
  'llms-full.txt',
  '4a8f9c1d2e3b4a5f60718293a4b5c6d7.txt',
  'js/config.js',
  'js/qrcode.min.js',
  'js/theme-init.js'
];

function readBuildVersion(rootDir: string): string {
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(rootDir, 'package.json'), 'utf8')) as { version?: string };
    if (pkg.version) return pkg.version.startsWith('v') ? pkg.version : `v${pkg.version}`;
  } catch {
    // fallback to data/manifest.json
  }
  try {
    const raw = fs.readFileSync(path.join(rootDir, 'data', 'manifest.json'), 'utf8');
    const parsed = JSON.parse(raw) as { version?: string };
    if (parsed.version) return parsed.version;
  } catch {
    // fallback
  }
  return 'v2.0.2';
}

function copyDirRecursive(src: string, dest: string): void {
  if (!fs.existsSync(src)) return;
  fs.mkdirSync(dest, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    if (SKIP_FILES.has(entry.name)) continue;
    const s = path.join(src, entry.name);
    const d = path.join(dest, entry.name);
    if (entry.isDirectory()) {
      copyDirRecursive(s, d);
    } else {
      fs.copyFileSync(s, d);
    }
  }
}

function sgouStaticBundlePlugin(version: string): Plugin {
  let rootDir = process.cwd();
  let outDir = 'dist';
  return {
    name: 'sgou-static-bundle',
    configResolved(config) {
      rootDir = config.root;
      outDir = config.build.outDir;
    },
    closeBundle() {
      const targetRoot = path.resolve(rootDir, outDir);
      for (const dir of STATIC_DIRS) {
        copyDirRecursive(path.join(rootDir, dir), path.join(targetRoot, dir));
      }
      for (const file of STATIC_FILES) {
        const srcFile = path.join(rootDir, file);
        if (fs.existsSync(srcFile)) {
          const dstFile = path.join(targetRoot, file);
          fs.mkdirSync(path.dirname(dstFile), { recursive: true });
          fs.copyFileSync(srcFile, dstFile);
        }
      }
      const swSrc = path.join(rootDir, 'sw.js');
      if (fs.existsSync(swSrc)) {
        const buildAssets = new Set<string>();
        const hash = crypto.createHash('sha256');
        const distAssetsDir = path.join(targetRoot, 'assets');
        if (fs.existsSync(distAssetsDir)) {
          for (const entry of fs.readdirSync(distAssetsDir, { withFileTypes: true })) {
            if (entry.isFile() && /^manifest-.*\.json$/.test(entry.name)) {
              fs.unlinkSync(path.join(distAssetsDir, entry.name));
              continue;
            }
            if (entry.isFile()) {
              buildAssets.add(`/assets/${entry.name}`);
              hash.update(fs.readFileSync(path.join(distAssetsDir, entry.name)));
            }
          }
        }
        const adminDir = path.join(targetRoot, 'admin');
        if (fs.existsSync(adminDir)) {
          for (const entry of fs.readdirSync(adminDir, { withFileTypes: true })) {
            if (entry.isFile() && entry.name === 'dashboard.html') {
              const p = path.join(adminDir, entry.name);
              const updatedDash = fs.readFileSync(p, 'utf8').replace(/\?v=2026\d+_\d+/g, `?v=${version}`);
              fs.writeFileSync(p, updatedDash, 'utf8');
            }
            if (entry.isFile()) hash.update(fs.readFileSync(path.join(adminDir, entry.name)));
          }
        }
        const distHtmlPath = path.join(targetRoot, 'index.html');
        if (fs.existsSync(distHtmlPath)) {
          const distHtml = fs
            .readFileSync(distHtmlPath, 'utf8')
            .replace(/href="\/assets\/manifest-[^"]+\.json"/g, `href="/manifest.json?v=${version}"`);
          fs.writeFileSync(distHtmlPath, distHtml, 'utf8');
          hash.update(distHtml);
          for (const match of distHtml.matchAll(/(?:src|href)="(\/assets\/[^"?]+)"/g)) {
            if (match[1]) buildAssets.add(match[1]);
          }
        }
        const distManifestPath = path.join(targetRoot, 'manifest.json');
        if (fs.existsSync(distManifestPath)) {
          hash.update(fs.readFileSync(distManifestPath));
        }
        const swVersion = `${version}-${hash.digest('hex').slice(0, 8)}`;
        const swContent = fs
          .readFileSync(swSrc, 'utf8')
          .replace(/__SGOU_APP_VERSION__/g, swVersion)
          .replace(/__SGOU_BUILD_ASSETS__/g, JSON.stringify(Array.from(buildAssets)));
        fs.writeFileSync(path.join(targetRoot, 'sw.js'), swContent, 'utf8');
      }
    }
  };
}

export default defineConfig(({ command }) => {
  const rootDir = __dirname;
  const appVersion = readBuildVersion(rootDir);

  return {
    root: rootDir,
    publicDir: false,
    define: {
      __APP_VERSION__: JSON.stringify(appVersion)
    },
    build: {
      outDir: 'dist',
      emptyOutDir: true,
      target: 'es2022',
      sourcemap: false,
      minify: 'esbuild'
    },
    server: {
      port: 3030,
      strictPort: false
    },
    plugins: command === 'build' ? [sgouStaticBundlePlugin(appVersion)] : []
  };
});
