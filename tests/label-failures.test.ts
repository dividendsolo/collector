import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { clockTime } from "@/lib/clock";
import { priorityRows } from "@/lib/priority";
import {
  canRetry,
  labelFailurePrompt,
  labelFailureRows,
  retryAction,
  retryLabels,
  startCrew,
  startCrewRemote,
} from "@/lib/server/label-failures";
import { warnings } from "@/lib/server/warnings";

const base = { github: {}, cfg: {}, services: [], domains: [], ticketsError: null, x: null, ai: [] } as any;
const AT = new Date(2026, 11, 23, 17, 9, 48).getTime() / 1000;
const ERROR = "status: card store at http://buildbox:4100 is not answering (timed out): no card can be read";
const fail = (number: number, over = {}) => ({
  repo: "beacon",
  number,
  label: "being-checked",
  action: "add" as const,
  error: ERROR,
  at: AT,
  file: `beacon-${number}.json`,
  ...over,
});
const mac = (label_failures: object[]) => ({ name: "workmac", local: true, read_at: 1, label_failures });
const rowsOf = (machines: object[]) =>
  warnings({ ...base, machines }).filter((r) => /^(Couldn't|Waiting crew)/.test(r.text));

describe("a card label that did not save", () => {
  it("names the card, the machine it could not reach and when", () => {
    const [row] = rowsOf([mac([fail(55)])]);
    expect(row.text).toMatch(/^Couldn't label beacon#55: buildbox was unreachable at 5:09\sPM$/);
    expect(row).toMatchObject({
      level: "error",
      since: AT,
      act: { icon: "retry", label: "Retry saving the label on 1 card", post: "/api/label-retry" },
    });
  });

  it("is one row for every card one cause stopped, and says the machine is down when it is down now", () => {
    const down = { name: "buildbox", local: false, error: "timed out", read_at: null, stale: true };
    const rows = rowsOf([mac([fail(55), fail(56)]), down]);
    expect(rows.map((r) => r.text)).toEqual(["Couldn't label 2 cards (beacon#55, beacon#56): buildbox is down"]);
  });

  it("shows the real error when the store refused the label", () => {
    const [row] = rowsOf([mac([fail(55, { error: "status: card store answered 400: too long" })])]);
    expect(row.text).toContain("card store answered 400: too long");
  });

  it("says a check failed, apart from the labels, when the job could not check the card", () => {
    const rows = rowsOf([mac([fail(55, { action: "check", error: "no credits left" }), fail(56)])]);
    expect(rows.map((r) => r.text.split(":")[0])).toEqual([
      "Waiting crew couldn't check beacon#55",
      "Couldn't label beacon#56",
    ]);
    expect(rows[0].text).toContain("no credits left");
  });

  it("is one row that says the Hermes usage ran out and when it is back, with the real error and the cards in the hover", () => {
    const said =
      "Your included Hermes usage for today is used up and your credits can't cover this request. It resets at Dec 24, 4:08 PM UTC. Add credits to keep going now.";
    const over = { action: "check", error: said };
    const machines = [mac([fail(55, over), fail(56, { ...over, at: AT + 60 })])] as any;
    const reset = Date.parse("2026-12-24T16:08:00Z");
    const back = clockTime(new Date(reset));
    const rows = labelFailureRows(machines, reset - 1);
    expect(rows.map((r) => r.text)).toEqual([
      `Waiting crew stopped: Hermes usage ran out, back at ${back}. 2 cards not checked`,
    ]);
    expect(labelFailureRows(machines, reset + 1)[0].text).toContain(`ran out, reset at ${back}.`);
    expect(labelFailureRows(machines, reset - 1, true)[0].text).toBe(
      "Waiting crew stopped: Hermes usage ran out. It is back, press Retry. 2 cards not checked",
    );
    expect(labelFailureRows([{ ...machines[0], local: false }], reset - 1, true)[0].text).not.toContain("Retry");
    expect(rows[0].tip).toEqual({ title: rows[0].text, text: said, facts: [["Cards", "beacon#55, beacon#56"]] });
  });

  it("finds the reset in the next year when the usage ran out on New Year's Eve", () => {
    const at = Date.parse("2026-12-31T20:00:00Z") / 1000;
    const error = "Your included Hermes usage for today is used up. It resets at Jan 1, 4:08 PM UTC.";
    const [row] = labelFailureRows([mac([fail(55, { action: "check", error, at })])] as any, at * 1000);
    expect(row.text).toContain(`back at ${clockTime(new Date("2027-01-01T16:08:00Z"))}`);
  });

  it("offers Retry on a remote machine too, pointing at that machine, and no button on a phone", () => {
    const [far] = rowsOf([{ ...mac([fail(55)]), name: "ezio", local: false }]);
    expect(far.act).toMatchObject({
      kind: "post",
      icon: "retry",
      post: "/api/label-retry?machine=ezio",
    });
    const list = rowsOf([mac([fail(55)])]);
    expect(priorityRows({ warnings: list, mac: true }).live[0]).toMatchObject({
      action: { icon: "retry" },
    });
    const [phone] = priorityRows({ warnings: list, mac: false }).live;
    expect(phone.action).toBeUndefined();
  });

  it("has one button: Retry when nothing is broken in our code, the wrench when something is", () => {
    const broken = fail(57, { action: "check", error: "HTTP 500: upstream" });
    const rows = rowsOf([mac([fail(55), fail(56, { error: "HTTP 429: rate limit exceeded" }), broken])]);
    expect(rows.map((r) => r.act?.kind)).toEqual(["post", "post", "debug"]);
    expect(rows[0].act).toMatchObject({ label: "Retry saving the label on 2 cards" });
    expect(canRetry(broken as any)).toBe(false);
  });

  it("is one row with Retry for every check a Hermes restart stopped", () => {
    const states = ["runtime_draining", "Gateway starting: deadline", "Gateway draining: not_ready"];
    const failures = states.map((state, i) =>
      fail(55 + i, {
        action: "check",
        error: `Hermes couldn't start the model connection: ${state}. Your message was not sent. Run \`hermes doctor\` to check the setup.`,
      }),
    );
    const rows = rowsOf([{ ...mac(failures), name: "ezio", local: false }]);
    expect(rows.map((r) => r.text)).toEqual([
      "Waiting crew couldn't check 3 cards (beacon#55, beacon#56, beacon#57): Hermes was restarting",
    ]);
    expect(rows[0].act).toMatchObject({
      kind: "post",
      label: "Retry the waiting crew's check of 3 cards",
      post: "/api/label-retry?machine=ezio",
    });
  });

  it("says in the Retry hover what one click tries again, for every failure it covers", () => {
    const check = { action: "check" as const };
    expect(retryAction([fail(1, check), fail(2, check)] as any)).toMatchObject({
      label: "Retry the waiting crew's check of 2 cards",
      tip: "The crew checks them again right away.",
    });
    expect(retryAction([fail(1, check), fail(2)] as any)).toMatchObject({
      label: "Retry the waiting crew's check of 1 card and saving the label on 1 card",
    });
    expect(retryAction([fail(1)] as any)).not.toHaveProperty("tip");
  });

  it("gives the session every card and its error", () => {
    const prompt = labelFailurePrompt("workmac", [fail(55)]);
    expect(prompt).toContain("beacon#55");
    expect(prompt).toContain(ERROR);
  });
});

describe("Retry", () => {
  const noStart = async () => {
    throw new Error("nothing starts");
  };
  const folder = () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "collector-labels-"));
    fs.writeFileSync(path.join(dir, "beacon-55.json"), "{}");
    return dir;
  };

  it("proves the label saves, frees the card and drops the failure", async () => {
    const dir = folder();
    const calls: string[][] = [];
    const run = async (cmd: string[]) => {
      calls.push(cmd.slice(1));
      return { ok: true, stdout: "", error: null };
    };
    expect(await retryLabels([fail(55)], noStart, run as any, dir)).toEqual({ ok: true });
    expect(calls).toEqual([
      ["label", "beacon#55", "--add", "being-checked"],
      ["label", "beacon#55", "--remove", "being-checked"],
    ]);
    expect(fs.readdirSync(dir)).toEqual([]);
  });

  it("drops the failure of a check, then starts the crew, so the run it starts takes the card", async () => {
    const dir = folder();
    const run = async () => {
      throw new Error("no command runs");
    };
    const seen: string[][] = [];
    const start = async () => {
      seen.push(fs.readdirSync(dir));
      return { ok: true as const };
    };
    const check = fail(55, { action: "check" as const }) as any;
    expect(await retryLabels([check], start, run as any, dir)).toEqual({ ok: true });
    expect(seen).toEqual([[]]);
  });

  it("puts the failure back and says why when the crew does not start", async () => {
    const dir = folder();
    const start = async () => ({ ok: false as const, why: "the waiting crew did not start: x" });
    const check = fail(55, { action: "check" as const }) as any;
    expect(await retryLabels([check], start, noStart as any, dir)).toEqual(await start());
    expect(fs.readFileSync(path.join(dir, "beacon-55.json"), "utf8")).toBe("{}");
  });

  it("starts the waiting crew's launchd job once, and leaves one that is running alone", async () => {
    const jobs = [
      { id: "x", name: "waiter", scheduler: "cron" },
      { id: "com.example.waiter", name: "waiter", scheduler: "launchd" },
    ] as any;
    const calls: string[][] = [];
    const run = (error: string | null) =>
      (async (cmd: string[]) => {
        calls.push(cmd);
        return { ok: !error, stdout: "", error };
      }) as any;
    expect(await startCrew(jobs, "waiter", run(null), async () => "42", 501)).toEqual({ ok: true });
    expect(calls).toEqual([]);
    expect(await startCrew(jobs, "waiter", run(null), async () => "", 501)).toEqual({ ok: true });
    expect(calls).toEqual([["/bin/launchctl", "kickstart", "gui/501/com.example.waiter"]]);
    expect(await startCrew(jobs, "waiter", run("no"), async () => "", 501)).toEqual({
      ok: false,
      why: "the waiting crew did not start: no",
    });
    expect(await startCrew(jobs, null, run(null), async () => "", 501)).toMatchObject({ ok: false });
  });

  it("starts the waiting crew's systemd service over ssh on a remote machine", async () => {
    const calls: string[][] = [];
    const run = (error: string | null) =>
      (async (cmd: string[]) => {
        calls.push(cmd);
        return { ok: !error, stdout: "", error };
      }) as any;
    expect(await startCrewRemote("ezio", "waiting-crew", run(null))).toEqual({ ok: true });
    expect(calls).toHaveLength(1);
    expect(calls[0]).toContain("ezio");
    expect(calls[0].slice(-4)).toEqual(["systemctl", "--user", "start", "waiting-crew.service"]);
    expect(await startCrewRemote("ezio", "waiting-crew", run("no route to host"))).toEqual({
      ok: false,
      why: "the waiting crew did not start: no route to host",
    });
    expect(await startCrewRemote("", "waiting-crew", run(null))).toMatchObject({ ok: false });
    expect(await startCrewRemote("ezio", null, run(null))).toMatchObject({ ok: false });
    expect(await startCrewRemote("ezio", "bad name", run(null))).toMatchObject({ ok: false });
  });

  it("reads and removes a remote check's failures over ssh, then starts its crew", async () => {
    const calls: { cmd: string[]; opts?: any }[] = [];
    const run = async (cmd: string[], opts?: any) => {
      calls.push({ cmd, opts });
      if (cmd.includes("cat")) return { ok: true, stdout: "{}", error: null };
      return { ok: true, stdout: "", error: null };
    };
    let started = 0;
    const start = async () => {
      started++;
      return { ok: true as const };
    };
    const check = fail(55, { action: "check" as const }) as any;
    expect(await retryLabels([check], start, run as any, undefined as any, "ezio")).toEqual({ ok: true });
    expect(started).toBe(1);
    expect(calls.map((c) => c.cmd)).toHaveLength(2);
    for (const c of calls) {
      expect(c.cmd).toContain("ezio");
      expect(c.cmd.join(" ")).toContain("beacon-55.json");
    }
    expect(calls[0].cmd.slice(-2)).toEqual(["cat", `"$HOME/.hermes/label-failures/"'beacon-55.json'`]);
    expect(calls[1].cmd.slice(-3)).toEqual(["rm", "-f", `"$HOME/.hermes/label-failures/"'beacon-55.json'`]);
  });

  it("keeps the failure files when the remote host does not answer", async () => {
    const calls: string[][] = [];
    const run = async (cmd: string[]) => {
      calls.push(cmd);
      return { ok: false, stdout: "", error: "ssh: connect to host ezio: No route to host" };
    };
    let started = 0;
    const start = async () => {
      started++;
      return { ok: true as const };
    };
    const check = fail(55, { action: "check" as const }) as any;
    expect(await retryLabels([check], start, run as any, undefined as any, "ezio")).toEqual({
      ok: false,
      why: "ezio did not answer: ssh: connect to host ezio: No route to host",
    });
    expect(started).toBe(0);
    expect(calls).toHaveLength(1);
    expect(calls[0].slice(-2)[0]).toBe("cat");
  });

  it("puts a remote failure file back over ssh when its crew does not start", async () => {
    const calls: { cmd: string[]; opts?: any }[] = [];
    const run = async (cmd: string[], opts?: any) => {
      calls.push({ cmd, opts });
      if (cmd.slice(-2)[0] === "cat") return { ok: true, stdout: '{"x":1}', error: null };
      return { ok: true, stdout: "", error: null };
    };
    const start = async () => ({ ok: false as const, why: "the waiting crew did not start: no" });
    const check = fail(55, { action: "check" as const }) as any;
    expect(await retryLabels([check], start, run as any, undefined as any, "ezio")).toEqual({
      ok: false,
      why: "the waiting crew did not start: no",
    });
    const restore = calls.find((c) => c.opts?.input === '{"x":1}');
    expect(restore).toBeTruthy();
    expect(restore?.cmd).toContain("ezio");
    expect(restore?.cmd.slice(-1)[0]).toContain("cat > ");
  });

  it("tries once, keeps the failure and says why when the label still does not save", async () => {
    const dir = folder();
    let calls = 0;
    const run = async () => {
      calls++;
      return { ok: false, stdout: "", error: "still down" };
    };
    expect(await retryLabels([fail(55)], noStart, run as any, dir)).toEqual({
      ok: false,
      why: "beacon#55: still down",
    });
    expect(calls).toBe(1);
    expect(fs.readdirSync(dir)).toEqual(["beacon-55.json"]);
  });
});

describe("collect.py", () => {
  it("reads one row per failure file and skips a file that does not parse", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "collector-labels-"));
    const { file, ...row } = fail(55);
    fs.writeFileSync(path.join(dir, file), JSON.stringify({ ...row, by: "crew" }));
    fs.writeFileSync(path.join(dir, "broken.json"), "{");
    fs.writeFileSync(path.join(dir, "beacon-56.json"), JSON.stringify({ ...fail(56), action: "check" }));
    const code = `import json,sys; sys.path.insert(0, ${JSON.stringify(process.cwd())}); import collect; print(json.dumps(collect.label_failures(${JSON.stringify(dir)})))`;
    expect(JSON.parse(execFileSync("python3", ["-S", "-c", code], { encoding: "utf8" }))).toEqual([
      fail(55),
      fail(56, { action: "check" }),
    ]);
  });
});

describe("a row's buttons", () => {
  const css = (file: string) => fs.readFileSync(path.join(process.cwd(), "app", file), "utf8");
  it("center their icon and are all one height", () => {
    expect(css("globals.css")).toMatch(/\.btn\.icon-btn \.i \{[^}]*margin: 0;/);
    expect(css("panels/priority-tasks.css")).toMatch(
      /\.alert \.act \.priority-tasks-btn:not\(\.icon-btn\) \{[^}]*height: 24px;/,
    );
    expect(css("panels/priority-tasks.css")).toMatch(/\.alert \.act \{[^}]*margin-block: -2px;/);
  });
  it("let error and status text widen and wrap instead of sitting in a 24px column", () => {
    expect(css("panels/priority-tasks.css")).toMatch(
      /\.alert \.act:has\(\.why\),\s*\.alert \.act:has\(\.open-pane\) \{/,
    );
    expect(css("panels/priority-tasks.css")).toMatch(
      /\.alert \.act:has\(\.why\),\s*\.alert \.act:has\(\.open-pane\) \{[^}]*flex: 0 1 auto;[^}]*min-width: 0;[^}]*flex-wrap: wrap;/,
    );
    expect(css("panels/priority-tasks.css")).toMatch(
      /\.alert \.act \.priority-tasks-why \{[^}]*flex: 1 1 auto;[^}]*min-width: 0;[^}]*overflow-wrap: anywhere;/,
    );
    expect(css("panels/fixes.css")).toMatch(/\.alert \.act \.open-pane \{[^}]*min-width: 0;[^}]*white-space: normal;/);
    expect(css("panels/fixes.css")).toMatch(/\.alert \.act \.open-pane \.open-step \{[^}]*white-space: nowrap;/);
  });
});
