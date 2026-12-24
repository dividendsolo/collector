# Work

## Feature

The Work page at `#/work`: every open card on the board in one table, by
status, with the contribution heat map under it. It is where a person answers
"what is open, and where did it get to".

## Who

- `watcher`: whoever opens Collector on the Mac or over Tailscale. It is the
  page the Dashboard's "All cards →" link opens.

## Sub-features

- `work.open`: the Open cards panel (`components/pages.tsx` `WorkPage`): its
  count, the line "every open card, by status", and one row per open card —
  the card cell shows the repo's mark and the number, then title, status,
  priority, labels, opened.
- `work.contributions`: the GitHub contributions panel under it, which a run
  cannot fill (it needs the API and a login).

## Paths

- `open-cards`: open `#/work`; the crumb reads "Work", the heading "Open
  cards" is on the page with the line "every open card, by status", the table
  carries the columns Card, Title, Status, Priority, Labels and Opened,
  and with no board read it shows "No open cards." in one row.

## Should see

- `#/work`: the table as it is drawn in the repository
  (`components/pages.tsx`). No locked reference screenshot yet.

## States to exercise

- `open-cards`: the default, no board and no login, so the table is at its
  empty state. A run cannot reach a filled table: it needs the GitHub API.

## Live areas

- The panel reads `/api/tickets` and the contribution map reads the GitHub
  API; a run reaches neither, which is why the empty row is what is proved.

## Setup

None. Every path is the app with no `config.json`, so a run seeds nothing.

## Wrong turns

- `closed-today`: open `#/history/closed`; the crumb reads "Work / Cards closed"
  and the rail's Work link is still the current one, so the closed page is a
  sub-page of Work rather than a page of its own.

## Leads to

- `card`: the card number in any row opens the card journey.
- `closed`: the Closed today page, the same panel over the closed lane.

## Files

- `components/pages.tsx`
- `components/app.tsx`

## Proof

`verify/features/work.proof.mjs`

## Gotchas

- A run has no `GITHUB_TOKEN`, so the board read answers nothing and the table
  is empty. That is the run's environment: no path asserts a card.
- The page is a client component under the hash router, so the path waits for
  the heading rather than for a navigation.
