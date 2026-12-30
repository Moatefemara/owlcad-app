import * as THREE from 'three';

/** what a piece of a family's geometry is, so it can take the family's own material for that part */
export type Role = 'frame' | 'panel' | 'glass' | 'shutter' | 'hardware' | 'fabric' | 'body' | 'top' | 'front';
export const ROLES: Role[] = ['body', 'frame', 'panel', 'front', 'top', 'glass', 'shutter', 'hardware', 'fabric'];

export type OperableKind = 'door' | 'window' | 'curtain' | 'lift';

/** one way a part of an element moves when it opens */
export interface Motion {
  kind: 'swing' | 'slide' | 'tilt' | 'gather';
  /** pivot in the geometry's own coordinates */
  pivot: [number, number, number];
  /** rotation axis (swing, tilt), slide direction (slide) or gather axis (gather), geometry coordinates */
  axis: [number, number, number];
  /** radians for swing/tilt, distance for slide, kept fraction for gather */
  amount: number;
  /** the hinge on the other edge, for a swing that can change hands */
  alt?: [number, number, number];
  /** turns that bring the drawn geometry to closed (a door drawn open), about pivot and axis, applied in order */
  pre?: { pivot: [number, number, number]; axis: [number, number, number]; angle: number }[];
  /** the part this one hangs from (a bifold's second leaf hangs from the first) */
  parent?: number;
  /** starts open, the way the file draws it */
  startOpen?: boolean;
  /** triangles that move */
  tris: number[];
  label: 'leaf' | 'sash' | 'shutter' | 'curtain' | 'front' | 'drawer';
}

export interface Analysis {
  /** role of each triangle */
  triRole: Role[];
  motions: Motion[];
}

type V3 = [number, number, number];

/** connected pieces of a triangle mesh: vertices at the same place are one vertex */
export function splitPieces(g: THREE.BufferGeometry): { triPiece: Int32Array; count: number } {
  const pos = g.getAttribute('position');
  const idx = g.index;
  const nTri = (idx ? idx.count : pos.count) / 3;
  g.computeBoundingBox();
  const bb = g.boundingBox!;
  const q = Math.max(bb.max.x - bb.min.x, bb.max.y - bb.min.y, bb.max.z - bb.min.z, 1e-9) * 2e-6;
  const ids = new Map<string, number>();
  const vid = new Int32Array(pos.count);
  for (let i = 0; i < pos.count; i++) {
    const k = `${Math.round(pos.getX(i) / q)},${Math.round(pos.getY(i) / q)},${Math.round(pos.getZ(i) / q)}`;
    let v = ids.get(k);
    if (v === undefined) { v = ids.size; ids.set(k, v); }
    vid[i] = v;
  }
  const par = new Int32Array(ids.size);
  for (let i = 0; i < par.length; i++) par[i] = i;
  const find = (x: number): number => { while (par[x] !== x) { par[x] = par[par[x]]; x = par[x]; } return x; };
  const vi = (t: number, k: number) => vid[idx ? idx.getX(t * 3 + k) : t * 3 + k];
  for (let t = 0; t < nTri; t++) {
    const a = find(vi(t, 0)), b = find(vi(t, 1)), c = find(vi(t, 2));
    if (b !== a) par[b] = a;
    const c2 = find(c);
    if (c2 !== find(a)) par[c2] = find(a);
  }
  const root = new Map<number, number>();
  const triPiece = new Int32Array(nTri);
  for (let t = 0; t < nTri; t++) {
    const r = find(vi(t, 0));
    let p = root.get(r);
    if (p === undefined) { p = root.size; root.set(r, p); }
    triPiece[t] = p;
  }
  return { triPiece, count: root.size };
}

interface PieceInfo { tris: number[]; min: V3; max: V3; size: V3; c: V3 }

function pieceInfos(g: THREE.BufferGeometry, triPiece: Int32Array, count: number): PieceInfo[] {
  const pos = g.getAttribute('position');
  const idx = g.index;
  const out: PieceInfo[] = Array.from({ length: count }, () => ({ tris: [], min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity], size: [0, 0, 0], c: [0, 0, 0] }));
  for (let t = 0; t < triPiece.length; t++) {
    const p = out[triPiece[t]];
    p.tris.push(t);
    for (let k = 0; k < 3; k++) {
      const i = idx ? idx.getX(t * 3 + k) : t * 3 + k;
      const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
      if (x < p.min[0]) p.min[0] = x; if (y < p.min[1]) p.min[1] = y; if (z < p.min[2]) p.min[2] = z;
      if (x > p.max[0]) p.max[0] = x; if (y > p.max[1]) p.max[1] = y; if (z > p.max[2]) p.max[2] = z;
    }
  }
  for (const p of out) for (let a = 0; a < 3; a++) { p.size[a] = p.max[a] - p.min[a]; p.c[a] = (p.max[a] + p.min[a]) / 2; }
  return out;
}

export interface AnalyzeOpts {
  kind: OperableKind | null;
  /** geometry axis that points up in the world */
  up: number;
  /** metres per geometry unit */
  unit: number;
  /** family name, which tells a tilt window or a lift-up front */
  family?: string;
  /** which side along the depth axis is inside (+1 or -1); doors swing by their handle instead */
  interior?: number;
  /** the family has a shutter material */
  shutters?: boolean;
  /** what the file says: true = drawn open, false = drawn closed, undefined = unknown */
  fileOpen?: boolean;
}

const vec = (a: V3) => new THREE.Vector3(a[0], a[1], a[2]);

/**
 * Sorts a door, window, curtain or cabinet into frame, leaf or sash, glass, shutter and hardware,
 * and works out how its moving parts open. Works on the saved geometry alone: the reader gives no
 * part names, so this goes by shape (a 6 mm sheet is glass, a full-size thin slab is the leaf...).
 */
export function analyze(g: THREE.BufferGeometry, o: AnalyzeOpts): Analysis {
  const { triPiece, count } = splitPieces(g);
  const P = pieceInfos(g, triPiece, count);
  const nTri = triPiece.length;
  const triRole: Role[] = new Array(nTri).fill('body');
  const motions: Motion[] = [];
  const up = o.up;
  // width = the longer horizontal axis of the whole element, depth = the other
  const all = { min: [Infinity, Infinity, Infinity] as V3, max: [-Infinity, -Infinity, -Infinity] as V3 };
  for (const p of P) for (let a = 0; a < 3; a++) { all.min[a] = Math.min(all.min[a], p.min[a]); all.max[a] = Math.max(all.max[a], p.max[a]); }
  const S = [0, 1, 2].map((a) => all.max[a] - all.min[a]) as V3;
  const C = [0, 1, 2].map((a) => (all.max[a] + all.min[a]) / 2) as V3;
  const hz = [0, 1, 2].filter((a) => a !== up);
  const wAx = S[hz[0]] >= S[hz[1]] ? hz[0] : hz[1];
  const dAx = wAx === hz[0] ? hz[1] : hz[0];
  const m = (metres: number) => metres / o.unit;
  const W = S[wAx], H = S[up];
  const set = (p: PieceInfo, r: Role) => { for (const t of p.tris) triRole[t] = r; };
  const thinOf = (p: PieceInfo) => Math.min(p.size[0], p.size[1], p.size[2]);
  const faceArea = (p: PieceInfo) => { const s = [...p.size].sort((a, b) => b - a); return s[0] * s[1]; };
  const inside = (p: PieceInfo, q: PieceInfo, padD: number) =>
    [0, 1, 2].every((a) => { const pad = a === dAx ? padD : m(0.01); return p.c[a] >= q.min[a] - pad && p.c[a] <= q.max[a] + pad; });

  const isGlass = (p: PieceInfo) => thinOf(p) <= m(0.014) && faceArea(p) > m(0.12) * m(0.12);
  const isHardware = (p: PieceInfo) => Math.max(...p.size) < Math.min(m(0.3), 0.4 * Math.min(W, H)) && thinOf(p) > m(0.004);
  const isOuter = (p: PieceInfo) => p.size[wAx] >= 0.95 * W && p.size[up] >= 0.95 * H;

  if (o.kind === 'door' || o.kind === 'window') {
    for (const p of P) {
      if (isGlass(p)) set(p, 'glass');
      else if (isHardware(p)) set(p, 'hardware');
      else if (isOuter(p)) set(p, 'frame');
    }
  }
  if (o.kind === 'door' && /bi-?fold|folding|fold/i.test(o.family ?? '')) {
    const ms = bifold(g, P, triRole, up, wAx, dAx, all, H, m);
    if (ms) { motions.push(...ms); return { triRole, motions }; }
  }
  if (o.kind === 'door') {
    let leaves = P.filter((p) => triRole[p.tris[0]] === 'body' && p.size[dAx] <= m(0.085) && p.size[up] >= 0.6 * H && p.size[wAx] >= 0.25 * W);
    // a door drawn as one slab, with no frame: the slab is the leaf
    if (!leaves.length) leaves = P.filter((p) => triRole[p.tris[0]] === 'frame' && p.size[dAx] <= m(0.085)).slice(0, 1).filter(() => P.filter((q) => triRole[q.tris[0]] === 'frame').length === 1);
    for (const leaf of leaves) set(leaf, 'panel');
    if (o.fileOpen !== true) for (const leaf of leaves) {
      const members = P.filter((p) => p === leaf || (triRole[p.tris[0]] !== 'frame' && !leaves.includes(p) && inside(p, leaf, m(0.09))));
      const hw = members.filter((p) => triRole[p.tris[0]] === 'hardware');
      const hwW = hw.length ? hw.reduce((s, p) => s + p.c[wAx], 0) / hw.length : NaN;
      // hinge on the edge away from the handle; with no handle, on the edge nearer the frame's side
      let hingeAtMin = Number.isFinite(hwW) ? hwW > leaf.c[wAx] : leaf.c[wAx] < C[wAx] + 1e-9;
      if (leaves.length === 2 && !Number.isFinite(hwW)) hingeAtMin = leaf.c[wAx] < C[wAx];
      const hwD = hw.length ? hw.reduce((s, p) => s + p.c[dAx], 0) / hw.length : NaN;
      const side = Number.isFinite(hwD) && Math.abs(hwD - leaf.c[dAx]) > m(0.002) ? Math.sign(hwD - leaf.c[dAx]) : (o.interior ?? -1);
      const pivot: V3 = [...leaf.c] as V3;
      pivot[wAx] = hingeAtMin ? leaf.min[wAx] : leaf.max[wAx];
      pivot[dAx] = side > 0 ? leaf.max[dAx] : leaf.min[dAx];
      const alt: V3 = [...pivot] as V3; alt[wAx] = hingeAtMin ? leaf.max[wAx] : leaf.min[wAx];
      const axis: V3 = [0, 0, 0]; axis[up] = 1;
      const angle = swingSign(leaf.c, pivot, axis, dAx, side) * (Math.PI / 2);
      motions.push({ kind: 'swing', pivot, alt, axis, amount: angle, tris: members.flatMap((p) => p.tris), label: 'leaf' });
    }
  }
  if (o.kind === 'window') {
    const glass = P.filter((p) => triRole[p.tris[0]] === 'glass');
    const planes = [...new Set(glass.map((p) => Math.round(p.c[dAx] / m(0.01))))].map((k) => k * m(0.01));
    const inPlane = (p: PieceInfo) => planes.some((d) => Math.abs(p.c[dAx] - d) <= m(0.03));
    // sashes: thin frames around the glass, in the glass's plane
    const sashes = P.filter((p) => triRole[p.tris[0]] === 'body' && p.size[up] >= 0.5 * H && p.size[dAx] <= m(0.09) && inPlane(p) && glass.some((gl) => inside(gl, p, m(0.03))));
    for (const s of sashes) set(s, 'frame');
    if (o.shutters) for (const p of P) if (triRole[p.tris[0]] === 'body' && !inPlane(p)) set(p, 'shutter');
    for (const p of P) if (triRole[p.tris[0]] === 'body') set(p, sashes.length ? 'frame' : 'body');
    const interior = o.interior ?? -1;
    if (o.fileOpen !== true) {
      const depths = sashes.map((s) => s.c[dAx]);
      const sliding = sashes.length === 2 && Math.abs(depths[0] - depths[1]) > m(0.015);
      const tilt = /tilt|kipp|hopper/i.test(o.family ?? '');
      const axisUp: V3 = [0, 0, 0]; axisUp[up] = 1;
      sashes.forEach((s, i) => {
        const members = P.filter((p) => p === s || (!sashes.includes(p) && triRole[p.tris[0]] !== 'shutter' && !isOuter(p) && inside(p, s, m(0.03))));
        const tris = members.flatMap((p) => p.tris);
        if (sliding) {
          const other = sashes[1 - i];
          const dir: V3 = [0, 0, 0]; dir[wAx] = Math.sign(other.c[wAx] - s.c[wAx]) || 1;
          motions.push({ kind: 'slide', pivot: [...s.c] as V3, axis: dir, amount: s.size[wAx] * 0.92, tris, label: 'sash' });
        } else if (tilt) {
          const pivot: V3 = [...s.c] as V3; pivot[up] = s.min[up]; pivot[dAx] = interior > 0 ? s.max[dAx] : s.min[dAx];
          const axis: V3 = [0, 0, 0]; axis[wAx] = 1;
          // the top leans in
          const top = [...s.c] as V3; top[up] = s.max[up];
          const sgn = rotatedSide(top, pivot, axis, dAx, 0.2) === Math.sign(interior) ? 1 : -1;
          motions.push({ kind: 'tilt', pivot, axis, amount: sgn * 0.2, tris, label: 'sash' });
        } else {
          const hingeAtMin = sashes.length === 2 ? s.c[wAx] < C[wAx] : true;
          const pivot: V3 = [...s.c] as V3; pivot[wAx] = hingeAtMin ? s.min[wAx] : s.max[wAx]; pivot[dAx] = interior > 0 ? s.max[dAx] : s.min[dAx];
          const alt: V3 = [...pivot] as V3; alt[wAx] = hingeAtMin ? s.max[wAx] : s.min[wAx];
          motions.push({ kind: 'swing', pivot, alt, axis: axisUp, amount: swingSign(s.c, pivot, axisUp, dAx, interior) * (Math.PI * 0.47), tris, label: 'sash' });
        }
      });
      const sh = P.filter((p) => triRole[p.tris[0]] === 'shutter');
      if (sh.length) {
        const min: V3 = [Infinity, Infinity, Infinity], max: V3 = [-Infinity, -Infinity, -Infinity];
        for (const p of sh) for (let a = 0; a < 3; a++) { min[a] = Math.min(min[a], p.min[a]); max[a] = Math.max(max[a], p.max[a]); }
        const c: V3 = [0, 1, 2].map((a) => (min[a] + max[a]) / 2) as V3;
        const pivot: V3 = [...c] as V3; pivot[wAx] = min[wAx]; pivot[dAx] = -interior > 0 ? max[dAx] : min[dAx];
        const alt: V3 = [...pivot] as V3; alt[wAx] = max[wAx];
        motions.push({ kind: 'swing', pivot, alt, axis: axisUp, amount: swingSign(c, pivot, axisUp, dAx, -interior) * (Math.PI * 0.55), tris: sh.flatMap((p) => p.tris), label: 'shutter' });
      }
    }
  }
  if (o.kind === 'curtain') {
    for (const p of P) set(p, 'fabric');
    // drawn open or closed, a curtain wider than a hand gathers to its side
    if (S[wAx] * o.unit >= 0.6) {
      const pivot: V3 = [...C] as V3; pivot[wAx] = all.min[wAx];
      const axis: V3 = [0, 0, 0]; axis[wAx] = 1;
      motions.push({ kind: 'gather', pivot, axis, amount: 0.22, tris: P.flatMap((p) => p.tris), label: 'curtain' });
    }
  }
  if (o.kind === 'lift') {
    for (const p of P) { if (isGlass(p)) set(p, 'glass'); else if (isHardware(p)) set(p, 'hardware'); else set(p, 'frame'); }
    if (o.fileOpen !== true) {
      // the front: the biggest thin slab on one depth face
      const fronts = P.filter((p) => p.size[dAx] <= m(0.05) && p.size[up] >= 0.5 * H && (Math.abs(p.max[dAx] - all.max[dAx]) < m(0.03) || Math.abs(p.min[dAx] - all.min[dAx]) < m(0.03)))
        .sort((a, b) => faceArea(b) - faceArea(a));
      const f = fronts[0];
      if (f) {
        const hw = P.filter((p) => triRole[p.tris[0]] === 'hardware');
        const out = hw.length ? (Math.sign(hw[0].c[dAx] - f.c[dAx]) || 1) : Math.abs(f.max[dAx] - all.max[dAx]) < Math.abs(f.min[dAx] - all.min[dAx]) ? 1 : -1;
        const members = P.filter((p) => p === f || (!isOuter(p) && inside(p, f, m(0.06)) && p.size[up] < 0.98 * H));
        const pivot: V3 = [...f.c] as V3; pivot[up] = f.max[up]; pivot[dAx] = out > 0 ? f.max[dAx] : f.min[dAx];
        const axis: V3 = [0, 0, 0]; axis[wAx] = 1;
        const bottom = [...f.c] as V3; bottom[up] = f.min[up];
        const sgn = rotatedSide(bottom, pivot, axis, dAx, 1.2) === out ? 1 : -1;
        motions.push({ kind: 'tilt', pivot, axis, amount: sgn * 1.35, tris: members.flatMap((p) => p.tris), label: 'front' });
      }
    }
  }
  return { triRole, motions };
}

/** +1 or -1: the rotation sign that brings the point to `side` along the depth axis */
function swingSign(c: V3, pivot: V3, axis: V3, dAx: number, side: number) {
  return rotatedSide(c, pivot, axis, dAx, Math.PI / 2) === Math.sign(side || -1) ? 1 : -1;
}
function rotatedSide(p: V3, pivot: V3, axis: V3, dAx: number, angle: number) {
  const v = vec(p).sub(vec(pivot)).applyAxisAngle(vec(axis), angle);
  return Math.sign(v.getComponent(dAx)) || 1;
}

/**
 * A bifold door drawn folded open: each pair of leaves is turned flat into the doorway to make
 * the closed state, and opens by the first leaf turning on the jamb while the second folds back on it.
 */
function bifold(g: THREE.BufferGeometry, P: PieceInfo[], triRole: Role[], up: number, wAx: number, dAx: number,
  all: { min: V3; max: V3 }, H: number, m: (x: number) => number): Motion[] | null {
  const leaves = P.filter((p) => triRole[p.tris[0]] === 'body' && p.size[up] >= 0.6 * H);
  if (leaves.length < 2 || leaves.length % 2) return null;
  const pos = g.getAttribute('position'), idx = g.index;
  const axis: V3 = [0, 0, 0]; axis[up] = 1;
  const A = vec(axis);
  // each leaf in plan: centre line from end to end, from the narrowest rectangle around it
  const plan = (p: PieceInfo) => {
    const pts: [number, number][] = [];
    for (const t of p.tris) for (let k = 0; k < 3; k++) { const i = idx ? idx.getX(t * 3 + k) : t * 3 + k; pts.push([pos.getComponent(i, wAx), pos.getComponent(i, dAx)]); }
    let best = { w: Infinity, a: 0, lo: 0, hi: 0, mlo: 0, mhi: 0 };
    for (let d = 0; d < 180; d += 0.5) {
      const a = (d * Math.PI) / 180, ux = Math.cos(a), uy = Math.sin(a);
      let lo = Infinity, hi = -Infinity, mlo = Infinity, mhi = -Infinity;
      for (const [x, y] of pts) { const s = x * ux + y * uy, n = -x * uy + y * ux; lo = Math.min(lo, s); hi = Math.max(hi, s); mlo = Math.min(mlo, n); mhi = Math.max(mhi, n); }
      if (mhi - mlo < best.w) best = { w: mhi - mlo, a, lo, hi, mlo, mhi };
    }
    const ux = Math.cos(best.a), uy = Math.sin(best.a), nm = (best.mlo + best.mhi) / 2;
    const at = (s: number): V3 => { const v: V3 = [...p.c] as V3; v[wAx] = s * ux - nm * uy; v[dAx] = s * uy + nm * ux; return v; };
    return { p, e: [at(best.lo), at(best.hi)] as [V3, V3] };
  };
  const L = leaves.map(plan);
  const dist = (a: V3, b: V3) => Math.hypot(a[wAx] - b[wAx], a[dAx] - b[dAx]);
  const frameD = (all.min[dAx] + all.max[dAx]) / 2;
  const out: Motion[] = [];
  const left = L.filter((l) => l.p.c[wAx] < (all.min[wAx] + all.max[wAx]) / 2), right = L.filter((l) => !left.includes(l));
  for (const [group, jamb, dir] of [[left, all.min[wAx], 1], [right, all.max[wAx], -1]] as const) {
    if (!group.length) continue;
    if (group.length !== 2) return null;
    const J0: V3 = [...all.min] as V3; J0[wAx] = jamb; J0[dAx] = frameD;
    const near = (l: typeof group[number]) => Math.min(dist(l.e[0], J0), dist(l.e[1], J0));
    const [a, b] = [...group].sort((x, y) => near(x) - near(y));
    const hA = dist(a.e[0], J0) < dist(a.e[1], J0) ? 0 : 1;
    const Hp = a.e[hA], Af = a.e[1 - hA];
    const jB = dist(b.e[0], Af) < dist(b.e[1], Af) ? 0 : 1;
    const Jp = b.e[jB], Bf = b.e[1 - jB];
    const w = new THREE.Vector3().setComponent(wAx, dir);
    const ang = (from: V3, to: V3) => {
      const d = vec(to).sub(vec(from)); d.setComponent(up, 0); d.normalize();
      return Math.atan2(new THREE.Vector3().crossVectors(d, w).dot(A), d.dot(w));
    };
    const alpha = ang(Hp, Af), gamma = ang(Jp, Bf), beta = gamma - alpha;
    // the closed joint: where the second leaf's hinge comes to when the first is flat
    const Jc = vec(Jp).sub(vec(Hp)).applyAxisAngle(A, alpha).add(vec(Hp));
    const members = (l: typeof a) => P.filter((p) => p === l.p || (triRole[p.tris[0]] === 'hardware' && [0, 1, 2].every((k) => p.c[k] >= l.p.min[k] - m(0.03) && p.c[k] <= l.p.max[k] + m(0.03)))).flatMap((p) => p.tris);
    const ia = out.length;
    out.push({ kind: 'swing', pivot: Hp, axis, amount: -alpha, tris: members(a), label: 'leaf', pre: [{ pivot: Hp, axis, angle: alpha }], startOpen: true });
    out.push({ kind: 'swing', pivot: [Jc.x, Jc.y, Jc.z], axis, amount: -beta, tris: members(b), label: 'leaf', pre: [{ pivot: Jp, axis, angle: beta }, { pivot: Hp, axis, angle: alpha }], parent: ia, startOpen: true });
  }
  for (const l of L) for (const t of l.p.tris) triRole[t] = 'panel';
  return out.length ? out : null;
}
