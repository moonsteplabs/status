import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hero, dayText, dayTone, upText, speedText, lastText, result, time, when, ago, LATE_MS } from '../site/assets/view.js';
import { sample } from '../dev/sample.mjs';

const NOW = Date.parse('2026-12-05T16:35:00-05:00');

test('the top line says the worst thing that is true right now', () => {
  assert.deepEqual([hero(null, NOW).tone, hero(null, NOW).title], ['none', 'Checks start soon.']);
  const ok = sample('ok', NOW);
  assert.deepEqual([hero(ok, NOW).tone, hero(ok, NOW).title], ['ok', 'Everything is working.']);
  assert.match(hero(ok, NOW).sub, /about every 5 minutes\. Last check 2 minutes ago\.$/, 'GitHub starts some runs late: about, not exactly');
  const down = sample('down', NOW);
  assert.deepEqual([hero(down, NOW).tone, hero(down, NOW).title], ['down', 'Stelly is down.']);
  assert.equal(hero(down, NOW).sub, 'Our checks found it at 4:12 pm and alerted the team. Every other app is working.');
  assert.equal(hero(sample('slow', NOW), NOW).title, 'Stelly is slow right now.');
  assert.equal(hero(sample('slow', NOW), NOW).sub, 'It still works, just slower than it should. Every other app is working.', 'slow sends no email, so the page never says the team is on it');
  const late = sample('late', NOW);
  // late (Tech, Dec 23, 2026): what the last check found, in the past, and when it ran
  assert.deepEqual([hero(late, NOW).tone, hero(late, NOW).title], ['late', 'Everything was working at our last check.'], 'never as if it were now');
  assert.equal(hero(late, NOW).sub, 'Our last check ran 47 minutes ago. Checks are running late, and this page catches up on its own when they run again.');
  assert.doesNotMatch(hero(late, NOW).sub, /fine/, 'with no checks the page cannot know the apps are fine');
  const lateDown = { ...down, at: NOW - 47 * 60000 };
  assert.deepEqual([hero(lateDown, NOW).tone, hero(lateDown, NOW).title], ['down', 'Stelly was down at our last check.'], 'a late round never hides an outage');
  assert.match(hero(lateDown, NOW).sub, /^That check alerted the team\. Our last check ran 47 minutes ago\./);
  const lateAll = { ...down, at: NOW - 47 * 60000, apps: down.apps.map((a) => ({ ...a, state: 'down' })) };
  assert.equal(hero(lateAll, NOW).title, 'Moonstep was down at our last check.');
  const lateTwo = { ...down, at: NOW - 47 * 60000, apps: down.apps.map((a) => (['stelly', 'social'].includes(a.key) ? { ...a, state: 'slow' } : { ...a, state: 'ok' })) };
  assert.equal(hero(lateTwo, NOW).title, 'Stelly and Tendessa were slow at our last check.');
  const lateMaint = { ...down, at: NOW - 47 * 60000, apps: down.apps.map((a) => ({ ...a, state: a.key === 'billing' ? 'maint' : 'ok' })) };
  assert.deepEqual([hero(lateMaint, NOW).tone, hero(lateMaint, NOW).title], ['maint', 'Planned maintenance on Billing was running at our last check.']);
  const lateDay = { ...down, at: NOW - 6 * 3600000, apps: down.apps.map((a) => ({ ...a, state: 'ok' })) };
  assert.match(hero(lateDay, NOW).sub, /^Our last check ran at 10:35 am\./, 'hours late: the time it ran');
  const all = { ...ok, apps: ok.apps.map((a) => ({ ...a, state: 'down', since: NOW - 60000 })) };
  assert.equal(hero(all, NOW).title, 'Moonstep is down.');
  assert.doesNotMatch(hero(all, NOW).sub, /Every other app/);
  const two = { ...ok, apps: ok.apps.map((a) => (['stelly', 'social'].includes(a.key) ? { ...a, state: 'down', since: NOW - 60000 } : a)) };
  assert.equal(hero(two, NOW).title, 'Stelly and Tendessa are down.');
  const maint = { ...ok, apps: ok.apps.map((a) => (a.key === 'billing' ? { ...a, state: 'maint' } : a)) };
  assert.equal(hero(maint, NOW).title, 'Planned maintenance on Billing.');
  assert.equal(hero({ ...ok, incidents: { ...ok.incidents, open: [{ id: 'x' }] } }, NOW).tone, 'slow');
  assert.equal(hero({ ...ok, incidents: { ...ok.incidents, open: [{ id: 'x' }] } }, NOW).title, 'Everything is answering. We are watching one issue.');
  assert.equal(hero({ ...ok, incidents: { ...ok.incidents, open: [{ id: 'x' }, { id: 'y' }] } }, NOW).title, 'Everything is answering. We are watching 2 issues.', 'two open issues never read as one');
  assert.equal(hero({ ...ok, at: NOW - 47 * 60000, incidents: { ...ok.incidents, open: [{ id: 'x' }, { id: 'y' }] } }, NOW).title, 'Everything was answering at our last check. We are watching 2 issues.');
  for (const s of ['ok', 'slow', 'down', 'maint', 'late', 'none']) {
    const h = hero(sample(s, NOW), NOW);
    assert.doesNotMatch(h.title + ' ' + h.sub, /\bon it\b|probably|(?<!about )every 5 minutes/, 'only what is true: ' + s);
  }
});

test('a day reads in plain words, and an empty day says it was not checked', () => {
  assert.equal(dayText({ d: '2026-12-02', n: 288, down: 0, slow: 14, maint: 0 }), 'Dec 2: slow for 14 minutes');
  assert.equal(dayText({ d: '2026-11-18', n: 288, down: 5, slow: 0, maint: 0 }), 'Nov 18: down for 5 minutes');
  assert.equal(dayText({ d: '2026-12-01', n: 288, down: 0, slow: 0, maint: 0 }), 'Dec 1: no problems');
  assert.equal(dayText({ d: '2026-10-01', n: 0, down: 0, slow: 0, maint: 0 }), 'Oct 1: no checks yet');
  assert.equal(dayText({ d: '2026-10-06', n: 1, down: 0, slow: 0, maint: 1 }), 'Oct 6: planned maintenance, 1 minute');
  assert.deepEqual(['ok', 'down', 'none'], [dayTone({ n: 1, down: 0, slow: 0, maint: 0 }), dayTone({ n: 1, down: 5, slow: 5, maint: 0 }), dayTone({ n: 0 })]);
});

test('uptime never rounds up to a perfect score it did not earn', () => {
  assert.equal(upText({ up: 99.9999 }), '99.99% up');
  assert.equal(upText({ up: 100 }), '100.00% up');
  assert.equal(upText({ up: null }), 'No checks yet');
  assert.equal(upText({ up: 99.5, up30: 98.25 }, 30), '98.25% up', 'a phone shows 30 days, so its uptime is for 30 days');
  assert.equal(upText({ up: 99.5, up30: 98.25 }, 90), '99.50% up');
  assert.equal(speedText({ avgMs: 640 }), '0.6 seconds on average today');
  assert.equal(lastText({ up: 100, last: null }), 'None in the last 90 days.');
  assert.equal(lastText({ up: 99, last: { d: '2026-12-02', kind: 'slow', min: 14 } }), 'Dec 2: slow for 14 minutes.');
});

test('times are Eastern, in the way people say them', () => {
  assert.equal(time(Date.parse('2026-12-05T21:12:00Z')), '4:12 pm');
  assert.equal(when(Date.parse('2026-12-02T21:12:00Z'), NOW), 'Dec 2 at 4:12 pm');
  assert.equal(ago(NOW - 120000, NOW), '2 minutes ago');
  assert.equal(ago(NOW - 3 * 3600000, NOW), 'at 1:35 pm', 'earlier today: at the time');
  assert.equal(ago(Date.parse('2026-12-03T21:35:00Z'), NOW), 'on Dec 3 at 4:35 pm', 'another day: on the day, never at Dec 3 at');
  assert.equal(result({ kind: 'slow', start: '2026-12-02T16:12:00-05:00', end: '2026-12-02T16:26:00-05:00' }), '14 minutes · Fixed');
  assert.equal(result({ kind: 'maintenance', start: '2026-10-06T02:00:00-04:00', end: '2026-10-06T02:20:00-04:00' }), '20 minutes · Done as planned');
  assert.ok(LATE_MS >= 3 * 5 * 60000, 'late means several missed rounds, not one slow run');
});
