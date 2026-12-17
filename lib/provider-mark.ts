import { PROVIDER_MARKS, type ProviderMark } from "./provider-marks";

export type ProviderId = keyof typeof PROVIDER_MARKS;

const PROVIDERS: [RegExp, ProviderId][] = [
  [/openrouter/i, "openrouter"],
  [/nous/i, "nous"],
  [/anthropic|claude/i, "anthropic"],
  [/deepseek/i, "deepseek"],
  [/minimax/i, "minimax"],
  [/kimi|moonshot/i, "kimi"],
  [/gemini|google/i, "gemini"],
  [/xai|grok/i, "xai"],
];

const MODELS: [RegExp, ProviderId][] = [
  [/claude|sonnet|opus|haiku|fable/i, "anthropic"],
  ...PROVIDERS.filter(([, id]) => id !== "openrouter" && id !== "nous"),
];

const find = (rules: [RegExp, ProviderId][], text: string | null | undefined): ProviderId | null =>
  text ? (rules.find(([pattern]) => pattern.test(text))?.[1] ?? null) : null;

export const providerMark = (
  model: string | null | undefined,
  provider: string | null | undefined,
): (ProviderMark & { id: ProviderId }) | null => {
  const id = find(MODELS, model) ?? find(PROVIDERS, provider);
  return id ? { id, ...PROVIDER_MARKS[id] } : null;
};
