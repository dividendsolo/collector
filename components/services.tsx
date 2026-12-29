"use client";

import { useEffect, useSyncExternalStore } from "react";
import { type FullRoast, fullRoastHref, roastDayText } from "@/lib/full-roast";
import { roastBand } from "@/lib/roast";
import { useApi, useLive } from "./data";
import { SetUpNote } from "./setup";
import { PanelHead, SkelItems } from "./ui";

export interface Svc {
  name: string;
  url: string;
  status: "online" | "slow" | "down";
  ms: number;
  error: string | null;
  hosting: string | null;
  paid: boolean;
  full?: FullRoast | null;
  roast_failed?: string | null;
}

export const SVC_LABEL: Record<string, [string, string]> = {
  online: ["ok", "Online"],
  slow: ["warning", "Slow"],
  down: ["failed", "Down"],
};

export function useServices(): Svc[] | null {
  const { data } = useApi<Svc[]>("/api/services");
  return data ?? null;
}

export function ServicesWatcher() {
  const { data } = useApi<Svc[]>("/api/services");
  const { tick } = useLive();
  useEffect(() => {
    if (data) tick();
  }, [data, tick]);
  return null;
}

export const serviceSections = (svc: Svc[], sort: Sort = DEFAULT_SORT) =>
  [
    {
      title: "Paid",
      list: sortBy(
        svc.filter((x) => x.paid),
        sort,
      ),
    },
    {
      title: "Non-paid",
      list: sortBy(
        svc.filter((x) => !x.paid),
        sort,
      ),
    },
  ].filter((s) => s.list.length);

export type SortKey = "name" | "host" | "roast" | "ms" | "status";
export interface Sort {
  key: SortKey;
  dir: "asc" | "desc";
}

const COLUMNS: { key: SortKey; label: string; col: string; first: Sort["dir"] }[] = [
  { key: "name", label: "Service", col: "col-name", first: "asc" },
  { key: "host", label: "Hosting", col: "col-host", first: "asc" },
  { key: "roast", label: "Roast", col: "col-roast", first: "desc" },
  { key: "ms", label: "Response", col: "col-ms", first: "desc" },
  { key: "status", label: "Status", col: "col-state", first: "asc" },
];

const STATUS_ORDER: Record<Svc["status"], number> = { down: 0, slow: 1, online: 2 };
const byName = (a: Svc, b: Svc) => a.name.localeCompare(b.name, "en", { sensitivity: "base" });
const COMPARE: Record<SortKey, (a: Svc, b: Svc) => number> = {
  name: byName,
  host: (a, b) => (a.hosting ?? "Self-hosted").localeCompare(b.hosting ?? "Self-hosted"),
  roast: (a, b) => (a.full?.score ?? 0) - (b.full?.score ?? 0),
  ms: (a, b) => a.ms - b.ms,
  status: (a, b) => STATUS_ORDER[a.status] - STATUS_ORDER[b.status],
};

const unscored = (x: Svc) => typeof x.full?.score !== "number";

export function sortBy(list: Svc[], sort: Sort): Svc[] {
  const sign = sort.dir === "asc" ? 1 : -1;
  return [...list].sort((a, b) => {
    if (sort.key === "roast" && unscored(a) !== unscored(b)) return unscored(a) ? 1 : -1;
    return sign * COMPARE[sort.key](a, b) || byName(a, b);
  });
}

export const nextSort = (sort: Sort, key: SortKey): Sort =>
  sort.key === key
    ? { key, dir: sort.dir === "asc" ? "desc" : "asc" }
    : { key, dir: COLUMNS.find((c) => c.key === key)?.first ?? "asc" };

export const DEFAULT_SORT: Sort = { key: "status", dir: "asc" };
export const sortServices = (svc: Svc[]) => sortBy(svc, DEFAULT_SORT);
const SORT_KEY = "collector.serviceSort";
const sortSubs = new Set<() => void>();
let sortNow: Sort | null = null;

function readSort(): Sort {
  try {
    const v = JSON.parse(localStorage.getItem(SORT_KEY) || "null");
    if (v && COLUMNS.some((c) => c.key === v.key) && (v.dir === "asc" || v.dir === "desc")) return v;
  } catch {}
  return DEFAULT_SORT;
}

function setSort(sort: Sort) {
  sortNow = sort;
  try {
    localStorage.setItem(SORT_KEY, JSON.stringify(sort));
  } catch {}
  for (const f of sortSubs) f();
}

export function useServiceSort(): [Sort, (key: SortKey) => void] {
  const sort = useSyncExternalStore(
    (f) => {
      sortSubs.add(f);
      return () => {
        sortSubs.delete(f);
      };
    },
    () => {
      sortNow ??= readSort();
      return sortNow;
    },
    () => DEFAULT_SORT,
  );
  return [sort, (key) => setSort(nextSort(sort, key))];
}

export function ServiceHead({ sort, onSort }: { sort: Sort; onSort: (key: SortKey) => void }) {
  return (
    <li className="head">
      {COLUMNS.map((c) => {
        const on = sort.key === c.key;
        return (
          <span className={c.col} key={c.key}>
            <button
              type="button"
              className={on ? "on services-on" : undefined}
              aria-label={
                on ? `${c.label}, sorted ${sort.dir === "asc" ? "ascending" : "descending"}` : `Sort by ${c.label}`
              }
              onClick={() => onSort(c.key)}
            >
              {c.label}
              <span className="dir" aria-hidden="true">
                {on ? (sort.dir === "asc" ? "\u2191" : "\u2193") : ""}
              </span>
            </button>
          </span>
        );
      })}
    </li>
  );
}

const bandClass = (full: FullRoast) =>
  typeof full.score === "number" ? ` ${roastBand(full.score)} services-${roastBand(full.score)}` : "";

const gain = (full: FullRoast) =>
  typeof full.score === "number" && typeof full.after === "number" && full.after > full.score;

function fixTip(full: FullRoast) {
  if (!full.fixes?.length) return {};
  return {
    "data-tip-title": gain(full) ? `What to fix first: ${full.score} \u2192 ${full.after}` : "What to fix first",
    ...(typeof full.score === "number" ? { "data-tip-tone": roastBand(full.score) } : {}),
    "data-tip-items": JSON.stringify(full.fixes.map((f) => [f.fix, f.tag])),
  };
}

const onTailnet = (url: string) => /^https?:\/\/[^/:]+\.ts\.net(?:[:/]|$)/i.test(url);

export function ServiceRows({ list }: { list: Svc[] }) {
  if (!list.length)
    return (
      <li className="plain services-plain">
        <div className="sub services-sub">
          <SetUpNote text="No services in config.json yet." id="sites" what="the sites to watch" />
        </div>
      </li>
    );
  return (
    <>
      {list.map((x) => (
        <li key={x.url + x.name} id={`service:${x.url}`}>
          <span className="col-name">
            <span className="name">{x.name}</span>
            <span className="sub services-sub">
              {onTailnet(x.url) ? null : (
                <a href={x.url} target="_blank" rel="noopener">
                  {x.url.replace(/^https?:\/\//, "")}
                </a>
              )}
              {x.error ? <span className="err">{x.error}</span> : null}
            </span>
          </span>
          <span className="col-host sub services-sub">
            <span className="host">{x.hosting ?? "Self-hosted"}</span>
          </span>
          <span className="col-roast sub services-sub">
            {x.full ? (
              <>
                {typeof x.full.score === "number" ? (
                  <>
                    <span className="roast-day">{roastDayText(x.full)}</span>{" "}
                    <a className={`roast${bandClass(x.full)}`} href={fullRoastHref(x.url)} {...fixTip(x.full)}>
                      {x.full.score}
                    </a>
                  </>
                ) : (
                  <a className="roast" href={fullRoastHref(x.url)} {...fixTip(x.full)}>
                    <span className="roast-day">{roastDayText(x.full)}</span>
                  </a>
                )}
                {gain(x.full) ? (
                  <span className="roast-after" title="Score after the top 3 fixes">
                    <span className="arrow">{"\u2192"}</span>{" "}
                    <span
                      className={`${roastBand(x.full.after as number)} services-${roastBand(x.full.after as number)}`}
                    >
                      {x.full.after}
                    </span>
                  </span>
                ) : null}
              </>
            ) : (
              <span className="faint">N/A</span>
            )}
            {x.roast_failed ? (
              <span className="err roast-failed" data-tip={x.roast_failed} data-tip-title="Roast failed" tabIndex={0}>
                failed
              </span>
            ) : null}
          </span>
          <span className="col-ms ms">{x.ms} ms</span>
          <span className="col-state">
            <span className={`pill ${SVC_LABEL[x.status][0]}`}>
              <span className="dot" />
              {SVC_LABEL[x.status][1]}
            </span>
          </span>
        </li>
      ))}
    </>
  );
}

export function ServiceHealth() {
  return <ServiceHealthPanel svc={useServices()} />;
}

export function ServiceHealthPanel({ svc }: { svc: Svc[] | null }) {
  const [sort, onSort] = useServiceSort();
  const sorted = svc ? sortBy(svc, sort) : null;
  const up = svc ? svc.filter((x) => x.status !== "down").length : 0;
  const avg = svc?.length ? Math.round(svc.reduce((n, x) => n + x.ms, 0) / svc.length) : 0;
  const slowest = svc?.length ? [...svc].sort((a, b) => b.ms - a.ms)[0] : null;
  return (
    <section className="panel dashboard-panel">
      <PanelHead icon="server" title="Service health">
        <span className="count">{svc?.length ?? 0}</span>
        <a className="more" href="#/services">
          All services &rarr;
        </a>
      </PanelHead>
      <div className="spend-total" id="health-total">
        {svc?.length && slowest ? (
          <>
            <span className="value">
              {up} of {svc.length}
              <small>online</small>
            </span>
            <span className="sub services-sub">
              average {avg} ms · slowest {slowest.name} at {slowest.ms} ms
            </span>
          </>
        ) : null}
      </div>
      <ul className="health services-health cols scroll services-scroll">
        {sorted ? (
          <>
            <ServiceHead sort={sort} onSort={onSort} />
            <ServiceRows list={sorted} />
          </>
        ) : (
          <SkelItems n={5} />
        )}
      </ul>
    </section>
  );
}

export function ServicesPage() {
  const svc = useServices();
  const [sort, onSort] = useServiceSort();
  const sections = svc ? serviceSections(svc, sort) : [];
  return (
    <div className="page">
      {sections.length ? (
        sections.map((s) => (
          <section className="panel" key={s.title}>
            <PanelHead icon="server" title={s.title}>
              <span className="count">{s.list.length}</span>
            </PanelHead>
            <ul className="health services-health cols">
              <ServiceHead sort={sort} onSort={onSort} />
              <ServiceRows list={s.list} />
            </ul>
          </section>
        ))
      ) : (
        <section className="panel">
          <PanelHead icon="server">
            <span className="count">0</span>
          </PanelHead>
          <ul className="health services-health">{svc ? <ServiceRows list={[]} /> : <SkelItems n={5} />}</ul>
        </section>
      )}
    </div>
  );
}
