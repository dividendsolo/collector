import { onHost, overSsh } from "./host";
import { runText } from "./run";

export interface SentReply {
  at: string;
  post: string;
  page: string;
  app: string;
  decision: "sent";
  roast: string;
}

const LOG = ".hermes/lead-watch/decisions.jsonl";
const POST_ID = /^\d{1,20}$/;

const field = (lead: string, name: string): string =>
  lead.match(new RegExp(`^\\s*${name}:[ \\t]*(.+)$`, "m"))?.[1].trim() ?? "";

export function replyPostId(url: string): string | null {
  try {
    const id = new URL(url).searchParams.get("in_reply_to") ?? "";
    return POST_ID.test(id) ? id : null;
  } catch {
    return null;
  }
}

export function sentReply(brief: string, id: string, now = new Date()): SentReply | null {
  for (const lead of brief.split(/^(?=\d+\. )/m)) {
    const post = lead.match(/^\d+\. (https:\/\/(?:x|twitter)\.com\/[^/\s]+\/status\/(\d+))/);
    if (post?.[2] !== id) continue;
    const link = lead.match(/\]\((https:\/\/x\.com\/intent\/tweet\?[^)\s]+)\)/)?.[1];
    const text = link ? (new URL(link).searchParams.get("text") ?? "") : "";
    return {
      at: now.toISOString().replace(/\.\d+Z$/, "+00:00"),
      post: post[1],
      page: field(lead, "Page").match(/https?:\/\/\S+/)?.[0] ?? "",
      app: field(lead, "Our app").split(",")[0].trim(),
      decision: "sent",
      roast: text.match(/https:\/\/\S+$/)?.[0] ?? "",
    };
  }
  return null;
}

export const recordCommand = (id: string): string =>
  `grep -F '/status/${id}"' ${LOG} 2>/dev/null | grep -Eq '"decision": ?"sent"' || cat >> ${LOG}`;

const saving = new Map<string, Promise<string | null>>();

export function recordReply(
  machine: { ssh?: string | null },
  id: string,
  row: SentReply,
  run: typeof runText = runText,
): Promise<string | null> {
  const busy = saving.get(id);
  if (busy) return busy;
  const command = `cd "$HOME" && { ${recordCommand(id)}; }`;
  const cmd = machine.ssh ? overSsh(machine.ssh, false, [command]) : onHost(["/bin/sh", "-c", command]);
  const work = run(cmd, { timeout: 15, attempts: 1, input: `${JSON.stringify(row)}\n` })
    .then((r) => r.error)
    .finally(() => saving.delete(id));
  saving.set(id, work);
  return work;
}
