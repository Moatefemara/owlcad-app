import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { regionAt } from '../src/tools/regionArea';
import { entityQty, summarize, toCsv } from '../src/tools/quantities';
import { analyze } from '../src/viewer3d/pieces';
import { finishFor, fileMaterials, fileOpenState } from '../src/viewer3d/rvtFinish';
import { mkLeader, mkText } from '../src/engine/cad/draft';
import { parseCommand } from '../src/ui/commands';
import { markupEntities, nearestAci } from '../src/engine/cad/markupExport';

const segsOf = (lines: number[][]) => new Float32Array(lines.flat());

describe('area by tap (BOUNDARY)', () => {
  // a 10 x 6 room with a 2 x 2 column inside a bigger box
  const lines = [
    [0, 0, 10, 0], [10, 0, 10, 6], [10, 6, 0, 6], [0, 6, 0, 0],
    [-5, -5, 20, -5], [20, -5, 20, 15], [20, 15, -5, 15], [-5, 15, -5, -5],
  ];
  const opts = { segs: segsOf(lines), layers: [{ segStart: 0, segCount: lines.length }], visible: [true], start: 4, max: 40 };
  it('finds the room around the tap within half a percent', () => {
    const r = regionAt(3, 3, opts)!;
    expect(r).toBeTruthy();
    expect(Math.abs(r.area - 60) / 60).toBeLessThan(0.005);
    expect(Math.abs(r.perimeter - 32) / 32).toBeLessThan(0.01);
  });
  it('a leak through a gap closes with the gap tolerance', () => {
    const open = [[0, 0, 4, 0], [4.3, 0, 10, 0], [10, 0, 10, 6], [10, 6, 0, 6], [0, 6, 0, 0]];
    const o = { segs: segsOf(open), layers: [{ segStart: 0, segCount: open.length }], visible: [true], start: 4, max: 20 };
    expect(regionAt(3, 3, o)).toBeNull();
    const r = regionAt(3, 3, { ...o, gap: 0.5 })!;
    expect(r).toBeTruthy();
    expect(Math.abs(r.area - 60) / 60).toBeLessThan(0.03);
  });
});

describe('take-off totals', () => {
  it('polyline with a bulge, circle, line and blocks', () => {
    // a 10 x 10 square whose top edge is a half circle outwards (bulge 1)
    const sq = { layer: 'A', kind: { type: 'polyline', closed: true, vertices: [{ position: { x: 0, y: 0 }, bulge: 0 }, { position: { x: 10, y: 0 }, bulge: 0 }, { position: { x: 10, y: 10 }, bulge: 1 }, { position: { x: 0, y: 10 }, bulge: 0 }] } };
    const q = entityQty(sq)!;
    expect(q.area).toBeCloseTo(100 + (Math.PI * 25) / 2, 6);
    expect(q.length).toBeCloseTo(30 + Math.PI * 5, 6);
    const c = entityQty({ layer: 'B', kind: { type: 'circle', center: { x: 0, y: 0 }, radius: 2 } })!;
    expect(c.area).toBeCloseTo(Math.PI * 4, 9);
    const s = summarize([q, c, entityQty({ layer: 'A', kind: { type: 'line', start: { x: 0, y: 0 }, end: { x: 3, y: 4 } } }),
      entityQty({ layer: 'F', kind: { type: 'insert', block: 'CHAIR' } }), entityQty({ layer: 'F', kind: { type: 'insert', block: 'CHAIR' } })]);
    expect(s.length).toBeCloseTo(30 + Math.PI * 5 + 4 * Math.PI + 5, 6);
    expect(s.blocks[0]).toMatchObject({ key: 'CHAIR', count: 2 });
    expect(s.byLayer.find((r) => r.key === 'A')!.count).toBe(2);
    expect(toCsv([['a', 1.5], ['ب', 'x,y']])).toBe('\ufeffa,1.5\r\nب,"x,y"');
  });
  it('ellipse and spline lengths', () => {
    const e = entityQty({ kind: { type: 'ellipse', center: { x: 0, y: 0 }, major_axis: { x: 10, y: 0 }, ratio: 0.5, start_param: 0, end_param: Math.PI * 2 } })!;
    expect(e.area).toBeCloseTo(Math.PI * 50, 6);
    expect(Math.abs(e.length - 48.4422) / 48.44).toBeLessThan(0.001); // Ramanujan
    const sp = entityQty({ kind: { type: 'spline', degree: 1, knots: [0, 0, 1, 1], control_points: [{ x: 0, y: 0 }, { x: 3, y: 4 }], weights: [] } })!;
    expect(sp.length).toBeCloseTo(5, 6);
  });
});

/** a door: frame around, a 40 mm leaf, a handle near one edge (metres, z up) */
function door() {
  const parts: THREE.BufferGeometry[] = [];
  const box = (w: number, d: number, h: number, x: number, y: number, z: number) => { const g = new THREE.BoxGeometry(w, d, h); g.translate(x, y, z); parts.push(g.toNonIndexed()); };
  box(0.05, 0.11, 2.2, -0.425, 0, 1.1); box(0.05, 0.11, 2.2, 0.425, 0, 1.1); box(0.9, 0.11, 0.05, 0, 0, 2.175);
  box(0.8, 0.04, 2.1, 0, 0, 1.05);
  box(0.08, 0.03, 0.025, 0.33, -0.04, 1.0);
  const pos: number[] = [];
  for (const g of parts) pos.push(...(g.getAttribute('position').array as Float32Array));
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  return g;
}

describe('family parts and opening', () => {
  it('finds the leaf, the handle and a 90 degree swing at the far edge', () => {
    const a = analyze(door(), { kind: 'door', up: 2, unit: 1 });
    const roles = new Set(a.triRole);
    expect(roles.has('panel')).toBe(true);
    expect(roles.has('hardware')).toBe(true);
    expect(a.motions).toHaveLength(1);
    const m = a.motions[0];
    expect(m.kind).toBe('swing');
    expect(Math.abs(Math.abs(m.amount) - Math.PI / 2)).toBeLessThan(1e-9);
    expect(m.pivot[0]).toBeCloseTo(-0.4, 6); // hinge away from the handle
    expect(m.tris.length).toBe(24); // leaf + handle
  });
  it('family materials by part, the open/closed switch and suggestions from the file', () => {
    const mats = fileMaterials({ els: {}, materials: [['AB Timber', 0x395e8b, 0], ['AB Glass', 0xcdb985, 0.7], ['AB Bath - vitreous white', 0xeef4f4, 0], ['Analytical Spaces', 0, 0]] } as any);
    expect(mats.map((m) => m.name)).toEqual(['AB Timber', 'AB Glass', 'AB Bath - vitreous white']);
    expect(mats[0].hex).toBe(0x8b5e39); // Revit keeps BGR
    const d = finishFor({ id: 1, ifc: 'IFCDOOR', name: '', category: 'Doors', family: 'AB_Door', type: 't', groups: [], matParams: { panel: 'AB Timber', glass: 'AB Glass' }, switches: { 'AB Open': false, 'AB Closed': true } } as any, mats);
    expect(d.kind).toBe('door');
    expect(d.roles.panel).toMatchObject({ name: 'AB Timber', source: 'family' });
    expect(d.roles.frame?.name).toBe('AB Timber');
    expect(fileOpenState({ switches: { 'AB Open': false, 'AB Closed': true } } as any)).toBe(false);
    const wc = finishFor({ id: 2, ifc: 'IFCSANITARYTERMINAL', name: '', category: 'Plumbing Fixtures', family: 'DirectShape', type: 'BF', mark: 'BF01', groups: [] } as any, mats);
    expect(wc.roles.body).toMatchObject({ name: 'AB Bath - vitreous white', source: 'suggested' });
    expect(finishFor({ id: 3, ifc: 'IFCWALL', name: '', category: 'Walls', family: 'Basic', type: 'x', groups: [] } as any, mats, true).roles.body).toBeUndefined();
  });
});

describe('text, leader, scale commands and markups', () => {
  it('MTEXT on request and a leader with arrow and text', () => {
    expect(mkText({ x: 0, y: 0 }, 'سلام', 2.5, 0, '0', 'left', { mtext: true, width: 40 }).kind).toMatchObject({ type: 'm_text', width: 40, plain: 'سلام' });
    const L = mkLeader({ x: 0, y: 0 }, { x: 10, y: 10 }, 'ملاحظة', 2, 'A', (r) => ({ kind: { type: 'hatch', ring: r } }));
    expect(L).toHaveLength(3);
    expect(L[0].kind.vertices).toHaveLength(3);
    expect(L[2].kind).toMatchObject({ type: 'm_text', attachment: 'middle_left' });
  });
  it('SCALE R, DIMSCALE, SCALETEXT, BOUNDARY and QTO parse', () => {
    expect(parseCommand('SCALE R 3000 4500')).toMatchObject({ a: 'xform', t: 'xscale', n: 1.5, ref: [3000, 4500] });
    expect(parseCommand('dimscale 50')).toMatchObject({ a: 'dimscale', v: 50 });
    expect(parseCommand('SCALETEXT 2')).toMatchObject({ a: 'scaletext', v: 2 });
    expect(parseCommand('BO')).toMatchObject({ a: 'tool', t: 'areatap' });
    expect(parseCommand('QTO')).toMatchObject({ a: 'qto' });
    expect(parseCommand('LEADER')).toMatchObject({ a: 'draw', t: 'dleader' });
  });
  it('markups go to DXF on their own layer', () => {
    const es = markupEntities([{ id: 1, kind: 'cloud', pts: [{ x: 0, y: 0 }, { x: 10, y: 5 }], color: '#FF4D4F', width: 2 }, { id: 2, kind: 'note', pts: [{ x: 1, y: 1 }], color: '#2F80ED', width: 2, text: 'راجع المقاس' }], [100, 200], 2.5);
    expect(es).toHaveLength(2);
    expect(es[0].layer).toBe('OWLCAD-MARKUP');
    expect(es[0].kind.vertices.every((v: any) => v.bulge === -1)).toBe(true);
    expect(es[1].kind.position).toMatchObject({ x: 101, y: 201 });
    expect(nearestAci('#FF4D4F')).toBe(1);
  });
});
