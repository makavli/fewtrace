// Fewtrace's page script. The build puts SERVICES (the catalogue), GUIDES, STRINGS (en, fr) and META before it, then
// src/core.js. It reads and writes this browser's localStorage and nothing else: no request, no cookie, no other store.
(() => {
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const LANGS = ['en', 'fr'];
  const KEY = { list: 'fewtrace.list', lang: 'fewtrace.lang', checks: 'fewtrace.checks', backup: 'fewtrace.backup' };
  const GUIDE_VIEWS = ['checkups', 'search', 'inflow'];
  const VIEWS = ['start', 'delete', ...GUIDE_VIEWS, 'list', 'letters', 'about'];
  const PAGE = 30;

  // Storage can be refused (a private window, a policy): the app then keeps everything in memory and says so once.
  let refused = false;
  const store = {
    get(k) { try { return localStorage.getItem(k); } catch { return null; } },
    set(k, v) { try { localStorage.setItem(k, v); return true; } catch { if (!refused) { refused = true; say(t('status.nostore')); } return false; } },
    forget() { try { for (const k of Object.keys(localStorage)) if (k.startsWith('fewtrace.')) localStorage.removeItem(k); } catch { /* nothing was kept */ } },
  };

  let lang = LANGS.includes(store.get(KEY.lang)) ? store.get(KEY.lang) : /^fr\b/i.test(navigator.language || '') ? 'fr' : 'en';
  const fill = (s, v) => s.replace(/\{(\w+)\}/g, (m, k) => (Object.hasOwn(v, k) ? String(v[k]) : m));
  const globals = () => ({ count: new Intl.NumberFormat(lang).format(META.count), fetched: longDate(META.fetched, lang), version: META.version });
  const t = (key, v = {}) => fill(STRINGS[lang][key] ?? STRINGS.en[key] ?? key, { ...globals(), ...v });
  const setKey = (el, key) => { el.dataset.t = key; el.textContent = t(key); };
  function apply(root = document) {
    for (const el of $$('[data-t]', root)) el.textContent = t(el.dataset.t);
    for (const el of $$('[data-tp]', root)) el.placeholder = t(el.dataset.tp);
    for (const el of $$('[data-tl]', root)) el.setAttribute('aria-label', t(el.dataset.tl));
  }
  const clone = (id) => { const el = $(id).content.firstElementChild.cloneNode(true); apply(el); return el; };
  const pad = (n) => String(n).padStart(2, '0');
  const today = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
  const webLink = (u) => (/^https?:\/\//i.test(u || '') ? u : '');
  const serviceLink = (s) => webLink(lang === 'fr' && s.url_fr ? s.url_fr : s.url);

  // One message at a time, for screen readers (the status line) and on screen (the toast, only when the effect is not
  // already visible). An empty line first, so a repeat is said again.
  function say(msg, visible) {
    const status = $('#status');
    const toast = $('#toast');
    status.textContent = '';
    setTimeout(() => { status.textContent = msg; }, 50);
    if (visible) return;
    toast.textContent = msg;
    toast.classList.add('on');
    clearTimeout(say.timer);
    say.timer = setTimeout(() => toast.classList.remove('on'), 2600);
  }

  async function copy(text, fallback) {
    try {
      await navigator.clipboard.writeText(text);
      say(t('status.copied'));
    } catch {
      getSelection().selectAllChildren(fallback);
      say(t('status.copyfail'));
    }
  }

  // Views: one per hash; an unknown hash (the skip link's #main) keeps the current one.
  let view = 'start';
  function route(focus) {
    const id = location.hash.slice(1);
    if (VIEWS.includes(id)) view = id;
    for (const v of VIEWS) $(`#${v}`).hidden = v !== view;
    for (const a of $$('.tabs a')) {
      if (a.getAttribute('href') === `#${view}`) a.setAttribute('aria-current', 'page');
      else a.removeAttribute('aria-current');
    }
    if (focus) { scrollTo(0, 0); $(`#${view}-h`).focus({ preventScroll: true }); }
  }
  const go = (id) => { if (location.hash === `#${id}`) route(true); else location.hash = id; };

  // The list. One the app cannot read is kept aside, and said, before the next save replaces it; when the copy fails
  // too, the list is never saved over (until it reads well again, or Forget everything) and the app works from memory.
  let unsaved = false;
  const load = () => {
    const raw = store.get(KEY.list);
    try { const got = raw ? readImport(raw) : []; unsaved = false; return got; } catch {
      if (store.set(KEY.backup, raw)) say(t('status.unreadable')); else unsaved = true;
      return [];
    }
  };
  let list = load();
  const save = () => { if (!unsaved) store.set(KEY.list, JSON.stringify({ app: 'fewtrace', version: 1, list })); count(); };
  const find = (name) => list.findIndex((e) => e.name.toLowerCase() === name.toLowerCase());
  function count() {
    const n = $('#list-n');
    n.textContent = String(list.length);
    n.hidden = !list.length;
  }
  function add(s) {
    if (find(s.name) < 0) list.unshift(entry({ name: s.name, url: serviceLink(s) || s.url, email: s.email }));
    save();
    renderList();
    say(t('status.added', { name: s.name }), true);
  }
  function remove(name) {
    const i = find(name);
    if (i < 0) return null;
    const [gone] = list.splice(i, 1);
    save();
    say(t('status.removed', { name }), true);
    return { gone, i };
  }

  function entryItem(e) {
    const li = clone('#entry-tpl');
    $('.entry-name', li).textContent = e.name;
    const out = $('a.out', li);
    if (webLink(e.url)) { out.href = e.url; out.hidden = false; }
    const decision = $('.decision', li);
    const state = $('.state', li);
    const requested = $('.requested', li);
    const note = $('.note-in', li);
    const late = $('.overdue', li);
    const flag = () => { late.hidden = !(e.state === 'requested' && overdue(e.requested, today())); };
    decision.value = e.decision;
    state.value = e.state;
    requested.value = e.requested;
    note.value = e.note;
    flag();
    decision.addEventListener('change', () => { e.decision = decision.value; save(); });
    state.addEventListener('change', () => {
      e.state = state.value;
      if (e.state === 'requested' && !e.requested) requested.value = e.requested = today();
      save();
      flag();
    });
    requested.addEventListener('change', () => { e.requested = entry({ name: 'x', requested: requested.value }).requested; save(); flag(); });
    note.addEventListener('input', () => { e.note = note.value.slice(0, 2000); save(); });
    $('.reminder', li).addEventListener('click', () => openLetter({ kind: 'reminder', service: e.name, to: e.email, date: e.requested }));
    $('.letter', li).addEventListener('click', () => openLetter({ service: e.name, to: e.email }));
    $('.remove', li).addEventListener('click', () => {
      const r = remove(e.name);
      if (!r) return;
      // The row becomes its own undo, in place, with the focus on it.
      const undo = clone('#undo-tpl');
      $('.gone-text', undo).textContent = t('status.removed', { name: e.name });
      $('.undo', undo).addEventListener('click', () => {
        if (find(r.gone.name) < 0) list.splice(Math.min(r.i, list.length), 0, r.gone);
        save();
        renderList();
        $$('#ledger .entry-name').find((h) => h.textContent === r.gone.name)?.closest('li').querySelector('select').focus();
      });
      li.replaceWith(undo);
      $('.undo', undo).focus();
      $('#list-empty').hidden = list.length > 0;
      renderResults();
    });
    return li;
  }
  function renderList() {
    $('#ledger').replaceChildren(...list.map(entryItem));
    $('#list-empty').hidden = list.length > 0;
    count();
  }

  // The catalogue: every word of the search in the name or a web address, names that start with it first. With
  // nothing asked, the services people look for most.
  const fold = (s) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
  const INDEX = SERVICES.map((s) => fold(`${s.name} ${s.domains.join(' ')}`));
  let shown = PAGE;
  function matches() {
    const words = fold($('#q').value).split(/\s+/).filter(Boolean);
    const level = $('#difficulty').value;
    if (!words.length && !level) return SERVICES.filter((s) => s.popular);
    const hits = SERVICES.filter((s, i) => (!level || s.difficulty === level) && words.every((w) => INDEX[i].includes(w)));
    const first = words[0] ?? '';
    return hits.map((s) => [fold(s.name) === first ? 0 : fold(s.name).startsWith(first) ? 1 : 2, s]).sort((a, b) => a[0] - b[0]).map(([, s]) => s);
  }
  function serviceItem(s) {
    const li = clone('#svc-tpl');
    $('.svc-name', li).textContent = s.name;
    const diff = $('.diff', li);
    diff.textContent = t(`difficulty.${s.difficulty}`);
    diff.dataset.d = s.difficulty;
    const notes = $('.svc-notes', li);
    const fr = lang === 'fr' && s.notes_fr;
    notes.textContent = fr ? s.notes_fr : s.notes ?? '';
    notes.lang = fr || lang === 'en' ? lang : 'en'; // a French page shows English notes where none were translated
    notes.hidden = !notes.textContent;
    const out = $('a.out', li);
    if (serviceLink(s)) out.href = serviceLink(s); else out.hidden = true;
    if (s.email) { $('.svc-mail', li).hidden = false; $('.addr', li).textContent = s.email; }
    $('.letter', li).addEventListener('click', () => openLetter({ service: s.name, to: s.email }));
    const btn = $('.add', li);
    const sync = () => { const on = find(s.name) >= 0; btn.setAttribute('aria-pressed', String(on)); setKey(btn, on ? 'svc.added' : 'svc.add'); };
    sync();
    btn.addEventListener('click', () => { if (find(s.name) >= 0) { remove(s.name); renderList(); } else add(s); sync(); });
    return li;
  }
  function renderResults() {
    const all = matches();
    const q = $('#q').value.trim();
    $('#results').replaceChildren(...all.slice(0, shown).map(serviceItem));
    if (q || $('#difficulty').value) setKey($('#count'), all.length === 1 ? 'delete.count.one' : 'delete.count.many');
    else setKey($('#count'), 'delete.popular');
    $('#count').textContent = t($('#count').dataset.t, { n: new Intl.NumberFormat(lang).format(all.length) });
    $('#more').hidden = all.length <= shown;
    $('#none').hidden = all.length > 0;
    $('#custom').textContent = t('delete.custom', { q });
    $('#custom').hidden = !q;
  }

  // The guides: groups of items, each a box the user ticks and a link to the service's own page. A tick keeps the
  // item's id and the day, in this browser.
  const loadTicks = () => { try { const v = JSON.parse(store.get(KEY.checks)); return v && typeof v === 'object' && !Array.isArray(v) ? v : {}; } catch { return {}; } };
  let ticks = loadTicks();
  const ITEM_IDS = new Set(GUIDE_VIEWS.flatMap((v) => GUIDES[v].flatMap((g) => g.items.map((it) => it.id))));
  function checkItem(it) {
    const li = clone('#check-tpl');
    const box = $('input', li);
    const text = $('.check-text', li);
    text.textContent = it[lang];
    text.id = `check-${it.id}`; // each link says which item it opens
    for (const a of $$('a', li)) a.setAttribute('aria-describedby', text.id);
    box.checked = Object.hasOwn(ticks, it.id);
    box.addEventListener('change', () => {
      if (box.checked) ticks[it.id] = today(); else delete ticks[it.id];
      store.set(KEY.checks, JSON.stringify(ticks));
    });
    // The build checks every link already; the page checks again where each one is set.
    const act = $('a.act', li);
    const help = $('a.help', li);
    if (webLink(it.url ?? it.source)) act.href = it.url ?? it.source; else act.hidden = true;
    if (it.url && webLink(it.source)) { help.href = it.source; help.hidden = false; }
    return li;
  }
  function renderGuides() {
    for (const v of GUIDE_VIEWS) {
      $(`#${v}-groups`).replaceChildren(...GUIDES[v].map((g) => {
        const el = clone('#guide-tpl');
        $('.guide-name', el).textContent = g[lang];
        $('.checked', el).textContent = t('guide.checked', { date: monthYear(g.items.map((it) => it.checked).sort()[0], lang) }); // the oldest item's month
        $('.checks', el).replaceChildren(...g.items.map(checkItem));
        return el;
      }));
    }
  }

  // Letters, built on this device. The sign-in is never stored.
  let letterLangChosen = false;
  function openLetter({ kind = 'erasure', service = '', to = '', date = '' }) {
    for (const r of $$('input[name=kind]')) r.checked = r.value === kind;
    $('#l-service').value = service;
    $('#l-to').value = to || '';
    $('#l-date').value = date || '';
    go('letters');
    renderLetter();
  }
  function renderLetter() {
    const kind = $('input[name=kind]:checked')?.value ?? 'erasure';
    $('#l-date-field').hidden = kind !== 'reminder';
    $('#letter-requested').hidden = kind === 'reminder'; // a reminder follows a request already dated
    const l = letter({ kind, lang: $('#l-lang').value, service: $('#l-service').value, login: $('#l-login').value, date: $('#l-date').value });
    setKey($('#letter-wait'), kind === 'reminder' ? 'letters.wait.reminder' : 'letters.wait');
    $('#letter-wait').hidden = Boolean(l);
    $('#letter-ready').hidden = !l;
    if (!l) return;
    $('#letter-subject').textContent = l.subject;
    $('#letter-body').textContent = l.body;
    $('#letter-mail').href = mailto($('#l-to').value.trim(), l.subject, l.body);
  }

  function setLang(next) {
    lang = next;
    document.documentElement.lang = lang;
    $('#lang').lang = lang === 'fr' ? 'en' : 'fr';
    if (!letterLangChosen) $('#l-lang').value = lang;
    apply();
    renderResults();
    renderList();
    renderGuides();
    renderLetter();
  }

  // Wiring.
  $('#lang').addEventListener('click', () => { const next = lang === 'fr' ? 'en' : 'fr'; store.set(KEY.lang, next); setLang(next); });
  $('#skip').addEventListener('click', (ev) => { ev.preventDefault(); $(`#${view}-h`).focus(); });
  addEventListener('hashchange', () => route(true));
  $('#copy-query').addEventListener('click', () => copy($('#query').textContent, $('#query')));
  for (const a of $$('a[data-kind]')) a.addEventListener('click', (ev) => { ev.preventDefault(); openLetter({ kind: a.dataset.kind }); });
  $('#q').addEventListener('input', () => { shown = PAGE; renderResults(); });
  $('#difficulty').addEventListener('change', () => { shown = PAGE; renderResults(); });
  $('#more').addEventListener('click', () => { shown += PAGE; renderResults(); });
  $('#custom').addEventListener('click', () => { add({ name: $('#q').value.trim(), url: '', email: '' }); renderResults(); });
  $('#add-form').addEventListener('submit', (ev) => {
    ev.preventDefault();
    const name = $('#add-name').value.trim();
    if (!name) return;
    add({ name, url: '', email: '' });
    $('#add-name').value = '';
    renderResults();
  });

  $('#export').addEventListener('click', () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([`${JSON.stringify({ app: 'fewtrace', version: 1, exported: today(), list, checks: ticks }, null, 2)}\n`], { type: 'application/json' }));
    a.download = `fewtrace-${today()}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    say(t('status.exported', { n: list.length }));
  });
  $('#import').addEventListener('change', async (ev) => {
    const file = ev.target.files?.[0];
    ev.target.value = '';
    if (!file) return;
    let got;
    let text;
    try {
      if (file.size > 2_000_000) throw new Error('too big');
      text = await file.text();
      got = readImport(text);
    } catch (err) { say(t(err?.newer ? 'status.importnewer' : 'status.importfail')); return; }
    let replaced = 0;
    for (const e of got) { const i = find(e.name); if (i >= 0) { list[i] = e; replaced++; } else list.push(e); }
    const dropped = Math.max(0, list.length - LIST_MAX); // always new names: a replaced entry keeps its place
    list = list.slice(0, LIST_MAX);
    save();
    for (const [id, day] of Object.entries(readChecks(text))) if (ITEM_IDS.has(id)) ticks[id] = day; // ticks of guide items only
    store.set(KEY.checks, JSON.stringify(ticks));
    renderList();
    renderResults();
    renderGuides();
    say([t('status.imported', { n: got.length - dropped }), replaced && t('status.imported.replaced', { n: replaced }), dropped && t('status.imported.dropped', { n: dropped, max: LIST_MAX })].filter(Boolean).join(' · '));
  });
  const forgetBox = (open) => { $('#forget-box').hidden = !open; $('#forget').setAttribute('aria-expanded', String(open)); };
  $('#forget').addEventListener('click', () => { forgetBox($('#forget-box').hidden); if (!$('#forget-box').hidden) $('#forget-no').focus(); });
  $('#forget-no').addEventListener('click', () => { forgetBox(false); $('#forget').focus(); });
  $('#forget-yes').addEventListener('click', () => {
    store.forget();
    unsaved = false;
    list = [];
    ticks = {};
    renderGuides();
    renderList();
    renderResults();
    forgetBox(false);
    $('#forget').focus();
    say(t('status.forgot'), true);
  });

  // Another tab of the app saved or forgot: take its list and ticks, so this tab never writes back a stale copy.
  addEventListener('storage', (ev) => {
    if (ev.key === KEY.list || ev.key === null) { list = load(); renderList(); renderResults(); }
    if (ev.key === KEY.checks || ev.key === null) { ticks = loadTicks(); renderGuides(); }
  });

  $('#letter-form').addEventListener('submit', (ev) => ev.preventDefault());
  $('#letter-form').addEventListener('input', renderLetter);
  $('#letter-form').addEventListener('change', renderLetter);
  $('#l-lang').addEventListener('change', () => { letterLangChosen = true; });
  $('#letter-copy').addEventListener('click', () => copy($('#letter-body').textContent, $('#letter-body')));
  // The letter sent: its service is in My list as requested today, so its month starts counting.
  $('#letter-requested').addEventListener('click', () => {
    const kind = $('input[name=kind]:checked')?.value;
    const e = entry({ name: $('#l-service').value, email: $('#l-to').value, decision: kind === 'erasure' ? 'erase' : 'keep' });
    if (!e.name) return;
    const s = SERVICES.find((x) => x.name.toLowerCase() === e.name.toLowerCase());
    if (s) e.url = serviceLink(s);
    if (find(e.name) < 0) list.unshift(e);
    Object.assign(list[find(e.name)], { state: 'requested', requested: today() });
    save();
    renderList();
    renderResults();
    say(t('status.requested', { name: e.name }));
  });

  // The manifest and the offline copy, over http(s) only: a page opened from disk is offline already, and the
  // browser refuses a manifest there. Trusted Types guard the worker's URL, as the page's policy requires.
  if (/^https?:$/.test(location.protocol)) {
    const link = document.createElement('link');
    link.rel = 'manifest';
    link.href = 'manifest.webmanifest';
    document.head.append(link);
    if ('serviceWorker' in navigator) {
      const tt = window.trustedTypes;
      const url = tt ? tt.createPolicy('fewtrace', { createScriptURL: (u) => { if (u !== 'sw.js') throw new TypeError(`refused worker ${u}`); return u; } }).createScriptURL('sw.js') : 'sw.js';
      navigator.serviceWorker.register(url).catch((err) => console.warn('No offline copy:', err.message));
    }
  }

  setLang(lang);
  route(false);
  document.documentElement.dataset.ready = '1';
})();
