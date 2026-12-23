import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { read, CadDocument } from 'cadkit-wasm';
import { buildCadSceneAux } from '../src/engine/cad/buildScene';
import { normalizeIds, toIds, replay } from '../src/engine/cad/edit';
import { mkLine, mkPoly, mkCircle, arc3, mkText, trimEntity, offsetEntity, filletLines } from '../src/engine/cad/draft';
import { complexSpec } from '../src/engine/cad/complexLt';

const fx = (f: string) => readFileSync(new URL(`./fixtures/${f}`, import.meta.url));

describe('drawing new objects into a real drawing', () => {
  it('adds LINE, PLINE, CIRCLE, ARC, TEXT and MTEXT that the engine reads, draws and exports', () => {
    const doc = read(fx('OWLCAD-pro-test.dxf'));
    const base = doc.toJSON(); normalizeIds(base);
    const n0 = base.models[0].entities.length;
    const items = [
      mkLine({ x: 0, y: 0 }, { x: 1000, y: 0 }, 'OWL-DRAW'),
      mkPoly([{ x: 0, y: 0 }, { x: 500, y: 0 }, { x: 500, y: 500 }], true, 'OWL-DRAW'),
      mkCircle({ x: 2000, y: 0 }, 250, 'OWL-DRAW'),
      arc3({ x: 0, y: 0 }, { x: 100, y: 100 }, { x: 200, y: 0 }, 'OWL-DRAW')!,
      mkText({ x: 0, y: -300 }, 'مرحبا OWLCAD', 120, 0, 'OWL-DRAW', 'center'),
      mkText({ x: 0, y: -600 }, 'سطر أول\nسطر تاني', 100, 0, 'OWL-DRAW'),
    ];
    const op = toIds(base, 0, { t: 'add', items });
    const j = replay(CadDocument as any, base, 0, [op]);
    expect(j.models[0].entities.length).toBe(n0 + items.length);
    const d2 = CadDocument.fromJsonString(JSON.stringify(j));
    const r = buildCadSceneAux(d2, 'x.dxf', { background: [14, 15, 16] });
    expect(r.scene.layers.some((l) => l.name === 'OWL-DRAW')).toBe(true);
    expect(r.scene.texts.some((t) => t.lines.join(' ').includes('مرحبا'))).toBe(true);
    expect(r.scene.texts.some((t) => t.lines.length === 2 && t.lines[1].includes('تاني'))).toBe(true);
    const dxf = new TextDecoder().decode(d2.toDxfBytes('R2018' as any));
    expect(dxf).toContain('OWL-DRAW');
    expect(dxf).toMatch(/\nMTEXT\r?\n/);
    const back = read(new TextEncoder().encode(dxf));
    expect(back.toJSON().models[0].entities.length).toBe(n0 + items.length);
    back.free(); d2.free(); doc.free();
  });

  it('replaces an entity with its trimmed pieces, and fillets two lines', () => {
    const doc = read(fx('OWLCAD-pro-test.dxf'));
    const base = doc.toJSON(); normalizeIds(base);
    const add = toIds(base, 0, { t: 'add', items: [mkLine({ x: 0, y: 0 }, { x: 100, y: 0 }, 'T'), mkLine({ x: 50, y: -50 }, { x: 50, y: 50 }, 'T'), mkLine({ x: 0, y: 10 }, { x: 0, y: 100 }, 'T')] });
    let j = replay(CadDocument as any, base, 0, [add]);
    const ents = j.models[0].entities;
    const L = ents.length;
    const h = ents[L - 3], v = ents[L - 2], v2 = ents[L - 1];
    const pieces = trimEntity(h, { x: 80, y: 0 }, [[50, -50, 50, 50]])!;
    expect(pieces.length).toBe(1);
    const rep = toIds(j, 0, { t: 'replace', ents: [L - 3], items: pieces });
    j = replay(CadDocument as any, base, 0, [add, rep]);
    const trimmed = j.models[0].entities.find((e: any) => e.kind.type === 'line' && e.layer === 'T' && Math.abs(e.kind.start.y) < 1e-9 && Math.abs(e.kind.end.y) < 1e-9);
    expect(Math.max(trimmed.kind.start.x, trimmed.kind.end.x)).toBeCloseTo(50);
    const off = offsetEntity(v, 20, { x: 100, y: 0 });
    expect(off.kind.start.x).toBeCloseTo(70);
    const f = filletLines(trimmed, { x: 20, y: 0 }, v2, { x: 0, y: 60 }, 5, 'T')!;
    expect(f.length).toBe(3);
    const d2 = CadDocument.fromJsonString(JSON.stringify(j));
    d2.free(); doc.free();
  });

  it('knows the complex linetypes, the batting insulation line among them', () => {
    expect(complexSpec({ name: 'BATTING', description: 'Batting SSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSS', pattern: [] } as any)?.kind).toBe('batting');
    expect(complexSpec({ name: 'ZIGZAG', description: '/\\/\\/\\/\\/\\/\\/\\/\\/\\/\\/\\/\\/\\/\\/\\/\\/\\/\\/', pattern: [] } as any)?.kind).toBe('zigzag');
    expect(complexSpec({ name: 'GAS_LINE', description: 'Gas line ----GAS----GAS----GAS----GAS----GAS----GAS--', pattern: [] } as any)?.kind).toBe('text');
    expect(complexSpec({ name: 'TRACKS', description: 'Tracks -|-|-|-|-|-|-|-|-|-|-|-|-|-|-|-|-|-|-|-|-|-|-|-|-|-', pattern: [] } as any)?.kind).toBe('tracks');
  });

  it('draws the complex linetypes of a real file as geometry', () => {
    const doc = read(fx('linetypes-complex.dxf'));
    const r = buildCadSceneAux(doc, 'lt.dxf', { background: [14, 15, 16] });
    expect(r.scene.stats.segments).toBeGreaterThan(0);
    doc.free();
  });
});

describe('hatch patterns stay inside their boundary', () => {
  it('lines through boundary corners do not leak (the 2.2 spill)', () => {
    const doc = read(fx('hatch-tips.dxf'));
    const polys: { x: number; y: number }[][] = [];
    for (const e of doc.toJSON().models[0].entities as any[]) for (const L of e.kind.loops ?? []) for (const ed of L.edges ?? []) if (ed.vertices) polys.push(ed.vertices.map((v: any) => v.position));
    const r = buildCadSceneAux(doc, 'h.dxf', { background: [14, 15, 16] });
    const s = r.scene, o = s.origin;
    const inside = (x: number, y: number) => polys.some((P) => {
      let c = false;
      for (let i = 0, j = P.length - 1; i < P.length; j = i++) {
        const a = P[i], b = P[j];
        if ((a.y > y) !== (b.y > y) && x < ((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x) c = !c;
      }
      return c;
    });
    let n = 0;
    for (let i = 0; i < s.segItems.length; i++) {
      if (s.segItems[i] !== 0xffffffff) continue;
      const mx = (s.segs[4 * i] + s.segs[4 * i + 2]) / 2 + o[0], my = (s.segs[4 * i + 1] + s.segs[4 * i + 3]) / 2 + o[1];
      expect(inside(mx, my)).toBe(true);
      n++;
    }
    expect(n).toBeGreaterThan(10);
    doc.free();
  });
});
