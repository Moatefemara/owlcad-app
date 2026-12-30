import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { analyze } from '../src/viewer3d/pieces';
import { classifyParts, furnitureMotions } from '../src/viewer3d/partMaterials';

// boxes in metres, Y up (up axis 1), each a separate piece
const box = (sx: number, sy: number, sz: number, x: number, y: number, z: number, rotY = 0) => {
  const g = new THREE.BoxGeometry(sx, sy, sz).toNonIndexed();
  g.deleteAttribute('uv');
  g.applyMatrix4(new THREE.Matrix4().makeRotationY(rotY));
  g.translate(x, y, z);
  return g;
};
const centre = (g: THREE.BufferGeometry, tris: number[]) => {
  const p = g.getAttribute('position'), c = new THREE.Vector3(); let n = 0;
  for (const t of tris) for (let k = 0; k < 3; k++) { c.add(new THREE.Vector3().fromBufferAttribute(p, t * 3 + k)); n++; }
  return c.divideScalar(n);
};
const turn = (v: THREE.Vector3, pivot: number[], axis: number[], a: number) => v.clone().sub(new THREE.Vector3(...pivot)).applyAxisAngle(new THREE.Vector3(...axis), a).add(new THREE.Vector3(...pivot));

describe('2.10 cabinet fronts and drawers', () => {
  // a base cabinet 0.8 wide, 0.6 deep, 0.86 high; front face at z = +0.3
  const carcass = box(0.8, 0.86, 0.58, 0, 0.43, -0.01);
  const doorL = box(0.39, 0.62, 0.018, -0.2, 0.36, 0.3);
  const doorR = box(0.39, 0.62, 0.018, 0.2, 0.36, 0.3);
  const handleL = box(0.012, 0.15, 0.02, -0.04, 0.55, 0.32); // near the meeting edge
  const handleR = box(0.012, 0.15, 0.02, 0.04, 0.55, 0.32);
  const drawer = box(0.79, 0.16, 0.018, 0, 0.77, 0.3);
  const pull = box(0.2, 0.012, 0.02, 0, 0.77, 0.32); // a bar handle
  const g = mergeGeometries([carcass, doorL, doorR, handleL, handleR, drawer, pull]);
  const roles = classifyParts(g, 1, 1, 'kitchenBase')!;
  const ms = furnitureMotions(g, roles, 1, 1, 'kitchenBase');
  it('finds two doors and one drawer, each moving on its own with its handle', () => {
    expect(ms.filter((m) => m.label === 'front')).toHaveLength(2);
    expect(ms.filter((m) => m.label === 'drawer')).toHaveLength(1);
    for (const m of ms) expect(roles[m.tris[0]] === 'front' || m.tris.some((t) => roles[t] === 'hardware')).toBe(true);
    // each handle moves with its own front only
    const owners = ms.map((m) => m.tris.filter((t) => roles[t] === 'hardware').length);
    expect(owners.every((n) => n === 12)).toBe(true);
  });
  it('a door hangs from the edge away from its handle and opens outward', () => {
    for (const m of ms.filter((x) => x.label === 'front')) {
      const c = centre(g, m.tris);
      const hingeOut = Math.abs(m.pivot[0]) > Math.abs(c.x); // the outer edges, away from the handles at the middle
      expect(hingeOut).toBe(true);
      const open = turn(c, m.pivot, m.axis, m.amount);
      expect(open.z).toBeGreaterThan(0.3); // in front of the cabinet, not into it
      expect(m.alt).toBeTruthy();
    }
  });
  it('a drawer slides straight out', () => {
    const d = ms.find((m) => m.label === 'drawer')!;
    expect(d.kind).toBe('slide');
    expect(d.axis[2]).toBe(1);
    expect(d.amount).toBeGreaterThan(0.2);
  });
});

describe('2.10 sliding windows and bifold doors', () => {
  it('both sashes of a slider slide, each toward the other', () => {
    const frame = mergeGeometries([box(2, 0.05, 0.1, 0, 0.975, 0), box(2, 0.05, 0.1, 0, 0.025, 0), box(0.05, 1, 0.1, -0.975, 0.5, 0), box(0.05, 1, 0.1, 0.975, 0.5, 0)]);
    const sash = (x: number, z: number) => [box(0.96, 0.04, 0.04, x, 0.93, z), box(0.96, 0.04, 0.04, x, 0.07, z), box(0.04, 0.82, 0.04, x - 0.46, 0.5, z), box(0.04, 0.82, 0.04, x + 0.46, 0.5, z)];
    const glass = (x: number, z: number) => box(0.88, 0.82, 0.006, x, 0.5, z);
    const s1 = mergeGeometries(sash(-0.47, -0.022)), s2 = mergeGeometries(sash(0.47, 0.022));
    const g = mergeGeometries([frame, s1, s2, glass(-0.47, -0.022), glass(0.47, 0.022)]);
    const a = analyze(g, { kind: 'window', up: 1, unit: 1, family: 'Slider' });
    const sl = a.motions.filter((m) => m.kind === 'slide');
    expect(sl).toHaveLength(2);
    expect(Math.sign(sl[0].axis[0])).toBe(-Math.sign(sl[1].axis[0]));
  });
  it('a bifold drawn folded open closes flat across the doorway', () => {
    // frame 0.83 wide in x at z = 0; two leaves 0.36 wide folded out to +z near the left jamb
    const frame = mergeGeometries([box(0.05, 2.2, 0.1, -0.39, 1.1, 0), box(0.05, 2.2, 0.1, 0.39, 1.1, 0), box(0.83, 0.05, 0.1, 0, 2.175, 0)]);
    const a1 = box(0.36, 2.1, 0.035, 0, 0, 0, -1.4); a1.translate(-0.36 + Math.cos(1.4) * 0.18, 1.06, 0.05 + Math.sin(1.4) * 0.18);
    const A = new THREE.Vector3(-0.36 + Math.cos(1.4) * 0.36, 0, 0.05 + Math.sin(1.4) * 0.36);
    const a2 = box(0.36, 2.1, 0.035, 0, 0, 0, 1.3); a2.translate(A.x + Math.cos(1.3) * 0.18, 1.06, A.z - Math.sin(1.3) * 0.18);
    const g = mergeGeometries([frame, a1, a2]);
    const an = analyze(g, { kind: 'door', up: 1, unit: 1, family: 'MJ_Door_Timber_Bifold', fileOpen: true });
    expect(an.motions).toHaveLength(2);
    expect(an.motions[1].parent).toBe(0);
    expect(an.motions.every((m) => m.startOpen && m.pre?.length)).toBe(true);
    // closed: both leaves turned flat (thin in depth) and side by side across the opening
    const closedBox = (m: typeof an.motions[number]) => {
      const c = g.clone();
      let M = new THREE.Matrix4();
      for (const r of m.pre!) M = new THREE.Matrix4().makeTranslation(...r.pivot).multiply(new THREE.Matrix4().makeRotationAxis(new THREE.Vector3(...r.axis), r.angle)).multiply(new THREE.Matrix4().makeTranslation(-r.pivot[0], -r.pivot[1], -r.pivot[2])).multiply(M);
      c.applyMatrix4(M);
      const b = new THREE.Box3(), p = c.getAttribute('position');
      for (const t of m.tris) for (let k = 0; k < 3; k++) b.expandByPoint(new THREE.Vector3().fromBufferAttribute(p, t * 3 + k));
      return b;
    };
    const b1 = closedBox(an.motions[0]), b2 = closedBox(an.motions[1]);
    expect(b1.max.z - b1.min.z).toBeLessThan(0.05);
    expect(b2.max.z - b2.min.z).toBeLessThan(0.05);
    expect(b1.max.x - b1.min.x).toBeGreaterThan(0.34);
    expect(b2.min.x).toBeGreaterThan(b1.max.x - 0.02);
  });
});
