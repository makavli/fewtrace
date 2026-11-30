// Wall 5, honest help: every guide item links an official https page it was read from, carries the day it was
// checked, and says it in English and French. The check is first shown planted faults, so it cannot pass by not looking.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { problems, stale } from '../tools/guides.mjs';

const real = JSON.parse(readFileSync(new URL('../data/guides.json', import.meta.url), 'utf8'));
const item = (over = {}) => ({ id: 'acme.ads', en: 'Turn off personalised ads.', fr: 'Désactivez les publicités personnalisées.', source: 'https://help.acme.example/ads', checked: '2026-11-29', ...over });
const guides = (items, more = {}) => ({ checkups: [{ id: 'acme', en: 'Acme', fr: 'Acme', items }], search: [{ id: 'web', en: 'Search engines', fr: 'Moteurs de recherche', items: [item({ id: 'web.one' })] }], inflow: [{ id: 'mail', en: 'Mail', fr: 'Courrier', items: [item({ id: 'mail.one' })] }], ...more });

test('a sound guide passes', () => {
  assert.deepEqual(problems(guides([item(), item({ id: 'acme.apps', url: 'https://acme.example/settings/apps' })])), []);
});

test('an item without an https source, a real checked day or both languages is refused, with its id', () => {
  assert.deepEqual(problems(guides([
    item({ id: 'a.nosource', source: undefined }),
    item({ id: 'a.http', source: 'http://help.acme.example/ads' }),
    item({ id: 'a.js', url: 'javascript:alert(1)' }),
    item({ id: 'a.nodate', checked: undefined }),
    item({ id: 'a.baddate', checked: '2026-02-30' }),
    item({ id: 'a.future', checked: '2999-01-01' }),
    item({ id: 'a.nofr', fr: ' ' }),
    item({ id: 'a.same', fr: 'Turn off personalised ads.' }),
    item({ id: '' }),
  ])), [
    'a.nosource: source is not an https link',
    'a.http: source is not an https link',
    'a.js: url is not an https link',
    'a.nodate: checked is not a past day (YYYY-MM-DD)',
    'a.baddate: checked is not a past day (YYYY-MM-DD)',
    'a.future: checked is not a past day (YYYY-MM-DD)',
    'a.nofr: fr is empty',
    'a.same: fr is the English text',
    'acme: an item has no usable id',
  ]);
});

test('the three views, named groups and unique ids are required', () => {
  assert.deepEqual(problems({ checkups: [] }), ['checkups: no group', 'search: no group', 'inflow: no group']);
  assert.deepEqual(problems(guides([item(), item()])), ['acme.ads: id used twice']);
  assert.deepEqual(problems(guides([], { search: [{ id: 'web', en: '', fr: 'Web', items: [] }] })), ['acme: no item', 'web: en is empty', 'web: no item']);
});

test('a guide is stale when it was checked more than six months ago, short months counted to their last day', () => {
  const g = guides([item({ checked: '2026-05-29' }), item({ id: 'acme.old', checked: '2026-05-28' })]);
  assert.deepEqual(stale(g, '2026-11-29'), ['acme.old']);
  assert.deepEqual(stale(guides([item({ checked: '2026-02-28' }), item({ id: 'acme.old', checked: '2026-02-27' })]), '2026-08-31'), ['acme.old']);
});

test('the guides that ship are sound', () => {
  assert.deepEqual(problems(real), []);
  const n = ['checkups', 'search', 'inflow'].map((v) => real[v].flatMap((g) => g.items).length);
  assert.ok(n[0] >= 40 && n[1] >= 10 && n[2] >= 10, `items per view: ${n.join(', ')}`);
});

test('the link checker marks a missing page, a bot check or an empty page for a reading by hand', async () => {
  const { doubtful } = await import('../tools/links.mjs');
  assert.equal(doubtful('Manage your ad settings - Google Account Help', 'Turn ad personalisation on or off ...'), false);
  assert.equal(doubtful('Page not found', 'Sorry'), true);
  assert.equal(doubtful('Just a moment...', 'Checking your browser'), true);
  assert.equal(doubtful('Help', '   '), true);
});
