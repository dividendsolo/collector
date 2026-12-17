import { dayName, type WeekCard } from "@/lib/week";

export const WEEK_WIDTH = 1600;

export const WEEK_HEIGHT = 900;

export interface WeekTokens {
  bg: string;
  panel: string;
  line: string;
  text: string;
  muted: string;
  faint: string;
  blue: string;
  sans: string;
  mono: string;
}

const TOKENS: [keyof WeekTokens, string][] = [
  ["bg", "--bg"],
  ["panel", "--panel"],
  ["line", "--line"],
  ["text", "--text"],
  ["muted", "--muted"],
  ["faint", "--faint"],
  ["blue", "--blue"],
  ["sans", "--sans"],
  ["mono", "--mono"],
];

export function weekTokens(el: Element): WeekTokens {
  const cs = getComputedStyle(el);
  const out = {} as WeekTokens;
  for (const [key, name] of TOKENS) out[key] = cs.getPropertyValue(name).trim();
  return out;
}

const PAD = 72;

const font = (weight: number, px: number, family: string) => `${weight} ${px}px ${family}`;

const thousands = (n: number) => n.toLocaleString();

function clipped(ctx: CanvasRenderingContext2D, text: string, max: number): string {
  if (ctx.measureText(text).width <= max) return text;
  let cut = text;
  while (cut.length > 1 && ctx.measureText(`${cut}…`).width > max) cut = cut.slice(0, -1);
  return `${cut.trimEnd()}…`;
}

const round = (ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) => {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
};

interface Cell {
  label: string;
  value: number;
  sub: string;
}

const cells = (card: WeekCard): Cell[] => [
  {
    label: "Contributions",
    value: card.contributions,
    sub: card.busiest ? `busiest ${dayName(card.busiest.date)}, ${thousands(card.busiest.count)}` : "none this week",
  },
  { label: "Commits", value: card.commits, sub: `in ${card.commitRepos} ${card.commitRepos === 1 ? "repo" : "repos"}` },
  { label: "PRs opened", value: card.prsOpened, sub: `${thousands(card.prsMerged)} merged` },
  { label: "Cards opened", value: card.cardsOpened, sub: `${thousands(card.cardsClosed)} closed` },
];

export function drawWeekCard(canvas: HTMLCanvasElement, card: WeekCard, t: WeekTokens) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  ctx.clearRect(0, 0, WEEK_WIDTH, WEEK_HEIGHT);
  ctx.fillStyle = t.bg;
  ctx.fillRect(0, 0, WEEK_WIDTH, WEEK_HEIGHT);
  const right = WEEK_WIDTH - PAD;

  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  ctx.letterSpacing = "3px";
  ctx.fillStyle = t.blue;
  ctx.font = font(600, 20, t.sans);
  ctx.fillText("WEEK IN CODE", PAD, 104);
  ctx.letterSpacing = "0px";

  ctx.textAlign = "right";
  ctx.fillStyle = t.text;
  ctx.font = font(600, 26, t.sans);
  ctx.fillText(`@${card.login}`, right, 100);
  ctx.fillStyle = t.faint;
  ctx.font = font(400, 20, t.sans);
  ctx.fillText(card.range, right, 136);

  ctx.strokeStyle = t.line;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(PAD, 176.5);
  ctx.lineTo(right, 176.5);
  ctx.stroke();

  ctx.textAlign = "left";
  const col = (WEEK_WIDTH - PAD * 2) / 4;
  cells(card).forEach((cell, i) => {
    const x = PAD + i * col;
    ctx.fillStyle = t.text;
    ctx.font = font(500, 92, t.mono);
    ctx.fillText(thousands(cell.value), x, 300);
    ctx.fillStyle = t.muted;
    ctx.font = font(500, 20, t.sans);
    ctx.fillText(cell.label, x, 344);
    ctx.fillStyle = t.faint;
    ctx.font = font(400, 18, t.sans);
    ctx.fillText(clipped(ctx, cell.sub, col - 24), x, 376);
  });

  const chart = { x: PAD, y: 410, w: WEEK_WIDTH - PAD * 2, h: 300 };
  ctx.fillStyle = t.panel;
  round(ctx, chart.x, chart.y, chart.w, chart.h, 10);
  ctx.fill();
  ctx.strokeStyle = t.line;
  ctx.stroke();

  const base = chart.y + chart.h - 62;
  const top = chart.y + 46;
  const peak = Math.max(1, ...card.days.map((d) => d.count));
  const slot = (chart.w - 56) / card.days.length;
  const barW = Math.min(120, slot * 0.62);
  ctx.strokeStyle = t.line;
  ctx.beginPath();
  ctx.moveTo(chart.x + 28, base + 0.5);
  ctx.lineTo(chart.x + chart.w - 28, base + 0.5);
  ctx.stroke();
  card.days.forEach((day, i) => {
    const cx = chart.x + 28 + slot * i + slot / 2;
    const h = day.count ? Math.max(4, ((base - top) * day.count) / peak) : 3;
    ctx.fillStyle = day.count ? t.blue : t.line;
    round(ctx, cx - barW / 2, base - h, barW, h, 4);
    ctx.fill();
    ctx.textAlign = "center";
    ctx.fillStyle = t.muted;
    ctx.font = font(500, 20, t.mono);
    ctx.fillText(thousands(day.count), cx, base - h - 14);
    ctx.fillStyle = t.faint;
    ctx.font = font(400, 18, t.sans);
    ctx.fillText(dayName(day.date), cx, base + 28);
  });
  ctx.textAlign = "left";

  const gaps = 56;
  const repoW = (WEEK_WIDTH - PAD * 2 - gaps) / 2;
  if (!card.repos.length) {
    ctx.fillStyle = t.faint;
    ctx.font = font(400, 20, t.sans);
    ctx.fillText("No merged pull requests this week.", PAD, 796);
  }
  card.repos.forEach((repo, i) => {
    const x = PAD + i * (repoW + gaps);
    ctx.fillStyle = t.text;
    ctx.font = font(600, 26, t.sans);
    const name = clipped(ctx, repo.name, repoW - 170);
    ctx.fillText(name, x, 790);
    const after = x + ctx.measureText(name).width + 14;
    ctx.fillStyle = t.blue;
    ctx.font = font(500, 22, t.mono);
    ctx.fillText(`${thousands(repo.merged)} merged`, after, 790);
    repo.prs.slice(0, 2).forEach((title, k) => {
      ctx.fillStyle = t.muted;
      ctx.font = font(400, 18, t.sans);
      ctx.fillText(clipped(ctx, title, repoW), x, 824 + k * 30);
    });
  });
}

export const WEEK_FONTS = [
  font(600, 20, '"Inter"'),
  font(600, 26, '"Inter"'),
  font(500, 20, '"Inter"'),
  font(400, 20, '"Inter"'),
  font(400, 18, '"Inter"'),
  font(500, 92, '"Source Code Pro"'),
  font(500, 22, '"Source Code Pro"'),
  font(500, 20, '"Source Code Pro"'),
];
