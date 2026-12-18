# Set up Collector with one prompt

Collector reads one settings file, `config.json`, which is yours, gitignored, and until now written by hand: a long
list of keys, most of them shaped like one person's setup, so a new user saw a page that knew nothing about them.

This page fixes that. Paste the prompt below into your coding agent — Claude Code, Codex, Hermes, anything that reads
files and runs commands — and it looks around your machine read-only, writes `config.json` from what it finds, starts
Collector, and reports what it found and what it skipped. Everything it writes is a key Collector reads; nothing else
on the machine changes.

## Run it

```bash
git clone https://github.com/dividendsolo/collector.git
cd collector
bun install
```

Start your agent in that folder and paste this in:

```text
Set up Collector, the app in this folder, for the person whose machine you are on. Collector shows the cron jobs,
agent runs, sites and spend of their machines on one local page. Its only settings file is `config.json`, which does
not exist yet; `config.example.json` shows the shape and the "Configure it" table in `README.md` explains every key.
Fill `config.json` in from what is already on this machine, start the app, and tell me what you found and what you
skipped.

Rules
1. Read-only, with exactly one exception: the only file you may create or change is `~/.collector/config.json`
   (`mkdir -p ~/.collector` first). Do
   not write, move, rename or delete anything else, do not install a package, and do not change a job, a service, an
   account, a repo or any file outside `config.json`. Look, do not touch.
2. Never put a secret in `config.json`: no API key, token, password, connection string or private URL. Secrets live in
   `.env` (also gitignored); `config.json` only names the `.env` line that holds one, which is `billing`'s `key`. If
   you read a key while looking around, do not copy it and do not print it.
3. Write only keys Collector reads: the `Config` interface in `lib/server/config.ts` and that README table are the
   whole list. Never invent a key, however sensible it sounds: a key Collector does not read is a setting that does
   nothing. `bun run check:config` fails on one, so run it once you have written the file.
4. Skip what you cannot confirm. An empty key beats a guess: a guessed machine sits on the page as a red row forever,
   a guessed status page as a link that never loads, a guessed amount as a wrong number in the spend. Every key is
   optional, and Collector runs with `config.json` empty.
5. Keep a list of what you skipped and why from the first minute. You report it at the end.

What to look at — read-only, and only what exists on this machine

- Hermes, if `~/.hermes` exists: `~/.hermes/cron/jobs.json` and each `~/.hermes/profiles/*/cron/jobs.json` hold the
  scheduled jobs. In `jobs`, one plain-words line each for the "What it does" column, read from the job's prompt or
  script. In `agent_notes`, one short line per profile, from its `config.yaml` (model, provider) and the first line of
  its `SOUL.md`. If the person runs a script that picks up cards and starts agents — a `pickup.py`, a `foreman.py`, a
  cron job whose command runs one of those — describe it in `work_script`: `label`, `name`, the `jobs` that start it,
  its `log`, and `steps` if it writes one file per card somewhere. `card_start`: only if the person wants a Start button
  on On deck rows; leave it out for the default interactive session, or write `{"action": "session"}`, or
  `{"action": "hermes", "profile": "<a profile under ~/.hermes/profiles>"}` to hand cards to a Hermes profile; set
  `"yolo": true` only when they ask for an unsupervised agent, since it is off by default. Confirm the profile exists
  before naming it.
- macOS launchd, if `~/Library/LaunchAgents/*.plist` holds the person's own jobs: `launchd_prefixes` takes the label
  prefix those jobs share, one entry that covers them (never `com.apple.`). `ok_exits` takes an exit code that means
  success for a job that exits non-zero when it worked: `{"<label>": {"3": "ok (opened a PR)"}}`. Read the plists'
  paths and their `StartInterval` or `StartCalendarInterval`. If several jobs do not share a prefix, leave
  `launchd_prefixes` out and say so. Not macOS, or no plists: leave both keys out.
- Plain cron and systemd timers: Collector reads this user's `crontab -l` lines and its own and the system's
  systemd timers (`systemctl list-timers --all`, with each timer's service read by `systemctl show`) by itself on
  every refresh, so write no key for them — only a plain-words line in `jobs` for one whose command or unit name
  does not say what it does.
- `watch`: Collector already warns about the jobs and coding-agent sessions it reads by itself (Hermes's jobs,
  launchd's, the crontab lines, the systemd timers, the Hermes gateway and its ticker, a running Claude Code or Codex
  session), so add an entry only for an agent the person runs that none of those reads: `{"name": "Nightly backup",
  "launchd": "com.example.backup"}` for a launchd job, `{"name": "Sync", "log": "~/.logs/sync.log", "fail_on":
  "error", "idle_after": 3600}` for one that writes a log, `{"name": "The crew", "heartbeat": "~/.work/crew.beat",
  "idle_after": 900}` for one that beats a file, `{"name": "My agent", "process": "my-agent.py"}` for one that should
  be running, or `{"name": "My session", "session": "claude"}` for a coding-agent session of an account Collector
  does not read. One entry names one thing, the signal that says how it is doing, and `idle_after` where the signal
  is a file; `machine` names another machine it runs on. Confirm the label, the path and the process before you write
  one, and add nothing you cannot check: a wrong one sits in Needs attention forever.
- The repos, usually under `~/code`: list that folder (or `repos_dir`, or wherever they are). In each repo read the
  dependency manifests (`package.json`, `Gemfile`, `requirements.txt`, `go.mod`, `pyproject.toml`) and the deploy files
  (`vercel.json`, `fly.toml`, `netlify.toml`, `wrangler.toml`, `.kamal`, `config/deploy.yml`, `Dockerfile`,
  `docker-compose.yml`, `Procfile`); they name the sites and the vendors.
  - `services`: the live sites and APIs of this person, `{"name": "My app", "url": "https://example.com", "paid": true}`
    — a URL that answers without a login. Check that it answers before you write it (`curl -s -o /dev/null -w
    '%{http_code}' <url>` should print 200 or 308) and leave out anything that does not. Set `"paid": true` on a
    service that takes money (a checkout or a billing page in its repo); leave it out on one that does not.
  - `domains`: the domains those sites serve, one string each (`["example.com"]`). The Domains page reads the
    registrar, the expiry date and the certificate from there.
  - `analytics`: only when a repo runs a copy of the analytics service (a `GET /api/stats` route behind a bearer
    token): `{"name": "My analytics", "url": "https://analytics.example.com", "key": "ANALYTICS_STATS_TOKEN",
    "sites": ["example.com"], "tz": "America/New_York"}`. `sites` and `tz` come from that service's own config (its
    `SITES` and `SITE_TZ`). `key` is only the name of a line in `.env`: never put the token itself in `config.json`,
    and tell the person which line to add. Optional `repos`, `{"example.com": "owner/name"}`, names the repo each
    site is built from, so the weekly chart marks the week's leading site with that repo's icon.
  - `github_repos`: only when the person wants a GitHub repo's numbers on the Analytics page:
    `[{"repo": "owner/name", "name": "My tool"}]`. `gh` must be signed in with push access to each repo, since
    GitHub shows a repo's views and clones only to someone who can push to it.
  - `youtube`: only when the person wants a YouTube channel charted on the Analytics page and its Google token sits
    on a machine you can read: `{"machine": "vps", "channel": "UC..."}`. `machine` is a name from `machines`; that
    machine keeps the token at `~/.hermes/youtube/google_token.json` with the `client_secret_*.json` beside it, scope
    `yt-analytics.readonly`. The channel's ID is on its own channel page URL. No token: leave it out.
  - `vendors`: the outside services the repos depend on, `{"name": "Stripe", "url": "https://status.stripe.com",
    "criticality": "high"}` — the vendor's public status page, which you can confirm with one GET. `criticality` is
    how much the person depends on it (`low`, `medium`, `high` or `critical`): the APIs page shows it, and a `high`
    or `critical` one that is showing an incident sorts to the top. Set it only where you can tell; leave it out
    otherwise. Add `"attention": true` only on the ones whose outage the person would want at the top of the page,
    the ones the product cannot live without; the rest stay listed without it.
  - `projects`: the repos worth a row on the Projects page, the ones the person runs, not every clone:
    `{"owner/repo": {"stage": {"name": "build", "customers": 0, "as_of": "2026-11-30"}}}`. `stage` is where each one
    stands on the ladder — `idea`, `manual`, `build`, `first-100`, `grow` or `sustain`, or `shelf` / `none` — with the
    paying-customer count and the day that count was true, taken from what you read (the repo's own README, the
    person's words), never guessed; `cold` takes a day when the product has gone cold. A repo with no stage shows
    nothing on the page. Get the exact name from inside the repo:
    `gh repo view --json nameWithOwner`. The "Choose repos" button writes this map too, keeping each stage; a plain
    list of `owner/repo` strings is still read, with no stages.)
  - `subscriptions`: what the person pays for, `{"name": "Vercel", "amount": 20, "billing": "monthly", "renews":
    "2026-12-01"}` — only from something you can read on this machine (an invoice, a receipts folder, a billing note
    in a repo). `renews` is the day it next charges, from that invoice; leave it out when the invoice does not say.
    Never guess an amount: leave the key out and say what you would need to fill it.
  - `billing`: a payment provider of one of those repos whose read-only key the person already keeps in `.env`:
    `{"owner/repo": [{"provider": "stripe", "key": "MYAPP_STRIPE_KEY"}]}`. `provider` is `stripe` or `polar`, and `key`
    is the name of the `.env` line, never its value. Nothing in `.env`: leave it out.
  - `proposal_checks`: the rules the Proposals page marks each proposal against, only from what the person says they
    take: `{"minimum_budget": 2000, "takes": ["website", "web-app"]}`. `minimum_budget` is the least a proposal can be
    worth, in dollars; `takes` is the kinds of work they take, from `website`, `web-app`, `agent-crew` and `other`.
    Never guess either one: leave `proposal_checks` out, and every kind but `other` counts as taken with no minimum.
  - `tier_prices`: what each service the person sells is worth, so a proposal draft that names the service carries its
    amount: `{"Website": 2500}`. Only from what the person says they charge; leave it out and every tier keeps an empty
    amount, as an unknown tier does.
  - `briefs`: the Briefs the person receives, as `[{"name": "Weekly report", "skill": "weekly-review"}, {"name":
    "Inbox digest"}]`. Each entry has a `name` and an optional `skill`. Only from Brief names the person's own jobs
    write, and include a `skill` only when the person walks that Brief one item at a time with a skill of their own.
    Leave it out and the page shows All alone with no "Walk it" button.
  - `repo_rename`: the old and new names of a renamed repo, `{"from": "owner/old", "to": "owner/new"}`, for the rename
    script. Only when the person renamed their repo and wants its config entries moved; leave it out and nothing is
    renamed.
  - `x_skill`: the skill that searches X through the Hermes Grok login, for example `"search-x"`. Only when the person's
    own skill uses that login; leave it out and the Grok alerts name no skill.
  - `agent_stack_dir`: the folder of the agent stack install that holds the GitHub shim and `comment_kinds.json`.
    Only when the person has that install; leave it out and Collector runs `gh` from the PATH and reads no Ask formats.
  - `foreman_dir`: the folder a foreman of the person's own keeps its slot locks and run logs in. Only when that
    folder is not `~/.hermes/foreman`; leave it out and Collector reads `~/.hermes/foreman`.
  - `crew_model`: the model the crew's profiles run by default, for example `"deepseek/deepseek-v4.1-flash-1214"`.
    Only when the person's profiles all name one model; leave it out and the Crew panel reads each profile's own
    `model.default`.
  - `aiProviders`: the AI usage panel's shown-only providers, `["anthropic", "minimax"]`, each one with a spend reader.
    Only when the person already has one shown; leave it out and the panel shows the providers the Hermes profiles name.
  - `ai_links`: where each provider's row on the AI panel links, and where its alert button goes, as
    `{"nous": "https://portal.example.com"}`. Write an entry only for a provider whose page you found in the person's
    own Hermes profiles; leave a provider out and its row and alert carry no link.
  - `waiting_profile`: the Hermes profile whose cron job works through the cards that wait on the person, for example
    `"waiter"`. Only when the person has such a profile; leave it out and Crew shows no waiting crew row.
  - `cla_allowlist`: the GitHub logins the CLA check lets merge without signing, for example `["example-owner"]`. Read
    by `scripts/cla.ts` in the CLA workflow; the workflow's `GITHUB_REPOSITORY_OWNER` is added there. Leave it out and
    only bots pass.
  - `fix_skills`: the skills the Fix buttons open in the tmux pane, `{"triage": "triage", "waiting": "waiting",
    "diagnosing": "diagnosing-bugs"}`. Only when the person has skills of their own for those prompts; leave a skill out
    and that prompt is plain text with no `/skill:` prefix.
- The GitHub CLI, if `gh auth status` says you are signed in: `gh api user --jq .login`, then `gh repo list <login>
  --limit 200`. For each repo you found, read the labels it uses: `gh label list -R <owner/name> --limit 200`. Sort the
  labels that look like a workflow into the `statuses` block Collector reads: `waiting` (the ones that wait on the
  person, in the order to show them), `working` (the ones that mean a machine holds the card), `done` (the ones that
  mean finished). Leave out labels that are not statuses (`bug`, `enhancement`, a priority, an area). Write `statuses`
  only from labels you found for it.
  When no label in any repo looks like a workflow, ask one question before looking further:
  "Do you keep status on a GitHub Projects board?" On a yes, read `gh project list --owner <login>` and
  `gh project field-list <number> --owner <login>` for each project, find the `Status` field and its options, and sort
  those options into `waiting`, `working` and `done`. When the statuses turn out to live in a Projects Status field,
  write them into `statuses` and say plainly that Collector reads lanes from labels today, so those cards will not
  land in a lane. On a no, look no further for statuses.
  When neither a label nor a Projects Status field fits, offer the agent stack's own set as an alternative
  (`AGENT_STACK_STATUSES` in `lib/statuses.ts`: `ready-for-human`, `needs-manual-qa`, `needs-info`, `needs-triage`
  waiting; `agent-in-progress`, `verify-in-progress` working; `closed` done) and say plainly that these are the names
  the agent stack uses. Never write those statuses over a set you detected.
  If the person keeps each card's lane in an issue label, that is also the `board` key: the repos in `label_repos`, the
  lane labels as the keys of `lanes`, and the P0/P1/P2 labels as the keys of `priorities`. In `tickets`, name the lanes
  the page should watch: `each` for the ones that wait on the person, `count` for the ones worth a number, `all` for
  every lane in board order. Leave `board` and `tickets` out when there are no lane labels or no `gh`, and in
  `actions_minutes` put the Actions minutes a month the person's GitHub plan includes (`gh api user --jq .plan.name`
  says which plan) only if the page does not read it right; otherwise leave it out.
- The card store, only when the person keeps some cards outside GitHub issues and runs one (`docker compose --profile
  store up` in a Collector checkout): `store` holds its address and the name of the `.env` line with this machine's
  key, `{"url": "http://127.0.0.1:4100", "key": "CARD_STORE_KEY"}`. Check it answers with that key before you write it:
  `curl -s -o /dev/null -w '%{http_code}' -H "Authorization: Bearer <the key>" <url>/v1/cards` prints 200. The board
  then reads every repo that is not in the `board` key's GitHub list from the store. No store: leave it out.
- `serve_devices`: only when the person reaches the page through Tailscale Serve from a phone or another device: the
  tailnet addresses of the devices that may use it, as `tailscale status` prints them, `["100.64.0.1"]` (both
  addresses of a device that reaches it over IPv4 and IPv6). With no list, the page refuses every request that comes
  through Serve. No Tailscale Serve: leave it out.
- `machines`: this machine as `{"name": "<what the person calls it>"}`, plus any other machine the person works on that
  you can read right now, `{"name": "vps", "ssh": "user@host"}`. Confirm each remote before you write it:
  `ssh -o BatchMode=yes -o ConnectTimeout=5 <host> 'python3 -c "print(1)"'` must print 1. A host you cannot read would
  sit on the page as a red row forever, so leave it out and name it in your report.
- `repos_dir`: the folder that holds the repos, if it is not `~/code`. `verify_label`: only if the person has a verify
  tool that labels the Docker containers it runs (`<prefix>.run`, `<prefix>.commit`); otherwise leave it out.

Then
1. Write `~/.collector/config.json` (`mkdir -p ~/.collector` first): JSON, two-space indent, only the keys you found, in the order the README table
   lists them. Run `bun run check:config` and fix every key and value it names.
2. Start it: `bun install` if `node_modules` is missing, then `bun run build`, then `bun start` (or
   `COLLECTOR_PORT=<a free port> bun start` if 4000 is taken). Run it in the background and leave it running.
3. Look at what the page found, through its API: `curl -s http://127.0.0.1:<port>/api/state`, then `/api/tickets` if
   you wrote a board and `/api/projects` if you wrote `projects`. Check that the keys you wrote are the ones doing the
   work: each machine answered, the jobs you named show with their last run, the services are up or down as you found
   them, the vendors read, the board's lanes match the board. If a key you wrote returns nothing, fix it or take it
   out.
4. Close with the five foundations, saying for each what you found or left out and which panels are dark and why:
   Machines (`machines`), Cards (`github_repos` or `store`), Statuses (`statuses`), Agents (Hermes profiles,
   providers), Repos dir (`repos_dir`). Then report in a few lines: what each key found, what is empty and why, every
   key you left out with what you would need to fill it, and the URL to open. That report is the point of the exercise:
   the person should be able to see exactly what the page knows and what it does not.
```

## Check what it wrote

```bash
bun run check:config          # names any key Collector does not read; exits 1 on one
```

That is the same list the app checks: an unknown key in `config.json` also shows as a row in Needs attention, so a
typo cannot hide. The whole list of keys is the `Config` interface in `lib/server/config.ts`, and the README's
"Configure it" table explains each one.

## What the prompt touches

`~/.collector/config.json` and nothing else. No secret goes in it: keys stay in `.env` (gitignored), and `config.json`
only names the `.env` line that holds one. Nothing else on the machine is read for writing, and nothing is installed,
restarted or changed — after the prompt your machine holds one more file, its Collector settings, in `~/.collector`,
and a page showing it.

## If you would rather do it by hand

```bash
mkdir -p ~/.collector && cp config.example.json ~/.collector/config.json   # then edit it
```

Every key is optional and the README table documents them all. With no `config.json` at all Collector still runs: it
shows the Hermes cron jobs of the machine it is on.

A running Claude Code or Codex session needs no setup either: Collector finds it on its own and shows it on Current
work, with the folder it runs in and the model it recorded.
