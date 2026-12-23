import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { read, CadDocument } from 'cadkit-wasm';
import { buildCadSceneAux } from '../src/engine/cad/buildScene';
import { normalizeIds, toIds, replay } from '../src/engine/cad/edit';
import { loopToRings } from '../src/engine/cad/hatch';
import { patternLines, restyleHatch, hatchArea, makeHatch, boundariesOf, suggestScale } from '../src/engine/cad/patterns';
import { mkLine, mkPoly, mkCircle } from '../src/engine/cad/draft';

const fx = (f: string) => readFileSync(new URL(`./fixtures/${f}`, import.meta.url));
const L = (a: number[], b: number[]) => ({ type: 'line', start: { x: a[0], y: a[1], z: 0 }, end: { x: b[0], y: b[1], z: 0 } });

describe('hatch boundaries', () => {
  it('one loop holding separate pieces gives separate rings, not wedges between them', () => {
    // two wall pieces in one edge loop, then a stray edge (as in a real hospital drawing)
    const loop = { edges: [L([0, 0], [1, 0]), L([1, 0], [1, 5]), L([1, 5], [0, 5]), L([0, 5], [0, 0.001]),
      L([0, 8], [1, 8]), L([1, 8], [1, 12]), L([1, 12], [0, 12]), L([0, 12], [0, 8]), L([3, -10], [3, 4])] };
    const rings = loopToRings(loop, 0.01);
    expect(rings.length).toBe(2);
    for (const r of rings) for (const p of r) expect(p.x).toBeLessThanOrEqual(1);
  });
  it('edges stored out of order still make one ring', () => {
    const rings = loopToRings({ edges: [L([0, 0], [4, 0]), L([4, 4], [0, 4]), L([4, 0], [4, 4]), L([0, 0], [0, 4])] }, 0.01);
    expect(rings.length).toBe(1);
    expect(rings[0].length).toBe(4);
  });
});

describe('hatch editing', () => {
  it('pattern lines follow the DWG layout (ANSI32 at 0.22 as in the real file)', () => {
    const l = patternLines('ANSI32', 0.22, 0)!;
    expect(l[0][0]).toBeCloseTo(Math.PI / 4);
    expect(l[0][3]).toBeCloseTo(-1.48174, 4);
    expect(l[0][4]).toBeCloseTo(1.48174, 4);
    expect(l[1][1]).toBeCloseTo(0.98783, 4);
    expect(suggestScale(40 * 3.175)).toBe(1);
  });
  it('restyles, measures, creates and exports hatches through the real engine', () => {
    const doc = read(fx('OWLCAD-pro-test.dxf'));
    const base = doc.toJSON(); normalizeIds(base);
    const rings = boundariesOf([mkPoly([{ x: 0, y: 0 }, { x: 4000, y: 0 }, { x: 4000, y: 3000 }, { x: 0, y: 3000 }], true, 'A'), mkCircle({ x: 2000, y: 1500 }, 500, 'A')], 0.05);
    expect(rings.length).toBe(2);
    const lines = boundariesOf([mkLine({ x: 0, y: 0 }, { x: 10, y: 0 }, 'A'), mkLine({ x: 10, y: 0 }, { x: 10, y: 10 }, 'A'), mkLine({ x: 10, y: 10 }, { x: 0, y: 0 }, 'A')], 1);
    expect(lines.length).toBe(1);
    const h = makeHatch(rings, { pattern: 'ANSI37', scale: 20, angle: 0, layer: 'OWL-HATCH' });
    expect(Math.abs(hatchArea(h) - (4000 * 3000 - Math.PI * 500 * 500)) / 11214601).toBeLessThan(0.001);
    const add = toIds(base, 0, { t: 'add', items: [h] });
    let j = replay(CadDocument as any, base, 0, [add]);
    const n = j.models[0].entities.length;
    const solid = restyleHatch(j.models[0].entities[n - 1], { pattern: 'SOLID' });
    const rep = toIds(j, 0, { t: 'replace', ents: [n - 1], items: [solid] });
    j = replay(CadDocument as any, base, 0, [add, rep]);
    const last = j.models[0].entities[j.models[0].entities.length - 1];
    expect(last.kind.solid).toBe(true);
    const d2 = CadDocument.fromJsonString(JSON.stringify(j));
    const r = buildCadSceneAux(d2, 'x.dxf', { background: [14, 15, 16] });
    const li = r.scene.layers.findIndex((l) => l.name === 'OWL-HATCH');
    expect(li).toBeGreaterThanOrEqual(0);
    expect(r.scene.layers[li].hatchTris).toBeGreaterThan(0);
    const dxf = new TextDecoder().decode(d2.toDxfBytes('R2018' as any));
    expect(dxf).toContain('OWL-HATCH');
    expect(dxf).toMatch(/\nHATCH\r?\n/);
    d2.free(); doc.free();
  });
  it('a pattern hatch keeps its lines at the end of its layer, so hatches can be hidden', () => {
    const doc = read(fx('hatch-tips.dxf'));
    const r = buildCadSceneAux(doc, 'h.dxf', { background: [14, 15, 16] });
    const tot = r.scene.layers.reduce((a, l) => a + (l.hatchSegs ?? 0), 0);
    expect(tot).toBeGreaterThan(10);
    doc.free();
  });
});
