/** New entities and the geometry of TRIM, OFFSET and FILLET, on the drawing's own entity records
 * (absolute coordinates). Pure functions so they can be tested without a screen. */

export type Pt = { x: number; y: number };
const P3 = (p: Pt) => ({ x: p.x, y: p.y, z: 0 });
const N = { x: 0, y: 0, z: 1 };

export function entBase(kind: any, layer: string) {
  return { id: 0, layer, color: { type: 'by_layer' }, linetype: null, lineweight: { type: 'by_layer' }, visible: true, kind, attributes: [], props: {} };
}
export const mkLine = (a: Pt, b: Pt, layer: string) => entBase({ type: 'line', start: P3(a), end: P3(b) }, layer);
export const mkPoly = (pts: Pt[], closed: boolean, layer: string) =>
  entBase({ type: 'polyline', vertices: pts.map((p) => ({ position: P3(p), bulge: 0, start_width: 0, end_width: 0 })), closed, normal: N }, layer);
export const mkCircle = (c: Pt, r: number, layer: string) => entBase({ type: 'circle', center: P3(c), radius: r, normal: N }, layer);
export const mkArc = (c: Pt, r: number, a0: number, a1: number, layer: string) => entBase({ type: 'arc', center: P3(c), radius: r, start_angle: a0, end_angle: a1, normal: N }, layer);
export function mkText(p: Pt, value: string, height: number, rot: number, layer: string, align: 'left' | 'center' | 'right' = 'left', o: { mtext?: boolean; width?: number; attach?: string } = {}) {
  const lines = value.split(/\r?\n/);
  if (lines.length > 1 || o.mtext) {
    if (o.attach) return entBase({ type: 'm_text', position: P3(p), height, width: o.width ?? 0, rotation: rot, value: lines.join('\\P'), plain: lines.join('\n'), style: null, attachment: o.attach, line_spacing: 1, normal: N }, layer);
    return entBase({ type: 'm_text', position: P3(p), height, width: o.width ?? 0, rotation: rot, value: lines.join('\\P'), plain: lines.join('\n'), style: null, attachment: align === 'center' ? 'top_center' : align === 'right' ? 'top_right' : 'top_left', line_spacing: 1, normal: N }, layer);
  }
  return entBase({ type: 'text', position: P3(p), end_point: align === 'left' ? null : P3(p), height, rotation: rot, width_factor: 1, oblique: 0, value, style: null, halign: align, valign: 'baseline', normal: N }, layer);
}

/** circle through three points (null when they are in a line) */
export function circle3(a: Pt, b: Pt, c: Pt): { c: Pt; r: number } | null {
  const d = 2 * (a.x * (b.y - c.y) + b.x * (c.y - a.y) + c.x * (a.y - b.y));
  if (Math.abs(d) < 1e-12) return null;
  const a2 = a.x * a.x + a.y * a.y, b2 = b.x * b.x + b.y * b.y, c2 = c.x * c.x + c.y * c.y;
  const x = (a2 * (b.y - c.y) + b2 * (c.y - a.y) + c2 * (a.y - b.y)) / d;
  const y = (a2 * (c.x - b.x) + b2 * (a.x - c.x) + c2 * (b.x - a.x)) / d;
  return { c: { x, y }, r: Math.hypot(a.x - x, a.y - y) };
}
const norm = (a: number) => { let r = a % (Math.PI * 2); if (r < 0) r += Math.PI * 2; return r; };
/** arc from a through b to c, as start/end angles counter-clockwise */
export function arc3(a: Pt, b: Pt, c: Pt, layer: string) {
  const k = circle3(a, b, c);
  if (!k) return null;
  const A = Math.atan2(a.y - k.c.y, a.x - k.c.x), B = Math.atan2(b.y - k.c.y, b.x - k.c.x), C = Math.atan2(c.y - k.c.y, c.x - k.c.x);
  // counter-clockwise from a to c passes b?
  const ccw = norm(B - A) < norm(C - A);
  return ccw ? mkArc(k.c, k.r, norm(A), norm(C), layer) : mkArc(k.c, k.r, norm(C), norm(A), layer);
}

// ------------------------------------------------------------------ intersections
type Seg = [number, number, number, number];
function segSeg(ax: number, ay: number, bx: number, by: number, s: Seg): number | null {
  const ex = bx - ax, ey = by - ay, fx = s[2] - s[0], fy = s[3] - s[1];
  const den = ex * fy - ey * fx;
  if (Math.abs(den) < 1e-14) return null;
  const t = ((s[0] - ax) * fy - (s[1] - ay) * fx) / den;
  const u = ((s[0] - ax) * ey - (s[1] - ay) * ex) / den;
  return u >= -1e-9 && u <= 1 + 1e-9 ? t : null;
}
function circSeg(c: Pt, r: number, s: Seg): number[] {
  const dx = s[2] - s[0], dy = s[3] - s[1];
  const fx = s[0] - c.x, fy = s[1] - c.y;
  const A = dx * dx + dy * dy, B = 2 * (fx * dx + fy * dy), C = fx * fx + fy * fy - r * r;
  const disc = B * B - 4 * A * C;
  if (disc < 0 || A < 1e-18) return [];
  const sq = Math.sqrt(disc), out: number[] = [];
  for (const u of [(-B - sq) / (2 * A), (-B + sq) / (2 * A)]) if (u >= -1e-9 && u <= 1 + 1e-9) out.push(Math.atan2(s[1] + dy * u - c.y, s[0] + dx * u - c.x));
  return out;
}

/** TRIM: the entity cut at the cutting segments, the piece at the pick point removed. Null: nothing to cut. */
export function trimEntity(e: any, pick: Pt, cutters: Seg[]): any[] | null {
  const k = e.kind ?? {};
  const copy = (kind: any) => ({ ...e, id: 0, kind: { ...k, ...kind } });
  if (k.type === 'line') {
    const a = k.start, b = k.end;
    const ts = cutters.map((s) => segSeg(a.x, a.y, b.x, b.y, s)).filter((t): t is number => t !== null && t > 1e-7 && t < 1 - 1e-7).sort((p, q) => p - q);
    if (!ts.length) return null;
    const dx = b.x - a.x, dy = b.y - a.y;
    const tp = ((pick.x - a.x) * dx + (pick.y - a.y) * dy) / (dx * dx + dy * dy || 1);
    const lo = ts.filter((t) => t < tp).pop(), hi = ts.find((t) => t > tp);
    const at = (t: number) => ({ x: a.x + dx * t, y: a.y + dy * t, z: 0 });
    const out: any[] = [];
    if (lo !== undefined) out.push(copy({ start: { ...a }, end: at(lo) }));
    if (hi !== undefined) out.push(copy({ start: at(hi), end: { ...b } }));
    return out;
  }
  if (k.type === 'circle' || k.type === 'arc') {
    const c = k.center, r = k.radius;
    let angs = cutters.flatMap((s) => circSeg(c, r, s)).map(norm);
    const pa = norm(Math.atan2(pick.y - c.y, pick.x - c.x));
    if (k.type === 'circle') {
      angs = [...new Set(angs.map((x) => +x.toFixed(9)))].sort((p, q) => p - q);
      if (angs.length < 2) return null;
      // the cut piece runs from the last angle before the pick to the first after it; what stays goes the other way
      let lo = angs.filter((x) => x < pa).pop(), hi = angs.find((x) => x > pa);
      if (lo === undefined) lo = angs[angs.length - 1];
      if (hi === undefined) hi = angs[0];
      return [{ ...e, id: 0, kind: { type: 'arc', center: { ...c }, radius: r, start_angle: hi, end_angle: lo, normal: k.normal ?? N } }];
    }
    const s0 = norm(k.start_angle), sweep = norm(k.end_angle - k.start_angle) || Math.PI * 2;
    const rel = (x: number) => norm(x - s0);
    const ts = angs.map(rel).filter((x) => x > 1e-7 && x < sweep - 1e-7).sort((p, q) => p - q);
    if (!ts.length) return null;
    const tp = rel(pa);
    const lo = ts.filter((x) => x < tp).pop(), hi = ts.find((x) => x > tp);
    const out: any[] = [];
    if (lo !== undefined) out.push(copy({ start_angle: s0, end_angle: s0 + lo }));
    if (hi !== undefined) out.push(copy({ start_angle: s0 + hi, end_angle: s0 + sweep }));
    return out;
  }
  if (k.type === 'polyline') {
    const vs = (k.vertices ?? []).map((v: any) => v.position);
    if ((k.vertices ?? []).some((v: any) => Math.abs(v.bulge ?? 0) > 1e-9) || vs.length < 2) return null;
    const pts: Pt[] = k.closed ? [...vs, vs[0]] : vs;
    // distance along the path of every cut, and of the pick
    const cum = [0];
    for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y));
    const total = cum[cum.length - 1];
    const cuts: number[] = [];
    let pd = 0, best = Infinity;
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1], b = pts[i], L = cum[i] - cum[i - 1];
      if (L <= 0) continue;
      for (const s of cutters) { const t = segSeg(a.x, a.y, b.x, b.y, s); if (t !== null && t > 1e-7 && t < 1 - 1e-7) cuts.push(cum[i - 1] + t * L); }
      const t = Math.max(0, Math.min(1, ((pick.x - a.x) * (b.x - a.x) + (pick.y - a.y) * (b.y - a.y)) / (L * L)));
      const d = Math.hypot(pick.x - (a.x + (b.x - a.x) * t), pick.y - (a.y + (b.y - a.y) * t));
      if (d < best) { best = d; pd = cum[i - 1] + t * L; }
    }
    const ds = [...new Set(cuts.map((x) => +x.toFixed(9)))].sort((p, q) => p - q);
    if (!ds.length || (k.closed && ds.length < 2)) return null;
    const piece = (d0: number, d1: number): Pt[] => {
      const out: Pt[] = [];
      const at = (d: number) => { let i = 1; while (i < pts.length - 1 && cum[i] < d) i++; const L = cum[i] - cum[i - 1] || 1; const t = (d - cum[i - 1]) / L; return { x: pts[i - 1].x + (pts[i].x - pts[i - 1].x) * t, y: pts[i - 1].y + (pts[i].y - pts[i - 1].y) * t }; };
      out.push(at(d0));
      for (let i = 1; i < pts.length - 1; i++) if (cum[i] > d0 && cum[i] < d1) out.push(pts[i]);
      out.push(at(d1));
      return out;
    };
    const mk = (ps: Pt[]) => ({ ...e, id: 0, kind: { ...k, closed: false, vertices: ps.map((p) => ({ position: { x: p.x, y: p.y, z: 0 }, bulge: 0, start_width: 0, end_width: 0 })) } });
    let lo = ds.filter((x) => x < pd).pop(), hi = ds.find((x) => x > pd);
    if (k.closed) {
      if (lo === undefined) lo = ds[ds.length - 1];
      if (hi === undefined) hi = ds[0];
      // what stays runs from hi round to lo
      const ps = hi < lo ? piece(hi, lo) : [...piece(hi, total), ...piece(0, lo).slice(1)];
      return [mk(ps)];
    }
    const out: any[] = [];
    if (lo !== undefined) out.push(mk(piece(0, lo)));
    if (hi !== undefined) out.push(mk(piece(hi, total)));
    return out;
  }
  return null;
}

// ------------------------------------------------------------------ offset
function lineX(p1: Pt, d1: Pt, p2: Pt, d2: Pt): Pt | null {
  const den = d1.x * d2.y - d1.y * d2.x;
  if (Math.abs(den) < 1e-12) return null;
  const t = ((p2.x - p1.x) * d2.y - (p2.y - p1.y) * d2.x) / den;
  return { x: p1.x + d1.x * t, y: p1.y + d1.y * t };
}

/** OFFSET: a copy at distance d on the side of the point */
export function offsetEntity(e: any, d: number, side: Pt): any | null {
  const k = e.kind ?? {};
  if (!(d > 0)) return null;
  if (k.type === 'line') {
    const a = k.start, b = k.end, L = Math.hypot(b.x - a.x, b.y - a.y);
    if (L < 1e-12) return null;
    let nx = -(b.y - a.y) / L, ny = (b.x - a.x) / L;
    if ((side.x - a.x) * nx + (side.y - a.y) * ny < 0) { nx = -nx; ny = -ny; }
    return { ...e, id: 0, kind: { ...k, start: { x: a.x + nx * d, y: a.y + ny * d, z: 0 }, end: { x: b.x + nx * d, y: b.y + ny * d, z: 0 } } };
  }
  if (k.type === 'circle' || k.type === 'arc') {
    const inside = Math.hypot(side.x - k.center.x, side.y - k.center.y) < k.radius;
    const r = inside ? k.radius - d : k.radius + d;
    if (!(r > 0)) return null;
    return { ...e, id: 0, kind: { ...k, radius: r } };
  }
  if (k.type === 'polyline') {
    if ((k.vertices ?? []).some((v: any) => Math.abs(v.bulge ?? 0) > 1e-9)) return null;
    const vs: Pt[] = (k.vertices ?? []).map((v: any) => v.position);
    const n = vs.length;
    if (n < 2) return null;
    // side: the segment nearest the point decides
    let bestI = 0, bd = Infinity;
    const segs = k.closed ? n : n - 1;
    for (let i = 0; i < segs; i++) {
      const a = vs[i], b = vs[(i + 1) % n];
      const L2 = (b.x - a.x) ** 2 + (b.y - a.y) ** 2 || 1;
      const t = Math.max(0, Math.min(1, ((side.x - a.x) * (b.x - a.x) + (side.y - a.y) * (b.y - a.y)) / L2));
      const dd = Math.hypot(side.x - a.x - (b.x - a.x) * t, side.y - a.y - (b.y - a.y) * t);
      if (dd < bd) { bd = dd; bestI = i; }
    }
    const a0 = vs[bestI], b0 = vs[(bestI + 1) % n];
    const sgn = ((b0.x - a0.x) * (side.y - a0.y) - (b0.y - a0.y) * (side.x - a0.x)) > 0 ? 1 : -1;
    const lines: { p: Pt; d: Pt }[] = [];
    for (let i = 0; i < segs; i++) {
      const a = vs[i], b = vs[(i + 1) % n], L = Math.hypot(b.x - a.x, b.y - a.y) || 1;
      const ux = (b.x - a.x) / L, uy = (b.y - a.y) / L;
      lines.push({ p: { x: a.x - uy * d * sgn, y: a.y + ux * d * sgn }, d: { x: ux, y: uy } });
    }
    const out: Pt[] = [];
    for (let i = 0; i < n; i++) {
      if (!k.closed && i === 0) { out.push(lines[0].p); continue; }
      if (!k.closed && i === n - 1) { const l = lines[segs - 1]; const L = Math.hypot(vs[n - 1].x - vs[n - 2].x, vs[n - 1].y - vs[n - 2].y); out.push({ x: l.p.x + l.d.x * L, y: l.p.y + l.d.y * L }); continue; }
      const prev = lines[(i - 1 + segs) % segs], next = lines[i % segs];
      out.push(lineX(prev.p, prev.d, next.p, next.d) ?? next.p);
    }
    return { ...e, id: 0, kind: { ...k, vertices: out.map((p, i) => ({ ...k.vertices[i], position: { x: p.x, y: p.y, z: 0 } })) } };
  }
  return null;
}

// ------------------------------------------------------------------ fillet
/** FILLET two lines: trimmed or stretched to meet, with an arc of radius r between them (r = 0: a sharp corner) */
export function filletLines(e1: any, pick1: Pt, e2: any, pick2: Pt, r: number, layer: string): any[] | null {
  const k1 = e1.kind, k2 = e2.kind;
  if (k1?.type !== 'line' || k2?.type !== 'line') return null;
  const d1 = { x: k1.end.x - k1.start.x, y: k1.end.y - k1.start.y }, d2 = { x: k2.end.x - k2.start.x, y: k2.end.y - k2.start.y };
  const X = lineX(k1.start, d1, k2.start, d2);
  if (!X) return null;
  // each line keeps the end on the side that was picked
  const keepEnd = (k: any, pick: Pt) => {
    const da = Math.hypot(k.start.x - X.x, k.start.y - X.y), db = Math.hypot(k.end.x - X.x, k.end.y - X.y);
    const far = da > db ? k.start : k.end;
    const dir = { x: far.x - X.x, y: far.y - X.y };
    // the picked side of X wins when the line crosses X
    const pd = (pick.x - X.x) * dir.x + (pick.y - X.y) * dir.y;
    const other = da > db ? k.end : k.start;
    if (pd < 0 && Math.hypot(other.x - X.x, other.y - X.y) > 1e-9) return other;
    return far;
  };
  const f1 = keepEnd(k1, pick1), f2 = keepEnd(k2, pick2);
  const L1 = Math.hypot(f1.x - X.x, f1.y - X.y), L2 = Math.hypot(f2.x - X.x, f2.y - X.y);
  if (L1 < 1e-12 || L2 < 1e-12) return null;
  const u1 = { x: (f1.x - X.x) / L1, y: (f1.y - X.y) / L1 }, u2 = { x: (f2.x - X.x) / L2, y: (f2.y - X.y) / L2 };
  const line = (e: any, a: Pt, b: Pt) => ({ ...e, id: 0, kind: { ...e.kind, start: { x: a.x, y: a.y, z: 0 }, end: { x: b.x, y: b.y, z: 0 } } });
  if (!(r > 0)) return [line(e1, f1, X), line(e2, f2, X)];
  const cos = Math.max(-1, Math.min(1, u1.x * u2.x + u1.y * u2.y));
  const th = Math.acos(cos);
  if (th < 1e-6 || Math.abs(th - Math.PI) < 1e-6) return null;
  const t = r / Math.tan(th / 2);
  if (t > L1 || t > L2) return null;
  const T1 = { x: X.x + u1.x * t, y: X.y + u1.y * t }, T2 = { x: X.x + u2.x * t, y: X.y + u2.y * t };
  const bis = { x: u1.x + u2.x, y: u1.y + u2.y }, bl = Math.hypot(bis.x, bis.y);
  const C = { x: X.x + (bis.x / bl) * (r / Math.sin(th / 2)), y: X.y + (bis.y / bl) * (r / Math.sin(th / 2)) };
  let a1 = Math.atan2(T1.y - C.y, T1.x - C.x), a2 = Math.atan2(T2.y - C.y, T2.x - C.x);
  if (norm(a2 - a1) > Math.PI) [a1, a2] = [a2, a1];
  return [line(e1, f1, T1), line(e2, f2, T2), mkArc(C, r, norm(a1), norm(a2), layer)];
}

/** LEADER: a line from the arrow tip to the elbow, a short landing, a filled arrowhead and an MTEXT at the landing */
export function mkLeader(tip: Pt, elbow: Pt, value: string, height: number, layer: string, solidArrow: (ring: Pt[]) => any) {
  const dir = elbow.x >= tip.x ? 1 : -1;
  const land = { x: elbow.x + dir * height * 2, y: elbow.y };
  const line = mkPoly([tip, elbow, land], false, layer);
  const L = Math.hypot(elbow.x - tip.x, elbow.y - tip.y) || 1;
  const ux = (elbow.x - tip.x) / L, uy = (elbow.y - tip.y) / L;
  const al = height * 1.25, aw = height * 0.42;
  const base = { x: tip.x + ux * al, y: tip.y + uy * al };
  const arrow = solidArrow([tip, { x: base.x - uy * aw, y: base.y + ux * aw }, { x: base.x + uy * aw, y: base.y - ux * aw }]);
  const at = { x: land.x + dir * height * 0.5, y: land.y };
  const text = mkText(at, value, height, 0, layer, dir > 0 ? 'left' : 'right', { mtext: true, attach: dir > 0 ? 'middle_left' : 'middle_right' });
  return [line, arrow, text];
}
