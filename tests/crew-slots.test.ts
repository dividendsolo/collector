import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import type { Crew, ModelFallback } from "@/lib/snapshot";

const BUILDER = {
  repo: "situation",
  kind: "build",
  card: 920,
  type: "agent",
  name: "situation-builder",
  seconds: 2040,
};
const REVIEWER = {
  repo: "collector",
  kind: "review",
  card: 55,
  type: "agent",
  name: "collector-reviewer",
  seconds: 360,
};
const PYTHON = execFileSync("python3", ["-S", "-c", "import sys; print(sys.executable)"], { encoding: "utf8" }).trim();
const SESSION = { repo: "collector", kind: "session", card: 12, type: "agent", name: "Claude Code", seconds: 9000 };

function read({
  hold = [] as string[],
  gates = [] as { repo: string; card: number; waiting?: boolean; seconds?: number; step?: object }[],
  cards = {} as Record<string, { repo: string; card: number }>,
  running = [] as object[],
  steps = [] as object[],
  paused = false,
  scratch = true,
  waiting = null as object | null,
  env = process.env as NodeJS.ProcessEnv,
  hermes = "",
  profile = "",
  logs = {} as Record<string, string>,
} = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "collector-crew-"));
  const foreman = path.join(dir, "foreman");
  if (scratch) {
    fs.mkdirSync(foreman);
    for (const [name, text] of Object.entries(logs)) fs.writeFileSync(path.join(foreman, name), text);
  }
  const pause = path.join(dir, "runs-paused");
  if (paused) fs.writeFileSync(pause, "");
  const waitingFile = path.join(dir, "waiting-step.json");
  if (waiting) fs.writeFileSync(waitingFile, JSON.stringify(waiting));
  const code = [
    "import json, os, subprocess, sys, time",
    `sys.path.insert(0, ${JSON.stringify(process.cwd())})`,
    "import collect",
    ...(hermes ? [`collect.HERMES = ${JSON.stringify(hermes)}`] : []),
    ...(profile ? [`collect.WAITING_PROFILE = ${JSON.stringify(profile)}`] : []),
    "procs = []",
    "def live():",
    '    p = subprocess.Popen([sys.executable, "-c", "import time; time.sleep(30)"])',
    "    procs.append(p)",
    "    return p.pid",
    `foreman = ${JSON.stringify(foreman)}`,
    `steps = json.loads(${JSON.stringify(JSON.stringify(steps))})`,
    `hold = json.loads(${JSON.stringify(JSON.stringify(hold))})`,
    `cards = json.loads(${JSON.stringify(JSON.stringify(cards))})`,
    "locks, table, out = {}, {}, []",
    "for n in hold:",
    '    match = next((s for s in steps if s.get("pid") == n), None)',
    '    where = cards.get(n) or ({"repo": match["repo"], "card": match["card"]} if match else None)',
    "    if not where: continue",
    "    pid = live()",
    "    locks[n] = pid",
    '    table[str(pid)] = {"role": "review" if n == "review.lock" else "build", "repo": where["repo"], "number": where["card"]}',
    "if table:",
    '    with open(os.path.join(foreman, "slots.json"), "w") as f: json.dump({"stints": table}, f)',
    "for s in steps:",
    "    s = dict(s)",
    '    s["pid"] = locks.get(s.get("pid"), s.get("pid"))',
    "    out.append(s)",
    `for g in json.loads(${JSON.stringify(JSON.stringify(gates))}):`,
    "    pid = live()",
    '    owner = f"{pid}-1"',
    '    folder = "gate-queue" if g.get("waiting") else "gate-running"',
    "    os.makedirs(os.path.join(foreman, folder), exist_ok=True)",
    '    since = g.get("since") if g.get("since") is not None else time.time() - g.get("seconds", 0)',
    '    with open(os.path.join(foreman, folder, owner + ".json"), "w") as f:',
    '        json.dump({"owner": owner, "repo": g["repo"], "number": g["card"], "since": since}, f)',
    '    if g.get("step"):',
    '        st = dict(g["step"], pid=pid, repo=g["repo"], card=g["card"], step=g["step"].get("step", "verifying"))',
    "        out.append(st)",
    `print(json.dumps(collect.crew_read(json.loads(${JSON.stringify(JSON.stringify(running))}), steps=out, scratch=foreman, pause_file=${JSON.stringify(pause)}, gh_file=${JSON.stringify(path.join(dir, "gh-backoff.json"))}, waiting_file=${JSON.stringify(waitingFile)})))`,
    "[p.kill() for p in procs]",
  ].join("\n");
  return JSON.parse(execFileSync(PYTHON, ["-S", "-c", code], { encoding: "utf8", env })) as Crew;
}

const stepOf = (row: { repo: string; card: number }, step: string, lock: string) => ({
  repo: row.repo,
  card: row.card,
  step,
  since: 0,
  pid: lock,
});

describe("collect.py's foreman folder (collector-private#589)", () => {
  const read = (cfg: object) => {
    const code = [
      "import json, sys",
      `sys.path.insert(0, ${JSON.stringify(process.cwd())})`,
      `sys.argv = ["collect.py", json.dumps(${JSON.stringify(cfg)})]`,
      "import collect",
      "print(json.dumps({'foreman': collect.FOREMAN, 'doing': (collect.crew_read([]) or {}).get('foreman', {}).get('doing')}))",
    ].join("\n");
    return JSON.parse(execFileSync(PYTHON, ["-S", "-c", code], { encoding: "utf8" }));
  };

  it("reads foreman_dir from config and reads crew_read from that folder", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "collector-foreman-"));
    const foreman = path.join(dir, "my-foreman");
    fs.mkdirSync(foreman);
    fs.writeFileSync(path.join(foreman, "foreman.log"), "tidying the queue\n");
    const out = read({ foreman_dir: foreman });
    expect(out.foreman).toBe(foreman);
    expect(out.doing).toBe("tidying the queue");
  });

  it("expands a ~ in foreman_dir", () => {
    expect(read({ foreman_dir: "~/custom-foreman" }).foreman).toBe(path.join(os.homedir(), "custom-foreman"));
  });

  it("reads no crew with no foreman_dir, even when ~/.hermes/foreman exists (collector-private#683)", () => {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), "collector-home-"));
    const foreman = path.join(home, ".hermes", "foreman");
    fs.mkdirSync(foreman, { recursive: true });
    fs.writeFileSync(path.join(foreman, "foreman.log"), "tidying the queue\n");
    fs.writeFileSync(path.join(foreman, "host-broken-situation"), "lint at abc123\n");
    const code = [
      "import json, sys",
      `sys.path.insert(0, ${JSON.stringify(process.cwd())})`,
      'sys.argv = ["collect.py", "{}"]',
      "import collect",
      "print(json.dumps({'crew': collect.crew_read([]), 'broken': collect.host_broken(), 'stuck': collect.stuck_reviews()}))",
    ].join("\n");
    const out = JSON.parse(
      execFileSync(PYTHON, ["-S", "-c", code], { encoding: "utf8", cwd: foreman, env: { ...process.env, HOME: home } }),
    );
    expect(out).toEqual({ crew: null, broken: [], stuck: [] });
  });
});

describe("collect.py's crew reading (collector#231)", () => {
  it("gives a gate run its own row with the check running now and every check of the gate", () => {
    const step = {
      ...stepOf(BUILDER, "verifying", "gate"),
      doing: "linting",
      checks: ["typechecking", "linting", "building", "verifying desk"],
      at: 1,
    };
    const crew = read({ gates: [{ repo: BUILDER.repo, card: BUILDER.card, step }], running: [BUILDER] });
    const gate = crew.gates?.[0];
    expect(gate?.doing).toBe("linting");
    expect(gate?.checks).toEqual(["typechecking", "linting", "building", "verifying desk"]);
    expect(gate?.at).toBe(1);
    expect(crew.slots.map((s) => s.state)).toEqual(["free", "free", "free"]);
  });

  it("frees the builder's slot while its gate runs, from the builder-done mark", () => {
    const done = read({
      hold: ["build-1.lock"],
      running: [BUILDER],
      steps: [stepOf(BUILDER, "verifying", "build-1.lock")],
    });
    expect(done.slots[0]).toMatchObject({ state: "held", repo: "situation", card: 920, step: "verifying" });
    const foreman = fs.mkdtempSync(path.join(os.tmpdir(), "collector-done-"));
    const code = [
      "import json, os, subprocess, sys",
      `sys.path.insert(0, ${JSON.stringify(process.cwd())})`,
      "import collect",
      `p = subprocess.Popen([sys.executable, "-c", "import time; time.sleep(30)"])`,
      `with open(os.path.join(${JSON.stringify(foreman)}, "slots.json"), "w") as f:`,
      `    json.dump({"stints": {str(p.pid): {"role": "build", "repo": "situation", "number": 920}}}, f)`,
      `open(os.path.join(${JSON.stringify(foreman)}, f"builder-done-{p.pid}"), "w").close()`,
      `print(json.dumps(collect.crew_read([], scratch=${JSON.stringify(foreman)}, pause_file=${JSON.stringify(path.join(foreman, "pause"))}, gh_file=${JSON.stringify(path.join(foreman, "gh.json"))}, waiting_file=${JSON.stringify(path.join(foreman, "waiting.json"))})))`,
      "p.kill()",
    ].join("\n");
    const crew = JSON.parse(execFileSync(PYTHON, ["-S", "-c", code], { encoding: "utf8" }));
    expect(crew.slots[0]).toEqual({ slot: "build-1", role: "build", state: "free" });
  });

  it("drops a gate whose owner process is gone, so the row goes when the gate ends", () => {
    const foreman = fs.mkdtempSync(path.join(os.tmpdir(), "collector-gate-gone-"));
    fs.mkdirSync(path.join(foreman, "gate-running"));
    const gone = Number(
      execFileSync(PYTHON, ["-S", "-c", "import os; print(os.getpid())"], { encoding: "utf8" }).trim(),
    );
    const owner = `${gone}-1`;
    fs.writeFileSync(
      path.join(foreman, "gate-running", `${owner}.json`),
      JSON.stringify({ owner, repo: "situation", number: 920, since: 0 }),
    );
    const code = [
      "import json, sys",
      `sys.path.insert(0, ${JSON.stringify(process.cwd())})`,
      "import collect",
      `print(json.dumps(collect.crew_read([], scratch=${JSON.stringify(foreman)}, pause_file=${JSON.stringify(path.join(foreman, "pause"))}, gh_file=${JSON.stringify(path.join(foreman, "gh.json"))}, waiting_file=${JSON.stringify(path.join(foreman, "waiting.json"))})))`,
    ].join("\n");
    const crew = JSON.parse(execFileSync(PYTHON, ["-S", "-c", code], { encoding: "utf8" }));
    expect(crew.gates).toBeUndefined();
  });

  it("carries a queued gate as waiting for the gate, with its card and time", () => {
    const [gate] = read({ gates: [{ repo: "situation", card: 920, waiting: true, seconds: 120 }] }).gates ?? [];
    expect(gate).toMatchObject({ repo: "situation", card: 920, waitingForGate: true });
    expect(gate.seconds).toBeGreaterThanOrEqual(115);
  });

  it("carries the model and provider of the agent that holds the slot (the owner, 2026-12-09)", () => {
    const builder = { ...BUILDER, model: "claude-opus-5-5", provider: "anthropic" };
    const [slot] = read({
      hold: ["build-1.lock"],
      running: [builder],
      steps: [stepOf(BUILDER, "building", "build-1.lock")],
    }).slots;
    expect(slot.model).toBe("claude-opus-5-5");
    expect(slot.provider).toBe("anthropic");
  });

  it("carries why the build left the default model, from the step file (the owner, 2026-12-09)", () => {
    const builder = { ...BUILDER, model: "claude-opus-5-5", provider: "anthropic" };
    const [slot] = read({
      hold: ["build-1.lock"],
      running: [builder],
      steps: [{ ...stepOf(BUILDER, "building", "build-1.lock"), modelReason: "kickback" }],
    }).slots;
    expect(slot.modelReason).toBe("kickback");
  });

  it("names the profile's own default when the run is on it, and the fallback when it is not (collector-private#604)", () => {
    const hermes = fs.mkdtempSync(path.join(os.tmpdir(), "collector-hermes-"));
    fs.mkdirSync(path.join(hermes, "profiles", "situation-builder"), { recursive: true });
    fs.writeFileSync(
      path.join(hermes, "profiles", "situation-builder", "config.yaml"),
      "model:\n  default: deepseek/deepseek-v4.1-flash\n  provider: nous\n",
    );
    const builder = { ...BUILDER, model: "claude-opus-5-5", provider: "anthropic" };
    const step = stepOf(BUILDER, "building", "build-1.lock");
    const [fell] = read({ hold: ["build-1.lock"], running: [builder], steps: [step], hermes }).slots;
    expect(fell.modelReason).toBeUndefined();
    expect(fell.modelFallback?.default).toBe("deepseek/deepseek-v4.1-flash");
    const [usual] = read({
      hold: ["build-1.lock"],
      running: [{ ...BUILDER, model: "deepseek/deepseek-v4.1-flash", provider: "nous" }],
      steps: [step],
      hermes,
    }).slots;
    expect(usual.modelReason).toBe("profile default");
  });

  it("names the profile's own default for a builder whose profile runs Opus (collector#597)", () => {
    const hermes = fs.mkdtempSync(path.join(os.tmpdir(), "collector-hermes-"));
    fs.mkdirSync(path.join(hermes, "profiles", "agent-stack-builder"), { recursive: true });
    fs.writeFileSync(
      path.join(hermes, "profiles", "agent-stack-builder", "config.yaml"),
      "model:\n  default: claude-opus-5-5\n  provider: anthropic\n",
    );
    const builder = {
      ...BUILDER,
      name: "agent-stack-builder",
      model: "claude-opus-5-5",
      provider: "anthropic",
    };
    const [slot] = read({
      hold: ["build-1.lock"],
      running: [builder],
      steps: [stepOf(BUILDER, "building", "build-1.lock")],
      hermes,
    }).slots;
    expect(slot.modelReason).toBe("profile default");
  });

  it("carries the wait of the slot's run, so Crew can show a rate-limit wait (the owner, 2026-12-09)", () => {
    const wait = { on: "Anthropic", why: "rate limit", until: 1900000000 };
    const builder = { ...BUILDER, wait };
    const [slot] = read({
      hold: ["build-1.lock"],
      running: [builder],
      steps: [stepOf(BUILDER, "building", "build-1.lock")],
    }).slots;
    expect(slot.wait).toEqual(wait);
  });

  it("carries the gate's two groups and the check that runs alongside the one named now", () => {
    const step = {
      ...stepOf(BUILDER, "verifying", "gate"),
      doing: "verifying desk",
      checks: ["typechecking", "linting", "unit testing on Jog", "verifying desk"],
      groups: { code: ["typechecking", "linting", "unit testing on Jog"], features: ["verifying desk"] },
      also: ["unit testing on Jog"],
      at: 3,
    };
    const [gate] = read({ gates: [{ repo: BUILDER.repo, card: BUILDER.card, step }], running: [BUILDER] }).gates ?? [];
    expect(gate.groups).toEqual(step.groups);
    expect(gate.also).toEqual(["unit testing on Jog"]);
  });

  it("reads every slot free when no lock is held", () => {
    expect(read()).toEqual({
      paused: false,
      gh: [],
      waiting_profile: null,
      slots: [
        { slot: "build-1", role: "build", state: "free" },
        { slot: "build-2", role: "build", state: "free" },
        { slot: "review", role: "review", state: "free" },
      ],
    });
  });

  it("reads a missing stint table as free", () => {
    expect(read().slots.map((s) => s.state)).toEqual(["free", "free", "free"]);
  });

  it("reads a held slot and carries its repo, card and profile from the running rows", () => {
    const crew = read({
      hold: ["build-1.lock", "review.lock"],
      running: [SESSION, REVIEWER, BUILDER],
      steps: [stepOf(BUILDER, "building", "build-1.lock"), stepOf(REVIEWER, "reviewing", "review.lock")],
    });
    expect(crew.slots).toEqual([
      {
        slot: "build-1",
        role: "build",
        state: "held",
        repo: "situation",
        card: 920,
        step: "building",
        profile: "situation-builder",
        seconds: 2040,
      },
      { slot: "build-2", role: "build", state: "free" },
      {
        slot: "review",
        role: "review",
        state: "held",
        repo: "collector",
        card: 55,
        step: "reviewing",
        profile: "collector-reviewer",
        seconds: 360,
      },
    ]);
  });

  it("finds a held slot's card when /usr/sbin is not on the PATH, as under launchd on a Mac", () => {
    const crew = read({
      hold: ["build-1.lock"],
      running: [BUILDER],
      steps: [stepOf(BUILDER, "building", "build-1.lock")],
      env: { ...process.env, PATH: "/usr/bin:/bin" },
    });
    expect(crew.slots[0]).toMatchObject({ state: "held", repo: "situation", card: 920 });
  });

  it("keeps a held slot with no step file held, with its card from the stint table", () => {
    expect(
      read({
        hold: ["build-1.lock"],
        cards: { "build-1.lock": { repo: "quarry", card: 30 } },
        running: [SESSION],
      }).slots[0],
    ).toEqual({
      slot: "build-1",
      role: "build",
      state: "held",
      repo: "quarry",
      card: 30,
    });
  });

  it("names no profile for a foreman step that holds the slot between agents", () => {
    const step = { repo: "quarry", kind: "reviewing", card: 30, type: "script", name: "foreman.py", seconds: 157 };
    expect(
      read({ hold: ["review.lock"], running: [step], steps: [stepOf(step, "reviewing", "review.lock")] }).slots[2],
    ).toEqual({
      slot: "review",
      role: "review",
      state: "held",
      repo: "quarry",
      card: 30,
      step: "reviewing",
      profile: null,
      seconds: 157,
    });
  });

  it("fills the reviewer row, and no builder row, with a review in its preparing step", () => {
    const review = {
      repo: "collector",
      kind: "preparing",
      card: 231,
      type: "script",
      name: "foreman.py",
      seconds: 300,
    };
    const opening = {
      repo: "situation",
      kind: "opening the PR",
      card: 920,
      type: "script",
      name: "foreman.py",
      seconds: 20,
    };
    const crew = read({
      hold: ["build-1.lock", "review.lock"],
      running: [review, opening],
      steps: [stepOf(review, "preparing", "review.lock"), stepOf(opening, "opening the PR", "build-1.lock")],
    });
    expect(crew.slots).toEqual([
      {
        slot: "build-1",
        role: "build",
        state: "held",
        repo: "situation",
        card: 920,
        step: "opening the PR",
        profile: null,
        seconds: 20,
      },
      { slot: "build-2", role: "build", state: "free" },
      {
        slot: "review",
        role: "review",
        state: "held",
        repo: "collector",
        card: 231,
        step: "preparing",
        profile: null,
        seconds: 300,
      },
    ]);
  });

  it("fills the reviewer row with its own review while it verifies, with no build held", () => {
    const review = {
      repo: "collector",
      kind: "verifying",
      card: 231,
      type: "script",
      name: "foreman.py",
      seconds: 240,
    };
    const crew = read({
      hold: ["review.lock"],
      running: [review],
      steps: [stepOf(review, "verifying", "review.lock")],
    });
    expect(crew.slots[0]).toEqual({ slot: "build-1", role: "build", state: "free" });
    expect(crew.slots[2]).toEqual({
      slot: "review",
      role: "review",
      state: "held",
      repo: "collector",
      card: 231,
      step: "verifying",
      profile: null,
      seconds: 240,
    });
  });

  it("does not fill a held reviewer row with a merge of another card", () => {
    const merging = { repo: "pointy", kind: "merging", card: 59, type: "script", name: "foreman.py", seconds: 900 };
    const crew = read({
      hold: ["review.lock"],
      running: [merging, REVIEWER],
      steps: [stepOf(merging, "merging", "merge.lock"), stepOf(REVIEWER, "reviewing", "review.lock")],
    });
    expect(crew.slots[2]).toMatchObject({ slot: "review", repo: "collector", card: 55, profile: "collector-reviewer" });
  });

  it("does not try the merge lock or a base-gate lock as a position", () => {
    const crew = read({ hold: ["build-1.lock", "merge.lock", "base-gate-situation.lock"] });
    expect(crew.slots.map((s) => s.slot)).toEqual(["build-1", "build-2", "review"]);
  });

  it("says paused when the pause file is there", () => {
    expect(read({ paused: true }).paused).toBe(true);
  });

  it("is null on a machine with no foreman", () => {
    expect(read({ scratch: false })).toBeNull();
  });
});

describe("the foreman's slots from capacity.json (collector#56)", () => {
  type Stint = { role?: string; kind?: string; repo: string; card: number; done?: boolean; step?: string };
  const capacityRead = ({
    slots = [] as Stint[],
    capacityFile = true,
    running = [] as object[],
    slotsJson = null as Record<string, { role: string; repo: string; number: number }> | null,
  } = {}) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "collector-capacity-"));
    const foreman = path.join(dir, "foreman");
    fs.mkdirSync(foreman);
    const code = [
      "import json, os, subprocess, sys, time",
      `sys.path.insert(0, ${JSON.stringify(process.cwd())})`,
      "import collect",
      "procs = []",
      "def live():",
      '    p = subprocess.Popen([sys.executable, "-c", "import time; time.sleep(30)"])',
      "    procs.append(p)",
      "    return p.pid",
      `foreman = ${JSON.stringify(foreman)}`,
      `slots = json.loads(${JSON.stringify(JSON.stringify(slots))})`,
      `running = json.loads(${JSON.stringify(JSON.stringify(running))})`,
      `old = json.loads(${JSON.stringify(JSON.stringify(slotsJson))})`,
      `capacity = ${capacityFile ? "True" : "False"}`,
      "table, steps = [], []",
      "for slot in slots:",
      "    pid = live()",
      '    table.append({"ticket": "t-%d" % pid, "kind": slot.get("kind") or slot.get("role"), "scope": "",',
      '                  "repo": slot["repo"], "number": slot["card"], "role": slot.get("role") or slot.get("kind"),',
      '                  "pid": pid, "owner": "%d-1" % pid, "since": 1, "state": "running",',
      '                  "done": bool(slot.get("done"))})',
      '    if slot.get("step"):',
      '        steps.append({"pid": pid, "repo": slot["repo"], "card": slot["card"], "step": slot["step"],',
      '                      "since": time.time() - 600})',
      "if capacity:",
      '    with open(os.path.join(foreman, "capacity.json"), "w") as f:',
      '        json.dump({"slots": table, "free": {"build": 0, "review": 1, "gate": 1}}, f)',
      "if old is not None:",
      "    stints = {}",
      "    for entry in old.values():",
      "        stints[str(live())] = entry",
      '    with open(os.path.join(foreman, "slots.json"), "w") as f: json.dump({"stints": stints}, f)',
      `print(json.dumps(collect.crew_read(running, steps=steps, scratch=foreman, pause_file=${JSON.stringify(
        path.join(dir, "pause"),
      )}, gh_file=${JSON.stringify(path.join(dir, "gh.json"))}, waiting_file=${JSON.stringify(path.join(dir, "waiting.json"))})))`,
      "[p.kill() for p in procs]",
    ].join("\n");
    return JSON.parse(execFileSync(PYTHON, ["-S", "-c", code], { encoding: "utf8" })) as Crew;
  };

  it("reads a running build and review from capacity.json, with their repo and card", () => {
    const crew = capacityRead({
      slots: [
        { role: "build", repo: "situation", card: 920 },
        { role: "review", repo: "collector", card: 55 },
      ],
    });
    expect(crew.slots).toEqual([
      { slot: "build-1", role: "build", state: "held", repo: "situation", card: 920 },
      { slot: "build-2", role: "build", state: "free" },
      { slot: "review", role: "review", state: "held", repo: "collector", card: 55 },
    ]);
  });

  it("holds no slot for a stint the foreman marks done", () => {
    const crew = capacityRead({ slots: [{ role: "build", repo: "agent-stack", card: 1214, done: true }] });
    expect(crew.slots.map((s) => s.state)).toEqual(["free", "free", "free"]);
  });

  it("carries the step and the time the build has run, from the row and the build's step file", () => {
    const builder = { ...BUILDER, kind: "building" };
    const [slot] = capacityRead({
      slots: [{ role: "build", repo: "situation", card: 920, step: "building" }],
      running: [builder],
    }).slots;
    expect(slot).toEqual({
      slot: "build-1",
      role: "build",
      state: "held",
      repo: "situation",
      card: 920,
      step: "building",
      profile: "situation-builder",
      seconds: 2040,
    });
  });

  it("still reads an old foreman's slots.json when there is no capacity.json", () => {
    const crew = capacityRead({
      capacityFile: false,
      slotsJson: { "build-1.lock": { role: "build", repo: "quarry", number: 30 } },
    });
    expect(crew.slots[0]).toEqual({ slot: "build-1", role: "build", state: "held", repo: "quarry", card: 30 });
  });

  it("ignores a leftover slots.json once capacity.json holds the slot table", () => {
    const crew = capacityRead({ slotsJson: { "build-1.lock": { role: "build", repo: "quarry", number: 30 } } });
    expect(crew.slots.map((s) => s.state)).toEqual(["free", "free", "free"]);
  });
});

describe("why a run left its profile's default model, from the run's own log (collector-private#604)", () => {
  const profiled = () => {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), "collector-hermes-"));
    fs.mkdirSync(path.join(home, "profiles", "collector-private-builder"), { recursive: true });
    fs.writeFileSync(
      path.join(home, "profiles", "collector-private-builder", "config.yaml"),
      "model:\n  default: deepseek/deepseek-v4.1-flash\n  provider: nous\n",
    );
    return home;
  };
  const hermes = profiled();
  const LOG = "build-collector-private-604-20261213-091401.log";
  const HEAD = "# 2026-12-13 09:14:01 collector-private-builder in /home/user/code/collector/.worktrees/build-604\n";
  const AT = Math.floor(Date.parse("2026-12-13T09:14:01") / 1000);
  const built = { ...BUILDER, repo: "collector-private", card: 604, name: "collector-private-builder" };
  const slot = (model: string, lines: string[] | null): ModelFallback | undefined =>
    read({
      hold: ["build-1.lock"],
      running: [{ ...built, model, provider: model.startsWith("kimi") ? "kimi-coding" : "anthropic" }],
      steps: [stepOf(built, "building", "build-1.lock")],
      hermes,
      logs: lines ? { [LOG]: [HEAD, ...lines].join("\n") } : {},
    }).slots[0].modelFallback;
  const login = "⚠️  Primary auth failed — switching to fallback: kimi-coding / kimi-k3";
  const weekly =
    "Provider said: HTTP 429: You've reached your weekly (7-day) usage limit. Your quota will reset when the current 7-day window ends.";
  const kimiFailed = "Kimi / Kimi Coding Plan rate-limited every one of 3 attempts — it looks temporarily unavailable.";

  it("names a refused login, with the minute the run started", () => {
    expect(slot("kimi-k3", [login, "builder output"])).toEqual({
      default: "deepseek/deepseek-v4.1-flash",
      log: expect.stringContaining(LOG),
      steps: [{ from: "deepseek/deepseek-v4.1-flash", to: "kimi-k3", cause: "login", at: AT }],
    });
  });

  it("names each switch of the chain: the login refused, then the weekly usage limit that moved the run on", () => {
    expect(slot("claude-opus-5-5", [login, kimiFailed, "", weekly])?.steps).toEqual([
      { from: "deepseek/deepseek-v4.1-flash", to: "kimi-k3", cause: "login", at: AT },
      { from: "kimi-k3", to: "claude-opus-5-5", cause: "weekly" },
    ]);
  });

  const quota = "⚠️  Primary provider quota exhausted — switching to fallback: kimi-coding / kimi-k3";

  it("names a quota line alone as a usage limit", () => {
    expect(slot("kimi-k3", [quota, "builder output"])?.steps).toEqual([
      { from: "deepseek/deepseek-v4.1-flash", to: "kimi-k3", cause: "limit", at: AT },
    ]);
  });

  it("lets the provider's next line name the window a quota line leaves open", () => {
    expect(slot("kimi-k3", [quota, weekly, "builder output"])?.steps).toEqual([
      { from: "deepseek/deepseek-v4.1-flash", to: "kimi-k3", cause: "weekly", at: AT },
    ]);
  });

  it.each([
    ["timeout", { cause: "error", detail: "timeout" }],
    ["rate limit", { cause: "rate" }],
    ["billing", { cause: "credits" }],
    ["auth", { cause: "login" }],
  ])("reads the cause of a mid-run switch the run log records: %s (the owner, 2026-12-23)", (said, words) => {
    const line = `Model fallback: deepseek/deepseek-v4.1-flash failed (${said}) — switching to fallback: kimi-coding / kimi-k3`;
    const output = Array.from({ length: 6 }, () => "builder output");
    expect(slot("kimi-k3", [...output, line])?.steps).toEqual([
      { from: "deepseek/deepseek-v4.1-flash", to: "kimi-k3", ...words },
    ]);
  });

  it("drops the foreman's reason once the run left the model the foreman chose (the owner, 2026-12-23)", () => {
    const step = { ...stepOf(built, "building", "build-1.lock"), model: "claude-opus-5-6", modelReason: "sent back" };
    const on = (model: string) =>
      read({
        hold: ["build-1.lock"],
        running: [{ ...built, model, provider: "x" }],
        steps: [step],
        hermes,
        logs: {
          [LOG]: `${HEAD}Model fallback: claude-opus-5-6 failed (timeout) — switching to fallback: kimi / kimi-k3`,
        },
      }).slots[0];
    expect(on("claude-opus-5-6").modelReason).toBe("sent back");
    expect(on("kimi-k3").modelReason).toBeUndefined();
    expect(on("kimi-k3").modelFallback?.steps).toEqual([
      { from: "claude-opus-5-6", to: "kimi-k3", cause: "error", detail: "timeout", at: AT },
    ]);
  });

  it("counts no switch quoted inside other text, only the line Hermes writes itself", () => {
    const quoted = "- `vitest related` passes (`Primary auth failed — switching to fallback: kimi-coding / kimi-k3`)";
    expect(slot("claude-opus-5-5", [quoted, "RESULT: ready"])?.steps).toEqual([]);
  });

  it.each([
    [
      "a 5-hour usage limit",
      "Provider said: HTTP 429: You've reached your 5-hour usage limit. Your quota will reset when the current 5-hour window ends.",
      "daily",
    ],
    [
      "a rate limit",
      "Provider said: HTTP 429: This request would exceed your account's rate limit. Please try again later.",
      "rate",
    ],
    [
      "an empty balance",
      "Provider said: HTTP 404: Model 'deepseek/deepseek-v4.1-flash' requires available credits. Your account balance is too low to use paid models",
      "credits",
    ],
    [
      "a plan's usage limit paid by credits",
      "Provider said: HTTP 429: Token Plan usage limit reached: Upgrade your Token Plan or purchase Credits for more usage. (2056)",
      "credits",
    ],
    ["a usage limit it cannot place", "Provider said: HTTP 429: You have hit your usage limit for today.", "limit"],
  ])("reads %s as the cause", (_what: string, said: string, cause: string) => {
    expect(slot("claude-opus-5-5", [login, kimiFailed, said])?.steps[1]).toEqual({
      from: "kimi-k3",
      to: "claude-opus-5-5",
      cause,
    });
  });

  it("keeps the provider's own error line when no cause it knows matches", () => {
    expect(slot("claude-opus-5-5", [login, "Provider said: HTTP 500: the gateway fell over"])?.steps[1]).toEqual({
      from: "kimi-k3",
      to: "claude-opus-5-5",
      cause: "error",
      detail: "HTTP 500: the gateway fell over",
    });
  });

  it("cuts a provider line longer than a tooltip needs at 200 characters", () => {
    const long = `Provider said: HTTP 500: ${"x".repeat(400)}`;
    const step = slot("claude-opus-5-5", [login, long])?.steps[1];
    expect(step?.cause).toBe("error");
    expect(step?.detail).toHaveLength(200);
    expect(step?.detail).toBe(long.slice("Provider said: ".length, "Provider said: ".length + 200));
  });

  it("sends no cause, and names the log it read, when the log has none", () => {
    expect(slot("claude-opus-5-5", ["builder output", "RESULT: ready"])).toEqual({
      default: "deepseek/deepseek-v4.1-flash",
      log: expect.stringContaining(LOG),
      steps: [],
    });
  });

  it("names no log when this machine wrote none for the card", () => {
    expect(slot("claude-opus-5-5", null)).toEqual({
      default: "deepseek/deepseek-v4.1-flash",
      log: null,
      steps: [],
    });
  });

  it("says nothing about a fallback when the run is on its profile's default", () => {
    expect(slot("deepseek/deepseek-v4.1-flash", [login])).toBeUndefined();
  });

  it("reads the review's own log for a review slot", () => {
    const review = { ...built, kind: "review", card: 604 };
    const crew = read({
      hold: ["review.lock"],
      running: [{ ...review, model: "kimi-k3", provider: "kimi-coding" }],
      steps: [stepOf(review, "reviewing", "review.lock")],
      hermes,
      logs: { "review-collector-private-604-20261213-091401.log": [HEAD, login].join("\n") },
    });
    expect(crew.slots[2].modelFallback?.steps).toEqual([
      { from: "deepseek/deepseek-v4.1-flash", to: "kimi-k3", cause: "login", at: AT },
    ]);
  });
});

describe("a held slot carries the foreman's step (collector#310)", () => {
  it("passes the step name through from the step file", () => {
    const slot = read({
      hold: ["build-1.lock"],
      running: [],
      steps: [stepOf(BUILDER, "verifying", "build-1.lock")],
    }).slots[0];
    expect(slot.step).toBe("verifying");
    expect(slot.repo).toBe(BUILDER.repo);
  });

  it("gives a null step when the step file has none", () => {
    const slot = read({
      hold: ["build-1.lock"],
      running: [],
      steps: [stepOf(BUILDER, "", "build-1.lock")],
    }).slots[0];
    expect(slot.step).toBeNull();
  });
});

describe("how far the check running now is, in collect.py's read (collector#567)", () => {
  const step = (parts: unknown) => ({
    ...stepOf(BUILDER, "verifying", "gate"),
    doing: "unit tests",
    checks: ["typechecking", "unit tests", "building"],
    at: 1,
    ...(parts === undefined ? {} : { parts }),
  });
  const gate = (parts: unknown) =>
    read({ gates: [{ repo: BUILDER.repo, card: BUILDER.card, step: step(parts) }], running: [BUILDER] }).gates?.[0];

  it("carries the running check's parts done of its total", () => {
    expect(gate({ done: 40, total: 100 })?.parts).toEqual({ done: 40, total: 100 });
    expect(gate({ done: 0, total: 4 })?.parts).toEqual({ done: 0, total: 4 });
  });

  it("drops a count it cannot draw: no field, no whole numbers, out of range, no parts", () => {
    expect(gate(undefined)?.parts).toBeUndefined();
    expect(gate({ done: 1.5, total: 10 })?.parts).toBeUndefined();
    expect(gate({ done: true, total: 10 })?.parts).toBeUndefined();
    expect(gate({ done: 4, total: 0 })?.parts).toBeUndefined();
    expect(gate({ done: 11, total: 10 })?.parts).toBeUndefined();
    expect(gate({ done: -1, total: 10 })?.parts).toBeUndefined();
    expect(gate("40")?.parts).toBeUndefined();
  });
});

describe("the waiting crew's step file in collect.py's read (collector#568)", () => {
  const ref = "collector#568";
  const step = {
    repo: "collector",
    card: 568,
    step: "triaging",
    doing: ref,
    checks: ["collector#566", "collector#567", ref],
    at: 2,
    since: 1_000,
    stepSince: 1_200,
    pid: process.pid,
  };

  it("carries the card it checks now, with the batch and the card's place in it", () => {
    const { waiting } = read({ waiting: step });
    expect(waiting).toEqual({
      repo: "collector",
      card: 568,
      step: "triaging",
      doing: ref,
      checks: ["collector#566", "collector#567", ref],
      at: 2,
      since: 1_000,
      stepSince: 1_200,
    });
  });

  const hermesWith = (sessions: [string, string, number, number | null][], used: [string, string, string][] = []) => {
    const hermes = fs.mkdtempSync(path.join(os.tmpdir(), "collector-waiter-"));
    const home = path.join(hermes, "profiles", "waiter");
    fs.mkdirSync(home, { recursive: true });
    fs.writeFileSync(
      path.join(home, "config.yaml"),
      "model:\n  default: deepseek/deepseek-v4.1-flash\n  provider: nous\n",
    );
    const code = [
      "import json, sqlite3, sys",
      "con = sqlite3.connect(sys.argv[1])",
      "con.execute('CREATE TABLE sessions (id, model, billing_provider, started_at, ended_at)')",
      "con.execute('CREATE TABLE session_model_usage (session_id, task, model, billing_provider, last_seen)')",
      "con.executemany(\"INSERT INTO sessions VALUES (?, ?, 'nous', ?, ?)\", json.loads(sys.argv[2]))",
      "con.executemany(\"INSERT INTO session_model_usage VALUES (?, '', ?, ?, 1)\", json.loads(sys.argv[3]))",
      "con.commit()",
    ].join("\n");
    execFileSync(PYTHON, [
      "-S",
      "-c",
      code,
      path.join(home, "state.db"),
      JSON.stringify(sessions),
      JSON.stringify(used),
    ]);
    return hermes;
  };
  const DEEPSEEK = "deepseek/deepseek-v4.1-flash";

  it("carries the model the card's open session is on", () => {
    const hermes = hermesWith([["s1", DEEPSEEK, 1_201, null]]);
    expect(read({ waiting: step, hermes, profile: "waiter" }).waiting).toMatchObject({
      model: DEEPSEEK,
      provider: "nous",
      modelReason: "profile default",
    });
  });

  it("names the model a fallback moved the session to, not the profile's default", () => {
    const hermes = hermesWith([["s1", DEEPSEEK, 1_201, null]], [["s1", "kimi-k3", "kimi-coding"]]);
    const { waiting } = read({ waiting: step, hermes, profile: "waiter" });
    expect(waiting).toMatchObject({ model: "kimi-k3", provider: "kimi-coding" });
    expect(waiting?.modelReason).toContain(`switched from its default, ${DEEPSEEK}`);
  });

  it("names no model between cards, nor from a session a crash left open before this card", () => {
    const hermes = hermesWith([
      ["crashed", DEEPSEEK, 900, null],
      ["done", DEEPSEEK, 1_201, 1_300],
    ]);
    expect(read({ waiting: step, hermes, profile: "waiter" }).waiting?.model).toBeUndefined();
  });

  it("reads nothing from a file a run left behind, whose process is gone", () => {
    const gone = Number(
      execFileSync(PYTHON, ["-S", "-c", "import os; print(os.getpid())"], { encoding: "utf8" }).trim(),
    );
    expect(read({ waiting: { ...step, pid: gone } }).waiting).toBeUndefined();
  });

  it("reads nothing from a machine with no step file", () => {
    expect(read().waiting).toBeUndefined();
  });

  it("reads nothing from a file whose pid cannot be a process, and never fails the machine's read", () => {
    expect(read({ waiting: { ...step, pid: 10 ** 19 } }).waiting).toBeUndefined();
  });

  it("reads nothing from a file that names no card or no batch", () => {
    expect(read({ waiting: { ...step, doing: "" } }).waiting).toBeUndefined();
    expect(read({ waiting: { ...step, checks: [] } }).waiting).toBeUndefined();
  });
});

describe("collect.py's read of the gh wrapper's pause", () => {
  const readPause = (state: object | null, now: number) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "collector-gh-"));
    const file = path.join(dir, "gh-backoff.json");
    if (state) fs.writeFileSync(file, JSON.stringify(state));
    const code = [
      "import json, sys",
      `sys.path.insert(0, ${JSON.stringify(process.cwd())})`,
      "import collect",
      `print(json.dumps(collect.gh_pause(${JSON.stringify(file)}, ${now})))`,
    ].join("\n");
    return JSON.parse(execFileSync(PYTHON, ["-S", "-c", code], { encoding: "utf8" }));
  };

  it("lists each kind of call that is paused now, with why and until when", () => {
    expect(
      readPause({ rest: { until: 2000, wait: 900, why: "secondary" }, graphql: { until: 500, why: "primary" } }, 1000),
    ).toEqual([{ kind: "rest", why: "secondary", until: 2000 }]);
  });

  it("reads no pause when the file is missing or broken", () => {
    expect(readPause(null, 1000)).toEqual([]);
  });
});

describe("the foreman's newest line, read from foreman.log (the owner, 2026-12-16)", () => {
  it("carries the newest line that says what the pass did, and when the log was written", () => {
    const log = [
      "=== tick 2026-12-16 16:57:29 ===",
      "nothing to review or build",
      "build situation#1448 (default model) log /x/build.log",
      "",
    ].join("\n");
    const crew = read({ logs: { "foreman.log": log } });
    expect(crew.foreman?.doing).toBe("build situation#1448 (default model) log /x/build.log");
    expect(typeof crew.foreman?.at).toBe("number");
  });

  it("skips the traceback lines a crashed pass leaves", () => {
    const log = ["nothing to review or build", "Traceback (most recent call last):", '  File "x.py", line 1', ""].join(
      "\n",
    );
    expect(read({ logs: { "foreman.log": log } }).foreman?.doing).toBe("nothing to review or build");
  });

  it("skips the setup lines every pass writes, which say nothing about the work", () => {
    const log = [
      "nothing to review or build",
      'herdr unavailable (herdr workspace list: {"error":"server_not_running"})',
      "cannot register the gbrain MCP server in /home/user/.hermes/profiles/x: GBRAIN_MCP_URL is unset",
      "cannot install the Claude Code skills: no skills folder",
      "",
    ].join("\n");
    expect(read({ logs: { "foreman.log": log } }).foreman?.doing).toBe("nothing to review or build");
  });

  it("skips a sweep line that left a card alone, since the foreman did nothing to it", () => {
    const log = [
      "nothing to review or build",
      "sweep situation#1449: agent-in-progress, held by buildbox on a live store lease; left alone",
      "",
    ].join("\n");
    expect(read({ logs: { "foreman.log": log } }).foreman?.doing).toBe("nothing to review or build");
  });

  it("carries when the foreman last finished a pass, from the files every pass rewrites", () => {
    const log = "nothing to review or build\n";
    expect(read({ logs: { "foreman.log": log } }).foreman?.beat).toBeUndefined();
    const beat = read({ logs: { "foreman.log": log, "split-asks.json": "{}" } }).foreman?.beat;
    expect(Math.abs(Date.now() / 1000 - Number(beat))).toBeLessThan(60);
  });

  it("carries no foreman line when the log does not exist", () => {
    expect(read().foreman).toBeUndefined();
  });

  it("skips a gate's own check lines, which belong to the gate row", () => {
    const log = [
      "nothing to review or build",
      "gate widget#788: checks in . @ 1006370",
      "gate widget#788: verify landing @ 1006370",
      "gate widget#788: verify landing failed, retrying once",
      "",
    ].join("\n");
    expect(read({ logs: { "foreman.log": log } }).foreman?.doing).toBe("nothing to review or build");
  });

  it("words the line that starts a gate as starting the gate on the card", () => {
    const log = ["no free build slot", "gate widget#788: checks in . @ 1006370", ""].join("\n");
    expect(read({ logs: { "foreman.log": log } }).foreman?.doing).toBe("starting the gate on widget#788");
  });
});
