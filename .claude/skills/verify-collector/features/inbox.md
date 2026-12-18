# Inbox

## Feature

The Inbox at `#/inbox`: every message that reached James — a deploy, a failed
run, an alert — unread until it is handled, with the Handled filter beside it.
It is where a person answers "did anything come in".

## Who

- `watcher`: whoever opens Collector on the Mac or over Tailscale.

## Sub-features

- `inbox.unhandled`: the count of messages not handled and one row each — from,
  to, message, when — with "Nothing unhandled. Every message that came through
  has been handled." when there is none.
- `inbox.agents`: the "Agent messages" section, the messages agents send each
  other, closed until the pointer opens it.
- `inbox.handled`: the "Handled N" button, which shows the messages that were
  handled instead.

## Paths

- `unhandled`: open `#/inbox`; the crumb reads "Inbox", the rail's Inbox link
  is the current one, the table carries the columns From, To, Message and When, and
  with nothing unhandled it shows "Nothing unhandled. Every message that came
  through has been handled." and a "Handled 0" button.

## Should see

- `#/inbox`: the page as it is drawn in the repository
  (`components/inbox.tsx`). No locked reference screenshot yet.

## States to exercise

- `unhandled`: the default, no message. A run cannot reach a filled inbox: the
  messages are written by real deploys and failed runs, and its own row's
  "Handled" state is written by hand.

## Live areas

- The inbox file (`inbox.json`, beside `config.json`) is written by the VPS
  services that report to James. A run has no such file, so the page draws its
  empty state rather than a message.

## Setup

None. Every path is the app with no `config.json`, so a run seeds nothing.

## Wrong turns

None. A message that arrived is handled or unhandled; neither is a refusal.

## Leads to

- `dashboard`: the Inbox tag and the Dashboard's own waiting panel.

## Files

- `components/inbox.tsx`
- `components/app.tsx`

## Proof

`.claude/skills/verify-collector/features/inbox.proof.mjs`

## Gotchas

- A run has no `inbox.json` and sends nothing, so the inbox is empty. The
  Handled button is proved by its presence and its own count; pressing it
  changes the list a run cannot fill, so the pressed state is not asserted.
- The page is a client component under the hash router, so the path waits for
  the page's own text rather than for a navigation.
