import { activeCardSessionCards, cardStartOf, withCardSessions } from "@/lib/card-start";
import { isRead, type MachineRecord } from "@/lib/snapshot";
import { lastAi } from "./ai";
import { boardError } from "./board";
import { readCardSessions } from "./card-sessions";
import { catalogProviders } from "./catalog";
import { config, crewModelOf } from "./config";
import { openFixes } from "./debug-fix";
import { lastDomains } from "./domains";
import { firstSeen } from "./first-seen";
import { snapshot } from "./machines";
import { fileAgentReadyNotices } from "./notice-cards";
import { online } from "./online";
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

export async function state() {
  const [snap, , catalog, publicList, reach, opens] = await Promise.all([
    snapshot.get(),
    xUsage(),
    catalogProviders(),
    publicRepos(),
    online(),
    openFixes(),
  ]);
  const cfg = config();
  const sessions = readCardSessions();
  const machines = withCardSessions(structuredClone(pageMachines(snap.machines)), sessions, opens, snap.at);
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
  });
  await fileAgentReadyNotices(list as never[]);
  const seen = firstSeen(list.map((w) => w.text));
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
    warnings: list.map((w) => ({ ...w, since: w.since ?? seen[w.text] })),
  };
}
