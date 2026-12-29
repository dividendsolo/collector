import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { LiveBoard, LiveState } from "@/components/data";
import {
  activeCardSessionCards,
  cardRef,
  cardSessionKey,
  cardStartLabel,
  cardStartOf,
  cardStartPrompt,
  hermesArgs,
  withCardSessions,
} from "@/lib/card-start";
import { crewRows, type WorkingCrewRow } from "@/lib/crew";
import { cardTmuxArgs, hermesTmuxArgs, startCardPane } from "@/lib/server/card-start";
import { badConfigValues, unknownConfigKeys } from "@/lib/server/config";
import { isRead, type ReadMachine } from "@/lib/snapshot";
import { crewCards, currentWork } from "@/lib/work";
import { boardCard, crewSlot, type LiveStateFixture, liveBoard, liveState } from "./fixtures/live-state";
import { machine as machineFixture, runningRow } from "./fixtures/machine-snapshot";

const live = vi.hoisted(() => ({ data: null as { state: LiveStateFixture | null; board: LiveBoard | null } | null }));
vi.mock("@/components/data", () => ({ useLive: () => live.data }));

const { CurrentWork } = await import("@/components/running");
const { SideProvider } = await import("@/components/side");

const target = { repo: "app", number: 7, url: "https://github.com/acme/app/issues/7" };

const workCard = (number: number) =>
  boardCard({
    repo: "app",
    number,
    title: `Card ${number}`,
    url: `https://github.com/acme/app/issues/${number}`,
    lane: "ready-for-agent",
    priority: null,
    created: "2026-10-01T00:00:00Z",
  });

describe("the card_start setting", () => {
  it("defaults to an interactive session with yolo off", () => {
    expect(cardStartOf(undefined)).toEqual({ action: "session", yolo: false });
    expect(cardStartOf({})).toEqual({ action: "session", yolo: false });
  });

  it("takes a named Hermes profile and turns yolo on only when the setting sets it", () => {
    expect(cardStartOf({ action: "hermes", profile: "builder" })).toEqual({
      action: "hermes",
      profile: "builder",
      yolo: false,
    });
    expect(cardStartOf({ action: "hermes", profile: "builder", yolo: true })).toEqual({
      action: "hermes",
      profile: "builder",
      yolo: true,
    });
  });

  it("reads a label for the button", () => {
    expect(cardStartLabel(cardStartOf(undefined))).toBe("Start session");
    expect(cardStartLabel(cardStartOf({ action: "hermes", profile: "builder" }))).toBe("Start builder");
  });

  it("names the setting in config validation", () => {
    expect(badConfigValues({ card_start: { action: "hermes", profile: "builder" } })).toEqual([]);
    expect(unknownConfigKeys({ card_start: { action: "session" } })).toEqual([]);
    expect(badConfigValues({ card_start: "x" })).toEqual([
      'card_start "x" is not an object with action, profile and yolo',
    ]);
    expect(badConfigValues({ card_start: { action: "nope" } })).toEqual([
      'card_start.action "nope" is not one of session, hermes',
    ]);
    expect(badConfigValues({ card_start: { action: "hermes" } })).toEqual([
      "card_start.profile is missing for the hermes action",
    ]);
    expect(badConfigValues({ card_start: { action: "hermes", profile: "bad profile" } })).toEqual([
      'card_start.profile "bad profile" is not a Hermes profile name',
    ]);
    expect(badConfigValues({ card_start: { yolo: "yes" } })).toEqual(['card_start.yolo "yes" is not true or false']);
  });
});

describe("starting a card's action", () => {
  it("builds the Hermes CLI command without --yolo by default and with --yolo only when the setting is on", () => {
    const prompt = cardStartPrompt(target);
    expect(prompt).toBe("Work on card acme/app#7. Read the card and every comment, then implement it.");
    expect(hermesArgs("builder", false, prompt)).toEqual([
      "hermes",
      "-p",
      "builder",
      "chat",
      "-Q",
      "--accept-hooks",
      "-q",
      prompt,
    ]);
    expect(hermesArgs("builder", false, prompt)).not.toContain("--yolo");
    expect(hermesArgs("builder", true, prompt)).toEqual([
      "hermes",
      "-p",
      "builder",
      "chat",
      "-Q",
      "--accept-hooks",
      "--yolo",
      "-q",
      prompt,
    ]);
    expect(() => hermesArgs("bad profile", false, prompt)).toThrow();
  });

  it("builds the existing pi tmux args for the interactive session action", () => {
    const prompt = cardStartPrompt(target);
    const args = cardTmuxArgs({ action: "session", yolo: false }, prompt);
    expect(args[0]).toBe("split-window");
    expect(args.at(-1)).toBe(prompt);
    expect(args.at(-2)).toContain("exec pi --provider claude-code --model claude-opus-5-6");
  });

  it("builds a tmux pane command for the Hermes action and its yolo switch", () => {
    const prompt = cardStartPrompt(target);
    const plain = hermesTmuxArgs("builder", false, prompt);
    expect(plain[0]).toBe("split-window");
    expect(plain.at(-1)).toContain("exec hermes -p 'builder' chat -Q --accept-hooks -q");
    expect(plain.at(-1)).not.toContain("--yolo");
    const yolo = hermesTmuxArgs("builder", true, prompt);
    expect(yolo.at(-1)).toContain("--accept-hooks");
    expect(yolo.at(-1)).toContain("--yolo");
    expect(yolo.at(-1)).toContain(`-q '${prompt}'`);
  });

  it("starts the configured pane and records the session-to-card link", async () => {
    const calls: string[][] = [];
    const recorded: unknown[] = [];
    const run = async (cmd: string[]) => {
      calls.push(cmd);
      return { ok: true, stdout: "%7\n", error: null };
    };
    const r = await startCardPane(target, { action: "hermes", profile: "builder", yolo: false }, {
      run,
      record: (session: { repo: string; number: number; action: string; name: string; at: number }) =>
        recorded.push(session),
      now: 100,
    } as never);
    expect(r).toEqual({ ok: true, pane: "%7" });
    expect(calls[0].join(" ")).toContain("exec hermes -p 'builder' chat");
    expect(calls[0].join(" ")).not.toContain("--yolo");
    expect(calls[1]).toEqual(["tmux", "set", "-p", "-t", "%7", "@collector_fix", "card/app#7"]);
    expect(recorded).toEqual([{ repo: "app", number: 7, action: "hermes", name: "builder", at: 100 }]);
  });

  it("records an interactive session as Pi and passes its card prompt to pi", async () => {
    const calls: string[][] = [];
    const recorded: unknown[] = [];
    const run = async (cmd: string[]) => {
      calls.push(cmd);
      return { ok: true, stdout: "%8\n", error: null };
    };
    await startCardPane(target, { action: "session", yolo: false }, {
      run,
      record: (session: { repo: string; number: number; action: string; name: string; at: number }) =>
        recorded.push(session),
      now: 200,
    } as never);
    expect(calls[0].join(" ")).toContain("exec pi --provider claude-code --model claude-opus-5-6");
    expect(calls[0].join(" ")).toContain("Work on card acme/app#7");
    expect(cardSessionKey(target)).toBe("card/app#7");
    expect(recorded).toEqual([{ repo: "app", number: 7, action: "session", name: "Pi", at: 200 }]);
  });

  it("refuses a card that is not a card", () => {
    expect(() => cardSessionKey({ repo: "app; rm -rf ~", number: 1 })).toThrow();
    expect(() => cardRef({ repo: "app", number: 0 })).toThrow();
  });
});

describe("a Collector session in the machines snapshot", () => {
  const sessionRow = runningRow({
    kind: "session",
    name: "Pi",
    repo: null,
    card: null,
    seconds: 40,
    tmux: true,
    pane: "%12",
    model: "claude-opus-5-5",
  });
  const machine = machineFixture({
    name: "laptop",
    running: [sessionRow],
    crew: {
      paused: false,
      gh: [],
      slots: [crewSlot({ slot: "build-1", role: "build", state: "held", repo: "app", card: 9 })],
    },
  });
  const readMachine = (): ReadMachine => {
    const [first] = withCardSessions([machine], sessions, opens, 160);
    if (!isRead(first)) throw new Error("the card sessions land on a read machine");
    return first;
  };
  const sessions = {
    "card/app#1": { repo: "app", number: 1, action: "session" as const, name: "Pi", at: 100 },
    "card/app#2": { repo: "app", number: 2, action: "hermes" as const, name: "builder", at: 120 },
    "card/app#3": { repo: "app", number: 3, action: "session" as const, name: "Pi", at: 130 },
  };
  const opens = { "card/app#1": { pane: "%12" }, "card/app#2": { pane: "%14" } };

  it("attaches the recorded card to a live session row and adds one for a Hermes profile, leaving closed panes out", () => {
    const over = readMachine();
    expect(over.running).toHaveLength(2);
    expect(over.running[0]).toMatchObject({
      name: "Pi",
      kind: "session",
      repo: "app",
      card: 1,
      pane: "%12",
      model: "claude-opus-5-5",
    });
    expect(over.running[1]).toMatchObject({
      name: "builder",
      kind: "session",
      repo: "app",
      card: 2,
      pane: "%14",
      seconds: 40,
    });
    expect(activeCardSessionCards(sessions, opens)).toEqual([
      { repo: "app", number: 1 },
      { repo: "app", number: 2 },
    ]);
  });

  it("shows the card on the agent's Crew row", () => {
    const over = readMachine();
    const sessionsOut = (crewRows([over], 160_000) as WorkingCrewRow[]).filter((r) => r.session);
    expect(sessionsOut.map((r) => [r.position, r.card])).toEqual([
      ["Pi", { repo: "app", number: 1 }],
      ["builder", { repo: "app", number: 2 }],
    ]);
  });

  it("drops the card from On deck, whether Collector or the foreman holds it, and keeps one whose pane closed", () => {
    const over = readMachine();
    const runs = over.running.map((r) => ({ ...r, machine: over.name }));
    const onCrew = new Set([
      ...crewCards([over]),
      ...activeCardSessionCards(sessions, opens).map((s) => `${s.repo}#${s.number}`),
    ]);
    const rows = currentWork([workCard(1), workCard(2), workCard(3), workCard(9)], [], runs, [], 160, onCrew);
    expect(rows.map((r) => r.card?.number)).toEqual([3]);
  });

  it("draws a Start button on an On deck row, labelled with the configured action", () => {
    live.data = {
      state: liveState({ card_start: cardStartOf({ action: "hermes", profile: "builder" }) }),
      board: liveBoard({ work: { cards: [workCard(7)] }, tickets: { each: [] } }),
    };
    const html = renderToStaticMarkup(createElement(CurrentWork));
    expect(html).toContain("Start builder");
    expect(html).toContain('aria-label="Start builder on app#7"');
  });

  it("draws no Start button on the phone, where the start route refuses it", () => {
    live.data = {
      state: liveState({ card_start: cardStartOf({ action: "hermes", profile: "builder" }) }),
      board: liveBoard({ work: { cards: [workCard(7)] }, tickets: { each: [] } }),
    };
    const html = renderToStaticMarkup(createElement(SideProvider, { side: "phone" }, createElement(CurrentWork)));
    expect(html).toContain('id="card-app-7"');
    expect(html).not.toContain("Start builder");
    expect(html).not.toContain("card-start");
  });
});
