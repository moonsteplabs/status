// The checker's rules, kept apart from the network so the tests can run them. Nothing here reads or sends anything.

export const KEEP_DAYS = 90;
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

// A planned maintenance window covering this app at this moment, from incidents.json.
export function inMaintenance(incidents, key, ms) {
  return (incidents || []).some((i) => i.kind === 'maintenance' && (i.apps || []).includes(key)
    && Date.parse(i.start) <= ms && (!i.end || ms < Date.parse(i.end)));
}

// Fold one round of checks into the history: minutes down, slow or in maintenance per app per day, how many checks,
// the time each answer took, and since when each app has been in its current state. Days past 90 drop off.
export function fold(history, round, ms, intervalMin, incidents) {
  const h = history && history.v === 1 ? structuredClone(history) : { v: 1, days: {}, now: {} };
  const day = etDay(ms);
  for (const [key, r] of Object.entries(round)) {
    const maint = r.state !== 'ok' && inMaintenance(incidents, key, ms);
    const state = maint ? 'maint' : r.state;
    const cell = ((h.days[day] = h.days[day] || {})[key] = h.days[day][key] || { n: 0, down: 0, slow: 0, maint: 0, ms: 0 });
    cell.n += 1;
    cell.ms += Math.round(r.ms || 0);
    if (state !== 'ok') cell[state] += intervalMin;
    const prev = h.now[key];
    h.now[key] = { state, ms: Math.round(r.ms || 0), since: prev && prev.state === state ? prev.since : ms };
  }
  const keep = new Set(lastDays(ms));
  for (const d of Object.keys(h.days)) if (!keep.has(d)) delete h.days[d];
  h.at = ms;
  h.interval = intervalMin;
  return h;
}

// What the page needs for one app: its state now, its last 90 days, uptime and speed, and its last problem.
export function appView(t, h, ms) {
  const days = lastDays(ms).map((d) => {
    const c = h.days[d] && h.days[d][t.key];
    return c ? { d, n: c.n, down: c.down, slow: c.slow, maint: c.maint } : { d, n: 0, down: 0, slow: 0, maint: 0 };
  });
  const checked = days.reduce((s, x) => s + x.n, 0);
  const downMin = days.reduce((s, x) => s + x.down, 0);
  const minutes = checked * (h.interval || 5);
  const today = h.days[etDay(ms)] && h.days[etDay(ms)][t.key];
  const last = [...days].reverse().find((x) => x.down || x.slow || x.maint) || null;
  const now = h.now[t.key] || { state: 'none', since: null, ms: 0 };
  return {
    key: t.key, name: t.name, where: t.where, what: t.what,
    state: now.state, since: now.since, ms: now.ms,
    up: minutes ? Math.max(0, 100 - (downMin / minutes) * 100) : null,
    avgMs: today && today.n ? Math.round(today.ms / today.n) : null,
    last: last ? { d: last.d, kind: last.down ? 'down' : last.slow ? 'slow' : 'maint', min: last.down || last.slow || last.maint } : null,
    days,
  };
}

// Incidents for the page: open now, planned ahead (two weeks), and the past 90 days, newest first.
export function incidentView(incidents, ms) {
  const keep = Date.parse(lastDays(ms)[0] + 'T00:00:00-05:00');
  const all = (incidents || []).slice().sort((a, b) => Date.parse(b.start) - Date.parse(a.start));
  const started = (i) => Date.parse(i.start) <= ms;
  const ended = (i) => i.end != null && Date.parse(i.end) <= ms;
  return {
    open: all.filter((i) => i.kind !== 'maintenance' && started(i) && !ended(i)),
    // planned maintenance: on now, or starting within two weeks
    planned: all.filter((i) => i.kind === 'maintenance' && !ended(i) && Date.parse(i.start) - ms < 14 * 86400000),
    past: all.filter((i) => ended(i) && Date.parse(i.start) >= keep),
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
    if (!Array.isArray(i.updates) || i.updates.some((u) => !u || !Number.isFinite(Date.parse(u.at)) || typeof u.text !== 'string' || !u.text.trim())) bad.push(at + ': each update has an at and a text');
  }
  return bad;
}
