import fs from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { currentFlashes, flash, flashToasts } from "@/lib/toasts";

const page = fs.readFileSync("components/settings.tsx", "utf8");
const css = fs.readFileSync("app/panels/settings.css", "utf8");

describe("the Settings page layout (collector#2013)", () => {
  it("draws no per-row note text", () => {
    expect(page).not.toContain("settings-note");
    expect(page).not.toContain("answer.note");
    expect(css).not.toContain(".settings-note");
  });

  it("puts the row text and its control in two columns", () => {
    expect(css).toMatch(/\.settings-row\s*\{[^}]*grid-template-columns:\s*minmax\(0, 1fr\) minmax\(0, 340px\)/);
  });

  it("gives every field the same width inside the control column", () => {
    expect(css).toMatch(/\.settings-field input\s*\{[^}]*flex:\s*1 1 0/);
    expect(css).toMatch(/\.settings-field textarea\s*\{[^}]*flex:\s*1 1 0/);
    expect(css).toMatch(/\.settings-control \.settings-select\s*\{[^}]*width:\s*100%/);
  });

  it("sends a good toast on save and an error toast on a refusal", () => {
    expect(page).toMatch(/flash\("good",\s*"Saved",\s*question\)/);
    expect(page).toMatch(/flash\("error",\s*"Not saved",\s*body\.why \|\| `HTTP \$\{r\.status\}`\)/);
    expect(page).toMatch(/flash\("error",\s*"Not saved",\s*e instanceof Error \? e\.message : String\(e\)\)/);
  });

  it("keeps a flash toast for four seconds, then clears it", () => {
    vi.useFakeTimers();
    try {
      const before = currentFlashes().length;
      flash("good", "Saved", "Start Collector when you log in?");
      const shown = flashToasts(currentFlashes());
      expect(shown.length).toBe(before + 1);
      expect(shown[shown.length - 1]).toMatchObject({
        level: "good",
        title: "Saved",
        text: "Start Collector when you log in?",
        noDot: true,
      });
      vi.advanceTimersByTime(4000);
      expect(currentFlashes()).toHaveLength(before);
    } finally {
      vi.useRealTimers();
    }
  });
});
