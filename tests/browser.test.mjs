// The app in a real browser, headless, with every request it makes recorded. Opened from disk it searches, builds a
// letter, shows the guides and keeps a tick, and switches language with no error. Served over http it caches itself, then, with the server gone, keeps
// a list, exports it to a file, forgets everything and imports the file back, and asks nothing of another origin.
// It also hides inside another site's frame, keeps two tabs on one list, keeps an unreadable list aside, never caches
// a redirected answer, and shows no link that is not http(s).
// Skipped where no Chrome or Edge is installed, unless REQUIRE_BROWSER is set (CI sets it).
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { extname, join } from 'node:path';
import { afterEach, beforeEach, test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { CACHED, render } from '../tools/build.mjs';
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

// The built app over http on 127.0.0.1, under /fewtrace/ as GitHub Pages serves it. A path in `routes` is answered
// by its handler first: another site's page, a redirect.
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.png': 'image/png' };
const base = '/fewtrace/';
async function serve() {
  const served = new Set([...CACHED.filter((f) => f !== './'), 'sw.js']);
  const routes = {};
  const server = createServer((req, res) => {
    const path = new URL(req.url, 'http://localhost').pathname;
    if (Object.hasOwn(routes, path)) return routes[path](res);
    const file = path === base ? 'index.html' : path.startsWith(base) ? path.slice(base.length) : '';
    if (!served.has(file)) return res.writeHead(404).end();
    res.writeHead(200, { 'content-type': TYPES[extname(file)] }).end(readFileSync(join(root, file)));
  });
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  const { port } = server.address();
  const stop = () => new Promise((ok) => { server.closeAllConnections(); server.close(() => ok()); });
  return { origin: `http://127.0.0.1:${port}`, port, routes, stop };
}

test('framed by another site, it hides itself and stops', { skip, timeout }, async () => {
  const app = await serve();
  try {
    app.routes['/frame.html'] = (res) => res.writeHead(200, { 'content-type': 'text/html' }).end(`<!doctype html><iframe src="${app.origin}${base}" width="900" height="700"></iframe>`);
    const page = await browser.page();
    await page.goto(`http://localhost:${app.port}/frame.html`, false); // localhost and 127.0.0.1: two sites
    // The frame runs in another site's process: find its target and ask it there.
    let frame;
    for (let i = 0; i < 100 && !frame; i++, await delay(50)) frame = (await browser.send('Target.getTargets')).targetInfos.find((t) => t.type === 'iframe' && t.url.startsWith(app.origin));
    assert.ok(frame, 'no frame of the app found');
    const { sessionId } = await browser.send('Target.attachToTarget', { targetId: frame.targetId, flatten: true });
    const ask = async (expression) => (await browser.send('Runtime.evaluate', { expression, returnByValue: true }, sessionId)).result.value;
    assert.equal(await ask("document.readyState"), 'complete');
    assert.equal(await ask("getComputedStyle(document.documentElement).display"), 'none', 'the framed page shows');
    assert.equal(await ask("document.documentElement.dataset.ready ?? 'stopped'"), 'stopped', 'the framed page script ran on');
  } finally {
    await app.stop();
  }
});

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

test('a letter sent marks its service as requested today in My list', { skip, timeout }, async () => {
  const page = await browser.page();
  assert.ok(await page.goto(pathToFileURL(join(root, 'index.html')).href), 'the page script never ran');
  await page.evaluate("location.hash = 'letters'; true");
  await until(page, "!document.querySelector('#letters').hidden", 'the Letters view');
  await page.evaluate("for (const [id, v] of [['l-service', 'Acme'], ['l-to', 'privacy@acme.example'], ['l-login', 'old.handle']]) { const el = document.querySelector('#' + id); el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })); } true");
  await until(page, "!document.querySelector('#letter-ready').hidden", 'the letter');
  await page.click('#letter-requested');
  await until(page, "document.querySelector('#list-n').textContent === '1'", 'the service in My list');
  const day = await page.evaluate("(() => { const d = new Date(); return [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((n) => String(n).padStart(2, '0')).join('-'); })()");
  const e = await page.evaluate("JSON.parse(localStorage.getItem('fewtrace.list')).list[0]");
  assert.deepEqual([e.name, e.email, e.state, e.requested], ['Acme', 'privacy@acme.example', 'requested', day]);
  await page.evaluate("document.querySelector('input[name=kind][value=access]').click(); document.querySelector('#l-service').value = 'Bolt'; document.querySelector('#l-service').dispatchEvent(new Event('input', { bubbles: true })); true");
  await page.click('#letter-requested');
  await until(page, "document.querySelector('#list-n').textContent === '2'", 'the second service in My list');
  assert.equal(await page.evaluate("JSON.parse(localStorage.getItem('fewtrace.list')).list.find((e) => e.name === 'Bolt').decision"), 'keep', 'an access letter decides no erasure');
  await page.evaluate("document.querySelector('input[name=kind][value=reminder]').click(); true");
  assert.equal(await page.evaluate("document.querySelector('#letter-requested').hidden"), true, 'a reminder follows a request already dated');
  assert.deepEqual(page.errors, []);
});

test('an import says what it replaced and what the limit left out, and refuses a newer export', { skip, timeout }, async () => {
  const page = await browser.page();
  assert.ok(await page.goto(pathToFileURL(join(root, 'index.html')).href), 'the page script never ran');
  for (const name of ['Keep', 'Dropbox']) await page.evaluate(`(() => { document.querySelector('#add-name').value = ${JSON.stringify(name)}; document.querySelector('#add-form').requestSubmit(); return true; })()`);
  const dir = mkdtempSync(join(tmpdir(), 'fewtrace-import-'));
  try {
    const big = join(dir, 'big.json');
    const newer = join(dir, 'newer.json');
    writeFileSync(big, JSON.stringify({ app: 'fewtrace', version: 1, list: [{ name: 'Dropbox', state: 'done' }, ...Array.from({ length: 4999 }, (_, i) => ({ name: `S${i}` }))], checks: { 'google.find': '2026-11-01', 'gone.item': '2026-11-01' } }));
    writeFileSync(newer, JSON.stringify({ app: 'fewtrace', version: 2, list: [{ name: 'Later' }] }));
    const pick = async (file) => {
      const { result } = await page.send('Runtime.evaluate', { expression: "document.querySelector('#import')" });
      await page.send('DOM.setFileInputFiles', { files: [file], objectId: result.objectId });
    };
    await pick(big);
    await until(page, "document.querySelector('#list-n').textContent === '5000'", 'the import, to the limit');
    assert.equal(await page.evaluate("document.querySelector('#toast').textContent"), 'Imported 4999 services · replaced by name: 1 · left out, past the 5000 limit: 1');
    assert.equal(await page.evaluate("localStorage.getItem('fewtrace.checks')"), '{"google.find":"2026-11-01"}', 'a tick of no guide item is left out');
    await pick(newer);
    await until(page, `document.querySelector('#toast').textContent === ${JSON.stringify(en['status.importnewer'])}`, 'the newer-export message');
    assert.equal(await page.evaluate("document.querySelector('#list-n').textContent"), '5000', 'a newer export changes nothing');
    assert.deepEqual(page.errors, []);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('opened at a view address on a phone, the view heading shows below the sticky header', { skip, timeout }, async () => {
  const page = await browser.page({ width: 390, height: 740 });
  assert.ok(await page.goto(`${pathToFileURL(join(root, 'index.html')).href}#delete`), 'the page script never ran');
  // The browser jumps to the address's view on its own time: wait for the heading to show, or fail on the timeout.
  await until(page, "document.querySelector('#delete-h').getBoundingClientRect().top >= document.querySelector('.top').getBoundingClientRect().bottom && document.readyState === 'complete'", 'the heading below the header');
});

test('a link that is not http(s) never reaches the page, whatever the data holds', { skip, timeout }, async () => {
  // render() without build()'s guide check: the page's own check at each link is all that stands.
  const src = (p) => readFileSync(join(root, p), 'utf8');
  const services = [
    { name: 'Good', domains: ['good.example'], difficulty: 'easy', url: 'https://good.example/delete', popular: true },
    { name: 'Bad', domains: ['bad.example'], difficulty: 'easy', url: 'javascript:alert(1)', popular: true },
  ];
  const item = (id, links) => ({ id, en: id, fr: id, checked: '2026-11-01', ...links });
  const guides = {
    checkups: [{ en: 'G', fr: 'G', items: [item('bad-url', { url: 'javascript:alert(2)', source: 'https://help.example/' }), item('bad-source', { source: 'javascript:alert(3)' })] }],
    search: [],
    inflow: [],
  };
  const dir = mkdtempSync(join(tmpdir(), 'fewtrace-page-'));
  try {
    writeFileSync(join(dir, 'index.html'), render({ page: src('src/page.html'), strings: { en, fr }, services, guides, fetched: '2026-11-01', version: '0.0.0', core: src('src/core.js'), app: src('src/app.js'), style: src('src/base.css') }));
    const page = await browser.page();
    assert.ok(await page.goto(pathToFileURL(join(dir, 'index.html')).href), 'the page script never ran');
    const links = await page.evaluate("[...document.querySelectorAll('#results a.out, .guide a')].filter((a) => !a.hidden).map((a) => a.href).sort()");
    assert.deepEqual(links, ['https://good.example/delete', 'https://help.example/']); // the ready flag says the script ran to its end
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('an unreadable list is kept aside and said, and the next save leaves the copy', { skip, timeout }, async () => {
  const page = await browser.page();
  assert.ok(await page.goto(pathToFileURL(join(root, 'index.html')).href), 'the page script never ran');
  const raw = '{"app":"fewtrace","version":1,"list":[{"name":"Acme"}'; // cut short
  await page.evaluate(`localStorage.setItem('fewtrace.list', ${JSON.stringify(raw)}); true`);
  assert.ok(await page.reload(), 'the page script never ran after a reload');
  assert.equal(await page.evaluate("localStorage.getItem('fewtrace.backup')"), raw, 'the unreadable list is not kept');
  await until(page, `document.querySelector('#toast').textContent === ${JSON.stringify(en['status.unreadable'])}`, 'the message');
  await page.evaluate("(() => { document.querySelector('#add-name').value = 'Bolt'; document.querySelector('#add-form').requestSubmit(); return true; })()");
  assert.match(await page.evaluate("localStorage.getItem('fewtrace.list')"), /"Bolt"/);
  assert.equal(await page.evaluate("localStorage.getItem('fewtrace.backup')"), raw, 'the save overwrote the copy');

  // A store too full for the copy: the app says it keeps nothing, and the unreadable list is never saved over.
  await page.send('Page.addScriptToEvaluateOnNewDocument', { source: "const set = Storage.prototype.setItem; Storage.prototype.setItem = function (k, v) { if (k === 'fewtrace.backup') throw new DOMException('full', 'QuotaExceededError'); return set.call(this, k, v); };" });
  await page.evaluate(`localStorage.removeItem('fewtrace.backup'); localStorage.setItem('fewtrace.list', ${JSON.stringify(raw)}); true`);
  assert.ok(await page.reload(), 'the page script never ran after a reload');
  await until(page, `document.querySelector('#toast').textContent === ${JSON.stringify(en['status.nostore'])}`, 'the no-store message');
  await page.evaluate("(() => { document.querySelector('#add-name').value = 'Crux'; document.querySelector('#add-form').requestSubmit(); return true; })()");
  assert.equal(await page.evaluate("localStorage.getItem('fewtrace.list')"), raw, 'the unreadable list was saved over');

  // Another tab, whose copy works, saves a good list over it: the first tab takes it and saves again.
  const other = await browser.page();
  assert.ok(await other.goto(pathToFileURL(join(root, 'index.html')).href), 'the page script never ran in the other tab');
  await other.evaluate("(() => { document.querySelector('#add-name').value = 'Dove'; document.querySelector('#add-form').requestSubmit(); return true; })()");
  await until(page, "document.querySelector('#ledger .entry-name')?.textContent === 'Dove'", "the other tab's list");
  await page.evaluate("(() => { document.querySelector('#add-name').value = 'Echo'; document.querySelector('#add-form').requestSubmit(); return true; })()");
  assert.equal(await page.evaluate("JSON.parse(localStorage.getItem('fewtrace.list')).list.map((e) => e.name).join()"), 'Echo,Dove', 'the first tab never saves again');
  assert.deepEqual([...page.errors, ...other.errors], []);
});

test('two tabs keep one list: each shows what the other saves, and forgetting in one empties both', { skip, timeout }, async () => {
  const app = await serve();
  try {
    const a = await browser.page();
    const b = await browser.page();
    for (const p of [a, b]) assert.ok(await p.goto(app.origin + base), 'the page script never ran');
    const add = (p, name) => p.evaluate(`(() => { document.querySelector('#add-name').value = ${JSON.stringify(name)}; document.querySelector('#add-form').requestSubmit(); return true; })()`);
    const names = (p) => p.evaluate("[...document.querySelectorAll('#ledger .entry-name')].map((h) => h.textContent).join()");
    const stored = (p) => p.evaluate("JSON.parse(localStorage.getItem('fewtrace.list') || '{\"list\":[]}').list.map((e) => e.name).join()");
    const tick = "document.querySelector('#checkups .check input').checked";

    await add(a, 'Acme');
    await until(b, "document.querySelector('#list-n').textContent === '1'", "the other tab's add in the count");
    assert.equal(await names(b), 'Acme');
    await a.evaluate("document.querySelector('#checkups .check input').click(); true");
    await until(b, tick, "the other tab's tick");
    await add(b, 'Bolt');
    assert.equal(await stored(b), 'Bolt,Acme', 'a stale tab overwrote the list');
    await until(a, "document.querySelectorAll('#ledger > li').length === 2", 'both entries in the first tab');

    await a.evaluate("document.querySelector('#forget-yes').click(); true");
    await until(b, "document.querySelectorAll('#ledger > li').length === 0", 'an empty ledger in the other tab');
    assert.equal(await b.evaluate(tick), false, 'the tick is forgotten in the other tab');
    await add(b, 'Crux');
    assert.equal(await stored(b), 'Crux', 'a stale tab brought a forgotten list back');
    assert.deepEqual([...a.errors, ...b.errors], []);
  } finally {
    await app.stop();
  }
});

test('the worker never refills its cache with a redirected answer', { skip, timeout }, async () => {
  const app = await serve();
  try {
    const page = await browser.page();
    assert.ok(await page.goto(app.origin + base), 'the page script never ran');
    await page.evaluate('navigator.serviceWorker.ready.then(() => true)');
    await until(page, 'navigator.serviceWorker.controller !== null', 'the worker to take the page');
    const icon = JSON.stringify(`${base}icons/icon-192.png`);
    let hits = 0;
    app.routes[`${base}icons/icon-192.png`] = (res) => { hits++; res.writeHead(302, { location: `${base}icons/icon-512.png` }).end(); };
    await page.evaluate(`caches.keys().then((k) => caches.open(k.find((n) => n.startsWith('fewtrace-')))).then((c) => c.delete(${icon}))`); // the cache lost a file
    // The page may not fetch (its policy refuses it), but it may load its own images.
    assert.equal(await page.evaluate(`new Promise((ok) => { const img = new Image(); img.onload = () => ok(true); img.onerror = () => ok(false); img.src = ${icon}; })`), true, 'the icon did not load');
    assert.equal(hits, 1, 'the worker did not ask the server');
    await delay(500); // the worker's put, had it made one
    assert.equal(await page.evaluate(`caches.match(${icon}).then(Boolean)`), false, 'a redirected answer went into the cache');
  } finally {
    await app.stop();
  }
});

test('served over http, it caches itself, then works offline: a list, an export, forget, an import, and no other origin', { skip, timeout }, async () => {
  const app = await serve();
  const { origin } = app;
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
    await app.stop();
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

    // A ticked checkup, which the export keeps and forgetting clears.
    await page.evaluate("location.hash = 'checkups'; true");
    await until(page, "!document.querySelector('#checkups').hidden", 'the Checkups view');
    await page.click('#checkups .check input');
    await until(page, "localStorage.getItem('fewtrace.checks') !== null", 'the tick in storage');
    const ticked = await page.evaluate("localStorage.getItem('fewtrace.checks')");
    await page.evaluate("location.hash = 'list'; true");
    await until(page, "!document.querySelector('#list').hidden", 'My list');

    // Export to a real file.
    await page.click('#export');
    let file = '';
    for (let i = 0; i < 100 && !file; i++, await delay(50)) file = readdirSync(downloads).find((f) => /^fewtrace-\d{4}-\d{2}-\d{2}\.json$/.test(f)) ?? '';
    assert.ok(file, `no export in ${readdirSync(downloads).join(', ') || 'the download folder'}`);
    const exported = JSON.parse(readFileSync(join(downloads, file), 'utf8'));
    assert.equal(exported.app, 'fewtrace');
    assert.deepEqual(exported.list.map((e) => [e.name, e.state, e.requested, e.note]), [['Dropbox', 'requested', day, 'sent from the old mailbox']]);
    assert.deepEqual(exported.checks, JSON.parse(ticked), 'the export holds the ticks');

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
    assert.equal(await page.evaluate("localStorage.getItem('fewtrace.checks')"), ticked, 'the import brings the ticks back');
    assert.equal(await page.evaluate("document.querySelectorAll('#checkups .check input:checked').length"), 1, 'the tick is back on screen');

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
    await app.stop();
    rmSync(downloads, { recursive: true, force: true });
  }
});
