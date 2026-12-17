#!/usr/bin/env bash
set -euo pipefail
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
root="$(git rev-parse --show-toplevel)"
base="${1:-origin/main}"
if [ "$base" = origin/main ]; then
  main="+refs/heads/main:refs/remotes/origin/main"
  if [ "$(git -C "$root" rev-parse --is-shallow-repository)" = true ]; then
    git -C "$root" fetch --no-tags --quiet --unshallow origin "$main"
  elif ! git -C "$root" rev-parse --quiet --verify "origin/main^{commit}" >/dev/null; then
    git -C "$root" fetch --no-tags --quiet origin "$main"
  fi
fi
[ -d "$here/node_modules" ] || bun install --frozen-lockfile --cwd "$here" >/dev/null
exec bun "$here/check.ts" --root "$root" --diff "$base"
