import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import ts from "typescript";
import type { Raw } from "./find";

const ELEMENTS = new Set(["button", "input", "select", "textarea", "dialog", "label", "table"]);
export const ESCAPE = "data-raw-element";

export function componentsIn(root: string, folders: string[]): Map<string, string> {
  const found = new Map<string, string>();
  for (const folder of folders) {
    if (!existsSync(join(root, folder))) continue;
    for (const name of readdirSync(join(root, folder)).sort()) {
      const element = /^([a-z]+)\.tsx$/.exec(name)?.[1];
      if (element && ELEMENTS.has(element) && !found.has(element)) found.set(element, `${folder}/${name}`);
    }
  }
  return found;
}

const escaped = (node: ts.JsxOpeningLikeElement, file: ts.SourceFile) =>
  node.attributes.properties.some((attribute) => ts.isJsxAttribute(attribute) && attribute.name.getText(file) === ESCAPE);

export function findElements(path: string, source: string, components: Map<string, string>): Raw[] {
  if (!path.endsWith(".tsx") || !components.size) return [];
  const file = ts.createSourceFile(path, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const raws: Raw[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
      const tag = node.tagName.getText(file);
      const component = components.get(tag);
      if (component && component !== path && !escaped(node, file)) {
        raws.push({ line: file.getLineAndCharacterOfPosition(node.getStart(file)).line + 1, kind: "element", value: `<${tag}>` });
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return raws;
}
