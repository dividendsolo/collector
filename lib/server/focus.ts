import fs from "node:fs";
import { EMPTY_FOCUS, FOCUS_KIND_KEYS, type Focus, isFocusKind } from "../focus";
import { repoName } from "../queue";
import { readStatusRepos } from "./board";
import { config, projectRepos } from "./config";
import { FOCUS_PATH } from "./paths";
import { saveStateFile } from "./state-file";

export function readFocus(): Focus {
  let raw: unknown;
  try {
    raw = JSON.parse(fs.readFileSync(FOCUS_PATH, "utf8"));
  } catch {
    return EMPTY_FOCUS();
  }
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return EMPTY_FOCUS();
  const value = raw as Record<string, unknown>;
  return {
    kind: isFocusKind(value.kind) ? value.kind : null,
    product: typeof value.product === "string" && value.product.trim() ? value.product.trim() : null,
    setAt: typeof value.setAt === "string" && value.setAt ? value.setAt : null,
  };
}

export async function focusProducts(): Promise<string[]> {
  const cfg = config();
  const named = [
    ...projectRepos(cfg),
    ...(cfg.board?.label_repos ?? []),
    ...(cfg.github_repos ?? []).map((row) => row.repo),
    ...(cfg.board?.products ?? []),
    ...((await readStatusRepos()) ?? []),
  ];
  return [...new Set(named.map(repoName).filter(Boolean))].sort();
}

export function clearFocus(): Focus {
  fs.rmSync(FOCUS_PATH, { force: true });
  return EMPTY_FOCUS();
}

export type FocusChange = { ok: true; focus: Focus } | { ok: false; why: string };

export async function changeFocus(raw: unknown): Promise<FocusChange> {
  const input = raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  const givenKind = input.kind;
  let kind: string | null;
  if (givenKind == null || givenKind === "") kind = null;
  else if (typeof givenKind === "string" && isFocusKind(givenKind.trim())) kind = givenKind.trim();
  else return { ok: false, why: `kind is one of ${FOCUS_KIND_KEYS.join(", ")}` };

  const givenProduct = input.product;
  let product: string | null;
  if (givenProduct == null || givenProduct === "") product = null;
  else if (typeof givenProduct === "string" && givenProduct.trim()) product = givenProduct.trim();
  else return { ok: false, why: "product is a repo short name from the roster" };

  if (product && !(await focusProducts()).includes(product))
    return { ok: false, why: `product ${product} is not on the roster` };

  if (!kind && !product) return { ok: true, focus: clearFocus() };

  const focus: Focus = { kind, product, setAt: new Date().toISOString() };
  saveStateFile(FOCUS_PATH, focus);
  return { ok: true, focus };
}
