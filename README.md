# Collector

One local page that shows every routine (a job on a schedule) and every agent run on all your machines, live.

It is for one person running several agents, routines and websites: a laptop and a VPS or two, a handful of
repos, coding agents that build and review work in git worktrees. Collector reads all of it and puts it on one page
in your browser — what is running now, what failed, what waits on you, what it costs.

![The Collector dashboard on a new install, with nothing configured yet](docs/main-page.png)

No agent crew yet: start with [Hermes Agent](https://github.com/NousResearch/hermes-agent) and its routines, which
is what Collector is built to read. The agent stack that hands our own agents their cards (the board, the lanes, the
scripts that run them) is ours and is not published yet.

## Install

One command, on macOS and Linux:

```bash
curl -fsSL https://raw.githubusercontent.com/dividendsolo/collector/main/install.sh | sh
```

It clones Collector into `~/collector`, installs [Bun](https://bun.sh) when you do not have it, installs the app's
packages and builds it. Then it asks four questions, `Run Collector in a container? [Y/n]`,
`Start Collector when you log in? [Y/n]`, `Use the GitHub account gh is signed in to, <login>? [Y/n]` and
`Cards live in 1) a card store on this Mac, 2) GitHub issues, 3) a card store on a server? [1]`, shows a
summary with a tick you can change, saves the answers in
`~/.collector/config.json`, starts Collector on http://127.0.0.1:4000 and opens the dashboard in your browser. The
`curl | sh` command asks every question in your terminal too; only an install with no terminal at all, such as an
agent running it, takes each default and waits for nothing. `--port 4100` serves on another port, and the card store
on this Mac then takes the next free port. A yes
to the container question runs Collector in [Kiri](https://runkiri.com/); a missing Kiri is installed with Homebrew,
and with no Homebrew the install shows https://runkiri.com/ and runs from the folder, the way a no does. When Kiri's
engine is stopped, the install opens Kiri and waits up to 60 seconds for it; an engine that does not start runs
Collector from the folder instead, and the install says so. In Kiri a
yes on a Mac installs the container job with `scripts/launchd.ts --container`, so the container stays on `main`; a no
to the container question runs the app itself, and a yes on a Mac installs the login job with `scripts/launchd.ts`,
so Collector starts at every login, while a no runs it in this terminal and Ctrl-C stops it. `--container yes` or
`--container no` answers the container question with no prompt, `--start-at-login yes` or
`--start-at-login no` answers the login question, and `--github yes` or `--github no` answers the GitHub one. The
GitHub question is how Collector reads pull requests, merges, CI and deploys, and how it warns when your
Actions minutes run out; a no means it never calls GitHub, and an install where `gh` is not installed or not signed
in says so and turns GitHub off.

Where the cards live is its own answer, so a Collector with GitHub off still has a board. `1` keeps the cards in a
card store on this Mac: the install makes its key, writes it to the checkout's `.env`, and starts the store with
Collector. `2` keeps them in GitHub issues, which the install offers only after a yes to the GitHub question; it saves the 30
repos the signed-in `gh` account pushed to last as `board.label_repos`, and keeps a list that is already there. `3`
points Collector at the card store you run on a server, which the install reads once with your key before it saves
anything, so a wrong address or key stops it there. `--cards local`, `--cards github` or `--cards server` answers
this question with no prompt, and `--card-store-url` and `--card-store-key` answer its two server parts. The last
two questions are about Hermes: it says what it found ("Collector found 12 Hermes routines and 6 profiles.") and asks
to monitor them and warn when a run fails or a routine stops running, then asks about the crew's build and review agents
only when the foreman folder is there: `foreman_dir` from the config when it is set, else `~/.hermes/foreman`. A yes
saves that folder as `foreman_dir`, so the Crew panel reads the folder the install asked about. A machine with no
Hermes gets neither question, and neither answer is saved there. `--hermes yes`, `--hermes no`, `--crew yes` and `--crew no` answer them with no prompt.
Next it counts the routines that are yours: the jobs in `~/Library/LaunchAgents` and the lines in your own
`crontab`, never the ones macOS ships ("Collector found 3 launchd jobs and 2 crontab lines of your own, not Apple's."),
and asks whether to show them and warn you when one fails. `--scheduled yes` and `--scheduled no` answer that, and a
machine with none of either is not asked. Then it reads the hosts in `~/.ssh/config`, leaving out code hosts such as github.com, and asks whether you have a VPS,
a server or another computer to watch: it lists what it found, one numbered line each (`1. dev`, `2. vps`), or says
it found no host there, and the hosts you type, by number or by name (`div@vps.example.com` works too), are tested
with the same `ssh <host> python3 -` read Collector sends every refresh; only the hosts that answer are saved, as
`machines` entries after this machine's (`{"name": "loopbox", "ssh": "loopbox"}`), and the ones that do not answer
are named in the summary and left out. A machine already in the config that the install did not offer and you did not
type stays as it is, with its name; a listed host you did not pick is removed. Item 8 on the summary asks again and
replaces the answer. `--machines dev,vps` answers it with no prompt, and `--machines none` adds no host. An install
with no terminal to ask in watches this machine alone unless `--machines` names a
host, so a headless install never opens a connection nobody asked for.

Then it asks whether to show your AI providers' usage: "Show usage from your AI providers?" over one numbered line
per provider Collector can read today, Claude subscription, Nous, MiniMax, Kimi and Grok, each line saying what
Collector reads and where. A provider whose login or key Collector found on this Mac is ticked already, and a typed
number takes a tick off or puts it back. Claude's line says the Claude Code login stays in the macOS Keychain, where
Collector reads it and nothing is copied. Only the
ticked providers reach the AI usage panel, where each one shows its usage and warns you before a limit; a provider
Collector has no reader for never appears in the question, and one you listed by hand that Collector cannot read
stays in the config. `--ai-usage anthropic,minimax` answers it with no prompt, `--ai-usage none` shows none, and
item 9 on the summary asks again and replaces the answer. An install with no terminal to ask in ticks the providers it found.

Then it asks which other services you pay for: "Show other services you pay for?" over one numbered line each for X API,
Vercel, Cloudflare, Jog, YouTube and Analytics, every line saying what Collector reads, when it warns you, and the
`.env` line the service's key goes in. A service whose key is already in `.env` is ticked already, and a typed number
takes a tick off or puts it back. For each ticked service the install asks for its key and writes it to the checkout's
`.env` (`COLLECTOR_ENV` moves that file), and Enter at that prompt skips the key and says what stays empty until the
line is there. YouTube takes no key: Collector charts the channel with the Google token on the machine that holds it, so
the install asks for the channel's ID and saves it as `youtube` in `config.json`, on the machine that answer already
names or on this one. A key never goes in `config.json`. `--services x,jog` answers the question with no prompt,
`--services none` ticks none, and the summary's next item asks again. An install with no terminal to ask in ticks the services whose
keys are in `.env`.

Then it asks which sites to watch: "Collector opens each site once a minute and warns you when one goes down:" over
one numbered line each, made of the sites it found in your Vercel projects and your Cloudflare registrar domains
(the two services ticked above, read with `VERCEL_TOKEN` and `CLOUDFLARE_REGISTRAR_TOKEN`) and any site `config.json`
already holds. Every one starts ticked, a typed number takes a tick off or puts it back, and a domain typed on that
line (`shop.example.com`, or `https://shop.example.com/up`) is added as a site. The answer is `services` in
`config.json`, which is what the Services page lists and what Collector checks once a minute, warning you when a site
stops answering. A site already in the config that the install did not offer keeps its own name, `paid` and `headers`,
and one you took the tick off is removed. `--sites shop.example.com,api.example.com/health` answers it with no prompt,
`--sites none` watches no site, and the summary's next item asks again. A machine with neither Vercel nor Cloudflare
ticked and no site in its config is not asked.

Then, when the GitHub answer was yes, it asks which repos are products: "Collector lists your private GitHub repos, newest first,
and the site each one serves:" over one numbered line each, read with `gh repo list --visibility private` from the account gh is signed in to
(a public repo is not offered, and you can still type one),
newest push first. A repo whose name matches the name you gave a site, or the name in front of its domain (`example` for
`example.com`, `zero-phase` for `Zero Phase`), names that site on its line. Every repo starts ticked, a typed number takes
a tick off or puts it back, and an `owner/name` typed on that line is added. The answer is `projects` in `config.json`,
which is what the Projects page lists, each row with the site its name names and that site's health next to it. A repo
already in the config that the install did not offer keeps its own `stage`, `hosting` and `emoji`, and one you took the
tick off is removed. `--projects owner/one,owner/two` answers it with no prompt, `--projects none` shows no repo, and the
summary's next item asks again. An install that answered no to GitHub asks nothing here and writes no project.

Then it asks which status pages to watch: "Collector reads each service's public status page and warns you when it shows an
incident:" over one numbered line each, one page for every service the answers above already chose — GitHub, the AI
providers that run a status page, and the paid services — with each service's own page. Every page starts ticked, a typed number
takes a tick off or puts it back, and the answer is `vendors` in `config.json`, which the APIs page shows, with an
incident on a page you marked `high` or `critical` sorted to the top and counted by the APIs item in the sidebar.
`--vendors github,cloudflare` answers it with no prompt, `--vendors none` watches no page, and the summary's next item
asks again. A page already in the config that the install did not offer keeps its own name, feed and criticality. An
install that chose no service and has no page in its config is not asked. Five services run no page Collector can read,
so the install offers none for them: Nous, Grok, Jog, YouTube and DataFast.

Then it asks about the money each product takes in: "Do any of your products take payments?" and, for each product the
repos answer kept, one question — "Which provider does `owner/name` take payments with (stripe, polar, or none)?" — and
then that provider's read-only key, which goes in `.env` (gitignored) as `<PRODUCT>_STRIPE_KEY` or
`<PRODUCT>_POLAR_TOKEN` with `<PRODUCT>` the repo name in capitals. The answers are `billing` in `config.json`, which
puts each product's MRR, subscribers and total revenue on the Projects page. Enter keeps the provider an earlier install
saved; `none` takes the product out of the answer. `--payments owner/one:stripe,owner/two:polar` answers it with no
prompt and reads each key already in `.env`, naming any that is missing; `--payments none` leaves every product's money
unshown. Money you pay out is not asked here.

Then it asks for your first name: "Collector shows your name in the Inbox and on every card it moves. Your first
name?" — with the Mac account's first name (the first word of `id -F`) as the answer Enter takes, and the name an
earlier install saved offered back. The answer goes in `.env` (gitignored) as `COLLECTOR_OWNER`, which is the name
the Inbox counts as yours, the name a card move is written under, and the name `collect.py` gives a message line that
names nobody. `--name Ada` answers it with no prompt.

Another
folder or port: `COLLECTOR_DIR` and
`COLLECTOR_PORT`, or `install.sh --help`. When it installs Bun, Bun goes into `~/.bun`, and `install.sh` runs it from
there for the whole install. Bun's own installer adds it to your `PATH` only where your shell already has a startup
file to edit; on an account that has none — which is what a new Mac account is — it prints the line instead, and the
next terminal needs it:

```bash
export PATH="$HOME/.bun/bin:$PATH"
```

Apart from that the install writes `~/.collector/config.json` (`COLLECTOR_CONFIG` moves it), the card store's key
and the service keys in the checkout's `.env` (`COLLECTOR_ENV` moves it; in Kiri the collector container reads that same file, and the
install passes it the key as well), a card store on this Mac's database as `~/.collector/cards.db`
(`CARD_STORE_DB` moves it), and with a yes on a Mac the login jobs under `~/Library/LaunchAgents`. Nothing else
leaves the Collector folder (only `node_modules` and `.next` inside it), and nothing at all is written on the
machines it reads.

In a checkout you already have, the same script is in the folder:

```bash
./install.sh                       # install, build, ask, start and open it here
./install.sh --port 4001           # on another port
./install.sh --start-at-login no   # answer the login question with no prompt
./install.sh --help                # every option
```

With no settings at all it shows what it finds on its own: the Hermes routines, the launchd jobs and the running
coding-agent sessions of the machine it runs on.

Settings are optional and live in `~/.collector/config.json`: the install writes the two answers it asks there, and
for the rest run `mkdir -p ~/.collector && cp config.example.json ~/.collector/config.json` and edit it by hand.
[Settings](#settings) below covers the two keys worth knowing on the first day; [Configure it](#configure-it) has
all of them.

`bun dev` runs it with hot reload while you change the code. `COLLECTOR_OWNER` is the name the page and the agents
use for you: the Inbox counts the messages addressed to it, and a card you move from the page is written as that
name. The install asks for it and saves it in `.env` (gitignored); it defaults to `owner`, so set it to the name your
agents already write in their `to` field.
`COLLECTOR_STATE_DIR` moves the folder Collector writes
into, and `COLLECTOR_CONFIG` points it at a config file somewhere else. Both folders must sit outside a Collector
checkout: a folder inside one is refused at startup, because two servers there would write two different histories of
which briefs you archived. The page reads machines and routines every 15 seconds and the other panels once a minute. The board comes faster:
the server reads it every 10 seconds and pushes each change to the page (server-sent events), so a lane change shows
within about 10 seconds. No page waits on a slow reader: each panel shows skeleton rows, then fills. After a rebuild
and a restart, an open page reloads itself. When the build the page serves is behind `origin/main`, the dashboard says
so in a bar above the panels, and the bar's Update button builds and restarts now.

To start it at login on macOS, and to fill in the plists the way a stranger's machine needs them, see
[Set it up on a Mac](#set-it-up-on-a-mac). Once a checkout is the one being served, leave it alone: `install.sh`
builds into the `.next` that server is reading, so updates go through `main` and the rebuild routine.

## Uninstall

One command takes back everything the install put on the machine: the login jobs, the containers with their card
store volume and images, the `~/collector` folder and the `~/.collector` state folder. It lists what it removes and
asks first.

```bash
curl -fsSL https://raw.githubusercontent.com/dividendsolo/collector/main/uninstall.sh | sh
```

`--keep-config` keeps `~/.collector`, so a new install starts from the same answers and cards, and `--yes` removes
with no question.

## Set it up on a Mac

Three steps, and one thing a new Mac needs first.

**The one thing.** On macOS `git` and `python3` come from the Command Line Tools, and a new account has neither until
it installs them: both are shims that print `xcode-select: note: No developer tools were found` and exit 1. One
command, one dialog, a few minutes:

```bash
xcode-select --install
```

**1. Install it.** The [one command](#install) above clones Collector into `~/collector`, installs Bun, builds it,
asks whether to start it at login, starts it at http://127.0.0.1:4000 and opens the dashboard.

**2. Write its settings file.** `~/.collector/config.json` is optional: with none, Collector reads the Hermes routines, the
launchd jobs, the coding-agent sessions and the network of this Mac by itself. The install writes the one answer it
asks there. Do not copy [config.example.json](config.example.json) as it stands: it is one person's file, so its two
machines, its `example.com` sites and its subscription land on your page as rows that are not yours. Copy it only to
edit it down to something you have.

**3. Start it at login.** The plists in `launchd/` are templates with `/path/to/collector` in them. Fill them in and
load them with one command, which takes the checkout, the Bun binary that runs it and the port from the machine it
runs on (`export PATH="$HOME/.bun/bin:$PATH"` first in a terminal that has never seen Bun):

```bash
bun scripts/launchd.ts               # serve this checkout at login, on http://127.0.0.1:4000
bun scripts/launchd.ts --store       # and the card store on this Mac, which the board reads
bun scripts/launchd.ts --rebuild     # and the job that keeps it on main, below
bun scripts/launchd.ts --uninstall
```

`--port 4001` serves another port; `--print` writes nothing and shows the jobs it would load. The serving and
rebuild routines write their output to `/tmp/collector.log`; the card store writes its output to
`/tmp/collector-store.log`, and `--store` is the folder job's: a container runs the store from `compose.yaml`.

The rebuild routine is the second one: every five minutes it checks whether the build the page serves is behind `main`
and, when it is, pulls it and builds into `.next-rebuild` beside the served `.next`. A finished build is swapped in and
the server restarts on it, so open pages reload onto the new build with no click: at most once per new commit, and
never twice within five minutes. A failed build is logged (`[rebuild] build failed`), the served `.next` is left as it
was, and nothing restarts. `bun scripts/rebuild-if-stale.ts --check` is the read-only form of that check.

The dashboard runs the same check against `origin/main` and, while a newer commit is waiting, a bar above the panels
says which build the page is serving. Update runs that job on the spot: `--now` skips the five-minute wait, and
`--status <file>` writes each phase to a file the page reads, so a failed build is reported in the bar and the page
keeps serving the build it had. Update restarts the launchd job that runs the page, whatever that job is called
(`COLLECTOR_LABEL` names another). A Collector started by hand with `bun start` restarts itself: the update runs
detached from the server it stops, stops only the process serving this checkout on the page's port, swaps the build
in, starts a new `bun start` on the same port with the same environment, and waits for it to answer. If the new
server does not answer, the old build is put back and started, and the bar says the update failed and why. A
Collector already sitting at "ready" shows a Restart button that swaps the build in and restarts in place of the
instruction to stop and start it. Where Collector cannot restart itself (`bun dev`, a standalone container), the bar
says to stop and start it again instead of promising a reload. The page's server reads `origin/main` without holding
up any other request: one fetch at a time, given up after 15 seconds, and the answer is kept for ten minutes.

`install.sh` does not install that job, so a Collector installed the usual way never updates by itself: the bar is how
it learns a new version is out, and Update is how it moves. `--rebuild` is for the machine that wants the job anyway.

The Claude login is not copied anywhere. The AI usage row runs `security find-generic-password -s
"Claude Code-credentials" -w` when it reads the Claude subscription, so the login stays in the macOS Keychain, and
nothing is written to disk, logged or sent anywhere but Anthropic's own usage API. In a container the same command
runs on this Mac over the ssh hop the container already reads the Mac through (`COLLECTOR_LOCAL_SSH`), so Kiri shows
Claude usage too. A Collector upgraded from an older install deletes the `claude-login.json` an older launchd job
wrote, and `bun scripts/launchd.ts` removes that job.

## Requirements

- macOS: the Command Line Tools (`xcode-select --install`). `git` and `python3` come from them, and a new account has
  neither until it runs that: both are shims that print `xcode-select: note: No developer tools were found` and exit 1,
  which stops the [one command](#install) at its `git clone`.
- [Bun](https://bun.sh) 1.4 or later, which `install.sh` installs when it is missing. Collector is a Next.js app
  (TypeScript); `bun install` gets the rest.
- Python 3.9 or later, standard library only, on this machine and on each remote machine: `collect.py` reads each one.
  On a new Mac this is the Command Line Tools' Python.
- `git`, on the machine that installs, and on any machine that runs the rebuild routine: it downloads the checkout and
  keeps it on `main`.
- SSH access (key-based) to each remote machine, with `python3` on it. Reach each machine over a private network such
  as Tailscale, with its SSH port closed to the public internet: Collector only ever connects out from this machine to
  the servers, and a server never needs to reach this machine, so the laptop is never opened to a server.
- The [GitHub CLI](https://cli.github.com) (`gh`), signed in with the `user` scope (`gh auth refresh -h github.com -s user`), for the board, the API limit, Actions minutes and dollars (the billing usage summary of the signed-in account; without that scope GitHub answers 404, the panel says it could not read them, and set `actions_minutes` in `config.json` if your plan is not read right), and the Projects page.
- Optional: Docker, for verify runs in the Running now table.
- Optional: the [Vercel CLI](https://vercel.com/docs/cli) (`vercel`), signed in with the account that holds your projects. The Projects page then names the Vercel projects it finds, matched to the repos you chose, in the Hosting column; without it that column shows only what the repos themselves say.

## What it shows

The Dashboard answers these questions at a glance:

1. **Priority tasks:** each row says who, what and why in plain words ("Lead Watch failed on buildbox: it timed out"),
   with the error itself in its hover (`lib/reasons.ts`): which routine failed, which host cannot pass a repo's
   checks, which GitHub limit is nearly gone (the API limits, and GitHub Actions minutes at 90% of what the plan
   includes; that row carries the dollars billed this month on its right). The APIs page shows the same bar for Jog's
   runner minutes beside them, and the Dashboard shows the Jog bar in its own panel. A failed routine's row leaves as soon
   as its Fix session marks that run fixed (`POST /api/job-fixed`, kept in `fixed-jobs.json`), and returns only when a
   later run fails; the Routines page then reads "Fixed" until the next run.
2. **Crew:** beside Priority tasks, each foreman position on each machine (builder 1, builder 2, reviewer, the
   foreman itself, and the waiting crew where its Hermes profile exists; each builder's icon carries its slot number,
   the rows at work on a card first, and the waiting crew last while it idles), what fills
   it, and what it does now: the card
   and for how long (a live dot, and a clock that ticks each second), "☕ getting coffee" when free, waiting while the
   foreman verifies or merges its card, paused
   (`~/.hermes/runs-paused`), or unreachable when the machine does not answer. The foreman and waiting crew rows
   read `last 2:01 PM | next 2:02 PM`, in the clock the EST/UTC toggle picks; while the waiting crew works a batch,
   its row names the card it checks now and draws a bar for the batch. The time on a builder, reviewer or waiting
   crew row turns amber after 30 minutes on one card and red after 2 hours, and at red the card is a Priority tasks
   row too.
3. **Running now:** which agent or script works on which card, in which repo, on which machine, and for how long. Hover a card number to read what the card is for.
   A build turns amber after 30 minutes and red after 2 hours.
   A process left in a card's worktree — a test server nothing stopped — is its own row: `leftover`, the program it
   runs with the port it listens on (`bun start :4123`), and how long it has been there. It is never named after the
   work script, and the work script's own rows say the step it is on (preparing, verifying, merging), never `building`.
   The table also shows the model each agent calls now (a fallback model shows too).
   A coding-agent session is a row only when it runs on a terminal: the Claude, Codex or Pi a tool starts in the
   background (with no terminal) is not an interactive session, so it has no row.
4. **Service health:** whether each of your sites is online, slow (over 3 s), or down, checked once a minute.
5. **AI usage:** one line per AI provider your Hermes profiles use (each profile's `config.yaml`), read from the
   provider. Plans (subscriptions with usage windows) show bars like the GitHub limit: the Claude subscription
   through Claude Code's own login, read from the macOS Keychain each time and never copied (read only, never
   renewed), the MiniMax coding plan through
   `MINIMAX_API_KEY` in `~/.hermes/.env`, and Grok as a login check (xAI has no usage API for subscriptions).
   Pay-as-you-go credits (Nous, through Hermes's portal login) show the balance. Under $5, under 10% left, or a
   failed login goes to Priority tasks. A provider whose plan lapsed says why, in the provider's own words. Each
   row's X removes that provider from the `fallback_providers` of every Hermes profile on every machine, and an
   **Add provider** button appends one; each does it only on its own confirmation. The Subscriptions page has both
   panels on top, then your subscriptions, with annual
   charges counted as a twelfth a month and the day each one renews (`subscriptions[].renews`); every eye button blurs every amount, so you can share the screen.
6. **Work:** open cards on the board, cards closed as done today and in 30 days, deploys today per repo (production
   GitHub deployments, or successful CI jobs named "deploy" on pushes to main, plus the deploys the machines
   record). Each number opens its own history — the last 30 days, 12 weeks or 12 months as a bar chart, with the
   change since the period before it. The Week in code page (`#/week`) holds one 1600x900 image of the finished
   week — the same numbers, the contributions of each day, and the two repos with the most merged pull
   requests — to copy or download for a post. The Waiting on you panel lists every ticket in the waiting statuses (`statuses.waiting`, the old `tickets.each`), with one filter button per status; its red
   count, and a red dot on Work in the sidebar, are the P0s. A triage card waits there only once the waiting crew has read it
   (`crew-checked`); the needs-triage filter carries a second count of the cards held back for the crew, and that count
   lists exactly those cards, each marked as waiting on the crew. Its New card button opens a form that files the card
   in the card store for a repo the store holds, or creates a GitHub issue in a roster repo (`status repos --json`) and
   sets its status, needs-triage unless you choose another.
7. **Routines:** every routine on every machine — Hermes's own, launchd's on a Mac, this user's plain
   `crontab` lines and the systemd timers on Linux — with its status, machine, schedule, last run, and last result.
   A crontab line keeps no run history, so its row says so instead of reading as a failure; a systemd timer shows the
   last exit of the service it starts, so a run that failed shows as failed.
   Each routine opens its own page: its setup (model, output, size in characters or lines and tokens), its schedule,
   its run counts, the agent's full prompt or the script's source, the last error, and its last 10 runs. A finished
   Hermes run also lists what it changed outside its workspace, read from its session's tool calls: cards it set,
   commented on or closed, emails it sent, commits and PRs it wrote, and files it wrote outside its folder and outside its
   own profile home, scratch included (`effects` on the run: `{cards, emails, commits, files}`); a run with none says "No outside changes."

The **Work** page shows your GitHub contribution heat map, then lists every open card on the board (the `tickets` key's `all` lanes): repo, card, title, lane,
priority, labels, and how many days ago it was opened: P0 first, then P1, P2, and no priority; inside one priority, in lane order, then oldest first.

The **Card flow** page draws every status a card can have and the statuses it can move to, and lists the statuses
Collector reads here. Every card number on the page opens that card's page (`#/card/<repo>/<n>`), which draws one of
two things. A card in the `store` key's card store opens the **store card**: its description as Markdown, its
status, priority, type and area, a form that changes those four, and its history — who changed what, and when, from
the store's own record. A store card also takes comments on that page, each one drawn with its images. A card that
is still a GitHub issue opens its **journey**: the whole
history of one card, drawn on the same flow — the path the card took, node by node in time order, with the number of
visits on a status it passed more than once — and one row per step beside it: when, the status, who moved it, how
long it stayed, and the comment that says why, linked. The line at the top answers the question the view is for: "In
needs-info since 14:39, because …". The journey page carries the link to the card on GitHub. It reads the issue's own
timeline and never moves a card.

Cards are drawn as their repo's mark and `#number`: the repo's favicon when it has one, the GitHub mark for a public
repo, and the repo's initial when there is no mark. Cards in the card store are numbered in one sequence across
every repo: a new card takes the next number after the store's highest number. A card that was renumbered when the
store moved to one sequence still opens from its old `#/card/<repo>/<n>` link, and the page shows its current number.
Cards that stay on GitHub keep GitHub's per-repo numbering.

The **Agents** page shows Running now, then every Hermes profile on every machine, A to Z: a short note, the type,
the model, the machine, and how many routines the profile runs. Each agent opens its own page with its model,
provider, last session, rules summary, the routines it runs, and its recent work: the last 20 runs that profile
built or reviewed, newest first, each with the card it worked on, what it did, how it ended, and how long it took.

The **Crew** page is one picture of the work happening now: a figure for each held slot with its card and elapsed
time, a figure for each foreman Collector sees (an idle one shows its last and next tick), and an empty place for
each free slot. A working figure acts out its job — a builder stacks its blocks, verify sweeps a scan line down the
work, the reviewer's page reads line after line — and a figure with no card holds still. The floor is ordered by what each
figure is doing (building, verify, reviewing), never by machine; hover a figure or tab to it to see which machine
it runs on. A paused or unreachable machine's figures stay in the picture, greyed, with the reason in the tooltip.

The **Projects** page shows the repos you choose: product name, repo, type, status, hosting, live URL, health, and the stage you set in `config.json` — the ladder's `idea`, `manual`, `build`, `first-100`, `grow` or `sustain`, or `shelf` / `none`, with the paying-customer count and the day that count was true, and a `cold` marker with its day when the product has gone cold; a project with no stage shows nothing there. Hover a row to read what the project does (the repo description). Collector itself shows its localhost address as the live URL.
Each project opens its own page with the last push, open issues and PRs, CI on the default branch, the card an
agent works on now, and the tech stack read from the repo's `package.json` and `Gemfile`. Hosting states a fact or states nothing: the host a Kamal
deploy config names (`config/deploy.yml`'s `servers`, so `Kamal on vps`), the Vercel projects your account holds
(the [Vercel CLI](https://vercel.com/docs/cli), matched to the repo by name), or the `hosting` you set in `config.json`. A config file on its own never sets it: a repo whose hosting cannot be determined shows nothing, and a repo that has both shows both.

Each project page also shows a Stats card: monthly spend (subscriptions tagged with the project), MRR and ARR and
total revenue (from the project's payment providers, Stripe and Polar), and revenue and visitors over 30 days
(from DataFast). The Payment keys page (`#/keys`) shows how to make each read-only key and whether it works.

The **Network** page shows every port each machine listens on — TCP and UDP, with the process that owns it, one row
per port — and who it is accessible to: anyone on the internet (red), its tailnet (green), the machine's local
network (grey), or the machine alone. Collector works this out from the address the port is bound on and the machine's own
addresses: a port on every address of a machine on a home network is open to that network, and the same port on a
machine with a public address is open to the internet. It does not read the firewall, so a firewall may still block a
port listed here. The same read says whether sshd takes password logins or root login. A machine with ports open to
the internet gets one error row in Priority tasks naming them, so one busy machine cannot bury every other warning.
A port open only to the local network is no warning.

It reads only, apart from what you click yourself. The two buttons (Start Tailscale, Start Hermes) act on the
machine Collector runs on, your repo choice is saved to `config.json`, and the AI usage panel's X and **Add
provider** write the `fallback_providers` chain of your Hermes profiles, each only on its own confirmation. It
never changes a routine or a card.

## Settings

The install's answers are on the Settings page, at `#/settings`: one row for each question it asked, as a tick or a
field, and a change saves at once and shows on the page without a reinstall. In a terminal, `bun run settings` asks the
same questions with the current answer as the default, so Enter keeps one; `bun run settings --show` prints them all,
`--list` prints their names, and `--set hermes=no` saves one with no prompt. The page and the command write the same
settings, through `lib/server/settings.ts`: the answers in `config.json`, and the keys and your name in `.env`.

Every key in `config.json` is optional, and Collector runs without the file at all. Two are worth knowing on the
first day, since they change what the page reads rather than adding a panel to it:

- **`statuses`** — which card statuses Collector reads. `waiting` is the Waiting on you list: only those lanes, in
  the order you write them. `working` is the statuses that say a machine or a session holds the card (a card there
  with no run behind it shows how old the data is instead of its status). `done` is the statuses that mean finished:
  those cards are not open work and not a wait. Left out, it reads the four waiting lanes of the agent stack, the two
  working ones and `closed`. The Card flow page lists the sets the page is reading.

  ```json
  {
    "statuses": {
      "waiting": ["blocked-on-me", "review-me"],
      "working": ["in-progress"],
      "done": ["closed"]
    }
  }
  ```

- **`watch`** — the agents and routines of your own you want a warning about, on top of the ones Collector reads by
  itself (Hermes's routines, launchd's, `crontab -l`'s lines, the systemd timers, the Hermes gateway and its ticker, and
  the running Claude Code and Codex sessions). One entry names one thing and the signal that says how it is doing:

  ```json
  {
    "watch": [
      { "name": "Nightly backup", "launchd": "com.example.backup" },
      { "name": "Sync", "log": "~/.logs/sync.log", "fail_on": "error", "idle_after": 3600 },
      { "name": "The crew", "heartbeat": "~/.work/crew.beat", "idle_after": 900 },
      { "name": "My agent", "process": "my-agent.py" },
      { "name": "My Claude Code session", "session": "claude" }
    ]
  }
  ```

  `process` (text its command line carries while it runs), `session` (`claude` or `codex`, a running coding-agent
  session), `launchd` (a label: its last exit code says whether its last run worked), `log` (a file: its last line
  against `fail_on`, and how long since anything was written), or `heartbeat` (a file the agent writes as it goes,
  holding an epoch second or nothing), with `idle_after` seconds without a write (default 900). `machine` names the
  machine it lives on, by the name in `machines`; left out, the machine Collector runs on. A failure is an error in
  Priority tasks, and idle too long a warning.

Every other key is in [Configure it](#configure-it) below, and `bun run check:config` names any key Collector would
never read, so a typo cannot hide.

## Configure it

`config.json` is yours and stays out of git. Every key is optional.

| Key | What it does |
|---|---|
| `machines` | The machines to read, in table order: `{"name": "laptop"}` for this machine, `{"name": "vps", "ssh": "user@host"}` for one over SSH. |
| `jobs` | One plain-words line per routine name, shown in the "What it does" column. |
| `launchd_prefixes` | macOS: only launchd jobs whose label starts with one of these show in the table. Left out, every job in your own `~/Library/LaunchAgents` shows, and never the ones macOS ships. |
| `ok_exits` | launchd exit codes that mean success for one job: `{"<label>": {"<code>": "<text>"}}`. |
| `work_script` | A script that picks up cards and starts agents. `jobs` are the routines that start it, `name` is the name shown when it runs a step itself, `steps` is an optional folder where it writes what it does on each card now (one JSON file per card: `repo`, `card`, `step`, `since`, `pid`; the step shows on the script's own row, and a process in a card worktree with no step file and no verify run is a `leftover`, named after the program it runs, never after the script). |
| `card_start` | The action the Start button on an On deck row runs on its card (the button shows on the Mac side only; on the phone the start route refuses it): `{"action": "session"}` (the default: an interactive session in a tmux pane) or `{"action": "hermes", "profile": "<name>"}` (a named Hermes profile, run with `hermes -p <profile> chat -Q --accept-hooks -q "<prompt>"`). `yolo` is off unless you set it `true`, which adds `--yolo` to the Hermes command. Collector records the session-to-card link in `session-cards.json` beside `config.json`, so Crew shows the card on the agent's row and On deck drops it while the session's pane is open. |
| `watch` | The agents and routines of your own you want a warning about, on top of the ones Collector reads by itself (Hermes's routines, launchd's, `crontab -l`'s, the systemd timers, the Hermes gateway and its ticker, and the running Claude Code and Codex sessions): `[{"name": "Nightly backup", "launchd": "com.example.backup"}, {"name": "My Claude session", "session": "claude"}]`. One entry names one thing and the signal that says how it is doing: `process` (text its command line carries while it runs), `session` (`claude` or `codex`, a running coding-agent session), `launchd` (a label; its last exit code says whether its last run worked, and an `ok_exits` entry for that label still means success), `log` (a file: its last line against `fail_on`, and how long since it was written), or `heartbeat` (a file it writes as it goes, holding an epoch second or nothing) with `idle_after` seconds without a write (default 900). `machine` names the machine it lives on, by the name in `machines`; left out, the machine Collector runs on, since a process, a launchd label and a file each belong to one machine. A failure is an error in Priority tasks and idle too long a warning; a `process` or a `session` that is not running reads as idle right away, and a file that was never written as idle too. Checked every 15 seconds with the machines. |
| `verify_label` | The Docker label prefix your verify tool puts on its containers (`<prefix>.run`, `<prefix>.commit`). A running verify shows as the card's current task. |
| `services` | Sites to check once a minute: `[{"name": "My app", "url": "https://example.com", "paid": true}]`. `paid` says the service takes money: the Services page lists the paid ones first, under Paid, and the rest under Non-paid. A service with no `paid` is non-paid. A project whose repo name matches a service name shows that service's status. A service on a private network takes its tailnet address: `{"name": "My counter", "url": "http://counter.tail000000.ts.net:3300/up"}`. The check is one GET of the url exactly as written, so the url names the path that answers, not just the host. |
| `vendors` | The outside services you depend on, by their public status page: `[{"name": "GitHub", "url": "https://www.githubstatus.com", "criticality": "critical"}]`. `criticality` is how much you depend on it — `low`, `medium`, `high` or `critical` — shown on the APIs page, where a `high` or `critical` vendor whose page shows an incident sorts to the top; the install ticks `attention` on every page it writes, and only a page with `attention` warns you of an incident (one you added by hand shows on the APIs page and never warns until you set `"attention": true`). The Collector reads the page's feed by its shape: Statuspage (`/api/v2/summary.json`), Datadog status pages (`/config.json`), Better Stack (`/index.json`) and Stripe (`/current`) are found from `url`; any other feed goes in `"feed"` (Google Cloud's `incidents.json` is read too; for example X: `{"name": "X API", "url": "https://docs.x.com/status", "feed": "https://developer.x.com/api/status"}`). Open incidents show on the APIs page, and the APIs item in the sidebar counts the vendors with one (red for a major or critical one); they never go to Priority tasks, since there is nothing to do about them. A service with no status page can use `"probe"`: one GET of an API that answers without a key (Nous: `https://inference-api.nousresearch.com/v1/models`), slow over 3 seconds, an outage on an error. A page with no feed it can read shows as a link. Checked every 5 minutes. |
| `domains` | Domains for the Domains page: `["example.com"]`. Registrar and expiry come from the public registry (RDAP, or `whois` where the registry has no RDAP), plus the HTTPS certificate's expiry. Auto-renew is optional: Vercel domains use `VERCEL_TOKEN` in `.env` (or the Vercel CLI login), Cloudflare domains use `CLOUDFLARE_REGISTRAR_TOKEN` in `.env` (an API token with Account Registrar: Domains Read and Account Settings Read); the page shows the steps. Checked every 12 hours; Priority tasks warns 30 days before a domain expires, 60 days before one with auto-renew off, and 14 days before a certificate runs out. |
| `analytics` | The analytics sources for the Analytics page: `[{"name": "My analytics", "url": "https://analytics.example.com", "key": "ANALYTICS_STATS_TOKEN", "sites": ["example.com"], "tz": "America/New_York"}]`. A source is any service that answers `GET <url>/api/stats?site=&from=&to=&limit=` with a bearer token. A source on a private network takes its tailnet address the same way, `"url": "http://counter.tail000000.ts.net:3300"`, and the page reads `<url>/api/stats` there. `key` names a line in `.env` that holds the token, `sites` are the sites it counts, and `tz` is the time zone its days are in (default: this machine's). The page shows each site's visitors, pageviews, goals and money (the net, with gross and refunded per currency) for the last 7 or 28 days, and the picked site's chart, pages, referrers, goals, countries, devices, browsers and funnels. When the source also answers `GET <url>/api/channels?from=&to=`, the page adds two rings, impressions and visitors by channel (Google, Google AI answers, Bing, YouTube, AI apps, X, other sites, direct), or the same as a table with clicks and click-through rate, for one site or all; a channel opens to its top pages and its searches or referrers. The top chart and the channels' 3 months come from one read over the same whole weeks, so their totals match. The weekly impressions line adds up every source that is measured, and a growth rate uses whole Monday weeks only, from the first week all of those sources were measured. A channel nobody measures shows "–" or "not collected yet", never 0. Read every 5 minutes. |
| `github_repos` | Public GitHub repos shown as cards on the Analytics page, with a GitHub mark: `[{"repo": "owner/name", "name": "My tool"}]`. Each card shows the repo's stars, forks and release downloads all-time along with its unique visitors over GitHub's own 14-day window, read through `gh` (the traffic numbers need push access to the repo), cached 10 minutes. |
| `youtube` | A YouTube channel charted at the bottom of the Analytics page: `{"machine": "vps", "channel": "UC..."}`. `machine` names the machine in `machines` that holds the channel's Google token — `~/.hermes/youtube/google_token.json`, with its `client_secret_*.json` beside it and the `yt-analytics.readonly` scope — and `channel` is the channel's own ID. The read sends a small Python script to that machine over SSH, so the token never leaves it, and shows the channel's views, watch minutes, subscribers gained, likes and comments for each Monday week of the last 3 months, with the week-over-week change beside the views, subscribers and comments totals. Read every 10 minutes. |
| `statuses` | The card statuses Collector reads. `waiting` is the Waiting on you list: only its lanes, in the order written, so `{"waiting": ["blocked-on-me", "review-me"]}` shows exactly those two, in that order. `working` is the statuses that say a machine or a session holds the card, so a card there with no run behind it in a stale read shows how old the data is instead of the status. `done` is the statuses that mean finished: those cards are not open work and not a wait. Every set left out is the agent stack's own — and `waiting` uses `tickets`'s `each` when that is set, sorted by the agent stack's order as it always was, so a config with `each` keeps the exact list it had. The Card flow page lists the sets the page is reading. |
| `tickets` | The lanes the page shows: `{"each": ["needs-info"], "count": ["needs-triage"], "all": ["needs-triage", "needs-info", "ready-for-agent"]}`. `each` is the older name for `statuses.waiting` (leave it out when you set that). The Waiting on you panel on the Dashboard lists every ticket in the waiting lanes, with the reason from the comment that moved it there, and one row with the count for each `count` lane. `all` lists every lane on the board, in board order, for the Work page and the open-card count. Without a `board`, `"command": ["my-tracker", "list", "{lane}", "--json"]` runs once per lane (with `{lane}` replaced) and prints a JSON list of tickets with `repo`, `number`, `title`, `url`, `priority`, `labels`, and `createdAt`. |
| `board` | Cards whose lane is an issue label: `{"lanes": {"needs-info": null}, "priorities": {"P0": "P0"}, "label_repos": ["owner/repo"], "products": ["a-product", "another-product"], "interval": 10}`. The keys of `lanes` are lane labels (on top of `tickets`'s `all`), and the keys of `priorities` are the priority labels (P0, P1, P2); their values are not read. `label_repos` lists the repos to read; when `~/.local/bin/status repos --json` answers, its list is used instead. The open issues of those repos are read in one GraphQL search (1 point) every `interval` seconds while a page is open, and every minute when none has been open for two minutes. `products` is the order the queue puts your projects in when two cards have waited the same time, written as repo names: a repo the list does not name comes after every one it does. |
| `store` | Where the cards of a repo that left GitHub live: `{"url": "http://127.0.0.1:4100", "key": "CARD_STORE_KEY"}`. `url` is the card store's address, and `key` names the line in `.env` that holds this machine's key for it. The board reads the store for every repo that is not in the `board` key's GitHub list, so a moved repo's cards show on the Dashboard, in Waiting on you and on the Work page like any other card, with the card's status as its lane and its priority and area from its own fields. A card the store holds opens its store page (`#/card/<repo>/<n>`): its description as Markdown, its status, priority, type and area, a form that changes those four, and its history; a store that does not answer says so on that page rather than falling back to GitHub. A store that stops answering shows a red bar on every page, and the cards from its last good read stay. The Proposals page keeps its own rows in the same store when this is set, so every Collector pointed at one store shows the same proposals; with no `store`, the proposals stay in `proposals.json` beside `config.json`. A proposal can name the repo that holds its cards and its production and stage sites: its card then links both sites and counts the open cards, and once every card of an approved or signed one is closed, Priority tasks says to tell the client. The `cards` key decides whether the board reads the store at all: `"local"` and `"server"` read only the store, `"github"` reads none. |
| `serve_devices` | The tailnet addresses of the devices that may use Collector through Tailscale Serve: `["100.64.0.1", "fd7a:115c:a1e0::1"]`. Tailscale Serve writes the caller's own address into `X-Forwarded-For`, so this list names devices, not people; a device that reaches the page over both IPv4 and IPv6 needs both addresses. Left out or empty, every tailnet request is refused, which is the default and the safe one. |
| `subscriptions` | What you pay for: `[{"name": "Hosting", "amount": 20, "billing": "monthly", "currency": "USD", "renews": "2026-12-01"}]`. `billing` is `monthly` or `annual`, and `renews` is the day it next charges (`YYYY-MM-DD`), shown in the Renews column; a renewal inside the next 7 days is a warning in Priority tasks with the amount. |
| `projects` | The repos on the Projects page: `{"owner/repo": {"stage": {"name": "first-100", "customers": 3, "as_of": "2026-11-30", "cold": "2026-11-16"}, "hosting": "vercel"}}`. `stage` is where the project stands on Sahil Lavingia's ladder — `idea`, `manual`, `build`, `first-100`, `grow` or `sustain` — or `shelf` (built and kept, not launched) or `none` (not a product on the ladder), and shows in the page's Stage column with the paying-customer count, the day that count was true (`as_of`) and a `cold` marker with its own day. `name` is required; the rest are optional. A stage value Collector does not know is refused by `bun run check:config` and named in Priority tasks, a stage written as a bare string included. A repo with no stage shows nothing there. `hosting` names where a project runs when nothing Collector can read names a host — `local`, `vercel`, `kamal`, `fly`, `netlify`, `railway` or `render` — and shows in the Hosting column; a value outside that list is refused the same way. `emoji` is the mark the page draws for a project that has no icon file of its own. A plain list of `owner/repo` strings also works, and the "Choose repos" button writes this key, keeping each repo's whole stage, hosting and emoji value when it saves. |
| `agent_notes` | One short note per Hermes profile, shown in the Agents table: `{"builder": "Builds cards"}`. A profile with no note shows "No note yet". |
| `X_BEARER_TOKEN` (`.env`) | Optional: the X API app's bearer token. The APIs page then shows the credit balance (`/2/usage/credits`) and posts read against the monthly cap (`/2/usage/tweets`); under $5 of credit goes to Priority tasks. |
| `billing` | Each project's payment providers: `{"owner/repo": [{"provider": "stripe", "key": "MYAPP_STRIPE_KEY"}]}`. `provider` is `stripe` or `polar`; `key` names a line in `.env` (gitignored) that holds a read-only key. The install writes this and the key for every product that answered which provider takes its payments; the Projects page shows that project's MRR, subscribers and total revenue, and an entry whose key is missing says so. |
| `actions_minutes` | The Actions minutes a month your GitHub plan includes. Left out, the plan's own numbers are used; set it when the page reads your plan wrong. |
| `PAGEROAST_URL`, `PAGEROAST_ADMIN` (`.env`) | Optional: the address of a PageRoast install and its admin key. Collector then asks it for a full teardown of each page in `services` after a deploy and again when its last roast is 7 days old, at most once a day per page, and shows the score. A score under 80 files a P1 fix card and a blocked re-roast card in the page's repo on the status roster, with the report's top 3 fixes, its words to cut and the full report as a comment, unless that repo already has an open roast card. A roast that fails says so beside the old score and is not tried again for a day. `bun run full-roast` roasts every page now, `--site <name>` one. Health-check addresses such as `/up` are skipped. |
| `JOG_TOKEN` (`.env`) | Optional: the [Jog](https://usejog.com) runners your GitHub Actions jobs moved to. `JOG_TOKEN` is a Jog personal access token (7, 30 or 90 days, access `advice`, made at usejog.com/account/-/tokens). The APIs page then shows this month's Jog runner minutes against the 5,000 free minutes a month each account includes. A token reads Jog's advice and its runs, nothing else on Jog, so the accounts are the ones it answers for — no login is set in `.env` (`JOG_ACCOUNT` still names one if you want only that account read). |
| `repos_dir` | The folder that holds your repos (default `~/code`). |
| `container` | Whether Collector runs in a container, `"yes"` or `"no"`, as the install's answer to "Run Collector in a container?"; a `"yes"` runs it in Kiri, installing Kiri with Homebrew when it is missing. |
| `start_at_login` | Whether Collector starts when you log in, `"yes"` or `"no"`, as the install's answer to "Start Collector when you log in?"; a `"yes"` installs the login job with `scripts/launchd.ts`. |
| `github` | Whether Collector reads GitHub with the `gh` command, `"yes"` or `"no"`, as the install's answer to "Use the GitHub account gh is signed in to?"; a `"no"` means Collector never calls GitHub, so pull requests, merges, CI, deploys and the Actions minutes warning stay empty. |
| `cards` | Where the cards live, as the install's answer: `"local"` (a card store on this Mac), `"github"` (GitHub issues) or `"server"` (a card store you run). The board reads that one place: with `"github"` it reads the board's issues and no store, with `"local"` or `"server"` it reads the `store` key's card store and asks GitHub for no cards. Pull requests, merges, CI and deploys still come from `gh`. Left out, Collector reads both, the store beside the board. |
| `hermes` | Whether Collector reads this machine's Hermes routines and profiles, `"yes"` or `"no"`, as the install's answer to "Monitor them, and warn you when a run fails or a routine stops running?"; a `"no"` means no Hermes routine row, no profile row and no failure warning from either. Left out, Collector reads every Hermes profile it finds. |
| `scheduled` | Whether Collector reads your own launchd jobs (`~/Library/LaunchAgents`, never the ones macOS ships) and your own `crontab -l` lines, `"yes"` or `"no"`, as the install's answer to "Monitor them, and warn you when a run fails?"; a `"no"` means no launchd job row and no crontab row, so a failed run of either raises nothing. A crontab line keeps no run history, so only a launchd job's failed run is a warning. Left out, both are read. |
| `crew` | Whether Collector reads the crew's build and review positions from your foreman folder (`foreman_dir`), `"yes"` or `"no"`, as the install's answer to "Monitor the crew's build and review agents?"; a `"no"` leaves the Crew panel empty. The install asks this only when the foreman folder exists (`foreman_dir`, else `~/.hermes/foreman`), and a `"yes"` saves that folder as `foreman_dir`. |
| `foreman_dir` | The folder your foreman keeps its slot locks, `foreman.log` and run logs in. Set it to the folder your orchestrator uses; left out, the Crew panel stays empty. |
| `crew_model` | The model the crew's profiles run by default: `"deepseek/deepseek-v4.1-flash-1214"`. The Crew panel's "Why this model" line compares a run's model with this to say whether the run is on the crew's default; left out, the panel trusts the profile's own `model.default` that `collect.py` reads, and a run with no reason names no default model. |
| `proposal_checks` | The two rules the Proposals page marks a proposal against: `{"minimum_budget": 2000, "takes": ["website", "web-app"]}`. `minimum_budget` is the least a proposal can be worth and still qualify, in dollars; the budget range a client picks qualifies when its top reaches it. `takes` is the kinds of work you take, from `website`, `web-app`, `agent-crew` and `other`; a proposal whose answer is not in the list carries a flag. Left out, there is no minimum and you take everything but `other`. Each proposal then shows one badge ("Qualified", "1 flag", "2 missing") and, opened, its four checks with the line that says why. |
| `tier_prices` | What each service you sell is worth, so a proposal drafted from a lead that names the service carries its amount: `{"Website": 2500, "Web app": 5000}`. A lead line like `Tier: Website` takes the amount here, and a price written in the line (`Tier: Website ($2500)`) is used instead. A tier this table does not name leaves the amount empty, the way an unknown tier does. |
| `briefs` | The Briefs you receive, in the order the Briefs page shows their filter buttons on top of All: `[{"name": "Weekly report", "skill": "weekly-review"}, {"name": "Inbox digest"}]`. Each entry has a `name`, an optional `skill` and an optional `filter`. A Brief with a `skill` shows the "Open" button, which starts that skill on the Brief you have open instead of the oldest one, with the agent and in the app picked in Settings (a tmux pane when none is picked); a Brief with no `skill` shows no button. `"filter": false` keeps the Brief's filter button off the page. The filter buttons each show the number of Briefs they would show, and the filter you pick holds while the page is open. Left out, the page shows All alone and no Brief shows "Open". |
| `repo_rename` | The old and new names of a renamed repo, for `bun scripts/rename-repo.ts`: `{"from": "example/old-repo", "to": "example/new-repo"}`. Both are `owner/name`. The script rewrites every entry in `config.json` and `stages.json` from `from` to `to`; a file that already names both is refused and left alone. Left out, nothing is renamed. |
| `x_skill` | The skill that searches X through the Grok login in Hermes: `"search-x"`. The Grok login alerts on the AI page name this skill when the login is missing or failed. Left out, the alerts name no skill. |
| `agent_stack_dir` | The folder of the agent stack install that holds `vps/bin/gh` (the GitHub shim Collector runs `gh` through) and `vps/scripts/comment_kinds.json` (the Ask and message formats): `"~/.local/share/example/current"`. Left out, Collector runs `gh` from the PATH and reads no Ask or message format. |
| `aiProviders` | Providers the AI usage panel shows whether or not a Hermes profile names them: `["anthropic", "minimax"]`. Each slug must have a spend reader (`anthropic`, `nous`, `kimi-coding`, `minimax`, `xai-oauth`); the panel's **Add provider** button writes this key, and **Hide** takes a shown-only slug off it. The row it adds reads that provider's spend and touches no Hermes profile. |
| `ai_links` | Where the AI panel's provider row links, and where its alert button goes, one web address per provider: `{"nous": "https://portal.example.com", "anthropic": "https://example.com/anthropic-usage"}`. The row opens this address, and the alert that says a provider is out opens it too, through its button (`Top up`, `Check for reset`). A provider left out has no link and no button, so nothing points at a page the owner does not use. Left out, no provider row links anywhere. |
| `waiting_profile` | The Hermes profile whose routine works through the cards that wait on you: `"waiter"`. Crew shows that routine as the waiting crew row and reads the step file it writes while it works. Left out, there is no waiting crew row. |
| `cla_allowlist` | The GitHub logins the CLA check lets merge without signing CLA.md: `["example-owner"]`. Bots whose login ends in `[bot]` always pass. In GitHub Actions, where no config file exists, `GITHUB_REPOSITORY_OWNER` is added to the list. Left out, only bots pass. |
| `fix_skills` | The skills the Fix buttons on the page open in the tmux pane, as `/skill:<name>` prompts: `{"triage": "triage", "waiting": "waiting", "diagnosing": "diagnosing-bugs"}`. `triage` is the Triage button on a needs-triage card, `waiting` is the Unblock button on a P0 card waiting on you, and `diagnosing` is the Fix button on a failed routine, a leftover process and a host whose main fails the checks. A skill left out, or the whole key, makes that prompt plain text with no `/skill:` prefix. |

## How it finds things

- **Routines:** Hermes's `~/.hermes/cron/jobs.json` and each profile's `~/.hermes/profiles/<profile>/cron/jobs.json`,
  with run counts from the `executions.db` beside them and any dry-run reports a routine wrote under
  `~/.hermes/dry-runs/<script name>/*.json` (shown on the routine's page, never counted as runs). A finished run's effects
  come from the profile's `state.db`: the `cron_<job_id>_<time>` session matched by job id and start time, or on a
  current Hermes the `local-<hash>` cron session that starts inside an agent routine's run (when several do, the one whose
  first user message holds the routine's prompt; no single match, no effects), and its
  `messages.tool_calls`. A session cwd of the home folder or `/` is no workspace. On macOS also `~/Library/LaunchAgents/*.plist`. On any machine
  also this user's `crontab -l`, and on Linux `systemctl list-timers --all` for this user's timers and the system's,
  with each timer's next run, last run and its service's last exit from `systemctl show`. Both are read only, and a
  machine that has neither shows no routine and no error.
- **Agent runs:** processes that work in a card worktree, `<repo>/.worktrees/build-<card>` or `review-<card>`. A Hermes
  process (`hermes -p <profile> chat`) makes the row an agent; anything else is the work script.
- **Coding agents:** a running `claude` or `codex` process, with no setup: the repo from the process's own folder
  (its card too, in a card worktree or on an `agent/<card>` branch), and the model the tool recorded in its session
  files under `~/.claude` or `~/.codex`. Only the model name is taken out of those files; their content is never kept.
  The row names the tool as itself — Claude Code, Codex, never the binary — its Machine reads `local`, since the
  session runs where the page is served, and its Running for reads `interactive` — `tmux` when the session runs inside
  tmux, read from the tmux process among its ancestors (card #37): it waits on you, so a length there would read as a
  stuck run (card #29).
- **Watched agents and routines (card #54):** an agent or routine of your own, listed in `watch` and read on the machine each
  entry names, every refresh — a command line that should be running (`process`), a `claude` or `codex` session
  (`session`), a launchd label and its last exit code (`launchd`), a log file's last line and age (`log`, with
  `fail_on`), or a heartbeat file's age (`heartbeat`, with `idle_after`). Failing is an error in Priority tasks; idle
  too long — no process, no session, no file, or a file older than `idle_after` (default 900 seconds) — is a warning.
- **Routine notices (card #82):** a routine of yours appends one JSON line per piece of good news to
  `~/.hermes/notices/<job>.jsonl` — `{"at", "key", "level", "text", "href"}` — and each line shows once: one toast
  and one Priority tasks row, linking to the thing it names, until you acknowledge it. A line with `"level": "error"`
  is the Priority tasks row alone, with no toast. A line older than three
  weeks, and one that is not JSON or carries no text, is left out; so is a link that is not a web address.
- **Card labels that did not save:** a routine of yours that cannot save a label on a card writes
  `~/.hermes/label-failures/<repo>-<n>.json` — `{"repo", "number", "label", "action", "error", "at"}`, `action` being
  `add` or `remove` — and goes on. Priority tasks then says which card and why, one row per cause, however many cards
  it stopped. Nothing retries by itself, and a row has one button. When a limit ran out, Hermes was
  restarting or a machine did not answer, it is Retry, on the machine that holds the file: it saves the label once and removes the file. For
  any other error it is the wrench, which opens a session on the errors. The row goes when the file does. A job
  whose check of a card failed writes the same file with `action` `check`: the row reads "Waiting crew couldn't check", and Retry
  removes the file and starts the machine's `waiting_profile` launchd job at once (a run that is
  already going takes the card itself). When the job does not start, the file stays and the button says why.
  When the error is that the Hermes usage is used up, the row says so and when it is back, with the error and the cards
  in its hover.
- **Usage that ran out:** when the Hermes or Claude usage is used up, that is the first row of Priority tasks, above
  everything it broke, with the time it resets.
- **Open ports (card #65):** every listening TCP and UDP socket each machine reports — `ss -tulnp` on Linux,
  `lsof -nP -iTCP -sTCP:LISTEN` and `lsof -nP -iUDP` on a Mac — with the process and pid that own it, where this
  user may read one (no `sudo`, so a root socket shows its address and port and no name). Each port says who it
  is accessible to: the internet, the local network, the tailnet, or the machine alone, from the address it is bound
  on and the machine's own addresses (`ip -o addr show` on Linux, `ifconfig` on a Mac). The firewall is not read. Nothing is scanned from outside and no port is opened or closed. The same
  read says whether sshd takes password logins or root login (`sshd -T`, else `/etc/ssh/sshd_config`).
- **What goes out (card #66):** every established connection each machine has, with the process and pid that own it,
  the remote address and port, the remote host name (reverse DNS, cached, and given up on after a moment) and
  the bytes the OS counted on that socket (`ss -tnpi` on Linux, `lsof -nP -iTCP -sTCP:ESTABLISHED` for the ends and
  `nettop -P -L 1 -n -J bytes_in,bytes_out` for the bytes on a Mac; no traffic content, only who and how much). The
  page shows them on its Going out table; nothing about a connection is a row in Priority tasks (collector#75).
- **Models:** the agent's open session in the profile's `state.db` (Hermes), read only.
- **Revenue:** Stripe charges and Polar orders (paid, less refunds) for total revenue; active subscriptions for MRR.
  Clerk Billing makes plain charges, so a charge named "(annual)" or "(monthly)" counts toward MRR until its term ends.
  DataFast (the token from `datafast login`) gives 30-day revenue and visitors.
- **Agents:** each folder in `~/.hermes/profiles`: the model and provider from its `config.yaml`, the first sentence of its `SOUL.md`, and the last session from its `state.db`.
- **Projects:** the GitHub REST API through `gh`, about seven calls per repo every five minutes.
- **Remote machines:** the server sends `collect.py` over SSH (`ssh <host> python3 -`) on each refresh, so nothing is
  installed there.
- **The board:** one GraphQL query through `gh api graphql` every 10 seconds: the board's open items with their Status
  and Priority, plus the open issues of the label repos. A change goes to every open page at once (`/api/events`).
  The reason a ticket waits is read on a slower cache (ten minutes per ticket and lane, ten tickets per query).
  `/api/board` shows the reads and the GraphQL points they used in the last hour.
- **Host broken:** the foreman writes `~/.hermes/foreman/host-broken-<repo>` (one line: the failing gate step and
  the base SHA) while a machine cannot pass that repo's checks on its base branch, so no card of that repo is
  built there. Each marker shows on its machine in Priority tasks as "<host> can't build <repo> cards", with
  what fails. No marker, no row.
- **Jog minutes:** Jog ([usejog.com](https://usejog.com)) runs the private repos' CI on its own machines. Its token
  API (usejog.com/docs/api.md) answers an account's advice and its runs with a personal access token, and nothing
  else: the dashboard's own free-minutes and credit figures sit behind its signed-in pages, which answer a token with
  `403 key_not_allowed`. So the reader sums the runs Jog measured this month — each run's seconds at its size's
  weight, since the free minutes burn 1x at 2 vCPU, 2x, 4x, 8x and 16x above it, and a Jog Max minute twice its
  size's — and stops paging once a page reaches back past the month's first. The account is found the same way:
  Jog answers the advice route only for an account the token reaches and owns, so the reader asks the logins it can
  name (the `gh` login and its orgs, or `JOG_ACCOUNT` alone when `.env` sets it) and keeps the ones that answer; a
  `404` is simply a login that is not a Jog account of his. Both routes take `Jog-Route-Version: 4`; an older
  version, or none, answers `409 updated`. A later page of runs is asked for with the last page's `next` as `after`,
  and nothing else. No dollars are shown: a token cannot
  read the credit balance, and a run's own `cost` is Jog's list price for it, which the free minutes cover. Read
  every 5 minutes.
- **Caching:** each reader keeps its last answer and its own refresh rate (machines 10 s, AI and vendors 5 min,
  projects 5 min, analytics 5 min, DataFast and revenue 10 min, domains 12 h). A stale answer is served while a new one is read in the
  background; only the very first read after a start waits, and the server starts every reader when it boots.

## License

AGPL-3.0. Run it, read it, change it. Run a changed version as a network service and you owe your users that version's source.
