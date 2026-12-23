import { describe, it, expect } from 'vitest';
import { readFileSync, existsSync } from 'node:fs';
import { read } from 'cadkit-wasm';
import { buildCadSceneAux } from '../src/engine/cad/buildScene';
import { computeStyles, readTables, segmentStyles } from '../src/engine/cad/styles';
import { layoutList, buildLayout } from '../src/engine/cad/layouts';

const DIR = process.env.OWLCAD_SAMPLES ?? '/tmp/samples';

describe('lineweights, linetypes and layouts', () => {
  const p = `${DIR}/Dynblocks.dwg`;
  it.skipIf(!existsSync(p))('Dynblocks.dwg styles + layout', () => {
    const doc = read(readFileSync(p));
    const { scene, aux } = buildCadSceneAux(doc, 'Dynblocks.dwg', { background: [14, 15, 16] });
    const tables = readTables(doc);
    const t0 = Date.now();
    const st = computeStyles(doc, aux, tables);
    const { style, dash } = segmentStyles(scene.segs, scene.segItems, scene.layers, st);
    const lws = new Map<number, number>();
    for (let i = 0; i < style.length; i += 4) lws.set(style[i], (lws.get(style[i]) ?? 0) + 1);
    console.log('styles ms', Date.now() - t0, 'lw histogram', [...lws.entries()].sort((a, b) => a[0] - b[0]), 'linetypes', st.linetypes.map((l) => l.name), 'dashed segs', style.filter((_, i) => i % 4 === 1 && style[i] > 0).length);
    expect(lws.size).toBeGreaterThan(1);
    expect(dash.length).toBe(scene.segItems.length * 2);
    const lays = layoutList(doc);
    console.log('layouts', lays);
    expect(lays.length).toBeGreaterThan(0);
    const L = buildLayout(doc, lays[0].index, lays[0].name, [14, 15, 16], new Map(), tables);
    console.log('layout', L.name, 'vps', L.viewports, 'sheet', L.sheet);
    expect(L.viewports.length).toBe(1);
    doc.free();
  });
  for (const f of ['example_2018.dwg', 'TS1.dwg', 'example_2018.dxf']) {
    const q = `${DIR}/${f}`;
    it.skipIf(!existsSync(q))(f + ' styles', () => {
      const doc = read(readFileSync(q));
      const { scene, aux } = buildCadSceneAux(doc, f, { background: [14, 15, 16] });
      const st = computeStyles(doc, aux, readTables(doc));
      const { style } = segmentStyles(scene.segs, scene.segItems, scene.layers, st);
      expect(style.length).toBe(scene.segItems.length * 4);
      console.log(f, 'layouts', layoutList(doc), 'images', scene.images.length, 'xrefs', scene.xrefs.length);
      doc.free();
    });
  }
});

describe('pro fixture', () => {
  const p = `${__dirname}/fixtures/OWLCAD-pro-test.dxf`;
  it('lineweights, linetypes, image, xref, layout', () => {
    const doc = read(readFileSync(p));
    const xb = new Map<string, string | null>();
    for (const b of doc.blocks()) if (b.isXref) xb.set(b.name, b.xrefPath ?? null);
    const { scene, aux } = buildCadSceneAux(doc, 'pro.dxf', { background: [14, 15, 16], xrefBlocks: xb });
    const tables = readTables(doc);
    const st = computeStyles(doc, aux, tables);
    const { style } = segmentStyles(scene.segs, scene.segItems, scene.layers, st);
    const lws = new Set<number>(), lts = new Set<number>();
    for (let i = 0; i < style.length; i += 4) { lws.add(style[i]); lts.add(style[i + 1]); }
    console.log('pro: lw', [...lws].sort((a, b) => a - b), 'lt', [...lts], st.linetypes.map((l) => l.name + ':' + l.pattern.join(',')), 'ltscale', st.ltscale, 'lwDisplay', st.lwDisplay);
    console.log('images', scene.images, 'xrefs', scene.xrefs, 'xrefBlocks', [...xb]);
    expect(lws.has(70)).toBe(true);
    expect(lws.has(100)).toBe(true);
    expect(lws.has(60)).toBe(true); // ByBlock inside TABLE takes the insert's 0.60
    expect(lts.size).toBeGreaterThan(2);
    expect(st.ltscale).toBe(50);
    expect(scene.images.length).toBe(1);
    expect(scene.xrefs.length).toBe(1);
    const lays = layoutList(doc);
    expect(lays.map((l) => l.name)).toContain('A3 Sheet');
    const L = buildLayout(doc, lays.find((l) => l.name === 'A3 Sheet')!.index, 'A3 Sheet', [14, 15, 16], xb, tables);
    console.log('layout sheet', L.sheet, 'vps', L.viewports.length, 'paper segs', L.scene.segs.length / 4, 'texts', L.scene.texts.map((t) => t.lines.join('')));
    expect(L.viewports.length).toBe(2);
    expect(L.scene.texts.length).toBe(2);
    doc.free();
  });
});
