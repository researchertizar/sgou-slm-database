// Vite config: Preact automatic JSX, static asset copying, and recursive SW precache hashing.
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
    // fallback below
  }
  return 'v3.2.6';
}

function copyDirRecursive(src: string, dest: string): void {
  if (!fs.existsSync(src)) return;
  fs.mkdirSync(dest, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    if (SKIP_FILES.has(entry.name)) continue;
    const s = path.join(src, entry.name);
    const d = path.join(dest, entry.name);
    if (entry.isDirectory()) copyDirRecursive(s, d);
    else fs.copyFileSync(s, d);
  }
}

function collectRecursive(dir: string, webPrefix: string, out: Set<string>, hash: crypto.Hash): void {
  if (!fs.existsSync(dir)) return;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    const web = `${webPrefix}/${entry.name}`;
    if (entry.isDirectory()) {
      // Recurse into assets/assignments (skip duplicating icons/images handled explicitly in SHELL)
      if (webPrefix === '/assets' && entry.name === 'assignments') {
        collectRecursive(full, web, out, hash);
      }
      continue;
    }
    if (entry.isFile()) {
      if (webPrefix === '/assets' && /^manifest-.*\.json$/.test(entry.name)) {
        fs.unlinkSync(full);
        continue;
      }
      out.add(web);
      hash.update(fs.readFileSync(full));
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
        collectRecursive(path.join(targetRoot, 'assets'), '/assets', buildAssets, hash);

        const adminDir = path.join(targetRoot, 'admin');
        if (fs.existsSync(adminDir)) {
          for (const entry of fs.readdirSync(adminDir, { withFileTypes: true })) {
            if (entry.isFile() && entry.name === 'dashboard.html') {
              const p = path.join(adminDir, entry.name);
              fs.writeFileSync(p, fs.readFileSync(p, 'utf8').replace(/\?v=2026\d+_\d+/g, `?v=${version}`), 'utf8');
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
        if (fs.existsSync(distManifestPath)) hash.update(fs.readFileSync(distManifestPath));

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
    resolve: {
      alias: {
        react: 'preact/compat',
        'react-dom': 'preact/compat',
        'react/jsx-runtime': 'preact/compat/jsx-runtime',
        'react/jsx-dev-runtime': 'preact/compat/jsx-dev-runtime'
      }
    },
    esbuild: {
      jsx: 'automatic',
      jsxImportSource: 'preact'
    },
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
