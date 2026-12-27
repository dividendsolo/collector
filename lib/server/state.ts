import { activeCardSessionCards, cardStartOf, withCardSessions } from "@/lib/card-start";
import { seenKeyOf } from "@/lib/priority";
import { isRead, type MachineRecord } from "@/lib/snapshot";
import { lastAi } from "./ai";
import { boardError } from "./board";
import { readCardSessions } from "./card-sessions";
import { catalogProviders } from "./catalog";
import { config, crewModelOf } from "./config";
import { readDeaths } from "./deaths";
import { openFixes } from "./debug-fix";
import { lastDomains } from "./domains";
import { firstSeen } from "./first-seen";
import { fixedJobsOrNone, withFixedJobs } from "./fixed-jobs";
import { snapshot } from "./machines";
import { fileAgentReadyNotices } from "./notice-cards";
import { online } from "./online";
import { HERMES_HOME } from "./paths";
import { publicRepos } from "./projects";
import { lastServices } from "./services";
import { lastVendors } from "./vendors";
import { warnings } from "./warnings";
import { lastX, xUsage } from "./x";

export function pageMachines(machines: MachineRecord[]): MachineRecord[] {
  return machines.map((machine) => {
    if (!isRead(machine)) return machine;
    const { inbox: _inbox, briefs: _briefs, ...rest } = machine;
    return rest as MachineRecord;
  });
}

async function waitingStep(): Promise<Record<string, unknown> | null> {
  const profile = config().waiting_profile;
  if (!profile) return null;
  try {
    const fs = await import("node:fs/promises");
    const path = await import("node:path");
    const raw = await fs.readFile(path.join(HERMES_HOME, profile, "step.json"), "utf8");
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

export async function state() {
  const [snap, , catalog, publicList, reach, opens, step] = await Promise.all([
    snapshot.get(),
    xUsage(),
    catalogProviders(),
    publicRepos(),
    online(),
    openFixes(),
    waitingStep(),
  ]);
  const cfg = config();
  const sessions = readCardSessions();
  const machines = withFixedJobs(
    withCardSessions(structuredClone(pageMachines(snap.machines)), sessions, opens, snap.at),
    fixedJobsOrNone(),
  );
  if (step)
    for (const m of machines) {
      const crew = (m as { crew?: { waiting?: Record<string, unknown> } }).crew;
      if (crew && !crew.waiting) crew.waiting = step as never;
    }
  const x = lastX();
  const list = warnings({
    machines,
    github: snap.github,
    cfg,
    services: lastServices(),
    domains: lastDomains(),
    ticketsError: boardError(),
    vendors: lastVendors(),
    x,
    ai: lastAi(),
    jog: snap.jog ?? null,
    catalog,
    online: reach,
    deaths: readDeaths(),
  });
  await fileAgentReadyNotices(list as never[]);
  const seen = firstSeen(list.map((w) => seenKeyOf(w)));
  return {
    at: snap.at,
    online: reach,
    machines,
    github: snap.github,
    jog: snap.jog,
    x,
    subscriptions: cfg.subscriptions || [],
    agent_notes: cfg.agent_notes || {},
    public_repos: publicList,
    card_start: cardStartOf(cfg.card_start),
    crew_model: crewModelOf(cfg),
    card_sessions: activeCardSessionCards(sessions, opens),
    warnings: list.map((w) => ({ ...w, since: w.since ?? seen[seenKeyOf(w)] })),
  };
}
