/**
 * Lineweight and linetype of every drawn item, resolved the AutoCAD way:
 * ByLayer → the (effective) layer, ByBlock → the block reference, Default → LWDEFAULT.
 * Runs after the scene is on screen so it never slows the first picture.
 */

import { complexSpec, type ComplexSpec } from './complexLt';

export interface StyleAux {
  model: number;
  /** from lineBuffer().items() */
  pathStart: Uint32Array;
  pathLength: Uint32Array;
  paths: Uint32Array;
  itemLayer: Uint32Array; // index into lbLayerNames
  lbLayerNames: string[];
  sceneLayerNames: string[];
}

export interface StyleResult {
  /** lineweight per item in 1/100 mm (0..211) */
  itemLw: Uint8Array;
  /** linetype index per item (0 = continuous) */
  itemLt: Uint8Array;
  /** LTSCALE × entity linetype scale per item */
  itemLts: Float32Array;
  /** lineweight per scene layer (1/100 mm), for hatch / walker geometry */
  layerLw: Uint8Array;
  /** linetype patterns, index 0 continuous; at most 16 */
  linetypes: { name: string; pattern: number[] }[];
  lwDisplay: boolean;
  ltscale: number;
  /** layer name → {lw, lt name} for the layer list */
  layerInfo: Record<string, { lw: number; lt: string }>;
  /** per item: index into complexSpecs, or -1 (complex linetypes drawn as geometry) */
  itemComplex?: Int16Array;
  complexSpecs?: ComplexSpec[];
}

interface Compact { lw: number; lt: string; lts: number; layer: string; block?: string; kids?: Compact[] }

const DEFAULT_LW = 25;

function lwCode(lw: any, byLayer: number, byBlock: number): number {
  if (!lw || lw.type === 'by_layer') return byLayer;
  if (lw.type === 'by_block') return byBlock;
  if (lw.type === 'millimeters' && typeof lw.value === 'number') return Math.max(0, Math.min(211, Math.round(lw.value * 100)));
  return DEFAULT_LW;
}

function prop(props: any, suffix: string): any {
  if (!props) return undefined;
  for (const k of Object.keys(props)) if (k === suffix || k.endsWith('.' + suffix) || k.endsWith('$' + suffix)) return props[k];
  return undefined;
}

function compact(e: any): Compact {
  const k = e.kind ?? {};
  const c: Compact = {
    lw: e.lineweight?.type === 'millimeters' ? -1000 - Math.round((e.lineweight.value ?? 0.25) * 100) : e.lineweight?.type === 'by_block' ? -2 : e.lineweight?.type === 'default' ? -3 : -1,
    lt: e.linetype ?? 'BYLAYER',
    lts: typeof prop(e.props, 'linetype_scale') === 'number' ? prop(e.props, 'linetype_scale') : 1,
    layer: e.layer ?? '0',
  };
  if (k.type === 'insert') c.block = k.block;
  else if (k.type === 'dimension' && k.block) c.block = k.block;
  else if (k.type === 'group') c.kids = (k.children ?? []).map(compact);
  return c;
}

/** layers, linetypes and header variables without the entities */
export function readTables(doc: any): any {
  try {
    const c = doc.clone();
    try { c.retainKinds([]); const j = c.toJSON(); return { layers: j.layers ?? [], linetypes: j.linetypes ?? [], props: j.props ?? {}, blocks: (j.blocks ?? []).map((b: any) => ({ name: b.name, is_xref: b.is_xref, xref_path: b.xref_path })) }; } finally { c.free(); }
  } catch { return null; }
}
export function headerValue(tables: any, name: string) { return prop(tables?.props, name); }

export function computeStyles(doc: any, aux: StyleAux, json: any): StyleResult {
  const hdr = json?.props ?? {};
  const ltscale = Number(prop(hdr, 'LTSCALE')) > 0 ? Number(prop(hdr, 'LTSCALE')) : 1;
  const lwDisplay = !!prop(hdr, 'LWDISPLAY');
  const lwDefaultMm = Number(prop(hdr, 'LWDEFAULT'));
  const defLw = Number.isFinite(lwDefaultMm) && lwDefaultMm > 0 ? Math.round(lwDefaultMm > 5 ? lwDefaultMm : lwDefaultMm * 100) : DEFAULT_LW;

  // dashable patterns by upper-case name; the 15 most used become GPU linetypes
  const patterns = new Map<string, { name: string; pattern: number[] }>();
  for (const lt of json?.linetypes ?? []) {
    const pat: number[] = (lt.pattern ?? []).filter((v: any) => typeof v === 'number' && Number.isFinite(v));
    const name = String(lt.name ?? '');
    const up = name.toUpperCase();
    if (!pat.length || !pat.some((v) => v < 0) || up === 'CONTINUOUS' || up === 'BYLAYER' || up === 'BYBLOCK') continue;
    patterns.set(up, { name, pattern: pat.slice(0, 12) });
  }
  const layerLwMap = new Map<string, number>();
  const layerLtMap = new Map<string, string>();
  const layerInfo: Record<string, { lw: number; lt: string }> = {};
  for (const l of json?.layers ?? []) {
    const lw = lwCode(l.lineweight, defLw, defLw);
    layerLwMap.set(l.name, lw);
    layerLtMap.set(l.name, l.linetype ?? 'Continuous');
    layerInfo[l.name] = { lw: lw / 100, lt: l.linetype ?? 'Continuous' };
  }
  const layerLw = (n: string) => layerLwMap.get(n) ?? defLw;
  const layerLt = (n: string) => layerLtMap.get(n) ?? 'Continuous';

  // top-level entities of the model, compact
  const top: Compact[] = [];
  let offset: number | null = 0, guard = 0;
  while (offset !== null && guard++ < 100_000) {
    const page: any = doc.entities(aux.model, { offset, limit: 5000, maxOutputBytes: 128 << 20 });
    for (const { index, entity } of page.entities) top[index] = compact(entity);
    offset = page.next;
  }
  const blockCache = new Map<string, Compact[]>();
  const blockEnts = (name: string): Compact[] => {
    let b = blockCache.get(name);
    if (!b) {
      let raw: any = null;
      try { raw = doc.block(name); } catch { raw = null; }
      b = (raw?.entities ?? []).map(compact);
      blockCache.set(name, b!);
    }
    return b!;
  };

  const n = aux.pathStart.length;
  const itemLw = new Uint8Array(n);
  const itemLt = new Uint8Array(n);
  const itemLtName: string[] = new Array(n);
  const itemLts = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const s = aux.pathStart[i], len = aux.pathLength[i];
    let lw = defLw, lt = 'CONTINUOUS', lts = 1;
    let effLayer = '0';
    let cur: Compact | undefined = top[aux.paths[s]];
    let parentLw = defLw, parentLt = 'CONTINUOUS';
    for (let d = 0; cur && d < len; d++) {
      const L = cur.layer === '0' && d > 0 ? effLayer : cur.layer;
      effLayer = L;
      // lineweight
      if (cur.lw === -1) lw = layerLw(L);
      else if (cur.lw === -2) lw = parentLw;
      else if (cur.lw === -3) lw = defLw;
      else lw = Math.min(211, -cur.lw - 1000);
      // linetype
      const ltn = cur.lt.toUpperCase();
      if (ltn === 'BYLAYER') lt = layerLt(L).toUpperCase();
      else if (ltn === 'BYBLOCK') lt = parentLt;
      else lt = ltn;
      lts = cur.lts;
      if (d === len - 1) break;
      parentLw = lw; parentLt = lt;
      const next = aux.paths[s + d + 1];
      if (cur.block) cur = blockEnts(cur.block)[next];
      else if (cur.kids) cur = cur.kids[next];
      else cur = undefined;
    }
    if (!cur) {
      // path we could not follow: use the item's layer
      const ln = aux.lbLayerNames[aux.itemLayer[i]] ?? '0';
      lw = layerLw(ln); lt = layerLt(ln).toUpperCase();
    }
    itemLw[i] = lw;
    itemLtName[i] = lt;
    itemLts[i] = ltscale * (lts > 0 ? lts : 1);
  }

  const uses = new Map<string, number>();
  for (const nm of itemLtName) if (patterns.has(nm)) uses.set(nm, (uses.get(nm) ?? 0) + 1);
  const linetypes: { name: string; pattern: number[] }[] = [{ name: 'Continuous', pattern: [] }];
  const ltIndex = new Map<string, number>();
  for (const [nm] of [...uses.entries()].sort((a, b) => b[1] - a[1]).slice(0, 15)) {
    ltIndex.set(nm, linetypes.length);
    linetypes.push(patterns.get(nm)!);
  }
  for (let i = 0; i < n; i++) itemLt[i] = ltIndex.get(itemLtName[i]) ?? 0;
  // complex linetypes: drawn as geometry, so their plain dash pattern is switched off
  const complexSpecs: ComplexSpec[] = [];
  const cIdx = new Map<string, number>();
  for (const lt of json?.linetypes ?? []) {
    const sp = complexSpec(lt);
    if (sp) { cIdx.set(String(lt.name).toUpperCase(), complexSpecs.length); complexSpecs.push(sp); }
  }
  const itemComplex = new Int16Array(n).fill(-1);
  if (complexSpecs.length) for (let i = 0; i < n; i++) { const c = cIdx.get(itemLtName[i]); if (c !== undefined) { itemComplex[i] = c; itemLt[i] = 0; } }
  const layerLwArr = new Uint8Array(aux.sceneLayerNames.length);
  aux.sceneLayerNames.forEach((nm, i) => { layerLwArr[i] = layerLw(nm); });
  return { itemLw, itemLt, itemLts, layerLw: layerLwArr, linetypes, lwDisplay, ltscale, layerInfo, itemComplex, complexSpecs };
}

/**
 * Per-segment style buffers for the renderer (main thread).
 * style: [lw (1/100 mm), linetype, 0, 0] bytes; dash: [start distance / scale, 1 / scale].
 */
export function segmentStyles(segs: Float32Array, segItems: Uint32Array, layers: { segStart: number; segCount: number }[], st: StyleResult) {
  const n = segItems.length;
  const style = new Uint8Array(n * 4);
  const dash = new Float32Array(n * 2);
  const layerOf = new Uint16Array(n);
  layers.forEach((L, li) => layerOf.fill(li, L.segStart, L.segStart + L.segCount));
  const period = st.linetypes.map((l) => l.pattern.reduce((a, v) => a + Math.abs(v), 0) || 1);
  let acc = 0;
  let prevItem = -1, px = NaN, py = NaN;
  for (let i = 0; i < n; i++) {
    const it = segItems[i];
    const x1 = segs[i * 4], y1 = segs[i * 4 + 1], x2 = segs[i * 4 + 2], y2 = segs[i * 4 + 3];
    let lw: number, lt: number, lts: number;
    if (it === 0xffffffff || it >= st.itemLw.length) { lw = st.layerLw[layerOf[i]] ?? 25; lt = 0; lts = 1; }
    else { lw = st.itemLw[it]; lt = st.itemLt[it]; lts = st.itemLts[it] || 1; }
    style[i * 4] = lw;
    style[i * 4 + 1] = lt;
    if (it !== prevItem || Math.abs(x1 - px) > 1e-6 * (Math.abs(px) + 1) || Math.abs(y1 - py) > 1e-6 * (Math.abs(py) + 1)) acc = 0;
    const inv = 1 / lts;
    dash[i * 2] = lt ? (acc * inv) % period[lt] : 0;
    dash[i * 2 + 1] = inv;
    acc += Math.hypot(x2 - x1, y2 - y1);
    prevItem = it; px = x2; py = y2;
  }
  return { style, dash };
}
