// The status page's words, from the checker's data (data/status.json). No page parts here, only text and tones, so
// the tests can read every sentence. Times are Eastern, like the rest of Moonstep.

const TZ = 'America/New_York';
const tf = new Intl.DateTimeFormat('en-US', { timeZone: TZ, hour: 'numeric', minute: '2-digit' });
const df = new Intl.DateTimeFormat('en-US', { timeZone: TZ, month: 'short', day: 'numeric' });
const dayKey = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' });
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export const LATE_MS = 20 * 60000; // no check for this long: say so, never pretend
export const time = (ms) => tf.format(new Date(ms)).replace(/\s?([AP])M$/, (_, x) => ' ' + x.toLowerCase() + 'm');
export const day = (d) => { const [, m, dd] = d.split('-').map(Number); return MON[m - 1] + ' ' + dd; };
export const when = (ms, now) => (dayKey.format(new Date(ms)) === dayKey.format(new Date(now)) ? time(ms) : df.format(new Date(ms)) + ' at ' + time(ms));
export const mins = (n) => (n === 1 ? '1 minute' : n + ' minutes');
export function ago(ms, now) {
  const m = Math.max(0, Math.round((now - ms) / 60000));
  return m < 1 ? 'just now' : m === 1 ? '1 minute ago' : m < 60 ? m + ' minutes ago' : 'at ' + when(ms, now);
}
const names = (list) => (list.length < 3 ? list.join(' and ') : list.slice(0, -1).join(', ') + ' and ' + list[list.length - 1]);

// One day of one app: its tone for the bar, and the sentence for when you point at it.
export function dayTone(x) {
  if (!x.n) return 'none';
  return x.down ? 'down' : x.slow ? 'slow' : x.maint ? 'maint' : 'ok';
}
export function dayText(x) {
  if (!x.n) return day(x.d) + ': no checks yet';
  const parts = [];
  if (x.down) parts.push('down for ' + mins(x.down));
  if (x.slow) parts.push('slow for ' + mins(x.slow));
  if (x.maint) parts.push('planned maintenance, ' + mins(x.maint));
  return day(x.d) + ': ' + (parts.length ? parts.join(', ') : 'no problems');
}

export const PILL = { ok: 'Working', slow: 'Slow', down: 'Down', maint: 'Maintenance', none: 'Not checked yet' };
export const upText = (a) => (a.up == null ? 'No checks yet' : (Math.floor(a.up * 100) / 100).toFixed(2) + '% up');
export const speedText = (a) => (a.avgMs == null ? 'No checks yet today' : (a.avgMs / 1000).toFixed(1) + ' seconds on average today');
export function lastText(a) {
  if (a.up == null) return 'No checks yet.';
  if (!a.last) return 'None in the last 90 days.';
  const k = { down: 'down for ', slow: 'slow for ', maint: 'planned maintenance, ' }[a.last.kind];
  return day(a.last.d) + ': ' + k + mins(a.last.min) + '.';
}

// The big line at the top: the worst thing true right now, in one sentence, then what it means.
export function hero(st, now) {
  if (!st || !Array.isArray(st.apps) || !st.apps.some((a) => a.state !== 'none')) {
    return { tone: 'none', title: 'Checks start soon.', sub: 'This page fills in after the first round of checks.' };
  }
  if (now - st.at > LATE_MS) {
    return { tone: 'late', title: 'Our checks are running late.', sub: 'The last one was ' + ago(st.at, now) + '. The apps are probably fine, and this page catches up on its own.' };
  }
  const by = (s) => st.apps.filter((a) => a.state === s);
  const down = by('down'), slow = by('slow'), maint = by('maint');
  const others = (bad) => (bad.length < st.apps.length ? ' Every other app is working.' : '');
  if (down.length) {
    const first = Math.min(...down.map((a) => a.since || st.at));
    const title = down.length === st.apps.length ? 'Moonstep is down. We are on it.'
      : down.length === 1 ? down[0].name + ' is down. We are on it.' : names(down.map((a) => a.name)) + ' are down. We are on it.';
    return { tone: 'down', title, sub: 'Our checks found it at ' + when(first, now) + ', and the team is on it.' + others(down) };
  }
  if (slow.length) {
    const title = slow.length === 1 ? slow[0].name + ' is slow right now.' : names(slow.map((a) => a.name)) + ' are slow right now.';
    return { tone: 'slow', title, sub: 'It still works, just slower than it should. The team is on it.' + others(slow) };
  }
  const plannedNow = (st.incidents && st.incidents.planned || []).filter((i) => Date.parse(i.start) <= now);
  if (maint.length || plannedNow.length) {
    const list = maint.length ? maint.map((a) => a.name) : plannedNow.flatMap((i) => i.apps.map((k) => (st.apps.find((a) => a.key === k) || { name: k }).name));
    return { tone: 'maint', title: 'Planned maintenance on ' + names([...new Set(list)]) + '.', sub: 'It was posted ahead of time. Last check ' + ago(st.at, now) + '.' };
  }
  const open = st.incidents && st.incidents.open || [];
  if (open.length) return { tone: 'slow', title: 'Everything is answering. We are watching one issue.', sub: 'Details are just below. Last check ' + ago(st.at, now) + '.' };
  return { tone: 'ok', title: 'Everything is working.', sub: 'We check every app every ' + (st.interval || 5) + ' minutes. Last check ' + ago(st.at, now) + '.' };
}

// How an incident's update reads: the stage in a few words.
export const STAGE = { found: 'Found by our checks', looking: 'Looking into it', fixing: 'Fixing', watching: 'Watching', fixed: 'Fixed', planned: 'Planned', started: 'Started', done: 'Done' };
export function result(i) {
  const m = Math.max(1, Math.round((Date.parse(i.end) - Date.parse(i.start)) / 60000));
  const span = m < 120 ? mins(m) : Math.round(m / 60) + ' hours';
  return i.kind === 'maintenance' ? span + ' · Done as planned' : span + ' · Fixed';
}
