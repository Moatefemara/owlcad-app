/** OWLCAD markups written into the exported DXF on their own layer, in the nearest AutoCAD colour. */
import type { Markup } from '../../viewer2d/Viewer2D';

export const MARKUP_LAYER = 'OWLCAD-MARKUP';
type Pt = { x: number; y: number };
const P3 = (p: Pt) => ({ x: p.x, y: p.y, z: 0 });
const N = { x: 0, y: 0, z: 1 };

/** the AutoCAD colour of the same hue (grey for colourless ones) */
export function nearestAci(hex: string) {
  const r = parseInt(hex.slice(1, 3), 16) / 255, g = parseInt(hex.slice(3, 5), 16) / 255, b = parseInt(hex.slice(5, 7), 16) / 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
  if (d < 0.15) return mx > 0.6 ? 7 : 8;
  let h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  h = (h * 60 + 360) % 360;
  const hues: [number, number][] = [[0, 1], [30, 30], [60, 2], [120, 3], [180, 4], [210, 140], [240, 5], [300, 6], [360, 1]];
  return hues.reduce((best, x) => (Math.abs(x[0] - h) < Math.abs(best[0] - h) ? x : best))[1];
}

/** markups as lines, polylines, ellipses and MTEXT; sizes in drawing units from the text height */
export function markupEntities(ks: Markup[], origin: [number, number], textH: number): any[] {
  const out: any[] = [];
  const O = (p: Pt) => ({ x: p.x + origin[0], y: p.y + origin[1] });
  const ent = (kind: any, m: Markup) => ({ id: 0, layer: MARKUP_LAYER, color: { type: 'aci', index: nearestAci(m.color) }, linetype: null, lineweight: { type: 'by_layer' }, visible: true, kind, attributes: [], props: {} });
  const poly = (pts: Pt[], closed: boolean, m: Markup, w = 0) => ent({ type: 'polyline', vertices: pts.map((p) => ({ position: P3(O(p)), bulge: 0, start_width: w, end_width: w })), closed, normal: N }, m);
  for (const m of ks) {
    const ps = m.pts;
    if (!ps.length) continue;
    if (m.kind === 'pen' || m.kind === 'line') out.push(poly(ps, false, m));
    else if (m.kind === 'hl') out.push(poly(ps, false, m, textH * 0.8));
    else if (m.kind === 'arrow' && ps.length >= 2) {
      const [a, b] = ps;
      out.push(poly([a, b], false, m));
      const ang = Math.atan2(b.y - a.y, b.x - a.x), L = textH * 1.2;
      out.push(poly([b, { x: b.x - L * Math.cos(ang - 0.4), y: b.y - L * Math.sin(ang - 0.4) }, { x: b.x - L * Math.cos(ang + 0.4), y: b.y - L * Math.sin(ang + 0.4) }], true, m));
    } else if ((m.kind === 'rect' || m.kind === 'cloud') && ps.length >= 2) {
      const [a, b] = ps;
      const x0 = Math.min(a.x, b.x), x1 = Math.max(a.x, b.x), y0 = Math.min(a.y, b.y), y1 = Math.max(a.y, b.y);
      if (m.kind === 'rect') { out.push(poly([{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }], true, m)); continue; }
      // REVCLOUD: arcs along the box as bulged polyline segments
      const r = Math.max(textH, Math.min(x1 - x0, y1 - y0) / 8);
      const vs: { p: Pt }[] = [];
      const edge = (p: Pt, q: Pt) => { const L = Math.hypot(q.x - p.x, q.y - p.y); const n = Math.max(1, Math.round(L / (r * 1.6))); for (let i = 0; i < n; i++) vs.push({ p: { x: p.x + ((q.x - p.x) * i) / n, y: p.y + ((q.y - p.y) * i) / n } }); };
      edge({ x: x0, y: y0 }, { x: x1, y: y0 }); edge({ x: x1, y: y0 }, { x: x1, y: y1 }); edge({ x: x1, y: y1 }, { x: x0, y: y1 }); edge({ x: x0, y: y1 }, { x: x0, y: y0 });
      out.push(ent({ type: 'polyline', vertices: vs.map((v) => ({ position: P3(O(v.p)), bulge: -1, start_width: 0, end_width: 0 })), closed: true, normal: N }, m));
    } else if (m.kind === 'ellipse' && ps.length >= 2) {
      const [a, b] = ps;
      const c = O({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }), rx = Math.abs(b.x - a.x) / 2, ry = Math.abs(b.y - a.y) / 2;
      const major = rx >= ry ? { x: rx, y: 0, z: 0 } : { x: 0, y: ry, z: 0 };
      const ratio = rx >= ry ? ry / (rx || 1) : rx / (ry || 1);
      out.push(ent({ type: 'ellipse', center: P3(c), major_axis: major, ratio: Math.max(1e-6, ratio), start_param: 0, end_param: Math.PI * 2, normal: N }, m));
    } else if (m.kind === 'note') {
      const lines = (m.text ?? '').split('\n');
      out.push(ent({ type: 'm_text', position: P3(O(ps[0])), height: textH, width: 0, rotation: 0, value: lines.join('\\P'), plain: lines.join('\n'), style: null, attachment: 'bottom_left', line_spacing: 1, normal: N }, m));
    }
  }
  return out;
}
