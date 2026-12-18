import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { YoutubePanel } from "@/components/analytics";
import type { YoutubeWeek } from "@/lib/youtube";
import { youtubeWeeks } from "@/lib/youtube";

const day = (d: string, views: number, minutes = 0, subscribers = 0, likes = 0, comments = 0) => ({
  day: d,
  views,
  minutes,
  subscribers,
  likes,
  comments,
});

const week = (w: string, values: Partial<YoutubeWeek>): YoutubeWeek => ({
  week: w,
  views: 0,
  minutes: 0,
  subscribers: 0,
  likes: 0,
  comments: 0,
  partial: false,
  ...values,
});

describe("youtubeWeeks, the channel's days folded into Monday weeks", () => {
  it("adds each week's days, every metric on its own", () => {
    const weeks = youtubeWeeks([
      day("2026-11-02", 5, 10, 1, 0, 2),
      day("2026-11-04", 3, 6, 0, 1, 0),
      day("2026-11-09", 10, 20, 2, 1, 1),
    ]);
    expect(weeks.map((w) => w.week)).toEqual(["2026-11-02", "2026-11-09"]);
    expect(weeks[0]).toMatchObject({ views: 8, minutes: 16, subscribers: 1, likes: 1, comments: 2 });
    expect(weeks[1]).toMatchObject({ views: 10, minutes: 20, subscribers: 2, likes: 1, comments: 1 });
  });

  it("keeps a week with no view, so the line has no gap in it", () => {
    const weeks = youtubeWeeks([day("2026-11-02", 5), day("2026-11-16", 4)]);
    expect(weeks.map((w) => w.week)).toEqual(["2026-11-02", "2026-11-09", "2026-11-16"]);
    expect(weeks[1].views).toBe(0);
  });

  it("flags the last week as partial while its Sunday is still to come", () => {
    const running = youtubeWeeks([day("2026-11-02", 5), day("2026-11-04", 3)]);
    expect(running.at(-1)).toMatchObject({ week: "2026-11-02", partial: true });
    const whole = youtubeWeeks([day("2026-11-02", 5), day("2026-11-08", 3)]);
    expect(whole.at(-1)).toMatchObject({ week: "2026-11-02", partial: false });
  });

  it("marks a first week the window only half covers, so a part week sets no baseline", () => {
    const weeks = youtubeWeeks([
      { day: "2026-08-31", views: 4, likes: 0, subscribers: 0, minutes: 0 },
      { day: "2026-09-01", views: 6 },
    ]);
    expect(weeks[0]).toMatchObject({ week: "2026-08-31", partial: true, views: 10 });
    const full = youtubeWeeks([day("2026-08-31", 4), day("2026-09-06", 6)]);
    expect(full[0].partial).toBe(false);
  });

  it("skips a row whose day is not a date, and answers no week for no rows", () => {
    expect(youtubeWeeks([{ day: "last week", views: 4 }])).toEqual([]);
    expect(youtubeWeeks([])).toEqual([]);
    expect(youtubeWeeks(undefined)).toEqual([]);
  });
});

describe("the YouTube panel", () => {
  const read = {
    weeks: [week("2026-11-02", { views: 40, subscribers: 1 }), week("2026-11-09", { views: 84, subscribers: 2 })],
  };

  it("draws the channel's views a week as the sites' line, with a dot per week", () => {
    const html = renderToStaticMarkup(createElement(YoutubePanel, { read }));
    expect(html).toContain("wk-line");
    expect([...html.matchAll(/<circle class="wk-dot-pt"/g)]).toHaveLength(2);
    expect(html).toContain("Views a week, Nov 2 to Nov 9, 124 in total.");
    expect(html).toContain("<strong>84</strong> views");
  });

  it("puts the 3 months' views, subscribers and comments in the head, each with its change", () => {
    const html = renderToStaticMarkup(createElement(YoutubePanel, { read }));
    expect(html).toContain("<strong>124</strong> views");
    expect(html).toContain("<strong>3</strong> subscribers");
    expect(html).toContain("<strong>0</strong> comments");
    expect(html).toContain("40 → 84 · +110% · +110% a week");
  });

  it("starts the change at the first full week the window covers", () => {
    const clipped = {
      weeks: [
        week("2026-08-31", { views: 241, partial: true }),
        week("2026-09-07", { views: 413 }),
        week("2026-11-30", { views: 26 }),
      ],
    };
    const html = renderToStaticMarkup(createElement(YoutubePanel, { read: clipped }));
    expect(html).toContain("413 → 26");
    expect(html).not.toContain("241 → 26");
  });

  it("marks a part last week with the caller's own flag, not only the calendar's", () => {
    const running = { weeks: [week("2026-11-02", { views: 40 }), week("2026-11-09", { views: 6, partial: true })] };
    const html = renderToStaticMarkup(createElement(YoutubePanel, { read: running }));
    expect(html).toContain("wk-partial");
    expect(html).toContain("this week so far");
  });

  it("shows the read's reason instead of an empty chart", () => {
    const html = renderToStaticMarkup(
      createElement(YoutubePanel, { read: { weeks: [], error: "youtube.channel is not in config.json" } }),
    );
    expect(html).toContain("youtube.channel is not in config.json");
    expect(html).not.toContain("wk-line");
  });

  it("reads as a skeleton until the first answer", () => {
    const html = renderToStaticMarkup(createElement(YoutubePanel, { read: undefined }));
    expect(html).toContain("aria-busy");
    expect(html).not.toContain("wk-line");
  });
});
