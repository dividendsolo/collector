export type ChangedApp = { name: string; notice: string[]; hood: string; url?: string };
export type ChangedService = { name: string; notice: string[]; url?: string };

export type WhatChangedBrief = {
  period: string;
  summary: string;
  apps: ChangedApp[];
  services?: ChangedService[];
  quiet: string;
};

const PERIOD = /^(\d{4}-\d{2}-\d{2}) to (\d{4}-\d{2}-\d{2}),\s*(.*?)\.?$/;
const HOOD = "**Under the hood:**";
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const LINK = /^\[([^\]]+)\]\((.*)\)$/;

function heading(text: string): { name: string; url?: string } {
  const m = LINK.exec(text);
  if (!m) return { name: text };
  const name = (m[1] as string).trim();
  const url = (m[2] as string).trim();
  try {
    const parsed = new URL(url);
    if (parsed.protocol === "http:" || parsed.protocol === "https:") return { name, url };
  } catch {}
  return { name };
}

const niceDay = (iso: string) => {
  const [, month, day] = iso.split("-").map(Number);
  return month && day ? `${MONTHS[month - 1]} ${day}` : iso;
};

export function parseWhatChanged(text: string): WhatChangedBrief | null {
  let period = "";
  let summary = "";
  const apps: ChangedApp[] = [];
  const services: ChangedService[] = [];
  const quiet: string[] = [];
  let current: ChangedApp | null = null;
  let currentService: ChangedService | null = null;
  let inServices = false;
  let inQuiet = false;
  let shaped = false;
  for (const raw of text.split("\n")) {
    const line = raw.trim();
    if (line.startsWith("# ")) continue;
    if (line.startsWith("## ")) {
      const parsed = heading(line.slice(3).trim());
      const name = parsed.name;
      inQuiet = name.toLowerCase() === "no changes";
      inServices = name.toLowerCase() === "services";
      if (inQuiet || inServices) shaped = true;
      currentService = null;
      current =
        !inQuiet && !inServices ? { name, ...(parsed.url ? { url: parsed.url } : {}), notice: [], hood: "" } : null;
      if (current) apps.push(current);
      continue;
    }
    if (line.startsWith("### ")) {
      if (inServices) {
        const parsed = heading(line.slice(4).trim());
        currentService = { name: parsed.name, ...(parsed.url ? { url: parsed.url } : {}), notice: [] };
        services.push(currentService);
      }
      continue;
    }
    if (!period && !current && !inQuiet) {
      const m = PERIOD.exec(line);
      if (m) {
        period = `${niceDay(m[1] as string)} to ${niceDay(m[2] as string)}`;
        summary = m[3] as string;
      }
      continue;
    }
    if (!line) continue;
    if (line.startsWith("**What you will notice")) {
      shaped = true;
      continue;
    }
    if (inQuiet) quiet.push(line);
    else if (current && line.startsWith(HOOD)) {
      shaped = true;
      current.hood = line.slice(HOOD.length).trim();
    } else if (currentService && /^[-*] /.test(line)) currentService.notice.push(line.slice(2).trim());
    else if (current && /^[-*] /.test(line)) current.notice.push(line.slice(2).trim());
  }
  if (!period || !shaped) return null;
  return { period, summary, apps, ...(services.length ? { services } : {}), quiet: quiet.join(" ").replace(/\.$/, "") };
}
