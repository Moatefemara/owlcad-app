import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { gripsFor, moveGrip, addVertex, removeVertex, toggleArc, joinEntities, setLineLengthAngle, outline, gripAnchor, bulgeThrough, segMid } from '../src/engine/cad/grips';
import { mkLine, mkPoly } from '../src/engine/cad/draft';
import { classifyParts, furnishKind, partFinishes } from '../src/viewer3d/partMaterials';

describe('grips', () => {
  it('line: ends, middle stretch, typed length', () => {
    const l = mkLine({ x: 0, y: 0 }, { x: 10, y: 0 }, '0');
    const g = gripsFor(l);
    expect(g.map((x) => x.kind)).toEqual(['start', 'end', 'mid']);
    const m = moveGrip(l, g[1], { x: 10, y: 5 });
    expect(m.kind.end).toMatchObject({ x: 10, y: 5 });
    const mv = moveGrip(l, g[2], { x: 5, y: 3 });
    expect(mv.kind.start).toMatchObject({ x: 0, y: 3 });
    expect(setLineLengthAngle(l, 4, 90).kind.end.y).toBeCloseTo(4);
    expect(gripAnchor(l, g[1])).toEqual({ x: 0, y: 0 });
  });
  it('polyline: vertex, segment stretch, add/remove vertex, arc', () => {
    const p = mkPoly([{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }], false, '0');
    const g = gripsFor(p);
    expect(g.filter((x) => x.kind === 'vertex')).toHaveLength(3);
    expect(g.filter((x) => x.kind === 'segmid')).toHaveLength(2);
    const s = moveGrip(p, g.find((x) => x.kind === 'segmid' && x.i === 0)!, { x: 5, y: -2 });
    expect(s.kind.vertices[0].position.y).toBe(-2);
    expect(s.kind.vertices[1].position.y).toBe(-2);
    const a = addVertex(p, 0);
    expect(a.kind.vertices).toHaveLength(4);
    expect(a.kind.vertices[1].position).toMatchObject({ x: 5, y: 0 });
    expect(removeVertex(a, 1).kind.vertices).toHaveLength(3);
    const arc = toggleArc(p, 0)!;
    expect(arc.kind.vertices[0].bulge).not.toBe(0);
    expect(toggleArc(arc, 0)!.kind.vertices[0].bulge).toBe(0);
    expect(outline(arc)[0].length).toBeGreaterThan(5);
  });
  it('bulge through a point is a half circle for the top of a circle', () => {
    const b = bulgeThrough({ x: -1, y: 0 }, { x: 0, y: 1 }, { x: 1, y: 0 });
    expect(Math.abs(b)).toBeCloseTo(1, 5);
    const m = segMid({ x: -1, y: 0 }, { x: 1, y: 0 }, b);
    expect(m.y).toBeCloseTo(1, 5);
  });
  it('JOIN: three lines end to end close into one polyline', () => {
    const j = joinEntities([mkLine({ x: 0, y: 0 }, { x: 1, y: 0 }, '0'), mkLine({ x: 1, y: 1 }, { x: 1, y: 0 }, '0'), mkLine({ x: 1, y: 1 }, { x: 0, y: 0 }, '0')], 1e-6);
    expect(j.kind.type).toBe('polyline');
    expect(j.kind.closed).toBe(true);
    expect(j.kind.vertices).toHaveLength(3);
    expect(joinEntities([mkLine({ x: 0, y: 0 }, { x: 1, y: 0 }, '0'), mkLine({ x: 5, y: 5 }, { x: 6, y: 5 }, '0')], 1e-6)).toBeNull();
  });
});

function box(g: number[], x0: number, y0: number, z0: number, x1: number, y1: number, z1: number) {
  const v = [[x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0], [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]];
  const f = [[0, 1, 2], [0, 2, 3], [4, 6, 5], [4, 7, 6], [0, 4, 5], [0, 5, 1], [1, 5, 6], [1, 6, 2], [2, 6, 7], [2, 7, 3], [3, 7, 4], [3, 4, 0]];
  for (const t of f) for (const k of t) g.push(...v[k]);
}
describe('part materials', () => {
  it('a kitchen base: worktop, fronts, handle, carcass', () => {
    const p: number[] = [];
    box(p, 0, 0, 0, 0.6, 0.55, 0.86);            // carcass (z up, metres)
    box(p, 0, 0, 0.861, 0.6, 0.6, 0.9);          // 40 mm worktop
    box(p, 0.01, 0.56, 0.1, 0.59, 0.58, 0.8);   // front on the +y face
    box(p, 0.25, 0.58, 0.7, 0.35, 0.6, 0.72);   // handle on it
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
    const r = classifyParts(g, 2, 1, 'kitchenBase')!;
    expect(r[0]).toBe('body');
    expect(r[12]).toBe('top');
    expect(r[24]).toBe('front');
    expect(r[36]).toBe('hardware');
  });
  it('kind from mark and size, materials from the model list', () => {
    const e: any = { category: 'Casework', family: 'DirectShape', type: 'KB', mark: 'KB01', comments: '' };
    expect(furnishKind(e, [0.6, 0.6, 0.86])).toBe('kitchenBase');
    const f: any = { category: 'Furniture', family: 'DirectShape', type: 'Furniture', comments: '' };
    expect(furnishKind(f, [2.0, 1.6, 0.6])).toBe('bed');
    expect(furnishKind({ ...f, category: 'Generic Models' }, [2.0, 1.6, 0.6])).toBeNull();
    const mats = [{ name: 'AB Kitchen - warm white fronts', hex: 0xe2e1d6, opacity: 1 }, { name: 'AB Kitchen worktop', hex: 0xd5d2c9, opacity: 1 }, { name: 'AB - Screed and bedding', hex: 0x9e9b91, opacity: 1 }, { name: 'AB Bedding', hex: 0xefebdf, opacity: 1 }];
    expect(partFinishes('kitchenBase', mats, e).front?.name).toBe('AB Kitchen - warm white fronts');
    expect(partFinishes('bed', mats, f).fabric?.name).toBe('AB Bedding');
  });
});
