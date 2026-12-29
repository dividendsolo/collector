import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const root = path.join(__dirname, "..");
const ai = readFileSync(path.join(root, "components", "ai.tsx"), "utf8");
const chain = ai.slice(ai.indexOf("function FallbackChain"));
const save = chain.slice(chain.indexOf("const save = async"), chain.indexOf("const shown ="));
describe("Dropping a fallback-chain entry animates into its new order", () => {
  it("shows the pending order until the save settles", () => {
    expect(chain).toContain("const [order, setOrder] = useState<string[] | null>(null);");
    expect(chain).toContain("const shown = order ?? chain;");
    expect(chain).toContain("{shown.map((slug, i) => (");
  });

  it("runs the pointer drop inside a view transition and clears the preview on every path", () => {
    expect(chain).toContain("const next = moved(chain, start, i);");
    expect(chain).toContain("withViewTransition(() => setOrder(next));");
    expect(chain).toContain("save(next);");
    expect(save.match(/setOrder\(null\)/g)?.length).toBe(3);
    expect(save).toContain("await mutate();\n    setOrder(null);");
  });

  it("leaves the keyboard reorder instant", () => {
    const keys = chain.slice(chain.indexOf("onKeyDown="), chain.indexOf('<span className="grip"'));
    expect(keys).toContain("save(moved(chain, i, to));");
    expect(keys).not.toContain("withViewTransition");
  });

  it("names each item for the transition", () => {
    expect(chain).toContain(
      'style={{ viewTransitionName: transitionName("fallback", `${machine}-${profile.name}-${slug}`, 0) }}',
    );
    expect(ai).toContain('import { transitionName } from "@/lib/view-transition";');
    expect(ai).toContain('import { withViewTransition } from "./view-transition";');
  });
});
