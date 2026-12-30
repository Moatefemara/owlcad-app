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

  it('cuts the door that sits in a box wall, in any orientation', () => {
    const scene = new THREE.Group();
    scene.rotation.x = -Math.PI / 2; // Revit Z up, the way the converter's GLB arrives
    scene.scale.setScalar(0.3048);
    const wall = new THREE.Mesh(new THREE.BoxGeometry(20, 0.33, 9.84).translate(10, 0, 4.92), new THREE.MeshStandardMaterial());
    wall.userData.ifcType = 'IFCWALL';
    wall.rotation.z = 0.4;
    const door = new THREE.Mesh(new THREE.BoxGeometry(2.95, 0.36, 7.22).translate(6, 0, 3.61), new THREE.MeshStandardMaterial());
    door.userData.ifcType = 'IFCDOOR';
    door.rotation.z = 0.4;
    scene.add(wall, door);
    const n = cutWallOpenings(scene, (m: any) => m.userData.ifcType);
    expect(n).toBe(1);
    const pos = Array.from(wall.geometry.getAttribute('position').array as Float32Array);
    expect(watertight(pos)).toBe(true);
    expect(Math.abs(volume(pos))).toBeCloseTo(0.33 * (20 * 9.84 - 2.95 * 7.22), 3);
  });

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
