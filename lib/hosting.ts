export const HOSTING_KINDS = ["local", "vercel", "kamal", "fly", "netlify", "railway", "render"] as const;

export type HostingKind = (typeof HOSTING_KINDS)[number];

const LABELS: Record<HostingKind, string> = {
  local: "Local",
  vercel: "Vercel",
  kamal: "Kamal",
  fly: "Fly.io",
  netlify: "Netlify",
  railway: "Railway",
  render: "Render",
};

export const hostingLabel = (value: unknown): string | null =>
  typeof value === "string" && value in LABELS ? LABELS[value as HostingKind] : null;

export const hostingWords = (facts: (string | null | undefined)[]): string | null =>
  [...new Set(facts.filter((f): f is string => Boolean(f)))].join(" · ") || null;

export const flat = (name: string) => name.toLowerCase().replace(/[^a-z0-9]/g, "");
