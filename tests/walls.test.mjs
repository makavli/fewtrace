// The walls of PRODUCT.md, read from the built page and the sources. Each detector is first shown a planted
// violation, so a wall that stopped looking fails here instead of passing quietly.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from '../tools/build.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const text = (p) => readFileSync(join(root, p), 'utf8');
const index = text('index.html');
const sha = (s) => createHash('sha256').update(s, 'utf8').digest('base64');
const src = readdirSync(join(root, 'src'), { recursive: true }).map((f) => `src/${String(f).split('\\').join('/')}`).filter((f) => /\.(js|css|json)$/.test(f));

// Wall 1, no network: the names of every way a page can reach a server on its own.
const NETWORK = /\bfetch\s*\(|XMLHttpRequest|WebSocket|EventSource|sendBeacon|WebTransport|RTCPeerConnection|importScripts|\bimport\s*\(|\bnew\s+(Shared)?Worker\b|\.src\s*=|setAttribute\(\s*['"](src|href|action|ping|srcset)|createElement\(\s*['"](script|iframe|img|link|object|embed|form|audio|video|source)|\bopen\(\s*['"]?https?:|location\s*=|location\.(href|assign|replace)/g;
// A style that loads something: a url() that is not the page's own data, or an @import.
const STYLE_LOAD = /url\(\s*(?!['"]?data:)|@import/g;
const networkIn = (code) => [...code.matchAll(NETWORK)].map((m) => m[0]);

test('the detectors see what they are for', () => {
  assert.deepEqual(networkIn("x(); fetch('https://a.example'); new WebSocket(u); navigator.sendBeacon(u); img.src = u; import('https://e.example/m.js');"), ["fetch(", 'WebSocket', 'sendBeacon', '.src =', 'import(']);
  assert.deepEqual(networkIn("document.createElement('script'); location.href = u; window.open('https://e.example')"), ["createElement('script", 'location.href', "open('https:"]);
  assert.deepEqual([...'a { background: url(https://e.example/x.png) } @import "x.css";'.matchAll(STYLE_LOAD)].length, 2);
  assert.deepEqual(secretFields('<label>Recovery code <input name="r"></label><input type="password"><input autocomplete="cc-number"><input placeholder="Mot de passe">').length, 4);
  assert.deepEqual(secretFields('<label>Service <input name="service"></label><input name="login" placeholder="Your sign-in: a mail or a user name">'), []);
});

test('wall 1: the page carries the whole security policy, with the hash of its one script and its one style', () => {
  const styles = [...index.matchAll(/<style>([\s\S]*?)<\/style>/g)];
  const scripts = [...index.matchAll(/<script>([\s\S]*?)<\/script>/g)];
  assert.equal(styles.length, 1);
  assert.equal(scripts.length, 1);
  assert.equal(index.split('<script').length, 2, 'a second script tag');
  const policies = [...index.matchAll(/http-equiv="Content-Security-Policy" content="([^"]+)"/g)];
  assert.equal(policies.length, 1);
  assert.equal(policies[0][1], [
    "default-src 'none'",
    `script-src 'sha256-${sha(scripts[0][1])}'`,
    `style-src 'sha256-${sha(styles[0][1])}'`,
    "img-src 'self'",
    "manifest-src 'self'",
    "worker-src 'self'",
    "base-uri 'none'",
    "form-action 'none'",
    "require-trusted-types-for 'script'",
    'trusted-types fewtrace',
  ].join('; '));
  assert.ok(index.indexOf('Content-Security-Policy') < index.indexOf('<style>'), 'the policy comes before anything it governs');
});

test('wall 1: no source holds a network call or loads an asset from elsewhere', () => {
  assert.ok(src.includes('src/app.js') && src.includes('src/style.css'), src.join(', '));
  for (const f of src.filter((f) => f !== 'src/sw.js')) {
    // One link element is allowed: the app's own manifest, which the policy's manifest-src 'self' also holds.
    const body = text(f).replace("const link = document.createElement('link');\n    link.rel = 'manifest';\n    link.href = 'manifest.webmanifest';", '');
    assert.deepEqual(networkIn(body), [], `${f} reaches the network`);
    assert.deepEqual([...body.matchAll(STYLE_LOAD)].map((m) => m[0]), [], `${f} loads a style asset`);
  }
  // The worker fetches only what the page asks of its own origin: the one request it was handed.
  const sw = text('src/sw.js');
  assert.deepEqual(networkIn(sw).sort(), ['fetch(', 'fetch('], 'the worker gained a network call');
  assert.match(sw, /fetch\(req\)[\s\S]*fetch\(req\)/);
  assert.ok(sw.indexOf("url.origin !== scope.origin) return") < sw.indexOf('fetch(req)'), 'the worker answers its own origin only');
});

test('wall 1: the page names no file but its own, and links out only in plain https or mail links', () => {
  const markup = index.replace(/<(style|script)>[\s\S]*?<\/\1>/g, '');
  const tags = [...markup.matchAll(/<[a-z][^>]*>/gi)].map((m) => m[0]);
  const ids = [...markup.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]);
  assert.equal(new Set(ids).size, ids.length, 'two elements share an id');
  assert.ok(tags.length > 50, `${tags.length} tags`);
  for (const tag of tags) {
    assert.doesNotMatch(tag, /\s(style|on[a-z]+)\s*=/i, `an inline style or handler: ${tag}`);
    const m = /^<(\w+)[^>]*?\s(src|href|srcset|action|poster|data)\s*=\s*(["']?)([^"'\s>]*)\3/i.exec(tag);
    if (!m) continue;
    const [, name, attr, , url] = m;
    if (url.startsWith('#')) assert.ok(ids.includes(url.slice(1)), `a link to a missing #${url.slice(1)}`);
    else if (name === 'a') {
      assert.match(url, /^https:\/\//, `a link to ${url}`);
      assert.match(tag, /target="_blank"/, tag);
      assert.match(tag, /rel="noopener noreferrer"/, tag);
      assert.match(tag, /referrerpolicy="no-referrer"/, tag);
    } else assert.ok(!/^[a-z]+:|^\/\//i.test(url) && existsSync(join(root, url)), `<${name} ${attr}="${url}"> is not a file of the app`);
  }
});

// Wall 3, no secrets: no field of a kind, a name, a label or a hint that asks for a password, a code, a card or an ID.
const SECRET = /pass(word|phrase|e)?\b|passwd|pwd|mot de passe|secret|recovery|r[ée]cup[ée]ration|one-time|otp\b|2fa|token|\bpin\b|card|carte|cvv|cvc|iban|bic\b|ssn\b|social security|s[ée]curit[ée] sociale|passport|passeport|id number|identity|identit[ée]|cc-|current-password|new-password|one-time-code/i;
function secretFields(html) {
  const out = [];
  for (const m of html.matchAll(/<label\b[^>]*>([\s\S]*?)<\/label>|<(input|textarea|select)\b[^>]*>/gi)) {
    const [whole, label] = m;
    if (/type\s*=\s*["']?password/i.test(whole)) out.push(whole);
    else if (label !== undefined ? SECRET.test(label.replace(/<[^>]*>/g, ' ')) : SECRET.test((whole.match(/\s(name|id|placeholder|autocomplete|aria-label|data-t)\s*=\s*"[^"]*"/gi) ?? []).join(' '))) out.push(whole);
  }
  return out;
}

test('wall 3: no field asks for a password, a code, a card or an ID number, in either language', () => {
  assert.deepEqual(secretFields(index), []);
  for (const lang of ['en', 'fr']) {
    const strings = JSON.parse(text(`src/i18n/${lang}.json`));
    const fieldWords = Object.entries(strings).filter(([k]) => /\.(label|hint|placeholder)$/.test(k));
    assert.ok(fieldWords.length > 3, `${lang}: ${fieldWords.length} field strings`);
    for (const [k, v] of fieldWords) assert.doesNotMatch(v, SECRET, `${lang}.json ${k}`);
  }
  assert.doesNotMatch(text('src/app.js'), /['"]password['"]|type\s*=\s*['"]?password/i);
});

// Wall 4, the user's data stays on the device: one storage, no cookie, no other database.
test('wall 4: the app keeps the user\'s list in localStorage only', () => {
  const app = text('src/app.js');
  assert.match(app, /localStorage/);
  assert.doesNotMatch(app, /document\.cookie|indexedDB|sessionStorage|navigator\.storage\.persist|BroadcastChannel|postMessage/);
});

test('index.html and sw.js are what the sources build', () => {
  const out = build();
  assert.equal(index, out['index.html'], 'index.html is stale: run npm run build');
  assert.equal(text('sw.js'), out['sw.js'], 'sw.js is stale: run npm run build');
});
