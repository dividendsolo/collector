import { describe, expect, it } from "vitest";
import { PAGE_CSS } from "./page-css";

const css = PAGE_CSS;

const blocks = () => {
  const out: string[] = [];
  const marker = "@media (prefers-reduced-motion: reduce) {";
  let at = css.indexOf(marker);
  while (at > -1) {
    const end = css.indexOf("\n  }\n", at);
    out.push(css.slice(at, end === -1 ? css.length : end));
    at = css.indexOf(marker, at + marker.length);
  }
  return out;
};

const reduced = (rule: string) => blocks().some((block) => new RegExp(rule).test(block));

describe("reduced motion keeps opacity and color fades (collector#115)", () => {
  it("keeps the brief tick fade", () => {
    expect(reduced("\\.brief-body \\.tick-body \\{")).toBe(false);
    expect(css).toMatch(
      /\.brief-body \.tick-body \{[^}]*transition: opacity var\(--duration-glide\) var\(--ease-out\);/,
    );
  });

  it("keeps the weekly tip fade, dropping only the dot's size transition", () => {
    expect(reduced("\\.wk-tip \\{\\s*transition: opacity var\\(--duration-tip\\) var\\(--ease-out\\);")).toBe(true);
    expect(reduced("\\.wk-dot-pt \\{\\s*transition: fill 120ms ease;")).toBe(true);
  });

  it("keeps the weekly bar filter transition", () => {
    expect(reduced("\\.wk-bar \\{")).toBe(false);
  });

  it("keeps the channel slice fade", () => {
    expect(reduced("\\.ch-slice \\{")).toBe(false);
  });

  it("keeps the crew segment and part fades while the live pulse stays off", () => {
    expect(reduced("\\.crew-seg::after \\{")).toBe(false);
    expect(reduced("\\.crew-part::after \\{")).toBe(false);
    expect(reduced("\\.crew-seg\\.now::after \\{\\s*animation: none;")).toBe(true);
    expect(reduced("\\.crew-part\\.now::after \\{\\s*animation: none;")).toBe(true);
  });

  it("keeps the update button color fade while the press transform stays off", () => {
    expect(
      reduced(
        "\\.update-button \\{\\s*transition:\\s*border-color var\\(--duration-hover\\) ease,\\s*background-color var\\(--duration-hover\\) ease;",
      ),
    ).toBe(true);
    expect(reduced("\\.update-button:active:not\\(:disabled\\) \\{\\s*transform: none;")).toBe(true);
  });
});
