import { defineConfig, type Plugin } from 'vite';
import fs from 'node:fs';
import path from 'node:path';

const STATIC_DIRS = ['data', 'assets', 'pdfjs', 'sitemaps', 'admin'];
const STATIC_FILES = [
  'manifest.json',
  'robots.txt',
  'sitemap.xml',
  'opensearch.xml',
  'llms.txt',
  'llms-full.txt',
  '4a8f9c1d2e3b4a5f60718293a4b5c6d7.txt',
  'js/config.js',
  'js/qrcode.min.js'
];

function readBuildVersion(rootDir: string): string {
  try {
    const raw = fs.readFileSync(path.join(rootDir, 'data', 'manifest.json'), 'utf8');
    const parsed = JSON.parse(raw) as { version?: string };
    if (parsed.version) return parsed.version;
  } catch {
    // fallback if manifest not generated yet
  }
  return 'v2026.11.30.1';
}

function copyDirRecursive(src: string, dest: string): void {
  if (!fs.existsSync(src)) return;
  fs.mkdirSync(dest, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    if (entry.name === 'telemetry.db' || entry.name === '.wrangler') continue;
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
        const swContent = fs.readFileSync(swSrc, 'utf8').replace(/__SGOU_APP_VERSION__/g, version);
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
