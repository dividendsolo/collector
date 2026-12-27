import { readFileSync } from "node:fs";
import path from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { PriorityRowText } from "@/components/dashboard";
import { seenKeyOf } from "@/lib/priority";
import { warnings } from "@/lib/server/warnings";

const base = { github: {}, cfg: {}, services: [], domains: [], ticketsError: null, x: null, ai: [] } as any;

const leftover = {
  repo: "beacon",
  card: 703,
  kind: "leftover",
  type: "leftover",
  name: "node fake.mjs",
  port: 8801,
  seconds: 263113,
};

describe("a card-bearing warning row carries its parts", () => {
  const found = warnings({ ...base, machines: [{ name: "buildbox", running: [leftover] }] }).find(
    (r) => r.cardRef?.number === 703,
  );
  if (!found) throw new Error("no leftover row");
  const row = found;
  const parts = row.parts;
  if (!parts) throw new Error("no parts on the row");

  it("keeps its first-seen key when the copy wording changes", () => {
    const key = seenKeyOf(row);
    expect(key).toBe("leftover|buildbox|beacon#703");
    expect(key).not.toContain(leftover.name);
    const reworded = {
      ...row,
      text: "different words entirely",
      parts: { ...parts, fact: "different words entirely" },
    };
    expect(seenKeyOf(reworded)).toBe(key);
  });

  it("renders the fact after the card jump from the parts, not the text", () => {
    const html = renderToStaticMarkup(createElement(PriorityRowText, { x: { ...row, text: "stale prose" } }));
    expect(html).not.toContain("stale prose");
    const cardAt = html.indexOf('data-card="703"');
    const factAt = html.indexOf(parts.fact);
    expect(cardAt).toBeGreaterThan(-1);
    expect(factAt).toBeGreaterThan(cardAt);
  });

  it("reads no grammar from the rendered text", () => {
    const src = readFileSync(path.join(process.cwd(), "components", "priority-tasks.tsx"), "utf8");
    expect(src).not.toContain('startsWith("has ")');
  });
});
