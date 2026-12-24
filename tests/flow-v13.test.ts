import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { flowView } from "@/lib/flow";

const flow = readFileSync(path.join(process.cwd(), "components", "flow.tsx"), "utf8");

describe("the flow drawing after the React Flow 13 bump (collector#82)", () => {
  it("fits the wide drawing with a percentage padding, since a number is pixels in v13", () => {
    expect(flowView(false, false)).toMatchObject({ fitView: true, fitViewOptions: { padding: "4%" } });
  });

  it("still gives the narrow drawing its own fixed viewport, with no fitView", () => {
    expect(flowView(true, false)).not.toHaveProperty("fitViewOptions");
  });

  it("tells the canvas the app's own theme, so a light page on a dark OS stays light", () => {
    expect(flow).toMatch(/classList\.contains\("dark"\)/);
    expect(flow).toMatch(/useSyncExternalStore\(watchAppTheme, appDark/);
    expect(flow).toMatch(/forceColorMode=\{colorMode\}/);
  });
});
