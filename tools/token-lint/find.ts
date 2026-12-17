import ts from "typescript";

export type Raw = { line: number; kind: "color" | "font" | "element" | "value"; value: string };

export const ESCAPE_VALUE = "data-raw-value";

const NAMED_COLORS =
  "aliceblue antiquewhite aqua aquamarine azure beige bisque black blanchedalmond blue blueviolet brown burlywood cadetblue chartreuse chocolate coral cornflowerblue cornsilk crimson cyan darkblue darkcyan darkgoldenrod darkgray darkgreen darkgrey darkkhaki darkmagenta darkolivegreen darkorange darkorchid darkred darksalmon darkseagreen darkslateblue darkslategray darkslategrey darkturquoise darkviolet deeppink deepskyblue dimgray dimgrey dodgerblue firebrick floralwhite forestgreen fuchsia gainsboro ghostwhite gold goldenrod gray green greenyellow grey honeydew hotpink indianred indigo ivory khaki lavender lavenderblush lawngreen lemonchiffon lightblue lightcoral lightcyan lightgoldenrodyellow lightgray lightgreen lightgrey lightpink lightsalmon lightseagreen lightskyblue lightslategray lightslategrey lightsteelblue lightyellow lime limegreen linen magenta maroon mediumaquamarine mediumblue mediumorchid mediumpurple mediumseagreen mediumslateblue mediumspringgreen mediumturquoise mediumvioletred midnightblue mintcream mistyrose moccasin navajowhite navy oldlace olive olivedrab orange orangered orchid palegoldenrod palegreen paleturquoise palevioletred papayawhip peachpuff peru pink plum powderblue purple rebeccapurple red rosybrown royalblue saddlebrown salmon sandybrown seagreen seashell sienna silver skyblue slateblue slategray slategrey snow springgreen steelblue tan teal thistle tomato turquoise violet wheat white whitesmoke yellow yellowgreen".split(
    " ",
  );
const NAMED = new Set(NAMED_COLORS);

const HEX = /(?<![\w&-])#(?:[0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3,4})(?![\w-])/gi;
const COLOR_FUNCTION = /(?<![\w-])(?:rgba?|hsla?|hwb|oklab|oklch|lab|lch)\([^()]*\)/gi;
const NAMED_IN_CSS = new RegExp(`(?<![\\w-])(?:${NAMED_COLORS.join("|")})(?![\\w-])`, "gi");
const ARBITRARY = /(?<![\w-])([\w-]+)-\[(?![^\]]*var\()([^\]]+)\]/i;
const NO_SCALE = /^content$/i;
const COLOR_VALUE = /^(?:#|(?:rgba?|hsla?|hwb|oklab|oklch|lab|lch)\()/i;
const CLASS_TOKEN = /[^\s"'`]+/g;
const GENERIC_FAMILY =
  /"[^"]*"|'[^']*'|(?<![\w-])(?:serif|sans-serif|monospace|cursive|fantasy|system-ui|ui-sans-serif|ui-serif|ui-monospace|ui-rounded)(?![\w-])/i;
const DECLARATION = /([-\w]+)\s*:([^;{}]+)(?=[;}])/g;
const NO_NAMED_COLORS = /^(?:font|animation|transition|will-change|grid)/;
const SKIP_ATTRIBUTES = /^(?:href|src|id|key|alt|title|aria-.*)$/;

const lineAt = (source: string, offset: number) => source.slice(0, offset).split("\n").length;

function utilityOf(token: string): string {
  let depth = 0;
  let last = -1;
  for (let index = 0; index < token.length; index++) {
    const char = token[index];
    if (char === "[") depth += 1;
    else if (char === "]") depth -= 1;
    else if (char === ":" && depth === 0) last = index;
  }
  return last < 0 ? token : token.slice(last + 1);
}

function arbitraryIn(text: string, at: (index: number) => number): Raw[] {
  const raws: Raw[] = [];
  for (const token of text.matchAll(CLASS_TOKEN)) {
    const utility = utilityOf(token[0]);
    const match = ARBITRARY.exec(utility);
    if (!match || COLOR_VALUE.test(match[2]) || NO_SCALE.test(match[1])) continue;
    const font = match[1].toLowerCase() === "font" && /[a-z]/i.test(match[2]);
    raws.push({
      line: at(token.index + token[0].length - utility.length + match.index),
      kind: font ? "font" : "value",
      value: font ? match[2] : match[0],
    });
  }
  return raws;
}

function colors(text: string, at: (index: number) => number, named: RegExp | null): Raw[] {
  const patterns = named ? [HEX, COLOR_FUNCTION, named] : [HEX, COLOR_FUNCTION];
  return patterns.flatMap((pattern) =>
    [...text.matchAll(pattern)].map((match): Raw => ({ line: at(match.index), kind: "color", value: match[0] })),
  );
}

function fontIn(property: string, value: string): number {
  if (property === "font-family") {
    const rest = value.replace(/var\([^)]*\)|\b(?:inherit|initial|unset|revert)\b|[\s,]/g, "");
    return rest ? value.search(/\S/) : -1;
  }
  if (property === "font") return value.replace(/var\([^)]*\)/g, (text) => " ".repeat(text.length)).search(GENERIC_FAMILY);
  return -1;
}

function findCss(source: string): Raw[] {
  const raws: Raw[] = [];
  for (const declaration of source.matchAll(DECLARATION)) {
    const property = declaration[1].toLowerCase();
    const value = declaration[2];
    const start = declaration.index + declaration[0].length - value.length;
    const at = (index: number) => lineAt(source, start + index);
    const font = fontIn(property, value);
    if (font >= 0) raws.push({ line: at(font), kind: "font", value: value.slice(font).trim() });
    const masked = value.replace(/url\([^)]*\)|"[^"]*"|'[^']*'/g, (text) => " ".repeat(text.length));
    raws.push(...colors(masked, at, NO_NAMED_COLORS.test(property) ? null : NAMED_IN_CSS));
  }
  return raws;
}

const nameOf = (node: ts.Node, file: ts.SourceFile) => {
  const parent = node.parent;
  if (ts.isJsxAttribute(parent)) return parent.name.getText(file);
  if (ts.isPropertyAssignment(parent) && parent.initializer === node) return parent.name.getText(file).replace(/["']/g, "");
  return undefined;
};

const valueEscaped = (node: ts.Node, file: ts.SourceFile): boolean => {
  for (let parent = node.parent; parent; parent = parent.parent) {
    if (ts.isJsxOpeningElement(parent) || ts.isJsxSelfClosingElement(parent)) {
      return parent.attributes.properties.some(
        (attribute) => ts.isJsxAttribute(attribute) && attribute.name.getText(file) === ESCAPE_VALUE,
      );
    }
  }
  return false;
};

function findTsx(path: string, source: string): Raw[] {
  const file = ts.createSourceFile(path, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const raws: Raw[] = [];
  const inspect = (node: ts.StringLiteral | ts.NoSubstitutionTemplateLiteral | ts.TemplateLiteralLikeNode) => {
    const name = nameOf(node as ts.Node, file);
    if (name && SKIP_ATTRIBUTES.test(name)) return;
    const start = (node as ts.Node).getStart(file);
    const text = (node as ts.Node).getText(file);
    const at = (index: number) => file.getLineAndCharacterOfPosition(start + index).line + 1;
    const value = node.text.trim();
    if (name && /^font-?family$/i.test(name) && value && !value.startsWith("var(")) {
      raws.push({ line: at(0), kind: "font", value });
    }
    if (name && NAMED.has(value.toLowerCase())) raws.push({ line: at(0), kind: "color", value });
    if (!valueEscaped(node as ts.Node, file)) raws.push(...arbitraryIn(text, at));
    raws.push(...colors(text, at, null));
  };
  const visit = (node: ts.Node): void => {
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) return;
    if (
      ts.isStringLiteral(node) ||
      ts.isNoSubstitutionTemplateLiteral(node) ||
      ts.isTemplateHead(node) ||
      ts.isTemplateMiddle(node) ||
      ts.isTemplateTail(node)
    ) {
      inspect(node);
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return raws.sort((a, b) => a.line - b.line);
}

export function findRaw(path: string, source: string): Raw[] {
  if (path.endsWith(".css")) return findCss(source);
  if (path.endsWith(".tsx")) return findTsx(path, source);
  return [];
}
