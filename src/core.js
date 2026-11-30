// Fewtrace's pure logic: the letters, the mail link, the overdue rule and the import check. A plain script the build
// inlines before app.js; tests/core.test.mjs runs it in Node. It touches no page, no storage and no network.
'use strict';

const KINDS = Object.freeze(['erasure', 'access', 'objection', 'reminder']);
const DECISIONS = Object.freeze(['erase', 'lock', 'keep']);
const STATES = Object.freeze(['todo', 'requested', 'done', 'refused']);
const LIST_MAX = 5000;

// What the screen hides or reorders goes; an unusual space becomes a plain one. Tab and newline stay (notes).
const HIDE = new RegExp(`(?![\t\n])[\\p{Cc}\\p{Cf}\\p{Zl}\\p{Zp}\\p{Default_Ignorable_Code_Point}${String.fromCodePoint(0x2800)}]`, 'gu');
const clean = (s) => (typeof s === 'string' ? s.replace(/\r\n?/g, '\n').replace(HIDE, '').replace(/[^\S\t\n]/gu, ' ').trim() : '');
const line = (s, max = 200) => clean(s).replace(/\s+/g, ' ').slice(0, max);
const MAIL = /^[^@\s?&=<>"',;:/\\%#]+@[a-z0-9.-]+\.[a-z]{2,}$/i;
const webPage = (u) => { try { const p = new URL(u); return ['http:', 'https:'].includes(p.protocol) && !p.username && !p.password ? u : ''; } catch { return ''; } }; // a login in an address only disguises its host
const isDate = (d) => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d) && new Date(`${d}T00:00:00Z`).toJSON()?.startsWith(d) === true; // toJSON: null, not a throw, for 2026-13-45

const longDate = (d, lang) => new Intl.DateTimeFormat(lang === 'fr' ? 'fr-FR' : 'en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${d}T00:00:00Z`));
const monthYear = (d, lang) => new Intl.DateTimeFormat(lang === 'fr' ? 'fr-FR' : 'en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${d}T00:00:00Z`));

// The letters. They name the account by its login only, never a legal name, and are signed with it.
const LETTERS = {
  en: {
    erasure: ({ service, login }) => [`Erasure request: my ${service} account ${login}`, `Hello,

Under Article 17(1) of the General Data Protection Regulation (GDPR), please erase all the personal data you hold about me, including my ${service} account ${login}.

Under Article 19, please also tell each recipient to whom you have disclosed these data that I have asked for their erasure.

Under Article 21(2), I object to any use of my data for direct marketing.

Under Article 12(3), please confirm the erasure without undue delay and at the latest within one month of receiving this request.

I am writing from the address linked to this account. Please do not ask me for an identity document: under Article 12(6), you may ask for more only if you have reasonable doubts about my identity, and then only for what you need to remove them.

If I receive no answer, or an incomplete one, I may lodge a complaint with the data-protection authority.

Regards,
${login}`],
    access: ({ service, login }) => [`Access request: my ${service} account ${login}`, `Hello,

Under Article 15 of the General Data Protection Regulation (GDPR), please confirm whether you process personal data about me, including through my ${service} account ${login}, and if so send me a copy of these data, with:
- the purposes of the processing;
- the recipients to whom they have been or will be disclosed;
- how long they will be kept;
- where they came from, if not from me;
- whether they are used for automated decision-making, including profiling.

Under Article 12(3), please answer without undue delay and at the latest within one month of receiving this request.

I am writing from the address linked to this account. Under Article 12(6), you may ask for more information only if you have reasonable doubts about my identity.

If I receive no answer, or an incomplete one, I may lodge a complaint with the data-protection authority.

Regards,
${login}`],
    objection: ({ service, login }) => [`Objection: my ${service} account ${login}`, `Hello,

Under Article 21 of the General Data Protection Regulation (GDPR), I object to the processing of my personal data linked to my ${service} account ${login}: under Article 21(2) to any use for direct marketing, including profiling, and under Article 21(1) to any processing you base on your legitimate interests.

Please stop this processing, erase the data it used (Article 17(1)(c)) and tell each recipient to whom you have disclosed them (Article 19).

Under Article 12(3), please tell me what you have done without undue delay and at the latest within one month of receiving this request.

I am writing from the address linked to this account.

If I receive no answer, or an incomplete one, I may lodge a complaint with the data-protection authority.

Regards,
${login}`],
    reminder: ({ service, login, date }) => [`Reminder: my request of ${date} about my ${service} account ${login}`, `Hello,

On ${date} I sent you a request about my personal data, linked to my ${service} account ${login}. Article 12(3) of the General Data Protection Regulation (GDPR) gives you one month to answer it. That month has passed and I have had no answer.

Please answer it now. Otherwise I will lodge a complaint with the data-protection authority, as Article 77 allows.

Regards,
${login}`],
  },
  fr: {
    erasure: ({ service, login }) => [`Demande d'effacement : mon compte ${login} chez ${service}`, `Madame, Monsieur,

En application de l'article 17.1 du RGPD (Règlement général sur la protection des données), je vous prie d'effacer de vos fichiers l'ensemble des données personnelles me concernant, dont celles de mon compte ${login} chez ${service}.

En application de l'article 19 du RGPD, je vous remercie de notifier cette demande d'effacement à chacun des destinataires auxquels vous avez communiqué ces données.

En application de l'article 21.2 du RGPD, je m'oppose à toute utilisation de mes données à des fins de prospection.

Je vous remercie de me confirmer l'effacement dans les meilleurs délais, et au plus tard dans un délai d'un mois à compter de la réception de ma demande (article 12.3 du RGPD).

Je vous écris depuis l'adresse liée à ce compte. Merci de ne pas me demander de pièce d'identité : l'article 12.6 du RGPD ne vous permet de demander des informations supplémentaires qu'en cas de doute raisonnable sur mon identité, et seulement ce qui est nécessaire pour le lever.

À défaut de réponse de votre part dans les délais impartis, ou en cas de réponse incomplète, je me réserve la possibilité de saisir l'autorité de protection des données (en France, la CNIL) d'une réclamation.

Je vous prie d'agréer, Madame, Monsieur, l'expression de mes salutations distinguées.

${login}`],
    access: ({ service, login }) => [`Demande d'accès : mon compte ${login} chez ${service}`, `Madame, Monsieur,

En application de l'article 15 du RGPD (Règlement général sur la protection des données), je vous prie de me confirmer si vous traitez des données personnelles me concernant, notamment celles de mon compte ${login} chez ${service}, et, dans ce cas, de m'en communiquer une copie, accompagnée des informations suivantes :
- les finalités du traitement ;
- les destinataires auxquels elles ont été ou seront communiquées ;
- leur durée de conservation ;
- leur source, si elles n'ont pas été collectées auprès de moi ;
- l'existence d'une prise de décision automatisée, y compris un profilage.

Je vous remercie de me faire parvenir votre réponse dans les meilleurs délais, et au plus tard dans un délai d'un mois à compter de la réception de ma demande (article 12.3 du RGPD).

Je vous écris depuis l'adresse liée à ce compte. L'article 12.6 du RGPD ne vous permet de demander des informations supplémentaires qu'en cas de doute raisonnable sur mon identité.

À défaut de réponse de votre part dans les délais impartis, ou en cas de réponse incomplète, je me réserve la possibilité de saisir l'autorité de protection des données (en France, la CNIL) d'une réclamation.

Je vous prie d'agréer, Madame, Monsieur, l'expression de mes salutations distinguées.

${login}`],
    objection: ({ service, login }) => [`Opposition : mon compte ${login} chez ${service}`, `Madame, Monsieur,

En application de l'article 21 du RGPD (Règlement général sur la protection des données), je m'oppose au traitement des données personnelles me concernant liées à mon compte ${login} chez ${service} : au titre de l'article 21.2, à toute utilisation à des fins de prospection, y compris le profilage ; au titre de l'article 21.1, à tout traitement fondé sur votre intérêt légitime.

Je vous remercie de cesser ces traitements, d'effacer les données concernées (article 17.1 du RGPD) et d'en informer chacun des destinataires auxquels vous les avez communiquées (article 19 du RGPD).

Je vous remercie de m'informer des mesures prises à la suite de ma demande dans les meilleurs délais, et au plus tard dans un délai d'un mois à compter de sa réception (article 12.3 du RGPD).

Je vous écris depuis l'adresse liée à ce compte.

À défaut de réponse de votre part dans les délais impartis, ou en cas de réponse incomplète, je me réserve la possibilité de saisir l'autorité de protection des données (en France, la CNIL) d'une réclamation.

Je vous prie d'agréer, Madame, Monsieur, l'expression de mes salutations distinguées.

${login}`],
    reminder: ({ service, login, date }) => [`Relance : ma demande du ${date} pour mon compte ${login} chez ${service}`, `Madame, Monsieur,

Le ${date}, je vous ai adressé une demande relative à mes données personnelles, liée à mon compte ${login} chez ${service}. L'article 12.3 du RGPD (Règlement général sur la protection des données) vous donne un mois pour y répondre ; ce délai est écoulé sans réponse de votre part.

Je vous remercie d'y répondre sans plus attendre. À défaut, je saisirai l'autorité de protection des données (en France, la CNIL) d'une réclamation, comme le prévoit l'article 77 du RGPD.

Je vous prie d'agréer, Madame, Monsieur, l'expression de mes salutations distinguées.

${login}`],
  },
};

// The letter, or null while a field it needs is missing.
function letter({ kind, lang, service, login, date }) {
  const set = LETTERS[lang === 'fr' ? 'fr' : 'en'];
  const s = line(service);
  const l = line(login);
  if (!Object.hasOwn(set, kind) || !s || !l) return null;
  if (kind === 'reminder' && !isDate(date)) return null;
  const [subject, body] = set[kind]({ service: s, login: l, date: kind === 'reminder' ? longDate(date, lang) : '' });
  return { subject, body };
}

// A mailto: link with the letter in it (RFC 6068: line breaks as CRLF). An address that is not plain is left out.
function mailto(to, subject, body) {
  const enc = (s) => encodeURIComponent(s.replace(/\r?\n/g, '\r\n'));
  return `mailto:${MAIL.test(to) ? to : ''}?subject=${enc(subject)}&body=${enc(body)}`;
}

// Article 12(3): one month to answer. Overdue on the same day of the next month, or its last day when it is shorter.
function overdue(requested, today) {
  if (!isDate(requested) || !isDate(today)) return false;
  const [y, m, d] = requested.split('-').map(Number);
  const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate(); // m is 1-based, so month index m is the next month; day 0 after it is its last day
  const due = new Date(Date.UTC(y, m, Math.min(d, last))).toISOString().slice(0, 10);
  return today >= due;
}

// One list entry, from anything: the fields it can trust, the rest at their defaults.
function entry(raw) {
  const r = raw && typeof raw === 'object' ? raw : {};
  return {
    name: line(r.name),
    url: webPage(line(r.url, 2000)),
    email: MAIL.test(line(r.email)) ? line(r.email) : '',
    decision: DECISIONS.includes(r.decision) ? r.decision : 'erase',
    state: STATES.includes(r.state) ? r.state : 'todo',
    requested: isDate(r.requested) ? r.requested : '',
    note: clean(r.note).slice(0, 2000),
  };
}

// An export file read back: a Fewtrace export, at most LIST_MAX entries, each name once.
function readImport(text) {
  let data;
  try { data = JSON.parse(text); } catch { data = null; }
  if (!data || data.app !== 'fewtrace' || !Array.isArray(data.list)) throw new Error('not a Fewtrace export');
  if (Number(data.version) > 1) throw Object.assign(new Error('made by a newer Fewtrace'), { newer: true });
  if (data.list.length > LIST_MAX) throw new Error(`too many entries (${LIST_MAX} at most)`);
  const seen = new Set();
  return data.list.map(entry).filter((e) => e.name && !seen.has(e.name.toLowerCase()) && seen.add(e.name.toLowerCase()));
}

// The ticks an export file carries: guide item ids (as tools/guides.mjs shapes them) with the day each was ticked.
function readChecks(text) {
  let c;
  try { c = JSON.parse(text).checks; } catch { return {}; }
  if (!c || typeof c !== 'object' || Array.isArray(c)) return {};
  return Object.fromEntries(Object.entries(c).filter(([id, d]) => /^[a-z0-9][a-z0-9.-]{0,79}$/.test(id) && isDate(d)).slice(0, 1000));
}
