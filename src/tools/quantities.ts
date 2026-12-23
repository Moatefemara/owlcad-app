import { hatchArea } from '../engine/cad/patterns';

/** what one entity adds to a take-off, in drawing units */
export interface EntQty { kind: string; layer: string; length: number; area: number; perimeter: number; closed: boolean; block?: string; approx?: boolean }

type V = { x: number; y: number };
const d = (a: V, b: V) => Math.hypot(b.x - a.x, b.y - a.y);

/** de Boor evaluation of a B-spline in 2D */
function splinePoints(k: any, n = 64): V[] {
  const cp: V[] = (k.control_points ?? []).map((p: any) => ({ x: p.x, y: p.y }));
  const fit: V[] = (k.fit_points ?? []).map((p: any) => ({ x: p.x, y: p.y }));
  const deg = k.degree ?? 3, kn: number[] = k.knots ?? [], w: number[] = k.weights ?? [];
  if (cp.length < 2 || kn.length !== cp.length + deg + 1) return fit.length ? fit : cp;
  const out: V[] = [];
  const t0 = kn[deg], t1 = kn[kn.length - deg - 1];
  for (let s = 0; s <= n; s++) {
    const t = t0 + ((t1 - t0) * s) / n;
    let i = deg;
    while (i < kn.length - deg - 2 && t >= kn[i + 1]) i++;
    const dx: { x: number; y: number; w: number }[] = [];
    for (let j = 0; j <= deg; j++) { const p = cp[i - deg + j], ww = w[i - deg + j] ?? 1; dx.push({ x: p.x * ww, y: p.y * ww, w: ww }); }
    for (let r = 1; r <= deg; r++) for (let j = deg; j >= r; j--) {
      const a = (t - kn[i - deg + j]) / ((kn[i + 1 + j - r] - kn[i - deg + j]) || 1);
      dx[j] = { x: (1 - a) * dx[j - 1].x + a * dx[j].x, y: (1 - a) * dx[j - 1].y + a * dx[j].y, w: (1 - a) * dx[j - 1].w + a * dx[j].w };
    }
    out.push({ x: dx[deg].x / dx[deg].w, y: dx[deg].y / dx[deg].w });
  }
  return out;
}

/** length, area and perimeter of a cadkit entity; zero for what has none */
export function entityQty(e: any): EntQty | null {
  const k = e?.kind ?? {};
  const layer = String(e?.layer ?? '0');
  const q: EntQty = { kind: k.type ?? '?', layer, length: 0, area: 0, perimeter: 0, closed: false };
  switch (k.type) {
    case 'line': q.length = d(k.start, k.end); return q;
    case 'arc': {
      let sw = (k.end_angle - k.start_angle) % (2 * Math.PI); if (sw <= 0) sw += 2 * Math.PI;
      q.length = k.radius * sw; return q;
    }
    case 'circle': q.length = q.perimeter = 2 * Math.PI * k.radius; q.area = Math.PI * k.radius * k.radius; q.closed = true; return q;
    case 'ellipse': {
      const a = Math.hypot(k.major_axis.x, k.major_axis.y), b = a * (k.ratio ?? 1);
      let s0 = k.start_param ?? 0, s1 = k.end_param ?? 2 * Math.PI; if (s1 <= s0) s1 += 2 * Math.PI;
      const full = s1 - s0 >= 2 * Math.PI - 1e-6;
      let L = 0, prev: V | null = null;
      for (let i = 0; i <= 256; i++) { const t = s0 + ((s1 - s0) * i) / 256; const p = { x: a * Math.cos(t), y: b * Math.sin(t) }; if (prev) L += d(prev, p); prev = p; }
      q.length = L;
      if (full) { q.closed = true; q.perimeter = L; q.area = Math.PI * a * b; }
      return q;
    }
    case 'polyline': case 'lw_polyline': case 'lwpolyline': {
      const vs: { position: V; bulge?: number }[] = (k.vertices ?? []).map((v: any) => ({ position: v.position ?? v, bulge: v.bulge ?? 0 }));
      if (vs.length < 2) return null;
      const closed = !!k.closed || (vs.length > 2 && d(vs[0].position, vs[vs.length - 1].position) < 1e-9);
      const n = closed ? vs.length : vs.length - 1;
      let L = 0, A2 = 0;
      for (let i = 0; i < n; i++) {
        const a = vs[i].position, b = vs[(i + 1) % vs.length].position, bu = vs[i].bulge ?? 0;
        const c = d(a, b);
        A2 += a.x * b.y - b.x * a.y;
        if (Math.abs(bu) < 1e-12) { L += c; continue; }
        const th = 4 * Math.atan(bu); // included angle, signed
        const r = c / (2 * Math.sin(Math.abs(th) / 2));
        L += Math.abs(th) * r;
        // the circular segment between chord and arc, signed with the bulge
        A2 += Math.sign(bu) * r * r * (Math.abs(th) - Math.sin(Math.abs(th)));
      }
      q.length = L; q.closed = closed;
      if (closed) { q.perimeter = L; q.area = Math.abs(A2) / 2; }
      return q;
    }
    case 'spline': {
      const p = splinePoints(k);
      for (let i = 1; i < p.length; i++) q.length += d(p[i - 1], p[i]);
      q.approx = true;
      if (k.closed) { q.closed = true; q.perimeter = q.length; let A2 = 0; for (let i = 0; i < p.length; i++) { const a = p[i], b = p[(i + 1) % p.length]; A2 += a.x * b.y - b.x * a.y; } q.area = Math.abs(A2) / 2; }
      return q;
    }
    case 'hatch': { q.area = hatchArea(e); q.closed = true; return q; }
    case 'insert': q.block = String(k.block ?? k.name ?? ''); return q;
    default: return { ...q };
  }
}

export interface QtyRow { key: string; count: number; length: number; area: number; perimeter: number }
export interface QtySummary {
  count: number; length: number; area: number; perimeter: number; closedCount: number; approx: boolean;
  byLayer: QtyRow[]; byKind: QtyRow[]; blocks: QtyRow[];
}
const add = (m: Map<string, QtyRow>, key: string, q: EntQty) => {
  let r = m.get(key); if (!r) m.set(key, (r = { key, count: 0, length: 0, area: 0, perimeter: 0 }));
  r.count++; r.length += q.length; r.area += q.area; r.perimeter += q.perimeter;
};
/** totals of a selection: all, per layer, per kind and blocks by name (COUNT) */
export function summarize(qs: (EntQty | null)[]): QtySummary {
  const s: QtySummary = { count: 0, length: 0, area: 0, perimeter: 0, closedCount: 0, approx: false, byLayer: [], byKind: [], blocks: [] };
  const L = new Map<string, QtyRow>(), K = new Map<string, QtyRow>(), B = new Map<string, QtyRow>();
  for (const q of qs) {
    if (!q) continue;
    s.count++;
    if (q.block !== undefined) { add(B, q.block || '?', q); add(K, 'insert', q); add(L, q.layer, q); continue; }
    // a hatch's area counts, its outline is not a length to buy
    if (q.kind !== 'hatch') { s.length += q.length; s.perimeter += q.perimeter; }
    s.area += q.area;
    if (q.closed) s.closedCount++;
    if (q.approx) s.approx = true;
    add(L, q.layer, q); add(K, q.kind, q);
  }
  const sort = (m: Map<string, QtyRow>) => [...m.values()].sort((a, b) => b.length + b.area - (a.length + a.area) || b.count - a.count);
  s.byLayer = sort(L); s.byKind = sort(K); s.blocks = [...B.values()].sort((a, b) => b.count - a.count);
  return s;
}

/** CSV that Excel opens with Arabic intact (UTF-8 with BOM) */
export function toCsv(rows: (string | number)[][]) {
  const esc = (v: string | number) => { const s = typeof v === 'number' ? String(+v.toFixed(6)) : v; return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  return '\ufeff' + rows.map((r) => r.map(esc).join(',')).join('\r\n');
}
