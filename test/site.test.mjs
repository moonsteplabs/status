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
const NEVER = new Set(['2c249473aa501c43', 'a889fa49b78d9e52', '9ce8db922a8f4a7a', '8c21d8d9c6ac2c07', '802a32cf806c5c85', 'df0c4dd19ae70dc6', '2b04eaf4b25c9dc2', '9cc87cf6180d42a1', '2f1a5cc1d2c3a4a9']);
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
  assert.match(page, /http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'self'; style-src 'self';/);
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
