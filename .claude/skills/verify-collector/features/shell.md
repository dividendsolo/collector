# Shell

## Feature

The frame every page sits in: the rail (`nav.rail`, its own pages, the way it
marks the open one), the top bar and its crumb, and the hash router that turns
a link into a page. It is the front door because it is the only surface a run
can reach with no `config.json` and no key: every panel behind it reads a
machine, a card or a provider.

## Who

- `watcher`: whoever opens Collector on the Mac or over Tailscale. The rail is
  the only way between pages, and it is the same rail on a phone.

## Sub-features

- `shell.rail`: the sidebar (`aside.sidebar > nav.rail[aria-label="Pages"]`),
  its home link ("Collector on GitHub", the GitHub mark linked to this repo), a
  separator before Projects and another before Card flow, and one link per page
  in `NAV` order: Dashboard, Briefs, Inbox, Agents, Crew, Work, Cron Jobs,
  Projects, Analytics, Domains, Services, Network, APIs, Subscriptions,
  Proposals, Card flow, Settings.
- `shell.current`: the open page's link carries `aria-current="page"`, and no
  other link does.
- `shell.topbar`: `header.topbar`, its crumb (`#crumb`) and the live stamp
  (`#live`).
- `shell.router`: the hash (`#/work`) picks the page (`components/app.tsx`
  `route`), and an unknown hash falls back to the Dashboard.

## Paths

- `rail`: open `/`; the rail draws all seventeen page links in `NAV` order plus
  the home link, Dashboard carries `aria-current="page"` and no other link
  does, and the top bar carries a crumb and the live stamp.
- `route-work`: open `#/work`; the crumb reads "Work" and the Work link is the
  current one.
- `route-cron`: open `#/cron`; the crumb reads "Cron Jobs" and the Cron Jobs
  link is the current one.
- `route-projects`: open `#/projects`; the crumb reads "Projects" and the
  Projects link is the current one.
- `route-inbox`: open `#/inbox`; the crumb reads "Inbox" and the Inbox link is
  the current one.
- `route-services`: open `#/services`; the crumb reads "Services" and the
  Services link is the current one.

## Should see

- `/`: the rail and the top bar, unchanged from the page in the repository
  (`components/app.tsx`). No locked reference screenshot yet.

## States to exercise

- `rail`: the default, no page but Dashboard open.
- `route-*`: one hash per page, and the marking that moves with it.

## Live areas

- The rail's count tags (`useTags`): they read `/api/state`, `/api/tickets`,
  `/api/briefs` and `/api/inbox`, and a run has none of that, so every tag is
  empty. The rail itself is not live.
- The live stamp (`#live`) is written by the page's own poll; a run reads it
  for its presence, never for a value.

## Setup

None. Every path is the app with no `config.json`, so a run seeds nothing.

## Wrong turns

- `unknown-route`: open `#/nope`; the router falls back to the Dashboard, so
  the crumb reads "Dashboard" and the Dashboard link is the current one. This
  is the page's own rule (`route` in `components/app.tsx`), not an error.

## Leads to

- Every page: the rail is the only way in, so this feature proves the frame
  every other feature is driven through.
- `#/projects/<owner>/<repo>`, `#/agents/<machine>/<name>` and
  `#/cron/<machine>/<id>`: a sub-page of a page, each with its own crumb.

## Files

- `components/app.tsx`
- `app/page.tsx`
- `app/layout.tsx`

## Proof

`.claude/skills/verify-collector/features/shell.proof.mjs`

## Gotchas

- The crumb is read, never the page body: a panel's own text needs a card, a
  machine or a key, and a run has none (the README's list of what is mapped).
- The rail's count tags are empty in a run, so no path asserts one. The
  `aria-current` marking is what says which page is open.
- The page is a client app under a hash router, so every path waits for the
  rail to draw rather than for a navigation.
