// The news feed (Atom) of every incident and planned maintenance, newest first, for any news reader.
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const BASE = 'https://status.moonsteplabs.com';

export function feed(incidents, ms) {
  const list = (incidents || []).slice().sort((a, b) => Date.parse(b.start) - Date.parse(a.start)).slice(0, 30);
  const updated = (i) => new Date(Math.max(Date.parse(i.start), ...(i.updates || []).map((u) => Date.parse(u.at)))).toISOString();
  const entries = list.map((i) => `  <entry>
    <id>${BASE}/#${esc(i.id)}</id>
    <title>${esc(i.title)}</title>
    <link href="${BASE}/#${esc(i.id)}"/>
    <updated>${updated(i)}</updated>
    <content type="text">${esc((i.updates || []).slice().reverse().map((u) => u.text).join('\n\n'))}</content>
  </entry>`).join('\n');
  return `<?xml version="1.0" encoding="utf-8"?>
<feed xmlns="http://www.w3.org/2005/Atom">
  <id>${BASE}/</id>
  <title>Moonstep Labs status</title>
  <link href="${BASE}/"/>
  <link rel="self" href="${BASE}/feed.xml"/>
  <updated>${new Date(list.length ? Date.parse(updated(list[0])) : ms).toISOString()}</updated>
  <author><name>Moonstep Labs</name><email>hello@moonsteplabs.com</email></author>
${entries}
</feed>
`;
}
