import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { creaseEdges, isPlaceholderMaterial } from '../src/viewer3d/Viewer3D';

describe('3D edges and materials', () => {
  it('keeps only the 12 corner edges of a box', () => {
    const g = creaseEdges(new THREE.BoxGeometry(1, 2, 3), 32);
    expect(g.getAttribute('position').count / 2).toBe(12);
  });
  it('draws no lines across a flat tiled floor', () => {
    const g = creaseEdges(new THREE.PlaneGeometry(6, 6, 10, 10), 32);
    expect(g.getAttribute('position').count).toBe(0);
  });
  it('smooth cylinder sides give no facet lines', () => {
    const g = creaseEdges(new THREE.CylinderGeometry(1, 1, 2, 48, 1, true), 32);
    expect(g.getAttribute('position').count).toBe(0);
  });
  it('recognises converter placeholder materials', () => {
    expect(isPlaceholderMaterial('Category IFCFURNITURE', 'rvt-rs')).toBe(true);
    expect(isPlaceholderMaterial('Default Wall', 'file')).toBe(true);
    expect(isPlaceholderMaterial('AB Timber', 'file')).toBe(false);
  });
});

import { readFileSync } from 'node:fs';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
describe('Revit-style sample model', () => {
  it('reads categories and tells converter colours from real materials', async () => {
    const buf = readFileSync(new URL('./fixtures/OWLCAD-room-sample.glb', import.meta.url));
    const g: any = await new Promise((res, rej) => new GLTFLoader().parse(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength), '', res, rej));
    const rows: [string, boolean][] = [];
    g.scene.traverse((o: any) => { if (o.isMesh) rows.push([o.userData.ifcType ?? o.parent?.userData?.ifcType, isPlaceholderMaterial(o.material.name, o.material.userData?.colourSource ?? 'file')]); });
    expect(rows.length).toBe(15);
    expect(rows.filter(([c]) => c === 'IFCFURNITURE').map(([, p]) => p)).toEqual([true, true, false]);
    expect(rows.find(([c]) => c === 'IFCDOOR')?.[1]).toBe(false);
  });
});
