import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const src = readFileSync(new URL('../timer/index.js', import.meta.url), 'utf8');

test('the timer only asks GitHub to start this repository\'s Check', () => {
  const urls = src.match(/https:\/\/[^'"\s]+/g) || [];
  assert.deepEqual(urls, ['https://api.github.com/repos/moonsteplabs/status/actions/workflows/check.yml/dispatches']);
  assert.match(src, /method: 'POST'/);
  assert.match(src, /JSON\.stringify\(\{ ref: 'main' \}\)/);
});

test('the timer reads its key only from the environment and never prints it', () => {
  assert.match(src, /const key = \(process\.env\.STATUS_DISPATCH_TOKEN \|\| ''\)\.trim\(\);/);
  const said = [...src.matchAll(/(?:console\.\w+|\.send)\(([^)]*)\)/g)].map((m) => m[1].replace(/'[^']*'/g, "''"));
  assert.ok(said.length >= 4);
  for (const args of said) assert.doesNotMatch(args, /\bkey\b|TOKEN|Authorization|headers/, args);
});

test('the timer gives up on GitHub after 15 seconds', () => {
  assert.match(src, /AbortSignal\.timeout\(15000\)/);
});
