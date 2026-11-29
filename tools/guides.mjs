#!/usr/bin/env node
// The guides of the Checkups, Search and New traces views: data/guides.json. Each view is a list of groups (a
// service or a theme), each group a list of items: the English and French text, the official page it was read from
// (source), where to act when that is another page (url), and the day it was checked. The build refuses the file
// when problems() finds anything.
// Run alone, it lists the items checked more than six months ago and fails when there are any: read those pages again.
//
//   node tools/guides.mjs
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

export const VIEWS = ['checkups', 'search', 'inflow'];
const https = (u) => { try { return new URL(u).protocol === 'https:'; } catch { return false; } };
const isDay = (d) => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d) && new Date(`${d}T00:00:00Z`).toJSON()?.startsWith(d) === true;
const said = (s) => typeof s === 'string' && s.trim() !== '';
const ID = /^[a-z0-9][a-z0-9.-]*$/;
const todayUTC = () => new Date().toISOString().slice(0, 10);
const tomorrowUTC = () => new Date(Date.now() + 864e5).toISOString().slice(0, 10); // a day stamped east of UTC is already tomorrow there

export function problems(guides, today = tomorrowUTC()) {
  const out = [];
  const seen = new Set();
  const once = (id) => { if (seen.has(id)) out.push(`${id}: id used twice`); seen.add(id); };
  for (const view of VIEWS) {
    const groups = guides?.[view];
    if (!Array.isArray(groups) || !groups.length) { out.push(`${view}: no group`); continue; }
    for (const g of groups) {
      if (!ID.test(g.id ?? '')) out.push(`${view}: a group has no usable id`);
      once(g.id);
      for (const l of ['en', 'fr']) if (!said(g[l])) out.push(`${g.id}: ${l} is empty`);
      if (!Array.isArray(g.items) || !g.items.length) { out.push(`${g.id}: no item`); continue; }
      for (const it of g.items) {
        if (!ID.test(it.id ?? '')) out.push(`${g.id}: an item has no usable id`);
        once(it.id);
        if (!https(it.source)) out.push(`${it.id}: source is not an https link`);
        if (it.url !== undefined && !https(it.url)) out.push(`${it.id}: url is not an https link`);
        if (!isDay(it.checked) || it.checked > today) out.push(`${it.id}: checked is not a past day (YYYY-MM-DD)`);
        for (const l of ['en', 'fr']) if (!said(it[l])) out.push(`${it.id}: ${l} is empty`);
        if (said(it.fr) && it.fr === it.en) out.push(`${it.id}: fr is the English text`);
      }
    }
  }
  return out;
}

// Checked before the same day six months earlier, or before that month's last day when it is shorter.
export function stale(guides, today) {
  const [y, m, d] = today.split('-').map(Number);
  const last = new Date(Date.UTC(y, m - 6, 0)).getUTCDate(); // m is 1-based: day 0 of month index m-6 ends month index m-7
  const cutoff = new Date(Date.UTC(y, m - 7, Math.min(d, last))).toISOString().slice(0, 10);
  return VIEWS.flatMap((v) => guides[v]).flatMap((g) => g.items).filter((it) => it.checked < cutoff).map((it) => it.id);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const guides = JSON.parse(readFileSync(new URL('../data/guides.json', import.meta.url), 'utf8'));
  const old = stale(guides, todayUTC());
  if (old.length) {
    console.error(`Checked more than six months ago, read again:\n${old.join('\n')}`);
    process.exit(1);
  }
  console.log('Every guide was checked in the last six months.');
}
