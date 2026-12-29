# Settings

## Feature

The Settings page at `#/settings`: every question the install asks, as it
stands now, one row per answer under the question and the line that says what
switching it on shows. A change saves at once and the page follows it without a
reinstall, and `bun run settings` asks the same questions in a terminal with
these answers as the defaults. It is the page a person opens when the answer
they gave in the install was the wrong one.

## Who

- `watcher`: whoever opens Collector on the Mac or over Tailscale, coming back
  to change one answer without running the installer again.

## Sub-features

- `settings.rows`: one answer per row, each with its question, its `shows`
  line and its control (`components/settings.tsx`, `Row`). A save or a refusal
  shows a toast.
- `settings.tick`: an on/off answer is one button that reads "On" or "Off" and
  carries `aria-pressed`, so a change is one click and saves at once.
- `settings.field`: a typed answer is its own form with a Save button; a
  secret shows only whether a key is set, and offers Clear when it is.
- `settings.list`: a list answer (machines, sites, repos) is a textarea of one
  entry per line; a pick answer is a select; a money answer lists each product
  with its provider and its key name.
- `settings.command`: `bun run settings` asks the same questions with the
  current answer as the default, and `--show`, `--list` and `--set id=value`
  change one without a prompt.

## Paths

- `rows`: open `#/settings`; the crumb reads "Settings", the rail's Settings
  link is the current one, the panel head reads "Settings", and the rows hold
  the install's questions in the install's order, "Run Collector in a
  container?" first and "What should Debug and fix and Start open?" last.
  With no `config.json` the container tick reads "Off" and the Hermes tick reads "On": the defaults.

## Should see

- `#/settings`: the page as it is drawn in the repository
  (`components/settings.tsx`). No locked reference screenshot yet.

## States to exercise

- `rows`: the default, no `config.json` and no `.env`, so every answer shows
  the value the install would default to.

## Live areas

- The page reads `/api/settings` once, and re-reads it after each save. A run
  has no `config.json` or `.env`, so every answer is a default and no save is
  needed to prove the page draws.

## Setup

None. Every path is the app with no `config.json`, so a run seeds nothing and
the proof writes no file.

## Wrong turns

None. An answer the server refuses comes back as a message on the page and
`POST /api/settings` answers `400 { why }`; the page stays usable.

## Leads to

- `shell`: the rail's Settings item, which is the only way into the page.
- `dashboard`, `cron`, `work`: the panels an answer switches on or off.

## Files

- `components/settings.tsx`
- `components/app.tsx`
- `components/ui.tsx`
- `lib/settings.ts`
- `lib/server/settings.ts`
- `scripts/settings.ts`
- `app/api/settings/route.ts`
- `app/panels/settings.css`

## Proof

`verify/features/settings.proof.mjs`

## Gotchas

- `config.json` is gitignored, so a run has no answer to read and every row
  shows an install default; that is the honest state to prove.
- A save writes `config.json`, so the proof never clicks one. The write paths,
  the refused values and the command are `tests/settings.test.ts`'s job.
- No answer prints a secret back. A secret row shows only whether a key is
  set, and the page must keep it that way.
