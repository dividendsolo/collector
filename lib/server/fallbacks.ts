import { type ChainMachine, type RemovalPlan, removalPlan } from "../providers";
import { ai } from "./ai";
import { config, type Machine } from "./config";
import { pythonOver, snapshot } from "./machines";
import { FALLBACKS } from "./paths";
import { run } from "./run";

export interface ProfileWrite {
  profile: string;
  file: string;
  backup: string;
  entries: number;
}

export interface ProfileSkip {
  profile: string;
  why: string;
}

export interface MachineWrite {
  machine: string;
  ok: boolean;
  why?: string;
  changed: ProfileWrite[];
  skipped: ProfileSkip[];
  errors: ProfileSkip[];
}

interface Answer {
  changed?: ProfileWrite[];
  skipped?: ProfileSkip[];
  errors?: ProfileSkip[];
  error?: string;
}

export const fallbackTargets = (): Machine[] => {
  const cfg = config();
  return cfg.machines?.length ? cfg.machines : [{ name: "this machine" }];
};

export const fallbackMachines = () => fallbackTargets().map((m) => m.name);

export async function machinesWithProfiles(): Promise<string[]> {
  const snap = await snapshot.get();
  const machines = (snap.machines ?? []) as ChainMachine[];
  return fallbackMachines().filter((name) => !!machines.find((m) => m.name === name)?.profiles?.length);
}

export async function planFor(slug: string): Promise<RemovalPlan> {
  const snap = await snapshot.get();
  return removalPlan((snap.machines ?? []) as ChainMachine[], slug);
}

const refused = (machine: string, a: Answer | null, why: string): MachineWrite => ({
  machine,
  ok: false,
  why: a?.error || why,
  changed: [],
  skipped: [],
  errors: [],
});

async function write(args: string[]): Promise<MachineWrite[]> {
  return Promise.all(
    fallbackTargets().map(async (machine) => {
      const { cmd, input } = pythonOver(machine, FALLBACKS, args);
      const [answer, why] = await run<Answer>(cmd, { attempts: 1, timeout: 60, ...(input ? { input } : {}) });
      if (!answer || answer.error) return refused(machine.name, answer, why || "no answer");
      return {
        machine: machine.name,
        ok: true,
        changed: answer.changed ?? [],
        skipped: answer.skipped ?? [],
        errors: answer.errors ?? [],
      };
    }),
  );
}

export const removeFallbacks = (names: string[]) => write(["remove", ...names]);

export const addFallback = (provider: string, model: string) => write(["add", provider, model]);

export async function reorderFallbacks(machine: Machine, profile: string, order: string[]): Promise<MachineWrite> {
  const { cmd, input } = pythonOver(machine, FALLBACKS, ["order", profile, ...order]);
  const [answer, why] = await run<Answer>(cmd, { attempts: 1, timeout: 60, ...(input ? { input } : {}) });
  if (!answer || answer.error) return refused(machine.name, answer, why || "no answer");
  return {
    machine: machine.name,
    ok: true,
    changed: answer.changed ?? [],
    skipped: answer.skipped ?? [],
    errors: answer.errors ?? [],
  };
}

export async function answerWritten(): Promise<void> {
  await snapshot.get({ force: true, wait: true }).catch(() => {});
  await ai.get({ force: true, wait: true }).catch(() => {});
}
