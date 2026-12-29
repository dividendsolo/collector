# collector

Only what you would get wrong without it: traps, limits and decisions. No stack lists, no feature walkthroughs, no
history. A rule a test already enforces does not go here.

## Commands

- `bun run check` is the whole check.
- `bun run verify <the diff's test files>` is the pre-commit chain: `typecheck`, `lint`, the named Vitest files and `build`
  run in parallel. It replaces the serial `bun run typecheck && bun run lint && bun x vitest run <files> && bun run build`.
  `bun run check` and `.githooks/pre-push` stay unchanged.
- A push to `main` runs that check first and is blocked while it fails. Turn it on once per clone:
  `git config core.hooksPath .githooks`.

## Limits

- This repo is public. `config.json` and `.env` stay gitignored, and examples use `example.com` placeholders. Never log
  or print a key or the keychain token.
- It runs locally only: no database, no auth, no deploy.
- `collect.py` runs on other machines through `ssh host python3 -`, so it uses the standard library only and never
  writes.
- The board poll costs 1 GraphQL point per read. Keep it at 1: the page sizes in `lib/server/board.ts` keep the query
  under 100 connection requests.
- `POST /api/projects` writes the real `config.json`. Test it only against a copy:
  `COLLECTOR_CONFIG=/tmp/collector-test.json`. A test on 2026-10-21 replaced the real projects.

## Code

- Tailwind has no preflight. `app/globals.css` holds the page's own rules and tokens.
- Next.js here differs from your training data. Read the guide in `node_modules/next/dist/docs/` first.
