export type MotionToken = { readonly css: string; readonly value: string };

export const MOTION = {
  easeOut: { css: "--ease-out", value: "cubic-bezier(0.23, 1, 0.32, 1)" },
  easeInOut: { css: "--ease-in-out", value: "cubic-bezier(0.77, 0, 0.175, 1)" },
  hover: { css: "--duration-hover", value: "0.15s" },
  enter: { css: "--duration-enter", value: "0.18s" },
  pageIn: { css: "--duration-page-in", value: "0.25s" },
  tip: { css: "--duration-tip", value: "125ms" },
  fade: { css: "--duration-fade", value: "150ms" },
  press: { css: "--duration-press", value: "160ms" },
  glide: { css: "--duration-glide", value: "200ms" },
  handoff: { css: "--duration-handoff", value: "240ms" },
  flash: { css: "--duration-flash", value: "250ms" },
  live: { css: "--duration-live", value: "2s" },
  jump: { css: "--duration-jump", value: "1.6s" },
} as const satisfies Record<string, MotionToken>;

export const INSET = {
  top: { css: "--inset-top", value: "env(safe-area-inset-top, 0px)" },
  right: { css: "--inset-right", value: "env(safe-area-inset-right, 0px)" },
  bottom: { css: "--inset-bottom", value: "env(safe-area-inset-bottom, 0px)" },
  left: { css: "--inset-left", value: "env(safe-area-inset-left, 0px)" },
} as const satisfies Record<string, MotionToken>;

export const TRANSITION = {
  waitingRows: { css: "--view-waiting-rows", value: "waiting-rows" },
  waitingHead: { css: "--view-waiting-head", value: "waiting-head" },
  ackedRule: { css: "--view-acked-rule", value: "acked-rule" },
  proposalLanes: { css: "--view-proposal-lanes", value: "proposal-lanes" },
  inboxRows: { css: "--view-inbox-rows", value: "inbox-rows" },
  inboxHead: { css: "--view-inbox-head", value: "inbox-head" },
} as const satisfies Record<string, MotionToken>;

export const TRANSITION_EMPTY = "attention-empty";

const TOKENS = [...Object.values(MOTION), ...Object.values(INSET), ...Object.values(TRANSITION)];

export const ref = (token: MotionToken) => `var(${token.css})`;

export const motionCss = () => `:root {\n${TOKENS.map((token) => `  ${token.css}: ${token.value};`).join("\n")}\n}\n`;
