#!/usr/bin/env node
// Opens every page the guides link (each item's source and url) in a headless Chrome or Edge, and prints one line per
// page: "ok" and its title, or "check" and what looks wrong (a missing page, a bot check, an empty page, a failed
// load). Read each "check" page yourself, then update data/guides.json. It needs the network; the app never does.
//
//   node tools/links.mjs
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { launch } from './browser.mjs';
import { VIEWS } from './guides.mjs';

const DOUBT = /not found|\b404\b|page doesn.t exist|no longer available|introuvable|n.existe pas|just a moment|client challenge|access denied|captcha/i;
// A page worth reading by hand: a doubtful title or opening, or nothing on it.
export const doubtful = (title, text) => !text.trim() || DOUBT.test(`${title}\n${text.slice(0, 300)}`);

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const guides = JSON.parse(readFileSync(new URL('../data/guides.json', import.meta.url), 'utf8'));
  const queue = [...new Map(VIEWS.flatMap((v) => guides[v].flatMap((g) => g.items.flatMap((it) => [it.source, it.url].filter(Boolean).map((u) => [u, it.id])))))];
  const total = queue.length;
  let flagged = 0;
  const shown = (s) => s.replace(/[\u0000-\u001f\u007f-\u009f]/g, ' '); // a page's title never drives the terminal
  // shortcut: a page that opens a dialog or never answers stalls its tab; add a per-page time limit if a guide links one.
  const browser = await launch();
  try {
    await Promise.all(Array.from({ length: 6 }, async () => { // six tabs at a time
      const page = await browser.page();
      for (let next; (next = queue.shift());) {
        const [url, id] = next;
        let line;
        try {
          await page.goto(url, false);
          await delay(3000); // help centres that draw their page with script
          const { title, text } = await page.evaluate("({ title: document.title, text: document.body?.innerText ?? '' })");
          line = `${doubtful(title, text) ? 'check' : 'ok   '}  ${id}  ${url}  ${shown(title) || '(no title)'}`;
        } catch (e) {
          line = `check  ${id}  ${url}  ${shown(e.message)}`;
        }
        if (line.startsWith('check')) flagged++;
        console.log(line);
      }
    }));
  } finally {
    await browser.close();
  }
  console.log(`${total} pages, ${flagged} to read by hand.`);
  process.exitCode = flagged ? 1 : 0;
}
