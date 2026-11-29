// Checks on the repository itself: the version, the release text, links, file types, and that no machine and no
// maintainer left a trace in what ships.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { notes } from '../tools/release-notes.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const text = (p) => readFileSync(join(root, p), 'utf8');
const git = (...args) => { try { return execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }); } catch { return null; } };

// What would ship: git's list (tracked, and new files it does not ignore), or every file outside a git checkout.
function walk(dir = root, out = []) {
  for (const name of readdirSync(dir)) {
    if (['.git', 'node_modules', '.hallmark'].includes(name)) continue;
    const path = join(dir, name);
    if (statSync(path).isDirectory()) walk(path, out);
    else out.push(relative(root, path).split('\\').join('/'));
  }
  return out;
}
const listed = git('ls-files', '-coz', '--exclude-standard');
const all = listed === null ? walk() : listed.split('\0').filter((f) => f && existsSync(join(root, f)));

// The same class as tools/catalogue.mjs and src/core.js: what the screen hides or reorders.
const HIDDEN = new RegExp(`(?![\\t\\n])[\\p{Cc}\\p{Cf}\\p{Zl}\\p{Zp}\\p{Default_Ignorable_Code_Point}${String.fromCodePoint(0x2800)}]|(?! )\\p{Zs}`, 'u');

test('the list of what ships is not empty, so the scans below look at something', () => {
  for (const f of ['index.html', 'sw.js', 'data/services.json', 'tools/build.mjs', 'src/app.js', 'LICENSE']) assert.ok(all.includes(f), `${f} is not in the list`);
});

test('agent and session files never ship', () => {
  const agent = all.filter((f) => /(^|\/)(CLAUDE\.md|AGENTS\.md|HANDOFF[^/]*\.md|PRODUCT\.md|\.claude\/|\.hallmark\/|\.wavecheck\/|\.drafts\/)/i.test(f));
  assert.deepEqual(agent, []);
});

test('the version has its changelog entry, newest first', () => {
  const { version } = JSON.parse(text('package.json'));
  const log = text('CHANGELOG.md');
  assert.ok(log.indexOf(`## ${version} `) >= 0 && log.indexOf(`## ${version} `) < 20, `CHANGELOG.md does not open with ${version}`);
  const heads = log.match(/^## \S+/gm);
  assert.equal(new Set(heads).size, heads.length, 'a version has two changelog headings');
  assert.doesNotMatch(log, /^- *$/m, 'an empty changelog bullet');
});

test('the release text is the changelog entry of this version, and only that one', () => {
  const out = notes();
  assert.ok(out.length > 80, out);
  assert.doesNotMatch(out, /^## /m);
  assert.equal(notes('9.9.9', '# Changelog\n\n## 9.9.9 (2030-01-01)\n\n- New.\n\n## 9.9.8 (2029-01-01)\n\n- Old.\n').split('\n')[0], '- New.');
  assert.throws(() => notes('0.0.0'), /no entry/);
});

test('relative links and images resolve', () => {
  for (const file of all.filter((f) => f.endsWith('.md'))) {
    const body = text(file).replace(/```[\s\S]*?```/g, '');
    const targets = [...body.matchAll(/\]\(([^)#\s]+)(#[^)]*)?\)/g), ...body.matchAll(/(?:src|srcset|href)="([^"#]+)(#[^"]*)?"/g)].map((m) => m[1]);
    for (const target of targets) {
      if (/^[a-z]+:/i.test(target)) continue;
      assert.ok(existsSync(join(root, dirname(file), target)), `${file} links to ${target}`);
    }
  }
});

test('no machine left a trace: no home folders, e-mails, keys or hidden characters', () => {
  const traces = new RegExp([
    String.raw`[a-z]:[\\/](users|documents and settings)[\\/]`, String.raw`\\\\[\w.-]+\\`, String.raw`/(home|users)/[a-z]`, String.raw`appdata[\\/]`, String.raw`onedrive[\\/ -]`,
    String.raw`gh[pousr]_[a-z0-9]{20,}`, 'github_pat_', String.raw`\bakia[0-9a-z]{16}`, String.raw`\bxox[abprs]-`, String.raw`\bsk-[\w-]{20,}`, String.raw`\baiza[\w-]{30,}`,
    String.raw`BEGIN [a-z ]*PRIVATE KEY`,
  ].join('|'), 'i');
  // A mail that is not an example one. The catalogue holds companies' published privacy addresses, and only those.
  const mail = /[\w.+-]+@(?![\w.-]*\b(?:example|exemple)\b)[\w-]+(\.[\w-]+)*\.[a-z]{2,}/i;
  for (const file of all.filter((f) => !f.endsWith('.png') && f !== 'tests/repo.test.mjs')) {
    for (const line of text(file).split('\n')) {
      assert.ok(!traces.test(line.replace(/https?:\/\/[^\s"'<>)]+/g, '')), `${file}: ${line.trim().slice(0, 120)}`); // a web path such as /users/settings is no home folder
      if (!['data/services.json', 'index.html'].includes(file)) assert.ok(!mail.test(line), `${file}: a mail address in ${line.trim().slice(0, 120)}`);
      assert.ok(!HIDDEN.test(line.replace(/\r$/, '')), `${file}: a hidden character (a control, a format or bidi mark, an unusual space) in ${line.trim().slice(0, 60)}`);
    }
  }
});

test("no maintainer left a trace: the git author's name and mail appear in no shipped file", { skip: git('config', 'user.name') === null && 'no git here' }, () => {
  const marks = [git('config', 'user.name'), git('config', 'user.email')?.split('@')[0]].map((s) => (s ?? '').trim()).filter((s) => s.length >= 4);
  assert.ok(marks.length, 'git knows no author here');
  for (const file of all.filter((f) => !f.endsWith('.png'))) {
    const body = text(file).toLowerCase();
    for (const m of marks) assert.ok(!body.includes(m.toLowerCase()), `${file} names the maintainer`);
  }
});

test('only the app and its sources ship: text, and PNGs of image data only', () => {
  const image = ['IHDR', 'PLTE', 'IDAT', 'IEND', 'sRGB', 'gAMA', 'cHRM', 'pHYs', 'tRNS', 'sBIT', 'bKGD'];
  for (const file of all) {
    const size = statSync(join(root, file)).size;
    if (file.endsWith('.png')) {
      assert.match(file, /^(icons|docs)\//, `a picture outside icons/ and docs/: ${file}`);
      assert.ok(size < 400_000, `${file} is ${size} bytes`);
      // Only image chunks: anything else (tIME, iCCP, tEXt, an editor's private chunk) could carry data.
      const b = readFileSync(join(root, file));
      assert.equal(b.subarray(0, 8).toString('hex'), '89504e470d0a1a0a', `${file} is not a PNG`);
      const types = [];
      let i = 8;
      while (i < b.length) { types.push(b.toString('latin1', i + 4, i + 8)); i += 12 + b.readUInt32BE(i); }
      assert.equal(i, b.length, `${file} has bytes past its last chunk`);
      assert.deepEqual(types.filter((t) => !image.includes(t)), [], `${file} carries a chunk that is not image data`);
    } else {
      assert.match(file, /\.(md|mjs|js|css|html|json|webmanifest|ya?ml|svg)$|^(LICENSE|\.gitignore|\.gitattributes)$/, `unexpected file type: ${file}`);
      // The catalogue and the page that inlines it grow with the data; any other big text file is a stray blob.
      assert.ok(size < (['data/services.json', 'index.html'].includes(file) ? 1_500_000 : 200_000), `${file} is ${size} bytes`);
    }
  }
});
