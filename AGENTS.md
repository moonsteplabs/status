# Working in moonsteplabs/status

status.moonsteplabs.com: whether the Moonstep Labs website and apps are working right now, and how they did over the
last 90 days. Plain HTML, CSS and JavaScript, no packages. Built Dec 5, 2026 (Tech's call: our own page, not a status
service; it lives on GitHub, apart from the apps' own cloud, so it still works when they do not). Its 5-minute timer
is the one part in the website's Google Cloud project (Tech's call, Dec 6, 2026): if that project stops (an outage, a
billing lock), the page keeps working on GitHub's own schedule, about once an hour, and says its checks are running
late in between.

## How it works
- Email updates (Dec 23, 2026, Tech's yes): the Get updates card's form posts the address and `list=status-alerts`
  to https://app.moonsteplabs.com/email/subscribe, the website repo's server step (functions/updates.js), which emails
  a link to confirm first; nothing comes until it is tapped. That step also sends the alerts, from this page's own
  `data/status.json` every 5 minutes, so keep that file's shape (`at` in ms, `apps` with key, name, state and since,
  `incidents.planned` with id, title, apps, start and end): the website repo keeps a copy in test/fixtures/status.json
  and its tests read it. The page's policy lets the one form post only there (`form-action`). The page keeps no
  address and runs no script for the form.
- `.github/workflows/check.yml` runs about every 5 minutes: a timer in the website's Google Cloud project starts it
  every 5 minutes (`timer/`, below), and GitHub's own schedule stays on as the backup (in practice GitHub fires it
  only about once an hour, so on its own the page would say it is running late most of the time). `check/run.mjs`
  checks every app, writes the page's data, and the workflow publishes `site/` to GitHub Pages. A last step fails
  when something is down, so GitHub emails the team (tech@) every run until it is fixed. Slow sends no email; the page says so honestly and never claims the team is on it.
- `check/targets.mjs`: the apps on the page and what each check asks for. Checks never sign in and never read a record.
  The apps' database check reads a document nobody may read: the database's own "Missing or insufficient
  permissions" proves it is answering. Any other answer (a switched-off service, a billing lock) is down.
- Two misses in a row: anything that is not ok gets a second look a minute later, and the better of the two counts.
  Slower than 3 seconds twice is slow. No answer in 10 seconds is a miss.
- Each round counts the real minutes since the round before (at most 15: time nobody checked is neither up nor
  down), so late runs and extra runs never skew downtime or uptime.
- Nothing is stored in the repository. Each run reads the live page's `data/history.json` (at a new address each
  time, so no cache hands back an older one), adds its round, and publishes again. Anything but a good history (a
  404, an error, a shape it does not know) stops the run without publishing, so the history is never wiped, and the
  failed run emails the team. Only a person starts a fresh history (below). Every run keeps a copy of the history as
  a backup for 14 days.
- `check/lib.mjs` holds the rules (tested); `site/assets/view.js` holds every sentence the page says (tested);
  `site/assets/status.js` draws the page from `data/status.json` and reads it again every minute.
- Private checks: the `PRIVATE_CHECKS` secret (a JSON list of `{ "label", "url", "expect", "contains" }`, for example
  `[{ "label": "what it is, for us", "url": "https://...", "expect": [200], "contains": "words on the page" }]`) adds
  apps that alert the team but never appear on the page or in its data. They are numbered in order (private-1,
  private-2), and only the numbers are printed: the run log of a public repository is public, so a label or an address
  never appears there. A secret that does not read right (a typo, a stray comma) alerts the team as
  private-checks-setup, and the log says which entry. The repository variable `PRIVATE_CHECKS_EXPECTED` holds how many
  there should be, so a deleted or renamed secret alerts too, never a quiet zero. Apps that are private to one customer
  go there, never on the public page (Tech's call, Dec 5, 2026).
- GitHub pauses scheduled runs in a repository with no commits for 60 days; once a day the workflow tells GitHub it
  is on. If the checks ever stop anyway, the page says they are running late within 20 minutes: open Actions, then
  Check, and turn it back on.
- The repository is public so the runs and the page cost nothing. It must never hold a secret, a record, a person's
  information or anything private. Private things go in repository secrets.

## Posting an incident or planned maintenance
Edit `incidents.json` (in a pull request, or straight on main in an emergency: a push to main publishes in about a
minute). Times are Eastern with their offset (`-05:00` in winter, `-04:00` in summer). Stages: found, looking,
fixing, watching, fixed, planned, started, done.

```json
{ "id": "stelly-slow-dec-5", "kind": "slow", "apps": ["stelly"], "title": "Stelly is slow to open",
  "start": "2026-12-05T16:12:00-05:00",
  "updates": [{ "at": "2026-12-05T16:20:00-05:00", "stage": "looking", "text": "Stelly takes about 5 seconds to open. It still saves everything." }] }
```

Add `"end"` and a short `"story"` (what happened, what we changed) when it is over. `kind` is down, slow or maintenance.
Maintenance needs an `"end"`, at most 24 hours after its start (the checker refuses it otherwise, so a forgotten end can
never switch the alerts off). It shows ahead of time (up to two weeks) and, while it runs, a miss on that app counts as
maintenance and does not alert. Plain words, no blame, never a person's name or anything about a student or school.

## Setting it up (once), in this order
1. Settings, Pages: Source "GitHub Actions".
2. Actions, Check, Run workflow, with Start a fresh history ticked, right away. Only the very first run needs it;
   it does nothing when a history exists. Until it runs, every run fails on purpose (no history yet) and emails, so
   do it straight after the first push.
3. Custom domain status.moonsteplabs.com (the DNS record is a CNAME from status to moonsteplabs.github.io), once
   status.moonsteplabs.com answers (its CNAME is live); then Enforce HTTPS once GitHub offers it. `site/CNAME` alone
   does not set it. Then set the repository variable `STATUS_BASE` to https://status.moonsteplabs.com.
4. Settings, Secrets and variables, Actions: the `PRIVATE_CHECKS` secret (never in a file) and the
   `PRIVATE_CHECKS_EXPECTED` variable (how many entries it has).
5. The account that last changed the schedule in `check.yml` gets the failure emails: keep it moonstep-tech, with
   Actions email notifications on.

## The 5-minute timer (`timer/`)
GitHub's schedule fires about once an hour, so a timer in the website's Google Cloud project starts Check every
5 minutes. It holds one key that can do nothing but start Actions runs in this repository. While an app is down,
every run emails the team, so that is about 12 emails an hour until it is fixed.
1. The key: a fine-grained GitHub token made by moonstep-tech: resource owner moonsteplabs, only this repository,
   Actions read and write, nothing else, 1 year. An organization owner may have to approve it (moonsteplabs Settings,
   Personal access tokens, Pending requests). A person makes it and pastes it into the Secret Manager secret
   `status-dispatch-token`; it never goes in a file, a chat or a log.
2. A service account, status-timer, with Secret Accessor on that one secret and Cloud Run Invoker on that one
   function. No project roles.
3. The function status-timer, region us-central1: Node 22, entry point `poke`, the code in `timer/`, authentication
   required, at most one instance, timeout 60 seconds, run as status-timer, the secret given to it as the environment
   variable `STATUS_DISPATCH_TOKEN` at version latest.
4. A Cloud Scheduler job, status-timer, region us-central1: schedule `*/5 * * * *`, target the function's URL with
   POST, auth by OIDC token as status-timer with the function's URL as the audience, retries 0, attempt deadline
   60 seconds. Use the function's own run.app address (`gcloud functions describe status-timer --region=us-central1
   --format='value(serviceConfig.uri)'`) for both the target and the audience: the cloudfunctions.net address turned
   the token away as not signed in (Dec 23, 2026).
Set up Dec 23, 2026: the key (Status page timer, made by moonstep-tech, runs out Dec 22, 2027) is version 1 of the
secret; the first timer runs started Check at 2:55 am Eastern.
Renewing the key (a To-do in Moonstep To-dos comes due 2 weeks before it runs out): make the new token, add it to the secret as a new
version, then deploy a new revision of the function (a running copy reads the key only when it starts, so it keeps
the old one until then). Wait for one good Check run started by the timer, then delete the old token on GitHub and
disable the old secret version.
If the key runs out or is taken back, GitHub answers 401, the job shows failed and the page falls back to GitHub's
own schedule (it then says the checks are running late; nothing is lost). Two runs never overlap: the workflow's
concurrency group keeps one running and at most one waiting.

## Restoring the history from a backup
Actions, Check: open the last good run and copy its number from the address (`.../actions/runs/<number>`). Then Run
workflow with that number in Restore the history from the backup of this run. Backups are kept 14 days.

## Every change
1. `npm test`. It must pass.
2. Look at it: `npm run sample` (made-up data; `ok`, `slow`, `down`, `maint`, `late` or `none`) then `npm run serve`
   and http://localhost:4180 at laptop and phone widths. Made-up data is never committed (`site/data` is ignored).
3. Open a pull request. Nothing merges to main without Tech's yes, and nothing ships until the QA review says go.

## Hard rules
- No em dashes or en dashes anywhere.
- The owner is never named: he is Tech.
- No AI tool or vendor is named anywhere in the repo, the page or the history. Commits are authored as Moonstep Tech.
- Never mention the old practice or its name.
- No student, family or school information, ever, and no checks that sign in or read records.
- No person's name anywhere in this public repository, the team included.
- No inline scripts or styles; no trackers, analytics, outside fonts or outside scripts. The page's policy is in its
  head and the tests hold it.
- WCAG 2.2 AA, like every Moonstep page: real buttons, keyboard reachable, every color backed by words.
- Every page shows a person to reach: Call or text (616) 202-2734 and hello@moonsteplabs.com.

## GitHub
- Every clone first: `git config user.name "Moonstep Tech"` and `git config user.email tech@moonsteplabs.com`.
- Open, edit and merge pull requests in Chrome, signed in to GitHub as moonstep-tech; never through the API or the
  command line. After a merge, `git log origin/main -1 --format="%an <%ae>"` must say Moonstep Tech.
