import { hostname } from "node:os";
import type { Side } from "@/lib/phone";
import { config } from "@/lib/server/config";
import { json } from "@/lib/server/respond";
import { tailnetAddress } from "@/lib/server/tailnet";

export function hostName(host: string): string {
  const h = host.trim().toLowerCase();
  const end = h.indexOf("]");
  if (h.startsWith("[")) return (end === -1 ? h.slice(1) : h.slice(1, end)).replace(/\.$/, "");
  const colon = h.lastIndexOf(":");
  const name = colon === -1 || h.slice(0, colon).includes(":") ? h : h.slice(0, colon);
  return name.replace(/\.$/, "");
}

const LOOPBACK_V4 = /^127\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/;
const isLoopbackV4 = (name: string) => {
  const octets = LOOPBACK_V4.exec(name);
  return !!octets && octets.slice(1).every((part) => Number(part) <= 255);
};

export const isLoopbackHost = (host: string): boolean => {
  const name = hostName(host);
  return (
    name === "localhost" ||
    name.endsWith(".localhost") ||
    name === "::1" ||
    name === "0:0:0:0:0:0:0:1" ||
    isLoopbackV4(name)
  );
};

const localNames = (): string[] =>
  (process.env.COLLECTOR_LOCAL_NAMES || "")
    .split(",")
    .map((name) => name.trim().toLowerCase())
    .filter(Boolean);

export const isLocalName = (host: string): boolean => localNames().includes(hostName(host));

export const requestHost = (req: Request, url: URL) => req.headers.get("host") || url.host;

export const SERVE_LOGIN_HEADER = "tailscale-user-login";

const TAILNET_NAME = /\.ts\.net$/;

const machineName = (): string => (process.env.COLLECTOR_SHORT_NAME || hostname()).toLowerCase().split(".")[0];

export const isTailnetHost = (host: string): boolean => {
  const name = hostName(host);
  return TAILNET_NAME.test(name) || name === machineName();
};

export type Caller = "mac" | "phone" | "refused";

const SERVE_ADDRESS_HEADER = "x-forwarded-for";

const serveAddress = (h: Headers): string | null => {
  const forwarded = h.get(SERVE_ADDRESS_HEADER);
  if (!forwarded) return null;
  const last = forwarded.split(",").at(-1) ?? "";
  return tailnetAddress(last);
};

export function serveDevices(): string[] {
  const listed = config().serve_devices;
  if (!Array.isArray(listed)) return [];
  return listed
    .map((value) => (typeof value === "string" ? tailnetAddress(value) : null))
    .filter((address): address is string => !!address);
}

export function isServeDevice(req: Request, devices: string[] = serveDevices()): boolean {
  if (!req.headers.get(SERVE_LOGIN_HEADER)) return false;
  const address = serveAddress(req.headers);
  return address !== null && devices.includes(address);
}

export function caller(req: Request): Caller {
  const host = requestHost(req, new URL(req.url));
  if (isLoopbackHost(host) || isLocalName(host)) return "mac";
  return isTailnetHost(host) && isServeDevice(req) ? "phone" : "refused";
}

export const sideOf = (req: Request): Side => (caller(req) === "phone" ? "phone" : "mac");

export const sideOfHeaders = (h: Headers): Side =>
  caller(new Request("http://localhost/", { headers: h })) === "phone" ? "phone" : "mac";

export function fromAnotherSite(req: Request, url: URL): boolean {
  const site = req.headers.get("sec-fetch-site");
  if (site) return site !== "same-origin" && site !== "none";
  const origin = req.headers.get("origin");
  if (!origin) return false;
  try {
    return new URL(origin).host !== requestHost(req, url);
  } catch {
    return true;
  }
}

export function guard(req: Request): Response | null {
  const url = new URL(req.url);
  if (caller(req) === "refused") {
    const why = isTailnetHost(requestHost(req, url))
      ? "this tailnet device is not on Collector's serve_devices list"
      : "Collector answers this machine's own address (127.0.0.1 or localhost) and its phone over Tailscale";
    return json({ why }, 403);
  }
  if (req.method !== "GET" && req.method !== "HEAD" && fromAnotherSite(req, url))
    return json({ why: "a write comes from this page only" }, 403);
  return null;
}

export const refusePhone = (req: Request): Response | null =>
  caller(req) === "phone" ? json({ why: "this action stays on the Mac" }, 403) : null;
