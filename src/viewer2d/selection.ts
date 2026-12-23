/** Window / crossing / similar selection over the scene's drawn items, with totals. */
import type { CadScene } from '../engine/cad/types';

export interface SelectionSet {
  items: number[];
  texts: number[];
  /** entities drawn only as fills (hatch, solid, dimension blocks) */
  ents?: number[];
}
export type SelMode = 'add' | 'remove' | 'replace';

export interface SelectionSummary {
  /** objects (drawing entities), as AutoCAD counts them */
  objects: number;
  count: number;
  texts: number;
  length: number;
  byKind: [string, number][];
  byLayer: [string, number][];
  bbox: { minX: number; minY: number; maxX: number; maxY: number } | null;
}

/** per item: bbox and layer, built once per scene */
export class ItemIndex {
  n: number;
  minX: Float32Array; minY: Float32Array; maxX: Float32Array; maxY: Float32Array;
  layer: Uint16Array;
  first: Uint32Array; // first segment of the item (segments of an item are consecutive per layer)
  constructor(public scene: CadScene) {
    const n = scene.itemKind.length;
    this.n = n;
    this.minX = new Float32Array(n).fill(Infinity); this.minY = new Float32Array(n).fill(Infinity);
    this.maxX = new Float32Array(n).fill(-Infinity); this.maxY = new Float32Array(n).fill(-Infinity);
    this.layer = new Uint16Array(n);
    this.first = new Uint32Array(n).fill(0xffffffff);
    const s = scene.segs, it = scene.segItems;
    scene.layers.forEach((L, li) => {
      for (let i = L.segStart; i < L.segStart + L.segCount; i++) {
        const k = it[i];
        if (k === 0xffffffff || k >= n) continue;
        const x1 = s[i * 4], y1 = s[i * 4 + 1], x2 = s[i * 4 + 2], y2 = s[i * 4 + 3];
        if (x1 < this.minX[k]) this.minX[k] = x1; if (x2 < this.minX[k]) this.minX[k] = x2;
        if (y1 < this.minY[k]) this.minY[k] = y1; if (y2 < this.minY[k]) this.minY[k] = y2;
        if (x1 > this.maxX[k]) this.maxX[k] = x1; if (x2 > this.maxX[k]) this.maxX[k] = x2;
        if (y1 > this.maxY[k]) this.maxY[k] = y1; if (y2 > this.maxY[k]) this.maxY[k] = y2;
        this.layer[k] = li;
        if (this.first[k] === 0xffffffff) this.first[k] = i;
      }
    });
  }
  private _entItems: Map<number, number[]> | null = null;
  private _entTexts: Map<number, number[]> | null = null;
  private _entBoxes: Map<number, number[]> | null = null;
  /** items of one drawing entity (all parts of a block reference) */
  entItems(e: number): number[] {
    if (!this._entItems) {
      const m = new Map<number, number[]>();
      const ie = this.scene.itemEnt;
      if (ie) for (let k = 0; k < this.n; k++) { if (!Number.isFinite(this.minX[k])) continue; const l = m.get(ie[k]); l ? l.push(k) : m.set(ie[k], [k]); }
      this._entItems = m;
    }
    return this._entItems.get(e) ?? [];
  }
  entTexts(e: number): number[] {
    if (!this._entTexts) {
      const m = new Map<number, number[]>();
      this.scene.texts.forEach((t, i) => { const k = t.ent ?? -1; if (k < 0) return; const l = m.get(k); l ? l.push(i) : m.set(k, [i]); });
      this._entTexts = m;
    }
    return this._entTexts.get(e) ?? [];
  }
  entBox(e: number): number[] | null {
    if (!this._entBoxes) {
      const m = new Map<number, number[]>();
      const b = this.scene.entBoxes;
      if (b) for (let i = 0; i + 4 < b.length; i += 5) m.set(b[i], [b[i + 1], b[i + 2], b[i + 3], b[i + 4]]);
      this._entBoxes = m;
    }
    return this._entBoxes.get(e) ?? null;
  }
  allEntBoxes() { this.entBox(-1); return this._entBoxes!; }
  /** entity of an item, or -1 */
  itemEnt(k: number) { const ie = this.scene.itemEnt; return ie && k < ie.length && ie[k] !== 0xffffffff ? ie[k] : -1; }
}

/** drawing entities in a selection */
export function entitiesOf(idx: ItemIndex, sel: SelectionSet): number[] {
  const out = new Set<number>();
  for (const k of sel.items) { const e = idx.itemEnt(k); if (e >= 0) out.add(e); }
  for (const i of sel.texts) { const e = idx.scene.texts[i]?.ent ?? -1; if (e >= 0) out.add(e); }
  for (const e of sel.ents ?? []) out.add(e);
  return [...out];
}

/** whole entities: every item and text they draw */
export function fromEntities(idx: ItemIndex, ents: Iterable<number>): SelectionSet {
  const items: number[] = [], texts: number[] = [], fill: number[] = [];
  for (const e of new Set(ents)) {
    const it = idx.entItems(e), tx = idx.entTexts(e);
    items.push(...it); texts.push(...tx);
    if (!it.length && idx.entBox(e)) fill.push(e);
  }
  return { items, texts, ents: fill };
}

/** box or lasso result widened to whole entities: window keeps an entity only when every part is inside */
export function wholeEntities(idx: ItemIndex, raw: SelectionSet, crossing: boolean): SelectionSet {
  if (!idx.scene.itemEnt) return raw;
  const hitItems = new Set(raw.items), hitTexts = new Set(raw.texts);
  const cand = entitiesOf(idx, raw);
  const keep = cand.filter((e) => {
    if (crossing) return true;
    return idx.entItems(e).every((k) => hitItems.has(k)) && idx.entTexts(e).every((i) => hitTexts.has(i));
  });
  const out = fromEntities(idx, keep);
  // texts / items with no entity stay as they were
  out.items.push(...raw.items.filter((k) => idx.itemEnt(k) < 0));
  out.texts.push(...raw.texts.filter((i) => (idx.scene.texts[i]?.ent ?? -1) < 0));
  return out;
}

/** combine with the current selection, as AutoCAD's pick-add (add) and Shift (remove) */
export function combine(idx: ItemIndex, cur: SelectionSet | null, next: SelectionSet, mode: SelMode): SelectionSet {
  if (mode === 'replace' || !cur) return mode === 'remove' ? { items: [], texts: [], ents: [] } : next;
  const a = new Set(entitiesOf(idx, cur)), b = entitiesOf(idx, next);
  if (mode === 'add') for (const e of b) a.add(e); else for (const e of b) a.delete(e);
  const out = fromEntities(idx, a);
  // loose items / texts with no entity
  const looseI = new Set(cur.items.filter((k) => idx.itemEnt(k) < 0)), looseT = new Set(cur.texts.filter((i) => (idx.scene.texts[i]?.ent ?? -1) < 0));
  for (const k of next.items) if (idx.itemEnt(k) < 0) { if (mode === 'add') looseI.add(k); else looseI.delete(k); }
  for (const i of next.texts) if ((idx.scene.texts[i]?.ent ?? -1) < 0) { if (mode === 'add') looseT.add(i); else looseT.delete(i); }
  out.items.push(...looseI); out.texts.push(...looseT);
  return out;
}

function inPoly(poly: { x: number; y: number }[], x: number, y: number) {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j];
    if ((a.y > y) !== (b.y > y) && x < ((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x) c = !c;
  }
  return c;
}
function segsCross(ax: number, ay: number, bx: number, by: number, cx: number, cy: number, dx: number, dy: number) {
  const d1 = (dx - cx) * (ay - cy) - (dy - cy) * (ax - cx), d2 = (dx - cx) * (by - cy) - (dy - cy) * (bx - cx);
  const d3 = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax), d4 = (bx - ax) * (dy - ay) - (by - ay) * (dx - ax);
  return d1 * d2 < 0 && d3 * d4 < 0;
}

/** lasso: window = every point inside the loop, crossing = inside or touching it */
export function lassoSelect(idx: ItemIndex, visible: boolean[], poly: { x: number; y: number }[], crossing: boolean): SelectionSet {
  const s = idx.scene;
  let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity;
  for (const p of poly) { a = Math.min(a, p.x); b = Math.min(b, p.y); c = Math.max(c, p.x); d = Math.max(d, p.y); }
  const items: number[] = [];
  for (let k = 0; k < idx.n; k++) {
    if (!Number.isFinite(idx.minX[k]) || !visible[idx.layer[k]]) continue;
    if (idx.maxX[k] < a || idx.minX[k] > c || idx.maxY[k] < b || idx.minY[k] > d) continue;
    const L = s.layers[idx.layer[k]];
    let all = true, any = false;
    for (let i = idx.first[k]; i < L.segStart + L.segCount && s.segItems[i] === k; i++) {
      const x1 = s.segs[i * 4], y1 = s.segs[i * 4 + 1], x2 = s.segs[i * 4 + 2], y2 = s.segs[i * 4 + 3];
      const i1 = inPoly(poly, x1, y1), i2 = inPoly(poly, x2, y2);
      if (i1 && i2) { any = true; continue; }
      all = false;
      if (i1 || i2) { any = true; if (crossing) break; continue; }
      if (crossing) for (let q = 0, r = poly.length - 1; q < poly.length; r = q++) if (segsCross(x1, y1, x2, y2, poly[q].x, poly[q].y, poly[r].x, poly[r].y)) { any = true; break; }
      if (!crossing) break;
      if (any) break;
    }
    if (crossing ? any : all) items.push(k);
  }
  const texts: number[] = [];
  s.texts.forEach((t, i) => { if (visible[t.layer] && inPoly(poly, t.x, t.y)) texts.push(i); });
  const ents: number[] = [];
  for (const [e, bx] of idx.allEntBoxes()) {
    const corners = [[bx[0], bx[1]], [bx[2], bx[1]], [bx[2], bx[3]], [bx[0], bx[3]]];
    const n = corners.filter(([x, y]) => inPoly(poly, x, y)).length;
    if (n === 4 || (crossing && n > 0)) ents.push(e);
  }
  return { items, texts, ents };
}

/** fills / hatches (entities with no line items) caught by a box */
export function boxEnts(idx: ItemIndex, x0: number, y0: number, x1: number, y1: number, crossing: boolean): number[] {
  const a = Math.min(x0, x1), b = Math.min(y0, y1), c = Math.max(x0, x1), d = Math.max(y0, y1);
  const out: number[] = [];
  for (const [e, bx] of idx.allEntBoxes()) {
    if (bx[2] < a || bx[0] > c || bx[3] < b || bx[1] > d) continue;
    const inside = bx[0] >= a && bx[2] <= c && bx[1] >= b && bx[3] <= d;
    if (inside || crossing) out.push(e);
  }
  return out;
}

function segHitsRect(x1: number, y1: number, x2: number, y2: number, a: number, b: number, c: number, d: number) {
  // Liang–Barsky clip test
  let t0 = 0, t1 = 1;
  const dx = x2 - x1, dy = y2 - y1;
  const p = [-dx, dx, -dy, dy], q = [x1 - a, c - x1, y1 - b, d - y1];
  for (let i = 0; i < 4; i++) {
    if (p[i] === 0) { if (q[i] < 0) return false; continue; }
    const r = q[i] / p[i];
    if (p[i] < 0) { if (r > t1) return false; if (r > t0) t0 = r; }
    else { if (r < t0) return false; if (r < t1) t1 = r; }
  }
  return true;
}

/** window: wholly inside; crossing: inside or touching the box */
export function boxSelect(idx: ItemIndex, visible: boolean[], x0: number, y0: number, x1: number, y1: number, crossing: boolean): SelectionSet {
  const a = Math.min(x0, x1), b = Math.min(y0, y1), c = Math.max(x0, x1), d = Math.max(y0, y1);
  const items: number[] = [];
  const s = idx.scene;
  for (let k = 0; k < idx.n; k++) {
    if (!Number.isFinite(idx.minX[k]) || !visible[idx.layer[k]]) continue;
    if (idx.maxX[k] < a || idx.minX[k] > c || idx.maxY[k] < b || idx.minY[k] > d) continue;
    const inside = idx.minX[k] >= a && idx.maxX[k] <= c && idx.minY[k] >= b && idx.maxY[k] <= d;
    if (inside) { items.push(k); continue; }
    if (!crossing) continue;
    // any segment of the item crossing the box
    const L = s.layers[idx.layer[k]];
    for (let i = idx.first[k]; i < L.segStart + L.segCount && s.segItems[i] === k; i++) {
      if (segHitsRect(s.segs[i * 4], s.segs[i * 4 + 1], s.segs[i * 4 + 2], s.segs[i * 4 + 3], a, b, c, d)) { items.push(k); break; }
    }
  }
  const texts: number[] = [];
  s.texts.forEach((t, i) => { if (visible[t.layer] && t.x >= a && t.x <= c && t.y >= b && t.y <= d) texts.push(i); });
  return { items, texts, ents: boxEnts(idx, a, b, c, d, crossing) };
}

export function selectWhere(idx: ItemIndex, visible: boolean[], pred: (k: number) => boolean): SelectionSet {
  const items: number[] = [];
  for (let k = 0; k < idx.n; k++) if (Number.isFinite(idx.minX[k]) && visible[idx.layer[k]] && pred(k)) items.push(k);
  return { items, texts: [] };
}

export function summarize(idx: ItemIndex, sel: SelectionSet): SelectionSummary {
  const s = idx.scene;
  const kinds = new Map<string, number>(), layers = new Map<string, number>();
  let length = 0;
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const k of sel.items) {
    const kn = s.kindNames[s.itemKind[k]] ?? '?';
    kinds.set(kn, (kinds.get(kn) ?? 0) + 1);
    const ln = s.layers[idx.layer[k]]?.name ?? '0';
    layers.set(ln, (layers.get(ln) ?? 0) + 1);
    const L = s.layers[idx.layer[k]];
    for (let i = idx.first[k]; i < L.segStart + L.segCount && s.segItems[i] === k; i++) {
      length += Math.hypot(s.segs[i * 4 + 2] - s.segs[i * 4], s.segs[i * 4 + 3] - s.segs[i * 4 + 1]);
    }
    minX = Math.min(minX, idx.minX[k]); minY = Math.min(minY, idx.minY[k]); maxX = Math.max(maxX, idx.maxX[k]); maxY = Math.max(maxY, idx.maxY[k]);
  }
  for (const i of sel.texts) {
    const t = s.texts[i];
    minX = Math.min(minX, t.x); minY = Math.min(minY, t.y); maxX = Math.max(maxX, t.x); maxY = Math.max(maxY, t.y);
  }
  const sort = (m: Map<string, number>) => [...m.entries()].sort((p, q) => q[1] - p[1]);
  for (const e of sel.ents ?? []) {
    const b = idx.entBox(e);
    if (b) { minX = Math.min(minX, b[0]); minY = Math.min(minY, b[1]); maxX = Math.max(maxX, b[2]); maxY = Math.max(maxY, b[3]); }
  }
  return {
    objects: entitiesOf(idx, sel).length,
    count: sel.items.length, texts: sel.texts.length, length,
    byKind: sort(kinds), byLayer: sort(layers),
    bbox: Number.isFinite(minX) ? { minX, minY, maxX, maxY } : null,
  };
}

/** segments of the selected items, for the highlight */
export function highlightSegs(idx: ItemIndex, sel: SelectionSet, max = 400_000): Float32Array {
  const s = idx.scene;
  const out: number[] = [];
  for (const e of sel.ents ?? []) {
    const b = idx.entBox(e);
    if (b) out.push(b[0], b[1], b[2], b[1], b[2], b[1], b[2], b[3], b[2], b[3], b[0], b[3], b[0], b[3], b[0], b[1]);
  }
  for (const k of sel.items) {
    const L = s.layers[idx.layer[k]];
    for (let i = idx.first[k]; i < L.segStart + L.segCount && s.segItems[i] === k; i++) {
      out.push(s.segs[i * 4], s.segs[i * 4 + 1], s.segs[i * 4 + 2], s.segs[i * 4 + 3]);
      if (out.length >= max * 4) return new Float32Array(out);
    }
  }
  return new Float32Array(out);
}
