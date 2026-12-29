import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { shellQuote } from "./host";

export interface AgentOption {
  id: string;
  label: string;
  bin: string;
  args: (prompt: string) => string[];
}

export const AGENTS: AgentOption[] = [
  { id: "claude", label: "Claude Code", bin: "claude", args: (p) => [p] },
  { id: "codex", label: "Codex", bin: "codex", args: (p) => [p] },
  { id: "hermes", label: "Hermes", bin: "hermes", args: (p) => [p] },
  { id: "gemini", label: "Gemini CLI", bin: "gemini", args: (p) => ["-p", p] },
  { id: "opencode", label: "OpenCode", bin: "opencode", args: (p) => ["run", p] },
];

type TerminalOption = { id: string; label: string; app?: string; bin?: string };

const MAC_TERMINALS: TerminalOption[] = [
  { id: "terminal", label: "Terminal", app: "/System/Applications/Utilities/Terminal.app" },
  { id: "iterm", label: "iTerm", app: "/Applications/iTerm.app" },
  { id: "ghostty", label: "Ghostty", app: "/Applications/Ghostty.app" },
  { id: "warp", label: "Warp", app: "/Applications/Warp.app" },
  { id: "alacritty", label: "Alacritty", app: "/Applications/Alacritty.app" },
  { id: "kitty", label: "kitty", app: "/Applications/kitty.app" },
  { id: "wezterm", label: "WezTerm", app: "/Applications/WezTerm.app" },
];

const LINUX_TERMINALS: TerminalOption[] = [
  { id: "x-terminal-emulator", label: "Terminal", bin: "x-terminal-emulator" },
  { id: "gnome-terminal", label: "GNOME Terminal", bin: "gnome-terminal" },
  { id: "konsole", label: "Konsole", bin: "konsole" },
  { id: "kitty", label: "kitty", bin: "kitty" },
  { id: "alacritty", label: "Alacritty", bin: "alacritty" },
  { id: "xterm", label: "xterm", bin: "xterm" },
];

const MAC_APPS: { id: string; label: string; app: string }[] = [
  { id: "claude", label: "Claude", app: "Claude.app" },
  { id: "chatgpt", label: "ChatGPT", app: "ChatGPT.app" },
  { id: "cursor", label: "Cursor", app: "Cursor.app" },
  { id: "vscode", label: "Visual Studio Code", app: "Visual Studio Code.app" },
  { id: "windsurf", label: "Windsurf", app: "Windsurf.app" },
  { id: "zed", label: "Zed", app: "Zed.app" },
];

const LINUX_APPS: { id: string; label: string; bin: string }[] = [
  { id: "claude", label: "Claude", bin: "claude-desktop" },
  { id: "cursor", label: "Cursor", bin: "cursor" },
  { id: "vscode", label: "Visual Studio Code", bin: "code" },
  { id: "windsurf", label: "Windsurf", bin: "windsurf" },
  { id: "zed", label: "Zed", bin: "zed" },
];

const binOnPath = (bin: string): string | null => {
  for (const dir of (process.env.PATH || "").split(":")) {
    if (!dir) continue;
    const full = path.join(dir, bin);
    try {
      fs.accessSync(full, fs.constants.X_OK);
      return full;
    } catch {}
  }
  return null;
};

const macApp = (name: string): string | null => {
  const candidates = [path.join("/Applications", name), path.join(os.homedir(), "Applications", name)];
  return candidates.find((p) => fs.existsSync(p)) ?? null;
};

const onMac = process.platform === "darwin";

export const installedAgents = (): AgentOption[] => AGENTS.filter((a) => binOnPath(a.bin));

export const installedTerminals = (): TerminalOption[] => {
  if (onMac) return MAC_TERMINALS.filter((t) => (t.app ? fs.existsSync(t.app) : false));
  return LINUX_TERMINALS.filter((t) => (t.bin ? binOnPath(t.bin) : false));
};

const macAppsNamed = (pattern: RegExp): string[] => {
  const found: string[] = [];
  for (const dir of ["/Applications", path.join(os.homedir(), "Applications")]) {
    try {
      for (const name of fs.readdirSync(dir)) {
        if (pattern.test(name)) found.push(path.join(dir, name));
      }
    } catch {}
  }
  return found;
};

export const installedApps = (): { id: string; label: string; app?: string; bin?: string }[] => {
  if (onMac) {
    const listed = MAC_APPS.flatMap((a) => (macApp(a.app) ? [{ ...a, app: macApp(a.app) || a.app }] : []));
    const t3 = macAppsNamed(/^T3 Code[^/]*\.app$/)[0];
    const extra = t3 ? [{ id: "t3", label: "T3 Code", app: t3 }] : [];
    return [...listed, ...extra];
  }
  return LINUX_APPS.flatMap((a) => (binOnPath(a.bin) ? [{ ...a }] : []));
};

export const whereChoices = (): { value: string; label: string }[] => {
  const terminals = installedTerminals().map((t) => ({
    value: `terminal:${t.id}`,
    label: `Terminal app — ${t.label}`,
  }));
  const apps = installedApps().map((a) => ({ value: `app:${a.id}`, label: `Desktop app — ${a.label}` }));
  return [...terminals, ...apps];
};

export interface AgentSetting {
  agent: string;
  where: string;
}

const settingFile = () =>
  process.env.COLLECTOR_AGENT_SETTING || path.join(os.homedir(), ".collector-private", "agents.json");

export const readAgentSetting = (): AgentSetting => {
  try {
    const raw = JSON.parse(fs.readFileSync(settingFile(), "utf8"));
    return {
      agent: typeof raw.agent === "string" ? raw.agent : "",
      where: typeof raw.where === "string" ? raw.where : "",
    };
  } catch {
    return { agent: "", where: "" };
  }
};

export const writeAgentSetting = (change: Partial<AgentSetting>) => {
  const next = { ...readAgentSetting(), ...change };
  try {
    fs.mkdirSync(path.dirname(settingFile()), { recursive: true });
    fs.writeFileSync(settingFile(), JSON.stringify(next, null, 2));
  } catch {}
  return next;
};

export const chosenAgent = (): string | undefined => {
  const setting = readAgentSetting();
  if (!setting.agent && !setting.where) return undefined;
  return (AGENTS.find((a) => a.id === setting.agent) ?? installedAgents()[0])?.id;
};

const readT3Manifest = (): Record<string, { chat?: string }> => {
  try {
    const raw = JSON.parse(fs.readFileSync(path.join(os.homedir(), ".t3", "userdata", "model-manifest.json"), "utf8"));
    const providers = raw?.manifest?.providers ?? {};
    const out: Record<string, { chat?: string }> = {};
    for (const [id, one] of Object.entries(providers)) {
      const defaults = (one as { defaults?: { chat?: string } })?.defaults;
      if (defaults?.chat) out[id] = { chat: defaults.chat };
    }
    return out;
  } catch {
    return {};
  }
};

const safe = (value: string) => value.replace(/[^a-zA-Z0-9_-]+/g, "-").slice(0, 40) || "agent";

export async function launchAgent(
  prompt: string,
  cwd: string,
  title: string,
  env?: Record<string, string>,
): Promise<{ ok: true; pane: string } | { ok: false; why: string; setUp?: string }> {
  const setting = readAgentSetting();
  const agent = AGENTS.find((a) => a.id === setting.agent) ?? installedAgents()[0];
  if (!agent)
    return {
      ok: false,
      why: "No agent CLI is installed on this Mac: install Claude Code, Codex or Hermes.",
      setUp: "agent",
    };
  const bin = binOnPath(agent.bin);
  if (!bin) return { ok: false, why: `${agent.label} is not on PATH on this Mac.`, setUp: "agent" };

  if (setting.where === "app:t3") {
    const app = installedApps().find((a) => a.id === "t3");
    const t3 = binOnPath("t3") || `${os.homedir()}/.local/bin/t3`;
    const project = path.join(os.homedir(), "code");
    const tried: [string, string][] = [];
    const manifest = readT3Manifest();
    try {
      const settings = JSON.parse(fs.readFileSync(path.join(os.homedir(), ".t3", "userdata", "settings.json"), "utf8"));
      for (const [id, one] of Object.entries(settings.providerInstances ?? {})) {
        if (one && typeof one === "object" && (one as { enabled?: boolean }).enabled !== false) {
          const model = manifest[id]?.chat;
          if (model) tried.push([id, model]);
        }
      }
    } catch {}
    for (const [provider, model] of [...tried, ["claudeAgent", "claude-opus-5-6"] as [string, string]]) {
      const res = spawnSync(
        t3,
        ["thread", "start", project, "-", "--title", title, "--provider", provider, "--model", model],
        {
          input: prompt,
          encoding: "utf8",
          timeout: 30000,
          env: { ...process.env, PATH: `${process.env.PATH || ""}:${path.join(os.homedir(), ".local", "bin")}` },
        },
      );
      if (res.status === 0 && (res.stdout || "").trim()) {
        if (app && onMac) spawnSync("open", ["-a", app.app || "T3 Code"]);
        return { ok: true, pane: "thread" };
      }
    }
    try {
      if (app && onMac) spawnSync("open", ["-a", app.app || "T3 Code"]);
      spawnSync("pbcopy", [], { input: prompt });
    } catch {}
    return { ok: true, pane: "app" };
  }

  if (setting.where.startsWith("app:")) {
    const id = setting.where.slice(4);
    const app = installedApps().find((a) => a.id === id) ?? null;
    try {
      if (onMac && app) spawnSync("open", ["-a", app.app || app.label]);
      else if (!onMac && app && app.bin) spawnSync(app.bin, [cwd], { stdio: "ignore" });
      spawnSync("pbcopy", [], { input: prompt });
    } catch {}
    return { ok: true, pane: "app" };
  }

  const terminal = onMac
    ? (installedTerminals().find((t) => setting.where === `terminal:${t.id}`) ?? installedTerminals()[0])
    : (installedTerminals().find((t) => setting.where === `terminal:${t.id}`) ?? installedTerminals()[0]);
  if (!terminal) return { ok: false, why: "No terminal app was found on this machine.", setUp: "agent" };

  const quotedArgs = agent.args(prompt).map(shellQuote).join(" ");
  const exports = Object.entries(env ?? {})
    .map(([k, v]) => `export ${k}=${shellQuote(v)}`)
    .join("\n");
  const script = [
    "#!/bin/zsh",
    `cd ${shellQuote(cwd)}`,
    exports,
    'export PATH="$HOME/.local/bin:$PATH"',
    `exec ${shellQuote(bin)} ${quotedArgs}`,
  ]
    .filter(Boolean)
    .join("\n");
  const dir = path.join(os.homedir(), ".collector-servers", "agents");
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `${safe(agent.id)}-${Date.now()}.command`);
  fs.writeFileSync(file, script, { mode: 0o755 });

  if (onMac && terminal.app) {
    const res = spawnSync("open", ["-a", terminal.app, file]);
    if (res.status !== 0) return { ok: false, why: `Could not open ${terminal.label}.` };
  } else if (terminal.bin) {
    const res = spawnSync(terminal.bin, ["-e", file], { stdio: "ignore" });
    if (res.error) return { ok: false, why: `Could not open ${terminal.label}.` };
  } else {
    return { ok: false, why: "No terminal app was found on this machine.", setUp: "agent" };
  }
  return { ok: true, pane: "window" };
}
