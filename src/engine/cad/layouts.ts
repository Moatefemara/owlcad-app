/** Paper-space layouts: which ones have content, and their scene, viewports and sheet. */
import { buildCadSceneAux } from './buildScene';
import { headerValue } from './styles';
import type { CadLayout, CadLayoutInfo, CadViewport } from './types';

/** The viewport that shows paper space itself (AutoCAD viewport 1) or an empty one. */
export function isOverallViewport(k: any) {
  if (!(k.view_height > 0) || !(k.height > 0) || !(k.width > 0)) return true;
  const sameH = Math.abs(k.view_height - k.height) <= 1e-6 * Math.max(1, k.height);
  const sameC = Math.abs(k.view_center.x - k.center.x) <= 1e-6 * Math.max(1, Math.abs(k.center.x)) && Math.abs(k.view_center.y - k.center.y) <= 1e-6 * Math.max(1, Math.abs(k.center.y));
  return sameH && sameC;
}

export function layoutList(doc: any): CadLayoutInfo[] {
  const out: CadLayoutInfo[] = [];
  let models: any[] = [];
  try { models = doc.models(); } catch { return out; }
  for (const m of models) {
    if (m.kind === 'model') continue;
    let vps: any[] = [];
    try { vps = doc.viewports(m.index); } catch { vps = []; }
    const real = vps.filter((v) => !isOverallViewport(v.entity.kind)).length;
    const others = m.entities - vps.length;
    if (real > 0 || others > 0) out.push({ index: m.index, name: m.name });
  }
  return out;
}

export function buildLayout(doc: any, model: number, name: string, background: [number, number, number], xrefBlocks: Map<string, string | null>, tables: any): CadLayout {
  const { scene } = buildCadSceneAux(doc, name, { background, model, xrefBlocks });
  const viewports: CadViewport[] = [];
  try {
    for (const v of doc.viewports(model)) {
      const k = v.entity.kind;
      if (isOverallViewport(k)) continue;
      viewports.push({ cx: k.center.x, cy: k.center.y, w: k.width, h: k.height, vcx: k.view_center.x, vcy: k.view_center.y, vh: k.view_height });
    }
  } catch { /* no viewports */ }
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  const take = (x: number, y: number) => { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); };
  for (const v of viewports) { take(v.cx - v.w / 2, v.cy - v.h / 2); take(v.cx + v.w / 2, v.cy + v.h / 2); }
  if (scene.segs.length || scene.triPos.length || scene.texts.length) {
    const e = scene.extents;
    take(e.minX + scene.origin[0], e.minY + scene.origin[1]);
    take(e.maxX + scene.origin[0], e.maxY + scene.origin[1]);
  }
  if (!Number.isFinite(x0)) { x0 = 0; y0 = 0; x1 = 420; y1 = 297; }
  const pad = Math.max(x1 - x0, y1 - y0) * 0.04;
  let sheet = { x0: x0 - pad, y0: y0 - pad, x1: x1 + pad, y1: y1 + pad };
  const pmin = headerValue(tables, 'PLIMMIN'), pmax = headerValue(tables, 'PLIMMAX');
  if (Array.isArray(pmin) && Array.isArray(pmax)) {
    const [a, b] = pmin as number[], [c, d] = pmax as number[];
    const areaP = (c - a) * (d - b), areaC = Math.max((x1 - x0) * (y1 - y0), 1e-9);
    if (c > a && d > b && a <= x0 + 1e-6 && b <= y0 + 1e-6 && c >= x1 - 1e-6 && d >= y1 - 1e-6 && areaP < areaC * 4) sheet = { x0: a, y0: b, x1: c, y1: d };
  }
  // frame the sheet, not just what is drawn on it
  scene.extents = { minX: sheet.x0 - scene.origin[0], minY: sheet.y0 - scene.origin[1], maxX: sheet.x1 - scene.origin[0], maxY: sheet.y1 - scene.origin[1] };
  return { index: model, name, scene, viewports, sheet };
}
