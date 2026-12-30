import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { cutWallOpenings, wallWithOpenings } from '../src/viewer3d/wallOpenings';

/** a closed surface: every edge is shared by exactly two triangles, with opposite directions */
function watertight(pos: number[]) {
  const key = (i: number) => `${pos[i].toFixed(5)},${pos[i + 1].toFixed(5)},${pos[i + 2].toFixed(5)}`;
  const edges = new Map<string, number>();
  for (let t = 0; t < pos.length; t += 9) for (let k = 0; k < 3; k++) {
    const a = key(t + 3 * k), b = key(t + 3 * ((k + 1) % 3));
    edges.set(`${a}|${b}`, (edges.get(`${a}|${b}`) ?? 0) + 1);
  }
  for (const [e, n] of edges) { const [a, b] = e.split('|'); if (n !== 1 || edges.get(`${b}|${a}`) !== 1) return false; }
  return true;
}
const volume = (pos: number[]) => { let v = 0; for (let t = 0; t < pos.length; t += 9) { const a = new THREE.Vector3(pos[t], pos[t + 1], pos[t + 2]), b = new THREE.Vector3(pos[t + 3], pos[t + 4], pos[t + 5]), c = new THREE.Vector3(pos[t + 6], pos[t + 7], pos[t + 8]); v += a.dot(b.clone().cross(c)) / 6; } return v; };

describe('wall openings', () => {
  it('a wall with a door and a window stays a closed solid with the openings taken out', () => {
    const { pos } = wallWithOpenings(5, 0.2, 3, [{ s0: 1, s1: 1.9, h0: 0, h1: 2.2 }, { s0: 3, s1: 4.2, h0: 1, h1: 2.2 }]);
    expect(watertight(pos)).toBe(true);
    expect(volume(pos)).toBeCloseTo(0.2 * (15 - 0.9 * 2.2 - 1.2 * 1.2), 6);
  });

  for (const [rot, mirror, swap] of [[0.4, false, false], [0.4, true, false], [-1.1, false, true], [2.0, true, true]] as [number, boolean, boolean][]) {
    it(`cuts the door that sits in a box wall (turned ${rot}, ${mirror ? 'mirrored' : 'not mirrored'}, ${swap ? 'thickness first' : 'length first'})`, () => {
      const scene = new THREE.Group();
      scene.rotation.x = -Math.PI / 2; // Revit Z up, the way the converter's GLB arrives
      scene.scale.setScalar(0.3048);
      const box = swap ? new THREE.BoxGeometry(0.33, 20, 9.84).translate(0, 10, 4.92) : new THREE.BoxGeometry(20, 0.33, 9.84).translate(10, 0, 4.92);
      const wall = new THREE.Mesh(box, new THREE.MeshStandardMaterial());
      wall.userData.ifcType = 'IFCWALL';
      const dbox = swap ? new THREE.BoxGeometry(0.36, 2.95, 7.22).translate(0, 6, 3.61) : new THREE.BoxGeometry(2.95, 0.36, 7.22).translate(6, 0, 3.61);
      const door = new THREE.Mesh(dbox, new THREE.MeshStandardMaterial());
      door.userData.ifcType = 'IFCDOOR';
      const place = new THREE.Group(); place.rotation.z = rot; if (mirror) place.scale.x = -1; // a mirrored placement, as Revit writes some
      place.add(wall, door); scene.add(place);
      expect(cutWallOpenings(scene, (m: any) => m.userData.ifcType)).toBe(1);
      const pos = Array.from(wall.geometry.getAttribute('position').array as Float32Array);
      expect(watertight(pos)).toBe(true);
      // outward winding in the wall's own space: three.js flips the front face itself for a mirrored object
      expect(volume(pos)).toBeCloseTo(0.33 * (20 * 9.84 - 2.95 * 7.22), 3);
    });
  }

  it('leaves walls with nothing in them alone', () => {
    const scene = new THREE.Group();
    const wall = new THREE.Mesh(new THREE.BoxGeometry(4, 3, 0.2), new THREE.MeshStandardMaterial());
    wall.userData.ifcType = 'IFCWALL';
    const door = new THREE.Mesh(new THREE.BoxGeometry(1, 2, 0.2).translate(10, 0, 0), new THREE.MeshStandardMaterial());
    door.userData.ifcType = 'IFCDOOR';
    scene.add(wall, door);
    const g = wall.geometry;
    expect(cutWallOpenings(scene, (m: any) => m.userData.ifcType)).toBe(0);
    expect(wall.geometry).toBe(g);
  });
});
