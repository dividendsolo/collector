#!/bin/sh

set -eu

REPO_URL="${COLLECTOR_REPO_URL:-https://github.com/dividendsolo/collector.git}"
REF="${COLLECTOR_REF:-main}"
DIR=""
PORT="${COLLECTOR_PORT:-}"
INSTALL_BUN=1
CONTAINER=""
START_AT_LOGIN=""
GITHUB=""
github=""
github_account=""

say() { printf '%s\n' "$*"; }
die() {
  printf 'collector: %s\n' "$*" >&2
  exit 1
}

usage() {
  printf '%s\n' \
    "Collector — one command that installs it and starts it, on macOS and on Linux." \
    "" \
    "  In a checkout:  ./install.sh" \
    "  From anywhere:  curl -fsSL https://raw.githubusercontent.com/dividendsolo/collector/main/install.sh | sh" \
    "" \
    "Options:" \
    "  --dir <path>      clone the repo here (ignored when this runs in a checkout)" \
    "  --port <n>        serve on this port" \
    "  --container <yes|no>" \
    "                    answer \"Run Collector in a container?\" with no prompt" \
    "  --start-at-login <yes|no>" \
    "                    answer \"Start Collector when you log in?\" with no prompt" \
    "  --github <yes|no> answer \"Use the GitHub account gh is signed in to?\" with no prompt" \
    "  --no-install-bun  fail instead of installing bun when it is missing" \
    "  -h, --help        this text" \
    "" \
    "Environment (every one optional):" \
    "  COLLECTOR_DIR       where to put the repo when this runs outside a checkout (default \$HOME/collector)" \
    "  COLLECTOR_PORT      the port to serve on (default 4000, or the first free port above it)" \
    "  COLLECTOR_CONFIG    the settings file the answers go in (default \$HOME/.collector/config.json)" \
    "  COLLECTOR_REPO_URL  the repo to clone (default https://github.com/dividendsolo/collector.git)" \
    "  COLLECTOR_REF       the branch or tag to clone (default main)"
}

while [ $# -gt 0 ]; do
  case "$1" in
    --dir)
      [ $# -ge 2 ] || die "--dir needs a path"
      DIR="$2"
      shift
      ;;
    --dir=*) DIR="${1#*=}" ;;
    --port)
      [ $# -ge 2 ] || die "--port needs a number"
      PORT="$2"
      shift
      ;;
    --port=*) PORT="${1#*=}" ;;
    --container)
      [ $# -ge 2 ] || {
        usage >&2
        die "--container needs yes or no"
      }
      CONTAINER="$2"
      shift
      ;;
    --container=*) CONTAINER="${1#*=}" ;;
    --start-at-login)
      [ $# -ge 2 ] || {
        usage >&2
        die "--start-at-login needs yes or no"
      }
      START_AT_LOGIN="$2"
      shift
      ;;
    --start-at-login=*) START_AT_LOGIN="${1#*=}" ;;
    --github)
      [ $# -ge 2 ] || {
        usage >&2
        die "--github needs yes or no"
      }
      GITHUB="$2"
      shift
      ;;
    --github=*) GITHUB="${1#*=}" ;;
    --no-install-bun) INSTALL_BUN=0 ;;
    -h | --help | help)
      usage
      exit 0
      ;;
    *) die "unknown option: $1 (try --help)" ;;
  esac
  shift
done

case "$CONTAINER" in
  "" | yes | no) ;;
  *)
    usage >&2
    die "--container needs yes or no: $CONTAINER"
    ;;
esac

case "$START_AT_LOGIN" in
  "" | yes | no) ;;
  *)
    usage >&2
    die "--start-at-login needs yes or no: $START_AT_LOGIN"
    ;;
esac

case "$GITHUB" in
  "" | yes | no) ;;
  *)
    usage >&2
    die "--github needs yes or no: $GITHUB"
    ;;
esac

CONFIG_PATH="${COLLECTOR_CONFIG:-$HOME/.collector/config.json}"
case "$CONFIG_PATH" in
  "~/"*) CONFIG_PATH="$HOME/${CONFIG_PATH#??}" ;;
esac

script_on_stdin=1
if [ -f "$0" ] && [ "$(head -c 2 "$0" 2>/dev/null)" = "#!" ]; then
  script_on_stdin=0
fi

here=""
case "$0" in
  */*) here=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd) ;;
  *)
    if [ -f "./$0" ]; then
      here=$(pwd)
    fi
    ;;
esac
is_checkout() { [ -f "$1/package.json" ] && [ -f "$1/collect.py" ] && [ -f "$1/install.sh" ]; }

no_dev_tools() {
  [ "$(uname -s 2>/dev/null)" = Darwin ] || return 1
  command -v xcode-select >/dev/null 2>&1 || return 1
  xcode-select -p >/dev/null 2>&1 && return 1
  return 0
}

if no_dev_tools; then
  say "note: this Mac has no Command Line Tools yet, so git and python3 are not installed: both are shims until then."
  say "      run xcode-select --install, and when the install finishes, run this again."
fi

if [ -n "$here" ] && is_checkout "$here"; then
  src="$here"
  say "Collector is here: $src"
else
  src="${DIR:-${COLLECTOR_DIR:-$HOME/collector}}"
  command -v git >/dev/null 2>&1 ||
    die "git is needed to download Collector: install git, or clone $REPO_URL yourself and run ./install.sh in it"
  if [ -e "$src" ] && [ ! -d "$src/.git" ]; then
    die "$src already exists and is not a Collector checkout: move it aside, or pick another folder with --dir"
  fi
  if [ -d "$src/.git" ]; then
    say "Updating $src from $REF"
    git -C "$src" fetch --depth 1 origin "$REF" >/dev/null 2>&1 &&
      git -C "$src" merge --ff-only FETCH_HEAD >/dev/null 2>&1 ||
      say "  could not update it; using the copy that is there"
  else
    say "Downloading Collector into $src"
    git clone --depth 1 --branch "$REF" "$REPO_URL" "$src" ||
      die "could not clone $REPO_URL (branch $REF): check your network, and on a Mac run xcode-select --install first when it has no Command Line Tools"
  fi
fi

is_checkout "$src" || die "$src does not hold Collector: run this in a Collector checkout"

BUN_BIN="${BUN_INSTALL:-$HOME/.bun}/bin"
if ! command -v bun >/dev/null 2>&1 && [ -x "$BUN_BIN/bun" ]; then
  PATH="$BUN_BIN:$PATH"
  export PATH
fi
if ! command -v bun >/dev/null 2>&1; then
  [ "$INSTALL_BUN" = 1 ] || die "bun is not installed: install it from https://bun.sh and run this again"
  command -v curl >/dev/null 2>&1 ||
    die "curl is needed to install bun: install bun from https://bun.sh and run this again"
  say "Installing bun (the JavaScript runtime Collector runs on) from https://bun.sh"
  curl -fsSL https://bun.sh/install | bash || die "could not install bun: install it from https://bun.sh"
  if [ -x "$BUN_BIN/bun" ]; then
    PATH="$BUN_BIN:$PATH"
    export PATH
  fi
  command -v bun >/dev/null 2>&1 ||
    die "bun was installed to $BUN_BIN but is not on PATH: open a new terminal and run this again"
fi
say "bun $(bun --version)"

command -v python3 >/dev/null 2>&1 ||
  say "note: python3 is not installed. Collector reads every machine with it (collect.py), so its job and agent rows stay empty until it is: https://www.python.org/downloads/"

ask_yes_no() {
  prompt="$1"
  target="$2"
  while :; do
    printf '%s [Y/n] ' "$prompt"
    reply=""
    if [ "$script_on_stdin" = 0 ]; then
      IFS= read -r reply || reply=""
    fi
    if [ -t 0 ]; then :; else printf '\n'; fi
    case "$reply" in
      "" | y | Y | yes | YES | Yes) eval "$target=yes"; return ;;
      n | N | no | NO | No) eval "$target=no"; return ;;
      *) say "please answer y or n" ;;
    esac
  done
}

ask_container() { ask_yes_no "Run Collector in a container?" container; }
ask_start_at_login() { ask_yes_no "Start Collector when you log in?" start_at_login; }

github_answers() { gh --version >/dev/null 2>&1; }

github_login() { gh api user --jq .login 2>/dev/null || true; }

github_signed_in() { [ -n "$(github_login)" ]; }

ask_github() {
  if ! github_answers; then
    say "Collector reads cards, pull requests, merges, CI and deploys from GitHub with the gh command, and gh is not installed: install it from https://cli.github.com/, run gh auth login, then run this install again."
    github=no
    return
  fi
  say "Collector reads cards, pull requests, merges, CI and deploys from GitHub with the gh command, and warns when its Actions minutes run out."
  if ! github_signed_in; then
    say "gh is not signed in."
    if [ -t 0 ]; then
      ask_yes_no "Sign in now with gh auth login?" sign_in
      if [ "$sign_in" = yes ]; then
        gh auth login && github_signed_in || say "  gh auth login did not finish."
      fi
    else
      say "  Run gh auth login, then run this install again."
    fi
  fi
  if github_signed_in; then
    github_account="$(github_login)"
    ask_yes_no "Use the GitHub account gh is signed in to, $github_account?" github
  else
    github=no
  fi
}

show_github_off() {
  say "GitHub stays off: no cards, pull requests, merges, CI, deploys or Actions minutes warning."
}

find_kiri() {
  if command -v kiri >/dev/null 2>&1; then
    command -v kiri
    return 0
  fi
  if [ -x "$HOME/.kiri/bin/kiri" ]; then
    printf '%s\n' "$HOME/.kiri/bin/kiri"
    return 0
  fi
  return 1
}

container_way() {
  if [ "$container" != yes ]; then
    printf 'folder\n'
    return
  fi
  if find_kiri >/dev/null 2>&1; then
    printf 'kiri\n'
    return
  fi
  if command -v brew >/dev/null 2>&1; then
    printf 'brew\n'
    return
  fi
  printf 'missing\n'
}

show_summary() {
  say ""
  say "Summary:"
  case "$(container_way)" in
    kiri) say "  1. [x] Run Collector in a container: yes (Kiri)" ;;
    brew) say "  1. [x] Run Collector in a container: yes (Kiri, installed with Homebrew)" ;;
    missing) say "  1. [ ] Run Collector in a container: no (from the folder; Kiri is not installed: https://runkiri.com/)" ;;
    *) say "  1. [ ] Run Collector in a container: no (from the folder)" ;;
  esac
  if [ "$start_at_login" = yes ]; then
    say "  2. [x] Start Collector when you log in: yes"
  else
    say "  2. [ ] Start Collector when you log in: no"
  fi
  if [ "$github" = yes ]; then
    if [ -n "$github_account" ]; then
      say "  3. [x] Use the GitHub account gh is signed in to, $github_account: yes"
    else
      say "  3. [x] Use the GitHub account gh is signed in to: yes (run gh auth login to sign in)"
    fi
  else
    say "  3. [ ] Use GitHub: no"
  fi
}

save_answer() {
  mkdir -p "$(dirname "$CONFIG_PATH")"
  bun -e 'const fs = require("node:fs");
const file = process.argv[1];
let text = null;
try {
  text = fs.readFileSync(file, "utf8");
} catch (e) {
  if (e.code !== "ENOENT") {
    console.error(`collector install: cannot read ${file}: ${e.message}`);
    process.exit(1);
  }
}
let cfg = {};
if (text !== null) {
  try {
    cfg = JSON.parse(text);
  } catch (e) {
    console.error(`collector install: ${file} is not valid JSON: ${e.message}`);
    process.exit(1);
  }
  if (!cfg || typeof cfg !== "object" || Array.isArray(cfg)) {
    console.error(`collector install: ${file} must hold a JSON object`);
    process.exit(1);
  }
}
cfg.container = process.argv[2];
cfg.start_at_login = process.argv[3];
cfg.github = process.argv[4];
fs.writeFileSync(file, JSON.stringify(cfg, null, 2) + "\n");
' "$CONFIG_PATH" "$container" "$start_at_login" "$github" || die "could not save the answers in $CONFIG_PATH; fix the file and run the install again (the file is unchanged)"
}

if [ -n "$CONTAINER" ]; then
  container="$CONTAINER"
elif [ "$script_on_stdin" = 1 ]; then
  container=yes
else
  ask_container
fi

if [ -n "$START_AT_LOGIN" ]; then
  start_at_login="$START_AT_LOGIN"
elif [ "$script_on_stdin" = 1 ]; then
  start_at_login=yes
else
  ask_start_at_login
fi

if [ -n "$GITHUB" ]; then
  github="$GITHUB"
elif [ "$script_on_stdin" = 1 ]; then
  if github_answers && github_signed_in; then
    github=yes
  else
    github=no
  fi
else
  ask_github
fi
if [ "$github" = yes ] && [ -z "$github_account" ]; then
  github_account="$(github_login)"
fi
if [ "$github" = no ]; then
  show_github_off
fi

if [ -n "$CONTAINER" ] || [ -n "$START_AT_LOGIN" ] || [ -n "$GITHUB" ] || [ "$script_on_stdin" = 1 ]; then
  show_summary
else
  while :; do
    show_summary
    printf 'Type 1 to change Run Collector in a container, 2 to change Start Collector when you log in, 3 to change the GitHub account, or press Enter to start: '
    choice=""
    IFS= read -r choice || choice=""
    if [ -t 0 ]; then :; else printf '\n'; fi
    case "$choice" in
      "") break ;;
      1) ask_container ;;
      2) ask_start_at_login ;;
      3) ask_github ;;
      *) say "no answer is numbered $choice" ;;
    esac
  done
fi

save_answer
say "Saved container: $container, start_at_login: $start_at_login and github: $github in $CONFIG_PATH"

mode=folder
if [ "$container" = yes ]; then
  case "$(container_way)" in
    kiri) mode=kiri ;;
    brew)
      say "Installing Kiri with Homebrew"
      brew install kiri || say "could not install Kiri with Homebrew"
      if find_kiri >/dev/null 2>&1; then
        mode=kiri
      else
        say "Kiri is still not installed: install it from https://runkiri.com/. Running Collector from the folder."
        mode=folder
      fi
      ;;
    missing)
      say "Kiri is not installed: install it from https://runkiri.com/, or install Homebrew and run this again. Running Collector from the folder."
      mode=folder
      ;;
  esac
fi

kiri_engine_runs() { "$(find_kiri)" engine status >/dev/null 2>&1; }

start_kiri_engine() {
  if [ "$(uname -s 2>/dev/null)" = Darwin ] && command -v open >/dev/null 2>&1; then
    open -a Kiri >/dev/null 2>&1 || true
  else
    nohup "$(find_kiri)" daemon >/dev/null 2>&1 &
  fi
  waited=0
  while [ "$waited" -lt 60 ]; do
    kiri_engine_runs && return 0
    waited=$((waited + 1))
    sleep 1
  done
  kiri_engine_runs
}

if [ "$mode" = kiri ] && ! kiri_engine_runs; then
  say "Starting Kiri's engine"
  if ! start_kiri_engine; then
    say "Kiri's engine did not start in 60 seconds: open Kiri and run this again to use the container. Running Collector from the folder."
    mode=folder
  fi
fi

port_free() {
  command -v python3 >/dev/null 2>&1 || return 0
  python3 -c 'import socket, sys
s = socket.socket()
s.settimeout(0.2)
sys.exit(0 if s.connect_ex(("127.0.0.1", int(sys.argv[1]))) != 0 else 1)' "$1"
}
if [ -n "$PORT" ]; then
  port_free "$PORT" || die "port $PORT is already in use: pick another with --port"
  port="$PORT"
else
  port=4000
  while [ "$port" -lt 4020 ] && ! port_free "$port"; do
    port=$((port + 1))
  done
  port_free "$port" || die "ports 4000 to 4020 are all in use: pick another with --port"
fi

cd "$src"
if [ "$mode" = folder ]; then
  say "Installing packages"
  bun install || die "bun install failed"
  say "Building"
  bun run build || die "bun run build failed"
fi

port_answers() {
  command -v python3 >/dev/null 2>&1 || return 1
  python3 -c 'import socket, sys
s = socket.socket()
s.settimeout(0.2)
try:
  s.connect(("127.0.0.1", int(sys.argv[1])))
except OSError:
  sys.exit(1)
sys.exit(0)' "$1"
}

open_dashboard() {
  [ "$(uname -s 2>/dev/null)" = Darwin ] || return 0
  command -v open >/dev/null 2>&1 || return 0
  if command -v python3 >/dev/null 2>&1; then
    waited=0
    while [ "$waited" -lt 15 ]; do
      if [ -n "${server_pid:-}" ] && ! kill -0 "$server_pid" 2>/dev/null; then
        break
      fi
      port_answers "$port" && break
      waited=$((waited + 1))
      sleep 0.2 2>/dev/null || sleep 1
    done
  fi
  open "http://127.0.0.1:$port" || true
}

COLLECTOR_PORT="$port"
export COLLECTOR_PORT
COLLECTOR_HOST_PORT="$port"
export COLLECTOR_HOST_PORT

if [ "$mode" = kiri ]; then
  kiri_bin="$(find_kiri)"
  say "Building and starting Collector in Kiri"
  "$kiri_bin" compose up -d --build collector || die "could not start Collector in Kiri"
  if [ "$start_at_login" = yes ]; then
    if [ "$(uname -s 2>/dev/null)" = Darwin ]; then
      bun scripts/launchd.ts --dir "$src" --port "$port" --container || die "could not install the login job"
    else
      say "note: start at login is set up on macOS only; Collector runs in Kiri now."
    fi
  fi
  say ""
  say "Collector is running in Kiri at http://127.0.0.1:$port"
  open_dashboard
else
  login_job=0
  if [ "$start_at_login" = yes ]; then
    if [ "$(uname -s 2>/dev/null)" = Darwin ]; then
      bun scripts/launchd.ts --dir "$src" --port "$port" || die "could not install the login job"
      login_job=1
    else
      say "note: start at login is set up on macOS only; Collector starts in this terminal."
    fi
  fi

  say ""
  say "Collector is running from the folder at http://127.0.0.1:$port"
  if [ "$login_job" = 1 ]; then
    open_dashboard
  else
    say "Press Ctrl-C to stop it."
    bun start &
    server_pid=$!
    trap 'kill "$server_pid" 2>/dev/null || true' INT TERM
    open_dashboard
    wait "$server_pid"
  fi
fi
