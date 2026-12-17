export type ChangedApp = { name: string; notice: string[]; hood: string };

export type WhatChangedBrief = { period: string; summary: string; apps: ChangedApp[]; quiet: string };

const PERIOD = /^(\d{4}-\d{2}-\d{2}) to (\d{4}-\d{2}-\d{2}),\s*(.*?)\.?$/;
const HOOD = "**Under the hood:**";
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

const niceDay = (iso: string) => {
  const [, month, day] = iso.split("-").map(Number);
  return month && day ? `${MONTHS[month - 1]} ${day}` : iso;
};

export function parseWhatChanged(text: string): WhatChangedBrief | null {
  let period = "";
  let summary = "";
  const apps: ChangedApp[] = [];
  const quiet: string[] = [];
  let current: ChangedApp | null = null;
  let inQuiet = false;
  let shaped = false;
  for (const raw of text.split("\n")) {
    const line = raw.trim();
    if (line.startsWith("# ")) continue;
    if (line.startsWith("## ")) {
      const name = line.slice(3).trim();
      inQuiet = name.toLowerCase() === "no changes";
      if (inQuiet) shaped = true;
      current = inQuiet ? null : { name, notice: [], hood: "" };
      if (current) apps.push(current);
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
    } else if (current && /^[-*] /.test(line)) current.notice.push(line.slice(2).trim());
  }
  if (!period || !shaped) return null;
  return { period, summary, apps, quiet: quiet.join(" ").replace(/\.$/, "") };
}
