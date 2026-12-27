"use client";

import { type ReactNode, useEffect, useSyncExternalStore } from "react";
import type { NetworkIn } from "@/lib/checks";
import { clockTime } from "@/lib/clock";
import { failingJobs } from "@/lib/format";
import type { Side } from "@/lib/phone";
import { acked, briefsRow, p0Rows, proposalsForYou, triageRow } from "@/lib/priority";
import { localDay } from "@/lib/proposal-checks";
import type { ProposalsRead } from "@/lib/server/proposals";
import { isRead } from "@/lib/snapshot";
import { internetPortCount, securityFix } from "@/lib/toasts";
import { vendorHit } from "@/lib/vendors";
import { useAcks } from "./acks";
import { AgentPage, AgentsPage } from "./agents";
import { AnalyticsPage, AnalyticsSitePage } from "./analytics";
import { ApisPage, useVendors } from "./apis";
import { BriefPage, BriefsPage, useBriefs } from "./briefs";
import { CardTip } from "./card-tip";
import { ClockToggle, useClockZone } from "./clock";
import { CreditBar } from "./credit-bar";
import { CrewPage } from "./crew-page";
import { CronPage, JobPage } from "./cron";
import { Dashboard, useWaiting } from "./dashboard";
import { LiveProvider, useApi, useLive } from "./data";
import { DomainsPage } from "./domains";
import { Edition } from "./edition";
import { FlowPage } from "./flow";
import { HistoryPage, historyPage, historyTitle } from "./history";
import { InboxPage, useInbox } from "./inbox";
import { useJump } from "./jump";
import { NetworkPage } from "./network";
import { KeysPage, ProjectPage, ProjectsPage, useProjects } from "./projects";
import { ProposalsPage } from "./proposals";
import { RepoCard } from "./repo-mark";
import { RoastPage } from "./roast";
import { runningTipProps, useRunning } from "./running";
import { ServicesPage, ServicesWatcher } from "./services";
import { SettingsPage } from "./settings";
import { SideProvider } from "./side";
import { StoreBar } from "./store-bar";
import { CardPage } from "./store-card";
import { SubscriptionsPage } from "./subscriptions";
import { ThemeToggle } from "./theme";
import { Toasts } from "./toasts";
import { Icon, type IconName, Sprite } from "./ui";
import { UpdateNotice } from "./update-notice";
import { useWallpaper } from "./wallpaper";
import { WeekPage } from "./week";
import { WorkPage } from "./work";

const crumbLine = (...parts: string[]) => <>{parts.join(" / ")}</>;

type Params = {
  repo?: string;
  agent?: readonly [string, string];
  job?: readonly [string, string];
  brief?: readonly [string, string];
  roast?: string;
  site?: string;
  card?: readonly [string, number];
  history?: string;
};

export type Route = {
  page: string;
  lit: string;
  repo: string | null;
  agent: readonly [string, string] | null;
  job: readonly [string, string] | null;
  brief: readonly [string, string] | null;
  roast: string | null;
  site: string | null;
  card: readonly [string, number] | null;
  history: string | null;
};

type Rail = { icon: IconName; label: string; tag?: string; sep?: boolean };

type PageEntry = {
  name: string;
  lit: string;
  hash?: string;
  rail?: Rail;
  match?: (name: string) => Params | null;
  crumb?: (r: Route) => ReactNode;
  render: (r: Route) => ReactNode;
};

export const PAGES: PageEntry[] = [
  {
    name: "dashboard",
    hash: "#/",
    lit: "dashboard",
    rail: { icon: "dash", label: "Dashboard", tag: "attention" },
    render: () => <Dashboard />,
  },
  {
    name: "analytics",
    hash: "#/analytics",
    lit: "analytics",
    rail: { icon: "eye", label: "Analytics" },
    render: () => <AnalyticsPage />,
  },
  {
    name: "proposals",
    hash: "#/proposals",
    lit: "proposals",
    rail: { icon: "brief", label: "Proposals", tag: "proposals" },
    render: () => <ProposalsPage />,
  },
  {
    name: "briefs",
    hash: "#/briefs",
    lit: "briefs",
    rail: { icon: "doc", label: "Briefs", tag: "briefs" },
    render: () => <BriefsPage />,
  },
  {
    name: "inbox",
    hash: "#/inbox",
    lit: "inbox",
    rail: { icon: "inbox", label: "Inbox", tag: "inbox" },
    render: () => <InboxPage />,
  },
  {
    name: "agents",
    hash: "#/agents",
    lit: "agents",
    rail: { icon: "bot", label: "Agents", tag: "running" },
    render: () => <AgentsPage />,
  },
  {
    name: "crew",
    hash: "#/crew",
    rail: { icon: "crew", label: "Crew" },
    lit: "crew",
    render: () => <CrewPage />,
  },
  {
    name: "work",
    hash: "#/work",
    lit: "work",
    rail: { icon: "list", label: "Work", tag: "work" },
    render: () => <WorkPage />,
  },
  {
    name: "week",
    hash: "#/week",
    lit: "work",
    crumb: () => crumbLine("Work", "Week in code"),
    render: () => <WeekPage />,
  },
  {
    name: "cron",
    hash: "#/cron",
    lit: "cron",
    rail: { icon: "clock", label: "Routines", tag: "cron" },
    render: () => <CronPage />,
  },
  {
    name: "projects",
    hash: "#/projects",
    lit: "projects",
    rail: { icon: "layers", label: "Projects", sep: true },
    render: () => <ProjectsPage />,
  },
  {
    name: "keys",
    hash: "#/keys",
    lit: "projects",
    crumb: () => crumbLine("Projects", "Payment keys"),
    render: () => <KeysPage />,
  },
  {
    name: "domains",
    hash: "#/domains",
    lit: "domains",
    rail: { icon: "globe", label: "Domains" },
    render: () => <DomainsPage />,
  },
  {
    name: "services",
    hash: "#/services",
    lit: "services",
    rail: { icon: "server", label: "Services" },
    render: () => <ServicesPage />,
  },
  {
    name: "network",
    hash: "#/network",
    lit: "network",
    rail: { icon: "shield", label: "Network", tag: "network" },
    render: () => <NetworkPage />,
  },
  {
    name: "apis",
    hash: "#/apis",
    lit: "apis",
    rail: { icon: "activity", label: "APIs", tag: "apis" },
    render: () => <ApisPage />,
  },
  {
    name: "subscriptions",
    hash: "#/subscriptions",
    lit: "subscriptions",
    rail: { icon: "receipt", label: "Subscriptions" },
    render: () => <SubscriptionsPage />,
  },
  {
    name: "flow",
    hash: "#/flow",
    lit: "flow",
    rail: { icon: "gauge", label: "Card flow", sep: true },
    render: () => <FlowPage />,
  },
  {
    name: "settings",
    hash: "#/settings",
    lit: "settings",
    rail: { icon: "gear", label: "Settings" },
    render: () => <SettingsPage />,
  },
  {
    name: "card",
    lit: "work",
    match: (name) => {
      const m = name.match(/^card\/(?:[\w.-]+\/)?([\w.-]+)\/(\d+)$/);
      return m ? { card: [m[1], Number(m[2])] as const } : null;
    },
    crumb: (r) =>
      r.card && (
        <>
          {crumbLine("Work", "Card")} / <RepoCard repo={r.card[0]} number={r.card[1]} />
        </>
      ),
    render: (r) => (r.card ? <CardPage key={r.card.join("/")} repo={r.card[0]} number={r.card[1]} /> : null),
  },
  {
    name: "project",
    lit: "projects",
    match: (name) => {
      const m = name.match(/^projects\/([\w.-]+\/[\w.-]+)$/);
      return m ? { repo: m[1] } : null;
    },
    crumb: (r) => r.repo && <ProjectCrumb repo={r.repo} />,
    render: (r) => (r.repo ? <ProjectPage repo={r.repo} /> : null),
  },
  {
    name: "agent",
    lit: "agents",
    match: (name) => {
      const m = name.match(/^agents\/([\w.-]+)\/([\w.-]+)$/);
      return m ? { agent: [m[1], m[2]] as const } : null;
    },
    crumb: (r) => r.agent && crumbLine("Agents", r.agent[1]),
    render: (r) => (r.agent ? <AgentPage machine={r.agent[0]} name={r.agent[1]} /> : null),
  },
  {
    name: "job",
    lit: "cron",
    match: (name) => {
      const m = name.match(/^cron\/([^/]+)\/([^/]+)$/);
      return m ? { job: [decodeURIComponent(m[1]), decodeURIComponent(m[2])] as const } : null;
    },
    crumb: (r) => r.job && <JobCrumb job={r.job} />,
    render: (r) => (r.job ? <JobPage machine={r.job[0]} id={r.job[1]} /> : null),
  },
  {
    name: "brief",
    lit: "briefs",
    match: (name) => {
      const m = name.match(/^briefs\/([^/]+)\/([^/]+)$/);
      return m ? { brief: [decodeURIComponent(m[1]), decodeURIComponent(m[2])] as const } : null;
    },
    crumb: (r) => r.brief && crumbLine("Briefs", r.brief[1]),
    render: (r) => (r.brief ? <BriefPage key={r.brief.join("/")} machine={r.brief[0]} file={r.brief[1]} /> : null),
  },
  {
    name: "roast",
    lit: "services",
    match: (name) => {
      const m = name.match(/^roast\/([^/]+)$/);
      return m ? { roast: decodeURIComponent(m[1]) } : null;
    },
    crumb: (r) => r.roast && crumbLine("Services", r.roast.replace(/^https?:\/\//, "").replace(/\/+$/, "")),
    render: (r) => (r.roast ? <RoastPage key={r.roast} url={r.roast} /> : null),
  },
  {
    name: "analytics-site",
    lit: "analytics",
    match: (name) => {
      const m = name.match(/^analytics\/([^/]+)$/);
      return m ? { site: decodeURIComponent(m[1]) } : null;
    },
    crumb: (r) => r.site && crumbLine("Analytics", r.site === "all" ? "All sites" : r.site),
    render: (r) => (r.site ? <AnalyticsSitePage key={r.site} site={r.site} /> : null),
  },
  {
    name: "history",
    lit: "work",
    match: (name) => {
      const kind = name.match(/^history\/([\w-]+)$/)?.[1];
      return kind && historyPage(kind) ? { history: kind } : null;
    },
    crumb: (r) => r.history && crumbLine("Work", historyTitle(r.history)),
    render: (r) => (r.history ? <HistoryPage kind={r.history} /> : null),
  },
];

export const NAV = PAGES.flatMap((p) =>
  p.hash && p.rail
    ? [{ page: p.name, href: p.hash, icon: p.rail.icon, label: p.rail.label, tag: p.rail.tag, sep: p.rail.sep }]
    : [],
);

const pageEntry = (name: string) => PAGES.find((p) => p.name === name);

const subHash = (f: () => void) => {
  addEventListener("hashchange", f);
  return () => removeEventListener("hashchange", f);
};
const useHash = () =>
  useSyncExternalStore(
    subHash,
    () => location.hash,
    () => "",
  );

export const pageOf = (hash: string) => hash.replace(/^#\/?/, "").split("?", 1)[0];

const entryFor = (target: string): { entry: PageEntry | undefined; params: Params | null } => {
  const named = PAGES.find((p) => p.hash && p.name === target);
  if (named) return { entry: named, params: null };
  for (const page of PAGES) {
    const params = page.match?.(target);
    if (params) return { entry: page, params };
  }
  return { entry: undefined, params: null };
};

export function route(hash: string): Route {
  const requested = pageOf(hash);
  const target = requested === "running" ? "agents" : requested || "dashboard";
  const { entry, params } = entryFor(target);
  return {
    page: entry?.name ?? "dashboard",
    lit: entry?.lit ?? "dashboard",
    repo: params?.repo ?? null,
    agent: params?.agent ?? null,
    job: params?.job ?? null,
    brief: params?.brief ?? null,
    roast: params?.roast ?? null,
    site: params?.site ?? null,
    card: params?.card ?? null,
    history: params?.history ?? null,
  };
}

type Tag = {
  text: string;
  hot: boolean;
  dot?: boolean;
  wait?: boolean;
  fix?: boolean;
  tip?: Record<string, string>;
};

export const briefsTag = (n: number): Tag => ({ text: n ? String(n) : "", hot: false, dot: n > 0 });

export const networkTag = (machines: { name: string; network?: NetworkIn | null }[] | null | undefined): Tag => {
  const open = internetPortCount(machines);
  const found = securityFix(machines);
  return {
    text: open ? String(open) : "",
    hot: open > 0 || found?.level === "red",
    fix: open === 0 && found?.level === "amber",
    tip: found ? { "data-tip-title": `${found.machine}: ${found.label}` } : undefined,
  };
};

export function attentionTag(
  warnings: any[],
  tickets: { lane?: string | null; priority?: string | null }[],
  acks: string[],
): Tag {
  const extra = [triageRow(tickets), ...p0Rows(tickets)].filter((x) => x !== null);
  const open = [...warnings.filter((x) => !acked(x, acks)), ...extra];
  return { text: open.length ? String(open.length) : "", hot: open.some((x) => x.level === "error") };
}

export function runningTag(running: { wait?: unknown }[] | null | undefined): Tag {
  const all = running?.length ?? 0;
  const waiting = running?.filter((r) => r.wait).length ?? 0;
  const shown = waiting || all;
  return { text: shown ? String(shown) : "", hot: false, wait: waiting > 0 };
}

export const tagClass = (t?: Tag) =>
  `tag${t?.hot ? " hot app-hot" : ""}${t?.dot ? " inbox-dot" : ""}${t?.wait ? " wait" : ""}${t?.fix ? " fix" : ""}`;

function useTags(): Record<string, Tag> {
  const { state } = useLive();
  const running = useRunning();
  const waiting = useWaiting();
  const vendors = useVendors();
  const acks = useAcks();
  const { data: briefs } = useBriefs();
  const { data: inbox } = useInbox();
  const { data: proposals } = useApi<ProposalsRead>("/api/proposals");
  const failing = state
    ? failingJobs(
        state.machines.flatMap((m: any) => m.jobs || []),
        acks,
      ).length
    : 0;
  const hit = (vendors || []).filter(vendorHit);
  return {
    attention: attentionTag(state?.warnings || [], waiting?.list || [], acks),
    briefs: briefsTag(briefs?.inbox?.length ?? 0),
    inbox: briefsTag(inbox?.unhandled ?? 0),
    proposals: briefsTag(proposalsForYou(proposals?.proposals ?? [], acks, localDay(new Date()), proposals?.work)),
    running: { ...runningTag(running), tip: runningTipProps(running) },
    work: { text: waiting?.p0 ? String(waiting.p0) : "", hot: Boolean(waiting?.p0) },
    cron: { text: failing ? String(failing) : "", hot: failing > 0 },
    network: networkTag(state?.machines),
    apis: {
      text: hit.length ? String(hit.length) : "",
      hot: hit.some((v) => v.state === "major" || v.state === "critical"),
    },
  };
}

export function RailItem({ item, tag, lit }: { item: (typeof NAV)[number]; tag?: Tag; lit: string }) {
  return (
    <>
      {item.sep ? <div className="sep" role="separator" /> : null}
      <a className="item app-item" href={item.href} aria-current={lit === item.page ? "page" : undefined} {...tag?.tip}>
        <Icon name={item.icon} />
        <span className="label app-label">{item.label}</span>
        {item.tag ? <span className={tagClass(tag)}>{tag?.text}</span> : null}
      </a>
    </>
  );
}

function Sidebar({ lit }: { lit: string }) {
  const tags = useTags();
  return (
    <aside className="sidebar">
      <nav className="rail" aria-label="Pages">
        <Edition />
        {NAV.map((n) => (
          <RailItem key={n.page} item={n} tag={n.tag ? tags[n.tag] : undefined} lit={lit} />
        ))}
        <ThemeToggle />
      </nav>
    </aside>
  );
}

export function Crumb({ r }: { r: Route }) {
  const entry = pageEntry(r.page);
  return <>{entry?.crumb?.(r) ?? entry?.rail?.label ?? "Dashboard"}</>;
}

function JobCrumb({ job }: { job: readonly [string, string] }) {
  const { state } = useLive();
  const m = (state?.machines || []).filter(isRead).find((x) => x.name === job[0]);
  const j = m?.jobs?.find((x) => x.id === job[1]);
  return crumbLine("Routines", j?.name || job[1]);
}

function ProjectCrumb({ repo }: { repo: string }) {
  const { data } = useProjects();
  const p = (data?.projects || []).find((x: any) => x.repo === repo);
  return <>Projects / {p ? p.title || p.name : repo}</>;
}

function Topbar({ r }: { r: Route }) {
  const { at, down, liveClass } = useLive();
  const updated =
    down ??
    (at ? `Updated ${clockTime(at * 1000, { hour: "numeric", minute: "2-digit", second: "2-digit" })}` : "Loading…");
  return (
    <header className="topbar">
      <div className="brand">
        <span id="crumb">
          <Crumb r={r} />
        </span>
      </div>
      <div className="tools app-tools">
        <div className={liveClass} id="live">
          <span id="updated">{updated}</span>
        </div>
        <ClockToggle />
      </div>
    </header>
  );
}

function Page({ r }: { r: Route }) {
  const entry = pageEntry(r.page);
  return <>{entry ? entry.render(r) : <Dashboard />}</>;
}

function TopOfPage() {
  useEffect(() => {
    scrollTo({ top: 0, behavior: "instant" });
  }, []);
  return null;
}

function Shell() {
  const hash = useHash();
  useJump();
  const r = route(hash);
  const at = pageOf(hash);
  return (
    <>
      <TopOfPage key={at} />
      <Sidebar lit={r.lit} />
      <div className="shell">
        <Topbar r={r} />
        <StoreBar />
        <main className="content">
          <UpdateNotice />
          <Page r={r} />
        </main>
        <CreditBar />
      </div>
    </>
  );
}

export function App({ side = "mac" }: { side?: Side } = {}) {
  const clock = useClockZone();
  const wallpaper = useWallpaper(side === "mac");
  return (
    <div
      className={wallpaper ? "app see-through" : "app"}
      style={wallpaper ?? undefined}
      data-side={side}
      data-clock={clock}
    >
      <LiveProvider>
        <SideProvider side={side}>
          <Sprite />
          <ServicesWatcher />
          <Shell />
          <CardTip />
          <Toasts />
        </SideProvider>
      </LiveProvider>
    </div>
  );
}
