import { test } from 'node:test';
import assert from 'node:assert/strict';
import { judgeOne, judgeApp, twoInARow, etDay, lastDays, fold, appView, incidentView, alerts, checkIncidents, inMaintenance } from '../check/lib.mjs';
import { TARGETS } from '../check/targets.mjs';

const C = { url: 'https://x', expect: [200], contains: 'Moonstep' };
const T0 = Date.parse('2026-12-05T16:35:00-05:00');

test('one check: down when it fails or answers wrong, slow past 3 seconds, else ok', () => {
  assert.equal(judgeOne(C, { error: 'could not connect', ms: 10 }, 3000).state, 'down');
  assert.equal(judgeOne(C, { status: 500, body: 'Moonstep', ms: 10 }, 3000).state, 'down');
  assert.equal(judgeOne(C, { status: 200, body: 'Some other page', ms: 10 }, 3000).state, 'down');
  assert.equal(judgeOne(C, { status: 200, body: 'Moonstep Labs', ms: 3200 }, 3000).state, 'slow');
  assert.equal(judgeOne(C, { status: 200, body: 'Moonstep Labs', ms: 300 }, 3000).state, 'ok');
  assert.equal(judgeOne({ url: 'x', expect: [403, 404], contains: '"error"' }, { status: 403, body: '{"error":{}}', ms: 1 }, 3000).state, 'ok', 'a database that says no is a database that answers');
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
