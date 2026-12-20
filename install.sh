#!/bin/sh

set -eu

install_collector() {


REPO_URL="${COLLECTOR_REPO_URL:-https://github.com/dividendsolo/collector.git}"
REF="${COLLECTOR_REF:-main}"
DIR=""
PORT="${COLLECTOR_PORT:-}"
INSTALL_BUN=1
CONTAINER=""
START_AT_LOGIN=""
GITHUB=""
CARDS=""
HERMES=""
CREW=""
SCHEDULED=""
MACHINES=""
AI_USAGE=""
SERVICES=""
SITES=""
sites_answered=0
sites_item=0
site_urls=""
sites_ticked=""
site_found=""
site_existing=""
PROJECTS=""
projects_answered=0
projects_item=0
project_repos=""
projects_ticked=""
project_matches=""
project_found=""
project_existing=""
VENDORS=""
vendors_answered=0
vendors_item=0
vendor_pages=""
vendors_ticked=""
vendor_found=""
vendor_existing=""
vendor_nl='
'
vendor_ifs=" $(printf '\t')$vendor_nl"
PAYMENTS=""
payments_answered=0
payments_item=0
payment_products=""
payments_ticked=""
payment_existing=""
NAME=""
name=""
ai_answered=0
ai_ticked=""
ai_readable="anthropic nous minimax kimi-coding xai-oauth"
paid_ticked=""
services_readable="x vercel cloudflare jog youtube analytics"
youtube_channel=""
ssh_hosts=""
ssh_hosts_count=0
machines_saved=""
machines_failed=""
machines_tried=0
SERVER_URL=""
SERVER_KEY=""
github=""
github_account=""
hermes=""
hermes_found_text=""
hermes_jobs_found=0
hermes_profiles_found=0
scheduled_found_text=""
scheduled_agents_found=0
scheduled_cron_found=0
crew=""
foreman_dir="~/.hermes/foreman"
foreman_path="$HOME/.hermes/foreman"
store_address=""
store_key=""
store_port=""

say() { printf '%s\n' "$*"; }
die() {
  printf 'collector: %s\n' "$*" >&2
  exit 1
}

name_ok() {
  printf '%s' "$1" | grep -Eq "^[A-Za-z][A-Za-z'.-]*$"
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
    "  --cards <local|github|server>" \
    "                    where the cards live: a card store on this Mac (the default), GitHub issues," \
    "                    or a card store on a server you run" \
    "  --card-store-url <url>" \
    "                    that server store's address, with --cards server" \
    "  --card-store-key <key>" \
    "                    this machine's key for that store, with --cards server" \
    "  --hermes <yes|no> answer \"Monitor the Hermes cron jobs and profiles found here?\" with no prompt" \
    "  --crew <yes|no>   answer \"Monitor the crew's build and review agents?\" with no prompt" \
    "  --scheduled <yes|no>" \
    "                    answer \"Monitor your own launchd and crontab jobs?\" with no prompt" \
    "  --machines <hosts>" \
    "                    answer \"Do you have a VPS, a server or another computer you want Collector to watch?\"" \
    "                    with no prompt: the hosts to watch, separated by commas, or none" \
    "  --ai-usage <providers>" \
    "                    answer \"Show usage from your AI providers?\" with no prompt: anthropic, kimi-coding," \
    "                    minimax, nous or xai-oauth, separated by commas, or none" \
    "  --services <services>" \
    "                    answer \"Show other services you pay for?\" with no prompt: x, vercel, cloudflare," \
    "                    jog, youtube or analytics, separated by commas, or none" \
    "  --sites <sites>   answer \"Which sites should Collector watch?\" with no prompt: the sites to watch," \
    "                    separated by commas, or none" \
    "  --projects <repos>" \
    "                    answer \"Which repos are products?\" with no prompt: owner/name, separated by commas, or none" \
    "  --vendors <pages> answer \"Which status pages should Collector watch?\" with no prompt: github, anthropic," \
    "                    minimax, kimi-coding, x, vercel or cloudflare, separated by commas, or none" \
    "  --payments <answers>" \
    "                    answer \"Do any of your products take payments?\" with no prompt: owner/name:stripe or" \
    "                    owner/name:polar, separated by commas, or none" \
    "  --name <first name>" \
    "                    answer \"What is your first name?\" with no prompt: the name the Inbox and the" \
    "                    cards the page moves show" \
    "  --no-install-bun  fail instead of installing bun when it is missing" \
    "  -h, --help        this text" \
    "" \
    "Environment (every one optional):" \
    "  COLLECTOR_DIR       where to put the repo when this runs outside a checkout (default \$HOME/collector)" \
    "  COLLECTOR_PORT      the port to serve on (default 4000, or the first free port above it)" \
    "  COLLECTOR_CONFIG    the settings file the answers go in (default \$HOME/.collector/config.json)" \
    "  COLLECTOR_ENV       the file the card store's key goes in (default the checkout's .env)" \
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
    --cards)
      [ $# -ge 2 ] || {
        usage >&2
        die "--cards needs local, github or server"
      }
      CARDS="$2"
      shift
      ;;
    --cards=*) CARDS="${1#*=}" ;;
    --card-store-url)
      [ $# -ge 2 ] || {
        usage >&2
        die "--card-store-url needs an address"
      }
      SERVER_URL="$2"
      shift
      ;;
    --card-store-url=*) SERVER_URL="${1#*=}" ;;
    --card-store-key)
      [ $# -ge 2 ] || {
        usage >&2
        die "--card-store-key needs a key"
      }
      SERVER_KEY="$2"
      shift
      ;;
    --card-store-key=*) SERVER_KEY="${1#*=}" ;;
    --hermes)
      [ $# -ge 2 ] || {
        usage >&2
        die "--hermes needs yes or no"
      }
      HERMES="$2"
      shift
      ;;
    --hermes=*) HERMES="${1#*=}" ;;
    --crew)
      [ $# -ge 2 ] || {
        usage >&2
        die "--crew needs yes or no"
      }
      CREW="$2"
      shift
      ;;
    --crew=*) CREW="${1#*=}" ;;
    --scheduled)
      [ $# -ge 2 ] || {
        usage >&2
        die "--scheduled needs yes or no"
      }
      SCHEDULED="$2"
      shift
      ;;
    --scheduled=*) SCHEDULED="${1#*=}" ;;
    --machines)
      [ $# -ge 2 ] || {
        usage >&2
        die "--machines needs host names, or none"
      }
      MACHINES="$2"
      shift
      ;;
    --machines=*) MACHINES="${1#*=}" ;;
    --ai-usage)
      [ $# -ge 2 ] || die "--ai-usage needs provider names, or none"
      AI_USAGE="$2"
      shift
      ;;
    --ai-usage=*) AI_USAGE="${1#*=}" ;;
    --services)
      [ $# -ge 2 ] || die "--services needs service names, or none"
      SERVICES="$2"
      shift
      ;;
    --services=*) SERVICES="${1#*=}" ;;
    --sites)
      [ $# -ge 2 ] || die "--sites needs site addresses, or none"
      SITES="$2"
      shift
      ;;
    --sites=*) SITES="${1#*=}" ;;
    --projects)
      [ $# -ge 2 ] || die "--projects needs repos as owner/name, or none"
      PROJECTS="$2"
      shift
      ;;
    --projects=*) PROJECTS="${1#*=}" ;;
    --vendors)
      [ $# -ge 2 ] || die "--vendors needs status page names, or none"
      VENDORS="$2"
      shift
      ;;
    --vendors=*) VENDORS="${1#*=}" ;;
    --payments)
      [ $# -ge 2 ] || die "--payments needs owner/name:stripe or owner/name:polar answers, or none"
      PAYMENTS="$2"
      shift
      ;;
    --payments=*) PAYMENTS="${1#*=}" ;;
    --name)
      [ $# -ge 2 ] || die "--name needs a first name"
      NAME="$2"
      shift
      ;;
    --name=*) NAME="${1#*=}" ;;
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

case "$CARDS" in
  "" | local | github | server) ;;
  *)
    usage >&2
    die "--cards needs local, github or server: $CARDS"
    ;;
esac

case "$HERMES" in
  "" | yes | no) ;;
  *)
    usage >&2
    die "--hermes needs yes or no: $HERMES"
    ;;
esac

case "$CREW" in
  "" | yes | no) ;;
  *)
    usage >&2
    die "--crew needs yes or no: $CREW"
    ;;
esac

case "$SCHEDULED" in
  "" | yes | no) ;;
  *)
    usage >&2
    die "--scheduled needs yes or no: $SCHEDULED"
    ;;
esac

case "$MACHINES" in
  "" | none) ;;
  *[!A-Za-z0-9._@:,-]*)
    usage >&2
    die "--machines needs host names separated by commas, or none: $MACHINES"
    ;;
  -*)
    usage >&2
    die "--machines needs host names, and a host name cannot start with -: $MACHINES"
    ;;
esac

case "$AI_USAGE" in
  "" | none) ;;
  *[!a-z0-9.,_-]*)
    usage >&2
    die "--ai-usage needs provider names separated by commas, or none: $AI_USAGE"
    ;;
  -*)
    usage >&2
    die "--ai-usage needs provider names, and a provider name cannot start with -: $AI_USAGE"
    ;;
esac

case "$SERVICES" in
  "" | none) ;;
  *[!a-z0-9.,_-]*)
    usage >&2
    die "--services needs service names separated by commas, or none: $SERVICES"
    ;;
  -*)
    usage >&2
    die "--services needs service names, and a service name cannot start with -: $SERVICES"
    ;;
  *)
    for slug in $(printf '%s' "$SERVICES" | tr ',' ' '); do
      case " $services_readable " in
        *" $slug "*) ;;
        *)
          usage >&2
          die "--services names a service Collector cannot read: $slug"
          ;;
      esac
    done
    ;;
esac

if [ -n "$NAME" ] && ! name_ok "$NAME"; then
  usage >&2
  die "--name needs a first name: one word of letters"
fi

CONFIG_PATH="${COLLECTOR_CONFIG:-$HOME/.collector/config.json}"
case "$CONFIG_PATH" in
  "~/"*) CONFIG_PATH="$HOME/${CONFIG_PATH#??}" ;;
esac

headless=1
if [ -f "$0" ] && [ "$(head -c 2 "$0" 2>/dev/null)" = "#!" ]; then
  exec 3<&0
  headless=0
elif [ -z "${COLLECTOR_NO_TTY:-}" ] && (: < /dev/tty) 2>/dev/null; then
  exec 3< /dev/tty
  headless=0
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

ENV_PATH="${COLLECTOR_ENV:-$src/.env}"

write_env() {
  mkdir -p "$(dirname "$ENV_PATH")"
  [ -f "$ENV_PATH" ] || : > "$ENV_PATH"
  kept="$ENV_PATH.kept.$$"
  grep -v "^$1=" "$ENV_PATH" > "$kept" || : > "$kept"
  printf '%s=%s\n' "$1" "$2" >> "$kept"
  mv "$kept" "$ENV_PATH"
  chmod 600 "$ENV_PATH"
}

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
    if [ "$headless" = 0 ]; then
      IFS= read -r reply <&3 || die "no answer to: $prompt"
    fi
    if [ -t 3 ]; then :; else printf '\n'; fi
    case "$reply" in
      "" | y | Y | yes | YES | Yes) eval "$target=yes"; return ;;
      n | N | no | NO | No) eval "$target=no"; return ;;
      *) say "please answer y or n" ;;
    esac
  done
}

menu_ok() { [ -t 3 ] && [ -z "${COLLECTOR_NO_MENU:-}" ]; }

pick() {
  picked="$(bun "$src/scripts/pick.ts" "$@")" || exit 130
}

menu_changes() {
  changes=""
  for item in $1; do
    was=0
    now=0
    if in_words "$item" "$2"; then was=1; fi
    if in_words "$item" "$3"; then now=1; fi
    if [ "$was" != "$now" ]; then changes="$changes $item"; fi
  done
  printf '%s' "$changes"
}

section() {
  [ -t 3 ] || return 0
  width="$(stty size < /dev/tty 2>/dev/null | awk '{print $2}')"
  case "$width" in
    "" | *[!0-9]*) width=80 ;;
  esac
  if [ "$width" -lt 40 ]; then width=80; fi
  if [ "$width" -gt 100 ]; then width=100; fi
  title="─── ${1} "
  rule="$title"
  n=$((${#1} + 5))
  while [ "$n" -lt "$width" ]; do
    rule="${rule}─"
    n=$((n + 1))
  done
  printf '\n\033[1;36m%s\033[0m\n' "$rule"
}

ask_container() {
  section "Container"
  ask_yes_no "Run Collector in a container?" container
}
ask_start_at_login() {
  section "Start at login"
  ask_yes_no "Start Collector when you log in?" start_at_login
}

env_value() {
  [ -f "$ENV_PATH" ] || return 0
  sed -n "s/^$1=//p" "$ENV_PATH" | tail -n 1
}

account_name() {
  full="$(id -F 2>/dev/null || true)"
  [ -n "$full" ] || full="${USER:-}"
  [ -n "$full" ] || full="$(whoami 2>/dev/null || true)"
  first="${full%% *}"
  printf '%s' "${first:-owner}"
}

ask_name() {
  section "Your first name"
  saved="$(env_value COLLECTOR_OWNER)"
  default="${saved:-$(account_name)}"
  while :; do
    printf 'Collector shows your name in the Inbox and on every card it moves. Your first name? [%s] ' "$default"
    answer=""
    if [ "$headless" = 0 ]; then
      IFS= read -r answer <&3 || die "no answer to: Your first name"
    fi
    if [ -t 3 ]; then :; else printf '\n'; fi
    [ -n "$answer" ] || answer="$default"
    if name_ok "$answer"; then
      name="$answer"
      return
    fi
    say "a first name is one word of letters: $answer"
  done
}

port_free() {
  command -v python3 >/dev/null 2>&1 || return 0
  python3 -c 'import socket, sys
s = socket.socket()
s.settimeout(0.2)
sys.exit(0 if s.connect_ex(("127.0.0.1", int(sys.argv[1]))) != 0 else 1)' "$1"
}

random_key() {
  od -An -tx1 -N24 /dev/urandom 2>/dev/null | tr -d ' \n'
}

ask_card_store() {
  while [ -z "$store_address" ]; do
    printf "The card store's address (for example http://192.0.2.10:4100): "
    answer=""
    if [ "$headless" = 0 ]; then
      IFS= read -r answer <&3 || die "no answer to: The card store's address (for example http://192.0.2.10:4100). a card store on a server needs its address: answer --cards local or --cards github to skip it"
    fi
    if [ -t 3 ]; then :; else printf '\n'; fi
    case "$answer" in
      http://?* | https://?*) store_address="${answer%/}" ;;
      "")
        if [ -t 3 ]; then
          say "a card store on a server needs its address: answer 1 or 2 to keep the cards where they are"
        else
          die "a card store on a server needs its address: answer --cards local or --cards github to skip it"
        fi
        ;;
      *) say "the address starts with http:// or https://" ;;
    esac
  done
  while [ -z "$store_key" ]; do
    printf "This machine's key for that store: "
    answer=""
    if [ "$headless" = 0 ]; then
      IFS= read -r answer <&3 || die "no answer to: This machine's key for that store. a card store on a server needs its key: answer --card-store-key <key>, or --cards local"
    fi
    if [ -t 3 ]; then :; else printf '\n'; fi
    if [ "${#answer}" -ge 16 ]; then
      store_key="$answer"
    elif [ -t 3 ]; then
      say "the key is at least 16 characters"
    else
      die "a card store on a server needs its key: answer --card-store-key <key>, or --cards local"
    fi
  done
}

ask_cards() {
  section "Cards"
  say "The board reads cards from one place: a card store on this Mac, GitHub issues, or a card store you run on a server."
  if menu_ok; then
    set -- one "Where do your cards live?" --default "${cards:-local}" "local=A card store on this Mac"
    if [ "$github" = yes ]; then set -- "$@" "github=GitHub issues"; fi
    set -- "$@" "server=A card store on a server"
    pick "$@"
    cards="$picked"
    if [ "$cards" = server ]; then ask_card_store; fi
    return
  fi
  while :; do
    if [ "$github" = yes ]; then
      printf 'Cards live in 1) a card store on this Mac, 2) GitHub issues, 3) a card store on a server? [1] '
    else
      printf 'Cards live in 1) a card store on this Mac, 3) a card store on a server? [1] '
    fi
    answer=""
    if [ "$headless" = 0 ]; then
      IFS= read -r answer <&3 || die "no answer to: Cards live in 1) a card store on this Mac, 2) GitHub issues, or 3) a card store on a server"
    fi
    if [ -t 3 ]; then :; else printf '\n'; fi
    case "$answer" in
      "" | 1 | local)
        cards=local
        return
        ;;
      2 | github)
        if [ "$github" = yes ]; then
          cards=github
          return
        fi
        say "GitHub issues need a yes to the GitHub question: answer 1 or 3, or change the GitHub answer from the summary."
        ;;
      3 | server)
        cards=server
        ask_card_store
        return
        ;;
      *) say "please answer 1, 2 or 3" ;;
    esac
  done
}

settle_cards() {
  store_port=""
  [ "$cards" = local ] || return 0
  store_port=4100
  while [ "$store_port" -lt 4120 ] && { [ "$store_port" = "$PORT" ] || ! port_free "$store_port"; }; do
    store_port=$((store_port + 1))
  done
  [ "$store_port" != "$PORT" ] && port_free "$store_port" ||
    die "ports 4100 to 4120 are all in use: free one, or run the store on a server with --cards server"
}

read_hermes() {
  counts="$(bun -e '
const fs = require("node:fs");
const path = require("node:path");
const home = process.argv[1];
const jobsIn = (file) => {
  let data = null;
  try {
    data = JSON.parse(fs.readFileSync(file, "utf8"));
  } catch (e) {
    return 0;
  }
  const listed = Array.isArray(data) ? data : data && Array.isArray(data.jobs) ? data.jobs : [];
  return listed.filter((job) => job && typeof job === "object").length;
};
const dirs = [home];
try {
  for (const name of fs.readdirSync(path.join(home, "profiles"))) dirs.push(path.join(home, "profiles", name));
} catch (e) {}
let jobs = 0;
let profiles = 0;
for (const dir of dirs) {
  if (!fs.existsSync(path.join(dir, "config.yaml"))) continue;
  profiles += 1;
  jobs += jobsIn(path.join(dir, "cron", "jobs.json"));
}
process.stdout.write(jobs + " " + profiles);
' "$HOME/.hermes" 2>/dev/null)" || counts="0 0"
  hermes_jobs_found="${counts% *}"
  hermes_profiles_found="${counts#* }"
  hermes_found_text=""
  if [ "$hermes_jobs_found" -eq 1 ]; then
    hermes_found_text="1 Hermes cron job"
  elif [ "$hermes_jobs_found" -gt 1 ]; then
    hermes_found_text="$hermes_jobs_found Hermes cron jobs"
  fi
  if [ "$hermes_profiles_found" -eq 1 ]; then
    profiles_text="1 profile"
  else
    profiles_text="$hermes_profiles_found profiles"
  fi
  if [ "$hermes_profiles_found" -gt 0 ]; then
    if [ -n "$hermes_found_text" ]; then
      hermes_found_text="$hermes_found_text and $profiles_text"
    else
      hermes_found_text="$profiles_text"
    fi
  fi
}

hermes_here() { [ -n "$hermes_found_text" ]; }

ask_hermes() {
  if ! hermes_here; then
    hermes=""
    return 0
  fi
  section "Hermes"
  say "Collector found $hermes_found_text."
  ask_yes_no "Monitor them, and warn you when a run fails or a job stops running?" hermes
}

read_foreman_dir() {
  foreman_dir="$(bun -e '
const fs = require("node:fs");
let dir = null;
try {
  dir = JSON.parse(fs.readFileSync(process.argv[1], "utf8")).foreman_dir;
} catch (e) {}
process.stdout.write(typeof dir === "string" && dir.trim() ? dir.trim() : "~/.hermes/foreman");
' "$CONFIG_PATH" 2>/dev/null)" || foreman_dir="~/.hermes/foreman"
  case "$foreman_dir" in
    "~/"*) foreman_path="$HOME/${foreman_dir#??}" ;;
    *) foreman_path="$foreman_dir" ;;
  esac
}

crew_here() { [ -d "$foreman_path" ]; }

ask_crew() {
  if ! crew_here; then
    crew=""
    return 0
  fi
  section "Crew"
  say "Collector found a foreman folder, with the crew's build and review agents."
  ask_yes_no "Monitor the crew's build and review agents?" crew
}

read_scheduled() {
  counts="$(bun -e '
const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const home = process.argv[1];
let agents = 0;
try {
  for (const name of fs.readdirSync(path.join(home, "Library", "LaunchAgents"))) {
    if (name.endsWith(".plist")) agents += 1;
  }
} catch (e) {}
let lines = 0;
try {
  for (const line of execFileSync("crontab", ["-l"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).split("\n")) {
    const job = line.trim();
    if (!job || job.startsWith("#") || /^[A-Za-z_][A-Za-z0-9_]*=/.test(job)) continue;
    lines += 1;
  }
} catch (e) {}
process.stdout.write(agents + " " + lines);
' "$HOME" 2>/dev/null)" || counts="0 0"
  scheduled_agents_found="${counts% *}"
  scheduled_cron_found="${counts#* }"
  scheduled_found_text=""
  if [ "$scheduled_agents_found" -eq 1 ]; then
    scheduled_found_text="1 launchd job"
  elif [ "$scheduled_agents_found" -gt 1 ]; then
    scheduled_found_text="$scheduled_agents_found launchd jobs"
  fi
  if [ "$scheduled_cron_found" -eq 1 ]; then
    cron_text="1 crontab line"
  else
    cron_text="$scheduled_cron_found crontab lines"
  fi
  if [ "$scheduled_cron_found" -gt 0 ]; then
    if [ -n "$scheduled_found_text" ]; then
      scheduled_found_text="$scheduled_found_text and $cron_text"
    else
      scheduled_found_text="$cron_text"
    fi
  fi
}

scheduled_here() { [ -n "$scheduled_found_text" ]; }

ask_scheduled() {
  if ! scheduled_here; then
    scheduled=""
    return 0
  fi
  section "Your scheduled jobs"
  say "Collector found $scheduled_found_text of your own, not Apple's."
  ask_yes_no "Monitor them, and warn you when a run fails?" scheduled
}

read_ssh_hosts() {
  ssh_hosts="$(bun -e '
const fs = require("node:fs");
const path = require("node:path");
let text = "";
try {
  text = fs.readFileSync(path.join(process.argv[1], ".ssh", "config"), "utf8");
} catch (e) {}
const names = [];
const codeHosts = /^(ssh\.)?(github\.com|gitlab\.com|bitbucket\.org|codeberg\.org|ssh\.dev\.azure\.com|vs-ssh\.visualstudio\.com)$/i;
for (const raw of text.split("\n")) {
  const parts = raw.trim().split(/\s+/);
  if (!parts.length || parts[0].toLowerCase() !== "host") continue;
  for (const name of parts.slice(1)) {
    if (name.startsWith("-") || /[*?!]/.test(name) || codeHosts.test(name) || names.includes(name)) continue;
    names.push(name);
  }
}
process.stdout.write(names.join("\n"));
' "$HOME" 2>/dev/null)" || ssh_hosts=""
  ssh_hosts_count=0
  for name in $ssh_hosts; do ssh_hosts_count=$((ssh_hosts_count + 1)); done
}

list_words() {
  total=0
  for word in $1; do total=$((total + 1)); done
  joined=""
  n=0
  for word in $1; do
    n=$((n + 1))
    if [ "$n" -eq 1 ]; then
      joined="$word"
    elif [ "$n" -eq "$total" ]; then
      joined="$joined and $word"
    else
      joined="$joined, $word"
    fi
  done
  printf '%s' "$joined"
}

test_ssh_host() {
  case "$1" in
    "" | -*) return 1 ;;
  esac
  command -v ssh >/dev/null 2>&1 || return 1
  ssh -n -o BatchMode=yes -o ConnectTimeout=5 -o StrictHostKeyChecking=accept-new "$1" 'python3 -c pass' < /dev/null >/dev/null 2>&1
}

host_by_number() {
  case "$1" in
    "" | *[!0-9]*) return 1 ;;
  esac
  n=0
  for name in $ssh_hosts; do
    n=$((n + 1))
    if [ "$n" -eq "$1" ]; then
      printf '%s' "$name"
      return 0
    fi
  done
  return 1
}

watch_host() {
  host="$1"
  case "$host" in
    "" | -*) return 0 ;;
  esac
  for seen in $machines_saved $machines_failed; do
    if [ "$seen" = "$host" ]; then
      return 0
    fi
  done
  if test_ssh_host "$host"; then
    say "  $host answers: Collector watches it."
    machines_saved="$machines_saved $host"
  else
    say "  $host did not answer over ssh in 5 seconds, or has no python3 there: not watched."
    machines_failed="$machines_failed $host"
  fi
}

read_hosts() {
  set -f
  for token in $(printf '%s' "$1" | tr ',' ' '); do
    case "$token" in
      "" | -*) ;;
      *[!0-9]*)
        case "$token" in
          *[!A-Za-z0-9._@:-]*) say "$token is not a host name" ;;
          *) watch_host "$token" ;;
        esac
        ;;
      *)
        name="$(host_by_number "$token")" || {
          say "no host is numbered $token"
          continue
        }
        watch_host "$name"
        ;;
    esac
  done
  set +f
}

choose_hosts() {
  section "Other machines"
  machines_saved=""
  machines_failed=""
  if [ "$ssh_hosts_count" -eq 0 ]; then
    say "Collector found no host in ~/.ssh/config."
    how="Type the hosts to watch (for example div@vps.example.com), separated by commas, or press Enter for none:"
  else
    if [ "$ssh_hosts_count" -eq 1 ]; then
      say "Collector found 1 host in ~/.ssh/config:"
    else
      say "Collector found $ssh_hosts_count hosts in ~/.ssh/config:"
    fi
    n=0
    for name in $ssh_hosts; do
      n=$((n + 1))
      say "  $n. $name"
    done
    how="Type the numbers or host names to watch, separated by commas, or press Enter for none:"
  fi
  say "Collector reads another machine's jobs by running python3 there over ssh, and warns you when a run on it fails."
  if menu_ok && [ "$ssh_hosts_count" -gt 0 ]; then
    set -- many "Which machines should Collector watch?"
    for name in $ssh_hosts; do set -- "$@" "$name=$name"; done
    pick "$@"
    read_hosts "$picked"
    printf '%s ' "Other hosts to watch, separated by commas, or press Enter for none:"
    reply=""
    IFS= read -r reply <&3 || reply=""
    read_hosts "$reply"
    return
  fi
  printf '%s ' "Do you have a VPS, a server or another computer you want Collector to watch? $how"
  reply=""
  IFS= read -r reply <&3 || die "no answer to: Do you have a VPS, a server or another computer you want Collector to watch?"
  if [ -t 3 ]; then :; else printf '\n'; fi
  read_hosts "$reply"
}

in_words() {
  case " $2 " in
    *" $1 "*) return 0 ;;
  esac
  return 1
}

without_word() {
  kept=""
  for word in $2; do
    if [ "$word" != "$1" ]; then kept="$kept $word"; fi
  done
  printf '%s' "$kept"
}

ai_name() {
  case "$1" in
    anthropic) printf 'Claude subscription' ;;
    kimi-coding) printf 'Kimi' ;;
    minimax) printf 'MiniMax' ;;
    nous) printf 'Nous' ;;
    xai-oauth) printf 'Grok' ;;
  esac
}

ai_reads() {
  case "$1" in
    anthropic)
      printf 'the Claude Code login in the macOS Keychain, to show the 5-hour and weekly usage; nothing is copied, stored or sent anywhere'
      ;;
    kimi-coding) printf 'the Kimi coding plan with KIMI_API_KEY in ~/.hermes/.env, to show the 5-hour window and the week' ;;
    minimax)
      printf 'the MiniMax coding plan with MINIMAX_API_KEY in ~/.hermes/.env, to show the 5-hour window and the week'
      ;;
    nous) printf 'the Nous portal credits with the Hermes login in ~/.hermes, to show what the plan and the top-up have left' ;;
    xai-oauth)
      printf 'the Grok login in ~/.hermes/auth.json, to check it still answers: xAI shows no usage for a subscription'
      ;;
  esac
}

claude_in_keychain() {
  [ "$(uname -s 2>/dev/null)" = Darwin ] || return 1
  command -v security >/dev/null 2>&1 || return 1
  security find-generic-password -s "Claude Code-credentials" >/dev/null 2>&1
}

read_ai_ticked() {
  keychain=0
  if claude_in_keychain; then keychain=1; fi
  ai_ticked="$(bun -e '
const fs = require("node:fs");
const path = require("node:path");
const home = process.argv[1];
const config = process.argv[2];
const readable = process.argv[3].split(" ").filter(Boolean);
const inKeychain = process.argv[4] === "1";
const envNames = (file) => {
  const names = [];
  let text = "";
  try {
    text = fs.readFileSync(file, "utf8");
  } catch (e) {
    return names;
  }
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#") || !line.includes("=")) continue;
    const at = line.indexOf("=");
    if (!line.slice(at + 1).trim()) continue;
    names.push(line.slice(0, at).trim().replace(/^export\s+/, ""));
  }
  return names;
};
const signedIn = (file) => {
  try {
    const data = JSON.parse(fs.readFileSync(file, "utf8"));
    return Object.keys((data && data.providers) || {});
  } catch (e) {
    return [];
  }
};
const hermes = path.join(home, ".hermes");
const env = envNames(path.join(hermes, ".env"));
const auth = signedIn(path.join(hermes, "auth.json"));
const here = {
  anthropic: inKeychain,
  "kimi-coding": env.includes("KIMI_API_KEY"),
  minimax: env.includes("MINIMAX_API_KEY"),
  nous: auth.includes("nous"),
  "xai-oauth": auth.includes("xai-oauth"),
};
let listed = null;
try {
  const existing = JSON.parse(fs.readFileSync(config, "utf8"));
  if (Array.isArray(existing.aiProviders)) listed = existing.aiProviders;
} catch (e) {}
const ticked = listed ? listed.filter((slug) => readable.includes(slug)) : readable.filter((slug) => here[slug]);
process.stdout.write(ticked.join(" "));
' "$HOME" "$CONFIG_PATH" "$ai_readable" "$keychain" 2>/dev/null)" || ai_ticked=""
}

ai_by_number() {
  case "$1" in
    "" | *[!0-9]*) return 1 ;;
  esac
  n=0
  for slug in $ai_readable; do
    n=$((n + 1))
    if [ "$n" -eq "$1" ]; then
      printf '%s' "$slug"
      return 0
    fi
  done
  return 1
}

toggle_ai_slug() {
  if in_words "$1" "$ai_ticked"; then
    ai_ticked="$(without_word "$1" "$ai_ticked")"
  else
    ai_ticked="$ai_ticked $1"
  fi
}

toggle_ai() {
  for token in $(printf '%s' "$1" | tr ',' ' '); do
    case "$token" in
      "") continue ;;
      *[!0-9]*)
        if in_words "$token" "$ai_readable"; then
          toggle_ai_slug "$token"
        else
          say "$token is not an AI provider Collector can read"
        fi
        ;;
      *)
        if slug="$(ai_by_number "$token")"; then
          toggle_ai_slug "$slug"
        else
          say "no AI provider is numbered $token"
        fi
        ;;
    esac
  done
}

show_ai_providers() {
  n=0
  for slug in $ai_readable; do
    n=$((n + 1))
    mark=" "
    if in_words "$slug" "$ai_ticked"; then mark=x; fi
    say "  $n. [$mark] $(ai_name "$slug"): Collector reads $(ai_reads "$slug")."
  done
}

ask_ai_usage() {
  section "AI usage"
  if menu_ok; then
    set -- many "Show usage from your AI providers? Collector reads these, and warns you before a limit:"
    for slug in $ai_readable; do
      tick=""
      if in_words "$slug" "$ai_ticked"; then tick="+"; fi
      set -- "$@" "$tick$slug=$(ai_name "$slug"): Collector reads $(ai_reads "$slug")."
    done
    pick "$@"
    toggle_ai "$(menu_changes "$ai_readable" "$ai_ticked" "$picked")"
    return
  fi
  say "Show usage from your AI providers? Collector reads these, and warns you before a limit:"
  show_ai_providers
  printf '%s ' "Type the numbers to change, or press Enter for the ticked ones:"
  reply=""
  IFS= read -r reply <&3 || die "no answer to: Show usage from your AI providers?"
  if [ -t 3 ]; then :; else printf '\n'; fi
  toggle_ai "$reply"
}

service_name() {
  case "$1" in
    x) printf 'X API' ;;
    vercel) printf 'Vercel' ;;
    cloudflare) printf 'Cloudflare' ;;
    jog) printf 'Jog' ;;
    youtube) printf 'YouTube' ;;
    analytics) printf 'Analytics' ;;
  esac
}

service_key() {
  case "$1" in
    x) printf 'X_BEARER_TOKEN' ;;
    vercel) printf 'VERCEL_TOKEN' ;;
    cloudflare) printf 'CLOUDFLARE_REGISTRAR_TOKEN' ;;
    jog) printf 'JOG_TOKEN' ;;
    analytics) printf 'DATAFAST_TOKEN' ;;
  esac
}

service_hint() {
  case "$1" in
    x) printf "the X API app's bearer token" ;;
    vercel) printf 'a Vercel access token' ;;
    cloudflare) printf 'a Cloudflare API token with Account Registrar: Domains Read and Account Settings Read' ;;
    jog) printf 'a Jog personal access token' ;;
    analytics) printf 'a DataFast API token' ;;
  esac
}

service_says() {
  case "$1" in
    x)
      printf "Collector reads the X API's credit balance and posts read this month with X_BEARER_TOKEN in .env, and warns you under \$5 of credit"
      ;;
    vercel)
      printf "Collector reads your Vercel domains' auto-renew with VERCEL_TOKEN in .env, and warns you before a domain expires"
      ;;
    cloudflare)
      printf "Collector reads your Cloudflare domains' auto-renew with CLOUDFLARE_REGISTRAR_TOKEN in .env, and warns you before a domain expires"
      ;;
    jog) printf "Collector reads this month's Jog runner minutes with JOG_TOKEN in .env, and warns you near the 5,000 free ones" ;;
    youtube)
      printf "Collector charts your channel's views and subscribers with the Google token on the machine that holds it; it needs the channel's ID, not a key"
      ;;
    analytics) printf "Collector reads your sites' visitors and pageviews with DATAFAST_TOKEN in .env" ;;
  esac
}

env_has() {
  [ -f "$ENV_PATH" ] || return 1
  grep -q "^$1=" "$ENV_PATH"
}

read_youtube_channel() {
  youtube_channel="$(bun -e '
const fs = require("node:fs");
try {
  const yt = JSON.parse(fs.readFileSync(process.argv[1], "utf8")).youtube;
  if (yt && typeof yt.channel === "string") process.stdout.write(yt.channel.trim());
} catch (e) {}
' "$CONFIG_PATH" 2>/dev/null)" || youtube_channel=""
}

read_services_ticked() {
  paid_ticked=""
  for slug in $services_readable; do
    var="$(service_key "$slug")"
    if [ -n "$var" ] && env_has "$var"; then paid_ticked="$paid_ticked $slug"; fi
  done
  read_youtube_channel
  if [ -n "$youtube_channel" ]; then paid_ticked="$paid_ticked youtube"; fi
}

service_by_number() {
  case "$1" in
    "" | *[!0-9]*) return 1 ;;
  esac
  n=0
  for slug in $services_readable; do
    n=$((n + 1))
    if [ "$n" -eq "$1" ]; then
      printf '%s' "$slug"
      return 0
    fi
  done
  return 1
}

toggle_service_slug() {
  if in_words "$1" "$paid_ticked"; then
    paid_ticked="$(without_word "$1" "$paid_ticked")"
    var="$(service_key "$1")"
    if [ -n "$var" ] && env_has "$var"; then
      say "the $var line stays in $ENV_PATH: take it out to stop Collector reading $(service_name "$1")"
    fi
    if [ "$1" = youtube ] && [ -n "$youtube_channel" ]; then
      say "config.json's youtube stays as it is: take it out to stop Collector charting the channel"
    fi
  else
    paid_ticked="$paid_ticked $1"
  fi
}

toggle_services() {
  for token in $(printf '%s' "$1" | tr ',' ' '); do
    case "$token" in
      "") continue ;;
      *[!0-9]*)
        if in_words "$token" "$services_readable"; then
          toggle_service_slug "$token"
        else
          say "$token is not a service Collector can read"
        fi
        ;;
      *)
        if slug="$(service_by_number "$token")"; then
          toggle_service_slug "$slug"
        else
          say "no service is numbered $token"
        fi
        ;;
    esac
  done
}

show_services() {
  n=0
  for slug in $services_readable; do
    n=$((n + 1))
    mark=" "
    if in_words "$slug" "$paid_ticked"; then mark=x; fi
    say "  $n. [$mark] $(service_name "$slug"): $(service_says "$slug")."
  done
}

ask_service_key() {
  var="$(service_key "$1")"
  env_has "$var" && return 0
  while :; do
    printf 'Paste %s (it goes in %s as %s), or press Enter to skip it: ' "$(service_hint "$1")" "$ENV_PATH" "$var"
    answer=""
    IFS= read -r answer <&3 || die "no answer to: Paste $(service_hint "$1")"
    if [ -t 3 ]; then :; else printf '\n'; fi
    case "$answer" in
      "") return 0 ;;
      *" "*) say "a key has no spaces in it" ;;
      *)
        write_env "$var" "$answer"
        say "saved $var in $ENV_PATH"
        return 0
        ;;
    esac
  done
}

ask_youtube_channel() {
  [ -n "$youtube_channel" ] && return 0
  while :; do
    printf "Your YouTube channel's ID (it starts with UC), or press Enter to skip it: "
    answer=""
    IFS= read -r answer <&3 || die "no answer to: Your YouTube channel's ID"
    if [ -t 3 ]; then :; else printf '\n'; fi
    case "$answer" in
      "") return 0 ;;
      UC*)
        if [ "${#answer}" -eq 24 ]; then
          youtube_channel="$answer"
          return 0
        fi
        say "a YouTube channel ID is 24 characters and starts with UC"
        ;;
      *) say "a YouTube channel ID is 24 characters and starts with UC" ;;
    esac
  done
}

report_service_gaps() {
  for slug in $services_readable; do
    in_words "$slug" "$paid_ticked" || continue
    if [ "$slug" = youtube ]; then
      [ -n "$youtube_channel" ] || say "Collector charts no YouTube channel until config.json's youtube names one"
      continue
    fi
    var="$(service_key "$slug")"
    env_has "$var" || say "Collector shows nothing for $(service_name "$slug") until $var is in $ENV_PATH"
  done
}

ask_service_keys() {
  for slug in $services_readable; do
    in_words "$slug" "$paid_ticked" || continue
    if [ "$slug" = youtube ]; then
      ask_youtube_channel
      continue
    fi
    ask_service_key "$slug"
  done
  report_service_gaps
}

ask_services() {
  section "Paid services"
  if menu_ok; then
    set -- many "Show other services you pay for? Collector reads each one from a key in .env:"
    for slug in $services_readable; do
      tick=""
      if in_words "$slug" "$paid_ticked"; then tick="+"; fi
      set -- "$@" "$tick$slug=$(service_name "$slug"): $(service_says "$slug")."
    done
    pick "$@"
    toggle_services "$(menu_changes "$services_readable" "$paid_ticked" "$picked")"
    ask_service_keys
    return
  fi
  say "Show other services you pay for? Collector reads each one from a key in .env, and warns you as it does today:"
  show_services
  printf '%s ' "Type the numbers to change, or press Enter for the ticked ones:"
  reply=""
  IFS= read -r reply <&3 || die "no answer to: Show other services you pay for?"
  if [ -t 3 ]; then :; else printf '\n'; fi
  toggle_services "$reply"
  ask_service_keys
}

site_url() {
  case "$1" in
    *://*) printf '%s' "$1" ;;
    *) printf 'https://%s' "$1" ;;
  esac
}

site_name() {
  host="$1"
  case "$host" in
    *://*) host="${host#*://}" ;;
  esac
  case "$host" in
    */*) host="${host%%/*}" ;;
  esac
  case "$host" in
    www.*) host="${host#www.}" ;;
  esac
  printf '%s' "$host"
}

site_add() {
  case "$1" in
    "" | -*) return 1 ;;
  esac
  case "$1" in
    *[!A-Za-z0-9._:/~-]*) return 1 ;;
  esac
  site_addr="$(site_url "$1")"
  site_host="$(site_name "$site_addr")"
  case "$site_host" in
    "" | -* | *. | *[!A-Za-z0-9.:-]*) return 1 ;;
  esac
  case "$site_host" in
    *.*) ;;
    *) return 1 ;;
  esac
  if site_has "$site_addr"; then return 0; fi
  sites_ticked="$sites_ticked $site_host|$site_addr"
  return 0
}

site_has() {
  for ticked in $sites_ticked; do
    if [ "${ticked#*|}" = "$1" ]; then return 0; fi
  done
  return 1
}

site_drop() {
  kept_sites=""
  for ticked in $sites_ticked; do
    if [ "${ticked#*|}" != "$1" ]; then kept_sites="$kept_sites $ticked"; fi
  done
  sites_ticked="$kept_sites"
}

site_by_number() {
  case "$1" in
    "" | *[!0-9]*) return 1 ;;
  esac
  n=0
  for url in $site_urls; do
    n=$((n + 1))
    if [ "$n" -eq "$1" ]; then
      printf '%s' "$url"
      return 0
    fi
  done
  return 1
}

site_offer() {
  for url in $1; do
    case " $site_urls " in
      *" $url "*) continue ;;
    esac
    site_urls="${site_urls:+$site_urls }$url"
  done
}

toggle_sites() {
  for token in $(printf '%s' "$1" | tr ',' ' '); do
    case "$token" in
      "") continue ;;
      none) sites_ticked="" ;;
      *[!0-9]*)
        site_add "$token" || say "$token is not a site: give a domain name or an http:// address"
        ;;
      *)
        if url="$(site_by_number "$token")"; then
          if site_has "$url"; then
            site_drop "$url"
          else
            host="$(site_name "$url")"
            sites_ticked="$sites_ticked $host|$url"
          fi
        else
          say "no site is numbered $token"
        fi
        ;;
    esac
  done
}

show_sites() {
  n=0
  for url in $site_urls; do
    n=$((n + 1))
    mark=" "
    if site_has "$url"; then mark=x; fi
    say "  $n. [$mark] $url"
  done
}

read_sites() {
  site_urls=""
  sites_ticked=""
  site_found=""
  if in_words vercel "$paid_ticked" || in_words cloudflare "$paid_ticked"; then
    sources=""
    if in_words vercel "$paid_ticked"; then sources="$sources --vercel"; fi
    if in_words cloudflare "$paid_ticked"; then sources="$sources --cloudflare"; fi
    site_found="$(bun "$src/scripts/sites.ts" --env "$ENV_PATH" $sources 2>/dev/null)" || site_found=""
    if [ -z "$site_found" ]; then
      say "Collector found no site in the Vercel projects or Cloudflare domains it can read."
    fi
  fi
  site_existing="$(bun -e '
const fs = require("node:fs");
let cfg = {};
try {
  cfg = JSON.parse(fs.readFileSync(process.argv[1], "utf8"));
} catch (e) {}
const list = Array.isArray(cfg.services) ? cfg.services : [];
const urls = list.map((s) => (s && typeof s.url === "string" ? s.url.trim() : "")).filter(Boolean);
process.stdout.write(urls.join("\n"));
' "$CONFIG_PATH" 2>/dev/null)" || site_existing=""
  site_offer "$site_found"
  site_offer "$site_existing"
  for url in $site_urls; do
    host="$(site_name "$url")"
    sites_ticked="$sites_ticked $host|$url"
  done
}

ask_sites() {
  section "Sites"
  if menu_ok && [ -n "$site_urls" ]; then
    set -- many "Which sites should Collector watch? It opens each one once a minute and warns you when one goes down:"
    n=0
    numbers=""
    ticked_numbers=""
    for url in $site_urls; do
      n=$((n + 1))
      numbers="$numbers $n"
      tick=""
      if site_has "$url"; then
        tick="+"
        ticked_numbers="$ticked_numbers $n"
      fi
      set -- "$@" "$tick$n=$url"
    done
    pick "$@"
    toggle_sites "$(menu_changes "$numbers" "$ticked_numbers" "$picked")"
    printf '%s' "Other sites to watch, separated by commas, or press Enter for none: "
    reply=""
    IFS= read -r reply <&3 || reply=""
    toggle_sites "$reply"
    return
  fi
  say "Collector opens each site once a minute and warns you when one goes down:"
  show_sites
  printf '%s' "Enter keeps these, or type the numbers to change and the sites to add: "
  reply=""
  IFS= read -r reply <&3 || die "no answer to: Which sites should Collector watch?"
  if [ -t 3 ]; then :; else printf '\n'; fi
  toggle_sites "$reply"
}

repo_ok() {
  case "$1" in
    *[!A-Za-z0-9._/-]*) return 1 ;;
    */*/*) return 1 ;;
    */*) ;;
    *) return 1 ;;
  esac
  case "${1%%/*}" in "" | -*) return 1 ;; esac
  case "${1#*/}" in "" | -*) return 1 ;; esac
  return 0
}

project_has() {
  for ticked in $projects_ticked; do
    if [ "$ticked" = "$1" ]; then return 0; fi
  done
  return 1
}

project_drop() {
  kept_projects=""
  for ticked in $projects_ticked; do
    if [ "$ticked" != "$1" ]; then kept_projects="$kept_projects $ticked"; fi
  done
  projects_ticked="$kept_projects"
}

project_by_number() {
  case "$1" in
    "" | *[!0-9]*) return 1 ;;
  esac
  n=0
  for repo in $project_repos; do
    n=$((n + 1))
    if [ "$n" -eq "$1" ]; then
      printf '%s' "$repo"
      return 0
    fi
  done
  return 1
}

project_offer() {
  for repo in $1; do
    case " $project_repos " in
      *" $repo "*) continue ;;
    esac
    project_repos="${project_repos:+$project_repos }$repo"
  done
}

project_site() {
  for pair in $project_matches; do
    if [ "${pair%%|*}" = "$1" ]; then
      printf '%s' "${pair#*|}"
      return 0
    fi
  done
  return 1
}

toggle_projects() {
  for token in $(printf '%s' "$1" | tr ',' ' '); do
    case "$token" in
      "") continue ;;
      none) projects_ticked="" ;;
      */*)
        if repo_ok "$token"; then
          if project_has "$token"; then
            project_drop "$token"
          else
            projects_ticked="$projects_ticked $token"
          fi
        else
          say "$token is not a repo: give owner/name"
        fi
        ;;
      *)
        if repo="$(project_by_number "$token")"; then
          if project_has "$repo"; then
            project_drop "$repo"
          else
            projects_ticked="$projects_ticked $repo"
          fi
        else
          say "no repo is numbered $token"
        fi
        ;;
    esac
  done
}

show_projects() {
  n=0
  for repo in $project_repos; do
    n=$((n + 1))
    mark=" "
    if project_has "$repo"; then mark=x; fi
    site="$(project_site "$repo" || true)"
    if [ -n "$site" ]; then
      say "  $n. [$mark] $repo ($site)"
    else
      say "  $n. [$mark] $repo"
    fi
  done
}

read_projects() {
  project_repos=""
  projects_ticked=""
  project_matches=""
  project_found=""
  project_existing=""
  if [ "$github" = yes ]; then
    project_found="$(gh repo list ${github_account:+"$github_account"} --limit 100 --no-archived --visibility private --json nameWithOwner,pushedAt --jq 'sort_by(.pushedAt) | reverse | .[].nameWithOwner' 2>/dev/null || true)"
    if [ -z "$project_found" ]; then
      say "Collector found no private repo in the GitHub account gh is signed in to."
    fi
    project_offer "$project_found"
    if [ -n "$project_repos" ] && [ -n "$sites_ticked" ]; then
      project_matches="$(bun "$src/scripts/projects.ts" --repos "$project_repos" --sites "$sites_ticked" 2>/dev/null || true)"
    fi
  fi
  project_existing="$(bun -e '
const fs = require("node:fs");
let cfg = {};
try {
  cfg = JSON.parse(fs.readFileSync(process.argv[1], "utf8"));
} catch (e) {}
const p = cfg.projects;
const repos = Array.isArray(p) ? p : p && typeof p === "object" ? Object.keys(p) : [];
process.stdout.write(repos.filter((r) => typeof r === "string").join("\n"));
' "$CONFIG_PATH" 2>/dev/null)" || project_existing=""
  project_offer "$project_existing"
  for repo in $project_repos; do
    projects_ticked="$projects_ticked $repo"
  done
}

ask_projects() {
  section "Projects"
  if [ -n "$project_matches" ]; then
    say "Collector lists your private GitHub repos, newest first, and the site each one serves:"
  else
    say "Collector lists your private GitHub repos, newest first:"
  fi
  if menu_ok && [ -n "$project_repos" ]; then
    set -- many "Which repos are products?"
    ticked_repos=""
    for repo in $project_repos; do
      tick=""
      if project_has "$repo"; then
        tick="+"
        ticked_repos="$ticked_repos $repo"
      fi
      site="$(project_site "$repo" || true)"
      set -- "$@" "$tick$repo=$repo${site:+ ($site)}"
    done
    pick "$@"
    toggle_projects "$(menu_changes "$project_repos" "$ticked_repos" "$picked")"
    printf '%s' "Other repos to track (owner/name), separated by commas, or press Enter for none: "
    reply=""
    IFS= read -r reply <&3 || reply=""
    toggle_projects "$reply"
    return
  fi
  show_projects
  printf '%s' "Enter keeps these, or type the numbers to change and the repos to add (owner/name): "
  reply=""
  IFS= read -r reply <&3 || die "no answer to: Which repos are products?"
  if [ -t 3 ]; then :; else printf '\n'; fi
  toggle_projects "$reply"
}

field_of() {
  field_rest="$1"
  field_n="$2"
  while [ "$field_n" -gt 1 ]; do
    field_rest="${field_rest#*|}"
    field_n=$((field_n - 1))
  done
  printf '%s' "${field_rest%%|*}"
}

vendor_field() { field_of "$1" "$2"; }

vendor_has() {
  IFS=$vendor_nl
  for ticked in $vendors_ticked; do
    if [ "$(vendor_field "$ticked" 3)" = "$1" ]; then
      IFS=$vendor_ifs
      return 0
    fi
  done
  IFS=$vendor_ifs
  return 1
}

vendor_listed() {
  IFS=$vendor_nl
  for page in $vendor_pages; do
    if [ "$(vendor_field "$page" 3)" = "$1" ]; then
      IFS=$vendor_ifs
      return 0
    fi
  done
  IFS=$vendor_ifs
  return 1
}

vendor_drop() {
  vendor_kept=""
  IFS=$vendor_nl
  for ticked in $vendors_ticked; do
    if [ "$(vendor_field "$ticked" 3)" != "$1" ]; then vendor_kept="${vendor_kept:+$vendor_kept$vendor_nl}$ticked"; fi
  done
  IFS=$vendor_ifs
  vendors_ticked="$vendor_kept"
}

vendor_by_number() {
  case "$1" in
    "" | *[!0-9]*) return 1 ;;
  esac
  vendor_count=0
  IFS=$vendor_nl
  for page in $vendor_pages; do
    vendor_count=$((vendor_count + 1))
    if [ "$vendor_count" -eq "$1" ]; then
      IFS=$vendor_ifs
      printf '%s' "$page"
      return 0
    fi
  done
  IFS=$vendor_ifs
  return 1
}

vendor_named() {
  IFS=$vendor_nl
  for page in $vendor_pages; do
    if [ "$(vendor_field "$page" 1)" = "$1" ]; then
      IFS=$vendor_ifs
      printf '%s' "$page"
      return 0
    fi
  done
  IFS=$vendor_ifs
  return 1
}

vendor_offer() {
  IFS=$vendor_nl
  for offered in $1; do
    if vendor_listed "$(vendor_field "$offered" 3)"; then continue; fi
    vendor_pages="${vendor_pages:+$vendor_pages$vendor_nl}$offered"
  done
  IFS=$vendor_ifs
}

vendor_tick() {
  vendors_ticked="${vendors_ticked:+$vendors_ticked$vendor_nl}$1"
}

toggle_vendors() {
  for token in $(printf '%s' "$1" | tr ',' ' '); do
    case "$token" in
      "") continue ;;
      none) vendors_ticked="" ;;
      *[!0-9]*) say "$token names no status page: type a number from the list, or none" ;;
      *)
        if page="$(vendor_by_number "$token")"; then
          vendor_url="$(vendor_field "$page" 3)"
          if vendor_has "$vendor_url"; then
            vendor_drop "$vendor_url"
          else
            vendor_tick "$page"
          fi
        else
          say "no status page is numbered $token"
        fi
        ;;
    esac
  done
}

show_vendors() {
  vendor_count=0
  IFS=$vendor_nl
  for shown in $vendor_pages; do
    vendor_count=$((vendor_count + 1))
    mark=" "
    if vendor_has "$(vendor_field "$shown" 3)"; then mark=x; fi
    say "  $vendor_count. [$mark] $(vendor_field "$shown" 2) ($(vendor_field "$shown" 3))"
  done
  IFS=$vendor_ifs
}

read_vendor_pages() {
  vendor_pages=""
  vendors_ticked=""
  vendor_found=""
  vendor_existing=""
  if [ "$github" = yes ] || [ -n "$ai_ticked" ] || [ -n "$paid_ticked" ]; then
    vendor_found="$(bun "$src/scripts/vendors.ts" --github "${github:-no}" --ai "$ai_ticked" --services "$paid_ticked" 2>/dev/null)" || vendor_found=""
  fi
  vendor_existing="$(bun -e '
const fs = require("node:fs");
let cfg = {};
try {
  cfg = JSON.parse(fs.readFileSync(process.argv[1], "utf8"));
} catch (e) {}
const pages = Array.isArray(cfg.vendors) ? cfg.vendors : [];
const line = (v) => ["", v.name || "", v.url || "", v.criticality || "", v.feed || "", v.probe || ""].join("|");
process.stdout.write(pages.filter((v) => v && typeof v.url === "string" && v.url).map(line).join("\n"));
' "$CONFIG_PATH" 2>/dev/null)" || vendor_existing=""
  vendor_offer "$vendor_found"
  vendor_offer "$vendor_existing"
  vendors_ticked="$vendor_pages"
}

ask_vendors() {
  section "Status pages"
  if menu_ok; then
    set -- many "Which status pages should Collector watch? It warns you when one shows an incident:"
    n=0
    numbers=""
    ticked_numbers=""
    IFS=$vendor_nl
    for shown in $vendor_pages; do
      n=$((n + 1))
      numbers="$numbers $n"
      tick=""
      if vendor_has "$(vendor_field "$shown" 3)"; then
        tick="+"
        ticked_numbers="$ticked_numbers $n"
      fi
      set -- "$@" "$tick$n=$(vendor_field "$shown" 2) ($(vendor_field "$shown" 3))"
    done
    IFS=$vendor_ifs
    pick "$@"
    toggle_vendors "$(menu_changes "$numbers" "$ticked_numbers" "$picked")"
    return
  fi
  say "Collector reads each service's public status page and warns you when it shows an incident:"
  show_vendors
  printf '%s' "Enter keeps these, or type the numbers to change: "
  reply=""
  IFS= read -r reply <&3 || die "no answer to: Which status pages should Collector watch?"
  if [ -t 3 ]; then :; else printf '\n'; fi
  toggle_vendors "$reply"
}

payment_name() {
  printf '%s' "${1##*/}" | tr 'a-z' 'A-Z' | sed 's/[^A-Z0-9]/_/g'
}

payment_env() {
  if [ "$2" = polar ]; then
    printf '%s_POLAR_TOKEN' "$(payment_name "$1")"
  else
    printf '%s_STRIPE_KEY' "$(payment_name "$1")"
  fi
}

payment_says() {
  if [ "$1" = polar ]; then
    printf 'a read-only Polar organization access token'
  else
    printf 'a read-only Stripe restricted key (it starts with rk_)'
  fi
}

payment_provider_name() {
  case "$1" in
    stripe) printf 'Stripe' ;;
    polar) printf 'Polar' ;;
  esac
}

payment_of() {
  payment_found=""
  for payment_token in $payments_ticked; do
    if [ "$(field_of "$payment_token" 1)" = "$1" ]; then
      payment_found="$payment_found $(field_of "$payment_token" 2)"
    fi
  done
  printf '%s' "${payment_found# }"
}

payment_providers_said() {
  payment_said=""
  for payment_one in $(payment_of "$1"); do
    if [ -z "$payment_said" ]; then
      payment_said="$(payment_provider_name "$payment_one")"
    else
      payment_said="$payment_said and $(payment_provider_name "$payment_one")"
    fi
  done
  printf '%s' "$payment_said"
}

payment_repos() {
  payment_repos_seen=""
  for payment_token in $payments_ticked; do
    payment_repo="$(field_of "$payment_token" 1)"
    in_words "$payment_repo" "$payment_repos_seen" || payment_repos_seen="$payment_repos_seen $payment_repo"
  done
  printf '%s' "$payment_repos_seen"
}

payment_var_of() {
  for payment_token in $payments_ticked; do
    if [ "$(field_of "$payment_token" 1)" = "$1" ] && [ "$(field_of "$payment_token" 2)" = "$2" ]; then
      field_of "$payment_token" 3
      return 0
    fi
  done
}

payment_drop() {
  payment_kept=""
  for payment_token in $payments_ticked; do
    if [ "$(field_of "$payment_token" 1)" != "$1" ]; then payment_kept="$payment_kept $payment_token"; fi
  done
  payments_ticked="$payment_kept"
}

payment_tick() {
  payment_var="${3:-}"
  [ -n "$payment_var" ] || payment_var="$(payment_env "$1" "$2")"
  payment_drop "$1"
  payments_ticked="$payments_ticked $1|$2|$payment_var"
}

read_payment_products() {
  payment_products=""
  if [ "$projects_answered" = 1 ]; then
    payment_products="$projects_ticked"
    return 0
  fi
  payment_products="$(bun -e '
const fs = require("node:fs");
try {
  const cfg = JSON.parse(fs.readFileSync(process.argv[1], "utf8"));
  const projects = cfg.projects && typeof cfg.projects === "object" ? cfg.projects : {};
  const repos = Array.isArray(projects) ? projects : Object.keys(projects);
  process.stdout.write(repos.filter((repo) => typeof repo === "string").join(" "));
} catch (e) {}
' "$CONFIG_PATH" 2>/dev/null)" || payment_products=""
}

read_payments() {
  payments_ticked=""
  payment_existing="$(bun -e '
const fs = require("node:fs");
try {
  const billing = JSON.parse(fs.readFileSync(process.argv[1], "utf8")).billing;
  if (!billing || typeof billing !== "object" || Array.isArray(billing)) process.exit(0);
  const lines = [];
  for (const repo of Object.keys(billing)) {
    const accounts = Array.isArray(billing[repo]) ? billing[repo] : [billing[repo]];
    for (const one of accounts) {
      if (one && typeof one === "object" && typeof one.provider === "string")
        lines.push([repo, one.provider, typeof one.key === "string" ? one.key : ""].join("|"));
    }
  }
  process.stdout.write(lines.join(" "));
} catch (e) {}
' "$CONFIG_PATH" 2>/dev/null)" || payment_existing=""
  for payment_token in $payment_existing; do
    payment_repo="$(field_of "$payment_token" 1)"
    payment_pick="$(field_of "$payment_token" 2)"
    payment_var="$(field_of "$payment_token" 3)"
    [ -n "$payment_var" ] || payment_var="$(payment_env "$payment_repo" "$payment_pick")"
    payments_ticked="$payments_ticked $payment_repo|$payment_pick|$payment_var"
  done
}

report_payment_gaps() {
  for payment_token in $payments_ticked; do
    payment_var="$(field_of "$payment_token" 3)"
    env_has "$payment_var" || say "Collector shows no money for $(field_of "$payment_token" 1) until $payment_var is in $ENV_PATH"
  done
}

ask_payment_key() {
  payment_var="$(payment_var_of "$1" "$2")"
  env_has "$payment_var" && return 0
  while :; do
    printf 'Paste %s for %s (it goes in %s as %s), or press Enter to skip it: ' "$(payment_says "$2")" "$1" "$ENV_PATH" "$payment_var"
    payment_key=""
    IFS= read -r payment_key <&3 || die "no answer to: Paste $(payment_says "$2")"
    if [ -t 3 ]; then :; else printf '\n'; fi
    case "$payment_key" in
      "") return 0 ;;
      *" "*) say "a key has no spaces in it" ;;
      *)
        write_env "$payment_var" "$payment_key"
        say "saved $payment_var in $ENV_PATH"
        return 0
        ;;
    esac
  done
}

ask_payment_provider() {
  payment_product="$1"
  payment_current="$(payment_of "$payment_product")"
  while ! menu_ok; do
    if [ -n "$payment_current" ]; then
      printf 'Which provider does %s take payments with (stripe, polar, or none)? Press Enter to keep %s: ' "$payment_product" "$(payment_providers_said "$payment_product")"
    else
      printf 'Which provider does %s take payments with (stripe, polar, or none)? ' "$payment_product"
    fi
    payment_reply=""
    IFS= read -r payment_reply <&3 || die "no answer to: Which provider does $payment_product take payments with"
    if [ -t 3 ]; then :; else printf '\n'; fi
    case "$payment_reply" in
      "") payment_pick="$payment_current" ;;
      none | no) payment_pick="" ;;
      stripe | polar) payment_pick="$payment_reply" ;;
      *)
        say "type stripe, polar, or none"
        continue
        ;;
    esac
    break
  done
  if menu_ok; then
    first="$(printf '%s' "$payment_current" | awk '{print $1}')"
    pick one "Which provider does $payment_product take payments with?" --default "${first:-stripe}" "stripe=Stripe" "polar=Polar" "none=None"
    case "$picked" in
      none) payment_pick="" ;;
      "$first") payment_pick="$payment_current" ;;
      *) payment_pick="$picked" ;;
    esac
  fi
  if [ -z "$payment_pick" ]; then
    payment_drop "$payment_product"
    return 0
  fi
  if [ "$payment_current" != "$payment_pick" ]; then
    payment_tick "$payment_product" "$payment_pick" "$(payment_var_of "$payment_product" "$payment_pick")"
  fi
  for payment_pick in $(payment_of "$payment_product"); do
    ask_payment_key "$payment_product" "$payment_pick"
  done
}

ask_payments() {
  section "Payments"
  say "Collector reads each product's monthly recurring revenue, subscribers and total revenue from its payment provider, and shows them on the Projects page."
  ask_yes_no "Do any of your products take payments?" payments
  if [ "$payments" != yes ]; then
    for payment_product in $payment_products; do
      payment_drop "$payment_product"
    done
    return 0
  fi
  for payment_product in $payment_products; do
    ask_payment_provider "$payment_product"
  done
}

github_answers() { gh --version >/dev/null 2>&1; }

github_login() { gh api user --jq .login 2>/dev/null || true; }

github_signed_in() { [ -n "$(github_login)" ]; }

ask_github() {
  section "GitHub"
  if ! github_answers; then
    say "Collector reads cards, pull requests, merges, CI and deploys from GitHub with the gh command, and gh is not installed: install it from https://cli.github.com/, run gh auth login, then run this install again."
    github=no
    return
  fi
  say "Collector reads cards, pull requests, merges, CI and deploys from GitHub with the gh command, and warns when its Actions minutes run out."
  if ! github_signed_in; then
    say "gh is not signed in."
    if [ -t 3 ]; then
      ask_yes_no "Sign in now with gh auth login?" sign_in
      if [ "$sign_in" = yes ]; then
        gh auth login <&3 && github_signed_in || say "  gh auth login did not finish."
      fi
    else
      say "  Run gh auth login, then run this install again."
    fi
  fi
  if github_signed_in; then
    github_account="$(github_login)"
    shown_account="$github_account"
    if [ -t 3 ]; then shown_account="$(printf '\033[1;33m%s\033[0m' "$github_account")"; fi
    ask_yes_no "Use the GitHub account gh is signed in to, $shown_account?" github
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
  if [ "$cards" = github ]; then
    say "  4. [x] Cards live: GitHub issues"
  elif [ "$cards" = server ]; then
    say "  4. [x] Cards live: the card store at $store_address"
  else
    say "  4. [x] Cards live: a card store on this Mac"
  fi
  if [ -n "$hermes" ]; then
    if [ "$hermes" = yes ]; then
      say "  5. [x] Monitor $hermes_found_text: yes"
    else
      say "  5. [ ] Monitor $hermes_found_text: no"
    fi
  fi
  if [ -n "$crew" ]; then
    if [ "$crew" = yes ]; then
      say "  6. [x] Monitor the crew's build and review agents: yes"
    else
      say "  6. [ ] Monitor the crew's build and review agents: no"
    fi
  fi
  if [ -n "$scheduled" ]; then
    if [ "$scheduled" = yes ]; then
      say "  7. [x] Monitor $scheduled_found_text of your own: yes"
    else
      say "  7. [ ] Monitor $scheduled_found_text of your own: no"
    fi
  fi
  if [ "$machines_tried" = 1 ]; then
    if [ -n "$machines_saved" ]; then
      machines_line="  8. [x] Watch other machines: $(list_words "$machines_saved")"
    else
      machines_line="  8. [ ] Watch other machines: no"
    fi
    if [ -n "$machines_failed" ]; then
      line="$machines_line ($(list_words "$machines_failed") did not answer)"
    else
      line="$machines_line"
    fi
    say "$line"
  fi
  if [ -n "$ai_ticked" ]; then
    ai_names=""
    for slug in $ai_readable; do
      in_words "$slug" "$ai_ticked" || continue
      ai_names="${ai_names:+$ai_names, }$(ai_name "$slug")"
    done
    say "  $ai_item. [x] Show usage from your AI providers: $ai_names"
  else
    say "  $ai_item. [ ] Show usage from your AI providers: no"
  fi
  if [ -n "$paid_ticked" ]; then
    service_names=""
    for slug in $services_readable; do
      in_words "$slug" "$paid_ticked" || continue
      service_names="${service_names:+$service_names, }$(service_name "$slug")"
    done
    say "  $services_item. [x] Show other services you pay for: $service_names"
  else
    say "  $services_item. [ ] Show other services you pay for: no"
  fi
  if [ "$sites_answered" = 1 ]; then
    sites_count=0
    sites_names=""
    for ticked in $sites_ticked; do
      sites_count=$((sites_count + 1))
      sites_names="$sites_names ${ticked%%|*}"
    done
    if [ "$sites_count" -eq 0 ]; then
      say "  $sites_item. [ ] Monitor your sites: no"
    elif [ "$sites_count" -le 3 ]; then
      say "  $sites_item. [x] Monitor your sites: $(list_words "$sites_names")"
    else
      say "  $sites_item. [x] Monitor your sites: $sites_count sites"
    fi
  fi
  if [ "$projects_answered" = 1 ]; then
    projects_count=0
    for ticked in $projects_ticked; do
      projects_count=$((projects_count + 1))
    done
    if [ "$projects_count" -eq 0 ]; then
      say "  $projects_item. [ ] Track your products: no"
    else
      say "  $projects_item. [x] Track your products: $projects_count repos"
    fi
  fi
  if [ "$vendors_answered" = 1 ]; then
    vendors_count=0
    vendors_names=""
    IFS=$vendor_nl
    for ticked in $vendors_ticked; do
      vendors_count=$((vendors_count + 1))
      vendors_names="${vendors_names:+$vendors_names$vendor_nl}$(vendor_field "$ticked" 2)"
    done
    vendors_said="$(list_words "$vendors_names")"
    IFS=$vendor_ifs
    if [ "$vendors_count" -eq 0 ]; then
      say "  $vendors_item. [ ] Watch your services' status pages: no"
    elif [ "$vendors_count" -le 3 ]; then
      say "  $vendors_item. [x] Watch your services' status pages: $vendors_said"
    else
      say "  $vendors_item. [x] Watch your services' status pages: $vendors_count pages"
    fi
  fi
  if [ "$payments_answered" = 1 ]; then
    payments_count=0
    for payment_repo in $(payment_repos); do
      payments_count=$((payments_count + 1))
    done
    if [ "$payments_count" -eq 0 ]; then
      say "  $payments_item. [ ] Read your products' money: no"
    elif [ "$payments_count" -le 3 ]; then
      payments_said=""
      payments_seen=0
      for payment_repo in $(payment_repos); do
        payments_seen=$((payments_seen + 1))
        payment_one="$payment_repo ($(payment_providers_said "$payment_repo"))"
        if [ "$payments_seen" -eq 1 ]; then
          payments_said="$payment_one"
        elif [ "$payments_seen" -eq "$payments_count" ]; then
          payments_said="$payments_said and $payment_one"
        else
          payments_said="$payments_said, $payment_one"
        fi
      done
      say "  $payments_item. [x] Read your products' money: $payments_said"
    else
      say "  $payments_item. [x] Read your products' money: $payments_count products"
    fi
  fi
  say "  $name_item. [x] Your name: $name"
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
cfg.cards = process.argv[5];
const hermes = process.argv[8];
const crew = process.argv[9];
const scheduled = process.argv[11];
const machines = (process.argv[12] || "").split(/\s+/).filter(Boolean);
const machinesTried = process.argv[13] === "1";
const aiAnswered = process.argv[16] === "1";
const aiTicked = (process.argv[17] || "").split(/\s+/).filter(Boolean);
const aiReadable = (process.argv[18] || "").split(/\s+/).filter(Boolean);
const hereName = () => {
  const before = Array.isArray(cfg.machines) ? cfg.machines.filter((m) => m && typeof m === "object") : [];
  const kept = before.find((m) => !m.ssh);
  return kept && typeof kept.name === "string" && kept.name.trim() ? kept.name : "this machine";
};
if (machinesTried) {
  const before = Array.isArray(cfg.machines) ? cfg.machines.filter((m) => m && typeof m === "object") : [];
  const here = hereName();
  const words = (i) => (process.argv[i] || "").split(/\s+/).filter(Boolean);
  const asked = new Set([...words(14), ...words(15), ...machines]);
  const remotes = before.filter((m) => m.ssh && (!asked.has(m.ssh) || machines.includes(m.ssh)));
  const added = machines.filter((h) => !remotes.some((m) => m.ssh === h)).map((name) => ({ name, ssh: name }));
  if (remotes.length || added.length || Array.isArray(cfg.machines)) cfg.machines = [{ name: here }, ...remotes, ...added];
}
if (aiAnswered) {
  const kept = (Array.isArray(cfg.aiProviders) ? cfg.aiProviders : []).filter(
    (slug) => typeof slug === "string" && !aiReadable.includes(slug),
  );
  const next = [...aiTicked, ...kept];
  if (next.length) cfg.aiProviders = next;
  else delete cfg.aiProviders;
}
if (process.argv[20] === "1") {
  const picked = (process.argv[21] || "")
    .split(/\s+/)
    .filter(Boolean)
    .map((word) => {
      const [name, url] = word.split("|");
      return { name, url: url || name };
    });
  const offered = (process.argv[22] || "").split(/\s+/).filter(Boolean);
  const before = Array.isArray(cfg.services) ? cfg.services.filter((s) => s && typeof s === "object") : [];
  const byUrl = new Map(before.filter((s) => typeof s.url === "string").map((s) => [s.url, s]));
  const kept = before.filter((s) =>
    typeof s.url === "string" ? !offered.includes(s.url) && !picked.some((p) => p.url === s.url) : true,
  );
  const next = [...picked.map((p) => byUrl.get(p.url) ?? p), ...kept];
  if (next.length) cfg.services = next;
  else delete cfg.services;
}
if (process.argv[23] === "1") {
  const picked = (process.argv[24] || "").split(/\s+/).filter(Boolean);
  const offered = (process.argv[25] || "").split(/\s+/).filter(Boolean);
  const before = cfg.projects && typeof cfg.projects === "object" ? cfg.projects : {};
  const known = Array.isArray(cfg.projects) ? cfg.projects.filter((r) => typeof r === "string") : Object.keys(before);
  const kept = known.filter((repo) => !offered.includes(repo) && !picked.includes(repo));
  const entry = (repo) => (before[repo] && typeof before[repo] === "object" ? before[repo] : {});
  const next = [...new Set([...picked, ...kept])];
  if (next.length) cfg.projects = Object.fromEntries(next.map((repo) => [repo, entry(repo)]));
  else delete cfg.projects;
}
if (process.argv[26] === "1") {
  const lines = (i) => (process.argv[i] || "").split("\n").filter((line) => line.trim());
  const field = (token, n) => (token.split("|")[n - 1] || "").trim();
  const made = (token) => {
    const page = { name: field(token, 2), url: field(token, 3), attention: true };
    if (field(token, 4)) page.criticality = field(token, 4);
    if (field(token, 5)) page.feed = field(token, 5);
    if (field(token, 6)) page.probe = field(token, 6);
    return page;
  };
  const picked = lines(27).map(made);
  const offered = lines(28).map((token) => field(token, 3));
  const before = Array.isArray(cfg.vendors) ? cfg.vendors.filter((v) => v && typeof v === "object") : [];
  const byUrl = new Map(before.filter((v) => typeof v.url === "string").map((v) => [v.url, v]));
  const kept = before.filter((v) =>
    typeof v.url === "string" ? !offered.includes(v.url) && !picked.some((p) => p.url === v.url) : true,
  );
  const next = [...picked.map((p) => ({ ...(byUrl.get(p.url) ?? p), attention: true })), ...kept];
  if (next.length) cfg.vendors = next;
  else delete cfg.vendors;
}
if (process.argv[29] === "1") {
  const words = (i) => (process.argv[i] || "").split(/\s+/).filter(Boolean);
  const field = (token, n) => (token.split("|")[n - 1] || "").trim();
  const offered = words(31);
  const before = cfg.billing && typeof cfg.billing === "object" && !Array.isArray(cfg.billing) ? cfg.billing : {};
  const next = Object.fromEntries(Object.entries(before).filter(([repo]) => !offered.includes(repo)));
  const picked = {};
  for (const token of words(30)) {
    const repo = field(token, 1);
    if (repo) picked[repo] = [...(picked[repo] ?? []), { provider: field(token, 2), key: field(token, 3) }];
  }
  Object.assign(next, picked);
  if (Object.keys(next).length) cfg.billing = next;
  else delete cfg.billing;
}
const youtubeChannel = (process.argv[19] || "").trim();
if (youtubeChannel) {
  const before = cfg.youtube && typeof cfg.youtube === "object" && !Array.isArray(cfg.youtube) ? cfg.youtube : {};
  const machine =
    typeof before.machine === "string" && before.machine.trim() ? before.machine.trim() : hereName();
  cfg.youtube = { ...before, machine, channel: youtubeChannel };
}
if (hermes) cfg.hermes = hermes;
else delete cfg.hermes;
if (crew) cfg.crew = crew;
else delete cfg.crew;
if (scheduled) cfg.scheduled = scheduled;
else delete cfg.scheduled;
if (crew === "yes") cfg.foreman_dir = process.argv[10];
const storeUrl = process.argv[6];
const repos = (process.argv[7] || "").split("\n").filter(Boolean);
if (storeUrl) {
  cfg.store = { url: storeUrl, key: "CARD_STORE_KEY" };
} else {
  delete cfg.store;
  if (cfg.cards === "github")
    cfg.board = cfg.board || {
      lanes: { "needs-triage": null, "needs-info": null, "ready-for-agent": null, "code-review": null },
      priorities: { P0: "P0", P1: "P1", P2: "P2" },
      interval: 10,
    };
  if (cfg.cards === "github" && !cfg.board.label_repos?.length && repos.length) cfg.board.label_repos = repos;
}
fs.writeFileSync(file, JSON.stringify(cfg, null, 2) + "\n");
' "$CONFIG_PATH" "$container" "$start_at_login" "$github" "$cards" "$store_url" "$github_repos" "$hermes" "$crew" "$foreman_dir" "$scheduled" "$machines_saved" "$machines_tried" "$ssh_hosts" "$machines_failed" "$ai_answered" "$ai_ticked" "$ai_readable" "$youtube_saved" "$sites_answered" "$sites_ticked" "$site_urls" "$projects_answered" "$projects_ticked" "$project_repos" "$vendors_answered" "$vendors_ticked" "$vendor_pages" "$payments_answered" "$payments_ticked" "$payment_products" || die "could not save the answers in $CONFIG_PATH; fix the file and run the install again (the file is unchanged)"
}

if [ -n "$CONTAINER" ]; then
  container="$CONTAINER"
elif [ "$headless" = 1 ]; then
  container=yes
else
  ask_container
fi

if [ -n "$START_AT_LOGIN" ]; then
  start_at_login="$START_AT_LOGIN"
elif [ "$headless" = 1 ]; then
  start_at_login=yes
else
  ask_start_at_login
fi

if [ -n "$GITHUB" ]; then
  github="$GITHUB"
elif [ "$headless" = 1 ]; then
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

if [ -n "$CARDS" ]; then
  cards="$CARDS"
elif [ "$headless" = 1 ]; then
  cards=local
else
  ask_cards
fi
if [ "$cards" = github ] && [ "$github" != yes ]; then
  say "Collector is not reading GitHub, so the cards live in a store on this Mac."
  cards=local
fi
if [ "$cards" = server ]; then
  if [ -z "$store_address" ] && [ -n "$SERVER_URL" ]; then
    store_address="${SERVER_URL%/}"
  fi
  if [ -z "$store_key" ] && [ -n "$SERVER_KEY" ]; then
    store_key="$SERVER_KEY"
  fi
  if [ -z "$store_address" ] || [ -z "$store_key" ]; then
    if [ "$headless" = 1 ]; then
      die "--cards server needs --card-store-url and --card-store-key"
    fi
    ask_card_store
  fi
fi
settle_cards

read_hermes
read_foreman_dir
hermes=""
crew=""
if hermes_here && [ -n "$HERMES" ]; then
  hermes="$HERMES"
elif hermes_here && [ "$headless" = 1 ]; then
  hermes=yes
elif hermes_here; then
  ask_hermes
fi
if crew_here && [ -n "$CREW" ]; then
  crew="$CREW"
elif crew_here && [ "$headless" = 1 ]; then
  crew=yes
elif crew_here; then
  ask_crew
fi
read_scheduled
scheduled=""
if scheduled_here && [ -n "$SCHEDULED" ]; then
  scheduled="$SCHEDULED"
elif scheduled_here && [ "$headless" = 1 ]; then
  scheduled=yes
elif scheduled_here; then
  ask_scheduled
fi
read_ssh_hosts
machines_saved=""
machines_failed=""
machines_tried=0
if [ -n "$MACHINES" ]; then
  machines_tried=1
  if [ "$MACHINES" != none ]; then
    read_hosts "$MACHINES"
  fi
elif [ "$headless" = 1 ]; then
  machines_tried=0
else
  machines_tried=1
  choose_hosts
fi

ai_item=8
if [ "$machines_tried" = 1 ]; then
  ai_item=9
fi
read_ai_ticked
ai_answered=1
if [ -n "$AI_USAGE" ]; then
  ai_ticked=""
  if [ "$AI_USAGE" != none ]; then
    for slug in $(printf '%s' "$AI_USAGE" | tr ',' ' '); do
      if ! in_words "$slug" "$ai_readable"; then
        usage >&2
        die "--ai-usage names a provider Collector cannot read: $slug"
      fi
      if ! in_words "$slug" "$ai_ticked"; then
        ai_ticked="$ai_ticked $slug"
      fi
    done
  fi
elif [ "$headless" = 0 ]; then
  ask_ai_usage
fi

services_item=$((ai_item + 1))
read_services_ticked
if [ -n "$SERVICES" ]; then
  paid_ticked=""
  if [ "$SERVICES" != none ]; then
    for slug in $(printf '%s' "$SERVICES" | tr ',' ' '); do
      if ! in_words "$slug" "$paid_ticked"; then
        paid_ticked="$paid_ticked $slug"
      fi
    done
  fi
  report_service_gaps
elif [ "$headless" = 0 ]; then
  ask_services
fi

sites_item=$((services_item + 1))
if [ -n "$SITES" ]; then
  sites_answered=1
  read_sites
  sites_ticked=""
  if [ "$SITES" != none ]; then
    for token in $(printf '%s' "$SITES" | tr ',' ' '); do
      site_add "$token" || {
        usage >&2
        die "--sites needs site addresses separated by commas, or none, and '$token' is not one: give a domain name or an http:// address"
      }
    done
  fi
else
  read_sites
  if [ -n "$site_urls" ]; then
    sites_answered=1
    if [ "$headless" = 0 ]; then
      ask_sites
    fi
  fi
fi

projects_item=$((sites_item + 1))
if [ "$github" = yes ]; then
  if [ -n "$PROJECTS" ]; then
    projects_answered=1
    read_projects
    projects_ticked=""
    if [ "$PROJECTS" != none ]; then
      for token in $(printf '%s' "$PROJECTS" | tr ',' ' '); do
        if ! repo_ok "$token"; then
          usage >&2
          die "--projects needs repos as owner/name, separated by commas, or none, and '$token' is not one"
        fi
        if ! project_has "$token"; then projects_ticked="$projects_ticked $token"; fi
      done
    fi
  else
    read_projects
    if [ -n "$project_repos" ]; then
      projects_answered=1
      if [ "$headless" = 0 ]; then
        ask_projects
      fi
    fi
  fi
elif [ -n "$PROJECTS" ]; then
  say "Collector is not reading GitHub: it asks which repos are products only when the GitHub answer is yes."
fi

vendors_item=$((projects_item + 1))
if [ -n "$VENDORS" ]; then
  vendors_answered=1
  read_vendor_pages
  vendors_ticked=""
  if [ "$VENDORS" != none ]; then
    for token in $(printf '%s' "$VENDORS" | tr ',' ' '); do
      if ! page="$(vendor_named "$token")"; then
        usage >&2
        die "--vendors names a status page Collector does not offer: $token"
      fi
      vendor_status_url="$(vendor_field "$page" 3)"
      if ! vendor_has "$vendor_status_url"; then vendor_tick "$page"; fi
    done
  fi
else
  read_vendor_pages
  if [ -n "$vendor_pages" ]; then
    vendors_answered=1
    if [ "$headless" = 0 ]; then
      ask_vendors
    fi
  fi
fi

payments_item=$((vendors_item + 1))
read_payment_products
if [ -n "$PAYMENTS" ]; then
  payments_answered=1
  payments_ticked=""
  if [ "$PAYMENTS" != none ]; then
    for payment_token in $(printf '%s' "$PAYMENTS" | tr ',' ' '); do
      payment_product="${payment_token%%:*}"
      payment_pick="${payment_token#*:}"
      if [ "$payment_pick" = "$payment_token" ]; then
        usage >&2
        die "--payments needs owner/name:stripe or owner/name:polar, separated by commas, or none, and '$payment_token' names no provider"
      fi
      case "$payment_pick" in
        stripe | polar) ;;
        *)
          usage >&2
          die "--payments follows a product with stripe or polar, and '$payment_token' names neither"
          ;;
      esac
      if ! in_words "$payment_product" "$payment_products"; then
        usage >&2
        die "--payments names a product Collector does not track: $payment_product"
      fi
      payment_tick "$payment_product" "$payment_pick"
    done
  fi
  report_payment_gaps
else
  read_payments
  if [ -n "$payment_products" ] && [ "$headless" = 0 ]; then
    payments_answered=1
    ask_payments
  fi
fi

name_item=$((payments_item + 1))
if [ -n "$NAME" ]; then
  name="$NAME"
elif [ "$headless" = 1 ]; then
  name="$(env_value COLLECTOR_OWNER)"
  [ -n "$name" ] || name="$(account_name)"
else
  ask_name
fi

youtube_saved=""
if in_words youtube "$paid_ticked"; then
  youtube_saved="$youtube_channel"
fi

if [ -n "$CONTAINER" ] || [ -n "$START_AT_LOGIN" ] || [ -n "$GITHUB" ] || [ -n "$CARDS" ] || [ -n "$HERMES" ] || [ -n "$CREW" ] || [ -n "$SCHEDULED" ] || [ -n "$MACHINES" ] || [ "$headless" = 1 ]; then
  show_summary
else
  while :; do
    show_summary
    menu="Type 1 to change Run Collector in a container, 2 to change Start Collector when you log in, 3 to change the GitHub account, 4 to change where the cards live"
    if [ -n "$hermes" ]; then
      menu="$menu, 5 to change whether Collector monitors the Hermes cron jobs and profiles"
    fi
    if [ -n "$crew" ]; then
      menu="$menu, 6 to change whether Collector monitors the crew"
    fi
    if [ -n "$scheduled" ]; then
      menu="$menu, 7 to change whether Collector monitors your own launchd and crontab jobs"
    fi
    if [ "$machines_tried" = 1 ]; then
      menu="$menu, 8 to change the other machines"
    fi
    menu="$menu, $ai_item to change whether Collector shows your AI provider usage"
    menu="$menu, $services_item to change the other services you pay for"
    if [ "$sites_answered" = 1 ]; then
      menu="$menu, $sites_item to change the sites Collector monitors"
    fi
    if [ "$projects_answered" = 1 ]; then
      menu="$menu, $projects_item to change the repos Collector tracks"
    fi
    if [ "$vendors_answered" = 1 ] && [ -n "$vendor_pages" ]; then
      menu="$menu, $vendors_item to change the status pages Collector watches"
    fi
    if [ "$payments_answered" = 1 ] && [ -n "$payment_products" ]; then
      menu="$menu, $payments_item to change which products take payments"
    fi
    menu="$menu, $name_item to change your first name"
    choice=""
    if menu_ok; then
      set -- one "Start Collector, or change an answer?" --default start "start=Start Collector" "1=Change: run in a container" "2=Change: start when you log in" "3=Change: the GitHub account" "4=Change: where the cards live"
      if [ -n "$hermes" ]; then set -- "$@" "5=Change: the Hermes cron jobs and profiles"; fi
      if [ -n "$crew" ]; then set -- "$@" "6=Change: the crew"; fi
      if [ -n "$scheduled" ]; then set -- "$@" "7=Change: your own launchd and crontab jobs"; fi
      if [ "$machines_tried" = 1 ]; then set -- "$@" "8=Change: the other machines"; fi
      set -- "$@" "$ai_item=Change: AI provider usage" "$services_item=Change: the other services you pay for"
      if [ "$sites_answered" = 1 ]; then set -- "$@" "$sites_item=Change: the sites to watch"; fi
      if [ "$projects_answered" = 1 ]; then set -- "$@" "$projects_item=Change: the repos to track"; fi
      if [ "$vendors_answered" = 1 ] && [ -n "$vendor_pages" ]; then set -- "$@" "$vendors_item=Change: the status pages"; fi
      if [ "$payments_answered" = 1 ] && [ -n "$payment_products" ]; then set -- "$@" "$payments_item=Change: which products take payments"; fi
      set -- "$@" "$name_item=Change: your first name"
      pick "$@"
      if [ "$picked" != start ]; then choice="$picked"; fi
    else
      printf '%s, or press Enter to start: ' "$menu"
      IFS= read -r choice <&3 || die "no answer to: $menu, or press Enter to start"
      if [ -t 3 ]; then :; else printf '\n'; fi
    fi
    case "$choice" in
      "") break ;;
      1) ask_container ;;
      2) ask_start_at_login ;;
      3) ask_github ;;
      4)
        ask_cards
        settle_cards
        ;;
      5) ask_hermes ;;
      6) ask_crew ;;
      7) ask_scheduled ;;
      8) choose_hosts ;;
      "$ai_item") ask_ai_usage ;;
      "$services_item") ask_services ;;
      "$sites_item") ask_sites ;;
      "$projects_item") ask_projects ;;
      "$vendors_item") ask_vendors ;;
      "$payments_item") ask_payments ;;
      "$name_item") ask_name ;;
      *) say "no answer is numbered $choice" ;;
    esac
  done
fi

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

store_answer() {
  command -v python3 >/dev/null 2>&1 || return 0
  COLLECTOR_STORE_URL="$1" COLLECTOR_STORE_KEY="$store_key" python3 -c 'import json, os, sys, urllib.error, urllib.request
url = os.environ["COLLECTOR_STORE_URL"].rstrip("/") + "/v1/cards?limit=1"
request = urllib.request.Request(url, headers={"authorization": "Bearer " + os.environ["COLLECTOR_STORE_KEY"]})
try:
    with urllib.request.urlopen(request, timeout=5) as answer:
        body = json.load(answer)
except urllib.error.HTTPError as error:
    sys.exit("refused the key (401)" if error.code == 401 else "answered " + str(error.code))
except Exception as error:
    sys.exit("did not answer: " + str(error))
if not isinstance(body.get("cards"), list):
    sys.exit("answered without a list of cards")' || return 1
}

wait_for_store() {
  waited=0
  reason=""
  while [ "$waited" -lt 15 ]; do
    if reason="$(store_answer "$1" 2>&1)"; then
      return 0
    fi
    waited=$((waited + 1))
    sleep 1
  done
  printf '%s' "$reason"
  return 1
}

report_store() {
  [ "$cards" = local ] || return 0
  if reason="$(wait_for_store "$store_probe_url" 2>&1)"; then
    say "The card store answers at $store_probe_url"
  else
    say "The card store at $store_probe_url did not answer: $reason"
  fi
}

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

store_url=""
if [ "$cards" = local ]; then
  store_key="$(random_key)"
  if [ "$mode" = kiri ]; then
    store_url="http://store:4100"
  else
    store_url="http://127.0.0.1:$store_port"
  fi
elif [ "$cards" = server ]; then
  store_url="$store_address"
fi
store_probe_url=""
if [ "$cards" = local ]; then
  store_probe_url="http://127.0.0.1:$store_port"
fi

write_env COLLECTOR_OWNER "$name"

if [ "$cards" = local ] || [ "$cards" = server ]; then
  write_env CARD_STORE_KEY "$store_key"
fi
if [ "$cards" = local ]; then
  write_env CARD_STORE_KEYS "{\"this-mac\":\"$store_key\"}"
  write_env CARD_STORE_DB "$(dirname "$CONFIG_PATH")/cards.db"
  write_env CARD_STORE_PORT "$store_port"
  write_env CARD_STORE_HOST_PORT "$store_port"
fi
if [ "$cards" = server ]; then
  if ! reason="$(store_answer "$store_url" 2>&1)"; then
    die "the card store at $store_url $reason"
  fi
  say "The card store at $store_url answers: the board reads its cards there"
fi

github_repos=""
if [ "$cards" = github ]; then
  github_repos="$(gh repo list "$github_account" --no-archived --limit 30 --json nameWithOwner --jq '.[].nameWithOwner' 2>/dev/null || true)"
  if [ -z "$github_repos" ]; then
    say "gh lists no repos for $github_account: the board shows no cards until board.label_repos in $CONFIG_PATH names one"
  fi
fi

save_answer
say "Saved container: $container, start_at_login: $start_at_login, github: $github and cards: $cards in $CONFIG_PATH"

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
store_in_login_job=0
if [ "$cards" = local ] && [ "$mode" = folder ] && [ "$start_at_login" = yes ] && [ "$(uname -s 2>/dev/null)" = Darwin ]; then
  store_in_login_job=1
fi
if [ "$mode" = folder ]; then
  say "Installing packages"
  bun install || die "bun install failed"
  say "Building"
  bun run build || die "bun run build failed"
fi
if [ "$cards" = local ] && [ "$mode" = folder ] && [ "$store_in_login_job" = 0 ]; then
  say "Starting the card store on this Mac"
  ( cd "$src" && nohup bun store/server.ts >>"$(dirname "$CONFIG_PATH")/card-store.log" 2>&1 & )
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
COLLECTOR_OWNER="$name"
export COLLECTOR_OWNER

if [ "$mode" = kiri ]; then
  kiri_bin="$(find_kiri)"
  COLLECTOR_COMMIT="$(git -C "$src" rev-parse HEAD 2>/dev/null || true)"
  export COLLECTOR_COMMIT
  say "Building and starting Collector in Kiri"
  if [ "$cards" = local ] || [ "$cards" = server ]; then
    CARD_STORE_KEY="$store_key"
    export CARD_STORE_KEY
  fi
  if [ "$cards" = local ]; then
    CARD_STORE_KEYS="{\"this-mac\":\"$store_key\"}"
    CARD_STORE_HOST_PORT="$store_port"
    export CARD_STORE_KEYS CARD_STORE_HOST_PORT
  fi
  if [ "$cards" = local ]; then
    "$kiri_bin" compose --profile store up -d --build collector store || die "could not start Collector in Kiri"
  else
    "$kiri_bin" compose up -d --build collector || die "could not start Collector in Kiri"
  fi
  if [ "$start_at_login" = yes ]; then
    if [ "$(uname -s 2>/dev/null)" = Darwin ]; then
      bun scripts/launchd.ts --dir "$src" --port "$port" --container || die "could not install the login job"
    else
      say "note: start at login is set up on macOS only; Collector runs in Kiri now."
    fi
  fi
  report_store
  say ""
  say "Collector is running in Kiri at http://127.0.0.1:$port"
  say "Change any answer later on the Settings page at http://127.0.0.1:$port/#/settings, or run: bun run settings"
  open_dashboard
else
  login_job=0
  if [ "$start_at_login" = yes ]; then
    if [ "$(uname -s 2>/dev/null)" = Darwin ]; then
      if [ "$store_in_login_job" = 1 ]; then
        bun scripts/launchd.ts --dir "$src" --port "$port" --store || die "could not install the login job"
      else
        bun scripts/launchd.ts --dir "$src" --port "$port" || die "could not install the login job"
      fi
      login_job=1
    else
      say "note: start at login is set up on macOS only; Collector starts in this terminal."
    fi
  fi

  report_store
  say ""
  say "Collector is running from the folder at http://127.0.0.1:$port"
  say "Change any answer later on the Settings page at http://127.0.0.1:$port/#/settings, or run: bun run settings"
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
}

install_collector "$@"
