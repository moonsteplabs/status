// What the status page checks. Each app is one row on the page; each of its checks is one request, made the way a
// browser would, with no sign-in and no record ever read. An app is down when any of its checks fails twice in a row.
//
// The apps share one front door (app.moonsteplabs.com) and one database, so a problem there shows on every app row.
// The database check reads a document nobody may read: the database's own "not allowed" (its rules saying no) proves
// it is up and answering, without an account and without touching anyone's records. Only that exact answer counts:
// a switched-off service or a billing lock also answers 403, with other words, and is down.

const APP = 'https://app.moonsteplabs.com';
const DB = {
  url: 'https://firestore.googleapis.com/v1/projects/moonstep-labs-site/databases/(default)/documents/status/ping',
  expect: [403], contains: 'Missing or insufficient permissions', what: 'the apps’ database answers',
};

export const SLOW_MS = 3000; // slower than this twice in a row is slow
export const TIMEOUT_MS = 10000; // no answer by then is a miss
export const INTERVAL_MIN = 5; // how often the checks run

// The line under each name, in the same plain shape on every row (Tech, Dec 23, 2026); what each check asks is in `what`.
export const TARGETS = [
  {
    key: 'web', name: 'Website', where: 'The Moonstep Labs website',
    what: 'The website’s home page loads in under 3 seconds.',
    checks: [{ url: 'https://moonsteplabs.com/', expect: [200], contains: 'Moonstep Labs' }],
  },
  {
    key: 'signin', name: 'Sign-in', where: 'One sign-in for every app',
    what: 'The sign-in page loads, and so do the parts Google sign-in needs.',
    checks: [
      { url: APP + '/', expect: [200], contains: 'Moonstep' },
      { url: APP + '/__/auth/handler', expect: [200] },
      { url: APP + '/__/firebase/init.json', expect: [200], contains: 'projectId' },
    ],
  },
  {
    key: 'stelly', name: 'Stelly', where: 'The app for speech therapists',
    what: 'Its page at app.moonsteplabs.com/stelly loads and the apps’ database answers. Never a real record.',
    checks: [{ url: APP + '/stelly', expect: [200], contains: 'Moonstep' }, DB],
  },
  {
    key: 'social', name: 'Tendessa', where: 'The app for school social workers',
    what: 'Its page at app.moonsteplabs.com/tendessa loads and the apps’ database answers. Never a real record.',
    checks: [{ url: APP + '/tendessa', expect: [200], contains: 'Moonstep' }, DB],
  },
  {
    key: 'stargrid', name: 'Stargrid', where: 'The app for therapy companies',
    what: 'Its page at app.moonsteplabs.com/stargrid loads and the apps’ database answers. Never a real record.',
    checks: [{ url: APP + '/stargrid', expect: [200], contains: 'Moonstep' }, DB],
  },
  {
    key: 'billing', name: 'Billing', where: 'Plans and payments',
    what: 'The billing page loads and the billing server answers. A check never charges a card.',
    checks: [
      { url: APP + '/billing', expect: [200], contains: 'Moonstep' },
      { url: 'https://us-central1-moonstep-labs-site.cloudfunctions.net/billing', expect: [405], contains: 'Send a billing request' },
    ],
  },
];
