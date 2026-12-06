import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { register } from 'node:module';

const FILE = new URL('../timer/index.js', import.meta.url);
const src = readFileSync(FILE, 'utf8');
const DISPATCH = 'https://api.github.com/repos/moonsteplabs/status/actions/workflows/check.yml/dispatches';

test('the timer has one import, one address and a timeout, and loads nothing else', () => {
  const imports = src.split('\n').filter((l) => /^\s*import\b/.test(l));
  assert.deepEqual(imports, ["import functions from '@google-cloud/functions-framework';"]);
  assert.doesNotMatch(src, /http:|require\(|import\(/);
  // the test cannot catch raw writes to the process's output while it runs, so the code may not make any
  assert.doesNotMatch(src, /process\.(stdout|stderr)/);
  assert.deepEqual(src.match(/https:\/\/[^'"\s]+/g), [DISPATCH]);
  assert.match(src, /signal: AbortSignal\.timeout\(15000\)/);
});

// Run the real code with a stand-in for the framework, so no install is needed here.
const fake = 'export default { http: (name, fn) => { globalThis.__timer = { name, fn }; } };';
register('data:text/javascript,' + encodeURIComponent(`export async function resolve(s, c, next) {
  if (s === '@google-cloud/functions-framework') return { url: 'data:text/javascript,' + encodeURIComponent(${JSON.stringify(fake)}), shortCircuit: true };
  return next(s, c); }`));

const KEY = 'github_pat_SENTINEL_' + Math.random().toString(36).slice(2);
async function poke(answer) {
  const calls = [], said = [];
  const kinds = Object.keys(console).filter((k) => typeof console[k] === 'function');
  const real = { fetch: globalThis.fetch, console: Object.fromEntries(kinds.map((k) => [k, console[k]])) };
  globalThis.fetch = async (url, opts) => { calls.push({ url, opts }); return answer(opts); };
  for (const k of kinds) console[k] = (...a) => said.push(a.map(String).join(' '));
  process.env.STATUS_DISPATCH_TOKEN = KEY;
  const res = { code: 0, out: '', status(c) { this.code = c; return this; }, send(b) { this.out += String(b); return this; }, end(b) { if (b) this.out += String(b); return this; }, json(b) { this.out += JSON.stringify(b); return this; }, set(...a) { this.out += a.map(String).join(' '); return this; }, setHeader(...a) { this.out += a.map(String).join(' '); return this; }, header(...a) { this.out += a.map(String).join(' '); return this; } };
  try {
    await import(FILE.href);
    assert.equal(globalThis.__timer.name, 'poke');
    await globalThis.__timer.fn({ method: 'POST', headers: {} }, res);
  } finally {
    Object.assign(console, real.console);
    globalThis.fetch = real.fetch;
  }
  return { calls, said, res };
}

test('one call to the one address with the key and a timeout; the key goes nowhere else', async () => {
  const cases = [
    [() => new Response(null, { status: 204 }), 204],
    [() => new Response('{"message":"Bad credentials"}', { status: 401 }), 502],
    [() => { throw new TypeError('fetch failed'); }, 502],
  ];
  for (const [answer, code] of cases) {
    const { calls, said, res } = await poke(answer);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, DISPATCH);
    assert.equal(calls[0].opts.method, 'POST');
    assert.equal(calls[0].opts.body, JSON.stringify({ ref: 'main' }));
    assert.ok(calls[0].opts.signal instanceof AbortSignal);
    assert.equal(calls[0].opts.headers.Authorization, 'Bearer ' + KEY);
    assert.equal(res.code, code);
    for (const s of [...said, res.out]) assert.ok(!s.includes(KEY), 'the key was printed or sent back');
  }
});

test('with no key it calls nobody', async () => {
  const real = globalThis.fetch; let called = 0;
  globalThis.fetch = async () => { called++; return new Response(null, { status: 204 }); };
  const was = process.env.STATUS_DISPATCH_TOKEN; process.env.STATUS_DISPATCH_TOKEN = '';
  const quiet = console.error; console.error = () => {};
  const res = { code: 0, status(c) { this.code = c; return this; }, send() { return this; }, end() { return this; } };
  try {
    await import(FILE.href);
    await globalThis.__timer.fn({ method: 'POST', headers: {} }, res);
  } finally { globalThis.fetch = real; process.env.STATUS_DISPATCH_TOKEN = was; console.error = quiet; }
  assert.equal(called, 0);
  assert.equal(res.code, 500);
});
