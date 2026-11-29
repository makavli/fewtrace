// English and French: the same keys, the same blanks, every key the page and the script ask for, nothing left in
// English on the French side but words both languages share.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { DIFFICULTIES } from '../tools/catalogue.mjs';

const text = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const en = JSON.parse(text('src/i18n/en.json'));
const fr = JSON.parse(text('src/i18n/fr.json'));
const blanks = (s) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

test('both languages hold the same keys, each a non-empty string with the same blanks', () => {
  assert.deepEqual(Object.keys(fr).sort(), Object.keys(en).sort());
  for (const [k, v] of Object.entries(en)) {
    assert.ok(typeof v === 'string' && v.trim() && typeof fr[k] === 'string' && fr[k].trim(), k);
    assert.deepEqual(blanks(fr[k]), blanks(v), `${k}: the blanks differ`);
  }
});

test('every key the page and the script name exists', () => {
  const page = text('src/page.html');
  const app = text('src/app.js');
  const used = new Set([
    ...[...page.matchAll(/data-t[pl]?="([^"]+)"/g)].map((m) => m[1]),
    ...[...page.matchAll(/\{\{([\w.]+)\}\}/g)].map((m) => m[1]),
    ...[...app.matchAll(/\b(?:t|setKey)\((?:[^,()]+,\s*)?'([\w.]+)'/g)].map((m) => m[1]),
    ...[...app.matchAll(/'([a-z]+\.[\w.]+)'/g)].map((m) => m[1]).filter((k) => /^(status|letters|delete|svc|list|data|nav|lang)\./.test(k)),
    ...DIFFICULTIES.map((d) => `difficulty.${d}`),
    ...['erase', 'lock', 'keep'].map((d) => `decision.${d}`),
    ...['todo', 'requested', 'done', 'refused'].map((s) => `state.${s}`),
    ...['erasure', 'access', 'objection', 'reminder'].map((k) => `kind.${k}`),
  ]);
  assert.ok(used.size > 100, `${used.size} keys`);
  for (const k of used) assert.ok(Object.hasOwn(en, k), `"${k}" is used but not in en.json`);
  const unused = Object.keys(en).filter((k) => !used.has(k));
  assert.deepEqual(unused, [], 'keys nobody uses');
});

test('the French side is French: only shared words are the same in both', () => {
  const same = Object.keys(en).filter((k) => en[k] === fr[k]).sort();
  assert.deepEqual(same, ['difficulty.impossible', 'letters.service.label', 'list.note.label', 'nav.label']);
});
