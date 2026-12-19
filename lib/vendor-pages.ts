export interface StatusPage {
  slug: string;
  kind: "github" | "ai" | "service";
  name: string;
  url: string;
  criticality: string;
  feed?: string;
  probe?: string;
}

export const STATUS_PAGES: StatusPage[] = [
  { slug: "github", kind: "github", name: "GitHub", url: "https://www.githubstatus.com", criticality: "critical" },
  { slug: "anthropic", kind: "ai", name: "Claude", url: "https://status.claude.com", criticality: "high" },
  {
    slug: "nous",
    kind: "ai",
    name: "Nous",
    url: "https://inference-api.nousresearch.com/v1/models",
    criticality: "high",
    probe: "https://inference-api.nousresearch.com/v1/models",
  },
  { slug: "minimax", kind: "ai", name: "MiniMax", url: "https://status.minimaxi.com", criticality: "high" },
  { slug: "kimi-coding", kind: "ai", name: "Kimi", url: "https://status.moonshot.cn", criticality: "high" },
  {
    slug: "x",
    kind: "service",
    name: "X API",
    url: "https://docs.x.com/status",
    criticality: "medium",
    feed: "https://developer.x.com/api/status",
  },
  { slug: "vercel", kind: "service", name: "Vercel", url: "https://www.vercel-status.com", criticality: "critical" },
  {
    slug: "cloudflare",
    kind: "service",
    name: "Cloudflare",
    url: "https://www.cloudflarestatus.com",
    criticality: "critical",
  },
];

export interface ChosenAnswers {
  github: boolean;
  ai: string[];
  services: string[];
}

export const statusPagesFor = (chosen: ChosenAnswers): StatusPage[] =>
  STATUS_PAGES.filter((page) =>
    page.kind === "github"
      ? chosen.github
      : page.kind === "ai"
        ? chosen.ai.includes(page.slug)
        : chosen.services.includes(page.slug),
  );
