import { type ChildProcessByStdio, spawn } from "node:child_process";
import type { Readable, Writable } from "node:stream";
import type { AppWindow, Rect } from "@/lib/wallpaper";

export type WindowPlaces = { screens: Rect[]; windows: AppWindow[] };

const READ_WINDOWS_LOOP = `ObjC.import('AppKit'); ObjC.import('CoreGraphics'); ObjC.import('Foundation');
const input = $.NSFileHandle.fileHandleWithStandardInput, output = $.NSFileHandle.fileHandleWithStandardOutput;
function places() {
  const all = $.NSScreen.screens, top = all.objectAtIndex(0).frame.size.height, screens = [];
  for (let i = 0; i < all.count; i++) { const f = all.objectAtIndex(i).frame;
    screens.push({ x: f.origin.x, y: top - f.origin.y - f.size.height, width: f.size.width, height: f.size.height }); }
  const raw = ObjC.deepUnwrap(ObjC.castRefToObject($.CGWindowListCopyWindowInfo($.kCGWindowListOptionOnScreenOnly | $.kCGWindowListExcludeDesktopElements, 0)));
  const windows = raw.filter(w => w.kCGWindowLayer === 0 && w.kCGWindowBounds).map(w => ({ app: w.kCGWindowOwnerName,
    x: w.kCGWindowBounds.X, y: w.kCGWindowBounds.Y, width: w.kCGWindowBounds.Width, height: w.kCGWindowBounds.Height }));
  return JSON.stringify({ screens, windows });
}
for (;;) {
  const data = input.availableData;
  if (Number(data.length) === 0) break;
  const asked = $.NSString.alloc.initWithDataEncoding(data, $.NSUTF8StringEncoding).js.split("\\n").filter(Boolean).length;
  for (let i = 0; i < asked; i++) output.writeData($(places() + "\\n").dataUsingEncoding($.NSUTF8StringEncoding));
}`;

type Command = { file: string; args: string[] };

const OSASCRIPT: Command = { file: "osascript", args: ["-l", "JavaScript", "-e", READ_WINDOWS_LOOP] };

type Options = { command?: Command; idleMs?: number; readsPerProcess?: number; timeoutMs?: number };

type Live = {
  child: ChildProcessByStdio<Writable, Readable, null>;
  reads: number;
  pending: string;
  waiting: ((line: string | null) => void)[];
};

export function windowReader(options: Options = {}) {
  const command = options.command ?? OSASCRIPT;
  const idleMs = options.idleMs ?? 30_000;
  const readsPerProcess = options.readsPerProcess ?? 600;
  const timeoutMs = options.timeoutMs ?? 3000;
  let live: Live | null = null;
  let idle: ReturnType<typeof setTimeout> | undefined;
  let queue: Promise<unknown> = Promise.resolve();

  const stop = () => {
    clearTimeout(idle);
    if (!live) return;
    const ended = live;
    live = null;
    for (const answer of ended.waiting.splice(0)) answer(null);
    ended.child.stdin.end();
    ended.child.kill();
  };

  const start = (): Live => {
    const child = spawn(command.file, command.args, { stdio: ["pipe", "pipe", "ignore"] });
    const started: Live = { child, reads: 0, pending: "", waiting: [] };
    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (chunk: string) => {
      started.pending += chunk;
      let end = started.pending.indexOf("\n");
      while (end >= 0) {
        const line = started.pending.slice(0, end);
        started.pending = started.pending.slice(end + 1);
        started.waiting.shift()?.(line);
        end = started.pending.indexOf("\n");
      }
    });
    const ended = () => {
      if (live === started) live = null;
      for (const answer of started.waiting.splice(0)) answer(null);
    };
    child.on("exit", ended);
    child.on("error", ended);
    child.stdin.on("error", ended);
    return started;
  };

  const readOnce = async (): Promise<WindowPlaces | null> => {
    clearTimeout(idle);
    if (live && live.reads >= readsPerProcess) stop();
    if (!live) live = start();
    const current = live;
    current.reads += 1;
    const line = await new Promise<string | null>((resolve) => {
      const timer = setTimeout(() => {
        stop();
        resolve(null);
      }, timeoutMs);
      current.waiting.push((answer) => {
        clearTimeout(timer);
        resolve(answer);
      });
      current.child.stdin.write("read\n");
    });
    idle = setTimeout(stop, idleMs);
    idle.unref?.();
    if (!line) return null;
    const read = JSON.parse(line);
    return Array.isArray(read?.screens) && Array.isArray(read?.windows) ? read : null;
  };

  const read = () => {
    const next = queue.then(readOnce, readOnce);
    queue = next.catch(() => null);
    return next;
  };

  return { read, stop, running: () => live !== null };
}

const shared = windowReader();

export const readWindowPlaces = (): Promise<WindowPlaces | null> => shared.read();
