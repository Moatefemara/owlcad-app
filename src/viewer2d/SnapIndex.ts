import type { CadScene } from '../engine/cad/types';

export type SnapKind = 'end' | 'mid' | 'center' | 'near' | 'inter' | 'perp';
export interface SnapHit { kind: SnapKind; x: number; y: number; d: number }

const CURVES = new Set(['arc', 'circle', 'ellipse', 'spline']);

/**
 * Snap candidates over the scene's segments: chain end points, mid points of
 * straight segments, arc/circle centres, nearest point on a segment and
 * intersections of nearby segments. Uniform grid hash, built lazily.
 */
export class SnapIndex {
  private pts: Float64Array; // x,y,kindCode
  private cell: number;
  private ptGrid = new Map<number, number[]>();
  private segGrid = new Map<number, number[]>();
  private minX: number; private minY: number;
  private segs: Float32Array;
  private segLayer: Uint16Array;

  constructor(private scene: CadScene) {
    const { segs, segItems, itemKind, kindNames, extents } = scene;
    this.segs = segs;
    const n = segs.length / 4;
    const ext = Math.max(extents.maxX - extents.minX, extents.maxY - extents.minY, 1e-6);
    this.cell = Math.max(ext / 256, 1e-9);
    this.minX = extents.minX; this.minY = extents.minY;
    this.segLayer = new Uint16Array(n);
    scene.layers.forEach((L, li) => this.segLayer.fill(li, L.segStart, L.segStart + L.segCount));
    const out: number[] = [];
    // walk chains: consecutive segments with the same item
    let i = 0;
    while (i < n) {
      const item = segItems[i];
      let j = i;
      while (j + 1 < n && segItems[j + 1] === item && item !== 0xffffffff) j++;
      if (item === 0xffffffff) { i = j + 1; continue; }
      const kind = kindNames[itemKind[item]] ?? '';
      if (CURVES.has(kind)) {
        // chain ends + centre (circle through 3 chain points)
        out.push(segs[i * 4], segs[i * 4 + 1], 0, segs[j * 4 + 2], segs[j * 4 + 3], 0);
        const m = (i + j) >> 1;
        const c = circle3(segs[i * 4], segs[i * 4 + 1], segs[m * 4 + 2], segs[m * 4 + 3], segs[j * 4 + 2], segs[j * 4 + 3]);
        if (c && j - i >= 3) out.push(c[0], c[1], 2);
        if (kind === 'circle' && j - i >= 3) {
          // quadrants approximate: mid of chain
          out.push(segs[m * 4], segs[m * 4 + 1], 0);
        }
      } else if (kind !== 'text' && kind !== 'm_text') {
        for (let k = i; k <= j; k++) {
          const x1 = segs[k * 4], y1 = segs[k * 4 + 1], x2 = segs[k * 4 + 2], y2 = segs[k * 4 + 3];
          out.push(x1, y1, 0, (x1 + x2) / 2, (y1 + y2) / 2, 1);
          if (k === j) out.push(x2, y2, 0);
        }
      }
      i = j + 1;
    }
    this.pts = Float64Array.from(out);
    for (let p = 0; p < this.pts.length; p += 3) {
      const key = this.key(this.pts[p], this.pts[p + 1]);
      let a = this.ptGrid.get(key);
      if (!a) this.ptGrid.set(key, (a = []));
      a.push(p);
    }
    for (let s = 0; s < n; s++) {
      if (segItems[s] === 0xffffffff) continue;
      const x1 = segs[s * 4], y1 = segs[s * 4 + 1], x2 = segs[s * 4 + 2], y2 = segs[s * 4 + 3];
      const cx0 = Math.floor((Math.min(x1, x2) - this.minX) / this.cell), cx1 = Math.floor((Math.max(x1, x2) - this.minX) / this.cell);
      const cy0 = Math.floor((Math.min(y1, y2) - this.minY) / this.cell), cy1 = Math.floor((Math.max(y1, y2) - this.minY) / this.cell);
      if ((cx1 - cx0 + 1) * (cy1 - cy0 + 1) > 400) continue; // huge segments (rays) are skipped
      for (let cx = cx0; cx <= cx1; cx++) for (let cy = cy0; cy <= cy1; cy++) {
        const key = cx * 100003 + cy;
        let a = this.segGrid.get(key);
        if (!a) this.segGrid.set(key, (a = []));
        a.push(s);
      }
    }
  }

  private key(x: number, y: number) {
    return Math.floor((x - this.minX) / this.cell) * 100003 + Math.floor((y - this.minY) / this.cell);
  }

  query(x: number, y: number, r: number, enabled: Record<SnapKind, boolean>, visible: boolean[], from?: { x: number; y: number } | null): SnapHit | null {
    const c = this.cell;
    const cx0 = Math.floor((x - r - this.minX) / c), cx1 = Math.floor((x + r - this.minX) / c);
    const cy0 = Math.floor((y - r - this.minY) / c), cy1 = Math.floor((y + r - this.minY) / c);
    if ((cx1 - cx0 + 1) * (cy1 - cy0 + 1) > 2500) return null;
    let best: SnapHit | null = null;
    const prio: Record<SnapKind, number> = { end: 0, inter: 0.1, center: 0.15, perp: 0.18, mid: 0.2, near: 0.7 };
    const consider = (h: SnapHit) => {
      const score = h.d / r + prio[h.kind];
      if (!best || score < best.d / r + prio[best.kind]) best = h;
    };
    const nearSegs: number[] = [];
    for (let gx = cx0; gx <= cx1; gx++) for (let gy = cy0; gy <= cy1; gy++) {
      const key = gx * 100003 + gy;
      const ps = this.ptGrid.get(key);
      if (ps) for (const p of ps) {
        const kc = this.pts[p + 2];
        const kind: SnapKind = kc === 0 ? 'end' : kc === 1 ? 'mid' : 'center';
        if (!enabled[kind]) continue;
        const d = Math.hypot(this.pts[p] - x, this.pts[p + 1] - y);
        if (d <= r) consider({ kind, x: this.pts[p], y: this.pts[p + 1], d });
      }
      const ss = this.segGrid.get(key);
      if (ss) for (const s of ss) nearSegs.push(s);
    }
    const S = this.segs;
    const uniq = Array.from(new Set(nearSegs)).filter((s) => visible[this.segLayer[s]]);
    if (enabled.perp && from) {
      // foot of the perpendicular from the last picked point
      for (const s of uniq) {
        const x1 = S[s * 4], y1 = S[s * 4 + 1], x2 = S[s * 4 + 2], y2 = S[s * 4 + 3];
        const dx = x2 - x1, dy = y2 - y1, L2 = dx * dx + dy * dy;
        if (L2 <= 0) continue;
        const t = ((from.x - x1) * dx + (from.y - y1) * dy) / L2;
        if (t < 0 || t > 1) continue;
        const px = x1 + t * dx, py = y1 + t * dy;
        if (Math.hypot(px - from.x, py - from.y) < 1e-9) continue;
        const d = Math.hypot(px - x, py - y);
        if (d <= r) consider({ kind: 'perp', x: px, y: py, d });
      }
    }
    if (enabled.near || enabled.inter) {
      const close: number[] = [];
      for (const s of uniq) {
        const x1 = S[s * 4], y1 = S[s * 4 + 1], x2 = S[s * 4 + 2], y2 = S[s * 4 + 3];
        const dx = x2 - x1, dy = y2 - y1;
        const L2 = dx * dx + dy * dy;
        const t = L2 > 0 ? Math.max(0, Math.min(1, ((x - x1) * dx + (y - y1) * dy) / L2)) : 0;
        const px = x1 + t * dx, py = y1 + t * dy;
        const d = Math.hypot(px - x, py - y);
        if (d <= r) {
          close.push(s);
          if (enabled.near) consider({ kind: 'near', x: px, y: py, d });
        }
      }
      if (enabled.inter && close.length < 200) {
        for (let a = 0; a < close.length; a++) for (let b = a + 1; b < close.length; b++) {
          const p = segInter(S, close[a], close[b]);
          if (!p) continue;
          const d = Math.hypot(p[0] - x, p[1] - y);
          if (d <= r) consider({ kind: 'inter', x: p[0], y: p[1], d });
        }
      }
    }
    return best;
  }

  /** nearest segment index to a point within r (for picking), or -1 */
  nearestSegment(x: number, y: number, r: number, visible: boolean[]): number {
    const c = this.cell;
    const cx0 = Math.floor((x - r - this.minX) / c), cx1 = Math.floor((x + r - this.minX) / c);
    const cy0 = Math.floor((y - r - this.minY) / c), cy1 = Math.floor((y + r - this.minY) / c);
    if ((cx1 - cx0 + 1) * (cy1 - cy0 + 1) > 2500) return -1;
    let best = -1, bd = r;
    const S = this.segs;
    for (let gx = cx0; gx <= cx1; gx++) for (let gy = cy0; gy <= cy1; gy++) {
      const ss = this.segGrid.get(gx * 100003 + gy);
      if (!ss) continue;
      for (const s of ss) {
        if (!visible[this.segLayer[s]]) continue;
        const x1 = S[s * 4], y1 = S[s * 4 + 1], x2 = S[s * 4 + 2], y2 = S[s * 4 + 3];
        const dx = x2 - x1, dy = y2 - y1, L2 = dx * dx + dy * dy;
        const t = L2 > 0 ? Math.max(0, Math.min(1, ((x - x1) * dx + (y - y1) * dy) / L2)) : 0;
        const d = Math.hypot(x1 + t * dx - x, y1 + t * dy - y);
        if (d < bd) { bd = d; best = s; }
      }
    }
    return best;
  }
}

function circle3(ax: number, ay: number, bx: number, by: number, cx: number, cy: number): [number, number] | null {
  const d = 2 * (ax * (by - cy) + bx * (cy - ay) + cx * (ay - by));
  if (Math.abs(d) < 1e-18) return null;
  const a2 = ax * ax + ay * ay, b2 = bx * bx + by * by, c2 = cx * cx + cy * cy;
  return [(a2 * (by - cy) + b2 * (cy - ay) + c2 * (ay - by)) / d, (a2 * (cx - bx) + b2 * (ax - cx) + c2 * (bx - ax)) / d];
}

function segInter(S: Float32Array, a: number, b: number): [number, number] | null {
  const x1 = S[a * 4], y1 = S[a * 4 + 1], x2 = S[a * 4 + 2], y2 = S[a * 4 + 3];
  const x3 = S[b * 4], y3 = S[b * 4 + 1], x4 = S[b * 4 + 2], y4 = S[b * 4 + 3];
  const den = (x1 - x2) * (y3 - y4) - (y1 - y2) * (x3 - x4);
  if (Math.abs(den) < 1e-18) return null;
  const t = ((x1 - x3) * (y3 - y4) - (y1 - y3) * (x3 - x4)) / den;
  const u = -((x1 - x2) * (y1 - y3) - (y1 - y2) * (x1 - x3)) / den;
  if (t < -1e-9 || t > 1 + 1e-9 || u < -1e-9 || u > 1 + 1e-9) return null;
  return [x1 + t * (x2 - x1), y1 + t * (y2 - y1)];
}
