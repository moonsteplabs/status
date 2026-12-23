import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { TARGETS } from '../check/targets.mjs';
import { checkIncidents } from '../check/lib.mjs';
import { feed } from '../check/feed.mjs';

const root = new URL('..', import.meta.url).pathname;
const walk = (d) => readdirSync(d).flatMap((n) => {
  const p = join(d, n);
  if (['.git', 'node_modules', 'data'].includes(n)) return [];
  return statSync(p).isDirectory() ? walk(p) : [p];
});
const text = walk(root).filter((f) => /\.(mjs|js|html|css|json|md|yml|txt|xml)$|CNAME$/.test(f));
const page = readFileSync(join(root, 'site/index.html'), 'utf8');

test('no em or en dashes anywhere', () => {
  for (const f of text) assert.doesNotMatch(readFileSync(f, 'utf8'), /[\u2013\u2014]/, f.slice(root.length));
});

// The words that must never appear here are kept only as fingerprints, so this public file does not hold them either.
const NEVER = new Set([
  // people and their families, the old practice and the earlier apps
  '2c249473aa501c43', 'a889fa49b78d9e52', '9ce8db922a8f4a7a', '8c21d8d9c6ac2c07', '802a32cf806c5c85', 'df0c4dd19ae70dc6',
  '2b04eaf4b25c9dc2', '9cc87cf6180d42a1', '2f1a5cc1d2c3a4a9', 'bd50eb17ec514485', 'd2efaa6dd6ae6136', '57d3e46ff0a8ef24',
  'ce0f6c28b5869ff1',
  // AI tools and vendors
  'c70eca6b0f88f44d', 'c857d09db23e6822', '7d3194f79e645c42', '60965168ce762e94', '053ea4804ef1bb33', '5d72436256ada538',
  '3ea125d0bff386e6', '57de4cf40144bdf7', '487b91042c7cf27a', '920510199770f4d6', 'fc5a1047f5919892', '45d780f82c9247fc',
  'add92b9cde2bdbf3', '6f7ac1823da81d2e',
]);
test('a public repository: no names of people, no old practice, no tool vendor', () => {
  for (const f of text) {
    for (const w of new Set(readFileSync(f, 'utf8').toLowerCase().match(/[a-z]+/g) || [])) {
      assert.ok(!NEVER.has(createHash('sha256').update(w).digest('hex').slice(0, 16)), 'a word that must not be public, in ' + f.slice(root.length));
    }
  }
});

test('the page runs no inline script or style, and its policy says so', () => {
  assert.doesNotMatch(page, /<script(?![^>]*\bsrc=)[^>]*>/, 'every script is a file');
  assert.doesNotMatch(page, /<style|\sstyle=|\son[a-z]+=/i, 'no inline styles or handlers');
  assert.ok(page.includes(`http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'self'; manifest-src 'self'; base-uri 'none'; form-action https://app.moonsteplabs.com"`), 'the whole policy, exactly: the one form may post only to the apps address');
  for (const f of ['site/assets/status.js', 'site/assets/view.js']) {
    const s = readFileSync(join(root, f), 'utf8');
    assert.doesNotMatch(s, /innerHTML|outerHTML|insertAdjacentHTML|eval\(|new Function|document\.write/, f);
  }
});

test('the page keeps the Moonstep rules: a person to reach, Eastern times, no trackers', () => {
  assert.match(page, /href="tel:\+16162022734">Call or text \(616\) 202-2734</);
  assert.match(page, /href="mailto:hello@moonsteplabs\.com"/);
  assert.match(page, /Times are Eastern/);
  assert.doesNotMatch(page, /https:\/\/(?!moonsteplabs\.com)[a-z0-9.-]+\.[a-z]+\/[^"]*\.(js|css)/, 'no outside scripts or styles');
  assert.equal(readFileSync(join(root, 'site/CNAME'), 'utf8').trim(), 'status.moonsteplabs.com');
});

test('every check is https, says what it expects, and the apps on the page are the public ones', () => {
  assert.deepEqual(TARGETS.map((t) => t.key), ['web', 'signin', 'stelly', 'social', 'stargrid', 'billing']);
  for (const t of TARGETS) {
    assert.ok(t.name && t.where && t.what, t.key);
    for (const c of t.checks) {
      assert.match(c.url, /^https:\/\//, t.key);
      assert.ok(Array.isArray(c.expect) && c.expect.length, t.key);
    }
  }
  assert.doesNotMatch(JSON.stringify(TARGETS), /stelly\.moonsteplabs\.com|todos/, 'private apps stay off the public list');
  const dbs = TARGETS.flatMap((t) => t.checks).filter((c) => /firestore/.test(c.url));
  assert.ok(dbs.length && dbs.every((c) => c.expect.length === 1 && c.expect[0] === 403 && c.contains === 'Missing or insufficient permissions'), 'the database passes only on its rules saying no');
});

test('incidents.json is valid as committed', () => {
  const doc = JSON.parse(readFileSync(join(root, 'incidents.json'), 'utf8'));
  assert.deepEqual(checkIncidents(doc, TARGETS.map((t) => t.key)), []);
});

test('the news feed escapes what it quotes', () => {
  const x = feed([{ id: 'a-b', kind: 'down', apps: ['web'], title: 'A <b> & "c"', start: '2026-12-05T16:00:00-05:00', updates: [{ at: '2026-12-05T16:05:00-05:00', text: 'x < y' }] }], Date.now());
  assert.match(x, /A &lt;b&gt; &amp; &quot;c&quot;/);
  assert.match(x, /x &lt; y/);
  assert.match(x, /^<\?xml version="1.0"/);
});

const yml = (f) => readFileSync(join(root, '.github/workflows', f), 'utf8');
test('the workflows: pinned actions, one run at a time, tests before publishing, one secret, no fresh start by accident', () => {
  for (const f of ['check.yml', 'test.yml']) {
    const uses = yml(f).match(/uses: \S+/g) || [];
    assert.ok(uses.length, f);
    for (const u of uses) assert.match(u, /^uses: actions\/[a-z-]+@[0-9a-f]{40}$/, f + ': every action pinned to a commit');
    assert.doesNotMatch(yml(f), /contents: write/, f);
  }
  const c = yml('check.yml');
  assert.match(c, /\nconcurrency:\n  group: status\n  cancel-in-progress: false\n/);
  assert.match(c, /- name: Tests\n\s+if: github\.event_name != 'schedule'\n\s+run: npm test\n/);
  assert.ok(c.indexOf('run: npm test') < c.indexOf('run: node check/run.mjs') && c.indexOf('run: node check/run.mjs') < c.indexOf('deploy-pages'));
  assert.deepEqual([...new Set(c.match(/secrets\.[A-Za-z_]+/g))], ['secrets.PRIVATE_CHECKS']);
  assert.match(c, /STATUS_FRESH: \$\{\{ github\.event_name == 'workflow_dispatch' && inputs\.fresh_start && 'yes' \|\| '' \}\}/);
  assert.match(c, /name: history\n\s+path: site\/data\/history\.json\n\s+retention-days: 14/, 'every run keeps a backup');
  assert.match(c, /- name: Email the team when something is down\n\s+run: node check\/alert\.mjs\s*$/, 'the alert is the last step');
  assert.doesNotMatch(c, /\$\{\{ inputs\.[a-z_]+ \}\}[^\n]*\n?[^\n]*run:|run:[^\n]*\$\{\{ inputs\./, 'inputs never reach a shell line');
  const t = yml('test.yml');
  assert.match(t, /on:\n  pull_request:\n/);
  assert.doesNotMatch(t, /secrets\./);
});

const src = (f) => readFileSync(join(root, f), 'utf8');
test('the glue the unit tests cannot reach: fresh reads, the quiet clock, small phones, the secret never printed', () => {
  assert.match(src('check/run.mjs'), /\/data\/history\.json\?t=' \+ Date\.now\(\)/, 'the history is read at a new address each time');
  assert.match(src('site/assets/status.js'), /fetch\('data\/status\.json\?t=' \+ Date\.now\(\)/, 'the page reads its data at a new address');
  const js = src('site/assets/status.js');
  assert.match(js, /if \(said !== null && said !== h\.title\) \$\('say'\)\.textContent = h\.title;\n\s+said = h\.title;/, 'only a change of state is read out, and the last one is remembered');
  assert.doesNotMatch(js, /\$\('say'\)\.textContent = h\.sub|heroSub'\)\.setAttribute\('aria-live/);
  assert.equal((page.match(/aria-live="polite"/g) || []).length, 1, 'one polite live region, the state line');
  assert.match(page, /<p class="sr" id="say" aria-live="polite"><\/p>/);
  assert.match(src('site/assets/status.css'), /@media \(max-width:420px\)\{\s*\.brand b\{position:absolute;width:1px;height:1px;/, 'small phones: the header fits');
  const run = src('check/run.mjs');
  assert.equal((run.match(/process\.env\.PRIVATE_CHECKS\b(?!_)/g) || []).length, 1, 'the secret is read once');
  assert.match(run, /parsePrivate\(process\.env\.PRIVATE_CHECKS, process\.env\.PRIVATE_CHECKS_EXPECTED\)/);
  assert.doesNotMatch(run, /(console\.\w+|process\.std(out|err)\.write)\([^)]*(PRIVATE|priv\b|priv\.|pres\b)/, 'nothing private is printed but the log lines');
  assert.match(yml('check.yml'), /PRIVATE_CHECKS_EXPECTED: \$\{\{ vars\.PRIVATE_CHECKS_EXPECTED \}\}/, 'the expected count reaches the checker');
});

test('the sign-up form posts only the address and the list to the apps address, with a field only robots fill in', () => {
  assert.match(page, /<form class="sub" method="post" action="https:\/\/app\.moonsteplabs\.com\/email\/subscribe">/);
  assert.equal((page.match(/<form\b/g) || []).length, 1, 'one form');
  assert.match(page, /<label for="subE">Your email<\/label>/);
  assert.match(page, /<input id="subE" name="email" type="email" autocomplete="email" required maxlength="254"/);
  assert.match(page, /<input type="hidden" name="list" value="status-alerts">/);
  assert.match(page, /<div hidden><label>Leave this empty <input name="website" tabindex="-1" autocomplete="off"><\/label><\/div>/);
  assert.match(page, /We email a link to confirm first\. Every email has a link to stop\./);
  assert.doesNotMatch(page, /Email updates are planned/);
});
