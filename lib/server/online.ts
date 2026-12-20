import { lookup } from "node:dns/promises";
import { READ_INTERVALS } from "../intervals";
import { once } from "./store";

export const PROBE_NAMES = ["example.com", "one.one.one.one"];
export const PROBE_TIMEOUT_MS = 2_000;
export const PROBE_TTL_MS = READ_INTERVALS.onlineProbe;

export type Lookup = (name: string) => Promise<unknown>;

interface Reach {
  at: number;
  ok: boolean;
  busy: Promise<boolean> | null;
}

const deadline = <T>(answer: Promise<T>, ms: number): Promise<T> =>
  new Promise((yes, no) => {
    const timer = setTimeout(() => no(new Error("timed out")), ms);
    answer.then(
      (value) => {
        clearTimeout(timer);
        yes(value);
      },
      (error) => {
        clearTimeout(timer);
        no(error);
      },
    );
  });

const answered = async (look: Lookup, name: string): Promise<boolean> => {
  try {
    await deadline(look(name), PROBE_TIMEOUT_MS);
    return true;
  } catch {
    return false;
  }
};

export async function reaches(look: Lookup = (name) => lookup(name)): Promise<boolean> {
  const answers = await Promise.all(PROBE_NAMES.map((name) => answered(look, name)));
  return answers.some(Boolean);
}

export function online(now = Date.now()): Promise<boolean> {
  const state = once<Reach>("online", () => ({ at: 0, ok: true, busy: null }));
  if (now - state.at < PROBE_TTL_MS) return Promise.resolve(state.ok);
  if (!state.busy) {
    state.busy = reaches()
      .catch(() => true)
      .then((ok) => {
        state.at = Date.now();
        state.ok = ok;
        return ok;
      })
      .finally(() => {
        state.busy = null;
      });
  }
  return state.busy;
}
