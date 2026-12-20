import fs from "node:fs";
import { type CardSession, cardSessionKey, PROFILE_NAME } from "../card-start";
import { CARD_SESSIONS_PATH } from "./paths";
import { saveStateFile } from "./state-file";

const isAction = (v: unknown): v is CardSession["action"] => v === "session" || v === "hermes";

const isSession = (v: unknown): v is CardSession => {
  if (!v || typeof v !== "object" || Array.isArray(v)) return false;
  const s = v as Record<string, unknown>;
  return (
    typeof s.repo === "string" &&
    /^[\w.-]+$/.test(s.repo) &&
    Number.isInteger(s.number) &&
    (s.number as number) >= 1 &&
    isAction(s.action) &&
    typeof s.name === "string" &&
    Boolean(s.name) &&
    (s.action !== "hermes" || PROFILE_NAME.test(s.name)) &&
    typeof s.at === "number" &&
    Number.isFinite(s.at)
  );
};

export function readCardSessions(): Record<string, CardSession> {
  try {
    const raw = JSON.parse(fs.readFileSync(CARD_SESSIONS_PATH, "utf8"));
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
    return Object.fromEntries(
      Object.entries(raw).filter(([key, value]) => key.startsWith("card/") && isSession(value)),
    ) as Record<string, CardSession>;
  } catch {
    return {};
  }
}

export function recordCardSession(session: CardSession): CardSession {
  const sessions = readCardSessions();
  sessions[cardSessionKey(session)] = session;
  saveStateFile(CARD_SESSIONS_PATH, sessions);
  return session;
}
