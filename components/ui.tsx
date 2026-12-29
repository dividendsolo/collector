"use client";

import { Fragment, type ReactNode, useSyncExternalStore } from "react";
import { moneyParts } from "@/lib/format";

export type IconName =
  | "logo"
  | "alert"
  | "check"
  | "play"
  | "clock"
  | "bot"
  | "term"
  | "home"
  | "dash"
  | "layers"
  | "globe"
  | "server"
  | "activity"
  | "receipt"
  | "brief"
  | "doc"
  | "inbox"
  | "list"
  | "chev"
  | "arrow"
  | "back"
  | "eye"
  | "eye-off"
  | "shield"
  | "split"
  | "x"
  | "gauge"
  | "gear"
  | "wrench"
  | "retry"
  | "pencil"
  | "trash"
  | "send"
  | "builder"
  | "reviewer"
  | "foreman"
  | "crew"
  | "gate"
  | "sun"
  | "moon"
  | "monitor"
  | "ai-anthropic"
  | "ai-nous"
  | "ai-kimi"
  | "ai-minimax"
  | "ai-xai";

const ICON_CLASS = "i app-i crew-i priority-tasks-i running-i theme-i waiting-i";

export const Icon = ({ name, className }: { name: IconName; className?: string }) => (
  <svg className={className ?? ICON_CLASS} aria-hidden="true">
    <use href={`#i-${name}`} />
  </svg>
);

export function Sprite() {
  return (
    <svg width="0" height="0" style={{ position: "absolute" }} aria-hidden="true">
      <symbol id="i-logo" viewBox="0 0 24 24">
        <circle cx="12" cy="12" r="9" />
        <circle cx="12" cy="12" r="5" />
        <circle cx="12" cy="12" r="1" />
      </symbol>
      <symbol id="i-alert" viewBox="0 0 24 24">
        <path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z" />
        <path d="M12 9v4M12 17h.01" />
      </symbol>
      <symbol id="i-check" viewBox="0 0 24 24">
        <circle cx="12" cy="12" r="9" />
        <path d="m8.5 12 2.5 2.5 4.5-5" />
      </symbol>
      <symbol id="i-play" viewBox="0 0 24 24">
        <circle cx="12" cy="12" r="9" />
        <path d="m10 8.5 5 3.5-5 3.5z" />
      </symbol>
      <symbol id="i-clock" viewBox="0 0 24 24">
        <circle cx="12" cy="12" r="9" />
        <path d="M12 7v5l3 2" />
      </symbol>
      <symbol id="i-bot" viewBox="0 0 24 24">
        <rect x="4" y="8" width="16" height="12" rx="3" />
        <path d="M12 4v4M9 14h.01M15 14h.01" />
      </symbol>
      <symbol id="i-term" viewBox="0 0 24 24">
        <path d="m5 8 4 4-4 4M12 16h7" />
      </symbol>
      <symbol id="i-home" viewBox="0 0 24 24">
        <path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z" />
      </symbol>
      <symbol id="i-dash" viewBox="0 0 24 24">
        <rect x="3" y="3" width="7" height="9" rx="1" />
        <rect x="14" y="3" width="7" height="5" rx="1" />
        <rect x="14" y="12" width="7" height="9" rx="1" />
        <rect x="3" y="16" width="7" height="5" rx="1" />
      </symbol>
      <symbol id="i-layers" viewBox="0 0 24 24">
        <path d="m12 2 9 5-9 5-9-5z" />
        <path d="m3 12 9 5 9-5M3 17l9 5 9-5" />
      </symbol>
      <symbol id="i-globe" viewBox="0 0 24 24">
        <circle cx="12" cy="12" r="9" />
        <path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18" />
      </symbol>
      <symbol id="i-server" viewBox="0 0 24 24">
        <rect x="3" y="4" width="18" height="7" rx="2" />
        <rect x="3" y="13" width="18" height="7" rx="2" />
        <path d="M7 7.5h.01M7 16.5h.01" />
      </symbol>
      <symbol id="i-activity" viewBox="0 0 24 24">
        <path d="M22 12h-4l-3 9L9 3l-3 9H2" />
      </symbol>
      <symbol id="i-receipt" viewBox="0 0 24 24">
        <path d="M5 3v18l2-1.5L9 21l2-1.5 2 1.5 2-1.5 2 1.5 2-1.5V3l-2 1.5L15 3l-2 1.5L11 3 9 4.5 7 3z" />
        <path d="M9 9h6M9 13h6" />
      </symbol>
      <symbol id="i-brief" viewBox="0 0 24 24">
        <rect x="3" y="7" width="18" height="13" rx="2" />
        <path d="M9 7V5a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v2M3 13h18" />
      </symbol>
      <symbol id="i-doc" viewBox="0 0 24 24">
        <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" />
        <path d="M14 3v5h5M9 13h6M9 17h6" />
      </symbol>
      <symbol id="i-inbox" viewBox="0 0 24 24">
        <path d="M4.5 4h15l1.5 9v5a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-5z" />
        <path d="M3 13h5l1.5 3h5L16 13h5" />
      </symbol>
      <symbol id="i-list" viewBox="0 0 24 24">
        <path d="M9 6h11M9 12h11M9 18h11" />
        <path d="m3 6 1 1 2-2M3 12l1 1 2-2M3 18l1 1 2-2" />
      </symbol>
      <symbol id="i-back" viewBox="0 0 24 24">
        <path d="M19 12H5m6-6-6 6 6 6" />
      </symbol>
      <symbol id="i-arrow" viewBox="0 0 24 24">
        <path d="M5 12h14" />
        <path d="m13 6 6 6-6 6" />
      </symbol>
      <symbol id="i-chev" viewBox="0 0 24 24">
        <path d="m9 6 6 6-6 6" />
      </symbol>
      <symbol id="i-eye" viewBox="0 0 24 24">
        <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z" />
        <circle cx="12" cy="12" r="3" />
      </symbol>
      <symbol id="i-eye-off" viewBox="0 0 24 24">
        <path d="M10.6 5.1A10 10 0 0 1 12 5c6.5 0 10 7 10 7a17 17 0 0 1-2.2 3.1M6.6 6.6A17 17 0 0 0 2 12s3.5 7 10 7a10 10 0 0 0 5.4-1.6M9.9 9.9a3 3 0 0 0 4.2 4.2M3 3l18 18" />
      </symbol>
      <symbol id="i-x" viewBox="0 0 24 24">
        <path d="M6 6l12 12M18 6 6 18" />
      </symbol>
      <symbol id="i-sun" viewBox="0 0 24 24">
        <circle cx="12" cy="12" r="4" />
        <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
      </symbol>
      <symbol id="i-moon" viewBox="0 0 24 24">
        <path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z" />
      </symbol>
      <symbol id="i-monitor" viewBox="0 0 24 24">
        <rect x="2" y="4" width="20" height="13" rx="2" />
        <path d="M8 21h8M12 17v4" />
      </symbol>
      <symbol id="i-gauge" viewBox="0 0 24 24">
        <path d="M12 14l4-4" />
        <path d="M3.3 17a9 9 0 1 1 17.4 0" />
      </symbol>
      <symbol id="i-retry" viewBox="0 0 24 24">
        <path d="M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8" />
        <path d="M21 3v5h-5" />
      </symbol>
      <symbol id="i-wrench" viewBox="0 0 24 24">
        <path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z" />
      </symbol>
      <symbol id="i-send" viewBox="0 0 24 24">
        <path d="m22 2-7 20-4-9-9-4Z" />
        <path d="M22 2 11 13" />
      </symbol>
      <symbol id="i-pencil" viewBox="0 0 24 24">
        <path d="M12 20h9" />
        <path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z" />
      </symbol>
      <symbol id="i-trash" viewBox="0 0 24 24">
        <path d="M3 6h18" />
        <path d="M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2" />
        <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" />
      </symbol>
      <symbol id="i-gear" viewBox="0 0 24 24">
        <circle cx="12" cy="12" r="3" />
        <path d="M19.4 15a1.7 1.7 0 0 0 .34 1.87l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.7 1.7 0 0 0-1.87-.34 1.7 1.7 0 0 0-1.03 1.56V21a2 2 0 1 1-4 0v-.09A1.7 1.7 0 0 0 8.9 19.3a1.7 1.7 0 0 0-1.87.34l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.7 1.7 0 0 0 4.7 15a1.7 1.7 0 0 0-1.56-1.03H3a2 2 0 1 1 0-4h.09A1.7 1.7 0 0 0 4.7 8.9a1.7 1.7 0 0 0-.34-1.87l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.7 1.7 0 0 0 9 4.6a1.7 1.7 0 0 0 1.03-1.56V3a2 2 0 1 1 4 0v.09A1.7 1.7 0 0 0 15.1 4.7a1.7 1.7 0 0 0 1.87-.34l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.7 1.7 0 0 0 19.4 9v.09a1.7 1.7 0 0 0 1.56 1.02H21a2 2 0 1 1 0 4h-.09a1.7 1.7 0 0 0-1.51 1z" />
      </symbol>
      <symbol id="i-shield" viewBox="0 0 24 24">
        <path d="M12 3l7 3v5c0 4.5-2.9 7.9-7 10-4.1-2.1-7-5.5-7-10V6z" />
        <path d="m9 12 2 2 4-4.5" />
      </symbol>
      <symbol id="i-split" viewBox="0 0 24 24">
        <path d="M16 3h5v5" />
        <path d="M8 3H3v5" />
        <path d="M12 22v-8.3a4 4 0 0 0-1.172-2.872L3 3" />
        <path d="m15 9 6-6" />
      </symbol>
      <symbol id="i-builder" viewBox="0 0 24 24">
        <path d="m15 12-9.373 9.373a1 1 0 0 1-3.001-3L12 9" />
        <path d="m18 15 4-4" />
        <path d="m21.5 11.5-1.914-1.914A2 2 0 0 1 19 8.172v-.344a2 2 0 0 0-.586-1.414l-1.657-1.657A6 6 0 0 0 12.516 3H9l1.243 1.243A6 6 0 0 1 12 8.485V10l2 2h1.172a2 2 0 0 1 1.414.586L18.5 14.5" />
      </symbol>
      <symbol id="i-reviewer" viewBox="0 0 24 24">
        <path d="m8 11 2 2 4-4" />
        <circle cx="11" cy="11" r="8" />
        <path d="m21 21-4.3-4.3" />
      </symbol>
      <symbol id="i-foreman" viewBox="0 0 24 24">
        <path d="M10 10V5a1 1 0 0 1 1-1h2a1 1 0 0 1 1 1v5" />
        <path d="M14 6a6 6 0 0 1 6 6v3" />
        <path d="M4 15v-3a6 6 0 0 1 6-6" />
        <rect x="2" y="15" width="20" height="4" rx="1" />
      </symbol>
      <symbol id="i-crew" viewBox="0 0 24 24">
        <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
        <path d="M16 3.128a4 4 0 0 1 0 7.744" />
        <path d="M22 21v-2a4 4 0 0 0-3-3.87" />
        <circle cx="9" cy="7" r="4" />
      </symbol>
      <symbol id="i-gate" viewBox="0 0 24 24">
        <path d="M4 21V10a8 8 0 0 1 16 0v11" />
        <path d="M2 21h20M8 21v-7a4 4 0 0 1 8 0v7" />
      </symbol>
      <symbol id="i-ai-anthropic" viewBox="0 0 24 24">
        <path d="M7.6 4h3.2l5.6 16h-3.3l-1.2-3.6H6.7L5.5 20H2.2z" />
        <path d="M7.6 13.2h3.4L9.3 7.9z" />
      </symbol>
      <symbol id="i-ai-nous" viewBox="0 0 24 24">
        <circle cx="12" cy="12" r="8.5" />
        <path d="M8.5 16V8l7 8V8" />
      </symbol>
      <symbol id="i-ai-kimi" viewBox="0 0 24 24">
        <path d="M12 3a9 9 0 1 0 8.5 11.9A7 7 0 0 1 12 3z" />
      </symbol>
      <symbol id="i-ai-minimax" viewBox="0 0 24 24">
        <path d="M4 18V7l4 6 4-6 4 6 4-6v11" />
      </symbol>
      <symbol id="i-ai-xai" viewBox="0 0 24 24">
        <path d="M5 19 19 5M5 5l5.5 5.5M13.5 13.5 19 19" />
      </symbol>
    </svg>
  );
}

export function PanelHead({
  icon,
  title,
  children,
  iconClass,
}: {
  icon: IconName;
  title?: string;
  children?: ReactNode;
  iconClass?: string;
}) {
  return (
    <div className="panel-head ai-panel-head analytics-panel-head channels-panel-head pages-panel-head roast-panel-head">
      <Icon name={icon} className={iconClass ? `${ICON_CLASS} ${iconClass}` : undefined} />
      {title ? <h2>{title}</h2> : null}
      {children}
    </div>
  );
}

export const Count = ({
  n,
  hot,
  hidden,
  title,
}: {
  n: number | string;
  hot?: boolean;
  hidden?: boolean;
  title?: string;
}) => (
  <span className={`count inbox-count running-count${hot ? " hot" : ""}`} hidden={hidden} title={title}>
    {n}
  </span>
);

export const Pill = ({ cls = "", dot = true, children }: { cls?: string; dot?: boolean; children: ReactNode }) => (
  <span
    className={`pill card-tip-pill cron-pill journey-pill network-pill pages-pill projects-pill running-pill waiting-pill ${cls}`.trim()}
  >
    {dot && <span className="dot network-dot pages-dot settings-dot" />}
    {children}
  </span>
);

export const PriorityPill = ({ priority }: { priority?: string | null }) =>
  priority ? (
    <span
      className={
        priority === "P0"
          ? "pill card-tip-pill cron-pill journey-pill network-pill pages-pill projects-pill running-pill waiting-pill failed"
          : "pill card-tip-pill cron-pill journey-pill network-pill pages-pill projects-pill running-pill waiting-pill"
      }
    >
      {priority}
    </span>
  ) : (
    <span className="faint">{"\u2014"}</span>
  );

export const Ext = ({
  href,
  className,
  children,
  title,
}: {
  href: string;
  className?: string;
  children: ReactNode;
  title?: string;
}) => (
  <a className={className} href={href} target="_blank" rel="noopener" title={title}>
    {children}
  </a>
);

export const Dash = () => (
  <span className="sub analytics-sub inbox-sub pages-sub roast-sub running-sub services-sub waiting-sub">—</span>
);

export const SkelRows = ({ n, cols }: { n: number; cols: number }) => (
  <>
    {Array.from({ length: n }, (_, i) => (
      <tr className="skel-row services-skel-row" key={i}>
        {Array.from({ length: cols }, (_, k) => (
          <td key={k}>
            <span className="skel ui-skel short" />
          </td>
        ))}
      </tr>
    ))}
  </>
);
export const SkelItems = ({ n }: { n: number }) => (
  <>
    {Array.from({ length: n }, (_, i) => (
      <li className="skel-row services-skel-row" key={i}>
        <div>
          <span className="skel ui-skel w1" />
          <span className="skel ui-skel w2" />
        </div>
        <span className="skel ui-skel w3" />
      </li>
    ))}
  </>
);
export const SkelStat = ({ bar }: { bar?: boolean }) => (
  <div className="stat ai-stat">
    <span className="skel ui-skel short" />
    <span className="skel ui-skel w1" style={{ height: 20 }} />
    {bar && <div className="bar ai-bar" />}
  </div>
);
export const SkelPlans = () => (
  <>
    {[0, 1].map((i) => (
      <div className="plan skel-row services-skel-row" key={i}>
        <div className="plan-head">
          <span className="skel ui-skel w1" />
        </div>
        <div className="stats ai-stats">
          <SkelStat bar />
          <SkelStat bar />
        </div>
      </div>
    ))}
  </>
);

const blurSubs = new Set<() => void>();
function readBlur() {
  try {
    return localStorage.getItem("collector.blurMoney") === "1";
  } catch {
    return false;
  }
}
let blurOn: boolean | null = null;
export function setBlur(on: boolean) {
  blurOn = on;
  document.body.classList.toggle("blur-money", on);
  try {
    localStorage.setItem("collector.blurMoney", on ? "1" : "0");
  } catch {}
  for (const f of blurSubs) f();
}
const getBlur = () => {
  if (blurOn === null) {
    blurOn = readBlur();
    document.body.classList.toggle("blur-money", blurOn);
  }
  return blurOn;
};
const subBlur = (f: () => void) => {
  blurSubs.add(f);
  return () => {
    blurSubs.delete(f);
  };
};

export function BlurToggle() {
  const on = useSyncExternalStore(subBlur, getBlur, () => false);
  return (
    <button
      className="blur-toggle ui-blur-toggle"
      type="button"
      aria-pressed={on}
      title={on ? "Show the amounts" : "Blur the amounts"}
      onClick={() => setBlur(!on)}
    >
      <Icon name={on ? "eye-off" : "eye"} />
    </button>
  );
}

export const Money = ({ children }: { children: ReactNode }) => <span className="money">{children}</span>;

export const BlurText = ({ text }: { text: string }) => (
  <>
    {moneyParts(text).map((p, i) =>
      p.money ? <Money key={i}>{p.text}</Money> : <Fragment key={i}>{p.text}</Fragment>,
    )}
  </>
);
