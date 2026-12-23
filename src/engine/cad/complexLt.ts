/** Complex linetypes (BATTING insulation, ZIGZAG, text lines like GAS_LINE, FENCELINE, TRACKS).
 * Their shapes and text live in SHX files that drawings don't carry, so OWLCAD draws them itself
 * from the linetype's name and description, at the item's linetype scale, as AutoCAD shows them. */
import type { CadScene, CadText } from './types';

export type ComplexSpec =
  | { kind: 'batting' }
  | { kind: 'zigzag' }
  | { kind: 'text'; text: string; dash: number; gap: number }
  | { kind: 'mark'; mark: 'circle' | 'square'; dash: number; gap: number }
  | { kind: 'tracks' };

const TEXT_LT: Record<string, string> = {
  GAS_LINE: 'GAS', HOT_WATER_SUPPLY: 'HW', DRAINAGE: 'D', SEWER: 'S', WATER: 'W', ELECTRIC: 'E', TELEPHONE: 'T', FIRE: 'F',
};

/** what a linetype draws besides dashes, from its name, description and dash pattern */
export function complexSpec(lt: { name: string; description?: string | null; pattern?: number[] }): ComplexSpec | null {
  const name = String(lt.name ?? '').toUpperCase();
  const desc = String(lt.description ?? '');
  const pat = (lt.pattern ?? []).filter((v) => typeof v === 'number');
  const firstDash = pat.find((v) => v > 0.001) ?? 0.5;
  const gaps = pat.filter((v) => v < 0).reduce((a, v) => a - v, 0) || 0.45;
  if (name.startsWith('BATTING') || /S{6,}/.test(desc) || /عزل|سوس/.test(name)) return { kind: 'batting' };
  if (name.startsWith('ZIGZAG') || /(\/\\){3,}/.test(desc)) return { kind: 'zigzag' };
  if (name.startsWith('TRACKS') || /(-\|){3,}/.test(desc)) return { kind: 'tracks' };
  if (name.startsWith('FENCELINE2') || /\[\]/.test(desc)) return { kind: 'mark', mark: 'square', dash: firstDash, gap: gaps };
  if (name.startsWith('FENCELINE') || /-0-+0/.test(desc)) return { kind: 'mark', mark: 'circle', dash: firstDash, gap: gaps };
  const known = Object.keys(TEXT_LT).find((k) => name.startsWith(k));
  if (known) return { kind: 'text', text: TEXT_LT[known], dash: firstDash, gap: gaps };
  const m = desc.match(/-{2,}\s*([A-Z0-9]{1,4})\s*-{2,}/);
  if (m) return { kind: 'text', text: m[1], dash: firstDash, gap: gaps };
  return null;
}

type P = [number, number];

/** a path's point at distance d, with its direction */
function walker(pts: P[]) {
  const cum: number[] = [0];
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  const total = cum[cum.length - 1];
  let seg = 1;
  return {
    total,
    at(d: number): { x: number; y: number; ux: number; uy: number } {
      d = Math.max(0, Math.min(total, d));
      if (d < cum[seg - 1]) seg = 1;
      while (seg < pts.length - 1 && cum[seg] < d) seg++;
      const a = pts[seg - 1], b = pts[seg];
      const L = cum[seg] - cum[seg - 1] || 1e-12;
      const t = (d - cum[seg - 1]) / L;
      return { x: a[0] + (b[0] - a[0]) * t, y: a[1] + (b[1] - a[1]) * t, ux: (b[0] - a[0]) / L, uy: (b[1] - a[1]) / L };
    },
  };
}

/** geometry of one path: segments (x1,y1,x2,y2…) and text marks */
export function complexGeometry(spec: ComplexSpec, pts: P[], s: number, maxSegs = 60000): { segs: number[]; texts: { x: number; y: number; rot: number; text: string; h: number }[] } | null {
  const w = walker(pts);
  const segs: number[] = [], texts: { x: number; y: number; rot: number; text: string; h: number }[] = [];
  if (!(s > 0) || !(w.total > 0)) return null;
  const off = (d: number, n: number) => { const p = w.at(d); return [p.x - p.uy * n, p.y + p.ux * n] as P; };
  const poly = (ps: P[]) => { for (let i = 1; i < ps.length; i++) segs.push(ps[i - 1][0], ps[i - 1][1], ps[i][0], ps[i][1]); };
  const dashLine = (d0: number, d1: number) => {
    // a straight piece that follows the path, corners included
    const ps: P[] = [off(d0, 0)];
    const step = Math.max((d1 - d0) / (pts.length > 2 ? 12 : 1), 1e-9);
    for (let d = d0 + step; d < d1; d += step) ps.push(off(d, 0));
    ps.push(off(d1, 0));
    poly(ps);
  };
  if (spec.kind === 'batting') {
    // serpentine across a band as wide as the linetype scale: up, round over the top, down, round under the bottom
    const h = s, r = 0.1 * s, wl = 2 * r;
    const n = Math.floor(w.total / wl);
    if (n * 14 > maxSegs || n < 1) return null;
    const lo = -h / 2 + r, hi = h / 2 - r;
    const lead = (w.total - n * wl) / 2;
    for (let i = 0; i < n; i++) {
      const x0 = lead + i * wl, up = i % 2 === 0;
      const yA = up ? lo : hi, yB = up ? hi : lo;
      poly([off(x0, yA), off(x0, yB)]);
      const arc: P[] = [];
      for (let k = 0; k <= 8; k++) {
        const a = Math.PI - (Math.PI * k) / 8;
        const dx = r + r * Math.cos(a), dy = (up ? 1 : -1) * r * Math.sin(a);
        arc.push(off(x0 + dx, yB + dy));
      }
      poly(arc);
    }
    if (n % 2 === 1) poly([off(lead + n * wl, hi), off(lead + n * wl, lo)]);
    return { segs, texts };
  }
  if (spec.kind === 'zigzag') {
    const amp = 0.2 * s, per = 0.8 * s;
    const n = Math.floor(w.total / (per / 4));
    if (n > maxSegs || n < 2) return null;
    const ps: P[] = [];
    for (let i = 0; i <= n; i++) {
      const d = (i * w.total) / n, ph = i % 4;
      ps.push(off(d, ph === 1 ? amp : ph === 3 ? -amp : 0));
    }
    poly(ps);
    return { segs, texts };
  }
  if (spec.kind === 'tracks') {
    const per = 0.25 * s, half = 0.15 * s;
    const n = Math.floor(w.total / per);
    if (n * 3 > maxSegs) return null;
    dashLine(0, w.total);
    for (let i = 0; i <= n; i++) poly([off(i * per, -half), off(i * per, half)]);
    return { segs, texts };
  }
  // dash, then a gap holding a text or a mark
  const dash = spec.dash * s, gap = spec.gap * s, per = dash + gap;
  const n = Math.floor(w.total / per);
  if (n * 12 > maxSegs) return null;
  let d = 0;
  for (let i = 0; i <= n && d < w.total; i++) {
    dashLine(d, Math.min(w.total, d + dash));
    const mid = d + dash + gap / 2;
    if (mid < w.total) {
      const p = w.at(mid);
      if (spec.kind === 'text') {
        let rot = Math.atan2(p.uy, p.ux);
        if (rot > Math.PI / 2 || rot < -Math.PI / 2) rot += Math.PI;
        texts.push({ x: p.x, y: p.y, rot, text: spec.text, h: 0.1 * s });
      } else if (spec.mark === 'circle') {
        const r = 0.1 * s, c: P[] = [];
        for (let k = 0; k <= 12; k++) c.push([p.x + r * Math.cos((k * Math.PI) / 6), p.y + r * Math.sin((k * Math.PI) / 6)]);
        poly(c);
      } else {
        const r = 0.1 * s;
        poly([off(mid - r, -r), off(mid + r, -r), off(mid + r, r), off(mid - r, r), off(mid - r, -r)]);
      }
    }
    d += per;
  }
  if (d < w.total) dashLine(d, w.total);
  return { segs, texts };
}

/** split a path at sharp corners, so a pattern turns a corner cleanly as AutoCAD's does */
function splitCorners(ps: P[]): P[][] {
  const out: P[][] = [];
  let cur: P[] = [ps[0]];
  for (let i = 1; i < ps.length; i++) {
    cur.push(ps[i]);
    if (i < ps.length - 1) {
      const a = Math.atan2(ps[i][1] - ps[i - 1][1], ps[i][0] - ps[i - 1][0]), b = Math.atan2(ps[i + 1][1] - ps[i][1], ps[i + 1][0] - ps[i][0]);
      let d = Math.abs(b - a); if (d > Math.PI) d = 2 * Math.PI - d;
      if (d > Math.PI / 6) { out.push(cur); cur = [ps[i]]; }
    }
  }
  if (cur.length > 1) out.push(cur);
  return out;
}

/** chain an item's segments into paths */
function chains(segs: Float32Array, from: number, to: number): P[][] {
  const out: P[][] = [];
  let cur: P[] | null = null;
  for (let i = from; i < to; i++) {
    const x1 = segs[i * 4], y1 = segs[i * 4 + 1], x2 = segs[i * 4 + 2], y2 = segs[i * 4 + 3];
    const last = cur?.[cur.length - 1];
    if (cur && last && Math.abs(last[0] - x1) <= 1e-6 * (Math.abs(x1) + 1) && Math.abs(last[1] - y1) <= 1e-6 * (Math.abs(y1) + 1)) cur.push([x2, y2]);
    else { cur = [[x1, y1], [x2, y2]]; out.push(cur); }
  }
  return out;
}

/**
 * Replace the plain dashes of items drawn with a complex linetype by their real look.
 * `itemSpec` gives each item its spec (or undefined) and `itemScale` its linetype scale.
 * Returns the number of items redrawn.
 */
export function applyComplexLinetypes(scene: CadScene, itemSpec: (item: number) => ComplexSpec | undefined, itemScale: (item: number) => number, budget = 2_000_000): number {
  const L = scene.layers.length;
  const newSegs: number[][] = Array.from({ length: L }, () => []);
  const newCols: number[][] = Array.from({ length: L }, () => []);
  const newItems: number[][] = Array.from({ length: L }, () => []);
  const keep = new Uint8Array(scene.segItems.length).fill(1);
  let changed = 0, used = 0;
  for (let li = 0; li < L; li++) {
    const lay = scene.layers[li];
    let i = lay.segStart;
    const end = lay.segStart + lay.segCount;
    while (i < end) {
      const it = scene.segItems[i];
      let j = i + 1;
      while (j < end && scene.segItems[j] === it) j++;
      const spec = it !== 0xffffffff ? itemSpec(it) : undefined;
      if (spec && used < budget) {
        const sc = itemScale(it);
        const c = [scene.segColors[i * 6], scene.segColors[i * 6 + 1], scene.segColors[i * 6 + 2]];
        let ok = true;
        const geo: { segs: number[]; texts: any[] }[] = [];
        for (const ch of chains(scene.segs, i, j).flatMap(splitCorners)) {
          const g = complexGeometry(spec, ch, sc, Math.min(60000, budget - used));
          if (!g) { ok = false; break; }
          geo.push(g);
        }
        if (ok && geo.length) {
          for (let k = i; k < j; k++) keep[k] = 0;
          for (const g of geo) {
            for (let k = 0; k < g.segs.length; k += 4) { newSegs[li].push(g.segs[k], g.segs[k + 1], g.segs[k + 2], g.segs[k + 3]); newCols[li].push(...c, ...c); newItems[li].push(it); }
            used += g.segs.length / 4;
            for (const t of g.texts) {
              const ct: CadText = { x: t.x, y: t.y, h: t.h, rot: t.rot, lines: [t.text], ha: 1, va: 2, wf: 1, boxW: 0, color: (c[0] << 16) | (c[1] << 8) | c[2], layer: li, mtext: false, ls: 1, ent: scene.itemEnt?.[it] ?? -1 };
              scene.texts.push(ct);
              lay.textCount = (lay.textCount ?? 0) + 1;
            }
          }
          changed++;
        }
      }
      i = j;
    }
  }
  if (!changed) return 0;
  // rebuild the per-layer arrays: kept segments first, then the new ones, item order kept per layer
  let total = 0;
  for (let k = 0; k < keep.length; k++) total += keep[k];
  for (const s of newSegs) total += s.length / 4;
  const segs = new Float32Array(total * 4), cols = new Uint8Array(total * 6), items = new Uint32Array(total);
  let w = 0;
  for (let li = 0; li < L; li++) {
    const lay = scene.layers[li];
    const start = w;
    // hatch pattern lines stay at the end of the layer (so they can be hidden as one block)
    const hatchFrom = lay.segStart + lay.segCount - (lay.hatchSegs ?? 0);
    const copy = (k: number) => {
      segs.set(scene.segs.subarray(k * 4, k * 4 + 4), w * 4);
      cols.set(scene.segColors.subarray(k * 6, k * 6 + 6), w * 6);
      items[w++] = scene.segItems[k];
    };
    for (let k = lay.segStart; k < hatchFrom; k++) if (keep[k]) copy(k);
    const ns = newSegs[li], nc = newCols[li], ni = newItems[li];
    for (let k = 0; k < ni.length; k++) {
      segs.set(ns.slice(k * 4, k * 4 + 4), w * 4);
      cols.set(nc.slice(k * 6, k * 6 + 6), w * 6);
      items[w++] = ni[k];
    }
    for (let k = hatchFrom; k < lay.segStart + lay.segCount; k++) if (keep[k]) copy(k);
    lay.segStart = start;
    lay.segCount = w - start;
  }
  scene.segs = segs; scene.segColors = cols; scene.segItems = items;
  return changed;
}
