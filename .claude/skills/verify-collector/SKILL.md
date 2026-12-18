---
name: verify-collector
description: Drive Collector's page the way a person does and prove a change on the real app before handing it over. Use before opening or updating ANY Collector PR, and when asked to verify, drive or check a Collector page.
---

# Verify Collector

Collector (Next.js on Bun, no database, no auth) is driven in a real browser by
the verify CLI, which lives in the agent-stack repo (`vps/scripts/verify.py`,
reference: `vps/verify/README.md`). It builds a commit of this repo in a pinned
image, starts the app on a port of its own (never 4000), runs Doctor against the
build marker the app serves (`app/layout.tsx`'s `data-build`), and drives a
feature's paths and wrong turns at 1440x900 and 425x857.

Never point a run at the Collector running on the machine: `run` starts its own
copy from the commit, on its own free port, and removes it when it ends.

## The feature map

**`.claude/skills/verify-collector/features/`** — one `<id>.md` per user-facing
feature (Feature, Who, Sub-features, Paths, Should see, States to exercise,
Live areas, Setup, Wrong turns, Leads to, Files, Proof, Gotchas — all required)
beside its `<id>.proof.mjs`, which exports `paths` and `wrongTurns`, one async
function per ID. `verify.yml` at the repo root names this folder and how to
build and start the app.

**A new user-facing feature adds its feature file and Proof script here.** A
change to a file a feature's `## Files` lists is proven by running that feature.

## Prove a change

```
CLI=$HOME/.local/share/agent-stack/current/vps/scripts/fresh.sh
$CLI vps/scripts/verify.py run <worktree> --feature shell --feature work --summary <file outside the worktree>
$CLI vps/scripts/verify.py summary <run-id> --markdown      # paste under ## Verify
```

`run` builds the committed `HEAD` (commit first: it refuses a tree with
uncommitted tracked changes) and removes its own containers when it ends. Name
every feature the diff touches with `--feature`; one run builds the app ONCE
and drives them in turn. Never start one run per feature and never two runs at
once. It takes minutes, so run it in the background with the output in a file
outside the worktree.

A failing or `unreachable` step is reported as it is, with its reason — never
weakened or skipped to get a pass.

## What a run can reach today

`config.json` and `.env` are gitignored and a run has neither, and no `ssh`
leaves its container: the rail, the Dashboard, the Work page, the Cron Jobs
page, the Projects page, the Services page and the Inbox are the features
mapped, and each proves its page draws and its empty state is honest. A panel
with data — a machine, a card, a provider, a service — is not drivable until a
run has a config and a login, which is its own card. Every feature file's
`Gotchas` says which half is proved and why.
