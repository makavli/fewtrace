# Changelog

## 0.2.0 (2026-11-29)

- Checkups: a light lock for Google, Microsoft, Apple, Facebook, Instagram, TikTok, LinkedIn, Snapchat and Amazon:
  who finds you by phone or mail, who sees what you post, ads, activity from other sites, connected apps, AI
  training, and a copy of your data.
- Search & leaks: removing search results about you (Google, Bing), what to do after a breach, and leaving data
  brokers' and sales-call lists (California's DROP, Acxiom, Experian UK, the UK's TPS; France's Bloctel has ended).
- New traces: mail aliases, a password manager and 2-step verification, photo locations and document data, browser
  tracking, and the advertising ID and app permissions on Windows, Android and iPhone.
- Every item links the official page it was read from and says when; tick what you have done, and the ticks stay
  in this browser. A test refuses any item without an https source, a checked day or both languages, and
  `npm run guides` lists the ones older than six months.
- Sturdier: inside another site's frame the app hides itself and stops; two open tabs keep one list, and neither
  writes back a stale copy or a forgotten one; a saved list the app cannot read is kept aside as `fewtrace.backup`
  instead of being replaced; the offline copy never refills itself with a redirected answer; a link that is not
  http(s) is never shown.
- Hosting your own copy: SECURITY.md says why it wants an origin of its own.

## 0.1.0 (2026-11-29)

- First version: Start (the six-step method, and what stays whatever you do), Delete (a searchable catalogue of
  2,672 services from JustDeleteMe's open data), My list (decision, state, dates, a note, overdue after a month,
  export, import, forget everything) and Letters (erasure, access, objection and reminder, in English and French).
- The walls, each held by a test: a page that forbids itself every request, no field that asks for a secret, the
  list in this browser only. English and French, light and dark, offline once installed.
