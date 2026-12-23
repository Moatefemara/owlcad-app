/** OWLCAD dimensions written into the exported DXF as real DIMENSION entities, each with its
 * anonymous *D block (the picture AutoCAD shows), like AutoCAD writes them. Radius, diameter and
 * angle dimensions go in as lines, arcs and text on the same layer. */
import type { Measurement, DimStyle } from '../../viewer2d/Viewer2D';
import { dimGeom } from '../../viewer2d/Viewer2D';

import { DIM_LAYER } from './dimJson';
export { DIM_LAYER };
type Pt = { x: number; y: number };

const P3 = (p: Pt) => ({ x: p.x, y: p.y, z: 0 });
const base = (kind: any, layer = DIM_LAYER) => ({ id: 0, layer, color: { type: 'by_layer' }, linetype: null, lineweight: { type: 'by_layer' }, visible: true, kind, attributes: [], props: {} });
const line = (a: Pt, b: Pt, layer = '0') => base({ type: 'line', start: P3(a), end: P3(b) }, layer);
const arrow = (tip: Pt, ang: number, size: number, layer = '0') => {
  const w = size / 6;
  const bx = tip.x - size * Math.cos(ang), by = tip.y - size * Math.sin(ang);
  const nx = -Math.sin(ang) * w, ny = Math.cos(ang) * w;
  return base({ type: 'face', points: [P3(tip), P3({ x: bx + nx, y: by + ny }), P3({ x: bx - nx, y: by - ny })], filled: true }, layer);
};
const text = (p: Pt, h: number, rot: number, value: string, layer = '0') =>
  base({ type: 'text', position: P3(p), end_point: P3(p), height: h, rotation: rot, width_factor: 1, oblique: 0, value, style: null, halign: 'center', valign: 'middle', normal: { x: 0, y: 0, z: 1 } }, layer);

/** readable text angle in radians, as AutoCAD keeps dimension text upright */
function upright(a: number) { let r = a; if (r > Math.PI / 2 + 1e-9) r -= Math.PI; else if (r < -Math.PI / 2) r += Math.PI; return r; }

export function dimEntities(ms: Measurement[], origin: [number, number], ds0: DimStyle, label: (m: Measurement) => string, styleOf?: (name: string) => DimStyle | undefined): { blocks: any[]; entities: any[] } {
  const blocks: any[] = [], entities: any[] = [];
  const O = (p: Pt) => ({ x: p.x + origin[0], y: p.y + origin[1] });
  let n = 0;
  for (const m of ms) {
    const s = label(m);
    const ds = (m.style && styleOf?.(m.style)) || ds0;
    if (m.kind === 'dimlin' || m.kind === 'dimali') {
      if (m.pts.length < 2) continue;
      const g = dimGeom(m);
      const e1 = O(m.pts[0]), e2 = O(m.pts[1]), d1 = O(g.p1), d2 = O(g.p2);
      const ang = Math.atan2(d2.y - d1.y, d2.x - d1.x);
      const mid = m.tp ? O(m.tp) : { x: (d1.x + d2.x) / 2 - Math.sin(ang) * (ds.txt * 0.5 + ds.gap), y: (d1.y + d2.y) / 2 + Math.cos(ang) * (ds.txt * 0.5 + ds.gap) };
      const name = `*D_OWL${++n}`;
      const ext = (o: Pt, d: Pt) => {
        const L = Math.hypot(d.x - o.x, d.y - o.y);
        if (L < 1e-9) return null;
        const ux = (d.x - o.x) / L, uy = (d.y - o.y) / L;
        return line({ x: o.x + ux * ds.exo, y: o.y + uy * ds.exo }, { x: d.x + ux * ds.exe, y: d.y + uy * ds.exe });
      };
      const ents = [ext(e1, d1), ext(e2, d2), line(d1, d2), arrow(d1, ang + Math.PI, ds.asz), arrow(d2, ang, ds.asz), text(mid, ds.txt, upright(ang), s)].filter(Boolean);
      blocks.push({ name, id: 0, base_point: { x: 0, y: 0, z: 0 }, entities: ents, is_xref: false, xref_path: null, description: null, props: { 'dxf.block_flags': 1, 'dxf.layer': DIM_LAYER } });
      const aligned = m.kind === 'dimali';
      entities.push({
        ...base({ type: 'dimension', dimension_type: aligned ? 'aligned' : 'linear', points: [P3(d2), P3(e1), P3(e2)], text_position: P3(mid), measurement: g.value, text: m.text ? m.text : '<>', block: name, style: m.style && styleOf?.(m.style) ? m.style : 'Standard' }),
        props: { 'dxf.dim.attachment': 5, 'dxf.dim.flags': aligned ? 33 : 32, 'dxf.dim.roles': ['10', '13', '14'], ...(aligned ? {} : { 'dxf.dim.rotation': g.horizontal ? 0 : 90 }) },
      });
    } else if (m.kind === 'dimrad' && m.pts.length >= 2) {
      const dia = !m.arc;
      const c = O(m.pts[0]), p = O(m.pts[1]);
      const r = m.r ?? Math.hypot(p.x - c.x, p.y - c.y);
      const a = Math.atan2(p.y - c.y, p.x - c.x);
      const tip = { x: c.x + r * Math.cos(a), y: c.y + r * Math.sin(a) };
      const from = dia ? { x: c.x - r * Math.cos(a), y: c.y - r * Math.sin(a) } : c;
      entities.push(base(line(from, tip).kind), base(arrow(tip, a, ds.asz).kind));
      if (dia) entities.push(base(arrow(from, a + Math.PI, ds.asz).kind));
      const tp = m.tp ? O(m.tp) : { x: (from.x + tip.x) / 2 - Math.sin(a) * ds.txt, y: (from.y + tip.y) / 2 + Math.cos(a) * ds.txt };
      entities.push(base(text(tp, ds.txt, upright(a), s).kind));
    } else if (m.kind === 'dimang' && m.pts.length >= 3) {
      const [p0, v, p2] = m.pts.map(O);
      const a0 = Math.atan2(p0.y - v.y, p0.x - v.x), a2 = Math.atan2(p2.y - v.y, p2.x - v.x);
      const r = m.pts[3] ? Math.hypot(O(m.pts[3]).x - v.x, O(m.pts[3]).y - v.y) : Math.min(Math.hypot(p0.x - v.x, p0.y - v.y), Math.hypot(p2.x - v.x, p2.y - v.y)) * 0.6;
      let sweep = a2 - a0; while (sweep < 0) sweep += Math.PI * 2; if (sweep > Math.PI) { sweep = Math.PI * 2 - sweep; }
      const start = ((a2 - a0 + Math.PI * 4) % (Math.PI * 2)) <= Math.PI ? a0 : a2;
      entities.push(base({ type: 'arc', center: P3(v), radius: r, start_angle: start, end_angle: start + sweep, normal: { x: 0, y: 0, z: 1 } }));
      const mid = start + sweep / 2;
      const tp = m.tp ? O(m.tp) : { x: v.x + (r + ds.txt) * Math.cos(mid), y: v.y + (r + ds.txt) * Math.sin(mid) };
      entities.push(base(text(tp, ds.txt, upright(mid - Math.PI / 2), s).kind));
    }
  }
  return { blocks, entities };
}

