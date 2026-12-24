import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { clockTime } from "@/lib/clock";
import { priorityRows } from "@/lib/priority";
import { labelFailurePrompt, labelFailureRows, retryLabels } from "@/lib/server/label-failures";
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
    expect(row).toMatchObject({ level: "error", since: AT, act: { label: "Retry", post: "/api/label-retry" } });
    expect(row.more).toEqual({ kind: "debug", debug: { labels: { machine: "workmac" } } });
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
    expect(rows[0].tip).toEqual({ title: rows[0].text, text: said, facts: [["Cards", "beacon#55, beacon#56"]] });
  });

  it("finds the reset in the next year when the usage ran out on New Year's Eve", () => {
    const at = Date.parse("2026-12-31T20:00:00Z") / 1000;
    const error = "Your included Hermes usage for today is used up. It resets at Jan 1, 4:08 PM UTC.";
    const [row] = labelFailureRows([mac([fail(55, { action: "check", error, at })])] as any, at * 1000);
    expect(row.text).toContain(`back at ${clockTime(new Date("2027-01-01T16:08:00Z"))}`);
  });

  it("offers Retry only on the machine that holds the failure, and neither button on a phone", () => {
    const [far] = rowsOf([{ ...mac([fail(55)]), local: false }]);
    expect(far.act?.kind).toBe("debug");
    const list = rowsOf([mac([fail(55)])]);
    expect(priorityRows({ warnings: list, mac: true }).live[0]).toMatchObject({
      action: { label: "Retry" },
      more: { kind: "debug" },
    });
    const [phone] = priorityRows({ warnings: list, mac: false }).live;
    expect(phone.action).toBeUndefined();
    expect(phone.more).toBeUndefined();
  });

  it("gives the session every card and its error", () => {
    const prompt = labelFailurePrompt("workmac", [fail(55)]);
    expect(prompt).toContain("beacon#55");
    expect(prompt).toContain(ERROR);
  });
});

describe("Retry", () => {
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
    expect(await retryLabels([fail(55)], run as any, dir)).toEqual({ ok: true });
    expect(calls).toEqual([
      ["label", "beacon#55", "--add", "being-checked"],
      ["label", "beacon#55", "--remove", "being-checked"],
    ]);
    expect(fs.readdirSync(dir)).toEqual([]);
  });

  it("only drops the failure of a check, so the job's next run takes the card", async () => {
    const dir = folder();
    const run = async () => {
      throw new Error("no command runs");
    };
    expect(await retryLabels([fail(55, { action: "check" as const }) as any], run as any, dir)).toEqual({ ok: true });
    expect(fs.readdirSync(dir)).toEqual([]);
  });

  it("tries once, keeps the failure and says why when the label still does not save", async () => {
    const dir = folder();
    let calls = 0;
    const run = async () => {
      calls++;
      return { ok: false, stdout: "", error: "still down" };
    };
    expect(await retryLabels([fail(55)], run as any, dir)).toEqual({ ok: false, why: "beacon#55: still down" });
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
