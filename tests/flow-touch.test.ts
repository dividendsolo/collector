import { describe, expect, it } from "vitest";
import { flowView, narrowViewport } from "@/lib/flow";
import { PAGE_CSS } from "./page-css";

const css = PAGE_CSS;

const PAGE_SCROLLS = {
  panOnDrag: false,
  zoomOnScroll: false,
  zoomOnPinch: false,
  zoomOnDoubleClick: false,
  preventScrolling: false,
};

describe("the flow drawing on touch (collector#282)", () => {
  it("lets a finger scroll the page on a wide touch screen, such as a 744px iPad mini", () => {
    expect(flowView(false, true)).toMatchObject({ fitView: true, ...PAGE_SCROLLS });
  });

  it("keeps drag and zoom for a mouse on a wide screen", () => {
    const view = flowView(false, false);
    expect(view).toMatchObject({ fitView: true, minZoom: 0.25, maxZoom: 1.4 });
    for (const key of Object.keys(PAGE_SCROLLS)) expect(view).not.toHaveProperty(key);
  });

  it("keeps the fixed 0.8 viewport under 700px, with the page scrolling", () => {
    const v = narrowViewport();
    for (const coarse of [true, false]) {
      expect(flowView(true, coarse)).toMatchObject({
        defaultViewport: { x: v.x, y: v.y, zoom: v.zoom },
        minZoom: v.zoom,
        maxZoom: v.zoom,
        ...PAGE_SCROLLS,
      });
    }
  });

  it("gives the canvas touch-action pan-x pan-y on a coarse pointer, outside the layers so it beats React Flow", () => {
    const at = css.indexOf("\n@media (pointer: coarse) {\n  .flow-canvas .react-flow,");
    expect(at, "an unlayered coarse-pointer rule for the flow canvas").toBeGreaterThan(-1);
    const block = css.slice(at, css.indexOf("\n}\n", at));
    expect(block).toMatch(
      /\.flow-canvas \.react-flow__pane,\s*\.flow-canvas \.react-flow__node \{\s*touch-action: pan-x pan-y;/,
    );
    expect(block).toMatch(/\.flow-canvas \.react-flow__pane \{\s*cursor: default;/);
  });

  it("gives the narrow canvas touch-action pan-x pan-y outside the layers too", () => {
    expect(css).toMatch(
      /\n\.flow-scroll\.narrow \.react-flow__pane,\n\.flow-scroll\.narrow \.react-flow__node \{\n {2}touch-action: pan-x pan-y;/,
    );
  });
});
