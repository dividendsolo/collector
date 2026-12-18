# Cron Jobs

## Feature

The Cron Jobs page at `#/cron`: every scheduled job on every machine with the
schedule it runs on and how its last run ended. It is where a person answers
"which job failed".

## Who

- `watcher`: whoever opens Collector on the Mac or over Tailscale. It reports
  the Hermes cron jobs and the Mac's launchd jobs.

## Sub-features

- `cron.filters`: the three filter buttons — All (pressed on arrival), this
  machine, Problems — which narrow the table to one machine or to the jobs
  whose last run failed.
- `cron.table`: one row per job, with its status, name, machine, what it does,
  schedule, last run and last result.
- `cron.job`: a job's own page at `#/cron/<machine>/<id>`, with its setup, its
  prompt or source, its run counts and its last runs. A run cannot open one: it
  needs a machine to read.

## Paths

- `jobs`: open `#/cron`; the crumb reads "Cron Jobs", the three filters are on
  the page with All pressed and no other one pressed, and the table carries
  the columns Status, Name, Machine, What it does, Schedule, Last run and Last
  result, with no row in it.

## Should see

- `#/cron`: the page as it is drawn in the repository
  (`components/cron.tsx`). No locked reference screenshot yet.

## States to exercise

- `jobs`: the default, the All filter. With no machine configured there is no
  job to filter, so a run cannot reach the problems filter's own state.

## Live areas

- Every row comes from `/api/state`, which reads each machine over ssh. A run
  has no machine entry in `config.json`, so the table has no row and the page's
  own count reads 0.

## Setup

None. Every path is the app with no `config.json`, so a run seeds nothing.

## Wrong turns

None. The page has no refusal to reach: a job that is not on a machine simply
is not in the table.

## Leads to

- `job`: the job's own page, opened by a row.
- `services`, `dashboard`: the rail and the Dashboard's own links.

## Files

- `components/cron.tsx`
- `components/app.tsx`

## Proof

`.claude/skills/verify-collector/features/cron.proof.mjs`

## Gotchas

- A run reaches no machine and no Hermes home, so no job is listed and no job
  page can be opened. That is the run's environment, not the feature: the map
  says so here rather than asserting a row it cannot have.
- The filter buttons are proved by their own state (All pressed, Problems not),
  never by a table row changing, because there is no row to change.
