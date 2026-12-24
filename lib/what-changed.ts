export type ChangedImage = { item: number; label: string; index: number };
export type ChangedApp = { name: string; notice: string[]; hood: string; url?: string; images?: ChangedImage[] };
export type ChangedService = { name: string; notice: string[]; url?: string; images?: ChangedImage[] };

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
const BRIEF_IMAGE = /^!\[([^\]]*)\]\(brief-image:(\d+)\)$/;

export function briefImageUrl(machine: string | undefined, file: string | undefined, index: number): string {
  const q = new URLSearchParams();
  if (machine) q.set("machine", machine);
  if (file) q.set("file", file);
  q.set("n", String(index));
  return `/api/brief/image?${q.toString()}`;
}

const shotRank = (label: string) => (/^before\b/i.test(label) ? 0 : /^after\b/i.test(label) ? 1 : 2);

function settleImages(owner: { images?: ChangedImage[] }) {
  if (!owner.images) return;
  owner.images.sort((a, b) => a.item - b.item || shotRank(a.label) - shotRank(b.label) || a.index - b.index);
}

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
  let bullet = -1;
  let serviceBullet = -1;
  let inServices = false;
  let inQuiet = false;
  let shaped = false;
  const addImage = (owner: ChangedApp | ChangedService, item: number, label: string, index: number) => {
    if (item < 0) return;
    if (!owner.images) owner.images = [];
    owner.images.push({ item, label: label.trim() || "Image", index });
  };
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
      bullet = -1;
      serviceBullet = -1;
      current =
        !inQuiet && !inServices ? { name, ...(parsed.url ? { url: parsed.url } : {}), notice: [], hood: "" } : null;
      if (current) apps.push(current);
      continue;
    }
    if (line.startsWith("### ")) {
      if (inServices) {
        const parsed = heading(line.slice(4).trim());
        currentService = { name: parsed.name, ...(parsed.url ? { url: parsed.url } : {}), notice: [] };
        serviceBullet = -1;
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
    const shot = BRIEF_IMAGE.exec(line);
    if (shot) {
      if (inServices && currentService) addImage(currentService, serviceBullet, shot[1] as string, Number(shot[2]));
      else if (current) addImage(current, bullet, shot[1] as string, Number(shot[2]));
      continue;
    }
    if (inQuiet) quiet.push(line);
    else if (current && line.startsWith(HOOD)) {
      shaped = true;
      current.hood = line.slice(HOOD.length).trim();
    } else if (currentService && /^[-*] /.test(line)) {
      currentService.notice.push(line.slice(2).trim());
      serviceBullet = currentService.notice.length - 1;
    } else if (current && /^[-*] /.test(line)) {
      current.notice.push(line.slice(2).trim());
      bullet = current.notice.length - 1;
    }
  }
  if (!period || !shaped) return null;
  for (const app of apps) settleImages(app);
  for (const service of services) settleImages(service);
  return { period, summary, apps, ...(services.length ? { services } : {}), quiet: quiet.join(" ").replace(/\.$/, "") };
}
