import { swr } from "./cache";
import { hermesPython } from "./hermes-python";
import { run } from "./run";

export interface ModelChoice {
  provider: string;
  label: string;
  models: string[];
}

const CATALOG_SCRIPT = `
import json
from hermes_cli.models import _PROVIDER_LABELS, _PROVIDER_MODELS
out = []
for name, label in _PROVIDER_LABELS.items():
    models = list(_PROVIDER_MODELS.get(name) or [])
    if models:
        out.append({"provider": name, "label": label, "models": models})
print(json.dumps(out))
`;

const DAY_MS = 24 * 60 * 60 * 1000;
const RETRY_MS = 5 * 60 * 1000;

async function readCatalog(): Promise<ModelChoice[]> {
  const [list] = await hermesPython<ModelChoice[]>(CATALOG_SCRIPT, run);
  const read = Array.isArray(list)
    ? list.filter((p) => p && typeof p.provider === "string" && Array.isArray(p.models))
    : [];
  return read.length ? read : (catalog.peek() ?? []);
}

const catalog = swr("model-catalog", (list: ModelChoice[]) => (list.length ? DAY_MS : RETRY_MS), readCatalog);

export const modelCatalog = () => catalog.get();

export const catalogProviders = async (): Promise<Set<string>> =>
  new Set((await modelCatalog()).map((p) => p.provider));
