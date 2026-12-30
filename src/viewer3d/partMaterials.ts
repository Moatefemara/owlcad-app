/**
 * Part-by-part materials for objects whose family colours the reader does not give (Revit
 * DirectShapes, and families saved as one mesh): kitchen units, vanities, sanitary ware,
 * lights, sofas and beds, wardrobes, TVs, appliances. The saved mesh comes as separate pieces;
 * each piece is sorted by its shape (a 40 mm slab on top is the worktop, small pieces on one
 * face are handles, thin panels on that face are the fronts...) and takes the matching material
 * of the model's own list. Every such part is marked as suggested, never as the family's.
 */
import * as THREE from 'three';
import { splitPieces, type Role, type Motion } from './pieces';
import type { BimElement } from './bimIndex';
import type { FileMat, PartFinish } from './rvtFinish';

export type FurnishKind = 'kitchenBase' | 'kitchenUpper' | 'worktop' | 'vanity' | 'sanitary' | 'mirror' | 'light' | 'soft' | 'bed' | 'tall' | 'tv' | 'appliance' | 'table';

/** what kind of object it is, from its mark, comments, category and size (metres) */
export function furnishKind(e: BimElement, size: [number, number, number] | null): FurnishKind | null {
  const mark = (e.mark ?? '').toUpperCase();
  const w = `${e.comments ?? ''} ${e.family} ${e.type}`.toLowerCase();
  const cat = e.category;
  if (cat === 'Plumbing Fixtures' || /^BF/.test(mark)) return 'sanitary';
  if (/^KH/.test(mark) || /extractor|cooker hood|range hood/.test(w)) return 'appliance';
  if (/^KT/.test(mark) || /worktop|countertop/.test(w) && !/base|cabinet/.test(w)) return 'worktop';
  if (/^KU/.test(mark) || /upper|wall cabinet|wall unit/.test(w) && cat === 'Casework') return 'kitchenUpper';
  if (/^KB/.test(mark) || /base unit|sink base|base cabinet/.test(w)) return 'kitchenBase';
  if (/^BV/.test(mark) || /vanity/.test(w)) return 'vanity';
  if (/mirror/.test(w)) return 'mirror';
  if (/\btv\b|television|screen/.test(w)) return 'tv';
  if (/fridge|refrigerator|oven|washing machine|washer|dishwasher|freezer|appliance/.test(w)) return 'appliance';
  if (cat === 'Plumbing Fixtures' || /^BF/.test(mark) || /toilet|\bwc\b|basin|sink|shower|bidet/.test(w)) return 'sanitary';
  if (cat === 'Lighting Fixtures' || /\blamp\b|luminaire|downlight|pendant light|light fixture/.test(w)) return 'light';
  if (cat === 'Casework') return size && size[2] > 1.4 ? 'tall' : 'kitchenBase';
  // only furniture is judged by its size: a generic model may be a stair, a fascia or a backsplash
  if (cat === 'Furniture' || cat === 'Furniture Systems') {
    if (!size) return null;
    const [a, b, h] = size;
    const L = Math.max(a, b), S = Math.min(a, b);
    if (S < 0.07 && L > 0.6 && h > 0.35 && h < 1.3) return 'tv';
    if (h > 1.55 && S > 0.45 && L < 1.0) return 'appliance';
    if (h > 1.55) return 'tall';
    if (L >= 1.85 && S >= 1.3 && h < 1.2) return 'bed';
    if (h < 1.15 && L > 0.5 && S > 0.45) return /table|desk/.test(w) ? 'table' : 'soft';
    return null;
  }
  return null;
}

type V3 = [number, number, number];
interface P { tris: number[]; min: V3; max: V3; size: V3; c: V3; vol: number }

function pieces(g: THREE.BufferGeometry): P[] {
  const { triPiece, count } = splitPieces(g);
  const pos = g.getAttribute('position'), idx = g.index;
  const out: P[] = Array.from({ length: count }, () => ({ tris: [], min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity], size: [0, 0, 0], c: [0, 0, 0], vol: 0 }));
  for (let t = 0; t < triPiece.length; t++) {
    const p = out[triPiece[t]];
    p.tris.push(t);
    for (let k = 0; k < 3; k++) {
      const i = idx ? idx.getX(t * 3 + k) : t * 3 + k;
      const v = [pos.getX(i), pos.getY(i), pos.getZ(i)];
      for (let a = 0; a < 3; a++) { if (v[a] < p.min[a]) p.min[a] = v[a]; if (v[a] > p.max[a]) p.max[a] = v[a]; }
    }
  }
  for (const p of out) { for (let a = 0; a < 3; a++) { p.size[a] = p.max[a] - p.min[a]; p.c[a] = (p.min[a] + p.max[a]) / 2; } p.vol = p.size[0] * p.size[1] * p.size[2]; }
  return out;
}

/**
 * The role of each triangle. up = the geometry axis that points up, unit = metres per geometry
 * unit. Roles used: body, front, top, hardware, fabric, glass.
 */
export function classifyParts(g: THREE.BufferGeometry, up: number, unit: number, kind: FurnishKind): Role[] | null {
  const ps = pieces(g);
  const nTri = (g.index ? g.index.count : g.getAttribute('position').count) / 3;
  const role: Role[] = new Array(nTri).fill('body');
  if (ps.length < 2 && kind !== 'worktop') return null;
  g.computeBoundingBox();
  const E = g.boundingBox!;
  const emin: V3 = [E.min.x, E.min.y, E.min.z], emax: V3 = [E.max.x, E.max.y, E.max.z];
  const esz: V3 = [emax[0] - emin[0], emax[1] - emin[1], emax[2] - emin[2]];
  const hz = [0, 1, 2].filter((a) => a !== up);
  const m = (x: number) => x * unit;
  const set = (p: P, r: Role) => { for (const t of p.tris) role[t] = r; };
  const big = Math.max(esz[0], esz[1], esz[2]);
  // a knob or a short pull, or a bar handle: thin both ways and no longer than a hand span
  const isSmall = (p: P) => {
    const sz = [...p.size].sort((a, b) => a - b);
    const knob = m(sz[2]) < Math.min(0.22, m(big) * 0.3) && p.vol < (esz[0] * esz[1] * esz[2]) * 0.01;
    const bar = m(sz[1]) <= 0.035 && m(sz[2]) <= 0.32 && m(sz[2]) < 0.6 * m(big);
    return knob || bar;
  };
  const thinAxis = (p: P) => { let a = 0; for (let k = 1; k < 3; k++) if (p.size[k] < p.size[a]) a = k; return a; };
  const flatTop = (p: P, maxT: number) => m(p.size[up]) <= maxT && p.size[hz[0]] * p.size[hz[1]] >= 0.25 * esz[hz[0]] * esz[hz[1]];

  if (kind === 'worktop') { for (const p of ps) set(p, 'top'); return role; }
  if (kind === 'mirror' || kind === 'tv') {
    // the largest thin sheet is the mirror or the screen, the rest its frame
    const sheet = ps.filter((p) => m(p.size[thinAxis(p)]) < 0.06).sort((a, b) => b.vol / Math.max(1e-12, b.size[thinAxis(b)]) - a.vol / Math.max(1e-12, a.size[thinAxis(a)]))[0];
    if (sheet) set(sheet, 'glass');
    for (const p of ps) if (p !== sheet && isSmall(p)) set(p, 'hardware');
    return role;
  }
  if (kind === 'light') {
    // the lowest flat piece facing down is the diffuser
    const low = [...ps].sort((a, b) => a.min[up] - b.min[up]).find((p) => m(p.size[up]) < 0.05 && p.size[hz[0]] * p.size[hz[1]] > 0.15 * esz[hz[0]] * esz[hz[1]]);
    if (low) set(low, 'glass');
    return role;
  }
  // handles: small pieces; the face they sit on is the front
  const handles = ps.filter(isSmall);
  let frontAx = -1, frontSide = 0;
  if (handles.length) {
    const votes = new Map<string, number>();
    // each handle votes for the face it is nearest to (a handle near a corner is still on one face)
    for (const h of handles) {
      let best: [number, number, number] | null = null;
      for (const a of hz) {
        const dLo = h.c[a] - emin[a], dHi = emax[a] - h.c[a];
        const near = Math.min(dLo, dHi);
        if (m(near) < 0.12 && (!best || near < best[0])) best = [near, a, dHi < dLo ? 1 : -1];
      }
      if (best) { const k = `${best[1]}:${best[2]}`; votes.set(k, (votes.get(k) ?? 0) + 1); }
    }
    const best = [...votes].sort((x, y) => y[1] - x[1])[0];
    if (best) { const [a, s] = best[0].split(':'); frontAx = +a; frontSide = +s; }
  }
  for (const h of handles) set(h, 'hardware');
  if (kind === 'kitchenBase' || kind === 'kitchenUpper' || kind === 'vanity' || kind === 'tall') {
    for (const p of ps) {
      if (handles.includes(p)) continue;
      const ta = thinAxis(p);
      if ((kind === 'kitchenBase' || kind === 'vanity') && ta === up && flatTop(p, 0.07) && emax[up] - p.max[up] < 0.02 * esz[up] + 0.01 / unit) { set(p, 'top'); continue; }
      // a thin upright panel on the handle face (or, with no handles, on either long face) is a front
      if (ta !== up && m(p.size[ta]) <= 0.04 && m(p.size[up]) >= 0.08) {
        const onFace = frontAx >= 0 ? ta === frontAx && (frontSide > 0 ? emax[ta] - p.max[ta] : p.min[ta] - emin[ta]) < 0.03 / unit + 0.02 * esz[ta] : false;
        if (onFace) set(p, 'front');
      }
    }
    // KU08-style glazed doors: a 4-8 mm sheet in a front is glass
    for (const p of ps) { const ta = thinAxis(p); if (role[p.tris[0]] !== 'hardware' && m(p.size[ta]) <= 0.009 && m(p.size[up]) > 0.15) set(p, 'glass'); }
    return role;
  }
  if (kind === 'sanitary') {
    // the seat: a thin flat piece in the upper half; small pieces are taps and controls
    for (const p of ps) {
      if (handles.includes(p)) continue;
      if (thinAxis(p) === up && m(p.size[up]) <= 0.06 && p.size[hz[0]] * p.size[hz[1]] > 0.08 * esz[hz[0]] * esz[hz[1]] && p.c[up] > emin[up] + esz[up] * 0.35) set(p, 'top');
    }
    return role;
  }
  if (kind === 'soft' || kind === 'bed' || kind === 'table') {
    // cushions, mattress and bedding are the big pieces; legs are small pieces near the floor
    const vols = ps.map((p) => p.vol).sort((a, b) => b - a);
    const cut = vols[Math.min(vols.length - 1, 2)] * 0.25;
    for (const p of ps) {
      if (handles.includes(p) || (m(p.min[up] - emin[up]) < 0.05 && m(Math.max(p.size[hz[0]], p.size[hz[1]])) < 0.12)) { set(p, 'hardware'); continue; }
      if (kind === 'table') { if (thinAxis(p) === up && flatTop(p, 0.08)) set(p, 'top'); continue; }
      if (p.vol >= cut) set(p, 'fabric');
    }
    return role;
  }
  if (kind === 'appliance') return role;
  return role;
}

function find(mats: FileMat[], ...res: RegExp[]) { for (const re of res) { const x = mats.find((m) => re.test(m.name)); if (x) return x; } return undefined; }
const sug = (m: FileMat | undefined): PartFinish | undefined => (m ? { name: m.name, hex: m.hex, opacity: m.opacity, source: 'suggested' } : undefined);

/** the model's own materials for each part of that kind of object */
export function partFinishes(kind: FurnishKind, mats: FileMat[], e: BimElement): Partial<Record<Role, PartFinish>> {
  const w = `${e.comments ?? ''}`.toLowerCase();
  const R: Partial<Record<Role, PartFinish | undefined>> = {};
  const metal = () => find(mats, /satin handle/i, /brushed metal/i, /stainless|chrome/i, /aluminium|aluminum/i, /hardware/i);
  switch (kind) {
    case 'kitchenBase': case 'kitchenUpper':
      R.body = sug(find(mats, /kitchen.*carcass/i, /carcass/i, /light oak|oak/i, /timber|wood/i));
      R.front = sug(find(mats, /kitchen.*front/i, /front/i, /laminate/i));
      R.top = sug(find(mats, /kitchen.*worktop|stone worktop/i, /worktop|countertop/i, /stone|granite|marble/i));
      R.hardware = sug(metal());
      R.glass = sug(find(mats, /glass/i));
      break;
    case 'worktop': R.top = sug(find(mats, /light stone worktop/i, /worktop|countertop/i, /stone|granite|marble/i)); break;
    case 'vanity':
      R.body = sug(find(mats, /vanity oak/i, /vanity/i, /oak|timber/i));
      R.front = sug(find(mats, /vanity.*(white|front)/i, /front/i));
      R.top = sug(find(mats, /vitreous|porcelain/i, /worktop/i));
      R.hardware = sug(find(mats, /polished chrome/i, /chrome/i, /brushed metal/i, /stainless/i));
      break;
    case 'sanitary':
      R.body = sug(find(mats, /vitreous/i, /white porcelain/i, /porcelain|ceramic/i));
      R.top = sug(find(mats, /white seat/i, /seat/i, /vitreous|porcelain/i));
      R.hardware = sug(find(mats, /polished chrome/i, /chrome/i, /stainless|brushed/i));
      break;
    case 'mirror':
      R.glass = sug(find(mats, /bath.*mirror/i, /mirror/i));
      R.body = sug(find(mats, /polished chrome/i, /aluminium|aluminum/i, /brushed metal/i));
      R.hardware = R.body;
      break;
    case 'tv':
      R.glass = sug(find(mats, /television|tv|screen/i, /dark glass/i));
      R.body = sug(find(mats, /appliance dark/i, /dark glass|black/i, /brushed metal/i));
      break;
    case 'appliance': R.body = sug(/^KH/i.test(e.mark ?? '') || /extractor|hood/i.test(w) ? find(mats, /extractor/i, /brushed metal/i, /appliance/i) : find(mats, /appliance/i, /brushed metal/i, /stainless/i)); break;
    case 'light':
      R.body = sug(/pendant/.test(w) ? find(mats, /pendant/i, /brushed metal/i) : find(mats, /light trim|recessed light trim/i, /trim/i, /aluminium|aluminum/i, /brushed metal/i));
      R.glass = sug(find(mats, /led.*diffuser/i, /diffuser/i));
      break;
    case 'soft':
      R.fabric = sug(find(mats, /upholstery/i, /fabric|textile/i, /leather/i));
      R.body = sug(find(mats, /timber|wood|oak/i));
      R.hardware = sug(metal());
      break;
    case 'bed':
      R.fabric = sug(find(mats, /^(?!.*screed).*bedding/i, /upholstery/i, /fabric|textile/i));
      R.body = sug(find(mats, /timber|wood|oak/i));
      R.hardware = sug(metal());
      break;
    case 'table':
      R.top = sug(find(mats, /timber|wood|oak/i, /laminate/i));
      R.body = R.top;
      R.hardware = sug(metal());
      break;
    case 'tall':
      R.body = sug(find(mats, /kitchen.*carcass/i, /light oak|oak/i, /timber|wood/i));
      R.front = sug(find(mats, /kitchen.*front/i, /front/i, /laminate/i));
      R.hardware = sug(metal());
      R.glass = sug(find(mats, /mirror/i, /glass/i));
      break;
  }
  const out: Partial<Record<Role, PartFinish>> = {};
  for (const [k, v] of Object.entries(R)) if (v) out[k as Role] = v;
  return out;
}

/**
 * How the fronts of a cabinet open: a drawer front (wide and low) slides out, a door front swings
 * from the edge away from its handle. Each front moves alone, with its handle and any glass in it.
 */
export function furnitureMotions(g: THREE.BufferGeometry, roles: Role[], up: number, unit: number, kind: FurnishKind): Motion[] {
  if (kind !== 'kitchenBase' && kind !== 'kitchenUpper' && kind !== 'vanity' && kind !== 'tall') return [];
  const ps = pieces(g);
  g.computeBoundingBox();
  const E = g.boundingBox!;
  const emin: V3 = [E.min.x, E.min.y, E.min.z], emax: V3 = [E.max.x, E.max.y, E.max.z];
  const m = (x: number) => x * unit, g_ = (metres: number) => metres / unit;
  const roleOf = (p: P) => roles[p.tris[0]];
  // a glass door with no frame of its own is a front too: an upright sheet on the outer face
  const onOuter = (p: P, a: number) => Math.min(emax[a] - p.max[a], p.min[a] - emin[a]) < g_(0.03);
  const fronts = ps.filter((p) => {
    if (roleOf(p) === 'front') return true;
    if (roleOf(p) !== 'glass') return false;
    let ta = 0; for (let k = 1; k < 3; k++) if (p.size[k] < p.size[ta]) ta = k;
    return ta !== up && m(p.size[up]) >= 0.3 && onOuter(p, ta) && !ps.some((q) => roleOf(q) === 'front' && [0, 1, 2].every((a) => p.c[a] >= q.min[a] - g_(0.02) && p.c[a] <= q.max[a] + g_(0.02)));
  });
  const out: Motion[] = [];
  for (const f of fronts) {
    // the thin axis of the front is the depth; its outer side is the face away from the carcass middle
    let ta = 0; for (let k = 1; k < 3; k++) if (f.size[k] < f.size[ta]) ta = k;
    const wa = [0, 1, 2].find((a) => a !== ta && a !== up)!;
    const outSide = f.c[ta] >= (emin[ta] + emax[ta]) / 2 ? 1 : -1;
    const inFace = (p: P, padD: number) => [0, 1, 2].every((a) => {
      const pad = a === ta ? padD : g_(0.01);
      return p.c[a] >= f.min[a] - pad && p.c[a] <= f.max[a] + pad;
    });
    const members = ps.filter((p) => p === f || (roleOf(p) === 'hardware' || roleOf(p) === 'glass') && inFace(p, g_(0.08)));
    const tris = members.flatMap((p) => p.tris);
    const hw = members.filter((p) => roleOf(p) === 'hardware');
    const w = m(f.size[wa]), h = m(f.size[up]);
    const drawer = kind !== 'kitchenUpper' && h <= 0.34 && w >= 1.2 * h;
    if (drawer) {
      const depth = m(emax[ta] - emin[ta]);
      const dir: V3 = [0, 0, 0]; dir[ta] = outSide;
      out.push({ kind: 'slide', pivot: [...f.c] as V3, axis: dir, amount: g_(Math.max(0.2, Math.min(0.45, depth * 0.75))), tris, label: 'drawer' });
      continue;
    }
    const hwW = hw.length ? hw.reduce((a, p) => a + p.c[wa], 0) / hw.length : NaN;
    // no handle (push-to-open): hinge on the edge nearer the cabinet's own side
    const hingeAtMin = Number.isFinite(hwW) ? hwW > f.c[wa] : f.c[wa] - emin[wa] < emax[wa] - f.c[wa];
    const pivot: V3 = [...f.c] as V3;
    pivot[wa] = hingeAtMin ? f.min[wa] : f.max[wa];
    pivot[ta] = outSide > 0 ? f.max[ta] : f.min[ta];
    const alt: V3 = [...pivot] as V3; alt[wa] = hingeAtMin ? f.max[wa] : f.min[wa];
    const axis: V3 = [0, 0, 0]; axis[up] = 1;
    const v = new THREE.Vector3(f.c[0] - pivot[0], f.c[1] - pivot[1], f.c[2] - pivot[2]).applyAxisAngle(new THREE.Vector3(...axis), Math.PI / 2);
    const sgn = (Math.sign(v.getComponent(ta)) || 1) === outSide ? 1 : -1;
    out.push({ kind: 'swing', pivot, alt, axis, amount: sgn * 1.75, tris, label: 'front' });
  }
  return out;
}
