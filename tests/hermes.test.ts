import { execFileSync } from "node:child_process";
import { describe, expect, it } from "vitest";
import { gatewayLabel, kickstartArgs, parsePid, pidFromRun, startGateway } from "@/lib/server/hermes";
import { warnings } from "@/lib/server/warnings";

const DRIVER = `import datetime, json, os, sys, tempfile, time
sys.path.insert(0, os.getcwd())
import collect
spec = json.load(sys.stdin)
home = tempfile.mkdtemp()
os.makedirs(os.path.join(home, ".hermes", "cron"), exist_ok=True)
text = spec.get("ticker_text")
if text is None and spec.get("ticker_age_s") is not None:
    text = str(time.time() - spec["ticker_age_s"])
if text is not None:
    with open(os.path.join(home, ".hermes", "cron", "ticker_last_success"), "w") as f:
        f.write(text)
if spec.get("plist"):
    os.makedirs(os.path.join(home, "Library", "LaunchAgents"), exist_ok=True)
    open(os.path.join(home, "Library", "LaunchAgents", "ai.hermes.gateway.plist"), "w").close()
now = datetime.datetime.now(datetime.timezone.utc)  # main() hands every reader the snapshot's own time
ps = lambda cmd: spec.get("etime") if cmd == ["ps", "-o", "etime=", "-p", spec["pid"] or spec.get("runtime")] else None
print(json.dumps(collect.hermes_gateway(now, home=home, pid=lambda label: spec["pid"], ps=ps, runtime=lambda: spec.get("runtime"))))`;

const read = (spec: {
  pid: string | null;
  runtime?: string | null;
  plist?: boolean;
  ticker_age_s?: number;
  ticker_text?: string;
  etime?: string | null;
}) =>
  JSON.parse(
    execFileSync("python3", ["-S", "-c", DRIVER], { input: JSON.stringify(spec), encoding: "utf8" }),
  ) as Gateway | null;

const RUNTIME = "com.example.hermes.runtime.";
const LISTED = `PID\tStatus\tLabel\n12\t0\t${RUNTIME}aa\n957\t0\t${RUNTIME}bb\n`;
const GATEWAY = "exec python3 -m hermes_cli.main --profile default gateway run --quiet";
const WORK = "exec python3 -m hermes_cli.main --profile work gateway run --quiet";
const OTHER = "exec python3 -m hermes_cli.main dashboard";

const RUNTIME_DRIVER = `import json, os, sys
sys.path.insert(0, os.getcwd())
import collect
spec = json.load(sys.stdin)
def read(cmd):
    return spec["listed"] if cmd == ["launchctl", "list"] else spec["jobs"].get(cmd[2].rpartition(".")[2])
print(json.dumps(collect.runtime_gateway_pid(read)))`;

const runtimePid = (listed: string, jobs: Record<string, string>) =>
  JSON.parse(
    execFileSync("python3", ["-S", "-c", RUNTIME_DRIVER], {
      input: JSON.stringify({ listed, jobs }),
      encoding: "utf8",
    }),
  ) as string | null;

const launchd =
  (listed: string, jobs: Record<string, string>, seen: string[][] = []) =>
  async (cmd: string[]) => {
    seen.push(cmd);
    const stdout = cmd[1] === "list" ? listed : cmd[1] === "print" ? (jobs[cmd[2].split(".").pop() ?? ""] ?? "") : "";
    return { ok: true, stdout, error: null };
  };

interface Gateway {
  installed: boolean;
  running: boolean;
  pid: string | null;
  ticker_age_s: number | null;
  ticker_stale_s: number;
  uptime_s: number | null;
}

const gw = (over: Partial<Gateway> = {}) => ({
  installed: true,
  running: true,
  pid: "1064",
  ticker_age_s: 20,
  ticker_stale_s: 600,
  uptime_s: null,
  ...over,
});

describe("collect.py's gateway read", () => {
  it("reads a running job and a fresh ticker", () => {
    expect(read({ pid: "1064", ticker_age_s: 30 })).toEqual(gw({ ticker_age_s: 30 }));
  });
  it("reads a job launchd knows but nothing runs, and keeps the ticker's age", () => {
    expect(read({ pid: "", ticker_age_s: 900 })).toEqual(gw({ running: false, pid: null, ticker_age_s: 900 }));
  });
  it("reads no job at all as nothing to say: no launchd label and no plist", () => {
    expect(read({ pid: null })).toBeNull();
  });
  it("counts a plist launchd has not loaded as an installed job that is not running", () => {
    expect(read({ pid: null, plist: true })).toEqual(gw({ running: false, pid: null, ticker_age_s: null }));
  });
  it("reads the desktop app's gateway as running while the old job's plist is still on disk", () => {
    expect(read({ pid: null, plist: true, runtime: "957", ticker_age_s: 30, etime: "03:07" })).toEqual(
      gw({ pid: "957", ticker_age_s: 30, uptime_s: 187 }),
    );
  });
  it("reads a desktop app's gateway job that is loaded and stopped as down", () => {
    expect(read({ pid: null, runtime: "" })).toEqual(gw({ running: false, pid: null, ticker_age_s: null }));
  });
  it("keeps the old job when both run", () => {
    expect(read({ pid: "1064", runtime: "957" })?.pid).toBe("1064");
  });
  it("finds the desktop app's gateway by the job's command, not by its name alone", () => {
    expect(runtimePid(LISTED, { aa: OTHER, bb: GATEWAY })).toBe("957");
    expect(runtimePid(LISTED, { aa: OTHER, bb: WORK })).toBeNull();
    expect(runtimePid(LISTED.replace("957", "-"), { aa: OTHER, bb: GATEWAY })).toBe("");
    expect(runtimePid("", {})).toBeNull();
  });
  it("reads no ticker file, and a file that holds no number, as no age", () => {
    expect(read({ pid: "1064", ticker_text: "" })?.ticker_age_s).toBeNull();
    expect(read({ pid: "1064", ticker_text: "tick" })?.ticker_age_s).toBeNull();
  });
  it("reads the gateway's uptime from ps, and no uptime when ps cannot read the PID", () => {
    expect(read({ pid: "1064", etime: "   03:07\n" })?.uptime_s).toBe(187);
    expect(read({ pid: "1064", etime: "1-02:00:05" })?.uptime_s).toBe(93605);
    expect(read({ pid: "1064", etime: null })?.uptime_s).toBeNull();
    expect(read({ pid: "1064", etime: "" })?.uptime_s).toBeNull();
    expect(read({ pid: "", etime: "03:07" })?.uptime_s).toBeNull();
  });
  it("is on this machine's snapshot, in the shape the page reads", () => {
    const out = JSON.parse(
      execFileSync("python3", ["-S", "collect.py"], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 }),
    );
    expect("hermes_gateway" in out).toBe(true);
    if (out.hermes_gateway)
      expect(Object.keys(out.hermes_gateway).sort()).toEqual([
        "installed",
        "pid",
        "running",
        "ticker_age_s",
        "ticker_stale_s",
        "uptime_s",
      ]);
  });
});

const base = { github: {}, cfg: {}, services: [], domains: [], ticketsError: null, x: null, ai: [] } as any;
const machine = (over: Record<string, unknown> = {}) => ({ name: "workmac", local: true, ...over });

describe("Needs attention with the Hermes gateway", () => {
  const START = { kind: "post" as const, label: "Start Hermes", post: "/api/hermes" };
  it("says nothing while the gateway runs and its ticker is fresh", () => {
    expect(warnings({ ...base, machines: [machine({ hermes_gateway: gw() })] })).toEqual([]);
  });
  it("names a gateway that is not running, with the Start Hermes button", () => {
    expect(warnings({ ...base, machines: [machine({ hermes_gateway: gw({ running: false, pid: null }) })] })).toEqual([
      { group: "cant-work", level: "error", text: "Hermes gateway is down on workmac", act: START },
    ]);
  });
  it("names a ticker that stopped, with its age", () => {
    expect(warnings({ ...base, machines: [machine({ hermes_gateway: gw({ ticker_age_s: 900 }) })] })).toEqual([
      {
        group: "cant-work",
        level: "warn",
        text: "Hermes routines stopped on workmac: the scheduler last ran 15 min ago",
        act: START,
      },
    ]);
    expect(warnings({ ...base, machines: [machine({ hermes_gateway: gw({ ticker_age_s: 4 * 3600 }) })] })[0].text).toBe(
      "Hermes routines stopped on workmac: the scheduler last ran 4 h ago",
    );
  });
  it("says Hermes is starting, with no button, while a restarted gateway is younger than 15 minutes", () => {
    expect(
      warnings({ ...base, machines: [machine({ hermes_gateway: gw({ ticker_age_s: 4 * 3600, uptime_s: 180 }) })] }),
    ).toEqual([
      {
        group: "cant-work",
        level: "warn",
        text: "Hermes routines are paused on workmac: it restarted 3 min ago, and they start in about 7 min",
      },
    ]);
    expect(
      warnings({ ...base, machines: [machine({ hermes_gateway: gw({ ticker_age_s: 4 * 3600, uptime_s: 800 }) })] })[0]
        .text,
    ).toBe("Hermes routines are paused on workmac: it restarted 13 min ago, and they start in about 1 min");
  });
  it("offers Start Hermes again once the gateway is 15 minutes old and the ticker is still stale", () => {
    expect(
      warnings({ ...base, machines: [machine({ hermes_gateway: gw({ ticker_age_s: 4 * 3600, uptime_s: 1200 }) })] }),
    ).toEqual([
      {
        group: "cant-work",
        level: "warn",
        text: "Hermes routines stopped on workmac: the scheduler last ran 4 h ago",
        act: START,
      },
    ]);
  });
  it("says nothing about a fresh ticker, however young the gateway", () => {
    expect(warnings({ ...base, machines: [machine({ hermes_gateway: gw({ uptime_s: 60 }) })] })).toEqual([]);
  });
  it("names the gateway, not the ticker, when both are wrong: one row per machine", () => {
    const w = warnings({
      ...base,
      machines: [machine({ hermes_gateway: gw({ running: false, ticker_age_s: 9000 }) })],
    });
    expect(w).toEqual([{ group: "cant-work", level: "error", text: "Hermes gateway is down on workmac", act: START }]);
  });
  it("offers no button for a machine read over ssh: the click would act on the wrong machine", () => {
    const w = warnings({
      ...base,
      machines: [machine({ name: "buildbox", local: false, hermes_gateway: gw({ running: false }) })],
    });
    expect(w).toEqual([{ group: "cant-work", level: "error", text: "Hermes gateway is down on buildbox" }]);
  });
  it("says nothing on a machine with no gateway job", () => {
    expect(warnings({ ...base, machines: [machine({ hermes_gateway: null })] })).toEqual([]);
    expect(warnings({ ...base, machines: [machine()] })).toEqual([]);
  });
});

describe("the Start Hermes button", () => {
  it("kickstarts the gateway's launchd job in the user's own domain", () => {
    expect(kickstartArgs(501)).toEqual(["/bin/launchctl", "kickstart", "-k", "gui/501/ai.hermes.gateway"]);
  });
  it("reads the job's PID out of launchd's own output", () => {
    const loaded = '{\n\t"LastExitStatus" = 0;\n\t"Label" = "ai.hermes.gateway";\n\t"PID" = 1064;\n};';
    expect(parsePid(loaded, 0)).toBe("1064");
    expect(parsePid('{\n\t"Label" = "ai.hermes.gateway";\n};', 0)).toBe("");
    expect(parsePid('Could not find service "ai.hermes.gateway" in domain for port', 113)).toBeNull();
  });
  it("answers ok once launchd reports a PID, and says what it kicked", async () => {
    const seen: string[][] = [];
    const r = await startGateway({
      uid: 501,
      waitMs: 500,
      run: async (cmd) => {
        seen.push(cmd);
        return { ok: true, stdout: "", error: null };
      },
      read: async () => "4242",
    });
    expect(seen).toEqual([["/bin/launchctl", "list"], kickstartArgs(501)]);
    expect(r).toEqual({ ok: true, state: "running", pid: "4242" });
  });
  it("kickstarts the desktop app's gateway job, and reads that job's PID, when the app runs the gateway", async () => {
    const seen: string[][] = [];
    const read: string[] = [];
    const r = await startGateway({
      uid: 501,
      waitMs: 0,
      run: launchd(LISTED, { aa: OTHER, bb: GATEWAY }, seen),
      read: async (label) => {
        read.push(label);
        return "957";
      },
    });
    expect(r.ok).toBe(true);
    expect(seen.at(-1)).toEqual(kickstartArgs(501, `${RUNTIME}bb`));
    expect(read).toEqual([`${RUNTIME}bb`]);
  });
  it("picks the job to start: a running old job, then the app's gateway, then the old label", async () => {
    const old = `${LISTED}1064\t0\tai.hermes.gateway\n`;
    expect(await gatewayLabel(501, launchd(old, { bb: GATEWAY }))).toBe("ai.hermes.gateway");
    expect(await gatewayLabel(501, launchd(old.replace("1064", "-"), { bb: GATEWAY }))).toBe(`${RUNTIME}bb`);
    expect(await gatewayLabel(501, launchd(LISTED.replace("957", "-"), { bb: GATEWAY }))).toBe(`${RUNTIME}bb`);
    expect(await gatewayLabel(501, launchd(LISTED, { bb: WORK }))).toBe("ai.hermes.gateway");
  });
  it("waits for the PID the kickstart brings up, then answers with it", async () => {
    let reads = 0;
    const r = await startGateway({
      uid: 501,
      waitMs: 5000,
      run: async () => ({ ok: true, stdout: "", error: null }),
      read: async () => (++reads > 1 ? "4242" : ""),
    });
    expect(r.ok).toBe(true);
    expect(reads).toBe(2);
  });
  it("answers with why when the gateway never comes up, and when launchd has no such job", async () => {
    const fails = { ok: false, stdout: "", error: "exit 113" };
    expect(await startGateway({ uid: 501, waitMs: 0, run: async () => fails, read: async () => "" })).toMatchObject({
      ok: false,
      state: "stopped",
      why: "exit 113",
    });
    const unknown = await startGateway({ uid: 501, waitMs: 0, run: async () => fails, read: async () => null });
    expect(unknown.ok).toBe(false);
    expect(unknown.why).toContain("no ai.hermes.gateway job");
    expect(unknown.why).toContain("exit 113");
  });
});

describe("gatewayPid's read of launchd", () => {
  it("takes the whole answer: a PID, a loaded job with none, or launchd not knowing the label", () => {
    expect(pidFromRun({ ok: true, stdout: '{\n\t"PID" = 7;\n};', error: null })).toBe("7");
    expect(pidFromRun({ ok: false, stdout: "", error: "exit 113" })).toBeNull();
    expect(pidFromRun({ ok: false, stdout: "", error: "timed out after 5 s" })).toBeNull();
  });
});
