import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, '..');
const DIST = join(ROOT, 'dist');

function assertHtmlAssetIntegrity(baseDir, htmlRelPath) {
  const htmlPath = join(baseDir, htmlRelPath);
  assert.equal(existsSync(htmlPath), true, `Missing HTML file: ${htmlPath}`);
  const html = readFileSync(htmlPath, 'utf8');

  // Strict CSP: no inline event handlers and no inline <script> body
  assert.equal(/\son[a-z]+\s*=/i.test(html), false, `Inline event handler found in ${htmlRelPath}`);
  const inlineScripts = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)];
  for (const [, attrs, body] of inlineScripts) {
    assert.match(attrs, /\bsrc\s*=/i, `Inline script without src in ${htmlRelPath}`);
    assert.equal(body.trim(), '', `Inline script body must be empty in ${htmlRelPath}`);
  }

  const assetRefs = [...html.matchAll(/\b(?:src|href)\s*=\s*["']([^"']+)["']/gi)].map((m) => m[1]);
  for (const ref of assetRefs) {
    if (ref.startsWith('http://') || ref.startsWith('https://')) continue;
    const resolved = resolve(dirname(htmlPath), ref);
    assert.equal(existsSync(resolved), true, `Missing asset referenced by ${htmlRelPath}: ${ref} -> ${resolved}`);
  }
}

test('Chromium MV3 dist bundle is complete and valid', () => {
  const crDir = join(DIST, 'chromium');
  const manifestPath = join(crDir, 'manifest.json');
  assert.equal(existsSync(manifestPath), true, 'dist/chromium/manifest.json missing');

  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
  assert.equal(manifest.manifest_version, 3);
  assert.ok(manifest.permissions.includes('offscreen'));
  assert.ok(manifest.permissions.includes('alarms'));
  assert.ok(manifest.permissions.includes('notifications'));
  assert.ok(manifest.permissions.includes('storage'));
  assert.equal(manifest.background.type, 'module');
  assert.equal(existsSync(join(crDir, manifest.background.service_worker)), true);
  assert.equal(existsSync(join(crDir, manifest.action.default_popup)), true);
  assert.equal(existsSync(join(crDir, 'vendor', 'hls.min.js')), true);
  assert.equal(existsSync(join(crDir, 'firefox')), false, 'firefox directory should not exist in chromium dist');

  for (const iconPath of Object.values(manifest.icons)) {
    assert.equal(existsSync(join(crDir, iconPath)), true, `Missing Chromium icon: ${iconPath}`);
  }

  assertHtmlAssetIntegrity(crDir, manifest.action.default_popup);
  assertHtmlAssetIntegrity(crDir, 'offscreen/offscreen.html');

  const zipPath = join(DIST, 'ebs-radio-chromium.zip');
  assert.equal(existsSync(zipPath), true, 'ebs-radio-chromium.zip missing');
  assert.ok(statSync(zipPath).size > 100_000);
});

test('Firefox MV2 dist bundle is complete and valid', () => {
  const ffDir = join(DIST, 'firefox');
  const manifestPath = join(ffDir, 'manifest.json');
  assert.equal(existsSync(manifestPath), true, 'dist/firefox/manifest.json missing');

  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
  assert.equal(manifest.manifest_version, 2);
  assert.equal(manifest.background.persistent, true);
  assert.ok(manifest.browser_specific_settings?.gecko?.id);
  assert.equal(existsSync(join(ffDir, manifest.background.page)), true);
  assert.equal(existsSync(join(ffDir, manifest.browser_action.default_popup)), true);
  assert.equal(existsSync(join(ffDir, 'vendor', 'hls.min.js')), true);
  assert.equal(existsSync(join(ffDir, 'offscreen')), false, 'offscreen directory should not exist in firefox dist');

  for (const iconPath of Object.values(manifest.icons)) {
    assert.equal(existsSync(join(ffDir, iconPath)), true, `Missing Firefox icon: ${iconPath}`);
  }

  assertHtmlAssetIntegrity(ffDir, manifest.browser_action.default_popup);
  assertHtmlAssetIntegrity(ffDir, manifest.background.page);

  const xpiPath = join(DIST, 'ebs-radio-firefox.xpi');
  assert.equal(existsSync(xpiPath), true, 'ebs-radio-firefox.xpi missing');
  assert.ok(statSync(xpiPath).size > 100_000);
});
