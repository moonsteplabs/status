// One round of checks, every 5 minutes on GitHub (.github/workflows/check.yml), outside the apps' own cloud.
//
// 1. Read the history the live page already has (data/history.json), so nothing is kept in the repository.
//    Anything but a good history stops the run without publishing, so the history is never wiped (lib.mjs,
//    historyFrom). Every run also keeps a copy as a workflow backup for 14 days.
// 2. Check every app. Any check that misses gets a second look a minute later; two misses in a row count.
// 3. Fold the round into the history, then write the page's data (status.json), the history and the feed.
// 4. Write alert.txt with what is down, so the last step of the workflow fails and the team gets an email.
//
// STATUS_HISTORY=path reads the history from a file instead (a restore from a backup, or a local run).
// STATUS_FRESH=yes allows a fresh history, only when the live page has none (the very first run).
// RETRY_MS sets the second look's wait (local runs).
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { TARGETS, SLOW_MS, TIMEOUT_MS, INTERVAL_MIN } from './targets.mjs';
import { judgeOne, judgeApp, twoInARow, checkIncidents, historyFrom, parsePrivate, buildRun } from './lib.mjs';
import { feed } from './feed.mjs';

// Where the live page is: GitHub's own address works before and after status.moonsteplabs.com points at it.
const BASE = (process.env.STATUS_BASE || 'https://moonsteplabs.github.io/status').replace(/\/$/, '');
const RETRY_MS = Number(process.env.RETRY_MS || 60000);
const site = new URL('../site/', import.meta.url);

async function hit(check) {
  const t0 = performance.now();
  try {
    const r = await fetch(check.url, { redirect: 'follow', cache: 'no-store', signal: AbortSignal.timeout(TIMEOUT_MS), headers: { 'user-agent': 'MoonstepStatus/1 (+https://status.moonsteplabs.com)' } });
    const body = await r.text();
    return { status: r.status, body, ms: performance.now() - t0 };
  } catch (e) {
    return { error: e && e.name === 'TimeoutError' ? 'no answer in ' + TIMEOUT_MS / 1000 + ' seconds' : 'could not connect', ms: performance.now() - t0 };
  }
}

const checkApp = async (checks) => judgeApp(await Promise.all(checks.map(async (c) => judgeOne(c, await hit(c), SLOW_MS))));

async function round(targets) {
  const first = Object.fromEntries(await Promise.all(targets.map(async (t) => [t.key, await checkApp(t.checks)])));
  const again = targets.filter((t) => first[t.key].state !== 'ok');
  if (again.length) await new Promise((r) => setTimeout(r, RETRY_MS));
  const second = Object.fromEntries(await Promise.all(again.map(async (t) => [t.key, await checkApp(t.checks)])));
  return Object.fromEntries(targets.map((t) => [t.key, twoInARow(first[t.key], second[t.key])]));
}

async function history() {
  if (process.env.STATUS_HISTORY) return historyFrom({ status: 200, text: readFileSync(process.env.STATUS_HISTORY, 'utf8') }, false);
  // A new address every time, so no cache between here and GitHub Pages hands back an older history.
  const r = await fetch(BASE + '/data/history.json?t=' + Date.now(), { cache: 'no-store', signal: AbortSignal.timeout(TIMEOUT_MS) }).catch(() => null);
  return historyFrom(r && { status: r.status, text: r.status === 200 ? await r.text() : '' }, process.env.STATUS_FRESH === 'yes');
}

const incidentsDoc = JSON.parse(readFileSync(new URL('../incidents.json', import.meta.url), 'utf8'));
const bad = checkIncidents(incidentsDoc, TARGETS.map((t) => t.key));
if (bad.length) { console.error('incidents.json:\n' + bad.join('\n')); process.exit(2); }
const incidents = incidentsDoc.incidents;

const prev = await history();
const ms = Date.now();
const priv = parsePrivate(process.env.PRIVATE_CHECKS, process.env.PRIVATE_CHECKS_EXPECTED); // never printed: only numbers
const [res, pres] = await Promise.all([round(TARGETS), priv.checks.length ? round(priv.checks) : {}]);
const run = buildRun({ prev, round: res, privateRound: pres, privateBad: priv.bad, ms, incidents, targets: TARGETS, interval: INTERVAL_MIN, slowMs: SLOW_MS });

mkdirSync(new URL('data/', site), { recursive: true });
writeFileSync(new URL('data/history.json', site), JSON.stringify(run.history));
writeFileSync(new URL('data/status.json', site), JSON.stringify(run.status));
writeFileSync(new URL('feed.xml', site), feed(incidents, ms));
writeFileSync(new URL('../alert.txt', import.meta.url), run.alert);
console.log(run.log.join('\n'));
