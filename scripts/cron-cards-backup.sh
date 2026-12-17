#!/usr/bin/env bash
set -uo pipefail

REPO="${CARDS_BACKUP_REPO:-$HOME/code/collector}"
LOG="${CARDS_BACKUP_LOG:-$HOME/.hermes/logs/cards-backup.log}"
BUN="${CARDS_BACKUP_BUN:-$HOME/.bun/bin/bun}"

case "$(basename "$0")" in
  cron-cards-backup-hourly.sh) COMMAND=hourly ;;
  cron-cards-restore-check.sh) COMMAND=restore ;;
  *) COMMAND=nightly ;;
esac

mkdir -p "$(dirname "$LOG")"
export PATH="$HOME/.bun/bin:/usr/local/bin:/usr/bin:/bin:$PATH"

exec 9>"/tmp/cards-backup-$COMMAND.lock"
flock -n 9 || exit 0

if ! git -C "$REPO" pull --ff-only --quiet 2>>"$LOG"; then
  printf 'wrapper: could not pull %s, running what is there\n' "$REPO" >>"$LOG"
fi

exec "$BUN" "$REPO/store/backup.ts" "$COMMAND" >>"$LOG" 2>&1
