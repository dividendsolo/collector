#!/bin/sh
set -eu

if [ -n "${COLLECTOR_STATE_DIR:-}" ]; then
  state=$COLLECTOR_STATE_DIR
elif [ -n "${COLLECTOR_CONFIG:-}" ]; then
  state=$(dirname "$COLLECTOR_CONFIG")
else
  state=$HOME/.collector
fi
out=${1:-${COLLECTOR_CLAUDE_LOGIN:-$state/claude-login.json}}
tmp=$out.tmp
mkdir -p "$(dirname "$out")"

umask 077
if ! security find-generic-password -s "Claude Code-credentials" -w >"$tmp" 2>/dev/null; then
  rm -f "$tmp"
  echo "claude-login: no Claude Code-credentials item in the Keychain" >&2
  exit 1
fi
if [ ! -s "$tmp" ]; then
  rm -f "$tmp"
  echo "claude-login: the Claude Code-credentials item is empty" >&2
  exit 1
fi
chmod 600 "$tmp"
mv -f "$tmp" "$out"
