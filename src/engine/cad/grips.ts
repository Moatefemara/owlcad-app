/** Grip editing of lines, polylines, arcs and circles on the drawing's own entity records
 * (absolute coordinates), as AutoCAD's multifunctional grips: stretch a vertex, stretch a
 * segment by its middle grip, add or remove a vertex, turn a segment into an arc and back,
 * open/close, width, JOIN. Pure functions, so they can be tested without a screen. */
import type { Pt } from './draft';

export type GripKind = 'start' | 'end' | 'mid' | 'vertex' | 'segmid' | 'center' | 'quad' | 'arcmid' | 'base';
export interface Grip { kind: GripKind; i: number; p: Pt }

const P3 = (p: Pt) => ({ x: p.x, y: p.y, z: 0 });
const norm = (a: number) => { const t = Math.PI * 2; return ((a % t) + t) % t; };
const dist = (a: Pt, b: Pt) => Math.hypot(b.x - a.x, b.y - a.y);
export const isPoly = (e: any) => e?.kind?.type === 'polyline' && Array.isArray(e.kind.vertices) && e.kind.vertices.length >= 2;
/** objects that move as a whole by one base grip (AutoCAD's insertion-point grip) */
const BASE_KINDS = new Set(['insert', 'text', 'm_text', 'point', 'ellipse', 'attribute_definition', 'leader', 'm_leader', 'image', 'solid', 'trace']);
const basePoint = (k: any): Pt | null => {
  const p = k.position ?? k.center ?? k.insertion_point ?? k.points?.[0] ?? k.vertices?.[0];
  return p && Number.isFinite(p.x) && Number.isFinite(p.y) ? { x: p.x, y: p.y } : null;
};
const splinePts = (k: any): any[] => ((k.control_points?.length ?? 0) >= 2 ? k.control_points : k.fit_points);
export const isSpline = (e: any) => e?.kind?.type === 'spline' && ((e.kind.fit_points?.length ?? 0) >= 2 || (e.kind.control_points?.length ?? 0) >= 2);
export const canGrip = (e: any) => {
  const t = e?.kind?.type;
  return t === 'line' || t === 'arc' || t === 'circle' || isPoly(e) || isSpline(e) || (BASE_KINDS.has(t) && !!basePoint(e.kind));
};
/** a grip that moves the whole object: the caller applies it as a move (cadkit's own transform) */
export const isBaseMove = (e: any) => !!e && e.__move !== undefined;

/**
 * The entity on the drawing's own plane turned to plan (+Z) when it lies on a mirrored plane
 * (normal −Z, what MIRROR leaves on polylines and arcs). The reader already gives polyline
 * vertices and arc centres in world coordinates, but bulges and arc angles as seen on the
 * mirrored plane, so grips came out on the wrong side. Edits are then written back as ordinary
 * plan entities, which AutoCAD reads the same.
 */
export function toPlan(e: any): any {
  const k = e?.kind;
  if (!k || !(k.normal && k.normal.z < 0)) return e;
  const up = { x: 0, y: 0, z: 1 };
  if (k.type === 'polyline') return { ...e, kind: { ...k, normal: up, vertices: k.vertices.map((v: any) => ({ ...v, position: { ...v.position }, bulge: -(v.bulge || 0) })) } };
  if (k.type === 'arc') return { ...e, kind: { ...k, normal: up, start_angle: norm(Math.PI - k.end_angle), end_angle: norm(Math.PI - k.start_angle) } };
  if (k.type === 'circle') return { ...e, kind: { ...k, normal: up } };
  return e;
}

/** arc of a polyline segment from a to b with a bulge: centre, radius, start angle and sweep (signed) */
export function bulgeArc(a: Pt, b: Pt, bulge: number) {
  const th = 4 * Math.atan(bulge);
  const c = dist(a, b);
  const r = c / (2 * Math.sin(Math.abs(th) / 2));
  const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
  const h = r * Math.cos(th / 2) * Math.sign(bulge); // signed distance from the chord to the centre
  const ux = (b.x - a.x) / (c || 1), uy = (b.y - a.y) / (c || 1);
  const cx = mx - uy * h, cy = my + ux * h;
  return { c: { x: cx, y: cy }, r, a0: Math.atan2(a.y - cy, a.x - cx), sweep: th };
}
/** middle of a polyline segment (on the arc when it bulges) */
export function segMid(a: Pt, b: Pt, bulge: number): Pt {
  if (!bulge) return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  const { c, r, a0, sweep } = bulgeArc(a, b, bulge);
  const m = a0 + sweep / 2;
  return { x: c.x + r * Math.cos(m), y: c.y + r * Math.sin(m) };
}
/** bulge of the arc from a to b through m (0 when the three are in line) */
export function bulgeThrough(a: Pt, m: Pt, b: Pt): number {
  const cross = (m.x - a.x) * (b.y - a.y) - (m.y - a.y) * (b.x - a.x);
  const c = dist(a, b);
  if (c < 1e-12 || Math.abs(cross) < 1e-12 * c * c) return 0;
  // the inscribed angle at m gives the arc: bulge = tan(sweep / 4), sweep = 2π − 2·angle(a m b)
  const ang = Math.abs(Math.atan2((a.x - m.x) * (b.y - m.y) - (a.y - m.y) * (b.x - m.x), (a.x - m.x) * (b.x - m.x) + (a.y - m.y) * (b.y - m.y)));
  const sweep = 2 * Math.PI - 2 * ang;
  return Math.tan(sweep / 4) * (cross > 0 ? 1 : -1);
}

const verts = (e: any): Pt[] => e.kind.vertices.map((v: any) => ({ x: v.position.x, y: v.position.y }));

export function gripsFor(e: any): Grip[] {
  const k = e?.kind ?? {};
  if (k.type === 'line') {
    const a = k.start, b = k.end;
    return [{ kind: 'start', i: 0, p: { x: a.x, y: a.y } }, { kind: 'end', i: 1, p: { x: b.x, y: b.y } }, { kind: 'mid', i: 0, p: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } }];
  }
  if (isPoly(e)) {
    const vs = verts(e), n = vs.length, out: Grip[] = vs.map((p, i) => ({ kind: 'vertex' as GripKind, i, p }));
    const segs = k.closed ? n : n - 1;
    for (let i = 0; i < segs; i++) out.push({ kind: 'segmid', i, p: segMid(vs[i], vs[(i + 1) % n], k.vertices[i].bulge || 0) });
    return out;
  }
  if (k.type === 'circle') {
    const c = k.center, r = k.radius;
    return [{ kind: 'center', i: 0, p: { x: c.x, y: c.y } }, ...[0, 1, 2, 3].map((q) => ({ kind: 'quad' as GripKind, i: q, p: { x: c.x + r * Math.cos((q * Math.PI) / 2), y: c.y + r * Math.sin((q * Math.PI) / 2) } }))];
  }
  if (k.type === 'arc') {
    const c = k.center, r = k.radius, a0 = k.start_angle, a1 = k.end_angle;
    const sw = norm(a1 - a0) || Math.PI * 2;
    const at = (a: number) => ({ x: c.x + r * Math.cos(a), y: c.y + r * Math.sin(a) });
    return [{ kind: 'center', i: 0, p: { x: c.x, y: c.y } }, { kind: 'start', i: 0, p: at(a0) }, { kind: 'end', i: 1, p: at(a1) }, { kind: 'arcmid', i: 0, p: at(a0 + sw / 2) }];
  }
  if (isSpline(e)) {
    // its control points (AutoCAD's default grips), fit points only when no control net is stored
    const pts: any[] = splinePts(k);
    return pts.map((q: any, i: number) => ({ kind: 'vertex' as GripKind, i, p: { x: q.x, y: q.y } }));
  }
  if (BASE_KINDS.has(k.type)) { const b = basePoint(k); return b ? [{ kind: 'base', i: 0, p: b }] : []; }
  return [];
}

/** the fixed point a typed length and angle start from when this grip moves */
export function gripAnchor(e: any, g: Grip): Pt | null {
  const k = e.kind;
  if (k.type === 'line') return g.kind === 'start' ? { x: k.end.x, y: k.end.y } : g.kind === 'end' ? { x: k.start.x, y: k.start.y } : null;
  if (isPoly(e) && g.kind === 'vertex') {
    const vs = verts(e), n = vs.length;
    if (g.i > 0) return vs[g.i - 1];
    if (k.closed) return vs[n - 1];
    return vs[1];
  }
  if (k.type === 'circle' || k.type === 'arc') return g.kind === 'center' ? null : { x: k.center.x, y: k.center.y };
  return null;
}

const copy = (e: any, kind: any) => ({ ...e, kind: { ...e.kind, ...kind } });

/** the entity with the grip moved to p (from = where the drag started, for the middle grips that move a whole piece) */
export function moveGrip(e: any, g: Grip, p: Pt, from: Pt = g.p): any {
  const k = e.kind, dx = p.x - from.x, dy = p.y - from.y;
  if (g.kind === 'base') return { ...e, __move: [dx, dy] };
  if (isSpline(e)) {
    const key = (k.control_points?.length ?? 0) >= 2 ? 'control_points' : 'fit_points';
    const pts = k[key].map((q: any, i: number) => (i === g.i ? { ...q, x: p.x, y: p.y } : { ...q }));
    // moving a control point makes the stored fit points stale
    return key === 'control_points' ? copy(e, { control_points: pts, fit_points: [] }) : copy(e, { fit_points: pts });
  }
  if (k.type === 'line') {
    if (g.kind === 'start') return copy(e, { start: { ...k.start, x: p.x, y: p.y } });
    if (g.kind === 'end') return copy(e, { end: { ...k.end, x: p.x, y: p.y } });
    return copy(e, { start: { ...k.start, x: k.start.x + dx, y: k.start.y + dy }, end: { ...k.end, x: k.end.x + dx, y: k.end.y + dy } });
  }
  if (isPoly(e)) {
    const n = k.vertices.length;
    const vv = k.vertices.map((v: any) => ({ ...v, position: { ...v.position } }));
    if (g.kind === 'vertex') { vv[g.i].position.x = p.x; vv[g.i].position.y = p.y; }
    else if (g.kind === 'segmid') {
      // stretch: both ends of the segment move with the finger, the bulge stays
      for (const j of [g.i, (g.i + 1) % n]) { vv[j].position.x += dx; vv[j].position.y += dy; }
    }
    return copy(e, { vertices: vv });
  }
  if (k.type === 'circle') {
    if (g.kind === 'center') return copy(e, { center: { ...k.center, x: p.x, y: p.y } });
    return copy(e, { radius: Math.max(1e-9, dist(k.center, p)) });
  }
  if (k.type === 'arc') {
    const c = k.center;
    if (g.kind === 'center') return copy(e, { center: { ...c, x: c.x + dx, y: c.y + dy } });
    if (g.kind === 'arcmid') return copy(e, { radius: Math.max(1e-9, dist(c, p)) });
    const a = Math.atan2(p.y - c.y, p.x - c.x);
    return copy(e, g.kind === 'start' ? { start_angle: norm(a) } : { end_angle: norm(a) });
  }
  return e;
}

/** a new vertex in the middle of segment i (it can then be dragged) */
export function addVertex(e: any, seg: number, p?: Pt): any {
  if (!isPoly(e)) {
    if (e.kind?.type !== 'line') return null;
    // a line becomes a two-segment polyline with the new point
    const a = e.kind.start, b = e.kind.end, m = p ?? { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    return { ...e, kind: { type: 'polyline', vertices: [a, m, b].map((q) => ({ position: P3(q), bulge: 0, start_width: 0, end_width: 0 })), closed: false, normal: { x: 0, y: 0, z: 1 } } };
  }
  const k = e.kind, n = k.vertices.length;
  const a = k.vertices[seg].position, b = k.vertices[(seg + 1) % n].position;
  const bulge = k.vertices[seg].bulge || 0;
  const m = p ?? segMid(a, b, bulge);
  const vv = k.vertices.map((v: any) => ({ ...v, position: { ...v.position } }));
  // an arc splits into two arcs of the same circle; a straight segment into two straight ones
  const half = bulge ? Math.tan(Math.atan(bulge) / 2) : 0;
  vv[seg].bulge = half;
  vv.splice(seg + 1, 0, { ...vv[seg], position: P3(m), bulge: half });
  return copy(e, { vertices: vv });
}
export function removeVertex(e: any, i: number): any | null {
  if (!isPoly(e)) return null;
  const k = e.kind;
  if (k.vertices.length <= 2) return null;
  const vv = k.vertices.filter((_: any, j: number) => j !== i).map((v: any) => ({ ...v, position: { ...v.position } }));
  const prev = (i - 1 + k.vertices.length) % k.vertices.length;
  if (vv[Math.min(prev, vv.length - 1)]) vv[Math.min(prev, vv.length - 1)].bulge = 0;
  if (k.closed && vv.length < 3) return copy(e, { vertices: vv, closed: false });
  return copy(e, { vertices: vv });
}
/** straight ↔ arc for segment i: an arc goes straight, a straight segment bows out by a quarter of its length */
export function toggleArc(e: any, seg: number, through?: Pt): any | null {
  if (!isPoly(e)) return null;
  const k = e.kind, n = k.vertices.length;
  const vv = k.vertices.map((v: any) => ({ ...v, position: { ...v.position } }));
  if (vv[seg].bulge && !through) vv[seg].bulge = 0;
  else {
    const a = vv[seg].position, b = vv[(seg + 1) % n].position;
    const m = through ?? (() => { const c = dist(a, b), mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2; return { x: mx - ((b.y - a.y) / (c || 1)) * c * 0.25, y: my + ((b.x - a.x) / (c || 1)) * c * 0.25 }; })();
    vv[seg].bulge = bulgeThrough(a, m, b);
  }
  return copy(e, { vertices: vv });
}
export function setClosed(e: any, closed: boolean): any | null {
  if (e.kind?.type === 'line') return closed ? null : e;
  if (!isPoly(e)) return null;
  return copy(e, { closed });
}
export function setWidth(e: any, w: number): any | null {
  if (e.kind?.type === 'line') e = toPoly(e);
  if (!isPoly(e)) return null;
  return copy(e, { vertices: e.kind.vertices.map((v: any) => ({ ...v, position: { ...v.position }, start_width: w, end_width: w })) });
}
export function reverse(e: any): any | null {
  if (e.kind?.type === 'line') return copy(e, { start: { ...e.kind.end }, end: { ...e.kind.start } });
  if (!isPoly(e)) return null;
  const vs = e.kind.vertices, n = vs.length;
  const out = vs.map((_: any, j: number) => { const v = vs[n - 1 - j]; const prevBulge = n - 2 - j >= 0 ? vs[n - 2 - j].bulge || 0 : 0; return { ...v, position: { ...v.position }, bulge: -prevBulge }; });
  return copy(e, { vertices: out });
}
function toPoly(e: any) {
  const a = e.kind.start, b = e.kind.end;
  return { ...e, kind: { type: 'polyline', vertices: [a, b].map((q: any) => ({ position: P3(q), bulge: 0, start_width: 0, end_width: 0 })), closed: false, normal: { x: 0, y: 0, z: 1 } } };
}
/** a line's exact length (from its start) and angle in degrees */
export function setLineLengthAngle(e: any, len?: number, angDeg?: number): any | null {
  if (e.kind?.type !== 'line') return null;
  const a = e.kind.start, b = e.kind.end;
  const L = len ?? dist(a, b);
  const t = angDeg !== undefined ? (angDeg * Math.PI) / 180 : Math.atan2(b.y - a.y, b.x - a.x);
  return copy(e, { end: { ...b, x: a.x + L * Math.cos(t), y: a.y + L * Math.sin(t) } });
}

/** JOIN: lines and open polylines that meet end to end (within tol) become one polyline; returns null when nothing joins */
export function joinEntities(list: any[], tol: number): any | null {
  type Chain = { pts: { p: Pt; bulge: number; w0: number; w1: number }[] };
  const pieces: Chain[] = [];
  for (const e of list) {
    const k = e.kind;
    if (k.type === 'line') pieces.push({ pts: [{ p: { x: k.start.x, y: k.start.y }, bulge: 0, w0: 0, w1: 0 }, { p: { x: k.end.x, y: k.end.y }, bulge: 0, w0: 0, w1: 0 }] });
    else if (k.type === 'arc') {
      const c = k.center, r = k.radius, a0 = k.start_angle, sw = norm(k.end_angle - a0) || Math.PI * 2;
      pieces.push({ pts: [{ p: { x: c.x + r * Math.cos(a0), y: c.y + r * Math.sin(a0) }, bulge: Math.tan(sw / 4), w0: 0, w1: 0 }, { p: { x: c.x + r * Math.cos(a0 + sw), y: c.y + r * Math.sin(a0 + sw) }, bulge: 0, w0: 0, w1: 0 }] });
    } else if (isPoly(e) && !k.closed) pieces.push({ pts: k.vertices.map((v: any) => ({ p: { x: v.position.x, y: v.position.y }, bulge: v.bulge || 0, w0: v.start_width || 0, w1: v.end_width || 0 })) });
    else return null;
  }
  if (pieces.length < 2) return null;
  const rev = (c: Chain): Chain => {
    const n = c.pts.length;
    return { pts: c.pts.map((_, j) => { const v = c.pts[n - 1 - j]; const pb = n - 2 - j >= 0 ? c.pts[n - 2 - j].bulge : 0; return { ...v, bulge: -pb }; }) };
  };
  let cur = pieces.shift()!;
  let grew = true;
  while (pieces.length && grew) {
    grew = false;
    for (let i = 0; i < pieces.length; i++) {
      const c = pieces[i];
      const head = cur.pts[0].p, tail = cur.pts[cur.pts.length - 1].p;
      const s = c.pts[0].p, t = c.pts[c.pts.length - 1].p;
      let add: Chain | null = null, atEnd = true;
      if (dist(tail, s) <= tol) add = c;
      else if (dist(tail, t) <= tol) add = rev(c);
      else if (dist(head, t) <= tol) { add = c; atEnd = false; }
      else if (dist(head, s) <= tol) { add = rev(c); atEnd = false; }
      if (!add) continue;
      if (atEnd) cur = { pts: [...cur.pts.slice(0, -1), { ...add.pts[0], p: cur.pts[cur.pts.length - 1].p }, ...add.pts.slice(1)] };
      else cur = { pts: [...add.pts.slice(0, -1), { ...cur.pts[0], bulge: cur.pts[0].bulge }, ...cur.pts.slice(1)].map((v, j, arr) => (j === add!.pts.length - 1 ? { ...v, p: add!.pts[add!.pts.length - 1].p, bulge: cur.pts[0].bulge } : v)) };
      pieces.splice(i, 1); grew = true; break;
    }
  }
  if (pieces.length) return null;
  let closed = false;
  if (cur.pts.length > 2 && dist(cur.pts[0].p, cur.pts[cur.pts.length - 1].p) <= tol) { cur.pts.pop(); closed = true; }
  const base = list[0];
  return { ...base, id: 0, kind: { type: 'polyline', vertices: cur.pts.map((v) => ({ position: P3(v.p), bulge: v.bulge, start_width: v.w0, end_width: v.w1 })), closed, normal: { x: 0, y: 0, z: 1 } } };
}

/** the entity as point lists, for the rubber band while a grip is dragged */
export function outline(e: any): Pt[][] {
  const k = e?.kind ?? {};
  if (k.type === 'line') return [[{ x: k.start.x, y: k.start.y }, { x: k.end.x, y: k.end.y }]];
  if (k.type === 'circle' || k.type === 'arc') {
    const c = k.center, r = k.radius, a0 = k.type === 'arc' ? k.start_angle : 0;
    const sw = k.type === 'arc' ? norm(k.end_angle - a0) || Math.PI * 2 : Math.PI * 2;
    const n = Math.max(12, Math.ceil((64 * sw) / (Math.PI * 2)));
    return [Array.from({ length: n + 1 }, (_, i) => ({ x: c.x + r * Math.cos(a0 + (sw * i) / n), y: c.y + r * Math.sin(a0 + (sw * i) / n) }))];
  }
  if (e?.__move) return [];
  if (isSpline(e)) return [splinePts(k).map((q: any) => ({ x: q.x, y: q.y }))];
  if (isPoly(e)) {
    const vs = verts(e), n = vs.length, out: Pt[] = [vs[0]];
    const segs = k.closed ? n : n - 1;
    for (let i = 0; i < segs; i++) {
      const a = vs[i], b = vs[(i + 1) % n], bu = k.vertices[i].bulge || 0;
      if (!bu) { out.push(b); continue; }
      const { c, r, a0, sweep } = bulgeArc(a, b, bu);
      const m = Math.max(4, Math.ceil(Math.abs(sweep) / 0.12));
      for (let j = 1; j <= m; j++) out.push({ x: c.x + r * Math.cos(a0 + (sweep * j) / m), y: c.y + r * Math.sin(a0 + (sweep * j) / m) });
    }
    return [out];
  }
  return [];
}

/** length and angle of the piece the grip changes, for the live readout */
export function gripReadout(e: any, g: Grip): { len: number; ang: number } | null {
  const k = e.kind;
  if (k.type === 'line') { const a = k.start, b = k.end; return { len: dist(a, b), ang: ((Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI + 360) % 360 }; }
  if (isPoly(e)) {
    const vs = verts(e), n = vs.length;
    const i = g.kind === 'vertex' ? (g.i > 0 ? g.i - 1 : k.closed ? n - 1 : 0) : g.i;
    const a = vs[i], b = vs[(i + 1) % n];
    return { len: dist(a, b), ang: ((Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI + 360) % 360 };
  }
  if (k.type === 'circle' || k.type === 'arc') return { len: k.radius, ang: 0 };
  return null;
}
