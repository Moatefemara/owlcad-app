/**
 * Builds a GPU-ready 2D scene from a cadkit document.
 *
 * Lines and curves come from cadkit's own lineBuffer (inserts, mirrored blocks,
 * splines, dimensions are expanded there). What lineBuffer leaves out (text,
 * MTEXT, attributes, hatches, filled solids, wide polylines) is walked here,
 * with block transforms applied, and appended per layer.
 */
import { ACI, resolveColor, type Rgb } from './aci';
import { mtextToLines, decodeSpecials } from './mtext';
import { guessUnits } from '../../viewer2d/format';
import { synthDim, dimVars, type DimVars } from './dimsynth';
import { readTables } from './styles';
import { loopToRing, loopToRings, triangulateRings, patternSegments, defaultPattern, bulgePoints, type P2 } from './hatch';
import { collectArabicKeyboardStyles, recoverLegacyArabic, legacyByteOf } from './legacyArabicText';
import { shxFontFor } from './shxFonts';
import { shxCodes, shxCovers, shxGlyph, placeShxText } from './shx';
import type { CadScene, CadText, CadLayer, CadImage, CadXref, CadTextStyleInfo } from './types';
import type { StyleAux } from './styles';

type M = [number, number, number, number, number, number];
const I: M = [1, 0, 0, 1, 0, 0];
const mul = (p: M, q: M): M => [
  p[0] * q[0] + p[2] * q[1], p[1] * q[0] + p[3] * q[1],
  p[0] * q[2] + p[2] * q[3], p[1] * q[2] + p[3] * q[3],
  p[0] * q[4] + p[2] * q[5] + p[4], p[1] * q[4] + p[3] * q[5] + p[5],
];
const tr = (x: number, y: number): M => [1, 0, 0, 1, x, y];
const rot = (a: number): M => [Math.cos(a), Math.sin(a), -Math.sin(a), Math.cos(a), 0, 0];
const sc = (x: number, y: number): M => [x, 0, 0, y, 0, 0];
const MIRROR_X: M = [-1, 0, 0, 1, 0, 0];
const ap = (m: M, x: number, y: number): [number, number] => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
const av = (m: M, x: number, y: number): [number, number] => [m[0] * x + m[2] * y, m[1] * x + m[3] * y];

interface Ctx {
  m: M;
  layer: string; // effective layer for entities on layer "0"
  blockColor: Rgb;
  depth: number;
}

export interface BuildOptions {
  background: Rgb;
  model?: number;
  /** names of external-reference blocks */
  xrefBlocks?: Map<string, string | null>;
  maxTexts?: number;
  maxExtraSegments?: number;
  maxTriangles?: number;
  onProgress?: (pct: number, msg: string) => void;
  /** keep this origin (after an edit, so measurements and the view stay put) */
  origin?: [number, number];
  /** per text style (upper-case name): read its text as old-font Arabic, as Latin, or decide automatically */
  arabicStyles?: Record<string, 'arabic' | 'latin'>;
}

const HALIGN: Record<string, number> = { left: 0, center: 1, middle: 1, right: 2, aligned: 3, fit: 4 };
const VALIGN: Record<string, number> = { baseline: 0, bottom: 1, middle: 2, top: 3 };
const ATTACH: Record<string, [number, number]> = {
  top_left: [0, 3], top_center: [1, 3], top_right: [2, 3],
  middle_left: [0, 2], middle_center: [1, 2], middle_right: [2, 2],
  bottom_left: [0, 1], bottom_center: [1, 1], bottom_right: [2, 1],
};

function lum([r, g, b]: Rgb) { return 0.2126 * r + 0.7152 * g + 0.0722 * b; }

export function contrastFor(c: Rgb, bg: Rgb): Rgb {
  const dark = lum(bg) < 128;
  const l = lum(c);
  if (dark && l < 45) return [200, 204, 210];
  if (!dark && l > 215) return [20, 20, 22];
  return c;
}

export function buildCadScene(doc: any, name: string, opts: BuildOptions): CadScene {
  return buildCadSceneAux(doc, name, opts).scene;
}

export function buildCadSceneAux(doc: any, name: string, opts: BuildOptions): { scene: CadScene; aux: StyleAux } {
  const t0 = Date.now();
  const model = opts.model ?? 0;
  const xrefBlocks = opts.xrefBlocks ?? new Map<string, string | null>();
  const images: CadImage[] = [];
  const xrefs: CadXref[] = [];
  const progress = opts.onProgress ?? (() => {});
  const info = doc.info();
  const bg = opts.background;
  const maxTexts = opts.maxTexts ?? 250_000;
  const maxExtra = opts.maxExtraSegments ?? 2_000_000;
  const maxTris = opts.maxTriangles ?? 3_000_000;
  const warnings: string[] = [];

  // ---- layers -----------------------------------------------------------
  const docLayers: any[] = doc.layers() ?? [];
  const layers: CadLayer[] = [];
  const layerIdx = new Map<string, number>();
  const addLayer = (name: string, color: Rgb = [255, 255, 255], visible = true, frozen = false) => {
    if (layerIdx.has(name)) return layerIdx.get(name)!;
    const i = layers.length;
    layers.push({ name, color, visible: visible && !frozen, frozen, segStart: 0, segCount: 0, triStart: 0, triCount: 0, textCount: 0 });
    layerIdx.set(name, i);
    return i;
  };
  for (const l of docLayers) {
    const c = resolveColor(l.color, [255, 255, 255], [255, 255, 255]);
    addLayer(l.name, c, l.visible !== false, !!l.frozen);
  }
  addLayer('0');
  const layerColor = (n: string): Rgb => layers[layerIdx.get(n) ?? 0]?.color ?? [255, 255, 255];

  // ---- line buffer ------------------------------------------------------
  progress(20, 'lines');
  const lb = doc.lineBuffer({ model, background: bg });
  const bounds = lb.bounds();
  const origin: [number, number] = opts.origin ? [opts.origin[0], opts.origin[1]] : [bounds.origin[0], bounds.origin[1]];
  const lbSegs: Float32Array = lb.segments();
  if (opts.origin) {
    const dx = bounds.origin[0] - origin[0], dy = bounds.origin[1] - origin[1];
    if (dx || dy) for (let i = 0; i < lbSegs.length; i += 2) { lbSegs[i] += dx; lbSegs[i + 1] += dy; }
  }
  const lbCols: Uint8Array = lb.segmentColors();
  const lbItems: Uint32Array = lb.segmentItems();
  const lbLayers: any[] = lb.layers();
  const itemTable = lb.items();
  const itemKind: Uint8Array = itemTable.kind.slice();
  const auxItems = { pathStart: itemTable.pathStart.slice(), pathLength: itemTable.pathLength.slice(), paths: itemTable.paths.slice(), itemLayer: itemTable.layer.slice() };
  const kindNames: string[] = itemTable.kindNames.slice();
  const lbReport = lb.report();
  if (lbReport.truncated) warnings.push('lines-truncated');
  lb.free();
  const lbLayerMap = lbLayers.map((r) => addLayer(r.name ?? '0'));

  // ---- walk for text / fills / hatches -----------------------------------
  progress(45, 'annotations');
  const extraSegs: number[][] = layers.map(() => []);
  const extraCols: number[][] = layers.map(() => []);
  const tris: number[][] = layers.map(() => []);
  const triCols: number[][] = layers.map(() => []);
  // hatch geometry kept apart so it sits at the end of each layer (show / hide all hatches)
  const hSegs: number[][] = [], hCols: number[][] = [], hTris: number[][] = [], hTriCols: number[][] = [];
  const ensure = (li: number) => {
    while (extraSegs.length <= li) { extraSegs.push([]); extraCols.push([]); tris.push([]); triCols.push([]); }
  };
  const rawTexts: (CadText & { style: string; back?: boolean; gen?: number })[] = [];
  // text styles: font file and generation flags (2 = backwards, the way old Arabic SHX fonts are set up)
  const styleInfo = new Map<string, { name: string; font: string; gen: number; big: string }>();
  try {
    const c = doc.clone();
    try {
      c.retainKinds([]);
      for (const st of (c.toJSON()?.text_styles ?? [])) {
        const pr = st.props ?? {};
        let gen = 0, big = String(st.bigfont ?? st.big_font ?? '');
        for (const k of Object.keys(pr)) {
          if (/(text_generation_flags|\.generation)$/.test(k) && typeof pr[k] === 'number') gen = pr[k];
          else if (/big_?font/i.test(k) && typeof pr[k] === 'string' && !big) big = pr[k];
        }
        styleInfo.set(String(st.name ?? '').toUpperCase(), { name: String(st.name ?? ''), font: String(st.font ?? ''), gen, big });
      }
    } finally { c.free(); }
  } catch { /* no style table */ }
  let curBack = false, curGen = 0;
  let extraCount = 0, triCount = 0, hatchSkipped = 0;
  const doorArcs: [number, number, number][] = [];
  let dimHdr: DimVars | null = null;
  const ox = origin[0], oy = origin[1];
  const chordFor = (r: number) => Math.max(r * 0.004, 1e-9);
  const blockCache = new Map<string, any | null>();
  const getBlock = (n: string) => {
    if (!blockCache.has(n)) {
      let b: any = null;
      try { b = doc.block(n); } catch { b = null; }
      blockCache.set(n, b);
    }
    return blockCache.get(n);
  };

  const effLayer = (e: any, ctx: Ctx) => {
    const l = e.layer ?? '0';
    return (l === '0' && ctx.depth > 0) ? ctx.layer : l;
  };
  const colorOf = (e: any, ctx: Ctx, layer: string): Rgb =>
    contrastFor(resolveColor(e.color, layerColor(layer), ctx.blockColor), bg);

  // box of each top-level entity that the walker draws (fills, hatch outlines, dimensions)
  let curEnt = -1;
  const entBox = new Map<number, number[]>();
  const growEnt = (pts: number[], step: number) => {
    if (curEnt < 0) return;
    let b = entBox.get(curEnt);
    if (!b) entBox.set(curEnt, (b = [Infinity, Infinity, -Infinity, -Infinity]));
    for (let i = 0; i < pts.length; i += step) {
      const x = pts[i] - ox, y = pts[i + 1] - oy;
      if (x < b[0]) b[0] = x; if (y < b[1]) b[1] = y; if (x > b[2]) b[2] = x; if (y > b[3]) b[3] = y;
      if (step === 4) { const x2 = pts[i + 2] - ox, y2 = pts[i + 3] - oy; if (x2 < b[0]) b[0] = x2; if (y2 < b[1]) b[1] = y2; if (x2 > b[2]) b[2] = x2; if (y2 > b[3]) b[3] = y2; }
    }
  };
  const pushTri = (li: number, c: Rgb, pts: number[], hatch = false) => {
    if (triCount + pts.length / 2 > maxTris * 3) return;
    growEnt(pts, 2);
    ensure(li);
    const T = hatch ? (hTris[li] ??= []) : tris[li], C = hatch ? (hTriCols[li] ??= []) : triCols[li];
    for (let i = 0; i < pts.length; i += 2) {
      T.push(pts[i] - ox, pts[i + 1] - oy);
      C.push(c[0], c[1], c[2]);
    }
    triCount += pts.length / 6;
  };
  const pushSegs = (li: number, c: Rgb, segs: number[], hatch = false) => {
    if (extraCount + segs.length / 4 > maxExtra) return false;
    growEnt(segs, 4);
    ensure(li);
    const S = hatch ? (hSegs[li] ??= []) : extraSegs[li], C = hatch ? (hCols[li] ??= []) : extraCols[li];
    for (let i = 0; i < segs.length; i += 4) {
      S.push(segs[i] - ox, segs[i + 1] - oy, segs[i + 2] - ox, segs[i + 3] - oy);
      C.push(c[0], c[1], c[2]);
    }
    extraCount += segs.length / 4;
    return true;
  };

  const addText = (ctx: Ctx, e: any, layer: string, x: number, y: number, h: number, rotRad: number, lines: string[], ha: number, va: number, widthFactor: number, boxW: number, style: string, isM: boolean, lineSpacing = 1) => {
    if (rawTexts.length >= maxTexts) return;
    if (!lines.some((l) => l.trim())) return;
    const [wx, wy] = ap(ctx.m, x, y);
    const [dx, dy] = av(ctx.m, Math.cos(rotRad), Math.sin(rotRad));
    const [ux, uy] = av(ctx.m, -Math.sin(rotRad) * h, Math.cos(rotRad) * h);
    let angle = Math.atan2(dy, dx);
    const det = ctx.m[0] * ctx.m[3] - ctx.m[1] * ctx.m[2];
    let hh = Math.hypot(ux, uy);
    if (!(hh > 0) || !Number.isFinite(wx) || !Number.isFinite(wy)) return;
    if (det < 0) {
      // mirrored block: AutoCAD shows mirrored letters; draw them readable on the same footprint,
      // either running the other way (mirror left-right) or upright the same way (mirror
      // upside-down), whichever stands more upright
      const runBack = Math.atan2(-dy, -dx), sameWay = Math.atan2(dy, dx);
      if (Math.cos(runBack) >= Math.cos(sameWay)) { angle = runBack; if (ha === 0) ha = 2; else if (ha === 2) ha = 0; }
      else angle = sameWay;
    }
    const li = layerIdx.get(layer) ?? addLayer(layer);
    const c = colorOf(e, ctx, layer);
    rawTexts.push({
      x: wx - ox, y: wy - oy, h: hh, rot: angle, lines, ha, va, wf: widthFactor || 1,
      boxW: boxW * Math.hypot(dx, dy), color: (c[0] << 16) | (c[1] << 8) | c[2], layer: li, style,
      mtext: isM, ls: lineSpacing || 1, ent: curEnt, back: curBack, gen: curGen,
    });
  };

  const walk = (e: any, ctx: Ctx) => {
    if (!e || e.visible === false) return;
    const k = e.kind;
    if (!k) return;
    const layer = effLayer(e, ctx);
    switch (k.type) {
      case 'text': {
        const style = k.style ?? '';
        let ha = HALIGN[k.halign] ?? 0;
        let va = VALIGN[k.valign] ?? 0;
        let p = k.position;
        let r = k.rotation || 0;
        let h = k.height || 0;
        if ((ha === 3 || ha === 4) && k.end_point) {
          // aligned / fit: centre on the baseline between the two points
          const a = props(e, 'insertion_point') ?? [p.x, p.y];
          const b = k.end_point;
          r = Math.atan2(b.y - a[1], b.x - a[0]);
          p = { x: (a[0] + b.x) / 2, y: (a[1] + b.y) / 2 };
          ha = 1; va = 0;
        }
        let pos = p;
        // a mirrored plane: the reader already gives the point in world coordinates; the text runs
        // the other way with mirrored letters, drawn readable on the same footprint
        if (k.normal && k.normal.z < 0) { r = -r; if (ha === 0) ha = 2; else if (ha === 2) ha = 0; }
        // "backwards" text grows to the left of its insertion point
        let gen = num(props(e, 'generation')) ?? num(props(e, 'text_generation_flags'));
        if (gen === undefined) gen = styleInfo.get(style.toUpperCase())?.gen ?? 0;
        const back = (gen & 2) !== 0;
        if (back) { if (ha === 0) ha = 2; else if (ha === 2) ha = 0; }
        curBack = back; curGen = gen;
        addText(ctx, e, layer, pos.x, pos.y, h, r, [decodeSpecials(k.value ?? '')], ha, va, k.width_factor ?? 1, 0, style, false);
        curBack = false; curGen = 0;
        break;
      }
      case 'm_text': {
        let [ha, va] = ATTACH[k.attachment] ?? [0, 3];
        const lines = mtextToLines(k.value ?? k.plain ?? '');
        const p = k.position;
        let r = k.rotation || 0;
        if (k.normal && k.normal.z < 0) { r = -r; if (ha === 0) ha = 2; else if (ha === 2) ha = 0; }
        addText(ctx, e, layer, p.x, p.y, k.height || 0, r, lines, ha, va, 1, k.width || 0, k.style ?? '', true, k.line_spacing);
        break;
      }
      case 'insert': {
        const b = getBlock(k.block);
        const pos = k.position, s = k.scale ?? { x: 1, y: 1 };
        // attributes are stored in the parent's coordinates
        for (const a of e.attributes ?? []) {
          if (a.invisible || !a.display || !a.position) continue;
          const v = typeof a.value === 'string' ? a.value : (a.value?.value ?? a.value?.text ?? '');
          if (!String(v).trim()) continue;
          const d = a.display;
          addText(ctx, e, a.layer ?? layer, a.position.x, a.position.y, d.height, d.rotation ?? 0,
            [decodeSpecials(String(v))], HALIGN[d.halign] ?? 0, VALIGN[d.valign] ?? 0, d.width && d.height ? 1 : 1, 0, d.style ?? '', false);
        }
        if (xrefBlocks.has(k.block)) {
          const base0 = b?.base_point ?? { x: 0, y: 0 };
          // the insertion point is already in world coordinates; a mirrored plane mirrors the block about it
          const fl0: M = k.normal && k.normal.z < 0 ? MIRROR_X : I;
          const m0: M = mul(tr(pos.x, pos.y), mul(fl0, mul(rot(k.rotation || 0), mul(sc(s.x || 1, s.y || 1), tr(-base0.x, -base0.y)))));
          if (xrefs.length < 200) xrefs.push({ name: k.block, path: xrefBlocks.get(k.block) ?? null, m: mul(ctx.m, m0), layer: layer });
        }
        if (!b || ctx.depth > 16) return;
        const base = b.base_point ?? { x: 0, y: 0 };
        const cols = Math.max(1, Math.min(k.columns ?? 1, 200));
        const rows = Math.max(1, Math.min(k.rows ?? 1, 200));
        const childColor = colorOf(e, ctx, layer);
        for (let ci = 0; ci < cols; ci++) for (let ri = 0; ri < rows; ri++) {
          const fl: M = k.normal && k.normal.z < 0 ? MIRROR_X : I;
          const local: M = mul(tr(pos.x, pos.y), mul(fl, mul(rot(k.rotation || 0), mul(tr(ci * (k.column_spacing || 0), ri * (k.row_spacing || 0)), mul(sc(s.x || 1, s.y || 1), tr(-base.x, -base.y))))));
          const child: Ctx = { m: mul(ctx.m, local), layer, blockColor: childColor, depth: ctx.depth + 1 };
          for (const ce of b.entities ?? []) walk(ce, child);
        }
        break;
      }
      case 'arc': {
        // door swings tell the real drawing unit when the header is wrong
        if (doorArcs.length >= 4000 || !(k.radius > 0)) return;
        let sweep = (k.end_angle ?? 0) - (k.start_angle ?? 0);
        while (sweep < 0) sweep += Math.PI * 2;
        if (sweep < 1.3 || sweep > 1.85) return;
        const det = Math.abs(ctx.m[0] * ctx.m[3] - ctx.m[1] * ctx.m[2]);
        const [cx, cy] = ap(ctx.m, k.center?.x ?? 0, k.center?.y ?? 0);
        doorArcs.push([cx - ox, cy - oy, k.radius * Math.sqrt(det || 1)]);
        break;
      }
      case 'dimension': {
        if (!k.block || !getBlock(k.block)) {
          // no picture block in the file: draw it from the definition points
          dimHdr ??= dimVars(readTables(doc)?.props);
          const pic = synthDim(k, e.props ?? {}, dimHdr);
          if (!pic) return;
          const li = layerIdx.get(layer) ?? addLayer(layer);
          const c = colorOf(e, ctx, layer);
          const ws: number[] = [];
          for (let i = 0; i < pic.segs.length; i += 4) { const [x0, y0] = ap(ctx.m, pic.segs[i], pic.segs[i + 1]); const [x1, y1] = ap(ctx.m, pic.segs[i + 2], pic.segs[i + 3]); ws.push(x0, y0, x1, y1); }
          pushSegs(li, c, ws);
          const wt: number[] = [];
          for (let i = 0; i < pic.tris.length; i += 2) { const [x, y] = ap(ctx.m, pic.tris[i], pic.tris[i + 1]); wt.push(x, y); }
          if (wt.length) pushTri(li, c, wt);
          if (pic.text && pic.text.s) addText(ctx, e, layer, pic.text.x, pic.text.y, pic.text.h, pic.text.rot, [pic.text.s], 1, 2, 1, 0, k.style ?? '', false);
          return;
        }
        const b = getBlock(k.block);
        if (!b || ctx.depth > 16) return;
        const child: Ctx = { m: ctx.m, layer, blockColor: colorOf(e, ctx, layer), depth: ctx.depth + 1 };
        for (const ce of b.entities ?? []) {
          const t = ce.kind?.type;
          if (t === 'text' || t === 'm_text' || t === 'face' || t === 'hatch' || t === 'insert') walk(ce, child);
        }
        break;
      }
      case 'face': {
        if (!k.filled || !k.points || k.points.length < 3) return;
        const li = layerIdx.get(layer) ?? addLayer(layer);
        const p = k.points.map((q: any) => ap(ctx.m, q.x, q.y));
        const tri = [p[0][0], p[0][1], p[1][0], p[1][1], p[2][0], p[2][1]];
        // DWG SOLID corner order is 1-2-4-3 (zig-zag)
        if (p.length >= 4) tri.push(p[1][0], p[1][1], p[3][0], p[3][1], p[2][0], p[2][1]);
        pushTri(li, colorOf(e, ctx, layer), tri);
        break;
      }
      case 'polygon': {
        const li = layerIdx.get(layer) ?? addLayer(layer);
        const tf = (r: any[]) => r.map((q) => { const [x, y] = ap(ctx.m, q.x, q.y); return { x, y }; });
        const rings = [tf(k.exterior ?? []), ...(k.interiors ?? []).map(tf)];
        pushTri(li, colorOf(e, ctx, layer), triangulateRings(rings));
        break;
      }
      case 'polyline': {
        const vs = k.vertices ?? [];
        const constW = num(props(e, 'const_width')) ?? num(props(e, 'width')) ?? 0;
        const wide = constW > 0 || vs.some((v: any) => v.start_width > 0 || v.end_width > 0);
        if (!wide || vs.length < 2) return;
        const li = layerIdx.get(layer) ?? addLayer(layer);
        const out: number[] = [];
        const n = vs.length;
        const segN = k.closed ? n : n - 1;
        const flipX = k.normal && k.normal.z < 0;
        // the reader gives the vertices in world coordinates, the bulges as seen on the mirrored plane
        const P = (q: any) => ({ x: q.x, y: q.y });
        for (let i = 0; i < segN; i++) {
          const v = vs[i], w = vs[(i + 1) % n];
          const w0 = (v.start_width || constW) / 2, w1 = (v.end_width || constW) / 2;
          const a = P(v.position), b = P(w.position);
          const pts: P2[] = [a, ...(v.bulge ? bulgePoints(a, b, flipX ? -v.bulge : v.bulge, chordFor(Math.hypot(b.x - a.x, b.y - a.y))) : []), b];
          for (let j = 0; j + 1 < pts.length; j++) {
            const t0 = j / (pts.length - 1), t1 = (j + 1) / (pts.length - 1);
            const h0 = w0 + (w1 - w0) * t0, h1 = w0 + (w1 - w0) * t1;
            const p0 = pts[j], p1 = pts[j + 1];
            const dx = p1.x - p0.x, dy = p1.y - p0.y, L = Math.hypot(dx, dy);
            if (L < 1e-12) continue;
            const nx = -dy / L, ny = dx / L;
            const q = [
              [p0.x + nx * h0, p0.y + ny * h0], [p0.x - nx * h0, p0.y - ny * h0],
              [p1.x + nx * h1, p1.y + ny * h1], [p1.x - nx * h1, p1.y - ny * h1],
            ].map(([x, y]) => ap(ctx.m, x, y));
            out.push(q[0][0], q[0][1], q[1][0], q[1][1], q[2][0], q[2][1], q[1][0], q[1][1], q[3][0], q[3][1], q[2][0], q[2][1]);
          }
        }
        pushTri(li, colorOf(e, ctx, layer), out);
        break;
      }
      case 'hatch': {
        const li = layerIdx.get(layer) ?? addLayer(layer);
        const flipX = k.normal && k.normal.z < 0;
        // pattern lines are stored on the hatch's plane (mirrored); the loops come in world coordinates
        // except the arcs' angles and bulges, which are turned to world here
        const local: M = flipX ? mul(ctx.m, MIRROR_X) : ctx.m;
        const ringM: M = ctx.m;
        // chord: from the loop size
        const rings: P2[][] = [];
        for (const loop0 of k.loops ?? []) {
          const loop = flipX ? mirrorLoopEdges(loop0) : loop0;
          const r0 = loopToRing(loop, 0);
          let bx0 = Infinity, bx1 = -Infinity, by0 = Infinity, by1 = -Infinity;
          for (const p of r0) { bx0 = Math.min(bx0, p.x); bx1 = Math.max(bx1, p.x); by0 = Math.min(by0, p.y); by1 = Math.max(by1, p.y); }
          const size = Math.max(bx1 - bx0, by1 - by0);
          for (const rr of loopToRings(loop, chordFor(size / 2))) {
            const r = rr.map((p) => { const [x, y] = ap(ringM, p.x, p.y); return { x, y }; });
            if (r.length >= 3) rings.push(r);
          }
        }
        if (!rings.length) return;
        const c = colorOf(e, ctx, layer);
        if (k.solid) {
          pushTri(li, c, triangulateRings(rings), true);
        } else {
          let defs: number[][] | null = null;
          for (const key of Object.keys(e.props ?? {})) {
            if (/pattern_lines$/.test(key) && Array.isArray(e.props[key])) defs = e.props[key] as number[][];
          }
          if (!defs || !defs.length) defs = defaultPattern(k.pattern_scale, k.pattern_angle);
          // transform the definitions into world space
          const wdefs = defs.map((d) => {
            const [ang, bx, by, offx, offy, ...dash] = d;
            const [dx, dy] = av(local, Math.cos(ang), Math.sin(ang));
            const f = Math.hypot(dx, dy) || 1;
            const [wbx, wby] = ap(local, bx, by);
            const [wox, woy] = av(local, offx, offy);
            return [Math.atan2(dy, dx), wbx, wby, wox, woy, ...dash.map((v) => v * f)];
          });
          const segs = patternSegments(rings, wdefs, Math.min(200_000, maxExtra - extraCount));
          if (segs === null) {
            hatchSkipped++;
            // too dense to draw: draw only its outline
            const out: number[] = [];
            for (const r of rings) for (let i = 0; i < r.length; i++) { const a = r[i], b = r[(i + 1) % r.length]; out.push(a.x, a.y, b.x, b.y); }
            pushSegs(li, c, out, true);
          } else pushSegs(li, c, segs, true);
        }
        break;
      }
      case 'group': {
        for (const ce of k.children ?? []) walk(ce, { ...ctx });
        break;
      }
      case 'image': {
        if (images.length >= 500 || !k.position || !k.u_vector || !k.v_vector) return;
        const [px, py] = ap(ctx.m, k.position.x, k.position.y);
        const [ux, uy] = av(ctx.m, k.u_vector.x, k.u_vector.y);
        const [vx, vy] = av(ctx.m, k.v_vector.x, k.v_vector.y);
        if (![px, py, ux, uy, vx, vy].every(Number.isFinite)) return;
        const li = layerIdx.get(layer) ?? addLayer(layer);
        images.push({ path: k.path ?? '', x: px - ox, y: py - oy, ux, uy, vx, vy, sizePx: k.size_px ?? null, layer: li });
        break;
      }
      default:
        break;
    }
  };

  const kinds = ['text', 'm_text', 'insert', 'dimension', 'face', 'polygon', 'polyline', 'hatch', 'group', 'image', 'arc'];
  let offset: number | null = 0;
  let total = 0, guard = 0;
  while (offset !== null && guard++ < 10_000) {
    const page: any = doc.entities(model, { offset, limit: 5000, kinds, maxOutputBytes: 128 << 20 });
    total = page.total;
    for (const { index, entity } of page.entities) { curEnt = index; walk(entity, { m: I, layer: '0', blockColor: [255, 255, 255], depth: 0 }); }
    curEnt = -1;
    offset = page.next;
    if (total > 0) progress(45 + Math.round((40 * (offset ?? total)) / total), 'annotations');
  }
  if (hatchSkipped) warnings.push(`hatch-dense:${hatchSkipped}`);
  if (rawTexts.length >= maxTexts) warnings.push('texts-truncated');

  // legacy Arabic (SHX keyboard-encoded / cp1256)
  const fontOf = (style: string) => styleInfo.get(style.toUpperCase())?.font ?? '';
  const proven = collectArabicKeyboardStyles(rawTexts.flatMap((t) => t.lines.map((l) => ({ text: l, style: t.style, font: fontOf(t.style) }))));
  const overrides = opts.arabicStyles ?? {};
  const perStyle = new Map<string, CadTextStyleInfo>();
  const texts: CadText[] = rawTexts.map(({ style, back, gen, ...t }) => {
    const up = style.toUpperCase();
    const mode = overrides[up];
    let conv = false, kb = false;
    const rawLines = t.lines;
    const st = styleInfo.get(up);
    const main = st ? shxFontFor(st.font) : null, big = st?.big ? shxFontFor(st.big) : null;
    const f0 = main ?? big;
    t.lines = t.lines.map((l) => {
      const r = recoverLegacyArabic(l, `${style} ${fontOf(style)}`, { styleProvenArabic: proven.has(style), mode, backward: back, rtlFont: f0 ? f0.dir < 0 : undefined });
      if (r.method !== 'none') conv = true;
      if (r.method === 'keyboard') kb = true;
      return r.text;
    });
    // draw with the drawing's own SHX font when OWLCAD ships it (old Arabic fonts)
    let drawn = false;
    if (f0 && !t.mtext && rawLines.length === 1 && mode !== 'latin') {
      const raw = rawLines[0];
      const codes = shxCodes(big ?? f0, raw, legacyByteOf);
      // text typed in Unicode Arabic (an edit) can't go through a keyboard-layout font
      const uni = /[\u0621-\u064a]/.test(raw) && !shxGlyph(f0, 0xc7);
      if (!uni && shxCovers(main, big, codes)) {
        const ha0 = back && t.ha !== 1 ? 2 - t.ha : t.ha;
        const p = placeShxText(main, big, codes, { ha: ha0, va: t.va, wf: t.wf, back, upside: ((gen ?? 0) & 4) !== 0 });
        if (p.segs.length) { t.shx = p.segs; t.shxX = [p.minX, p.maxX]; drawn = true; }
      }
    }
    // a font whose glyphs run to the left: text without its strokes still grows to the left
    if (!drawn && !t.mtext && !back && t.ha !== 1 && ((f0 && f0.dir < 0) || (!f0 && kb))) t.ha = 2 - t.ha;
    const info = perStyle.get(up) ?? { name: styleInfo.get(up)?.name || style || 'Standard', font: fontOf(style), count: 0, converted: 0, mode: mode ?? 'auto', backward: !!back };
    info.count += 1; if (conv) info.converted += 1; if (back) info.backward = true;
    perStyle.set(up, info);
    return t;
  });
  // the styles worth showing in Display: any that held old-font Arabic, or that the person set by hand
  const plainShx = /^(txt|simplex|romans|romanc|romand|romant|isocp\d*|isoct\d*|isocpeur|gdt|monotxt|complex|italic[ct]?|scriptc|scripts|gothic[egi]|greek[cs]|syastro|symap|symath|symeteo|symusic|ltypeshp|bigfont|extfont\d*|chineset|gbcbig|gbenor|gbeitc|hztxt|tssdeng|tssdchn|whgtxt|whtgtxt|whtmtxt|aehalf)(\.shx)?$/i;
  const textStyles = [...perStyle.values()].filter((i) => i.converted > 0 || i.mode !== 'auto' || (/\.shx$/i.test(i.font) && !plainShx.test(i.font.split(/[\\/]/).pop() ?? '')));
  for (const t of texts) layers[t.layer].textCount++;

  // ---- merge per layer --------------------------------------------------
  progress(90, 'merge');
  const L = layers.length;
  const segByLayer: { from: number; count: number }[][] = Array.from({ length: L }, () => []);
  lbLayers.forEach((r, i) => segByLayer[lbLayerMap[i]].push({ from: r.firstSegment, count: r.segmentCount }));
  let totalSegs = extraCount;
  for (const r of lbLayers) totalSegs += r.segmentCount;
  const segs = new Float32Array(totalSegs * 4);
  const cols = new Uint8Array(totalSegs * 6);
  const items = new Uint32Array(totalSegs);
  let w = 0;
  for (let li = 0; li < L; li++) {
    const start = w;
    for (const { from, count } of segByLayer[li]) {
      segs.set(lbSegs.subarray(from * 4, (from + count) * 4), w * 4);
      cols.set(lbCols.subarray(from * 6, (from + count) * 6), w * 6);
      items.set(lbItems.subarray(from, from + count), w);
      w += count;
    }
    let hatchStart = w;
    for (const [es, ec] of [[extraSegs[li] ?? [], extraCols[li] ?? []], [hSegs[li] ?? [], hCols[li] ?? []]]) {
      hatchStart = w;
      for (let i = 0, j = 0; i < es.length; i += 4, j += 3) {
        segs[w * 4] = es[i]; segs[w * 4 + 1] = es[i + 1]; segs[w * 4 + 2] = es[i + 2]; segs[w * 4 + 3] = es[i + 3];
        cols[w * 6] = cols[w * 6 + 3] = ec[j];
        cols[w * 6 + 1] = cols[w * 6 + 4] = ec[j + 1];
        cols[w * 6 + 2] = cols[w * 6 + 5] = ec[j + 2];
        items[w] = 0xffffffff;
        w++;
      }
    }
    layers[li].segStart = start;
    layers[li].segCount = w - start;
    layers[li].hatchSegs = w - hatchStart;
  }
  let triVerts = 0;
  for (const t of tris) triVerts += t.length / 2;
  for (const t of hTris) if (t) triVerts += t.length / 2;
  const triPos = new Float32Array(triVerts * 2);
  const triCol = new Uint8Array(triVerts * 3);
  let tv = 0;
  for (let li = 0; li < L; li++) {
    const t = tris[li] ?? [], c = triCols[li] ?? [];
    layers[li].triStart = tv;
    triPos.set(t, tv * 2);
    triCol.set(c, tv * 3);
    tv += t.length / 2;
    const ht = hTris[li] ?? [], hc = hTriCols[li] ?? [];
    triPos.set(ht, tv * 2);
    triCol.set(hc, tv * 3);
    tv += ht.length / 2;
    layers[li].hatchTris = ht.length / 2;
    layers[li].triCount = tv - layers[li].triStart;
  }

  const extents = robustExtents(segs, triPos, texts);
  for (const im of images) {
    for (const [x, y] of [[im.x, im.y], [im.x + im.ux + im.vx, im.y + im.uy + im.vy]]) {
      extents.minX = Math.min(extents.minX, x); extents.maxX = Math.max(extents.maxX, x);
      extents.minY = Math.min(extents.minY, y); extents.maxY = Math.max(extents.maxY, y);
    }
  }
  let stats: any;
  try { stats = doc.stats(model); } catch { stats = { entities: 0, kinds: {} }; }
  progress(100, 'done');
  const scene: CadScene = {
    kind: '2d',
    name,
    format: info.format,
    version: info.version ?? '',
    units: info.units ?? 'unitless',
    metersPerUnit: info.metersPerUnit ?? null,
    unitGuess: guessUnits(info.units ?? 'unitless', doorLeafRadii(lbSegs, doorArcs), texts.map((t) => t.h)),
    origin,
    segs, segColors: cols, segItems: items, itemKind, kindNames,
    triPos, triColors: triCol,
    texts, layers, extents,
    stats: { entities: stats.entities, kinds: stats.kinds, segments: totalSegs, triangles: triVerts / 3, texts: texts.length, ms: Date.now() - t0 },
    warnings,
    models: (info.models ?? []).map((m: any) => m.name),
    images,
    xrefs,
    layouts: [],
    model,
    textStyles,
  };
  // model entity per item: first index of its path
  const itemEnt = new Uint32Array(itemKind.length);
  for (let k = 0; k < itemEnt.length; k++) itemEnt[k] = auxItems.pathLength[k] ? auxItems.paths[auxItems.pathStart[k]] : 0xffffffff;
  scene.itemEnt = itemEnt;
  const withItems = new Set<number>(itemEnt);
  const eb: number[] = [];
  for (const [e, b] of entBox) if (!withItems.has(e) && Number.isFinite(b[0])) eb.push(e, b[0], b[1], b[2], b[3]);
  scene.entBoxes = new Float64Array(eb);
  const aux: StyleAux = { model, ...auxItems, lbLayerNames: lbLayers.map((r) => r.name ?? '0'), sceneLayerNames: layers.map((l) => l.name) };
  return { scene, aux };
}

function props(e: any, suffix: string): any {
  const p = e.props ?? {};
  for (const k of Object.keys(p)) if (k.endsWith('.' + suffix) || k === suffix) return p[k];
  return undefined;
}
function num(v: any): number | undefined { return typeof v === 'number' && Number.isFinite(v) ? v : undefined; }

/** Extents that ignore far-away strays (XLINE/RAY, points at 1e9 ...). */
export function robustExtents(segs: Float32Array, tri: Float32Array, texts: CadText[]) {
  const xs: number[] = [], ys: number[] = [];
  const nSeg = segs.length / 2;
  const stride = Math.max(1, Math.floor((nSeg + tri.length / 2) / 200_000));
  for (let i = 0; i < segs.length; i += 2 * stride) { xs.push(segs[i]); ys.push(segs[i + 1]); }
  // points along long lines too, so a long axis or border weighs by its length, not by its two ends
  let total = 0;
  for (let i = 0; i + 3 < segs.length; i += 4 * stride) total += Math.hypot(segs[i + 2] - segs[i], segs[i + 3] - segs[i + 1]);
  const step = total / 60_000;
  if (step > 0) {
    for (let i = 0; i + 3 < segs.length; i += 4 * stride) {
      const x1 = segs[i], y1 = segs[i + 1], x2 = segs[i + 2], y2 = segs[i + 3];
      const k = Math.min(400, Math.floor(Math.hypot(x2 - x1, y2 - y1) / step));
      for (let j = 1; j < k; j++) { xs.push(x1 + ((x2 - x1) * j) / k); ys.push(y1 + ((y2 - y1) * j) / k); }
    }
  }
  for (let i = 0; i < tri.length; i += 2 * stride) { xs.push(tri[i]); ys.push(tri[i + 1]); }
  for (const t of texts) { xs.push(t.x); ys.push(t.y); }
  if (!xs.length) return { minX: -10, minY: -10, maxX: 10, maxY: 10 };
  const q = (a: number[], f: number) => { const s = a.slice().sort((p, r) => p - r); return s[Math.min(s.length - 1, Math.max(0, Math.floor(f * (s.length - 1))))]; };
  const x0 = q(xs, 0.005), x1 = q(xs, 0.995), y0 = q(ys, 0.005), y1 = q(ys, 0.995);
  const pad = Math.max(x1 - x0, y1 - y0, 1e-6) * 0.6;
  const bx0 = x0 - pad, bx1 = x1 + pad, by0 = y0 - pad, by1 = y1 + pad;
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  const take = (x: number, y: number) => {
    if (x < bx0 || x > bx1 || y < by0 || y > by1) return;
    if (x < minX) minX = x; if (x > maxX) maxX = x; if (y < minY) minY = y; if (y > maxY) maxY = y;
  };
  for (let i = 0; i < segs.length; i += 2) take(segs[i], segs[i + 1]);
  for (let i = 0; i < tri.length; i += 2) take(tri[i], tri[i + 1]);
  for (const t of texts) take(t.x, t.y);
  if (!Number.isFinite(minX)) return { minX: x0, minY: y0, maxX: x1, maxY: y1 };
  return { minX, minY, maxX, maxY };
}

export { ACI };

/** radii of quarter arcs that have a door leaf: a line from the arc centre as long as the radius */
export function doorLeafRadii(segs: Float32Array, arcs: [number, number, number][]): number[] {
  if (arcs.length < 3) return [];
  const rs = arcs.map((a) => a[2]).sort((a, b) => a - b);
  const q = Math.max(1e-9, rs[rs.length >> 1] * 0.04);
  const cells = new Map<string, number[]>();
  arcs.forEach((a, i) => { const k = `${Math.round(a[0] / q)},${Math.round(a[1] / q)}`; const l = cells.get(k); l ? l.push(i) : cells.set(k, [i]); });
  const hit = new Uint8Array(arcs.length);
  const test = (x: number, y: number, ox2: number, oy2: number) => {
    const gx = Math.round(x / q), gy = Math.round(y / q);
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
      const l = cells.get(`${gx + dx},${gy + dy}`);
      if (!l) continue;
      for (const i of l) {
        const [cx, cy, r] = arcs[i];
        if (Math.hypot(x - cx, y - cy) > r * 0.05) continue;
        const len = Math.hypot(ox2 - cx, oy2 - cy);
        if (len > r * 0.85 && len < r * 1.15) hit[i] = 1;
      }
    }
  };
  for (let i = 0; i < segs.length; i += 4) { test(segs[i], segs[i + 1], segs[i + 2], segs[i + 3]); test(segs[i + 2], segs[i + 3], segs[i], segs[i + 1]); }
  return arcs.filter((_, i) => hit[i]).map((a) => a[2]);
}

/**
 * Hatch loop edges on a mirrored plane (normal −Z), as the reader gives them: points already in
 * world coordinates, but arc and ellipse angles and polyline bulges still as seen on the plane.
 * Mirroring turns an angle θ into π − θ (an ellipse parameter t into −t with its axis mirrored)
 * and reverses the direction.
 */
export function mirrorLoopEdges(loop: { edges: any[] }): { edges: any[] } {
  const edges = (loop.edges ?? []).map((e: any) => {
    if (e.type === 'arc') {
      const ccw = e.ccw !== false;
      const s0 = ccw ? e.start_angle : -e.start_angle, s1 = ccw ? e.end_angle : -e.end_angle;
      const w0 = Math.PI - s0, w1 = Math.PI - s1, nccw = !ccw;
      return { ...e, ccw: nccw, start_angle: nccw ? w0 : -w0, end_angle: nccw ? w1 : -w1 };
    }
    if (e.type === 'ellipse') {
      const ccw = e.ccw !== false;
      const s0 = ccw ? e.start_param : -e.start_param, s1 = ccw ? e.end_param : -e.end_param;
      const w0 = -s0, w1 = -s1, nccw = !ccw;
      return { ...e, ccw: nccw, major_axis: { ...e.major_axis, x: -e.major_axis.x }, start_param: nccw ? w0 : -w0, end_param: nccw ? w1 : -w1 };
    }
    if (e.type === 'polyline') return { ...e, vertices: (e.vertices ?? []).map((v: any) => ({ ...v, bulge: -(v.bulge || 0) })) };
    return e;
  });
  return { ...loop, edges };
}
