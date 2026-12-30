import { describe, it, expect } from 'vitest';
import { diffScenes } from '../src/engine/cad/diff';

const scene = (segs: number[], texts: string[] = []): any => ({
  kind: '2d', name: 'x', format: 'dxf', version: '', units: 'mm', metersPerUnit: 0.001, origin: [0, 0], segs: new Float32Array(segs),
  segColors: new Uint8Array(segs.length / 4 * 6), segItems: new Uint32Array(segs.length / 4), itemKind: new Uint8Array(0), kindNames: [],
  triPos: new Float32Array(0), triColors: new Uint8Array(0), texts: texts.map((t, i) => ({ x: i * 10, y: 0, h: 2, rot: 0, lines: [t], ha: 0, va: 0, wf: 1, boxW: 0, color: 0, layer: 0, mtext: false, ls: 1 })),
  layers: [], extents: { minX: 0, minY: 0, maxX: 1000, maxY: 1000 }, stats: {}, warnings: [], models: [], images: [], xrefs: [], layouts: [], model: 0,
});
describe('drawing compare', () => {
  it('finds added and removed lines and texts, whatever the line direction', () => {
    const a = scene([0, 0, 100, 0, 100, 0, 100, 100, 0, 0, 0, 50], ['A', 'B']);
    const b = scene([100, 100, 100, 0, 0, 0, 100, 0, 0, 0, 200, 200], ['A', 'C']);
    const d = diffScenes(a, b, 'rev2');
    expect(d.same).toBe(2);
    expect(d.addedSegs).toBe(1); expect(Array.from(d.added.segs)).toEqual([0, 0, 200, 200]);
    expect(d.removedSegs).toBe(1); expect(Array.from(d.removed.segs)).toEqual([0, 0, 0, 50]);
    expect(d.addedTexts).toBe(1); expect(d.removedTexts).toBe(1);
  });
});
