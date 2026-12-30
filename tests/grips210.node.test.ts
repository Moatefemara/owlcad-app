/**
 * Grip editing on drawings as they come from real files: mirrored polylines and arcs (normal −Z),
 * blocks, texts and splines, and EXPLODE so a block's lines can be edited.
 */
import { describe, it, expect } from 'vitest';
import { read, CadDocument } from 'cadkit-wasm';
import { gripsFor, moveGrip, toPlan, canGrip, segMid, outline } from '../src/engine/cad/grips';
import { normalizeIds, toIds, replay } from '../src/engine/cad/edit';
import { buildCadScene } from '../src/engine/cad/buildScene';

const dxf = (ents: (string | number)[], blocks: (string | number)[] = []) => Buffer.from([0, 'SECTION', 2, 'HEADER', 9, '$ACADVER', 1, 'AC1015', 0, 'ENDSEC',
  0, 'SECTION', 2, 'BLOCKS', ...blocks, 0, 'ENDSEC', 0, 'SECTION', 2, 'ENTITIES', ...ents, 0, 'ENDSEC', 0, 'EOF'].join('\r\n') + '\r\n', 'latin1');
const first = (doc: any) => doc.entities(0, { offset: 0, limit: 10 }).entities.map((x: any) => x.entity);
/** world points of what the drawing shows (the line buffer, which reads the plane correctly) */
const drawn = (doc: any) => { const s = buildCadScene(doc, 'x', { background: [0, 0, 0] }); const o = s.origin; const pts: { x: number; y: number }[] = []; for (let i = 0; i < s.segs.length; i += 2) pts.push({ x: s.segs[i] + o[0], y: s.segs[i + 1] + o[1] }); return pts; };
const near = (p: { x: number; y: number }, pts: { x: number; y: number }[], tol: number) => pts.some((q) => Math.hypot(q.x - p.x, q.y - p.y) < tol);

describe('mirrored plane (normal −Z)', () => {
  it('puts the middle grip of a bulged polyline segment on the drawn arc', () => {
    const doc = read(dxf([0, 'LWPOLYLINE', 8, '0', 90, 2, 70, 0, 10, 0, 20, 0, 42, 1, 10, 10, 20, 0, 210, 0, 220, 0, 230, -1]));
    const e = toPlan(first(doc)[0]);
    const mid = gripsFor(e).find((g) => g.kind === 'segmid')!;
    expect(mid.p.y).toBeCloseTo(-5, 6); // the drawn half circle hangs below the chord
    expect(near(mid.p, drawn(doc), 0.2)).toBe(true);
  });
  it('puts arc grips on the drawn arc', () => {
    const doc = read(dxf([0, 'ARC', 8, '0', 10, 5, 20, 5, 30, 0, 40, 2, 50, 0, 51, 90, 210, 0, 220, 0, 230, -1]));
    const e = toPlan(first(doc)[0]);
    const pts = drawn(doc);
    for (const g of gripsFor(e).filter((g) => g.kind !== 'center')) expect(near(g.p, pts, 0.15)).toBe(true);
    // the rubber band follows the same arc
    for (const q of outline(e)[0]) expect(near(q, pts, 0.15)).toBe(true);
  });
  it('keeps a straight segment straight and moves only the dragged vertex', () => {
    const doc = read(dxf([0, 'LWPOLYLINE', 8, '0', 90, 3, 70, 0, 10, 0, 20, 0, 10, 10, 20, 0, 10, 10, 20, 5, 210, 0, 220, 0, 230, -1]));
    const e = toPlan(first(doc)[0]);
    const v1 = gripsFor(e).find((g) => g.kind === 'vertex' && g.i === 1)!;
    expect(v1.p.x).toBeCloseTo(-10, 6);
    const e2 = moveGrip(e, v1, { x: -12, y: 1 });
    expect(e2.kind.normal.z).toBe(1);
    expect(e2.kind.vertices.map((v: any) => [v.position.x, v.position.y])).toEqual([[0, 0], [-12, 1], [-10, 5]]);
  });
});

describe('more objects take grips', () => {
  it('a block, a text and a point move by one base grip', () => {
    const doc = read(dxf([0, 'INSERT', 8, '0', 2, 'B', 10, 5, 20, 7, 30, 0, 0, 'TEXT', 8, '0', 10, 1, 20, 2, 30, 0, 40, 1, 1, 'AB', 0, 'POINT', 8, '0', 10, 3, 20, 4, 30, 0],
      [0, 'BLOCK', 8, '0', 2, 'B', 70, 0, 10, 0, 20, 0, 30, 0, 3, 'B', 0, 'LINE', 8, '0', 10, 0, 20, 0, 30, 0, 11, 1, 21, 0, 31, 0, 0, 'ENDBLK', 8, '0']));
    for (const e of first(doc)) {
      expect(canGrip(e)).toBe(true);
      const g = gripsFor(e);
      expect(g).toHaveLength(1);
      expect(g[0].kind).toBe('base');
      expect(moveGrip(e, g[0], { x: g[0].p.x + 2, y: g[0].p.y - 1 }).__move).toEqual([2, -1]);
    }
  });
  it('a spline moves one control point', () => {
    const doc = read(dxf([0, 'SPLINE', 8, '0', 70, 8, 71, 3, 72, 8, 73, 4, 40, 0, 40, 0, 40, 0, 40, 0, 40, 1, 40, 1, 40, 1, 40, 1,
      10, 0, 20, 0, 30, 0, 10, 1, 20, 2, 30, 0, 10, 3, 20, 2, 30, 0, 10, 4, 20, 0, 30, 0]));
    const e = first(doc)[0];
    expect(canGrip(e)).toBe(true);
    const g = gripsFor(e);
    expect(g).toHaveLength(4);
    const e2 = moveGrip(e, g[1], { x: 1, y: 5 });
    expect(e2.kind.control_points[1]).toMatchObject({ x: 1, y: 5 });
    expect(e2.kind.control_points[2]).toMatchObject({ x: 3, y: 2 });
  });
});

describe('EXPLODE', () => {
  it('breaks a mirrored block into lines in the same place, which then take vertex grips', () => {
    const bytes = dxf([0, 'INSERT', 8, '0', 2, 'B2', 10, 10, 20, 0, 30, 0, 210, 0, 220, 0, 230, -1],
      [0, 'BLOCK', 8, '0', 2, 'B2', 70, 0, 10, 0, 20, 0, 30, 0, 3, 'B2', 0, 'LINE', 8, '0', 10, 0, 20, 0, 30, 0, 11, 4, 21, 0, 31, 0, 0, 'LWPOLYLINE', 8, '0', 90, 2, 70, 0, 10, 0, 20, 1, 10, 4, 20, 1, 0, 'ENDBLK', 8, '0']);
    const doc = read(bytes);
    const before = drawn(doc);
    const base = doc.toJSON(); normalizeIds(base);
    const ops = [toIds(base, 0, { t: 'explode', ents: [0] })];
    const j = replay(CadDocument as any, base, 0, ops);
    const ents = j.models[0].entities;
    expect(ents.map((e: any) => e.kind.type).sort()).toEqual(['line', 'polyline']);
    const d2 = CadDocument.fromJsonString(JSON.stringify(j));
    const after = drawn(d2);
    for (const p of before) expect(near(p, after, 1e-6)).toBe(true);
    for (const e of ents) { expect(canGrip(e)).toBe(true); for (const g of gripsFor(toPlan(e)).filter((g) => g.kind !== 'mid' && g.kind !== 'segmid')) expect(near(g.p, after, 1e-6)).toBe(true); }
  });
});
