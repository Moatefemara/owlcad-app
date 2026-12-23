/** Box of what is drawn on visible layers, trimmed to the main mass of the drawing.
 * Stray far-off bits (a lone point, an old title, a block left at 0,0) are dropped
 * so Zoom Extents fills the screen with the drawing itself. */
import type { CadScene } from '../engine/cad/types';

type Box = { minX: number; minY: number; maxX: number; maxY: number };
const BINS = 96;

export function contentExtents(s: CadScene, visible?: boolean[]): Box {
  const base = s.extents;
  const w = base.maxX - base.minX, h = base.maxY - base.minY;
  if (!(w > 0) || !(h > 0)) return base;
  const hx = new Float64Array(BINS), hy = new Float64Array(BINS);
  let total = 0;
  const bin = (v: number, lo: number, span: number) => Math.min(BINS - 1, Math.max(0, Math.floor(((v - lo) / span) * BINS)));
  const inBox = (x: number, y: number) => x >= base.minX && x <= base.maxX && y >= base.minY && y <= base.maxY;
  // each line counts by its length, spread over every bin it crosses: a long axis or border is real content
  const addSeg = (x1: number, y1: number, x2: number, y2: number, wt: number) => {
    if (!inBox(x1, y1) || !inBox(x2, y2)) return;
    const len = Math.hypot(x2 - x1, y2 - y1) * wt + 1e-9 * wt;
    let a = bin(x1, base.minX, w), b = bin(x2, base.minX, w);
    if (a > b) [a, b] = [b, a];
    for (let i = a; i <= b; i++) hx[i] += len / (b - a + 1);
    a = bin(y1, base.minY, h); b = bin(y2, base.minY, h);
    if (a > b) [a, b] = [b, a];
    for (let i = a; i <= b; i++) hy[i] += len / (b - a + 1);
    total += len;
  };
  const addPt = (x: number, y: number, wt: number) => {
    if (!inBox(x, y)) return;
    hx[bin(x, base.minX, w)] += wt; hy[bin(y, base.minY, h)] += wt; total += wt;
  };
  const seg = s.segs, tri = s.triPos;
  s.layers.forEach((L, li) => {
    if (visible && visible[li] === false) return;
    const n = L.segCount, stride = Math.max(1, Math.floor(n / 60000));
    for (let i = L.segStart; i < L.segStart + n; i += stride) addSeg(seg[i * 4], seg[i * 4 + 1], seg[i * 4 + 2], seg[i * 4 + 3], stride);
    const tc = Math.floor(L.triCount / 3), ts = Math.max(1, Math.floor(tc / 60000));
    for (let k = 0; k < tc; k += ts) {
      const i = L.triStart + k * 3;
      const ax = tri[i * 2], ay = tri[i * 2 + 1], bx = tri[i * 2 + 2], by = tri[i * 2 + 3], cx = tri[i * 2 + 4], cy = tri[i * 2 + 5];
      addPt((ax + bx + cx) / 3, (ay + by + cy) / 3, (Math.hypot(bx - ax, by - ay) + Math.hypot(cx - bx, cy - by) + Math.hypot(ax - cx, ay - cy)) * ts);
    }
  });
  s.texts.forEach((t) => { if (!visible || visible[t.layer] !== false) addPt(t.x, t.y, Math.max(t.h, 0) * 4); });
  if (!(total > 0)) return base;
  const span = (hist: Float64Array): [number, number] => {
    // runs of occupied bins, joining gaps of up to 4 empty bins
    const runs: [number, number, number][] = [];
    let a = -1, gap = 0, sum = 0, last = -1;
    for (let i = 0; i < BINS; i++) {
      if (hist[i] > 0) {
        if (a < 0) { a = i; sum = 0; }
        sum += hist[i]; last = i; gap = 0;
      } else if (a >= 0 && ++gap > 4) { runs.push([a, last, sum]); a = -1; gap = 0; }
    }
    if (a >= 0) runs.push([a, last, sum]);
    if (!runs.length) return [0, BINS - 1];
    runs.sort((p, q) => q[2] - p[2]);
    let [lo, hi] = runs[0];
    // keep any other run that carries real content (≥ 3% of all), such as a second sheet beside the plan
    for (const r of runs.slice(1)) if (r[2] >= total * 0.03) { lo = Math.min(lo, r[0]); hi = Math.max(hi, r[1]); }
    return [lo, hi];
  };
  const [x0, x1] = span(hx), [y0, y1] = span(hy);
  return {
    minX: base.minX + (x0 / BINS) * w, maxX: base.minX + ((x1 + 1) / BINS) * w,
    minY: base.minY + (y0 / BINS) * h, maxY: base.minY + ((y1 + 1) / BINS) * h,
  };
}
