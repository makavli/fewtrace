// The app in a real browser, headless, with every request it makes recorded. Opened from disk it searches, builds a
// letter, shows the guides and keeps a tick, and switches language with no error. Served over http it caches itself, then, with the server gone, keeps
// a list, exports it to a file, forgets everything and imports the file back, and asks nothing of another origin.
// Skipped where no Chrome or Edge is installed, unless REQUIRE_BROWSER is set (CI sets it).
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { extname, join } from 'node:path';
import { afterEach, beforeEach, test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { CACHED } from '../tools/build.mjs';
import { findBrowser, launch } from '../tools/browser.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
if (!findBrowser() && process.env.REQUIRE_BROWSER) throw new Error('REQUIRE_BROWSER is set and no Chrome or Edge was found: set BROWSER_BIN');
const skip = findBrowser() ? false : 'no Chrome or Edge here (set BROWSER_BIN to one)';
const timeout = 120_000;
const fr = JSON.parse(readFileSync(join(root, 'src/i18n/fr.json'), 'utf8'));
const en = JSON.parse(readFileSync(join(root, 'src/i18n/en.json'), 'utf8'));

// A browser and a profile per test: nothing one test stores reaches the next.
let browser;
beforeEach(async () => { if (!skip) browser = await launch(); });
afterEach(async () => { await browser?.close(); });

async function until(page, expression, what) {
  for (let i = 0; i < 100; i++, await delay(50)) if (await page.evaluate(expression)) return;
  assert.fail(`timed out waiting for ${what}`);
}
const shown = (sel) => `[...document.querySelectorAll(${JSON.stringify(sel)})].filter((e) => !e.closest('[hidden]'))`;

test('opened from disk, it searches, builds a letter and switches language, with no error', { skip, timeout }, async () => {
  const page = await browser.page();
  assert.ok(await page.goto(pathToFileURL(join(root, 'index.html')).href), 'the page script never ran');
  assert.equal(await page.evaluate(`${shown('.view')}.map((v) => v.id).join()`), 'start', 'one view at a time, Start first');

  await page.click('a[href="#delete"]');
  await until(page, "!document.querySelector('#delete').hidden", 'the Delete view');
  const popular = await page.evaluate("document.querySelectorAll('#results > li').length");
  assert.ok(popular > 10 && popular <= 30, `${popular} popular services`);
  await page.click('#q');
  await page.type('github');
  await until(page, "document.querySelector('#results .svc-name')?.textContent === 'GitHub'", 'GitHub first');
  const link = await page.evaluate("(() => { const a = document.querySelector('#results a.out'); return [a.protocol, a.target, a.rel, a.referrerPolicy]; })()");
  assert.deepEqual(link, ['https:', '_blank', 'noopener noreferrer', 'no-referrer'], 'a service link is a plain outbound link');
  await page.type('zzqx');
  await until(page, "!document.querySelector('#none').hidden", 'the no-match state');

  await page.click('#custom'); // a name the catalogue does not hold goes into the list anyway
  await until(page, "document.querySelector('#list-n').textContent === '1'", 'the custom service in the list');
  await page.evaluate("location.hash = 'letters'; true");
  await until(page, "!document.querySelector('#letters').hidden", 'the Letters view');
  await page.evaluate("document.querySelector('#l-service').value = 'Acme'; document.querySelector('#l-service').dispatchEvent(new Event('input', { bubbles: true })); true");
  assert.equal(await page.evaluate("document.querySelector('#letter-ready').hidden"), true, 'no letter without a sign-in');
  await page.click('#l-login');
  await page.type('old.handle');
  await until(page, "document.querySelector('#letter-body').textContent.trimEnd().endsWith('old.handle')", 'the letter');
  assert.match(await page.evaluate("document.querySelector('#letter-mail').href"), /^mailto:\?subject=Erasure%20request/);

  // The guides: groups, a checked month on each, plain outbound links, and a tick this browser keeps.
  for (const v of ['checkups', 'search', 'inflow']) {
    await page.evaluate(`location.hash = '${v}'; true`);
    await until(page, `!document.querySelector('#${v}').hidden`, `the ${v} view`);
    assert.ok(await page.evaluate(`document.querySelectorAll('#${v} .guide').length`) >= 3, `groups in ${v}`);
  }
  assert.match(await page.evaluate("document.querySelector('#inflow .checked').textContent"), /^Checked [A-Z][a-z]+ \d{4}\. Menus move/);
  const out = await page.evaluate("[...document.querySelectorAll('.guide a')].filter((a) => !a.hidden).map((a) => [a.protocol, a.target, a.rel, a.referrerPolicy].join(' '))");
  assert.ok(out.length >= 60, `${out.length} guide links`);
  assert.deepEqual([...new Set(out)], ['https: _blank noopener noreferrer no-referrer'], 'a guide link is a plain https outbound link');
  await page.evaluate("location.hash = 'checkups'; true");
  await until(page, "!document.querySelector('#checkups').hidden", 'the Checkups view');
  await page.click('#checkups .check input');
  await until(page, "Object.keys(JSON.parse(localStorage.getItem('fewtrace.checks') || '{}')).length === 1", 'the tick in storage');

  await page.click('#lang');
  await until(page, "document.documentElement.lang === 'fr'", 'French');
  assert.equal(await page.evaluate("document.querySelector('#letters-h').textContent"), fr['letters.title']);
  assert.match(await page.evaluate("document.querySelector('#letter-subject').textContent"), /^Demande d'effacement/, 'the letter follows the page language until one is chosen');
  assert.equal(await page.evaluate("localStorage.getItem('fewtrace.lang')"), 'fr');
  assert.ok(await page.reload(), 'the page script never ran after a reload');
  assert.equal(await page.evaluate("document.querySelector('#start-h').textContent"), fr['start.title'], 'the language is kept');
  assert.equal(await page.evaluate("document.querySelector('#checkups .check input').checked"), true, 'the tick is kept');
  assert.match(await page.evaluate("document.querySelector('#checkups .checked').textContent"), /^Vérifié en [a-zéû]+ \d{4}\. Les menus changent/);
  assert.deepEqual(page.errors, []);
});

test('served over http, it caches itself, then works offline: a list, an export, forget, an import, and no other origin', { skip, timeout }, async () => {
  const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.png': 'image/png' };
  const served = new Set([...CACHED.filter((f) => f !== './'), 'sw.js']);
  const base = '/fewtrace/'; // where GitHub Pages serves it
  const server = createServer((req, res) => {
    const path = new URL(req.url, 'http://localhost').pathname;
    const file = path === base ? 'index.html' : path.startsWith(base) ? path.slice(base.length) : '';
    if (!served.has(file)) return res.writeHead(404).end();
    res.writeHead(200, { 'content-type': TYPES[extname(file)] }).end(readFileSync(join(root, file)));
  });
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  const origin = `http://127.0.0.1:${server.address().port}`;
  const downloads = mkdtempSync(join(tmpdir(), 'fewtrace-downloads-'));
  try {
    const page = await browser.page();
    await browser.send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: downloads });
    assert.ok(await page.goto(origin + base), 'the page script never ran');
    await page.evaluate('navigator.serviceWorker.ready.then(() => true)');
    await until(page, 'navigator.serviceWorker.controller !== null', 'the worker to take the page');
    const cached = await page.evaluate("caches.keys().then((k) => caches.open(k.find((n) => n.startsWith('fewtrace-')))).then((c) => c.keys()).then((r) => r.map((q) => new URL(q.url).pathname).sort())");
    assert.deepEqual(cached, CACHED.map((f) => base + (f === './' ? '' : f)).sort());
    assert.deepEqual((await page.send('Page.getInstallabilityErrors')).installabilityErrors, []);

    // Offline from here on.
    server.closeAllConnections();
    await new Promise((ok) => server.close(ok));
    assert.ok(await page.reload(), 'offline, the page script never ran');
    assert.equal(await page.evaluate("document.querySelector('#start-h').textContent"), en['start.title']);

    // A catalogue service into My list.
    await page.evaluate("location.hash = 'delete'; true");
    await page.click('#q');
    await page.type('dropbox');
    await until(page, "document.querySelector('#results .svc-name')?.textContent === 'Dropbox'", 'Dropbox first');
    await page.click('#results .add');
    await until(page, "document.querySelector('#results .add').getAttribute('aria-pressed') === 'true'", 'the add to show as pressed');
    assert.equal(await page.evaluate("document.querySelector('#results .add').textContent"), en['svc.added']);
    assert.equal(await page.evaluate("document.querySelector('#list-n').textContent"), '1');
    await page.evaluate("location.hash = 'list'; true");
    await until(page, "document.querySelector('#ledger .entry-name')?.textContent === 'Dropbox'", 'Dropbox in the ledger');
    await page.evaluate("(() => { const s = document.querySelector('#ledger .state'); s.value = 'requested'; s.dispatchEvent(new Event('change')); return true; })()");
    const day = await page.evaluate("document.querySelector('#ledger .requested').value");
    assert.match(day, /^\d{4}-\d{2}-\d{2}$/, 'a request is dated the day it is marked');
    await page.evaluate("(() => { const n = document.querySelector('#ledger .note-in'); n.value = 'sent from the old mailbox'; n.dispatchEvent(new Event('input')); return true; })()");

    // Export to a real file.
    await page.click('#export');
    let file = '';
    for (let i = 0; i < 100 && !file; i++, await delay(50)) file = readdirSync(downloads).find((f) => /^fewtrace-\d{4}-\d{2}-\d{2}\.json$/.test(f)) ?? '';
    assert.ok(file, `no export in ${readdirSync(downloads).join(', ') || 'the download folder'}`);
    const exported = JSON.parse(readFileSync(join(downloads, file), 'utf8'));
    assert.equal(exported.app, 'fewtrace');
    assert.deepEqual(exported.list.map((e) => [e.name, e.state, e.requested, e.note]), [['Dropbox', 'requested', day, 'sent from the old mailbox']]);

    // A ticked checkup, which forgetting must clear too.
    await page.evaluate("location.hash = 'checkups'; true");
    await until(page, "!document.querySelector('#checkups').hidden", 'the Checkups view');
    await page.click('#checkups .check input');
    await until(page, "localStorage.getItem('fewtrace.checks') !== null", 'the tick in storage');
    await page.evaluate("location.hash = 'list'; true");
    await until(page, "!document.querySelector('#list').hidden", 'My list');

    // Forget everything: a confirm first, then nothing of Fewtrace in storage, nor on screen.
    await page.evaluate("localStorage.setItem('neighbour.app', 'keep me'); true"); // another app on the same origin
    await page.click('#forget');
    assert.equal(await page.evaluate("document.querySelector('#forget-box').hidden"), false, 'forget asks first');
    await page.click('#forget-yes');
    await until(page, "document.querySelectorAll('#ledger > li').length === 0", 'an empty ledger');
    assert.deepEqual(await page.evaluate('Object.keys(localStorage).sort()'), ['neighbour.app'], 'only Fewtrace keys are forgotten');
    assert.equal(await page.evaluate("document.querySelectorAll('#checkups .check input:checked').length"), 0, 'the ticks are forgotten on screen too');
    assert.equal(await page.evaluate("document.querySelector('#list-empty').hidden"), false, 'the empty state shows');

    // Import the file back.
    const { result } = await page.send('Runtime.evaluate', { expression: "document.querySelector('#import')" });
    await page.send('DOM.setFileInputFiles', { files: [join(downloads, file)], objectId: result.objectId });
    await until(page, "document.querySelector('#ledger .entry-name')?.textContent === 'Dropbox'", 'the import');
    assert.deepEqual(await page.evaluate("[document.querySelector('#ledger .state').value, document.querySelector('#ledger .requested').value, document.querySelector('#ledger .note-in').value]"), ['requested', day, 'sent from the old mailbox']);
    assert.match(await page.evaluate("localStorage.getItem('fewtrace.list')"), /Dropbox/);

    // Removing a service can be undone, in place.
    await page.click('#ledger .remove');
    await until(page, "document.querySelector('#ledger .undo') === document.activeElement", 'the undo, focused');
    await page.click('#ledger .undo');
    await until(page, "document.querySelector('#ledger .entry-name')?.textContent === 'Dropbox'", 'the service back');

    // data: is bytes already in the page (the browser's own date-picker icon among them): it never leaves the device.
    const elsewhere = page.requests.filter((u) => !u.startsWith(`${origin}/`) && !u.startsWith(`blob:${origin}/`) && !u.startsWith('data:'));
    assert.deepEqual(elsewhere, [], 'a request left the origin');
    assert.ok(page.requests.length >= 3, `${page.requests.length} requests recorded: the recorder is on`);
    assert.deepEqual(page.errors, []);
  } finally {
    server.closeAllConnections();
    server.close();
    rmSync(downloads, { recursive: true, force: true });
  }
});
