// Moonstep Labs status: draws data/status.json, which the checker publishes every 5 minutes, and reads it again each
// minute. The words come from view.js. Nothing here is sent anywhere.
import { hero, dayTone, dayText, PILL, upText, speedText, lastText, STAGE, result, when, day } from './view.js';

const $ = (id) => document.getElementById(id);
const SVG = 'http://www.w3.org/2000/svg';
const ICON = {
  web: ['M20 14.5A8.5 8.5 0 1 1 9.5 4a7 7 0 0 0 10.5 10.5z'],
  signin: ['M7 11h10a2 2 0 0 1 2 2v6a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2v-6a2 2 0 0 1 2-2z', 'M8 11V8a4 4 0 0 1 8 0v3'],
  stelly: ['M5 18.5 3.5 21l4-1.2A9 9 0 1 0 5 18.5z', 'M8.5 12h.01M12 12h.01M15.5 12h.01'],
  social: ['M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10Z'],
  stargrid: ['M6.5 3h11A3.5 3.5 0 0 1 21 6.5v11a3.5 3.5 0 0 1-3.5 3.5h-11A3.5 3.5 0 0 1 3 17.5v-11A3.5 3.5 0 0 1 6.5 3z', 'M9 3v6M15 3v6M9 15v6M15 15v6M3 9h6M15 9h6M3 15h6M15 15h6'],
  billing: ['M6 3h12v18l-3-2-3 2-3-2-3 2z', 'M9 8h6M9 12h6'],
};

function el(tag, attrs, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'text') n.textContent = v; else n.setAttribute(k, v === true ? '' : v);
  }
  for (const k of kids.flat()) if (k != null) n.append(k);
  return n;
}
function svg(paths, cls) {
  const s = document.createElementNS(SVG, 'svg');
  s.setAttribute('viewBox', '0 0 24 24');
  s.setAttribute('aria-hidden', 'true');
  if (cls) s.setAttribute('class', cls);
  for (const d of paths) { const p = document.createElementNS(SVG, 'path'); p.setAttribute('d', d); s.append(p); }
  return s;
}

const open = new Set(); // rows a person opened stay open when the page refreshes
const pastOpen = new Set();
const phone = matchMedia('(max-width: 600px)');
let last = null;
let said = null; // the top line last told to screen readers: only a change of state is read out, never the clock

function drawHero(st, now) {
  const h = hero(st, now);
  $('hero').className = 'hero tone-' + h.tone;
  if ($('heroTitle').textContent !== h.title) $('heroTitle').textContent = h.title;
  if (said !== null && said !== h.title) $('say').textContent = h.title;
  said = h.title;
  if ($('heroSub').textContent !== h.sub) $('heroSub').textContent = h.sub;
}

function drawNow(st, now) {
  const box = $('now');
  const list = (st && st.incidents && st.incidents.open) || [];
  box.replaceChildren();
  box.hidden = !list.length;
  if (!list.length) return;
  box.className = 'now' + (list.every((i) => i.kind === 'slow') ? ' slow' : '');
  list.forEach((i, n) => {
    const ups = (i.updates || []).slice().sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
    const lastAt = ups.length ? Date.parse(ups[0].at) : Date.parse(i.start);
    box.append(
      el('div', { class: 'head' }, el('h2', { id: n ? null : 'now-h', text: i.title }), el('span', { text: 'Updated ' + when(lastAt, now) })),
      el('ol', { class: 'updates-list' }, ups.map((u) => el('li', {}, el('b', { text: when(Date.parse(u.at), now) + ' · ' + (STAGE[u.stage] || 'Update') }), el('span', { text: u.text })))),
    );
  });
}

function drawPlanned(st, now) {
  const box = $('planned');
  const list = (st && st.incidents && st.incidents.planned) || [];
  box.replaceChildren();
  box.hidden = !list.length;
  for (const i of list) {
    const ups = (i.updates || []).slice().sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
    box.append(
      el('p', { class: 'lab', text: Date.parse(i.start) <= now ? 'Planned maintenance, happening now' : 'Planned maintenance' }),
      el('h2', { text: i.title }),
      el('p', { text: (i.end ? when(Date.parse(i.start), now) + ' to ' + when(Date.parse(i.end), now) + '. ' : '') + (ups[0] ? ups[0].text : '') }),
    );
  }
}

function drawApps(st, now) {
  const n = phone.matches ? 30 : 90;
  $('ndays').textContent = n;
  const box = $('apps');
  box.replaceChildren();
  for (const a of (st && st.apps) || []) {
    const days = a.days.slice(-n);
    const id = 'd-' + a.key;
    const isOpen = open.has(a.key);
    const row = el('button', { type: 'button', class: 'row', 'data-key': 'app-' + a.key, 'aria-expanded': String(isOpen), 'aria-controls': id },
      el('span', { class: 'tile k-' + a.key }, svg(ICON[a.key] || [])),
      el('span', { class: 'who' }, el('b', { text: a.name }), el('span', { text: a.where })),
      el('span', { class: 'up', text: upText(a, n) }),
      el('span', { class: 'pill ' + a.state }, el('i', { 'aria-hidden': 'true' }), PILL[a.state] || PILL.none),
      svg(['M6 9l6 6 6-6'], 'chev'),
    );
    const problems = days.filter((x) => x.down || x.slow || x.maint);
    const bars = el('div', { class: 'bars', role: 'img', 'aria-label': 'The last ' + n + ' days: ' + (problems.length ? problems.length + ' with problems, listed when the row is open' : 'no problems') },
      days.map((x) => el('span', { class: 't-' + dayTone(x) })));
    const out = el('output', { 'aria-live': 'off', text: 'Point at a day' });
    const pick = (e) => {
      const r = bars.getBoundingClientRect();
      const i = Math.min(days.length - 1, Math.max(0, Math.floor(((e.clientX - r.left) / r.width) * days.length)));
      bars.querySelectorAll('.on').forEach((s) => s.classList.remove('on'));
      bars.children[i].classList.add('on');
      out.textContent = dayText(days[i]);
      out.className = dayTone(days[i]) === 'none' ? '' : dayTone(days[i]);
    };
    bars.addEventListener('pointermove', pick);
    bars.addEventListener('pointerdown', pick);
    bars.addEventListener('pointerleave', () => { bars.querySelectorAll('.on').forEach((s) => s.classList.remove('on')); out.textContent = 'Point at a day'; out.className = ''; });
    const detail = el('div', { class: 'detail', id, hidden: !isOpen },
      el('div', {}, el('h3', { text: 'What we check' }), el('p', { text: a.what })),
      el('div', {}, el('h3', { text: 'Speed today' }), el('p', { text: speedText(a) })),
      el('div', {}, el('h3', { text: 'Last problem' }), el('p', { text: lastText(a) })),
      el('div', { class: 'days' }, el('h3', { text: 'Days with problems, last ' + n + ' days' }),
        problems.length ? el('ul', {}, problems.slice().reverse().map((x) => el('li', { text: dayText(x) }))) : el('p', { text: a.up == null ? 'No checks yet.' : 'None.' })),
    );
    row.addEventListener('click', () => {
      const now2 = !open.has(a.key);
      if (now2) open.add(a.key); else open.delete(a.key);
      row.setAttribute('aria-expanded', String(now2));
      detail.hidden = !now2;
    });
    box.append(el('article', { class: 'app' + (a.state === 'down' ? ' is-down' : a.state === 'slow' ? ' is-slow' : '') }, row, bars,
      el('div', { class: 'cap', 'aria-hidden': 'true' }, el('span', { text: n + ' days ago' }), out, el('span', { text: 'Today' })), detail));
  }
}

function drawPast(st) {
  const box = $('past');
  const list = (st && st.incidents && st.incidents.past) || [];
  box.replaceChildren();
  $('pastNote').textContent = list.length ? 'No other problems in the last 90 days.' : 'No problems in the last 90 days.';
  for (const i of list) {
    const id = 'p-' + i.id;
    const isOpen = pastOpen.has(i.id);
    const ups = (i.updates || []).slice().sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
    const story = el('p', { class: 'story', id, hidden: !isOpen, text: i.story || (ups[0] ? ups[0].text : '') });
    const row = el('button', { type: 'button', class: 'row', 'data-key': 'past-' + i.id, 'aria-expanded': String(isOpen), 'aria-controls': id },
      el('time', { datetime: i.start, text: day(new Date(Date.parse(i.start)).toLocaleDateString('en-CA', { timeZone: 'America/New_York' })) }),
      el('span', { class: 't', text: i.title }),
      el('span', { class: 'r' + (i.kind === 'maintenance' ? ' maint' : ''), text: result(i) }),
      svg(['M6 9l6 6 6-6'], 'chev'),
    );
    row.addEventListener('click', () => {
      const now2 = !pastOpen.has(i.id);
      if (now2) pastOpen.add(i.id); else pastOpen.delete(i.id);
      row.setAttribute('aria-expanded', String(now2));
      story.hidden = !now2;
    });
    box.append(el('article', { id: i.id }, row, story));
  }
}

function draw() {
  const now = Date.now();
  drawHero(last, now);
  drawNow(last, now);
  drawPlanned(last, now);
  drawApps(last, now);
  drawPast(last);
}

async function load() {
  let got = null;
  try {
    const r = await fetch('data/status.json?t=' + Date.now(), { cache: 'no-store' }); // a new address: no cache in the way
    if (r.ok) got = await r.json();
  } catch { /* keep what is on screen; the hero says when the checks are late */ }
  // Same round as on screen: only the time in the top line moves, so focus and pointing stay where they are.
  if (got && last && got.at === last.at) return drawHero(last, Date.now());
  if (got) last = got;
  if (!last) {
    $('hero').className = 'hero tone-none';
    $('heroTitle').textContent = 'Checks start soon.';
    $('heroSub').textContent = 'This page fills in after the first round of checks.';
    return;
  }
  // A new round redraws the lists; whoever was on a row by keyboard stays on that row.
  const f = document.activeElement && document.activeElement.closest && document.activeElement.closest('[data-key]');
  const key = f ? f.getAttribute('data-key') : null;
  draw();
  if (key) { const back = document.querySelector('[data-key="' + CSS.escape(key) + '"]'); if (back) back.focus(); }
}

// The news feed's address, ready to paste into a news reader app (Tech, Dec 23, 2026): a browser shows a feed as code
// The button's own words are read once, so a second tap never keeps Copied for good, and what happened is also said
// in the page's polite live region, since a focused button's new words are often not read out (Dec 23, 2026).
document.querySelectorAll('[data-copy]').forEach((b) => {
  const label = b.textContent;
  let back = 0;
  b.addEventListener('click', async () => {
    let words = 'Copied';
    try { await navigator.clipboard.writeText(b.getAttribute('data-copy')); }
    catch { words = 'Select the address to copy it'; }
    b.textContent = words;
    $('say').textContent = words === 'Copied' ? 'The feed address is copied.' : words + '.';
    clearTimeout(back);
    back = setTimeout(() => { b.textContent = label; }, 2500);
  });
});
phone.addEventListener('change', () => last && drawApps(last, Date.now()));
load();
setInterval(load, 60000);
