// The checker's rules, kept apart from the network so the tests can run them. Nothing here reads or sends anything.

export const KEEP_DAYS = 90;
export const CAP_MIN = 15; // the most one round can count for: time nobody checked is neither up nor down
const RANK = { ok: 0, slow: 1, down: 2 };

// One request's answer against what it should be: down when it fails, slow when it is right but slow, else ok.
export function judgeOne(check, got, slowMs) {
  if (!got || got.error) return { state: 'down', ms: got && got.ms, why: got && got.error ? got.error : 'no answer' };
  if (!check.expect.includes(got.status)) return { state: 'down', ms: got.ms, why: 'answered ' + got.status };
  if (check.contains && !String(got.body || '').includes(check.contains)) return { state: 'down', ms: got.ms, why: 'answered with the wrong page' };
  return { state: got.ms > slowMs ? 'slow' : 'ok', ms: got.ms, why: got.ms > slowMs ? 'took ' + (got.ms / 1000).toFixed(1) + ' seconds' : '' };
}

// An app is as bad as its worst check, and as slow as its slowest.
export function judgeApp(results) {
  return results.reduce((a, r) => ({
    state: RANK[r.state] > RANK[a.state] ? r.state : a.state,
    ms: Math.max(a.ms || 0, r.ms || 0),
    why: RANK[r.state] > RANK[a.state] ? r.why : a.why,
  }), { state: 'ok', ms: 0, why: '' });
}

// Two misses in a row: a second look a minute later decides. The better of the two counts, so a blip is not news.
export function twoInARow(first, second) {
  if (first.state === 'ok' || !second) return first;
  return RANK[second.state] <= RANK[first.state] ? second : first;
}

// The day in Detroit for a moment, as 2026-12-05: the page and its days run on Eastern time.
export function etDay(ms) {
  const p = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date(ms));
  const g = (t) => p.find((x) => x.type === t).value;
  return `${g('year')}-${g('month')}-${g('day')}`;
}

// The last n days ending on the day of ms, oldest first.
export function lastDays(ms, n = KEEP_DAYS) {
  const out = [];
  const [y, m, d] = etDay(ms).split('-').map(Number);
  for (let i = n - 1; i >= 0; i--) {
    const t = new Date(Date.UTC(y, m - 1, d - i, 12));
    out.push(t.toISOString().slice(0, 10));
  }
  return out;
}

// A planned maintenance window covering this app at this moment, from incidents.json. A window with no end covers
// nothing, so a missing end can never switch the alerts off for good.
export function inMaintenance(incidents, key, ms) {
  return (incidents || []).some((i) => i.kind === 'maintenance' && (i.apps || []).includes(key)
    && i.end != null && Date.parse(i.start) <= ms && ms < Date.parse(i.end));
}

// The minutes one round stands for: the real time since the round before, so a late run or an extra one (a push to
// main) counts what really passed. A long gap counts at most CAP_MIN. The very first round counts one interval.
export function roundMinutes(prevAt, ms, intervalMin) {
  if (!Number.isFinite(prevAt)) return intervalMin;
  return Math.min(CAP_MIN, Math.max(1, Math.round((ms - prevAt) / 60000)));
}

// Fold one round of checks into the history: minutes checked, down, slow or in maintenance per app per day, how many
// checks, the time each answer took, and since when each app has been in its current state. Days past 90 drop off.
export function fold(history, round, ms, intervalMin, incidents) {
  const h = history && history.v === 1 ? structuredClone(history) : { v: 1, days: {}, now: {} };
  const day = etDay(ms);
  const minutes = roundMinutes(h.at, ms, intervalMin);
  for (const [key, r] of Object.entries(round)) {
    const maint = r.state !== 'ok' && inMaintenance(incidents, key, ms);
    const state = maint ? 'maint' : r.state;
    const cell = ((h.days[day] = h.days[day] || {})[key] = h.days[day][key] || { n: 0, min: 0, down: 0, slow: 0, maint: 0, ms: 0 });
    cell.n += 1;
    cell.min = (cell.min || 0) + minutes;
    cell.ms += Math.round(r.ms || 0);
    if (state !== 'ok') cell[state] += minutes;
    const prev = h.now[key];
    h.now[key] = { state, ms: Math.round(r.ms || 0), since: prev && prev.state === state ? prev.since : ms };
  }
  const keep = new Set(lastDays(ms));
  for (const d of Object.keys(h.days)) if (!keep.has(d)) delete h.days[d];
  h.at = ms;
  h.interval = intervalMin;
  return h;
}

// Uptime over some days: the minutes down out of the minutes checked. Never rounded here; the page rounds down.
export function uptime(days) {
  const checked = days.reduce((s, x) => s + x.min, 0);
  const down = days.reduce((s, x) => s + x.down, 0);
  return checked ? Math.max(0, 100 - (down / checked) * 100) : null;
}

// What the page needs for one app: its state now, its last 90 days, uptime (90 and 30 days), speed and last problem.
export function appView(t, h, ms) {
  const days = lastDays(ms).map((d) => {
    const c = h.days[d] && h.days[d][t.key];
    return c ? { d, n: c.n, min: c.min != null ? c.min : c.n * (h.interval || 5), down: c.down, slow: c.slow, maint: c.maint }
      : { d, n: 0, min: 0, down: 0, slow: 0, maint: 0 };
  });
  const today = h.days[etDay(ms)] && h.days[etDay(ms)][t.key];
  const last = [...days].reverse().find((x) => x.down || x.slow || x.maint) || null;
  const now = h.now[t.key] || { state: 'none', since: null, ms: 0 };
  return {
    key: t.key, name: t.name, where: t.where, what: t.what,
    state: now.state, since: now.since, ms: now.ms,
    up: uptime(days),
    up30: uptime(days.slice(-30)),
    avgMs: today && today.n ? Math.round(today.ms / today.n) : null,
    last: last ? { d: last.d, kind: last.down ? 'down' : last.slow ? 'slow' : 'maint', min: last.down || last.slow || last.maint } : null,
    days,
  };
}

// Incidents for the page: open now, planned ahead (two weeks), and the past 90 days, newest first.
export function incidentView(incidents, ms) {
  const first = lastDays(ms)[0]; // the first of the 90 days, Eastern, whatever the clocks did
  const all = (incidents || []).slice().sort((a, b) => Date.parse(b.start) - Date.parse(a.start));
  const started = (i) => Date.parse(i.start) <= ms;
  const ended = (i) => i.end != null && Date.parse(i.end) <= ms;
  return {
    open: all.filter((i) => i.kind !== 'maintenance' && started(i) && !ended(i)),
    // planned maintenance: on now, or starting within two weeks
    planned: all.filter((i) => i.kind === 'maintenance' && !ended(i) && Date.parse(i.start) - ms < 14 * 86400000),
    past: all.filter((i) => ended(i) && etDay(Date.parse(i.start)) >= first),
  };
}

// The check rounds that alert the team: anything down that is not in planned maintenance.
export const alerts = (round, incidents, ms) => Object.entries(round)
  .filter(([key, r]) => r.state === 'down' && !inMaintenance(incidents, key, ms)).map(([key]) => key);

// incidents.json, checked before every run so a typo never takes the page down: one list, each entry with an id,
// a kind, the apps it touches, a start, a title and its updates in order.
export function checkIncidents(doc, keys) {
  const bad = [];
  if (!doc || !Array.isArray(doc.incidents)) return ['incidents.json needs an incidents list'];
  const ids = new Set();
  for (const i of doc.incidents) {
    const at = i && i.id ? i.id : '(no id)';
    if (!i || typeof i.id !== 'string' || !/^[a-z0-9-]{3,60}$/.test(i.id)) bad.push(at + ': id is lower case words joined by -');
    if (ids.has(i.id)) bad.push(at + ': id used twice');
    ids.add(i.id);
    if (!['down', 'slow', 'maintenance'].includes(i.kind)) bad.push(at + ': kind is down, slow or maintenance');
    if (!Array.isArray(i.apps) || !i.apps.length || i.apps.some((k) => !keys.includes(k))) bad.push(at + ': apps must be among ' + keys.join(', '));
    if (typeof i.title !== 'string' || !i.title.trim()) bad.push(at + ': needs a title');
    if (!Number.isFinite(Date.parse(i.start))) bad.push(at + ': start is a date and time like 2026-12-02T16:12:00-05:00');
    if (i.end != null && !(Date.parse(i.end) >= Date.parse(i.start))) bad.push(at + ': end comes after start');
    if (i.kind === 'maintenance' && !(Date.parse(i.end) - Date.parse(i.start) <= 24 * 3600000)) bad.push(at + ': maintenance needs an end, at most 24 hours after its start');
    if (!Array.isArray(i.updates) || i.updates.some((u) => !u || !Number.isFinite(Date.parse(u.at)) || typeof u.text !== 'string' || !u.text.trim())) bad.push(at + ': each update has an at and a text');
  }
  return bad;
}

// The live history, from the answer to reading data/history.json ({ status, text }, or null for no answer). Anything
// but a good history stops the run, so a renamed repository, a Pages hiccup or a wrong address never wipes 90 days.
// Only a person starts over: the Start a fresh history option when running the workflow by hand, and only on a 404.
export function historyFrom(answer, fresh) {
  if (!answer) throw new Error('could not read the live history (no answer); not publishing, so nothing is wiped');
  if (answer.status === 404) {
    if (fresh) return null;
    throw new Error('no live history found; not publishing. First run ever: run the workflow by hand with Start a fresh history. Otherwise restore from a backup (AGENTS.md)');
  }
  if (answer.status !== 200) throw new Error('could not read the live history (' + answer.status + '); not publishing, so nothing is wiped');
  let h;
  try { h = JSON.parse(answer.text); } catch { throw new Error('the live history is not readable; not publishing'); }
  if (!h || h.v !== 1 || !h.days || typeof h.days !== 'object' || !h.now || typeof h.now !== 'object') {
    throw new Error('the live history is in a shape this checker does not know; not publishing');
  }
  return h;
}

// Private checks, from the PRIVATE_CHECKS secret: a JSON list of { "label", "url", "expect", "contains" }. They are
// numbered in order (private-1, private-2), and only the numbers are ever printed: the run log of a public repository
// is public, so a label or an address never appears there. A secret that does not read right is an alert of its own,
// so a typo never switches a check off without anyone knowing.
// expected (the PRIVATE_CHECKS_EXPECTED repo variable) is how many there should be: a deleted or renamed secret, or a
// lost entry, is then an alert too, not a quiet zero.
export function parsePrivate(raw, expected) {
  const want = expected == null || String(expected).trim() === '' ? null : Number(expected);
  const r = readPrivate(raw);
  if (want != null && (!Number.isInteger(want) || r.checks.length !== want)) {
    r.bad.push('expected ' + String(expected).trim() + ' private check' + (want === 1 ? '' : 's') + ', found ' + r.checks.length + ' that read right');
  }
  return r;
}

function readPrivate(raw) {
  if (raw == null || String(raw).trim() === '') return { checks: [], bad: [] };
  let list;
  try { list = JSON.parse(raw); } catch { return { checks: [], bad: ['PRIVATE_CHECKS is not valid JSON'] }; }
  if (!Array.isArray(list)) return { checks: [], bad: ['PRIVATE_CHECKS is a list: [ { ... } ]'] };
  if (!list.length) return { checks: [], bad: ['PRIVATE_CHECKS is set but lists nothing'] };
  const checks = [];
  const bad = [];
  list.forEach((c, i) => {
    const why = !c || typeof c !== 'object' || Array.isArray(c) ? 'is not an entry'
      : typeof c.url !== 'string' || !/^https:\/\/\S+$/.test(c.url) ? 'needs an https url'
        : !Array.isArray(c.expect) || !c.expect.length || c.expect.some((x) => !Number.isInteger(x)) ? 'expect is a list of answers like [200]'
          : c.contains != null && typeof c.contains !== 'string' ? 'contains is the words to find'
            : '';
    if (why) bad.push('private-' + (i + 1) + ' ' + why);
    else checks.push({ key: 'private-' + (i + 1), checks: [{ url: c.url, expect: c.expect, contains: c.contains }] });
  });
  return { checks, bad };
}

// Everything one run writes, from what it read and what it found: the history, the page's data, the alert and the
// log. Private checks reach only the alert and the log, by number.
export function buildRun({ prev, round, privateRound = {}, privateBad = [], ms, incidents, targets, interval, slowMs }) {
  const history = fold(prev, round, ms, interval, incidents);
  const status = {
    v: 1, at: ms, interval, slowMs,
    apps: targets.map((t) => appView(t, history, ms)),
    incidents: incidentView(incidents, ms),
  };
  const down = [
    ...alerts(round, incidents, ms),
    ...Object.entries(privateRound).filter(([, r]) => r.state === 'down').map(([k]) => k),
    ...(privateBad.length ? ['private-checks-setup'] : []),
  ];
  const log = [
    ...targets.map((t) => [t.key.padEnd(10), round[t.key].state.padEnd(5), Math.round(round[t.key].ms || 0) + ' ms', round[t.key].why || ''].join(' ').trim()),
    ...Object.entries(privateRound).map(([k, r]) => k.padEnd(10) + ' ' + r.state),
    'private checks running: ' + Object.keys(privateRound).length,
    ...privateBad.map((b) => 'private checks setup: ' + b),
  ];
  return { history, status, alert: down.join('\n'), log };
}
