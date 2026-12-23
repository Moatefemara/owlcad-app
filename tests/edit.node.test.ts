import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { read, CadDocument } from 'cadkit-wasm';
import { buildCadSceneAux } from '../src/engine/cad/buildScene';
import { normalizeIds, toIds, replay } from '../src/engine/cad/edit';
import { ItemIndex, boxSelect, wholeEntities, entitiesOf, combine, fromEntities, lassoSelect } from '../src/viewer2d/selection';
import { contentExtents } from '../src/viewer2d/fitExtents';
import { parseCommand } from '../src/ui/commands';

const fx = (f: string) => readFileSync(new URL(`./fixtures/${f}`, import.meta.url));

describe('editing the drawing', () => {
  it('moves, copies, recolours, hides and deletes real entities, and exports them', () => {
    const doc = read(fx('OWLCAD-pro-test.dxf'));
    const base = doc.toJSON(); normalizeIds(base);
    const n0 = base.models[0].entities.length;
    const first: any = base.models[0].entities[2];
    const ops = [
      toIds(base, 0, { t: 'xf', ents: [2], spec: { translate: [1000, 500] } }),
      toIds(base, 0, { t: 'copy', ents: [3], spec: { rotateZ: Math.PI / 2, origin: [0, 0] } }),
      toIds(base, 0, { t: 'prop', ents: [4], color: { type: 'aci', index: 1 }, layer: 'OWL-NEW', lw: { type: 'millimeters', value: 0.5 } }),
      toIds(base, 0, { t: 'vis', ents: [5], show: false }),
      toIds(base, 0, { t: 'del', ents: [6] }),
    ];
    const j = replay(CadDocument as any, base, 0, ops);
    const ents = j.models[0].entities;
    expect(ents.length).toBe(n0); // one copy added, one deleted
    const moved = ents.find((e: any) => e.id === first.id);
    expect(moved.kind.start.x).toBeCloseTo(first.kind.start.x + 1000);
    expect(moved.kind.start.y).toBeCloseTo(first.kind.start.y + 500);
    const rec = ents.find((e: any) => e.id === base.models[0].entities[4].id);
    expect(rec.layer).toBe('OWL-NEW');
    expect(rec.color).toEqual({ type: 'aci', index: 1 });
    expect(j.layers.some((l: any) => l.name === 'OWL-NEW')).toBe(true);
    expect(ents.find((e: any) => e.id === base.models[0].entities[5].id).visible).toBe(false);
    expect(ents.some((e: any) => e.id === base.models[0].entities[6].id)).toBe(false);
    const d2 = CadDocument.fromJsonString(JSON.stringify(j));
    const dxf = new TextDecoder().decode(d2.toDxfBytes('R2018' as any));
    expect(dxf).toContain('OWL-NEW');
    d2.free(); doc.free();
  });

  it('keeps the origin after an edit so the view and measurements stay put', () => {
    const doc = read(fx('OWLCAD-pro-test.dxf'));
    const a = buildCadSceneAux(doc, 'a', { background: [14, 15, 16] }).scene;
    const b = buildCadSceneAux(doc, 'b', { background: [14, 15, 16], origin: [a.origin[0] + 100, a.origin[1] - 50] }).scene;
    expect(b.segs[0]).toBeCloseTo(a.segs[0] - 100, 2);
    expect(b.segs[1]).toBeCloseTo(a.segs[1] + 50, 2);
    doc.free();
  });
});

describe('selection', () => {
  const doc = read(fx('OWLCAD-pro-test.dxf'));
  const scene = buildCadSceneAux(doc, 'a', { background: [14, 15, 16] }).scene;
  const idx = new ItemIndex(scene);
  const vis = scene.layers.map(() => true);
  const e = scene.extents;

  it('window keeps whole entities only, crossing takes what it touches', () => {
    const midX = (e.minX + e.maxX) / 2;
    const win = wholeEntities(idx, boxSelect(idx, vis, e.minX - 1, e.minY - 1, midX, e.maxY + 1, false), false);
    const cross = wholeEntities(idx, boxSelect(idx, vis, e.minX - 1, e.minY - 1, midX, e.maxY + 1, true), true);
    expect(entitiesOf(idx, cross).length).toBeGreaterThan(entitiesOf(idx, win).length);
    const all = wholeEntities(idx, boxSelect(idx, vis, e.minX - 1, e.minY - 1, e.maxX + 1, e.maxY + 1, false), false);
    expect(entitiesOf(idx, all).length).toBeGreaterThan(entitiesOf(idx, cross).length - 1);
  });

  it('adds and removes like AutoCAD pick-add and shift', () => {
    const ents = entitiesOf(idx, fromEntities(idx, [0, 1, 2]));
    const a = combine(idx, fromEntities(idx, [0, 1]), fromEntities(idx, [2]), 'add');
    expect(entitiesOf(idx, a).sort()).toEqual(ents.sort());
    const r = combine(idx, a, fromEntities(idx, [1]), 'remove');
    expect(entitiesOf(idx, r).sort()).toEqual([0, 2]);
  });

  it('lasso around everything selects everything', () => {
    const p = [{ x: e.minX - 10, y: e.minY - 10 }, { x: e.maxX + 10, y: e.minY - 10 }, { x: e.maxX + 10, y: e.maxY + 10 }, { x: e.minX - 10, y: e.maxY + 10 }];
    const l = lassoSelect(idx, vis, p, false);
    expect(l.items.length).toBeGreaterThan(0);
    expect(l.texts.length).toBe(scene.texts.length);
  });

  it('fit ignores a stray far-off line', () => {
    const c = contentExtents(scene, vis);
    expect(c.maxX - c.minX).toBeGreaterThan(0);
    expect(c.minX).toBeGreaterThanOrEqual(e.minX - 1e-6);
  });

  it('AutoCAD edit commands', () => {
    expect(parseCommand('E')).toEqual({ a: 'erase' });
    expect(parseCommand('M')).toEqual({ a: 'xform', t: 'xmove' });
    expect(parseCommand('RO')).toEqual({ a: 'xform', t: 'xrotate' });
    expect(parseCommand('CO')).toEqual({ a: 'xform', t: 'xcopy' });
    expect(parseCommand('ALL')).toEqual({ a: 'selall' });
  });
});

describe('zoom extents', () => {
  it('drops stray bits far from the drawing', () => {
    const doc = read(fx('stray.dxf'));
    const s = buildCadSceneAux(doc, 's', { background: [14, 15, 16] }).scene;
    const c = contentExtents(s, s.layers.map(() => true));
    const h = c.maxY - c.minY, w = c.maxX - c.minX;
    console.log('raw', s.extents, 'fit', c);
    expect(h).toBeLessThan(8000 * 1.1);
    expect(w).toBeLessThan(10000 * 1.1);
    doc.free();
  });
});

describe('dimension export', () => {
  it('writes OWLCAD dimensions as real DIMENSION entities that read back', async () => {
    const { dimEntities } = await import('../src/engine/cad/dimExport');
    const { addDimsToJson } = await import('../src/engine/cad/dimJson');
    const doc = read(fx('OWLCAD-pro-test.dxf'));
    const j = doc.toJSON();
    const ms: any[] = [
      { id: 1, kind: 'dimlin', pts: [{ x: 0, y: 0 }, { x: 5000, y: 0 }, { x: 2500, y: -900 }] },
      { id: 2, kind: 'dimali', pts: [{ x: 0, y: 0 }, { x: 3000, y: 4000 }, { x: 1000, y: 2500 }] },
      { id: 3, kind: 'dimrad', pts: [{ x: 9000, y: 6000 }, { x: 10500, y: 6000 }], r: 1500, arc: true },
    ];
    addDimsToJson(j, 0, dimEntities(ms, [0, 0], { txt: 250, asz: 250, exo: 60, exe: 120, gap: 80 }, () => '5000'));
    const out = CadDocument.fromJsonString(JSON.stringify(j)).toDxfBytes('R2018' as any);
    const back = read(out).toJSON();
    const dims = back.models[0].entities.filter((e: any) => e.kind.type === 'dimension' && e.layer === 'OWLCAD-DIM');
    expect(dims.length).toBe(2);
    expect(back.blocks.some((b: any) => b.name.startsWith('*D'))).toBe(true);
    expect(back.layers.some((l: any) => l.name === 'OWLCAD-DIM')).toBe(true);
    doc.free();
  });
});
