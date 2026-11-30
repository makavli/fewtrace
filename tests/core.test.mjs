// src/core.js, the app's pure logic, run in Node: the letters, the mail link, the overdue rule and the import check.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

// The page inlines src/core.js as a plain script: run it the same way, in this realm so deepEqual compares like with like.
const code = readFileSync(new URL('../src/core.js', import.meta.url), 'utf8');
const { letter, mailto, overdue, readImport, readChecks, KINDS } = new Function(`${code}\nreturn { letter, mailto, overdue, readImport, readChecks, KINDS };`)();

test('an erasure letter names the service and the login, cites its articles and asks for no ID', () => {
  const l = letter({ kind: 'erasure', lang: 'en', service: 'Acme Forum', login: 'old.handle' });
  assert.equal(l.subject, 'Erasure request: my Acme Forum account old.handle');
  for (const a of ['Article 17(1)', 'Article 19', 'Article 21(2)', 'Article 12(3)', 'Article 12(6)']) assert.ok(l.body.includes(a), a);
  assert.ok(l.body.includes('old.handle'));
  assert.ok(l.body.trimEnd().endsWith('old.handle'), 'signed with the login, never a name');
  assert.doesNotMatch(l.body, /[{}]|undefined/);
});

test('the French letters follow the CNIL models: articles 17.1, 19, 12.3 and the authority', () => {
  const l = letter({ kind: 'erasure', lang: 'fr', service: 'Acme', login: 'moi@exemple.fr' });
  assert.equal(l.subject, "Demande d'effacement : mon compte moi@exemple.fr chez Acme");
  for (const a of ['article 17.1', 'article 19', 'article 21.2', 'article 12.3', 'article 12.6', 'CNIL']) assert.ok(l.body.includes(a), a);
  assert.match(letter({ kind: 'access', lang: 'fr', service: 'Acme', login: 'x' }).body, /article 15 du RGPD/);
  assert.match(letter({ kind: 'objection', lang: 'fr', service: 'Acme', login: 'x' }).body, /article 21/);
});

test('every kind exists in both languages, and a reminder dates the first request', () => {
  assert.deepEqual([...KINDS], ['erasure', 'access', 'objection', 'reminder']);
  for (const lang of ['en', 'fr']) for (const kind of KINDS) assert.ok(letter({ kind, lang, service: 'S', login: 'L', date: '2026-10-02' }).body.length > 200, `${kind} ${lang}`);
  const en = letter({ kind: 'reminder', lang: 'en', service: 'Acme', login: 'me', date: '2026-10-02' });
  assert.match(en.body, /On 2 October 2026/);
  assert.match(en.body, /Article 12\(3\)/);
  assert.match(en.body, /Article 77/);
  assert.match(letter({ kind: 'reminder', lang: 'fr', service: 'Acme', login: 'me', date: '2026-10-02' }).body, /Le 2 octobre 2026/);
});

test('a letter needs a service and a login, and takes them on one line', () => {
  assert.equal(letter({ kind: 'erasure', lang: 'en', service: ' ', login: 'x' }), null);
  assert.equal(letter({ kind: 'erasure', lang: 'en', service: 'S', login: '' }), null);
  assert.equal(letter({ kind: 'reminder', lang: 'en', service: 'S', login: 'L' }), null, 'a reminder needs the first date');
  assert.equal(letter({ kind: 'nope', lang: 'en', service: 'S', login: 'L' }), null);
  assert.equal(letter({ kind: 'erasure', lang: 'en', service: 'Ac\nme\r\nBcc: x@y.example', login: 'a\tb' }).subject, 'Erasure request: my Ac me Bcc: x@y.example account a b');
});

test('the mail link carries the letter, line breaks as CRLF, and only a plain address', () => {
  assert.equal(mailto('privacy@x.example', 'S é', 'a\nb'), 'mailto:privacy@x.example?subject=S%20%C3%A9&body=a%0D%0Ab');
  assert.equal(mailto('x@y.example?bcc=z@w.example', 'S', 'b'), 'mailto:?subject=S&body=b');
  assert.equal(mailto('', 'S', 'b'), 'mailto:?subject=S&body=b');
});

test('a request is overdue once a calendar month has passed', () => {
  assert.equal(overdue('2026-10-02', '2026-11-01'), false);
  assert.equal(overdue('2026-10-02', '2026-11-02'), true);
  assert.equal(overdue('2026-01-31', '2026-02-28'), true, 'the month ends sooner than the day');
  assert.equal(overdue('', '2026-11-02'), false);
  assert.equal(overdue('not a date', '2026-11-02'), false);
});

test('an import keeps the entries it can trust and refuses the rest', () => {
  const ok = readImport(JSON.stringify({ app: 'fewtrace', version: 1, list: [
    { name: 'Acme', url: 'https://acme.example/delete', email: 'privacy@acme.example', decision: 'erase', state: 'requested', requested: '2026-10-02', note: 'sent from the old mailbox' },
    { name: 'Evil', url: 'javascript:alert(1)', email: 'x@y.example?bcc=z', decision: 'boom', state: 'done', requested: '2026-13-45', note: 7 },
  ] }));
  assert.deepEqual(ok, [
    { name: 'Acme', url: 'https://acme.example/delete', email: 'privacy@acme.example', decision: 'erase', state: 'requested', requested: '2026-10-02', note: 'sent from the old mailbox' },
    { name: 'Evil', url: '', email: '', decision: 'erase', state: 'done', requested: '', note: '' },
  ]);
  assert.throws(() => readImport('{"app":"other","list":[]}'), /not a Fewtrace export/);
  assert.throws(() => readImport('not json'), /not a Fewtrace export/);
  assert.throws(() => readImport(JSON.stringify({ app: 'fewtrace', version: 1, list: Array.from({ length: 5001 }, (_, i) => ({ name: `s${i}` })) })), /too many/);
  const rlo = String.fromCodePoint(0x202e);
  assert.equal(readImport(JSON.stringify({ app: 'fewtrace', version: 1, list: [{ name: `A${rlo}B`, note: 'x'.repeat(3000) }] }))[0].name, 'AB');
  assert.equal(readImport(JSON.stringify({ app: 'fewtrace', version: 1, list: [{ name: 'A', note: 'x'.repeat(3000) }] }))[0].note.length, 2000);
  assert.deepEqual(readImport(JSON.stringify({ app: 'fewtrace', version: 1, list: [{ name: '' }, { name: 'B' }, { name: 'b' }] })).map((e) => e.name), ['B'], 'no empty name, no second entry of a name');
});

test('an import refuses a newer export, and a web address that carries a login', () => {
  for (const version of [2, '2']) assert.throws(() => readImport(JSON.stringify({ app: 'fewtrace', version, list: [] })), (e) => e.newer === true, `version ${version}`);
  assert.equal(readImport(JSON.stringify({ app: 'fewtrace', list: [{ name: 'A' }] })).length, 1, 'an export with no version is read');
  for (const url of ['https://me:pw@acme.example/', 'https://acme.example@evil.example/']) {
    assert.equal(readImport(JSON.stringify({ app: 'fewtrace', version: 1, list: [{ name: 'A', url }] }))[0].url, '', url);
  }
});

test('the ticks of an export come back as guide ids with their day, and nothing else', () => {
  const checks = { 'google.find': '2026-11-01', 'Bad Id': '2026-11-01', 'x.y': 'yesterday', ['__proto__']: '2026-11-01', 'ok-2': '2026-02-30', 'inflow.alias': 7 };
  assert.deepEqual(readChecks(JSON.stringify({ app: 'fewtrace', version: 1, list: [], checks })), { 'google.find': '2026-11-01' });
  assert.deepEqual(readChecks(JSON.stringify({ app: 'fewtrace', version: 1, list: [] })), {}, 'an export from 0.2 has none');
  assert.deepEqual(readChecks(JSON.stringify({ app: 'fewtrace', version: 1, list: [], checks: ['google.find'] })), {});
  assert.deepEqual(readChecks('not json'), {});
});
