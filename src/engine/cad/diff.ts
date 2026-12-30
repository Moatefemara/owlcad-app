import type { CadScene, CadText } from './types';

/** What changed between two revisions of a drawing: lines and texts only in the new one, and only in the old one. */
export interface DrawingDiff { added: CadScene; removed: CadScene; addedSegs: number; removedSegs: number; addedTexts: number; removedTexts: number; same: number }

function keys(s: CadScene, tol: number) {
  const q = (v: number) => Math.round(v / tol);
  const segKey = (i: number) => {
    const a = s.segs, x1 = q(a[i]), y1 = q(a[i + 1]), x2 = q(a[i + 2]), y2 = q(a[i + 3]);
    return x1 < x2 || (x1 === x2 && y1 <= y2) ? `${x1},${y1},${x2},${y2}` : `${x2},${y2},${x1},${y1}`;
  };
  const textKey = (t: CadText) => `${q(t.x)},${q(t.y)},${t.lines.join('\n')}`;
  return { segKey, textKey };
}
function count(m: Map<string, number>, k: string, d: number) { m.set(k, (m.get(k) ?? 0) + d); }

/** both scenes must already share one origin (the compared drawing is placed on the open one) */
export function diffScenes(base: CadScene, other: CadScene, name: string): DrawingDiff {
  const e = base.extents;
  const diag = Math.hypot(e.maxX - e.minX, e.maxY - e.minY) || 1;
  const tol = Math.max(diag * 2e-6, 1e-6);
  const kb = keys(base, tol), ko = keys(other, tol);
  const segsB = new Map<string, number>(), segsO = new Map<string, number>();
  for (let i = 0; i + 3 < base.segs.length; i += 4) count(segsB, kb.segKey(i), 1);
  for (let i = 0; i + 3 < other.segs.length; i += 4) count(segsO, ko.segKey(i), 1);
  const pick = (s: CadScene, k: (i: number) => string, mine: Map<string, number>, theirs: Map<string, number>) => {
    const left = new Map(theirs); const out: number[] = []; let same = 0;
    for (let i = 0; i + 3 < s.segs.length; i += 4) {
      const key = k(i); const n = left.get(key) ?? 0;
      if (n > 0) { left.set(key, n - 1); same++; } else out.push(s.segs[i], s.segs[i + 1], s.segs[i + 2], s.segs[i + 3]);
    }
    void mine; return { out, same };
  };
  const add = pick(other, ko.segKey, segsO, segsB);
  const rem = pick(base, kb.segKey, segsB, segsO);
  const textsB = new Map<string, number>(); for (const t of base.texts) count(textsB, kb.textKey(t), 1);
  const textsO = new Map<string, number>(); for (const t of other.texts) count(textsO, ko.textKey(t), 1);
  const tPick = (list: CadText[], k: (t: CadText) => string, theirs: Map<string, number>) => {
    const left = new Map(theirs); return list.filter((t) => { const key = k(t); const n = left.get(key) ?? 0; if (n > 0) { left.set(key, n - 1); return false; } return true; });
  };
  const addT = tPick(other.texts, ko.textKey, textsB), remT = tPick(base.texts, kb.textKey, textsO);
  const make = (segs: number[], texts: CadText[], label: string, rgb: [number, number, number]): CadScene => {
    const n = segs.length / 4; const col = new Uint8Array(n * 6);
    for (let i = 0; i < n; i++) col.set([...rgb, ...rgb], i * 6);
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (let i = 0; i < segs.length; i += 2) { minX = Math.min(minX, segs[i]); maxX = Math.max(maxX, segs[i]); minY = Math.min(minY, segs[i + 1]); maxY = Math.max(maxY, segs[i + 1]); }
    const color = (rgb[0] << 16) | (rgb[1] << 8) | rgb[2];
    return {
      ...base, name: label, segs: new Float32Array(segs), segColors: col, segItems: new Uint32Array(n).fill(0xffffffff), itemKind: new Uint8Array(0),
      itemEnt: undefined, entBoxes: undefined, triPos: new Float32Array(0), triColors: new Uint8Array(0),
      texts: texts.map((t) => ({ ...t, layer: 0, color })), images: [], xrefs: [], layouts: [],
      layers: [{ name: label, color: rgb, visible: true, frozen: false, segStart: 0, segCount: n, triStart: 0, triCount: 0, textCount: texts.length }],
      extents: n ? { minX, minY, maxX, maxY } : base.extents,
    };
  };
  return {
    added: make(add.out, addT, `${name}|+`, [255, 77, 79]),
    removed: make(rem.out, remT, `${name}|−`, [46, 196, 110]),
    addedSegs: add.out.length / 4, removedSegs: rem.out.length / 4, addedTexts: addT.length, removedTexts: remT.length, same: add.same,
  };
}
