// Starts the status page's Check run on GitHub. Google Cloud Scheduler calls this every 5 minutes,
// because GitHub's own timer only fires about once an hour. GitHub's timer stays on as the backup.
// The GitHub key comes from Secret Manager (STATUS_DISPATCH_TOKEN) and can only start Actions runs
// on moonsteplabs/status. Nothing else is read or written.
import functions from '@google-cloud/functions-framework';

const DISPATCH = 'https://api.github.com/repos/moonsteplabs/status/actions/workflows/check.yml/dispatches';

functions.http('poke', async (req, res) => {
  const key = (process.env.STATUS_DISPATCH_TOKEN || '').trim();
  if (!key) { console.error('no key'); res.status(500).send('no key'); return; }
  let r;
  try {
    r = await fetch(DISPATCH, {
      method: 'POST',
      headers: {
        Authorization: 'Bearer ' + key,
        Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
        'User-Agent': 'moonstep-status-timer',
      },
      body: JSON.stringify({ ref: 'main' }),
      signal: AbortSignal.timeout(15000),
    });
  } catch (e) {
    console.error('GitHub did not answer: ' + e.name); // never the key
    res.status(502).send('GitHub did not answer');
    return;
  }
  if (r.ok) { res.status(204).end(); return; }
  console.error('GitHub said ' + r.status); // never the key
  res.status(502).send('GitHub said ' + r.status);
});
