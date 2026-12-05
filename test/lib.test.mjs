import { test } from 'node:test';
import assert from 'node:assert/strict';
import { judgeOne, judgeApp, twoInARow, etDay, lastDays, fold, appView, incidentView, alerts, checkIncidents, inMaintenance, roundMinutes, historyFrom, parsePrivate, buildRun } from '../check/lib.mjs';
import { TARGETS } from '../check/targets.mjs';

const C = { url: 'https://x', expect: [200], contains: 'Moonstep' };
const T0 = Date.parse('2026-12-05T16:35:00-05:00');

test('one check: down when it fails or answers wrong, slow past 3 seconds, else ok', () => {
  assert.equal(judgeOne(C, { error: 'could not connect', ms: 10 }, 3000).state, 'down');
  assert.equal(judgeOne(C, { status: 500, body: 'Moonstep', ms: 10 }, 3000).state, 'down');
  assert.equal(judgeOne(C, { status: 200, body: 'Some other page', ms: 10 }, 3000).state, 'down');
  assert.equal(judgeOne(C, { status: 200, body: 'Moonstep Labs', ms: 3200 }, 3000).state, 'slow');
  assert.equal(judgeOne(C, { status: 200, body: 'Moonstep Labs', ms: 300 }, 3000).state, 'ok');
  const db = TARGETS.find((t) => t.key === 'stelly').checks.find((c) => /firestore/.test(c.url));
  const no = '{"error":{"code":403,"message":"Missing or insufficient permissions.","status":"PERMISSION_DENIED"}}';
  assert.equal(judgeOne(db, { status: 403, body: no, ms: 1 }, 3000).state, 'ok', 'a database whose rules say no is a database that answers');
  assert.equal(judgeOne(db, { status: 403, body: '{"error":{"code":403,"message":"Cloud Firestore API has not been used in project x before or it is disabled.","status":"PERMISSION_DENIED"}}', ms: 1 }, 3000).state, 'down', 'a switched-off service is down');
  assert.equal(judgeOne(db, { status: 404, body: '{"error":{}}', ms: 1 }, 3000).state, 'down');
  assert.equal(judgeOne(db, { status: 200, body: no, ms: 1 }, 3000).state, 'down', 'a document anyone can read is a problem, not a pass');
});

test('an app is as bad as its worst check and as slow as its slowest', () => {
  const r = judgeApp([{ state: 'ok', ms: 100 }, { state: 'slow', ms: 3500, why: 'took 3.5 seconds' }, { state: 'ok', ms: 200 }]);
  assert.deepEqual([r.state, r.ms], ['slow', 3500]);
  assert.equal(judgeApp([{ state: 'slow', ms: 1 }, { state: 'down', ms: 2, why: 'no answer' }]).state, 'down');
});

test('two misses in a row: a blip is not news, two misses are', () => {
  assert.equal(twoInARow({ state: 'down' }, { state: 'ok' }).state, 'ok');
  assert.equal(twoInARow({ state: 'down' }, { state: 'down' }).state, 'down');
  assert.equal(twoInARow({ state: 'down' }, { state: 'slow' }).state, 'slow');
  assert.equal(twoInARow({ state: 'slow' }, { state: 'down' }).state, 'slow');
  assert.equal(twoInARow({ state: 'ok' }, undefined).state, 'ok');
});

test('days run on Eastern time, across the clock changes, and the window is 90 days ending today', () => {
  assert.equal(etDay(Date.parse('2026-12-06T04:30:00Z')), '2026-12-05');
  assert.equal(etDay(Date.parse('2026-12-06T05:30:00Z')), '2026-12-06');
  assert.equal(etDay(Date.parse('2027-03-14T06:59:00Z')), '2027-03-14');
  assert.equal(etDay(Date.parse('2026-11-01T04:30:00Z')), '2026-11-01');
  const d = lastDays(T0);
  assert.equal(d.length, 90);
  assert.equal(d[89], '2026-12-05');
  assert.equal(d[0], '2026-09-07');
  assert.equal(new Set(d).size, 90);
});

test('a round adds 5 minutes to what went wrong, keeps "since", and drops days past 90', () => {
  let h = fold(null, { web: { state: 'ok', ms: 400 }, stelly: { state: 'down', ms: 10000 } }, T0, 5, []);
  h = fold(h, { web: { state: 'slow', ms: 3400 }, stelly: { state: 'down', ms: 10000 } }, T0 + 300000, 5, []);
  const c = h.days['2026-12-05'];
  assert.deepEqual([c.web.n, c.web.slow, c.web.down, c.stelly.down], [2, 5, 0, 10]);
  assert.equal(h.now.stelly.since, T0, 'still down since the first miss');
  assert.equal(h.now.web.since, T0 + 300000, 'slow since this round');
  h.days['2026-08-01'] = { web: { n: 1, down: 5, slow: 0, maint: 0, ms: 1 } };
  h = fold(h, { web: { state: 'ok', ms: 1 } }, T0 + 600000, 5, []);
  assert.ok(!h.days['2026-08-01'], 'older than 90 days is gone');
});

test('planned maintenance is counted as maintenance and never alerts', () => {
  const inc = [{ id: 'm1', kind: 'maintenance', apps: ['billing'], title: 'x', start: '2026-12-05T16:00:00-05:00', end: '2026-12-05T17:00:00-05:00', updates: [] }];
  assert.ok(inMaintenance(inc, 'billing', T0));
  assert.ok(!inMaintenance(inc, 'stelly', T0));
  const h = fold(null, { billing: { state: 'down', ms: 1 } }, T0, 5, inc);
  assert.deepEqual([h.days['2026-12-05'].billing.maint, h.days['2026-12-05'].billing.down, h.now.billing.state], [5, 0, 'maint']);
  assert.deepEqual(alerts({ billing: { state: 'down' }, stelly: { state: 'down' }, web: { state: 'slow' } }, inc, T0), ['stelly']);
});

test('an app on the page: uptime from the minutes checked, speed today, last problem, 90 days', () => {
  let h = null;
  for (let i = 0; i < 12; i++) h = fold(h, { stelly: { state: i === 5 ? 'down' : 'ok', ms: 500 } }, T0 + i * 300000, 5, []);
  const a = appView(TARGETS.find((t) => t.key === 'stelly'), h, T0 + 11 * 300000);
  assert.equal(a.days.length, 90);
  assert.equal(Math.round(a.up * 1000) / 1000, Math.round((100 - 5 / 60 * 100) * 1000) / 1000);
  assert.equal(a.avgMs, 500);
  assert.deepEqual(a.last, { d: '2026-12-05', kind: 'down', min: 5 });
  const none = appView(TARGETS[0], { v: 1, days: {}, now: {} }, T0);
  assert.deepEqual([none.state, none.up, none.last], ['none', null, null]);
});

test('incidents: open now, planned within two weeks, past 90 days, newest first', () => {
  const I = (id, kind, start, end) => ({ id, kind, apps: ['web'], title: id, start, end, updates: [] });
  const list = [
    I('old', 'down', '2026-08-01T10:00:00-04:00', '2026-08-01T10:10:00-04:00'),
    I('past', 'slow', '2026-12-02T16:12:00-05:00', '2026-12-02T16:26:00-05:00'),
    I('open', 'down', '2026-12-05T16:12:00-05:00', null),
    I('soon', 'maintenance', '2026-12-13T02:00:00-05:00', '2026-12-13T02:30:00-05:00'),
    I('later', 'maintenance', '2027-01-30T02:00:00-05:00', '2027-01-30T02:30:00-05:00'),
  ];
  const v = incidentView(list, T0);
  assert.deepEqual(v.open.map((i) => i.id), ['open']);
  assert.deepEqual(v.planned.map((i) => i.id), ['soon']);
  assert.deepEqual(v.past.map((i) => i.id), ['past']);
});

test('incidents.json is checked so a typo never takes the page down', () => {
  const keys = TARGETS.map((t) => t.key);
  const ok = { id: 'stelly-slow', kind: 'slow', apps: ['stelly'], title: 'Stelly is slow', start: '2026-12-05T16:12:00-05:00', updates: [{ at: '2026-12-05T16:20:00-05:00', stage: 'looking', text: 'Looking into it.' }] };
  assert.deepEqual(checkIncidents({ incidents: [ok] }, keys), []);
  assert.ok(checkIncidents({}, keys).length);
  assert.ok(checkIncidents({ incidents: [{ ...ok, kind: 'broken' }] }, keys).length);
  assert.ok(checkIncidents({ incidents: [{ ...ok, apps: ['todos'] }] }, keys).length, 'only the apps on the page');
  assert.ok(checkIncidents({ incidents: [{ ...ok, start: 'yesterday' }] }, keys).length);
  assert.ok(checkIncidents({ incidents: [{ ...ok, end: '2026-12-01T00:00:00-05:00' }] }, keys).length, 'end before start');
  assert.ok(checkIncidents({ incidents: [ok, ok] }, keys).length, 'same id twice');
  assert.ok(checkIncidents({ incidents: [{ ...ok, updates: [{ at: 'x', text: '' }] }] }, keys).length);
});

test('a round counts the real minutes since the last one, at most 15, so late or extra runs never skew the count', () => {
  assert.equal(roundMinutes(undefined, T0, 5), 5, 'the very first round counts one interval');
  assert.equal(roundMinutes(T0, T0 + 12 * 60000, 5), 12);
  assert.equal(roundMinutes(T0, T0 + 60 * 60000, 5), 15, 'time nobody checked is neither up nor down');
  assert.equal(roundMinutes(T0, T0 + 50000, 5), 1, 'a push right after a scheduled run counts about a minute, not 5');
  // GitHub starts runs 12 minutes apart while Stelly is down for about 36 minutes.
  let h = fold(null, { stelly: { state: 'ok', ms: 1 } }, T0, 5, []);
  for (const m of [12, 24, 36]) h = fold(h, { stelly: { state: 'down', ms: 1 } }, T0 + m * 60000, 5, []);
  h = fold(h, { stelly: { state: 'ok', ms: 1 } }, T0 + 41 * 60000, 5, []);
  const c = h.days['2026-12-05'].stelly;
  assert.deepEqual([c.down, c.min, c.n], [36, 5 + 36 + 5, 5]);
  const a = appView(TARGETS.find((t) => t.key === 'stelly'), h, T0 + 41 * 60000);
  assert.equal(a.up, 100 - (36 / 46) * 100, 'uptime from the same minutes');
  assert.equal(a.up30, a.up);
});

test('a maintenance window needs an end: without one it covers nothing and incidents.json is refused', () => {
  const open = [{ id: 'billing-nov-1', kind: 'maintenance', apps: ['billing'], title: 'x', start: '2026-11-01T02:00:00-05:00', updates: [] }];
  assert.ok(!inMaintenance(open, 'billing', T0));
  assert.deepEqual(alerts({ billing: { state: 'down' } }, open, T0), ['billing'], 'a real outage a month later still alerts');
  assert.equal(fold(null, { billing: { state: 'down', ms: 1 } }, T0, 5, open).now.billing.state, 'down');
  const keys = TARGETS.map((t) => t.key);
  assert.ok(checkIncidents({ incidents: open }, keys).some((b) => /maintenance needs an end/.test(b)));
  assert.ok(checkIncidents({ incidents: [{ ...open[0], end: '2026-11-03T02:00:00-05:00' }] }, keys).length, 'longer than 24 hours');
  assert.deepEqual(checkIncidents({ incidents: [{ ...open[0], end: '2026-11-01T02:30:00-05:00' }] }, keys), []);
});

test('the 90-day list of past problems starts at midnight Eastern, summer or winter', () => {
  const I = (id, start, end) => ({ id, kind: 'down', apps: ['web'], title: id, start, end, updates: [] });
  const v = incidentView([I('edge', '2026-09-07T00:30:00-04:00', '2026-09-07T00:40:00-04:00'), I('before', '2026-09-06T23:50:00-04:00', '2026-09-06T23:55:00-04:00')], T0);
  assert.deepEqual(v.past.map((i) => i.id), ['edge']);
});

test('the history is never wiped: only a good history, or a fresh start a person asked for when there is none', () => {
  const good = JSON.stringify({ v: 1, days: {}, now: {}, at: T0 });
  assert.equal(historyFrom({ status: 200, text: good }, false).at, T0);
  assert.throws(() => historyFrom({ status: 404, text: '' }, false), /no live history/, 'a 404 is not a first run unless a person says so');
  assert.equal(historyFrom({ status: 404, text: '' }, true), null, 'the first run, asked for by hand');
  assert.equal(historyFrom({ status: 200, text: good }, true).at, T0, 'a fresh start never replaces a history that exists');
  assert.throws(() => historyFrom(null, true), /no answer/);
  assert.throws(() => historyFrom({ status: 500, text: '' }, true), /500/);
  assert.throws(() => historyFrom({ status: 200, text: '{"v":2}' }, false), /shape/);
  assert.throws(() => historyFrom({ status: 200, text: '<html>' }, false), /not readable/);
});

test('private checks: a typo is an alert of its own, never a check that quietly stops', () => {
  assert.deepEqual(parsePrivate(undefined), { checks: [], bad: [] });
  assert.deepEqual(parsePrivate(''), { checks: [], bad: [] });
  const one = { label: 'a', url: 'https://example.org/x', expect: [200], contains: 'Moonstep' };
  const ok = parsePrivate(JSON.stringify([one]));
  assert.deepEqual([ok.bad, ok.checks.map((c) => c.key), ok.checks[0].checks[0].url], [[], ['private-1'], one.url]);
  assert.ok(!JSON.stringify(ok.checks).includes('"a"'), 'the label stays in the secret');
  assert.match(parsePrivate(JSON.stringify([one]).replace(']', ',]')).bad[0], /not valid JSON/, 'a trailing comma');
  const two = parsePrivate(JSON.stringify([one, { ...one, expect: 200 }]));
  assert.deepEqual([two.checks.length, two.bad], [1, ['private-2 expect is a list of answers like [200]']]);
  assert.match(parsePrivate('[]').bad[0], /lists nothing/);
  assert.match(parsePrivate('{"url":"https://x"}').bad[0], /is a list/);
  assert.match(parsePrivate(JSON.stringify([{ ...one, url: 'http://x' }])).bad[0], /https/);
  for (const r of [two, parsePrivate(JSON.stringify([{ ...one, url: 'ftp://secret.example' }]))]) assert.doesNotMatch(r.bad.join(' '), /example/, 'no address in a message');
});

test('a run: private checks reach only the alert and the log, by number; public data and history never hold them', () => {
  const secretUrl = 'https://private-app.example.org/secret';
  const priv = parsePrivate(JSON.stringify([{ label: 'someones-app', url: secretUrl, expect: [200] }, { url: 'nope', expect: [200] }]));
  const round = Object.fromEntries(TARGETS.map((t) => [t.key, { state: 'ok', ms: 300, why: '' }]));
  round.stelly = { state: 'down', ms: 10000, why: 'no answer in 10 seconds' };
  const run = buildRun({ prev: null, round, privateRound: { 'private-1': { state: 'down', ms: 1, why: 'answered 500' } }, privateBad: priv.bad, ms: T0, incidents: [], targets: TARGETS, interval: 5, slowMs: 3000 });
  const pub = JSON.stringify(run.status) + JSON.stringify(run.history);
  assert.doesNotMatch(pub, /private|someones|example\.org/);
  assert.doesNotMatch(run.log.join('\n'), /someones|example\.org|secret/);
  assert.deepEqual(run.alert.split('\n'), ['stelly', 'private-1', 'private-checks-setup']);
  assert.ok(run.log.includes('private checks running: 1'));
  assert.ok(run.log.some((l) => /private-2 needs an https url/.test(l)));
  assert.equal(buildRun({ prev: null, round, ms: T0, incidents: [], targets: TARGETS, interval: 5, slowMs: 3000 }).alert, 'stelly');
  assert.equal(run.status.apps.find((a) => a.key === 'stelly').state, 'down');
});

test('private checks: the expected count catches a deleted or renamed secret', () => {
  const one = JSON.stringify([{ url: 'https://example.org/x', expect: [200] }]);
  assert.deepEqual(parsePrivate(one, '1').bad, []);
  assert.deepEqual(parsePrivate(one, '').bad, [], 'no expected count set: as before');
  assert.match(parsePrivate(undefined, '1').bad[0], /expected 1 private checks, found 0/, 'the secret is gone');
  assert.match(parsePrivate(one, '2').bad.join(' '), /expected 2/);
  assert.match(parsePrivate(one, 'two').bad.join(' '), /expected two/);
});
