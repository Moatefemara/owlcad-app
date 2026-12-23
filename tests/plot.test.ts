import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { ctbText, parseCtb, penColor, aciOf, MONO, GRAY, sheetSize, plotScale } from '../src/tools/plot';

describe('plotting with a plot style table', () => {
  it('reads a .ctb file: pen colours, lineweights and grayscale', async () => {
    const bytes = new Uint8Array(readFileSync(new URL('./fixtures/sample.ctb', import.meta.url)));
    const ctb = parseCtb(await ctbText(bytes), 'sample.ctb');
    expect(ctb.pens.length).toBe(255);
    expect(ctb.pens[0].rgb).toEqual([0, 0, 0]); // ACI 1 → black
    expect(ctb.pens[0].lw).toBeCloseTo(0.2);
    expect(ctb.pens[2].rgb).toEqual([0, 0, 255]); // ACI 3 → blue
    expect(ctb.pens[1].rgb).toBeNull(); // ACI 2: object colour
    expect(ctb.pens[4].gray).toBe(true);
    expect(penColor(255, 0, 0, ctb)).toEqual([0, 0, 0]);
    expect(penColor(0, 255, 0, ctb)).toEqual([0, 0, 255]);
  });
  it('monochrome and grayscale, and white prints black', () => {
    expect(aciOf(255, 0, 0)).toBe(1);
    expect(penColor(255, 0, 0, MONO)).toEqual([0, 0, 0]);
    const g = penColor(255, 0, 0, GRAY);
    expect(g[0]).toBe(g[1]);
    expect(penColor(255, 255, 255, null)).toEqual([0, 0, 0]);
    expect(penColor(255, 0, 0, null)).toEqual([255, 0, 0]);
  });
  it('true scale: 1:100 of a metre drawing on A3', () => {
    const o = { paper: 'A3', landscape: true, dpi: 200, box: { minX: 0, minY: 0, maxX: 30, maxY: 20 }, mmPerUnit: 1000 / 100, ctb: null, lineweights: true, visible: [], texts: true, fills: true };
    const S = sheetSize(o);
    expect(S.wMm).toBe(420);
    expect(S.hMm).toBe(297);
    const P = plotScale(o);
    expect(P.mmPerUnit).toBe(10);
    expect(plotScale({ ...o, mmPerUnit: null }).mmPerUnit).toBeCloseTo(Math.min(400 / 30, 277 / 20));
  });
});
