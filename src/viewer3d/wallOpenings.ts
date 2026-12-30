/**
 * The Revit converter writes each straight wall as one solid box: the doors and
 * windows hosted in it end up buried inside the wall, with only a sliver of
 * frame showing. Revit itself shows the wall cut around them. This cuts those
 * openings back into box walls, from the size of the doors and windows that
 * sit in each wall, so the first view of a model shows its doors and windows.
 * © 2026 OWLEMAR · Mohamed Atef Emara. All Rights Reserved.
 */
import * as THREE from 'three';

interface Rect { s0: number; s1: number; h0: number; h1: number }

const EPS = 1e-4;

/** a box wall in world space: origin, length / thickness / up axes and sizes */
function boxFrame(pts: THREE.Vector3[], up: THREE.Vector3) {
  // unique corners
  const uniq: THREE.Vector3[] = [];
  for (const p of pts) if (!uniq.some((q) => q.distanceToSquared(p) < 1e-8)) { uniq.push(p.clone()); if (uniq.length > 8) return null; }
  if (uniq.length !== 8) return null;
  const hs = uniq.map((p) => p.dot(up));
  const hMin = Math.min(...hs), hMax = Math.max(...hs);
  if (hMax - hMin < 1e-3) return null;
  const low = uniq.filter((p, i) => Math.abs(hs[i] - hMin) < 1e-4 * (1 + Math.abs(hMin)) + 1e-5);
  const high = uniq.filter((p, i) => Math.abs(hs[i] - hMax) < 1e-4 * (1 + Math.abs(hMax)) + 1e-5);
  if (low.length !== 4 || high.length !== 4) return null;
  // footprint rectangle from the low corners
  const flat = low.map((p) => p.clone().addScaledVector(up, -p.dot(up)));
  const o = flat[0];
  const others = flat.slice(1).map((p) => p.clone().sub(o)).sort((a, b) => a.lengthSq() - b.lengthSq());
  const e1 = others[0], e2 = others[1], diag = others[2];
  if (Math.abs(e1.dot(e2)) > 1e-3 * e1.length() * e2.length()) return null;
  if (diag.distanceTo(e1.clone().add(e2)) > 1e-3 * (1 + diag.length())) return null;
  // the top corners must sit straight above the bottom ones (no slanted walls)
  for (const p of high) {
    const f = p.clone().addScaledVector(up, -p.dot(up));
    if (!flat.some((q) => q.distanceToSquared(f) < 1e-6)) return null;
  }
  const len = e2.length(), thick = e1.length();
  const a = e2.clone().normalize(), t = e1.clone().normalize();
  const origin = o.clone().addScaledVector(up, hMin);
  return { origin, a, t, up: up.clone(), L: len, T: thick, H: hMax - hMin };
}

function worldPoints(m: THREE.Mesh): THREE.Vector3[] {
  const pos = m.geometry.getAttribute('position');
  const out: THREE.Vector3[] = [];
  for (let i = 0; i < pos.count; i++) out.push(new THREE.Vector3().fromBufferAttribute(pos, i).applyMatrix4(m.matrixWorld));
  return out;
}

/** merge overlapping rectangles into their bounds until none overlap */
function mergeRects(rs: Rect[]): Rect[] {
  const out = rs.slice();
  let changed = true;
  while (changed) {
    changed = false;
    outer: for (let i = 0; i < out.length; i++) for (let j = i + 1; j < out.length; j++) {
      const A = out[i], B = out[j];
      if (A.s0 < B.s1 - EPS && B.s0 < A.s1 - EPS && A.h0 < B.h1 - EPS && B.h0 < A.h1 - EPS) {
        out[i] = { s0: Math.min(A.s0, B.s0), s1: Math.max(A.s1, B.s1), h0: Math.min(A.h0, B.h0), h1: Math.max(A.h1, B.h1) };
        out.splice(j, 1); changed = true; break outer;
      }
    }
  }
  return out;
}

/**
 * Wall geometry with rectangular openings, in the wall frame: s along the
 * length [0,L], w across the thickness [0,T], h up [0,H].
 */
export function wallWithOpenings(L: number, T: number, H: number, holes: Rect[]): { pos: number[]; nor: number[] } {
  const pos: number[] = [], nor: number[] = [];
  // quad from 4 frame points (s,w,h) with an outward normal (in frame axes)
  const quad = (p: number[][], n: number[]) => {
    const [A, B, C, D] = p;
    const u = [B[0] - A[0], B[1] - A[1], B[2] - A[2]], v = [C[0] - A[0], C[1] - A[1], C[2] - A[2]];
    const c = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const flip = c[0] * n[0] + c[1] * n[1] + c[2] * n[2] < 0;
    const tris = flip ? [A, C, B, A, D, C] : [A, B, C, A, C, D];
    for (const q of tris) { pos.push(q[0], q[1], q[2]); nor.push(n[0], n[1], n[2]); }
  };
  const inHole = (s: number, h: number) => holes.some((r) => s > r.s0 + EPS && s < r.s1 - EPS && h > r.h0 + EPS && h < r.h1 - EPS);
  // faces: front (w=0) and back (w=T) as a grid that skips the holes
  const ss = [...new Set([0, L, ...holes.flatMap((r) => [r.s0, r.s1])])].sort((x, y) => x - y);
  const hh = [...new Set([0, H, ...holes.flatMap((r) => [r.h0, r.h1])])].sort((x, y) => x - y);
  for (let i = 0; i + 1 < ss.length; i++) for (let k = 0; k + 1 < hh.length; k++) {
    const s0 = ss[i], s1 = ss[i + 1], h0 = hh[k], h1 = hh[k + 1];
    if (s1 - s0 < EPS || h1 - h0 < EPS || inHole((s0 + s1) / 2, (h0 + h1) / 2)) continue;
    quad([[s0, 0, h0], [s1, 0, h0], [s1, 0, h1], [s0, 0, h1]], [0, -1, 0]);
    quad([[s0, T, h0], [s1, T, h0], [s1, T, h1], [s0, T, h1]], [0, 1, 0]);
  }
  // every other face is split on the same breaks, so no edge ends half way along
  // another (the outline builder needs matching edges)
  const spans = (br: number[], a: number, b: number) => { const o: [number, number][] = []; for (let k = 0; k + 1 < br.length; k++) if (br[k] >= a - EPS && br[k + 1] <= b + EPS && br[k + 1] - br[k] > EPS) o.push([br[k], br[k + 1]]); return o; };
  for (const [h0, h1] of spans(hh, 0, H)) {
    quad([[0, 0, h0], [0, T, h0], [0, T, h1], [0, 0, h1]], [-1, 0, 0]);
    quad([[L, 0, h0], [L, T, h0], [L, T, h1], [L, 0, h1]], [1, 0, 0]);
  }
  for (const [s0, s1] of spans(ss, 0, L)) {
    const m = (s0 + s1) / 2;
    if (!holes.some((r) => r.h1 >= H - EPS && m > r.s0 && m < r.s1)) quad([[s0, 0, H], [s1, 0, H], [s1, T, H], [s0, T, H]], [0, 0, 1]);
    if (!holes.some((r) => r.h0 <= EPS && m > r.s0 && m < r.s1)) quad([[s0, 0, 0], [s1, 0, 0], [s1, T, 0], [s0, T, 0]], [0, 0, -1]);
  }
  // reveals inside each opening, facing into it
  for (const r of holes) {
    for (const [h0, h1] of spans(hh, r.h0, r.h1)) {
      quad([[r.s0, 0, h0], [r.s0, T, h0], [r.s0, T, h1], [r.s0, 0, h1]], [1, 0, 0]);
      quad([[r.s1, 0, h0], [r.s1, T, h0], [r.s1, T, h1], [r.s1, 0, h1]], [-1, 0, 0]);
    }
    for (const [s0, s1] of spans(ss, r.s0, r.s1)) {
      if (r.h0 > EPS) quad([[s0, 0, r.h0], [s1, 0, r.h0], [s1, T, r.h0], [s0, T, r.h0]], [0, 0, 1]);
      if (r.h1 < H - EPS) quad([[s0, 0, r.h1], [s1, 0, r.h1], [s1, T, r.h1], [s0, T, r.h1]], [0, 0, -1]);
    }
  }
  return { pos, nor };
}

/**
 * Cuts the doors and windows of a Revit model out of the box walls that hold
 * them. Works on world positions (the model must have its matrices updated);
 * the new wall geometry goes back into each wall's own space. Returns how many
 * walls were cut.
 */
export function cutWallOpenings(model: THREE.Object3D, catOf: (m: THREE.Mesh) => string, up = new THREE.Vector3(0, 1, 0)): number {
  model.updateMatrixWorld(true);
  const walls: THREE.Mesh[] = [], hosted: { box: THREE.Vector3[] }[] = [];
  model.traverse((o: any) => {
    if (!o.isMesh) return;
    const c = catOf(o);
    if (c === 'IFCWALL' || c === 'IFCWALLSTANDARDCASE') walls.push(o);
    else if (c === 'IFCDOOR' || c === 'IFCWINDOW') hosted.push({ box: worldPoints(o) });
  });
  if (!walls.length || !hosted.length) return 0;
  let cut = 0;
  for (const w of walls) {
    const g = w.geometry;
    const tris = (g.index ? g.index.count : g.getAttribute('position').count) / 3;
    if (tris > 24) continue;
    const f = boxFrame(worldPoints(w), up);
    if (!f) continue;
    const holes: Rect[] = [];
    for (const d of hosted) {
      let s0 = Infinity, s1 = -Infinity, w0 = Infinity, w1 = -Infinity, h0 = Infinity, h1 = -Infinity;
      for (const p of d.box) {
        const q = p.clone().sub(f.origin);
        const s = q.dot(f.a), ww = q.dot(f.t), h = q.dot(f.up);
        if (s < s0) s0 = s; if (s > s1) s1 = s; if (ww < w0) w0 = ww; if (ww > w1) w1 = ww; if (h < h0) h0 = h; if (h > h1) h1 = h;
      }
      // the door or window must pass through this wall's thickness and lie along it
      const across = Math.min(w1, f.T) - Math.max(w0, 0);
      if (across < Math.min(f.T, 0.02) * 0.6) continue;
      if (w1 - w0 > Math.max(f.T * 6, 1.5)) continue; // lies along the wall, not through it
      const a0 = Math.max(s0, 0), a1 = Math.min(s1, f.L), b0 = Math.max(h0, 0), b1 = Math.min(h1, f.H);
      if (a1 - a0 < 0.05 * (s1 - s0) || a1 - a0 < 1e-3 || b1 - b0 < 1e-3) continue;
      holes.push({ s0: a0, s1: a1, h0: b0 < 1e-3 ? 0 : b0, h1: f.H - b1 < 1e-3 ? f.H : b1 });
    }
    if (!holes.length) continue;
    const merged = mergeRects(holes);
    // a hole as big as the whole wall leaves nothing to draw: keep the wall
    if (merged.some((r) => r.s0 <= EPS && r.s1 >= f.L - EPS && r.h0 <= EPS && r.h1 >= f.H - EPS)) continue;
    const { pos, nor } = wallWithOpenings(f.L, f.T, f.H, merged);
    const inv = new THREE.Matrix4().copy(w.matrixWorld).invert();
    const nm = new THREE.Matrix3().getNormalMatrix(inv);
    const P = new Float32Array(pos.length), N = new Float32Array(nor.length);
    const v = new THREE.Vector3(), n = new THREE.Vector3();
    for (let i = 0; i < pos.length; i += 3) {
      v.copy(f.origin).addScaledVector(f.a, pos[i]).addScaledVector(f.t, pos[i + 1]).addScaledVector(f.up, pos[i + 2]).applyMatrix4(inv);
      n.set(0, 0, 0).addScaledVector(f.a, nor[i]).addScaledVector(f.t, nor[i + 1]).addScaledVector(f.up, nor[i + 2]).applyMatrix3(nm).normalize();
      P[i] = v.x; P[i + 1] = v.y; P[i + 2] = v.z; N[i] = n.x; N[i + 1] = n.y; N[i + 2] = n.z;
    }
    // the frame (length, thickness, up) can be left-handed: turn every triangle so it runs
    // counter-clockwise seen from where its normal points, the way the renderer expects
    const e1 = new THREE.Vector3(), e2 = new THREE.Vector3(), fn = new THREE.Vector3(), nn = new THREE.Vector3();
    for (let i = 0; i < P.length; i += 9) {
      e1.set(P[i + 3] - P[i], P[i + 4] - P[i + 1], P[i + 5] - P[i + 2]);
      e2.set(P[i + 6] - P[i], P[i + 7] - P[i + 1], P[i + 8] - P[i + 2]);
      fn.crossVectors(e1, e2);
      nn.set(N[i], N[i + 1], N[i + 2]);
      if (fn.dot(nn) < 0) for (let k = 0; k < 3; k++) { const t = P[i + 3 + k]; P[i + 3 + k] = P[i + 6 + k]; P[i + 6 + k] = t; }
    }
    const ng = new THREE.BufferGeometry();
    ng.setAttribute('position', new THREE.BufferAttribute(P, 3));
    ng.setAttribute('normal', new THREE.BufferAttribute(N, 3));
    ng.computeBoundingBox(); ng.computeBoundingSphere();
    w.geometry = ng;
    cut++;
  }
  return cut;
}
