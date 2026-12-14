#!/usr/bin/env node

import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, rmSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const ROOT = resolve(__dirname, '..');
const DIST_DIR = join(ROOT, 'dist');
const HLS_SRC = join(ROOT, 'node_modules', 'hls.js', 'dist', 'hls.min.js');

const TARGETS = [
  {
    name: 'chromium',
    manifestFile: 'manifest.chromium.json',
    excludeDirs: new Set(['firefox']),
    archiveName: 'ebs-radio-chromium.zip',
  },
  {
    name: 'firefox',
    manifestFile: 'manifest.firefox.json',
    excludeDirs: new Set(['offscreen']),
    archiveName: 'ebs-radio-firefox.xpi',
  },
];

function buildTarget(target) {
  const outDir = join(DIST_DIR, target.name);
  rmSync(outDir, { recursive: true, force: true });
  mkdirSync(outDir, { recursive: true });

  cpSync(join(ROOT, 'src'), outDir, {
    recursive: true,
    filter: (srcPath) => {
      const rel = srcPath.slice(join(ROOT, 'src').length).replace(/^\/+/, '');
      if (!rel) return true;
      const topDir = rel.split('/')[0];
      return !target.excludeDirs.has(topDir);
    },
  });

  cpSync(join(ROOT, 'icons'), join(outDir, 'icons'), { recursive: true });

  const vendorDir = join(outDir, 'vendor');
  mkdirSync(vendorDir, { recursive: true });
  cpSync(HLS_SRC, join(vendorDir, 'hls.min.js'));

  cpSync(
    join(ROOT, 'manifests', target.manifestFile),
    join(outDir, 'manifest.json'),
  );

  console.log(`Built ${target.name} -> ${outDir}`);
  return outDir;
}

function packageTarget(target, outDir) {
  const archivePath = join(DIST_DIR, target.archiveName);
  rmSync(archivePath, { force: true });
  execFileSync('zip', ['-rq', archivePath, '.'], { cwd: outDir });
  console.log(`Packaged ${target.name} -> ${archivePath}`);
}

function main() {
  if (!existsSync(HLS_SRC)) {
    throw new Error(`Missing ${HLS_SRC}. Run "npm install" first.`);
  }

  const shouldZip = process.argv.includes('--zip');
  mkdirSync(DIST_DIR, { recursive: true });

  for (const target of TARGETS) {
    const outDir = buildTarget(target);
    if (shouldZip) {
      packageTarget(target, outDir);
    }
  }
}

main();
