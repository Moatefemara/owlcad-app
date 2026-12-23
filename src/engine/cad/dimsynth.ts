/**
 * Draws a DIMENSION that comes without its picture block (DXF files written by some programs):
 * extension lines, dimension line, arrows or ticks and the text, from the header's dimension variables.
 */
export interface DimVars { txt: number; asz: number; exo: number; exe: number; gap: number; tsz: number; dec: number; zin: number; lfac: number; post: string; tad: number; scale: number; adec: number }

const num = (v: any, d: number) => { const n = Number(v); return Number.isFinite(n) ? n : d; };
export function dimVars(hdr: Record<string, any> | null | undefined): DimVars {
  const g = (n: string) => hdr?.[`dxf.$${n}`] ?? hdr?.[`dwg.header.${n}`] ?? hdr?.[n];
  const scale = num(g('DIMSCALE'), 1) || 1;
  return {
    txt: num(g('DIMTXT'), 2.5), asz: num(g('DIMASZ'), 2.5), exo: num(g('DIMEXO'), 0.625), exe: num(g('DIMEXE'), 1.25), gap: num(g('DIMGAP'), 0.625),
    tsz: num(g('DIMTSZ'), 0), dec: num(g('DIMDEC'), 2), zin: num(g('DIMZIN'), 8), lfac: num(g('DIMLFAC'), 1) || 1, post: String(g('DIMPOST') ?? ''),
    tad: num(g('DIMTAD'), 1), scale, adec: num(g('DIMADEC'), 0),
  };
}

/** the measured value as AutoCAD would print it */
export function dimNumber(v: number, dec: number, zin: number) {
  let s = v.toFixed(Math.max(0, Math.min(8, dec)));
  if (zin & 8 && s.includes('.')) s = s.replace(/0+$/, '').replace(/\.$/, '');
  if (zin & 4 && s.startsWith('0.')) s = s.slice(1);
  return s;
}
export function dimString(text: string | null | undefined, value: string, post: string) {
  const measured = post && post.includes('<>') ? post.replace('<>', value) : post ? value + post : value;
  if (!text || text === '<>') return measured;
  if (text === ' ') return '';
  return text.replace('<>', measured);
}

export interface DimPicture { segs: number[]; tris: number[]; text: { x: number; y: number; h: number; rot: number; s: string } | null }

type V = { x: number; y: number };
const sub = (a: V, b: V) => ({ x: a.x - b.x, y: a.y - b.y });
const dot = (a: V, b: V) => a.x * b.x + a.y * b.y;

export function synthDim(k: any, props: Record<string, any>, vars: DimVars): DimPicture | null {
  const P: V[] = (k.points ?? []).map((p: any) => ({ x: p.x, y: p.y }));
  const roles: string[] = props?.['dxf.dim.roles'] ?? [];
  const role = (r: string) => { const i = roles.indexOf(r); return i >= 0 ? P[i] : undefined; };
  const S = vars.scale;
  const asz = vars.asz * S, exo = vars.exo * S, exe = vars.exe * S, txt = vars.txt * S, gap = vars.gap * S, tick = vars.tsz * S;
  const segs: number[] = [], tris: number[] = [];
  const line = (a: V, b: V) => segs.push(a.x, a.y, b.x, b.y);
  const arrow = (tip: V, dir: V) => {
    // dir points from the tip back along the dimension line
    const L = Math.hypot(dir.x, dir.y) || 1, ux = dir.x / L, uy = dir.y / L;
    if (tick > 0) { const t = tick; line({ x: tip.x - (ux - uy) * t * 0.7, y: tip.y - (uy + ux) * t * 0.7 }, { x: tip.x + (ux - uy) * t * 0.7, y: tip.y + (uy + ux) * t * 0.7 }); return; }
    const bx = tip.x + ux * asz, by = tip.y + uy * asz, w = asz / 6;
    tris.push(tip.x, tip.y, bx - uy * w, by + ux * w, bx + uy * w, by - ux * w);
  };
  const type = String(k.dimension_type ?? '');
  const measured = (v: number) => dimString(k.text, dimNumber(v * vars.lfac, vars.dec, vars.zin), vars.post);
  const placeText = (mid: V, ang: number, s: string) => {
    let a = ang;
    if (a > Math.PI / 2 + 1e-6) a -= Math.PI; else if (a <= -Math.PI / 2 + 1e-6) a += Math.PI;
    const n = { x: -Math.sin(a), y: Math.cos(a) };
    const off = vars.tad ? gap + txt * 0.5 : 0;
    const tp = k.text_position && (props?.['dxf.dim.flags'] ?? 0) & 128 ? { x: k.text_position.x, y: k.text_position.y } : { x: mid.x + n.x * off, y: mid.y + n.y * off };
    return { x: tp.x, y: tp.y, h: txt, rot: a, s };
  };

  if (type === 'linear' || type === 'aligned') {
    const def = role('10') ?? P[0], e1 = role('13') ?? P[1], e2 = role('14') ?? P[2];
    if (!def || !e1 || !e2) return null;
    let rot = (Number(props?.['dxf.dim.rotation']) || 0) * Math.PI / 180;
    if (type === 'aligned') rot = Math.atan2(e2.y - e1.y, e2.x - e1.x);
    const u = { x: Math.cos(rot), y: Math.sin(rot) };
    const foot = (e: V) => { const t = dot(sub(e, def), u); return { x: def.x + u.x * t, y: def.y + u.y * t }; };
    const p1 = foot(e1), p2 = foot(e2);
    for (const [e, p] of [[e1, p1], [e2, p2]] as [V, V][]) {
      const d = sub(p, e), L = Math.hypot(d.x, d.y);
      if (L > 1e-9) { const ux = d.x / L, uy = d.y / L; line({ x: e.x + ux * exo, y: e.y + uy * exo }, { x: p.x + ux * exe, y: p.y + uy * exe }); }
    }
    line(p1, p2);
    const d = sub(p2, p1);
    arrow(p1, d); arrow(p2, { x: -d.x, y: -d.y });
    const value = Math.abs(dot(sub(e2, e1), u));
    return { segs, tris, text: placeText({ x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2 }, rot, measured(value)) };
  }
  if (type === 'radius' || type === 'diameter') {
    const a = role('10') ?? P[0], b = role('15') ?? P[1];
    if (!a || !b) return null;
    const c = type === 'radius' ? a : { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    const r = Math.hypot(b.x - c.x, b.y - c.y);
    line(type === 'radius' ? c : a, b);
    arrow(b, sub(c, b));
    if (type === 'diameter') arrow(a, sub(c, a));
    const s = (type === 'radius' ? 'R' : '%%c') + measured(type === 'radius' ? r : r * 2);
    return { segs, tris, text: placeText({ x: (c.x + b.x) / 2, y: (c.y + b.y) / 2 }, Math.atan2(b.y - c.y, b.x - c.x), s.replace('%%c', 'Ø')) };
  }
  if (type === 'angular' || type === 'angular3p') {
    let v: V | undefined, a: V | undefined, b: V | undefined;
    const arcP = role('16') ?? role('10');
    if (type === 'angular') {
      const l1a = role('13'), l1b = role('14'), l2a = role('15'), l2b = role('10');
      if (!l1a || !l1b || !l2a || !l2b) return null;
      const d1 = sub(l1b, l1a), d2 = sub(l2b, l2a);
      const den = d1.x * d2.y - d1.y * d2.x;
      if (Math.abs(den) < 1e-12) return null;
      const t = ((l2a.x - l1a.x) * d2.y - (l2a.y - l1a.y) * d2.x) / den;
      v = { x: l1a.x + d1.x * t, y: l1a.y + d1.y * t };
      a = Math.hypot(l1b.x - v.x, l1b.y - v.y) > Math.hypot(l1a.x - v.x, l1a.y - v.y) ? l1b : l1a;
      b = Math.hypot(l2b.x - v.x, l2b.y - v.y) > Math.hypot(l2a.x - v.x, l2a.y - v.y) ? l2b : l2a;
    } else { v = role('15'); a = role('13'); b = role('14'); }
    if (!v || !a || !b) return null;
    const r = arcP ? Math.hypot(arcP.x - v.x, arcP.y - v.y) : Math.min(Math.hypot(a.x - v.x, a.y - v.y), Math.hypot(b.x - v.x, b.y - v.y)) * 0.6;
    let a1 = Math.atan2(a.y - v.y, a.x - v.x), a2 = Math.atan2(b.y - v.y, b.x - v.x);
    const ccw = (from: number, to: number) => { let d = to - from; while (d < 0) d += Math.PI * 2; while (d >= Math.PI * 2) d -= Math.PI * 2; return d; };
    let sweep = ccw(a1, a2);
    // the side of the arc point decides which of the two angles is dimensioned
    const inside = arcP ? ccw(a1, Math.atan2(arcP.y - v.y, arcP.x - v.x)) <= sweep : sweep <= Math.PI;
    if (!inside) { const tmp = a1; a1 = a2; a2 = tmp; sweep = Math.PI * 2 - sweep; }
    const n = Math.max(8, Math.ceil(sweep * 24));
    let prev = { x: v.x + r * Math.cos(a1), y: v.y + r * Math.sin(a1) };
    for (let i = 1; i <= n; i++) { const t = a1 + (sweep * i) / n; const q = { x: v.x + r * Math.cos(t), y: v.y + r * Math.sin(t) }; line(prev, q); prev = q; }
    const s1 = { x: v.x + r * Math.cos(a1), y: v.y + r * Math.sin(a1) }, s2 = prev;
    arrow(s1, { x: -Math.sin(a1), y: Math.cos(a1) });
    arrow(s2, { x: Math.sin(a2), y: -Math.cos(a2) });
    const mid = a1 + sweep / 2;
    const deg = dimNumber((sweep * 180) / Math.PI, vars.adec, vars.zin) + '°';
    const s = dimString(k.text, deg, '');
    return { segs, tris, text: placeText({ x: v.x + r * Math.cos(mid), y: v.y + r * Math.sin(mid) }, mid + Math.PI / 2, s) };
  }
  return null;
}
