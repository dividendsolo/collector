export type SettingKind = "tick" | "pick" | "ticks" | "lines" | "text" | "secret" | "money";

export interface Choice {
  value: string;
  label: string;
}

export interface MoneyAnswer {
  repo: string;
  provider: string;
  key: string;
}

export type SettingValue = boolean | string | string[] | MoneyAnswer[];

export interface SettingAnswer {
  id: string;
  question: string;
  shows: string;
  kind: SettingKind;
  value: SettingValue;
  choices?: Choice[];
  note?: string;
}

export const MONEY_PROVIDERS = ["stripe", "polar"] as const;

export const NAME_OK = /^[A-Za-z][A-Za-z'.-]*$/;
export const REPO_OK = /^[\w.-]+\/[\w.-]+$/;
export const HOST_OK = /^[A-Za-z0-9._@:-]+$/;
export const SITE_OK = /^(https?:\/\/)?[\w.-]+(:\d+)?(\/\S*)?$/;
export const CHANNEL_OK = /^UC[\w-]{22}$/;

export const AI_LABELS: Record<string, string> = {
  anthropic: "Claude subscription",
  nous: "Nous",
  minimax: "MiniMax",
  "kimi-coding": "Kimi",
  "xai-oauth": "Grok",
};

export interface ServiceField {
  id: string;
  env: string;
  label: string;
  hint: string;
  shows: string;
}

export const SERVICE_FIELDS: ServiceField[] = [
  {
    id: "x",
    env: "X_BEARER_TOKEN",
    label: "X API",
    hint: "the X API app's bearer token",
    shows: "the X API's credit balance and reads this month",
  },
  {
    id: "vercel",
    env: "VERCEL_TOKEN",
    label: "Vercel",
    hint: "a Vercel access token",
    shows: "your Vercel domains' auto-renew",
  },
  {
    id: "cloudflare",
    env: "CLOUDFLARE_REGISTRAR_TOKEN",
    label: "Cloudflare",
    hint: "a Cloudflare API token with Account Registrar: Domains Read and Account Settings Read",
    shows: "your Cloudflare domains' auto-renew",
  },
  {
    id: "jog",
    env: "JOG_TOKEN",
    label: "Jog",
    hint: "a Jog personal access token",
    shows: "this month's Jog runner minutes",
  },
  {
    id: "analytics",
    env: "DATAFAST_TOKEN",
    label: "Analytics",
    hint: "a DataFast API token",
    shows: "your sites' visitors and pageviews",
  },
];

export const paymentKey = (repo: string, provider: string): string => {
  const name = (repo.split("/").pop() || "").toUpperCase().replace(/[^A-Z0-9]/g, "_");
  return provider === "polar" ? `${name}_POLAR_TOKEN` : `${name}_STRIPE_KEY`;
};
