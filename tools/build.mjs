#!/usr/bin/env node
// Builds the app from its sources:
//   index.html  src/page.html with the English strings filled in, one inline style (src/tokens.css, base.css,
//               style.css) and one inline script (the catalogue, the guides, the strings, src/core.js, src/app.js), under a
//               Content-Security-Policy that names their hashes and allows no request anywhere;
//   sw.js       the offline cache, versioned by the bytes it caches.
// With --check it writes nothing and fails when either file is stale.
//
//   node tools/build.mjs [--check]
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { problems } from './guides.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const read = (p) => readFileSync(join(root, p), 'utf8');

// What the offline cache holds, relative to the app's folder. sw.js itself is cached by the browser.
export const CACHED = ['./', 'index.html', 'manifest.webmanifest', 'icons/icon.svg', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/maskable-512.png'];
export const LANGS = ['en', 'fr'];

export const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
export const hash = (s) => createHash('sha256').update(s, 'utf8').digest('base64');
// JSON inside a script: no "</script>" or "<!--" can close or bend it.
const data = (v) => JSON.stringify(v).replace(/</g, '\\u003c');

export function policy(script, style) {
  return [
    "default-src 'none'",
    `script-src 'sha256-${hash(script)}'`,
    `style-src 'sha256-${hash(style)}'`,
    "img-src 'self'",
    "manifest-src 'self'",
    "worker-src 'self'",
    "base-uri 'none'",
    "form-action 'none'",
    "require-trusted-types-for 'script'",
    'trusted-types fewtrace', // the one policy app.js makes, for the worker's URL
  ].join('; ');
}

// The Hallmark stamp leads the inline style, as it leads src/style.css.
function styles() {
  const own = read('src/style.css');
  const head = /^(?:\s*\/\*[\s\S]*?\*\/)+\s*/.exec(own)?.[0] ?? '';
  return `${head}${read('src/tokens.css')}${read('src/base.css')}${own.slice(head.length)}`;
}

// Framed by another page, the app hides and stops before anything else runs: a frame could steer clicks onto Forget
// everything, and a meta policy cannot carry frame-ancestors.
const GUARD = "if (top !== self) { document.documentElement.hidden = true; throw new Error('Fewtrace runs in its own tab, not in a frame.'); }";

// The page: every {{key}} takes the English string (escaped), {{@csp}}, {{@style}} and {{@script}} their parts.
export function render({ page, strings, services, guides, fetched, version, core, app, style }) {
  const meta = { count: services.length, fetched, version };
  const script = `'use strict';\n${GUARD}\nconst SERVICES = ${data(services)};\nconst GUIDES = ${data(guides)};\nconst STRINGS = ${data(strings)};\nconst META = ${data(meta)};\n${core}\n${app}`;
  const vars = { count: services.length.toLocaleString('en'), fetched: new Date(`${fetched}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }), version };
  const parts = { csp: policy(script, style), style, script };
  return page.replace(/\{\{(@?)([\w.]+)\}\}/g, (_, raw, key) => {
    if (raw) {
      if (!Object.hasOwn(parts, key)) throw new Error(`src/page.html: no part called {{@${key}}}`);
      return key === 'csp' ? esc(parts[key]) : parts[key];
    }
    if (!Object.hasOwn(strings.en, key)) throw new Error(`src/page.html: {{${key}}} is not in src/i18n/en.json`);
    return esc(strings.en[key].replace(/\{(\w+)\}/g, (m, k) => (Object.hasOwn(vars, k) ? vars[k] : m)));
  });
}

// The service worker, with the list it caches and a version taken from those bytes: any change to the page, the
// manifest, an icon, the list or the worker itself makes a new cache, and the old one is dropped.
export function worker(index, src = read('src/sw.js')) {
  for (const p of ['__VERSION__', '__FILES__']) if (!src.includes(p)) throw new Error(`src/sw.js has no ${p} to fill`);
  const h = createHash('sha256').update(index).update(src).update(JSON.stringify(CACHED));
  for (const f of CACHED.filter((f) => f !== './' && f !== 'index.html')) h.update(readFileSync(join(root, f)));
  return src.replace('__VERSION__', h.digest('hex').slice(0, 12)).replace('__FILES__', JSON.stringify(CACHED));
}

export function build() {
  const { version } = JSON.parse(read('package.json'));
  const strings = Object.fromEntries(LANGS.map((l) => [l, JSON.parse(read(`src/i18n/${l}.json`))]));
  const { services, fetched } = JSON.parse(read('data/services.json'));
  const guides = JSON.parse(read('data/guides.json'));
  const bad = problems(guides);
  if (bad.length) throw new Error(`data/guides.json:\n${bad.join('\n')}`);
  const index = render({ page: read('src/page.html'), strings, services, guides, fetched, version, core: read('src/core.js'), app: read('src/app.js'), style: styles() });
  return { 'index.html': index, 'sw.js': worker(index) };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const out = build();
  if (process.argv.includes('--check')) {
    const stale = Object.entries(out).filter(([f, body]) => { try { return read(f) !== body; } catch { return true; } }).map(([f]) => f);
    if (stale.length) {
      console.error(`Stale: ${stale.join(', ')}. Run: npm run build`);
      process.exit(1);
    }
    console.log('index.html and sw.js are current.');
  } else {
    for (const [f, body] of Object.entries(out)) writeFileSync(join(root, f), body);
    console.log('Wrote index.html and sw.js.');
  }
}
