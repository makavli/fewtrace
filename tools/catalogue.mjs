#!/usr/bin/env node
// Refreshes data/services.json, the Delete catalogue, from JustDeleteMe's open data (MIT). The app never fetches it:
// this tool does, on a maintainer's machine, and the build inlines the file. The trim keeps the fields the app shows
// (English and French), drops letter bodies that ask for a full name, and refuses links that are not web pages.
//
//   node tools/catalogue.mjs                 download the upstream file and write data/services.json
//   node tools/catalogue.mjs --file x.json   the same from a local copy
import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
export const SOURCE = 'https://github.com/jdm-contrib/jdm/blob/master/_data/sites.json';
const RAW = 'https://raw.githubusercontent.com/jdm-contrib/jdm/master/_data/sites.json';
export const DIFFICULTIES = ['easy', 'medium', 'hard', 'limited', 'impossible'];

// What the screen hides or reorders (controls, format and bidi marks, ignorables, the Braille blank) goes; an unusual
// space becomes a plain one.
const HIDE = new RegExp(`(?![\t\n])[\\p{Cc}\\p{Cf}\\p{Zl}\\p{Zp}\\p{Default_Ignorable_Code_Point}${String.fromCodePoint(0x2800)}]`, 'gu');
const clean = (s) => (typeof s === 'string' ? s.replace(HIDE, '').replace(/\p{Zs}/gu, ' ').trim() : '');
const page = (u) => { try { return ['http:', 'https:'].includes(new URL(u).protocol) ? u : ''; } catch { return ''; } };
const MAIL = /^[^@\s?&=<>"',;:/\\]+@[a-z0-9.-]+\.[a-z]{2,}$/i;

export function trim(raw) {
  const services = [];
  const dropped = [];
  const names = new Set();
  for (const s of raw) {
    const name = clean(s.name);
    const url = page(clean(s.url));
    if (!name) { dropped.push(`${JSON.stringify(s).slice(0, 60)}: no name`); continue; }
    if (!url) { dropped.push(`${name}: its link is not an http(s) page`); continue; }
    if (!DIFFICULTIES.includes(s.difficulty)) { dropped.push(`${name}: an unknown difficulty "${s.difficulty}"`); continue; }
    if (names.has(name.toLowerCase())) { dropped.push(`${name}: a second service of that name`); continue; }
    names.add(name.toLowerCase());
    const out = { name, url };
    const urlFr = page(clean(s.url_fr));
    if (urlFr) out.url_fr = urlFr;
    out.difficulty = s.difficulty;
    for (const k of ['notes', 'notes_fr']) if (clean(s[k])) out[k] = clean(s[k]);
    if (MAIL.test(clean(s.email))) out.email = clean(s.email);
    out.domains = (Array.isArray(s.domains) ? s.domains : []).map(clean).filter(Boolean);
    if (s.meta === 'popular' || s.popular === true) out.popular = true;
    services.push(out);
  }
  services.sort((a, b) => a.name.localeCompare(b.name, 'en', { sensitivity: 'base' }));
  return { services, dropped };
}

// One service per line, so a refresh reads as a diff of the services that changed.
export const serialise = (file) => `{"source":${JSON.stringify(file.source)},"fetched":${JSON.stringify(file.fetched)},"services":[\n${file.services.map((s) => JSON.stringify(s)).join(',\n')}\n]}\n`;

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const at = process.argv.indexOf('--file');
  let body;
  if (at > 0) body = readFileSync(process.argv[at + 1], 'utf8');
  else {
    const res = await fetch(RAW);
    if (!res.ok) throw new Error(`${RAW}: ${res.status}`);
    body = await res.text();
  }
  const { services, dropped } = trim(JSON.parse(body));
  if (services.length < 2000) throw new Error(`only ${services.length} services survived the trim: the upstream format may have changed`);
  writeFileSync(join(root, 'data/services.json'), serialise({ source: SOURCE, fetched: new Date().toISOString().slice(0, 10), services }));
  for (const d of dropped) console.log(`dropped ${d}`);
  console.log(`Wrote data/services.json: ${services.length} services, ${dropped.length} dropped. Run npm run build.`);
}
