import earcut from 'earcut';
import { evaluateBSpline } from './splineMath';

export type P2 = { x: number; y: number };

/**
 * Flattens one hatch loop into closed rings. An edge-type loop is a set of edges: AutoCAD
 * finds the rings by joining edges end to end, and one loop can hold several separate rings
 * (wall pieces between windows, for example). Chaining every edge into a single ring would
 * draw thin wedges between the pieces, so rings are rebuilt from the edges' ends here; open
 * leftovers next to closed rings are dropped.
 */
export function loopToRings(loop: { edges: any[] }, chord: number, strict = false): P2[][] {
  const pieces: P2[][] = [];
  for (const e of loop.edges ?? []) {
    const r = loopToRing({ edges: [e] }, chord, true);
    if (r.length >= 2) pieces.push(r);
  }
  if (!pieces.length) return [];
  // a polyline boundary (or one edge that closes on itself) is already a ring
  if (pieces.length === 1) { const r = dropClosing(pieces[0]); return r.length >= 3 ? [r] : []; }
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const pc of pieces) for (const q of pc) { if (q.x < x0) x0 = q.x; if (q.x > x1) x1 = q.x; if (q.y < y0) y0 = q.y; if (q.y > y1) y1 = q.y; }
  const tol = Math.max(Math.max(x1 - x0, y1 - y0) * 1e-6, 1e-9);
  const key = (q: P2, dx = 0, dy = 0) => `${Math.round(q.x / tol) + dx},${Math.round(q.y / tol) + dy}`;
  // ends of every piece, for joining
  const at = new Map<string, number[]>();
  const add = (q: P2, i: number) => { const k = key(q); const l = at.get(k); if (l) l.push(i); else at.set(k, [i]); };
  pieces.forEach((pc, i) => { add(pc[0], i); add(pc[pc.length - 1], i); });
  const used = new Uint8Array(pieces.length);
  const near = (a: P2, b: P2) => Math.abs(a.x - b.x) <= tol * 1.5 && Math.abs(a.y - b.y) <= tol * 1.5;
  const findNext = (q: P2): number => {
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
      for (const i of at.get(key(q, dx, dy)) ?? []) {
        if (used[i]) continue;
        const pc = pieces[i];
        if (near(pc[0], q) || near(pc[pc.length - 1], q)) return i;
      }
    }
    return -1;
  };
  const closed: P2[][] = [], open: P2[][] = [];
  for (let s = 0; s < pieces.length; s++) {
    if (used[s]) continue;
    used[s] = 1;
    const ring = pieces[s].slice();
    // grow forwards, then backwards from the start
    for (const dir of [1, -1]) {
      for (;;) {
        const end = dir === 1 ? ring[ring.length - 1] : ring[0];
        if (ring.length > 2 && near(ring[0], ring[ring.length - 1])) break;
        const i = findNext(end);
        if (i < 0) break;
        used[i] = 1;
        let pc = pieces[i];
        if (dir === 1) { if (!near(pc[0], end)) pc = pc.slice().reverse(); ring.push(...pc.slice(1)); }
        else { if (!near(pc[pc.length - 1], end)) pc = pc.slice().reverse(); ring.unshift(...pc.slice(0, -1)); }
      }
    }
    if (near(ring[0], ring[ring.length - 1])) { const r = dropClosing(ring); if (r.length >= 3) closed.push(r); }
    else if (ring.length >= 3) open.push(ring);
  }
  // a nearly closed chain (a small gap in the drawn boundary) still counts; a stray piece does not
  for (const r of open) {
    const g = Math.hypot(r[0].x - r[r.length - 1].x, r[0].y - r[r.length - 1].y);
    let per = 0;
    for (let i = 1; i < r.length; i++) per += Math.hypot(r[i].x - r[i - 1].x, r[i].y - r[i - 1].y);
    if (g < per * 0.05) closed.push(r);
  }
  if (closed.length || strict) return closed;
  // nothing joins up: the old behaviour, all edges in order as one ring
  const all = loopToRing(loop, chord);
  return all.length >= 3 ? [all] : [];
}
function dropClosing(r: P2[]): P2[] {
  if (r.length > 2) { const f = r[0], l = r[r.length - 1]; if (Math.abs(f.x - l.x) < 1e-12 && Math.abs(f.y - l.y) < 1e-12) return r.slice(0, -1); }
  return r;
}

/** Flattens one hatch loop into one ring, edges in their stored order. */
export function loopToRing(loop: { edges: any[] }, chord: number, keepClosing = false): P2[] {
  const ring: P2[] = [];
  const push = (p: P2) => {
    const last = ring[ring.length - 1];
    if (!last || Math.abs(last.x - p.x) > 1e-12 || Math.abs(last.y - p.y) > 1e-12) ring.push(p);
  };
  for (const e of loop.edges ?? []) {
    switch (e.type) {
      case 'line':
        push({ x: e.start.x, y: e.start.y });
        push({ x: e.end.x, y: e.end.y });
        break;
      case 'arc': {
        let a0 = e.start_angle, a1 = e.end_angle;
        const ccw = e.ccw !== false;
        // DXF: for clockwise arc edges the stored angles are mirrored.
        if (!ccw) { a0 = -a0; a1 = -a1; }
        let sweep = ccw ? a1 - a0 : a1 - a0;
        if (ccw) { while (sweep <= 0) sweep += Math.PI * 2; } else { while (sweep >= 0) sweep -= Math.PI * 2; }
        if (Math.abs(Math.abs(e.end_angle - e.start_angle) - Math.PI * 2) < 1e-9) sweep = ccw ? Math.PI * 2 : -Math.PI * 2;
        const n = arcSteps(e.radius, Math.abs(sweep), chord);
        for (let i = 0; i <= n; i++) {
          const a = a0 + (sweep * i) / n;
          push({ x: e.center.x + e.radius * Math.cos(a), y: e.center.y + e.radius * Math.sin(a) });
        }
        break;
      }
      case 'ellipse': {
        const mx = e.major_axis.x, my = e.major_axis.y;
        const ax = Math.hypot(mx, my), rot = Math.atan2(my, mx), b = ax * (e.ratio || 1);
        let p0 = e.start_param, p1 = e.end_param;
        const ccw = e.ccw !== false;
        if (!ccw) { p0 = -p0; p1 = -p1; }
        let sweep = p1 - p0;
        if (ccw) { while (sweep <= 0) sweep += Math.PI * 2; } else { while (sweep >= 0) sweep -= Math.PI * 2; }
        const n = arcSteps(ax, Math.abs(sweep), chord);
        const c = Math.cos(rot), s = Math.sin(rot);
        for (let i = 0; i <= n; i++) {
          const t = p0 + (sweep * i) / n;
          const x = ax * Math.cos(t), y = b * Math.sin(t);
          push({ x: e.center.x + x * c - y * s, y: e.center.y + x * s + y * c });
        }
        break;
      }
      case 'spline': {
        const cps = (e.control_points ?? []).map((p: any) => ({ x: p.x, y: p.y }));
        const pts = evaluateBSpline(cps, e.knots ?? [], e.degree ?? 3, e.weights?.length === cps.length ? e.weights : undefined);
        if (pts.length) pts.forEach(push);
        else cps.forEach(push);
        break;
      }
      case 'polyline': {
        const vs = e.vertices ?? [];
        const n = vs.length;
        for (let i = 0; i < n; i++) {
          const v = vs[i];
          push({ x: v.position.x, y: v.position.y });
          const isLast = i === n - 1;
          if (isLast && !e.closed) break;
          const w = vs[(i + 1) % n];
          if (v.bulge) bulgePoints(v.position, w.position, v.bulge, chord).forEach(push);
        }
        break;
      }
    }
  }
  if (ring.length > 2 && !keepClosing) {
    const f = ring[0], l = ring[ring.length - 1];
    if (Math.abs(f.x - l.x) < 1e-12 && Math.abs(f.y - l.y) < 1e-12) ring.pop();
  }
  return ring;
}

export function arcSteps(r: number, sweep: number, chord: number): number {
  if (!(r > 0) || !(chord > 0)) return Math.max(2, Math.ceil(sweep / (Math.PI / 18)));
  const maxAngle = 2 * Math.acos(Math.max(-1, Math.min(1, 1 - chord / r)));
  const n = Math.ceil(sweep / Math.max(maxAngle, 1e-3));
  return Math.max(2, Math.min(256, n));
}

/** Intermediate points of a bulged polyline segment (excluding both ends). */
export function bulgePoints(a: P2, b: P2, bulge: number, chord: number): P2[] {
  const theta = 4 * Math.atan(bulge);
  const dx = b.x - a.x, dy = b.y - a.y;
  const d = Math.hypot(dx, dy);
  if (d < 1e-12) return [];
  const r = d / (2 * Math.sin(theta / 2));
  const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
  const h = r * Math.cos(theta / 2);
  // centre is left of a→b for positive bulge
  const nx = -dy / d, ny = dx / d;
  const cx = mx + nx * h, cy = my + ny * h;
  const a0 = Math.atan2(a.y - cy, a.x - cx);
  const n = arcSteps(Math.abs(r), Math.abs(theta), chord);
  const out: P2[] = [];
  for (let i = 1; i < n; i++) {
    const t = a0 + (theta * i) / n;
    out.push({ x: cx + Math.abs(r) * Math.cos(t), y: cy + Math.abs(r) * Math.sin(t) });
  }
  return out;
}

function ringArea(r: P2[]): number {
  let s = 0;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) s += (r[j].x - r[i].x) * (r[j].y + r[i].y);
  return s / 2;
}

export function pointInRing(p: P2, r: P2[]): boolean {
  let inside = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const xi = r[i].x, yi = r[i].y, xj = r[j].x, yj = r[j].y;
    if ((yi > p.y) !== (yj > p.y) && p.x < ((xj - xi) * (p.y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** Even-odd triangulation of loops. Returns flat xy triangles. */
export function triangulateRings(rings: P2[][]): number[] {
  const valid = rings.filter((r) => r.length >= 3 && Math.abs(ringArea(r)) > 0);
  if (!valid.length) return [];
  const depth = valid.map((r, i) => {
    let d = 0;
    for (let j = 0; j < valid.length; j++) if (j !== i && Math.abs(ringArea(valid[j])) > Math.abs(ringArea(r)) && pointInRing(r[0], valid[j])) d++;
    return d;
  });
  const out: number[] = [];
  valid.forEach((outer, i) => {
    if (depth[i] % 2 !== 0) return;
    const holes = valid.filter((h, j) => depth[j] === depth[i] + 1 && pointInRing(h[0], outer));
    const coords: number[] = [];
    const holeIdx: number[] = [];
    outer.forEach((p) => coords.push(p.x, p.y));
    for (const h of holes) {
      holeIdx.push(coords.length / 2);
      h.forEach((p) => coords.push(p.x, p.y));
    }
    const idx = earcut(coords, holeIdx.length ? holeIdx : undefined, 2);
    for (const k of idx) out.push(coords[k * 2], coords[k * 2 + 1]);
  });
  return out;
}

/**
 * Pattern hatch lines clipped to the loops (even-odd). `lines` are the DWG/DXF
 * pattern definitions already scaled and rotated: [angle, baseX, baseY, offX, offY, ...dashes].
 * Returns flat segments [x1,y1,x2,y2,...] or null when too dense to draw.
 */
export function patternSegments(rings: P2[][], lines: number[][], budget: number): number[] | null {
  const edges: number[] = [];
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const r of rings) {
    for (let i = 0; i < r.length; i++) {
      const a = r[i], b = r[(i + 1) % r.length];
      edges.push(a.x, a.y, b.x, b.y);
      if (a.x < minX) minX = a.x; if (a.x > maxX) maxX = a.x;
      if (a.y < minY) minY = a.y; if (a.y > maxY) maxY = a.y;
    }
  }
  if (!edges.length) return [];
  const out: number[] = [];
  const corners = [[minX, minY], [maxX, minY], [maxX, maxY], [minX, maxY]];
  const diag = Math.hypot(maxX - minX, maxY - minY);
  for (const def of lines) {
    const [ang, bx, by, ox, oy] = def;
    const dashes = def.slice(5);
    const dx = Math.cos(ang), dy = Math.sin(ang);
    const nx = -dy, ny = dx;
    const step = ox * nx + oy * ny; // perpendicular spacing
    const shift = ox * dx + oy * dy; // along-line shift per family step
    if (!(Math.abs(step) > diag / 4000)) return null; // too dense
    // range of k covering the box
    let kmin = Infinity, kmax = -Infinity;
    for (const [cx, cy] of corners) {
      const k = ((cx - bx) * nx + (cy - by) * ny) / step;
      kmin = Math.min(kmin, k); kmax = Math.max(kmax, k);
    }
    const k0 = Math.floor(kmin), k1 = Math.ceil(kmax);
    if ((k1 - k0) * 4 > budget) return null;
    const dashLen = dashes.reduce((s, v) => s + Math.abs(v), 0);
    // signed distance of every edge end from the family's base line, once per definition
    const ne = edges.length / 4;
    const sA = new Float64Array(ne), sB = new Float64Array(ne);
    const base = bx * nx + by * ny;
    for (let e = 0; e < ne; e++) {
      sA[e] = edges[e * 4] * nx + edges[e * 4 + 1] * ny - base;
      sB[e] = edges[e * 4 + 2] * nx + edges[e * 4 + 3] * ny - base;
    }
    for (let k = k0; k <= k1; k++) {
      const px = bx + k * ox, py = by + k * oy;
      const c = k * step;
      // crossings with a half-open rule: an end exactly on the line counts as above it, so a line
      // through a vertex is counted once where the boundary crosses and not at all where it only touches
      const ts: number[] = [];
      for (let e = 0; e < ne; e++) {
        const a0 = sA[e] - c, b0 = sB[e] - c;
        if ((a0 >= 0) === (b0 >= 0)) continue;
        const u = a0 / (a0 - b0);
        const qx = edges[e * 4] + (edges[e * 4 + 2] - edges[e * 4]) * u, qy = edges[e * 4 + 1] + (edges[e * 4 + 3] - edges[e * 4 + 1]) * u;
        ts.push((qx - px) * dx + (qy - py) * dy);
      }
      if (ts.length < 2) continue;
      ts.sort((a, b) => a - b);
      for (let i = 0; i + 1 < ts.length; i += 2) {
        const t0 = ts[i], t1 = ts[i + 1];
        if (t1 - t0 < 1e-12) continue;
        if (!dashes.length || !(dashLen > 0)) {
          out.push(px + dx * t0, py + dy * t0, px + dx * t1, py + dy * t1);
        } else {
          // phase: pattern starts at t = k*shift (in the line's own frame)
          const phase0 = -k * shift;
          let t = t0;
          let pos = (((t0 - phase0) % dashLen) + dashLen) % dashLen;
          let di = 0;
          let acc = 0;
          while (acc + Math.abs(dashes[di]) <= pos) { acc += Math.abs(dashes[di]); di = (di + 1) % dashes.length; }
          let remain = Math.abs(dashes[di]) - (pos - acc);
          let guard = 0;
          while (t < t1 && guard++ < 4000) {
            const len = dashes[di];
            const e = Math.min(t1, t + remain);
            if (len > 0) out.push(px + dx * t, py + dy * t, px + dx * e, py + dy * e);
            else if (len === 0) {
              const dot = Math.max(diag * 1e-4, 1e-9);
              out.push(px + dx * t, py + dy * t, px + dx * (t + dot), py + dy * (t + dot));
            }
            t = e;
            di = (di + 1) % dashes.length;
            remain = Math.abs(dashes[di]);
            if (remain === 0 && dashes.every((v) => v === 0)) break;
          }
        }
        if (out.length / 4 > budget) return null;
      }
    }
  }
  return out;
}

/** Default pattern for hatches whose definition is missing: ANSI31 (45°, 3.175 × scale). */
export function defaultPattern(scale: number, angle: number): number[][] {
  const sp = 3.175 * (scale || 1);
  const a = Math.PI / 4 + (angle || 0);
  return [[a, 0, 0, -Math.sin(a) * sp, Math.cos(a) * sp]];
}
