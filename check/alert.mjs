// The workflow's last step: when something is down (and not in planned maintenance), or the private checks' secret does
// not read right, fail, so GitHub emails the team.
import { readFileSync } from 'node:fs';
let down = '';
try { down = readFileSync(new URL('../alert.txt', import.meta.url), 'utf8').trim(); } catch { down = ''; }
if (down) {
  const list = down.split('\n');
  const apps = list.filter((k) => k !== 'private-checks-setup');
  if (apps.length) console.error('Down now, two checks in a row: ' + apps.join(', ') + '. Post an update in incidents.json.');
  if (list.includes('private-checks-setup')) console.error('The PRIVATE_CHECKS secret is missing or does not read right, so some private checks are not running. The log above says what is wrong.');
  process.exit(1);
}
console.log('Everything answered.');
