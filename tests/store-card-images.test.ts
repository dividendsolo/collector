import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const css = readFileSync(path.join(process.cwd(), "app", "panels", "store-card.css"), "utf8");

describe("a tall screenshot in a card comment or file (collector#91)", () => {
  it("caps the height of both attachment surfaces and keeps the ratio", () => {
    const at = css.indexOf("  .card-comment img,\n  .card-files img {");
    expect(at, "the attachment image rule exists").toBeGreaterThan(-1);
    const block = css.slice(at, css.indexOf("\n  }", at));
    expect(block).toContain("width: auto;");
    expect(block).toContain("max-width: 100%;");
    expect(block).toContain("max-height: 480px;");
    expect(block).toContain("height: auto;");
    expect(block).toContain("object-fit: contain;");
  });
});
