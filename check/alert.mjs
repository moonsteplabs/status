// The workflow's last step: when something is down (and not in planned maintenance), fail, so GitHub emails the team.
import { readFileSync } from 'node:fs';
let down = '';
try { down = readFileSync(new URL('../alert.txt', import.meta.url), 'utf8').trim(); } catch { down = ''; }
if (down) {
  console.error('Down now, two checks in a row: ' + down.split('\n').join(', ') + '. Post an update in incidents.json.');
  process.exit(1);
}
console.log('Everything answered.');
