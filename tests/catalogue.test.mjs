// The catalogue: JustDeleteMe's open data, trimmed to what the app shows, and refused where it could harm a reader.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { trim } from '../tools/catalogue.mjs';

test('a service keeps the fields the app shows, in English and French, sorted by name', () => {
  const { services, dropped } = trim([
    { name: 'zeta', url: 'https://zeta.example/delete', difficulty: 'hard', notes: 'Write to them.', notes_de: 'Schreiben.', email: 'privacy@zeta.example', email_body: 'My full name is XXXXXX', domains: ['zeta.example'] },
    { name: 'Alpha', url: 'https://alpha.example/a', url_fr: 'https://alpha.example/fr/a', difficulty: 'easy', notes: 'Settings, then Delete.', notes_fr: 'Réglages, puis Supprimer.', domains: ['alpha.example'], meta: 'popular' },
  ]);
  assert.deepEqual(dropped, []);
  assert.deepEqual(services, [
    { name: 'Alpha', url: 'https://alpha.example/a', url_fr: 'https://alpha.example/fr/a', difficulty: 'easy', notes: 'Settings, then Delete.', notes_fr: 'Réglages, puis Supprimer.', domains: ['alpha.example'], popular: true },
    { name: 'zeta', url: 'https://zeta.example/delete', difficulty: 'hard', notes: 'Write to them.', email: 'privacy@zeta.example', domains: ['zeta.example'] },
  ]);
});

test('a link that is not a web page, an unknown difficulty or a name already taken drops the service, with the reason', () => {
  const { services, dropped } = trim([
    { name: 'Script', url: 'javascript:alert(1)', difficulty: 'easy', domains: [] },
    { name: 'Data', url: 'data:text/html,hi', difficulty: 'easy', domains: [] },
    { name: 'Odd', url: 'https://odd.example', difficulty: 'sometimes', domains: [] },
    { name: 'Old', url: 'http://old.example/delete', difficulty: 'medium', domains: ['old.example'] },
    { name: 'old', url: 'https://old.example/again', difficulty: 'medium', domains: [] },
  ]);
  assert.deepEqual(services.map((s) => s.url), ['http://old.example/delete']);
  assert.deepEqual(dropped, [
    'Script: its link is not an http(s) page',
    'Data: its link is not an http(s) page',
    'Odd: an unknown difficulty "sometimes"',
    'old: a second service of that name',
  ]);
});

test('a French link that is not a web page, or a mail that is not a mail, is left out and the rest kept', () => {
  const { services } = trim([{ name: 'A', url: 'https://a.example', url_fr: 'javascript:x', difficulty: 'easy', email: 'mailto:x@a.example?bcc=y@b.example', domains: [] }]);
  assert.deepEqual(services, [{ name: 'A', url: 'https://a.example', difficulty: 'easy', domains: [] }]);
});

test('characters the screen hides or reorders are removed from every text', () => {
  const rlo = String.fromCodePoint(0x202e);
  const zw = String.fromCodePoint(0x200b);
  const { services } = trim([{ name: `Ev${rlo}il`, url: 'https://e.example', difficulty: 'easy', notes: `a${zw}b\u0007c`, domains: [] }]);
  assert.equal(services[0].name, 'Evil');
  assert.equal(services[0].notes, 'abc');
});

test('the vendored catalogue is a refresh of the upstream data that the trim accepts whole', () => {
  const file = JSON.parse(readFileSync(new URL('../data/services.json', import.meta.url), 'utf8'));
  assert.match(file.source, /^https:\/\/github\.com\/jdm-contrib\/jdm\b/);
  assert.match(file.fetched, /^\d{4}-\d{2}-\d{2}$/);
  assert.ok(file.services.length > 2000, `${file.services.length} services`);
  assert.deepEqual(trim(file.services).services, file.services, 'the file holds only what the trim keeps');
});
