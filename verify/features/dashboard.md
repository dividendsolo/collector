# Dashboard

## Feature

The Dashboard at `/`: the one page that answers "is anything wrong". It holds
the panels a person reads first — Priority tasks, Crew, Current work,
Waiting on you, Work, Jog and GitHub limits, AI usage and Service health — and each
one links to the page that shows it in full.

## Who

- `watcher`: whoever opens Collector on the Mac or over Tailscale. This is the
  page it opens on.

## Sub-features

- `dashboard.priority`: the Priority tasks panel (`PanelHead` "Priority tasks",
  `components/dashboard.tsx`), which lists the warnings and the tickets that
  want a person.
- `dashboard.crew`: the Crew panel and its columns Machine, Position, Doing
  now.
- `dashboard.running`: the Current work panel and its columns, "No open work
  and nothing running." with nothing running.
- `dashboard.work`: the Work panel: Open cards, Closed today, Closed in 30
  days, Pushed to main today, Pushed in 30 days, Deploys today, and the "All cards →" link.
- `dashboard.waiting`: the Waiting on you panel: its filter, its columns and
  "Nothing waits on you.", with the "New card" button under it.
- `dashboard.limits`: the Jog and GitHub limits panel and its "All APIs →"
  link.
- `dashboard.ai`: the AI usage panel, its "Add provider" and "Blur the
  amounts" buttons, and its "All providers →" link.
- `dashboard.services`: the Service health panel, its own count, and its "All
  services →" link.

## Paths

- `panels`: open `/`; the main region draws every one of those headings in
  order, the empty states read "No foreman on any machine.", "No open work and
  nothing running.", "Nothing waits on you.", "No Hermes profiles found." and
  "No services in config.json yet.", and the New card button stands under the
  Waiting on you panel.
- `links`: open `/`; the Work panel's "All cards →" opens the Work page, the
  limits panel's "All APIs →" opens the APIs page, the Service health panel's
  "All services →" opens the Services page, and the AI panel's "All
  providers →" opens the Subscriptions page.

## Should see

- `/`: the panels as they are drawn in the repository
  (`components/dashboard.tsx`). No locked reference screenshot yet.

## States to exercise

- `panels`: the default, no `config.json` and no key, so every panel is at its
  empty state. A run cannot reach a filled panel: it needs a machine, a card or
  a provider.
- `links`: one click per panel link, back to a clean page each time.

## Live areas

- Every panel reads `/api/state` through the page's own poll (`useLive`), and
  the Priority tasks panel reads the tickets read. A run reaches neither, so
  the panels draw their empty states; the page (and the New card button) is
  what is proved here.

## Setup

None. Every path is the app with no `config.json`, so a run seeds nothing.

## Wrong turns

- `unknown-card`: open `#/card/agent-stack/1`; the page is the card's own page,
  the crumb reads "Work / Card" followed by the repo mark and `#1`, with
  `agent-stack#1` as the link's accessible name, and the rail's Work link is
  the current one even though no card exists to read. The page's own rule, not
  an error.

## Leads to

- `work`, `apis`, `services`, `subscriptions`: the four panel links.
- `card`: the New card button and a card number in any table.

## Files

- `components/dashboard.tsx`
- `components/app.tsx`
- `app/page.tsx`
- `components/crew.tsx`
- `lib/crew.ts`

## Proof

`verify/features/dashboard.proof.mjs`

## Gotchas

- The Priority tasks panel carries one warning in a run, because the container
  has no `comment_kinds.json` for the ticket reader to read. That is the run's
  environment, not the feature, so no path asserts the panel's count or its
  text.
- The rail's Dashboard link carries that same attention count as a tag, so
  every path reads a panel through its role or its own region, never through
  the rail's link text.
