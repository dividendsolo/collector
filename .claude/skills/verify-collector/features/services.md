# Services

## Feature

The Services page at `#/services`: every site Collector watches, with how fast
it answered and whether it is up. It is where a person answers "is my site
down, or is it just me".

## Who

- `watcher`: whoever opens Collector on the Mac or over Tailscale. It is the
  page the Dashboard's Service health panel's "All services →" link opens.

## Sub-features

- `services.check`: the page's own count and one row per configured service,
  with its status, how long it took and when it was last checked.
- `services.empty`: the empty state, "No services in config.json yet.", the
  state a fresh install really shows.

## Paths

- `empty`: open `#/services`; the crumb reads "Services", the rail's Services
  link is the current one, and with no service in `config.json` the page draws
  the empty state "No services in config.json yet.".

## Should see

- `#/services`: the page as it is drawn in the repository
  (`components/services.tsx`). No locked reference screenshot yet.

## States to exercise

- `empty`: the default, no service configured. A run cannot reach a checked
  service: it needs a URL in `config.json` and the site behind it.

## Live areas

- Each row is a live probe of a site, on the page's own timer. A run has no
  URL to probe and must not reach the internet for one, so only the empty
  state is proved.

## Setup

None. Every path is the app with no `config.json`, so a run seeds nothing.

## Wrong turns

None. A service that does not answer is a row with a status, not a refusal.

## Leads to

- `dashboard`, `apis`: the panel and the limits page beside it.

## Files

- `components/services.tsx`
- `components/app.tsx`

## Proof

`.claude/skills/verify-collector/features/services.proof.mjs`

## Gotchas

- `config.json` is gitignored, so a run has no service to check; that is what
  makes this the honest state to prove, and why no path asserts a row.
