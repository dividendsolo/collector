export const EYES = [
  { cx: 88, cy: 166, rx: 34, ry: 26, deg: -13 },
  { cx: 424, cy: 166, rx: 34, ry: 26, deg: 13 },
  { cx: 189, cy: 194, rx: 54, ry: 42, deg: -7 },
  { cx: 323, cy: 194, rx: 54, ry: 42, deg: 7 },
];

export const HEAD = `M256 26
           C 146 26, 50 72, 18 144
           C 2 180, 8 216, 34 242
           L 160 404
           C 182 432, 214 450, 256 450
           C 298 450, 330 432, 352 404
           L 478 242
           C 504 216, 510 180, 494 144
           C 462 72, 366 26, 256 26 Z`;

export const GLOW_MS = 120;
export const GLOW_GAP_MS = 2600;

const DIM = { light: [232, 212, 138], dark: [247, 233, 173] };
const HOT = { light: [214, 138, 20], dark: [255, 186, 46] };

const hex = (n: number) => n.toString(16).padStart(2, "0");

export const eyeColor = (heat: number, dark: boolean): string => {
  const from = dark ? DIM.dark : DIM.light;
  const to = dark ? HOT.dark : HOT.light;
  const mix = from.map((c, i) => Math.round(c + (to[i] - c) * heat));
  return `#${mix.map(hex).join("")}`;
};

export const eyeScale = (heat: number): number => 1 + heat * 0.22;

export const faviconSvg = (heat: number, dark: boolean): string => {
  const head = dark ? "#f2f4f7" : "#16181c";
  const eye = eyeColor(heat, dark);
  const k = eyeScale(heat);
  const lids = EYES.map(
    (e) =>
      `<ellipse cx="${e.cx}" cy="${e.cy}" rx="${(e.rx * k).toFixed(2)}" ry="${(e.ry * k).toFixed(2)}" transform="rotate(${e.deg} ${e.cx} ${e.cy})"/>`,
  ).join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="64" height="64"><path fill="${head}" d="${HEAD}"/><g fill="${eye}">${lids}</g></svg>`;
};
