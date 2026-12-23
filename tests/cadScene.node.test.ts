import { describe, it, expect } from 'vitest';
import { readFileSync, existsSync } from 'node:fs';
import { read } from 'cadkit-wasm';
import { buildCadScene } from '../src/engine/cad/buildScene';

const DIR = process.env.OWLCAD_SAMPLES ?? '/tmp/samples';
const files = ['example_2018.dwg', 'Dynblocks.dwg', 'TS1.dwg', 'example_2018.dxf', 'Text.dxf'];

describe('buildCadScene on real drawings', () => {
  for (const f of files) {
    const p = `${DIR}/${f}`;
    it.skipIf(!existsSync(p))(f, () => {
      const doc = read(readFileSync(p));
      const s = buildCadScene(doc, f, { background: [14, 15, 16] });
      doc.free();
      console.log(f, JSON.stringify({ ...s.stats, kinds: undefined }), 'layers', s.layers.length, 'ext', s.extents, s.warnings, s.texts.slice(0, 3).map((t) => t.lines.join('|')));
      expect(s.segs.length / 4 + s.texts.length).toBeGreaterThan(0);
      expect(s.layers.reduce((a, l) => a + l.segCount, 0)).toBe(s.segs.length / 4);
      expect(Number.isFinite(s.extents.minX)).toBe(true);
    });
  }
});
