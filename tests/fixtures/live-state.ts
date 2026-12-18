import type { LiveBoard, LiveState } from "@/components/data";
import type { CrewSlot } from "@/lib/snapshot";

export function crewSlot(over: Partial<CrewSlot> = {}): CrewSlot {
  return { slot: "build-1", role: "build", state: "free", ...over };
}

export type LiveStateFixture = Pick<LiveState, "at" | "machines"> & Partial<Omit<LiveState, "at" | "machines">>;

export function liveState(over: Partial<LiveStateFixture> = {}): LiveStateFixture {
  return { at: 0, machines: [], ...over };
}

export type BoardCard = LiveBoard["work"]["cards"][number];
export type BoardTicket = LiveBoard["tickets"]["tickets"][number];

export function boardCard(over: Partial<BoardCard> = {}): BoardCard {
  return {
    repo: "agent-stack",
    number: 1,
    title: "Card 1",
    url: "https://github.com/example-org/agent-stack/issues/1",
    lane: "needs-triage",
    priority: "P2",
    created: "2026-12-01T00:00:00Z",
    since: "2026-12-01T00:00:00Z",
    labels: [],
    kind: null,
    hold: null,
    run: null,
    ...over,
  };
}

export function boardTicket(over: Partial<BoardTicket> = {}): BoardTicket {
  return {
    repo: "agent-stack",
    number: 1,
    title: "Card 1",
    url: "https://github.com/example-org/agent-stack/issues/1",
    lane: "needs-triage",
    priority: "P2",
    created: "2026-12-01T00:00:00Z",
    since: "2026-12-01T00:00:00Z",
    labels: [],
    type: null,
    kind: null,
    checking: false,
    ...over,
  };
}

export function liveBoard(
  over: {
    tickets?: Partial<LiveBoard["tickets"]>;
    work?: Partial<LiveBoard["work"]>;
    kinds?: LiveBoard["kinds"];
    store?: LiveBoard["store"];
  } = {},
): LiveBoard {
  return {
    tickets: { each: [], count: [], working: [], done: [], tickets: [], error: null, loaded: true, ...over.tickets },
    work: { at: 0, lanes: [], cards: [], products: [], closed: [], error: null, loaded: true, ...over.work },
    kinds: over.kinds ?? {},
    store: over.store ?? null,
  };
}
