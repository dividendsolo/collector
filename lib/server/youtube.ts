import { type YoutubeRead, youtubeWeeks } from "../youtube";
import { swr } from "./cache";
import { config, machinesOf } from "./config";
import { hostSsh, overSsh, shellQuote } from "./host";
import { run } from "./run";

export const YOUTUBE_DAYS = 97;

export const YOUTUBE_READ = `
import json, os, sys, datetime, glob, urllib.parse, urllib.request

home = os.path.expanduser(os.path.join("~", ".hermes", "youtube"))
token_file = os.path.join(home, "google_token.json")
channel = sys.argv[1]
days = int(sys.argv[2])

def access():
    client_file = sorted(glob.glob(os.path.join(home, "client_secret_*.json")))
    if not client_file:
        raise RuntimeError("no client_secret file beside " + token_file)
    with open(client_file[0]) as f:
        cfg = json.load(f)["installed"]
    with open(token_file) as f:
        tok = json.load(f)
    body = urllib.parse.urlencode({
        "client_id": cfg["client_id"],
        "client_secret": cfg["client_secret"],
        "refresh_token": tok["refresh_token"],
        "grant_type": "refresh_token",
    }).encode()
    req = urllib.request.Request(cfg["token_uri"], data=body,
        headers={"Content-Type": "application/x-www-form-urlencoded"})
    with urllib.request.urlopen(req) as r:
        tok.update(json.load(r))
    with open(token_file, "w") as f:
        json.dump(tok, f)
    return tok["access_token"]

def api_get(token, params):
    params["access_token"] = token
    url = "https://youtubeanalytics.googleapis.com/v2/reports?" + urllib.parse.urlencode(params)
    with urllib.request.urlopen(url) as r:
        return json.load(r)

try:
    today = datetime.date.today()
    data = api_get(access(), {
        "ids": "channel==" + channel,
        "startDate": (today - datetime.timedelta(days=days)).isoformat(),
        "endDate": today.isoformat(),
        "metrics": "views,estimatedMinutesWatched,subscribersGained,likes,comments",
        "dimensions": "day",
    })
    names = ["views", "minutes", "subscribers", "likes", "comments"]
    rows = [dict([("day", r[0])] + list(zip(names, [int(v) for v in r[1:]]))) for r in data.get("rows", [])]
    print(json.dumps({"rows": rows}))
except Exception as e:
    print(json.dumps({"error": "%s: %s" % (type(e).__name__, getattr(e, "reason", "") or e)}))
`;

async function readChannel(): Promise<YoutubeRead> {
  const source = config().youtube;
  const channel = source?.channel?.trim();
  if (!source || !channel) return { weeks: [], error: "youtube.channel is not in config.json", unset: true };
  const machine = machinesOf(config()).find((m) => m.name === source.machine);
  if (!machine) return { weeks: [], error: `config.json's machines has no ${source.machine ?? "youtube.machine"}` };
  const remote = ["python3", "-", shellQuote(channel), String(YOUTUBE_DAYS)];
  const target = machine.ssh || hostSsh();
  const cmd = target ? overSsh(target, !machine.ssh, remote) : ["python3", "-", channel, String(YOUTUBE_DAYS)];
  const [payload, error] = await run<{ rows?: unknown; error?: string }>(cmd, {
    input: YOUTUBE_READ,
    timeout: 30,
    attempts: 1,
  });
  if (!payload) return { weeks: [], error: error ?? "the read answered nothing" };
  if (payload.error) return { weeks: [], error: payload.error };
  return { weeks: youtubeWeeks(payload.rows) };
}

const cache = swr<YoutubeRead>("youtube:weekly", 600_000, readChannel);

export const youtube = () => cache.get();
