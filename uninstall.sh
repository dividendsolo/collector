#!/bin/sh

set -eu

DIR=""
YES=0
KEEP_CONFIG=0

say() { printf '%s\n' "$*"; }
die() {
  printf 'collector: %s\n' "$*" >&2
  exit 1
}

usage() {
  say "Collector — one command that takes back everything the install put on this machine." \
    "" \
    "  In a checkout:  ./uninstall.sh" \
    "  From anywhere:  curl -fsSL https://raw.githubusercontent.com/dividendsolo/collector/main/uninstall.sh | sh" \
    "" \
    "It stops and removes Collector's login jobs, its containers, their card store volume and their images, the" \
    "Collector folder and the state folder with config.json and the cards. Other login jobs and your own files stay." \
    "" \
    "Options:" \
    "  --dir <path>      the Collector folder to remove (default \$HOME/collector)" \
    "  --keep-config     keep the state folder, so a new install starts from the same answers and cards" \
    "  --yes             remove with no question" \
    "  -h, --help        show this help" \
    "" \
    "Environment:" \
    "  COLLECTOR_DIR       the Collector folder (default \$HOME/collector)" \
    "  COLLECTOR_CONFIG    the settings file; its folder is the state folder (default \$HOME/.collector/config.json)"
}

while [ $# -gt 0 ]; do
  case "$1" in
    --dir)
      [ $# -ge 2 ] || die "--dir needs a path"
      DIR="$2"
      shift
      ;;
    --dir=*) DIR="${1#*=}" ;;
    --keep-config) KEEP_CONFIG=1 ;;
    --yes | -y) YES=1 ;;
    -h | --help)
      usage
      exit 0
      ;;
    *) die "unknown option: $1 (try --help)" ;;
  esac
  shift
done

src="${DIR:-${COLLECTOR_DIR:-$HOME/collector}}"
config="${COLLECTOR_CONFIG:-$HOME/.collector/config.json}"
case "$config" in
  "~/"*) config="$HOME/${config#??}" ;;
esac
state="$(dirname "$config")"
agents="$HOME/Library/LaunchAgents"

is_checkout() { [ -f "$1/package.json" ] && [ -f "$1/collect.py" ] && [ -f "$1/install.sh" ]; }

if [ -e "$src" ] && ! is_checkout "$src"; then
  die "$src does not hold Collector, so it stays: name the Collector folder with --dir"
fi

say "This removes:"
say "  Collector's login jobs in $agents"
say "  the collector and card store containers, their volume and their images"
[ -e "$src" ] && say "  $src"
if [ "$KEEP_CONFIG" = 0 ] && [ -e "$state" ]; then
  say "  $state, with your answers and your cards"
fi

if [ "$YES" = 0 ]; then
  answer=""
  if { : < /dev/tty; } 2>/dev/null; then
    printf 'Remove Collector? [y/N] '
    IFS= read -r answer < /dev/tty || answer=""
  else
    printf 'Remove Collector? [y/N] '
    IFS= read -r answer || answer=""
    printf '\n'
  fi
  case "$answer" in
    y | Y | yes | YES | Yes) ;;
    *)
      say "Nothing was removed."
      exit 0
      ;;
  esac
fi

if [ "$(uname -s 2>/dev/null)" = Darwin ]; then
  uid="$(id -u)"
  for job in com.example.collector com.example.collector-rebuild com.example.collector-container com.example.collector-store; do
    launchctl bootout "gui/$uid/$job" >/dev/null 2>&1 || true
    if [ -f "$agents/$job.plist" ]; then
      rm -f "$agents/$job.plist"
      say "Removed the login job $job"
    fi
  done
fi

kiri_bin=""
if command -v kiri >/dev/null 2>&1; then
  kiri_bin="$(command -v kiri)"
elif [ -x "$HOME/.kiri/bin/kiri" ]; then
  kiri_bin="$HOME/.kiri/bin/kiri"
fi
if [ -z "$kiri_bin" ]; then
  say "Kiri is not installed, so no Collector container was checked."
elif [ -f "$src/compose.yaml" ]; then
  (cd "$src" && "$kiri_bin" compose --profile store down -v --rmi local >/dev/null 2>&1) || true
  say "Stopped and removed the Collector containers, their volume and their images"
else
  "$kiri_bin" rm -f collector >/dev/null 2>&1 || true
  say "Removed the collector container"
fi

if command -v pkill >/dev/null 2>&1 && [ -e "$src" ]; then
  pkill -f "$src/store/server.ts" >/dev/null 2>&1 || true
fi

if [ -e "$src" ]; then
  rm -rf "$src"
  say "Removed $src"
fi
if [ "$KEEP_CONFIG" = 0 ] && [ -e "$state" ]; then
  rm -rf "$state"
  say "Removed $state"
elif [ -e "$state" ]; then
  say "Kept $state: a new install starts from those answers and cards"
fi

say ""
say "Collector is uninstalled."
