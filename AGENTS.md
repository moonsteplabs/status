# Working in moonsteplabs/status

status.moonsteplabs.com: whether the Moonstep Labs website and apps are working right now, and how they did over the
last 90 days. Plain HTML, CSS and JavaScript, no packages. Built Dec 5, 2026 (Tech's call: our own page, not a status
service; it lives on GitHub, apart from the apps' own cloud, so it still works when they do not).

## How it works
- `.github/workflows/check.yml` runs about every 5 minutes (GitHub often starts a scheduled run a few minutes late,
  so the page says "about"): `check/run.mjs` checks every app, writes the page's data, and the workflow publishes
  `site/` to GitHub Pages. A last step fails when something is down, so GitHub emails the team (tech@) every run
  until it is fixed. Slow sends no email; the page says so honestly and never claims the team is on it.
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
