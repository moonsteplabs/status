// Local preview only: made-up data so the page can be seen in every state. Never published: site/data is ignored by
// git, and the live checker writes its own. npm run sample [ok|slow|down|maint|late|none]
import { writeFileSync, mkdirSync } from 'node:fs';
import { TARGETS, INTERVAL_MIN } from '../check/targets.mjs';
import { fold, appView, incidentView, etDay } from '../check/lib.mjs';

export function sample(state = 'ok', now = Date.parse('2026-12-05T16:35:00-05:00')) {
  const at = (ago, hh = 16, mm = 12) => { const d = new Date(now - ago * 86400000); return Date.parse(etDay(d.getTime()) + `T${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}:00-05:00`); };
  const ev = { web: [[40, 'slow', 3]], signin: [[17, 'down', 6]], stelly: [[3, 'slow', 14]], billing: [[60, 'maint', 20]] };
  const incidents = [
    { id: 'stelly-slow-dec-2', kind: 'slow', apps: ['stelly'], title: 'Stelly was slow to open', start: new Date(at(3)).toISOString(), end: new Date(at(3) + 14 * 60000).toISOString(), story: 'Stelly took up to 6 seconds to open. A database lookup had grown slow; we sped it up so it will not come back. Nothing was lost.', updates: [{ at: new Date(at(3) + 14 * 60000).toISOString(), stage: 'fixed', text: 'Fixed. Stelly opens in under a second again.' }] },
    { id: 'signin-nov-18', kind: 'down', apps: ['signin'], title: 'Sign-in failed for some people', start: new Date(at(17)).toISOString(), end: new Date(at(17) + 6 * 60000).toISOString(), story: 'Google’s sign-in service had a short outage. Once it came back, everyone could sign in again. Nothing was lost.', updates: [{ at: new Date(at(17) + 6 * 60000).toISOString(), stage: 'fixed', text: 'Fixed. Sign-in works again.' }] },
    { id: 'billing-maintenance-oct-6', kind: 'maintenance', apps: ['billing'], title: 'Planned maintenance on Billing', start: new Date(at(60, 2, 0)).toISOString(), end: new Date(at(60, 2, 20)).toISOString(), story: 'Plans and payments paused for 20 minutes, as posted a week ahead. Every app kept working.', updates: [{ at: new Date(at(60, 2, 20)).toISOString(), stage: 'done', text: 'Done. Plans and payments are back.' }] },
  ];
  if (state === 'down' || state === 'slow') incidents.push({ id: 'stelly-now', kind: state, apps: ['stelly'], title: state === 'down' ? 'Stelly will not open for some people' : 'Stelly is slow to open', start: new Date(now - 23 * 60000).toISOString(), updates: [
    { at: new Date(now - 23 * 60000).toISOString(), stage: 'found', text: state === 'down' ? 'Our checks saw Stelly stop answering twice in a row, and the team was alerted.' : 'Our checks saw Stelly open slower than 3 seconds twice in a row.' },
    { at: new Date(now - 16 * 60000).toISOString(), stage: 'looking', text: state === 'down' ? 'We know Stelly will not open for some people. Every other app is fine.' : 'Stelly takes about 5 seconds to open instead of under 1. It still saves everything.' },
    ...(state === 'down' ? [{ at: new Date(now).toISOString(), stage: 'fixing', text: 'We found the cause, a settings change to Stelly’s database, and we are undoing it now.' }] : []),
  ] });
  if (state === 'maint') incidents.push({ id: 'billing-dec-13', kind: 'maintenance', apps: ['billing'], title: 'Billing, Sunday, December 13, 2:00 to 2:30 am', start: '2026-12-13T02:00:00-05:00', end: '2026-12-13T02:30:00-05:00', updates: [{ at: new Date(now).toISOString(), stage: 'planned', text: 'Plans and payments pause for up to 30 minutes. Every app and every record keeps working.' }] });
  let h = null;
  if (state !== 'none') {
    for (let t = now - 89 * 86400000; t <= now; t += 86400000) {
      const ago = Math.round((now - t) / 86400000);
      const round = Object.fromEntries(TARGETS.map((x) => [x.key, { state: 'ok', ms: 400 + (x.key.length * 37) % 400 }]));
      h = fold(h, round, t, INTERVAL_MIN * 288, incidents); // one round stands in for a whole day of checks
      for (const [k, list] of Object.entries(ev)) for (const [d, s, m] of list) if (d === ago) {
        const day = etDay(t);
        h.days[day][k][s] += m;
      }
      for (const k of Object.keys(h.days[etDay(t)])) { const c = h.days[etDay(t)][k]; c.ms *= 288; c.n = 288; c.min = 1440; }
    }
    h.interval = INTERVAL_MIN;
    if (state === 'down' || state === 'slow') {
      h.now.stelly = { state, ms: state === 'slow' ? 4800 : 10000, since: now - 23 * 60000 };
      h.days[etDay(now)].stelly[state] += 23;
    }
  }
  const at2 = state === 'late' ? now - 47 * 60000 : now - 2 * 60000;
  const view = { v: 1, at: at2, interval: INTERVAL_MIN, slowMs: 3000, apps: h ? TARGETS.map((t) => appView(t, h, now)) : TARGETS.map((t) => ({ key: t.key, name: t.name, where: t.where, what: t.what, state: 'none', days: [], up: null, up30: null, avgMs: null, last: null })), incidents: incidentView(incidents, now) };
  return view;
}

if (import.meta.url === 'file://' + process.argv[1]) {
  const s = sample(process.argv[2] || 'ok', Number(process.argv[3]) || Date.now());
  mkdirSync(new URL('../site/data/', import.meta.url), { recursive: true });
  writeFileSync(new URL('../site/data/status.json', import.meta.url), JSON.stringify(s));
  console.log('wrote made-up data:', process.argv[2] || 'ok');
}
