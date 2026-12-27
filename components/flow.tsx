"use client";

import {
  Background,
  BackgroundVariant,
  type Edge,
  type EdgeProps,
  getBezierPath,
  Handle,
  type Node,
  type NodeProps,
  NodeToolbar,
  Position,
  ReactFlow,
  ReactFlowProvider,
} from "@xyflow/react";
import {
  type CSSProperties,
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import {
  edgeDimmed,
  FLOW_EDGES,
  FLOW_NODE_H,
  FLOW_NODE_W,
  FLOW_PULSE_SECONDS,
  FLOW_START,
  FLOW_STATUSES,
  type FlowEdge,
  type FlowStatus,
  type FlowTone,
  flowView,
  isMainEdge,
  type JourneyTrail,
  journeyStepMs,
  narrowViewport,
  nodeDimmed,
  pulseBegins,
  statusCounts,
  tipAbove,
  tipAlign,
  tipWarm,
  trailLit,
} from "@/lib/flow";
import { isAgentStack, otherStatuses, STATUS_GROUPS, STATUS_PILL, type StatusSets } from "@/lib/statuses";
import { useLive } from "./data";
import { PanelHead, Pill, SkelItems } from "./ui";

const NODE_W = FLOW_NODE_W;
const NODE_H = FLOW_NODE_H;

const TONE: Record<FlowTone, string> = {
  go: "var(--green)",
  wait: "var(--amber)",
  work: "var(--blue)",
  park: "var(--faint)",
};

type StatusData = { status: FlowStatus };
type StatusNode = Node<StatusData, "status">;

type Trail = { nodes: string[]; edges: string[]; visits: Record<string, number>; now: string | null } | null;
type Highlight = {
  hover: string | null;
  setHover: (id: string | null) => void;
  still: boolean;
  trail: Trail;
  counts: Record<string, number>;
};
const FlowHighlight = createContext<Highlight>({
  hover: null,
  setHover: () => {},
  still: false,
  trail: null,
  counts: {},
});
const useHighlight = () => useContext(FlowHighlight);

function StatusBox({ data }: NodeProps<StatusNode>) {
  const { status } = data;
  const { hover, trail, counts } = useHighlight();
  const above = tipAbove(status.y);
  const onTrail = !trail || trail.nodes.includes(status.id);
  const visits = trail?.visits[status.id] ?? 0;
  const count = trail ? 0 : (counts[status.id] ?? 0);
  const dimmed = nodeDimmed(status.id, hover) || !onTrail;
  return (
    <div
      className={`flow-box tone-${status.tone}${dimmed ? " dim flow-dim" : ""}${count > 0 ? " live flow-live" : ""}${
        trail?.now === status.id ? " now flow-now" : ""
      }`}
      data-status={status.id}
    >
      <Handle type="target" position={Position.Top} className="flow-handle" isConnectable={false} />
      <span className="flow-label">
        {status.lines.map((line, i) => (
          <span key={`${line}-${i}`}>{line}</span>
        ))}
      </span>
      {count > 0 ? (
        <span key={count} className="flow-count" title={`${count} ${count === 1 ? "card" : "cards"}`}>
          {count}
        </span>
      ) : null}
      {onTrail && visits > 1 ? (
        <span className="flow-visits" title={`${visits} visits`}>
          {visits}×
        </span>
      ) : null}
      <NodeToolbar
        isVisible={hover === status.id}
        position={above ? Position.Top : Position.Bottom}
        align={tipAlign(status.x)}
        offset={8}
      >
        <div className={`flow-tip tone-${status.tone}`} data-tip={status.id} data-side={above ? "top" : "bottom"}>
          {status.tip}
        </div>
      </NodeToolbar>
      <Handle type="source" position={Position.Bottom} className="flow-handle" isConnectable={false} />
    </div>
  );
}

function StartBox() {
  return (
    <div className="flow-box flow-start">
      <Handle type="target" position={Position.Top} className="flow-handle" isConnectable={false} />
      <span className="flow-dot" />
      <Handle type="source" position={Position.Bottom} className="flow-handle" isConnectable={false} />
    </div>
  );
}

type PulseData = { tone: FlowTone; main: boolean; from: string; to: string };
type PulseEdgeType = Edge<PulseData, "pulse">;

function PulsePath({
  id,
  sourceX,
  sourceY,
  targetX,
  targetY,
  sourcePosition,
  targetPosition,
  data,
}: EdgeProps<PulseEdgeType>) {
  const { hover, still, trail } = useHighlight();
  const [d] = getBezierPath({ sourceX, sourceY, sourcePosition, targetX, targetY, targetPosition });
  const tone = data ? TONE[data.tone] : TONE.park;
  const main = Boolean(data?.main);
  const onTrail = Boolean(trail?.edges.includes(id));
  const dim = (data ? edgeDimmed({ id, from: data.from, to: data.to }, hover) : false) || (Boolean(trail) && !onTrail);
  const arrow = `flow-arrow-${id}`;
  return (
    <g
      className={`flow-edge${main ? " main" : ""}${onTrail ? " trail" : ""}${dim ? " dim flow-dim" : ""}`}
      style={{ "--flow-tone": tone } as CSSProperties}
    >
      <defs>
        <marker
          id={arrow}
          viewBox="0 0 10 10"
          refX="7"
          refY="5"
          markerWidth="6"
          markerHeight="6"
          markerUnits="strokeWidth"
          orient="auto-start-reverse"
        >
          <path d="M0,0 L10,5 L0,10 z" fill={tone} />
        </marker>
      </defs>
      <path className="flow-line" d={d} markerEnd={`url(#${arrow})`} />
      {still
        ? null
        : pulseBegins().map((begin, i) => (
            <circle key={i} className="flow-pulse" r={main ? 3 : 2.2} fill={tone}>
              <animateMotion
                dur={`${FLOW_PULSE_SECONDS}s`}
                begin={`${begin}s`}
                repeatCount="1"
                fill="freeze"
                path={d}
              />
            </circle>
          ))}
    </g>
  );
}

function useMedia(query: string) {
  const [matches, setMatches] = useState(false);
  useEffect(() => {
    const mq = matchMedia(query);
    setMatches(mq.matches);
    const on = () => setMatches(mq.matches);
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, [query]);
  return matches;
}

export const useReducedMotion = () => useMedia("(prefers-reduced-motion: reduce)");

const themeWatchers = new Set<() => void>();
let themeObserver: MutationObserver | null = null;
const appDark = () => document.documentElement.classList.contains("dark");
function watchAppTheme(f: () => void) {
  themeWatchers.add(f);
  if (!themeObserver) {
    themeObserver = new MutationObserver(() => {
      for (const g of themeWatchers) g();
    });
    themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
  }
  return () => {
    themeWatchers.delete(f);
    if (!themeWatchers.size) {
      themeObserver?.disconnect();
      themeObserver = null;
    }
  };
}
export const useColorMode = (): "light" | "dark" =>
  useSyncExternalStore(watchAppTheme, appDark, () => false) ? "dark" : "light";

const NARROW = "(max-width: 700px)";
const NARROW_VIEW = narrowViewport();

const nodeTypes = { status: StatusBox, start: StartBox };
const edgeTypes = { pulse: PulsePath };

export function Drawing({
  journey,
  cards,
  drawKey = 0,
  hoverNode,
  onHover,
}: {
  journey?: JourneyTrail | null;
  cards?: readonly { lane: string }[];
  drawKey?: number;
  hoverNode?: string | null;
  onHover?: (id: string | null) => void;
}) {
  const still = useReducedMotion();
  const narrow = useMedia(NARROW);
  const coarse = useMedia("(pointer: coarse)");
  const colorMode = useColorMode();
  const scroller = useRef<HTMLDivElement>(null);
  const left = useRef(0);
  const [warm, setWarm] = useState(false);
  const [settled, setSettled] = useState(false);
  useEffect(() => {
    if (!cards || settled) return;
    const f = requestAnimationFrame(() => setSettled(true));
    return () => cancelAnimationFrame(f);
  }, [cards, settled]);
  const [ownHover, setOwnHover] = useState<string | null>(null);
  const controlled = hoverNode !== undefined;
  const hover = (controlled ? hoverNode : ownHover) ?? null;
  const setHover = useCallback(
    (id: string | null) => (controlled ? onHover?.(id) : setOwnHover(id)),
    [controlled, onHover],
  );
  const walk = useMemo(() => journey?.walk ?? [], [journey]);
  const [drawn, setDrawn] = useState(0);
  const replay = useMemo(() => ({ steps: walk.length, round: drawKey }), [walk, drawKey]);
  useEffect(() => {
    if (!replay.steps || still) return;
    setDrawn(0);
    let step = 0;
    const timer = setInterval(() => {
      step += 1;
      setDrawn(step);
      if (step >= replay.steps) clearInterval(timer);
    }, journeyStepMs(replay.steps));
    return () => clearInterval(timer);
  }, [replay, still]);
  const shown = still ? walk.length : drawn;
  const trail = useMemo<Trail>(() => {
    if (!journey || !walk.length) return null;
    const lit = trailLit(walk, shown);
    return { ...lit, visits: journey.visits, now: shown > 0 ? walk[Math.min(shown, walk.length) - 1] : null };
  }, [journey, walk, shown]);

  useEffect(() => {
    const el = scroller.current;
    if (narrow && el) el.scrollLeft = (el.scrollWidth - el.clientWidth) / 2;
  }, [narrow]);

  const nodes = useMemo<Node[]>(
    () => [
      {
        id: FLOW_START.id,
        type: "start",
        position: { x: FLOW_START.x - 8, y: FLOW_START.y },
        data: {},
        draggable: false,
        selectable: false,
        focusable: false,
      } satisfies Node,
      ...FLOW_STATUSES.map(
        (status): StatusNode => ({
          id: status.id,
          type: "status",
          position: { x: status.x - NODE_W / 2, y: status.y },
          data: { status },
          draggable: false,
          selectable: false,
          focusable: false,
        }),
      ),
    ],
    [],
  );

  const edges = useMemo<PulseEdgeType[]>(
    () =>
      FLOW_EDGES.map((e: FlowEdge) => {
        const from = FLOW_STATUSES.find((s) => s.id === e.from);
        return {
          id: e.id,
          source: e.from,
          target: e.to,
          type: "pulse",
          data: { tone: from ? from.tone : "park", main: isMainEdge(e), from: e.from, to: e.to },
          focusable: false,
          selectable: false,
        } satisfies PulseEdgeType;
      }),
    [],
  );

  const enter = useCallback(
    (_: unknown, n: Node) => {
      setWarm(tipWarm(performance.now(), left.current));
      setHover(n.id);
    },
    [setHover],
  );
  const leave = useCallback(() => {
    left.current = performance.now();
    setHover(null);
  }, [setHover]);
  const tap = useCallback(
    (_: unknown, n: Node) => {
      if (n.type !== "status") return;
      setHover(n.id);
      requestAnimationFrame(() =>
        document
          .querySelector(`[data-tip="${CSS.escape(n.id)}"]`)
          ?.scrollIntoView({ block: "nearest", inline: "nearest", behavior: still ? "auto" : "smooth" }),
      );
    },
    [setHover, still],
  );
  const highlight = useMemo<Highlight>(
    () => ({ hover, setHover, still, trail, counts: statusCounts(cards ?? []) }),
    [hover, setHover, still, trail, cards],
  );

  const view = flowView(narrow, coarse);
  const size: CSSProperties = narrow ? { width: NARROW_VIEW.width, height: NARROW_VIEW.height } : {};

  return (
    <div ref={scroller} className={`flow-scroll${narrow ? " narrow" : ""}`}>
      <div
        className="flow-canvas"
        data-warm={warm || undefined}
        data-settled={settled || undefined}
        style={{ ["--flow-node-h" as string]: `${NODE_H}px`, ...size } as CSSProperties}
      >
        <FlowHighlight.Provider value={highlight}>
          <ReactFlowProvider>
            <ReactFlow
              key={narrow ? "narrow" : "wide"}
              nodes={nodes}
              edges={edges}
              nodeTypes={nodeTypes}
              edgeTypes={edgeTypes}
              {...view}
              nodesDraggable={false}
              nodesConnectable={false}
              nodesFocusable={false}
              edgesFocusable={false}
              elementsSelectable={false}
              onNodeMouseEnter={enter}
              onNodeMouseLeave={leave}
              onNodeClick={tap}
              onPaneClick={leave}
              forceColorMode={colorMode}
              proOptions={{ hideAttribution: false }}
            >
              <Background variant={BackgroundVariant.Dots} gap={26} size={1} color="var(--line)" />
            </ReactFlow>
          </ReactFlowProvider>
        </FlowHighlight.Provider>
      </div>
    </div>
  );
}

const PILL_BY_TONE: Record<FlowTone, string> = { go: "human", wait: "warning", work: "agent", park: "" };
const pillFor = (status: string, fallback: string) => {
  const tone = FLOW_STATUSES.find((f) => f.id === status)?.tone;
  return tone ? PILL_BY_TONE[tone] : fallback;
};

function Statuses() {
  const { board } = useLive();
  const t = board?.tickets;
  const sets: StatusSets | null = t ? { waiting: t.each, working: t.working, done: t.done } : null;
  const custom = sets ? !isAgentStack(sets) : false;
  return (
    <section className="panel" id="statuses">
      <PanelHead icon="layers" title="Statuses">
        <span className="sub">
          {custom ? "from config.json" : "the agent stack's own: set statuses in config.json to use yours"}
        </span>
      </PanelHead>
      <ul className="health statuses">
        {!sets ? (
          <SkelItems n={3} />
        ) : (
          [
            ...STATUS_GROUPS.map((g) => ({ ...g, list: sets[g.key], cls: STATUS_PILL[g.key] })),
            {
              key: "other",
              label: "In between",
              does: "Queued for a droid or between two steps: nothing to do, and no machine holds the card yet.",
              list: otherStatuses(sets),
              cls: "",
            },
          ].map((g) => (
            <li key={g.key}>
              <div>
                <div className="name">
                  {g.label} <span className="sub">{g.list.length}</span>
                </div>
                <div className="sub">{g.does}</div>
              </div>
              <div className="right flow-right">
                {g.list.length ? (
                  g.list.map((s) => (
                    <Pill key={s} cls={pillFor(s, g.cls)} dot={false}>
                      {s}
                    </Pill>
                  ))
                ) : (
                  <span className="sub">none</span>
                )}
              </div>
            </li>
          ))
        )}
        {custom ? (
          <li>
            <div className="sub">
              The drawing above is the agent stack&apos;s own flow: your statuses are the ones listed here.
            </div>
          </li>
        ) : null}
      </ul>
    </section>
  );
}

export function FlowPage() {
  const { board } = useLive();
  return (
    <>
      <div className="panel">
        <PanelHead icon="gauge" title="Card flow">
          <span className="sub">
            hover or tap a status for what it means: the bright path is the usual route from triage to closed
          </span>
        </PanelHead>
        <Drawing cards={board?.work?.cards} />
      </div>
      <Statuses />
    </>
  );
}
