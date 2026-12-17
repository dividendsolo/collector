import fs from "node:fs";
import path from "node:path";
import { COLLECT, READERS } from "./paths";

const LOADER = `import base64
import types
import sys


def _readers_module(name, packed):
    module = types.ModuleType("readers." + name)
    exec(base64.b64decode(packed).decode("utf-8"), module.__dict__)
    module.__file__ = "readers/" + name + ".py"
    sys.modules[module.__name__] = module


_package = types.ModuleType("readers")
_package.__path__ = []
sys.modules["readers"] = _package`;

const compiled = (name: string, file: string) =>
  `_readers_module(${JSON.stringify(name)}, "${fs.readFileSync(file).toString("base64")}")`;

export function pythonPayload(script: string): string {
  const source = fs.readFileSync(script, "utf8");
  if (path.resolve(script) !== COLLECT) return source;
  const readers = READERS.map((file) => compiled(path.basename(file, ".py"), file)).join("\n");
  return `${LOADER}\n${readers}\n\n${source}`;
}
