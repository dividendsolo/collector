import { describe, expect, it } from "vitest";
import { type CrewMachine, crewChanges, crewRows } from "@/lib/crew";
import { type ReplayFrame, type ReplayRun, replayFrames } from "@/lib/crew-replay";
import { machine } from "./fixtures/machine-snapshot";

const at = (day: string, clock: string) => Math.floor(new Date(`${day}T${clock}`).getTime() / 1000);

const DAY = { from: at("2026-12-03", "00:00:00"), to: at("2026-12-04", "00:00:00") };

const run = (repo: string, card: number, role: ReplayRun["role"], start: number, ended: number): ReplayRun => ({
  role,
  repo,
  card,
  start,
  ended,
});

const slot = (frame: ReplayFrame, machine: string, name: string) =>
  frame.machines.find((m) => m.name === machine)?.crew.slots.find((s) => s.slot === name);

describe("a window of run logs becomes the frames the floor plays (collector#511)", () => {
  it("opens with the slots free and holds the card at its start, then frees it at its end", () => {
    const start = at("2026-12-03", "10:00:00");
    const ended = at("2026-12-03", "10:30:00");
    const { frames } = replayFrames(
      [{ name: "workmac", runs: [run("collector", 511, "build", start, ended)] }],
      DAY.from,
      DAY.to,
    );
    expect(frames.map((frame) => frame.at)).toEqual([DAY.from, start, ended]);
    expect(slot(frames[0], "workmac", "build-1")).toEqual({ slot: "build-1", role: "build", state: "free" });
    expect(slot(frames[1], "workmac", "build-1")).toEqual({
      slot: "build-1",
      role: "build",
      state: "held",
      repo: "collector",
      card: 511,
      seconds: 0,
    });
    expect(slot(frames[2], "workmac", "build-1")).toEqual({ slot: "build-1", role: "build", state: "free" });
  });

  it("replays through the live motions: the dot on a start, the exit on an end", () => {
    const start = at("2026-12-03", "10:00:00");
    const ended = at("2026-12-03", "10:30:00");
    const { frames } = replayFrames(
      [{ name: "workmac", runs: [run("situation", 920, "build", start, ended)] }],
      DAY.from,
      DAY.to,
    );
    const opened = crewChanges(frames[0].machines, frames[1].machines);
    expect(opened.handoffs).toEqual([
      {
        key: "workmac-build-1",
        machine: "workmac",
        slot: "build-1",
        card: { repo: "situation", number: 920 },
        previous: null,
      },
    ]);
    expect(opened.exits).toEqual([]);
    const closed = crewChanges(frames[1].machines, frames[2].machines);
    expect(closed.handoffs).toEqual([]);
    expect(closed.exits).toEqual([
      { key: "workmac-build-1", machine: "workmac", slot: "build-1", card: { repo: "situation", number: 920 } },
    ]);
  });

  it("holds a run that started before the window at its first frame, with no dot for it", () => {
    const start = at("2026-12-02", "23:40:00");
    const ended = at("2026-12-03", "00:20:00");
    const { frames } = replayFrames(
      [{ name: "workmac", runs: [run("collector", 7, "review", start, ended)] }],
      DAY.from,
      DAY.to,
    );
    expect(frames).toHaveLength(2);
    expect(slot(frames[0], "workmac", "review")).toMatchObject({ state: "held", card: 7, seconds: 20 * 60 });
    expect(slot(frames[1], "workmac", "review")).toMatchObject({ state: "free" });
  });

  it("gives each role its own slot and each machine its own floor", () => {
    const start = at("2026-12-03", "09:00:00");
    const { frames } = replayFrames(
      [
        { name: "workmac", runs: [run("collector", 1, "build", start, start + 600)] },
        { name: "buildbox", runs: [run("northwind", 9, "review", start, start + 600)] },
      ],
      DAY.from,
      DAY.to,
    );
    expect(frames[1].machines.map((m) => m.name)).toEqual(["workmac", "buildbox"]);
    expect(slot(frames[1], "workmac", "build-1")).toMatchObject({ state: "held", card: 1 });
    expect(slot(frames[1], "buildbox", "review")).toMatchObject({ state: "held", card: 9 });
    expect(slot(frames[1], "buildbox", "build-1")).toMatchObject({ state: "free" });
  });

  it("gives a second build the second slot, and names a third that found none", () => {
    const start = at("2026-12-03", "09:00:00");
    const runs = [
      run("a", 1, "build", start, start + 900),
      run("b", 2, "build", start + 60, start + 960),
      run("c", 3, "build", start + 120, start + 1020),
    ];
    const { frames, unplaced } = replayFrames([{ name: "workmac", runs }], DAY.from, DAY.to);
    expect(slot(frames[1], "workmac", "build-1")).toMatchObject({ state: "held", card: 1 });
    expect(slot(frames[2], "workmac", "build-2")).toMatchObject({ state: "held", card: 2 });
    expect(unplaced).toBe(1);
  });

  it("counts an undated run and a split run as no part of the picture", () => {
    const start = at("2026-12-03", "09:00:00");
    const undated: ReplayRun = { role: "build", repo: "a", card: 1, start: null, ended: start + 60 };
    const split = run("a", 2, "split", start, start + 60);
    const plan = replayFrames([{ name: "workmac", runs: [undated, split] }], DAY.from, DAY.to);
    expect(plan.undated).toBe(1);
    expect(plan.unplaced).toBe(0);
    expect(plan.frames).toHaveLength(1);
  });

  it("draws one foreman figure per machine, so the dot has a place to leave from", () => {
    const { frames } = replayFrames([{ name: "workmac", runs: [] }], DAY.from, DAY.to);
    const rows = crewRows(frames[0].machines);
    expect(rows.filter((row) => row.position === "foreman")).toHaveLength(1);
    expect(rows.find((row) => row.position === "foreman")?.now).toBe("replay");
  });

  it("draws the same gate row on a replay frame as on the live panel", () => {
    const gate = {
      repo: "collector",
      card: 511,
      seconds: 120,
      doing: "linting",
      checks: ["typechecking", "linting", "building"],
      at: 1,
    };
    const { frames } = replayFrames([{ name: "workmac", runs: [] }], DAY.from, DAY.to);
    const frame = {
      ...frames[0],
      machines: frames[0].machines.map((m) => ({ ...m, crew: { ...m.crew, gates: [gate] } })),
    };
    const live = machine({ name: "workmac", crew: { paused: false, gh: [], slots: [], gates: [gate] } });
    const gateRow = (machine: CrewMachine) => crewRows([machine], DAY.from).find((row) => row.position === "gate");
    expect(gateRow(frame.machines[0])).toEqual(gateRow(live));
    expect(gateRow(live)).toMatchObject({
      icon: "gate",
      now: "gate: linting collector#511 | 2 min",
      card: { repo: "collector", number: 511 },
    });
  });
});
