// One round of checks, every 5 minutes on GitHub (.github/workflows/check.yml), outside the apps' own cloud.
//
// 1. Read the history the live page already has (data/history.json), so nothing is kept in the repository.
//    If the live page cannot be read, stop: publishing now would wipe the history.
// 2. Check every app. Any check that misses gets a second look a minute later; two misses in a row count.
// 3. Fold the round into the history, then write the page's data (status.json), the history and the feed.
// 4. Write alert.txt with what is down, so the last step of the workflow fails and the team gets an email.
//
// Local runs: STATUS_HISTORY=path reads history from a file instead, and RETRY_MS sets the second look's wait.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { TARGETS, SLOW_MS, TIMEOUT_MS, INTERVAL_MIN } from './targets.mjs';
import { judgeOne, judgeApp, twoInARow, fold, appView, incidentView, alerts, checkIncidents } from './lib.mjs';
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
  if (process.env.STATUS_HISTORY) {
    try { return JSON.parse(readFileSync(process.env.STATUS_HISTORY, 'utf8')); } catch { return null; }
  }
  const r = await fetch(BASE + '/data/history.json', { cache: 'no-store', signal: AbortSignal.timeout(TIMEOUT_MS) }).catch(() => null);
  if (r && r.status === 404) return null; // the first run: nothing published yet
  if (!r || !r.ok) throw new Error('could not read the live history (' + (r ? r.status : 'no answer') + '); not publishing, so nothing is wiped');
  return r.json();
}

// Private checks (the PRIVATE_CHECKS secret, a list of { label, url, expect, contains }): only for the team's alert.
// Their names and results never reach the page, the data or the log; the log shows the label only.
function privateChecks() {
  try {
    const list = JSON.parse(process.env.PRIVATE_CHECKS || '[]');
    return Array.isArray(list) ? list.filter((c) => c && c.label && /^https:\/\//.test(c.url) && Array.isArray(c.expect)) : [];
  } catch { return []; }
}

const incidentsDoc = JSON.parse(readFileSync(new URL('../incidents.json', import.meta.url), 'utf8'));
const bad = checkIncidents(incidentsDoc, TARGETS.map((t) => t.key));
if (bad.length) { console.error('incidents.json:\n' + bad.join('\n')); process.exit(2); }
const incidents = incidentsDoc.incidents;

const prev = await history();
const ms = Date.now();
const priv = privateChecks();
const [res, pres] = await Promise.all([
  round(TARGETS),
  priv.length ? round(priv.map((c) => ({ key: c.label, checks: [c] }))) : {},
]);
const h = fold(prev, res, ms, INTERVAL_MIN, incidents);

mkdirSync(new URL('data/', site), { recursive: true });
writeFileSync(new URL('data/history.json', site), JSON.stringify(h));
writeFileSync(new URL('data/status.json', site), JSON.stringify({
  v: 1, at: ms, interval: INTERVAL_MIN, slowMs: SLOW_MS,
  apps: TARGETS.map((t) => appView(t, h, ms)),
  incidents: incidentView(incidents, ms),
}));
writeFileSync(new URL('feed.xml', site), feed(incidents, ms));

const down = [...alerts(res, incidents, ms), ...Object.entries(pres).filter(([, r]) => r.state === 'down').map(([k]) => k)];
writeFileSync(new URL('../alert.txt', import.meta.url), down.join('\n'));
for (const t of TARGETS) console.log(t.key.padEnd(9), res[t.key].state.padEnd(5), Math.round(res[t.key].ms) + ' ms', res[t.key].why || '');
for (const [k, r] of Object.entries(pres)) console.log(k.padEnd(9), r.state);
