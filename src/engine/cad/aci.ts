/** AutoCAD Color Index palette (ACI 0..255) as [r, g, b]. */

function hsv(h: number, s: number, v: number): [number, number, number] {
  const c = v * s;
  const hp = (h % 360) / 60;
  const x = c * (1 - Math.abs((hp % 2) - 1));
  let r = 0, g = 0, b = 0;
  if (hp < 1) [r, g, b] = [c, x, 0];
  else if (hp < 2) [r, g, b] = [x, c, 0];
  else if (hp < 3) [r, g, b] = [0, c, x];
  else if (hp < 4) [r, g, b] = [0, x, c];
  else if (hp < 5) [r, g, b] = [x, 0, c];
  else [r, g, b] = [c, 0, x];
  const m = v - c;
  return [Math.round((r + m) * 255), Math.round((g + m) * 255), Math.round((b + m) * 255)];
}

export const ACI: [number, number, number][] = (() => {
  const t: [number, number, number][] = new Array(256);
  t[0] = [0, 0, 0];
  t[1] = [255, 0, 0];
  t[2] = [255, 255, 0];
  t[3] = [0, 255, 0];
  t[4] = [0, 255, 255];
  t[5] = [0, 0, 255];
  t[6] = [255, 0, 255];
  t[7] = [255, 255, 255];
  t[8] = [128, 128, 128];
  t[9] = [192, 192, 192];
  const levels = [1, 0.8, 0.6, 0.5, 0.3];
  for (let i = 10; i < 250; i++) {
    const h = (Math.floor(i / 10) - 1) * 15;
    const j = i % 10;
    const v = levels[Math.floor(j / 2)];
    t[i] = hsv(h, j % 2 === 0 ? 1 : 0.5, v);
  }
  const greys = [51, 91, 132, 173, 214, 255];
  for (let i = 250; i < 256; i++) t[i] = [greys[i - 250], greys[i - 250], greys[i - 250]];
  return t;
})();

export type Rgb = [number, number, number];

/** cadkit Color → rgb, with by-layer / by-block resolved by the caller's fallbacks. */
export function resolveColor(
  c: { type: string; index?: number; r?: number; g?: number; b?: number } | null | undefined,
  layerColor: Rgb,
  blockColor: Rgb,
): Rgb {
  if (!c) return layerColor;
  switch (c.type) {
    case 'rgb':
      return [c.r ?? 0, c.g ?? 0, c.b ?? 0];
    case 'aci': {
      const i = c.index ?? 7;
      return ACI[Math.max(0, Math.min(255, i))] ?? [255, 255, 255];
    }
    case 'by_block':
      return blockColor;
    default:
      return layerColor;
  }
}
