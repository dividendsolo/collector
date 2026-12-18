# Projects

## Feature

The Projects page at `#/projects`: the repos a person chose to watch, one row
each with its stage, hosting, live URL and health, and the picker that chooses
them. It is where a person answers "what is this project, and is it up".

## Who

- `watcher`: whoever opens Collector on the Mac or over Tailscale. Collector
  reads the chosen repos through the same gh login.

## Sub-features

- `projects.picker`: the "Choose repos" button and the panel it opens.
- `projects.table`: one row per chosen repo — name, repo, type, status,
  hosting, URL, health, stage — and the empty state when none is chosen.
- `projects.repo`: a repo's own page at `#/projects/<owner>/<repo>`, with its
  last push, open issues and PRs, CI, the card an agent works on now and its
  tech stack, plus the payment keys page under it.

## Paths

- `empty`: open `#/projects`; the crumb reads "Projects", the "Choose repos"
  button is on the page, the table carries the columns Name, Repo, Type,
  Status, Hosting, URL, Health and Stage, and with no repo chosen it shows
  "No projects chosen yet. Choose the repos to show. Collector reads them
  through your gh login." in one row.

## Should see

- `#/projects`: the page as it is drawn in the repository
  (`components/projects.tsx`). No locked reference screenshot yet.

## States to exercise

- `empty`: the default, no repo chosen in `config.json`. A run cannot reach
  the filled table or the picker's own panel: both need `config.json` and the
  gh login.

## Live areas

- A row's push, issues, PRs and health are read from GitHub and from the live
  site; a run reaches neither, which is why only the empty state is proved.

## Setup

None. Every path is the app with no `config.json`, so a run seeds nothing.

## Wrong turns

- `unknown-repo`: open `#/projects/acme/nope`; the page opens the repo's own
  page for a repo that is not chosen, the crumb reads "Projects / acme/nope",
  and the rail's Projects link is the current one. The page's own fallback,
  not an error.

## Leads to

- `keys`: the payment keys page under a project.
- `work`, `card`: a project's card links into the board.

## Files

- `components/projects.tsx`
- `components/app.tsx`

## Proof

`.claude/skills/verify-collector/features/projects.proof.mjs`

## Gotchas

- `config.json` is gitignored and a run has none, so `config()` returns {} and
  no repo is chosen. The empty state is the state a fresh install really shows,
  which is why it is the one this feature proves.
- The write side (`POST /api/projects`, which saves the list) is not driven: it
  writes the real `config.json` on the machine it runs on (`AGENTS.md`,
  Dangers), and a run must never touch it.
