/// <reference lib="webworker" />
import init, { read, detect, CadDocument } from 'cadkit-wasm/web';
import { normalizeIds, toIds, replay, type EditOp, type EditOpIn } from './edit';
import { addDimsToJson } from './dimJson';
import wasmUrl from 'cadkit-wasm/cadkit_wasm_bg.wasm?url';
import { buildCadSceneAux } from './buildScene';
import { computeStyles, readTables, type StyleAux, type StyleResult } from './styles';
import { complexSpec, applyComplexLinetypes } from './complexLt';
import { dimStylesFromDxf, dimStylesFromDoc } from './dimStyles';
import { layoutList, buildLayout } from './layouts';
import type { CadScene } from './types';
import { ensureShxFonts } from './shxFonts';

let ready: Promise<unknown> | null = null;
let doc: any = null;
let origin: [number, number] = [0, 0];
let aux: StyleAux | null = null;
let tables: any = null;
let stylesCache: StyleResult | null = null;
let dimStylesKeep: any[] = [];
let xrefBlocks = new Map<string, string | null>();
// editing: JSON of the drawing as opened, and the edits applied on top of it
let baseJson: any = null;
let curJson: any = null;
let curOps: EditOp[] = [];
let openModel = 0;
let openOpts: { name: string; background: [number, number, number] } = { name: '', background: [14, 15, 16] };

/** draw complex linetypes (batting, zigzag, GAS…) as geometry when the drawing uses any */
function withComplex(scene: CadScene) {
  stylesCache = null;
  try {
    const t = getTables();
    if (!aux || !(t?.linetypes ?? []).some((lt: any) => complexSpec(lt))) return scene;
    const st = computeStyles(doc, aux, t);
    stylesCache = st;
    const ic = st.itemComplex, specs = st.complexSpecs ?? [];
    if (ic && specs.length) applyComplexLinetypes(scene, (it) => (it < ic.length && ic[it] >= 0 ? specs[ic[it]] : undefined), (it) => st.itemLts[it] || 1);
  } catch { /* plain dashes then */ }
  return scene;
}

function rebuild(id: number) {
  const r = buildCadSceneAux(doc, openOpts.name, { background: openOpts.background, xrefBlocks, origin, onProgress: (pct, stage) => post({ id, type: 'progress', pct, stage }) });
  aux = r.aux; tables = null;
  const scene = withComplex(r.scene);
  scene.layouts = layoutList(doc);
  scene.dimStyles = dimStylesKeep;
  origin = scene.origin;
  return scene;
}

const post = (m: any, t?: Transferable[]) => (self as unknown as Worker).postMessage(m, t ?? []);

function describe(e: any): string {
  if (!e) return 'unknown error';
  if (e.kind) return `${e.kind}: ${e.message ?? ''}`;
  return e.message ?? String(e);
}
const sceneTransfers = (s: CadScene): Transferable[] => [s.segs.buffer, s.segColors.buffer, s.segItems.buffer, s.itemKind.buffer, s.triPos.buffer, s.triColors.buffer, ...(s.itemEnt ? [s.itemEnt.buffer] : []), ...(s.entBoxes ? [s.entBoxes.buffer] : [])];

function getTables() { return (tables ??= readTables(doc)); }

self.onmessage = async (ev: MessageEvent) => {
  const msg = ev.data;
  const id = msg.id;
  try {
    if (!ready) ready = init({ module_or_path: wasmUrl });
    await ready;
    if (msg.type === 'open') {
      if (doc) { try { doc.free(); } catch {} doc = null; }
      aux = null; tables = null; xrefBlocks = new Map(); baseJson = null; curJson = null; curOps = [];
      openOpts = { name: msg.name, background: msg.background ?? [14, 15, 16] };
      post({ id, type: 'progress', pct: 5, stage: 'read' });
      const bytes = new Uint8Array(msg.buffer);
      const fmt = detect(bytes);
      if (!fmt) throw new Error('not-cad');
      doc = read(bytes);
      post({ id, type: 'progress', pct: 15, stage: 'parsed' });
      try { for (const b of doc.blocks()) if (b.isXref) xrefBlocks.set(b.name, b.xrefPath ?? null); } catch {}
      // the old Arabic SHX fonts the text styles ask for, from the ones built in
      try {
        const c = doc.clone();
        let names: string[] = [];
        try { c.retainKinds([]); names = (c.toJSON()?.text_styles ?? []).flatMap((s: any) => [s.font, s.bigfont, s.big_font, ...Object.entries(s.props ?? {}).filter(([k]) => /big_?font/i.test(k)).map(([, v]) => v)].filter((v) => typeof v === 'string' && v)); } finally { c.free(); }
        if (names.length) await ensureShxFonts(names, msg.fontBase ?? '');
      } catch { /* drawn with the app font then */ }
      const r = buildCadSceneAux(doc, msg.name, {
        background: msg.background ?? [14, 15, 16],
        xrefBlocks,
        onProgress: (pct, stage) => post({ id, type: 'progress', pct, stage }),
      });
      aux = r.aux;
      const scene = withComplex(r.scene);
      try {
        const fromDoc = dimStylesFromDoc(doc, 0, getTables()?.props ?? {});
        const table = fmt === 'dxf' ? dimStylesFromDxf(bytes) : [];
        const names = new Set(table.map((x) => x.name));
        scene.dimStyles = [...table, ...fromDoc.filter((x) => !names.has(x.name))];
        dimStylesKeep = scene.dimStyles;
      } catch { scene.dimStyles = []; }
      scene.layouts = layoutList(doc);
      origin = scene.origin;
      post({ id, type: 'scene', scene }, sceneTransfers(scene));
    } else if (msg.type === 'edit') {
      // msg.ops: the full list of edits to keep (ids); msg.add: one new edit by entity index
      if (!doc) throw new Error('no-doc');
      post({ id, type: 'progress', pct: 10, stage: 'edit' });
      if (!baseJson) { baseJson = doc.toJSON(); normalizeIds(baseJson); curJson = baseJson; }
      const ops: EditOp[] = (msg.ops ?? []).slice();
      if (msg.add) {
        openModel = msg.model ?? 0;
        const add = toIds(curJson, msg.model ?? 0, msg.add as EditOpIn);
        if (add.ids.length || add.t === 'add') ops.push(add);
      }
      curOps = ops;
      curJson = ops.length ? replay(CadDocument as any, baseJson, msg.model ?? 0, ops) : baseJson;
      const next = CadDocument.fromJsonString(JSON.stringify(curJson));
      try { doc.free(); } catch {}
      doc = next;
      const scene = rebuild(id);
      post({ id, type: 'edited', scene, ops }, sceneTransfers(scene));
    } else if (msg.type === 'ent') {
      // one model entity as JSON (absolute coordinates), for TRIM / OFFSET / FILLET / text edits
      if (!doc) throw new Error('no-doc');
      if (!baseJson) { baseJson = doc.toJSON(); normalizeIds(baseJson); curJson = baseJson; }
      const list = curJson.models?.[msg.model ?? 0]?.entities ?? [];
      const out = (msg.indexes as number[]).map((i) => list[i] ?? null);
      post({ id, type: 'ent', ents: out });
    } else if (msg.type === 'qprops') {
      // every model entity with the properties Quick Select filters on
      if (!doc) throw new Error('no-doc');
      const cols: Record<string, string[]> = { kind: [], layer: [], color: [], linetype: [], lw: [], block: [], text: [], style: [] };
      let offset: number | null = 0, guard = 0;
      const colorOf = (c: any) => !c || c.type === 'by_layer' ? 'ByLayer' : c.type === 'by_block' ? 'ByBlock' : c.type === 'aci' ? String(c.index) : c.type === 'rgb' ? `#${[c.r, c.g, c.b].map((x: number) => x.toString(16).padStart(2, '0')).join('')}` : '';
      const lwOf = (w: any) => !w || w.type === 'by_layer' ? 'ByLayer' : w.type === 'by_block' ? 'ByBlock' : w.type === 'default' ? 'Default' : w.type === 'millimeters' ? (w.value as number).toFixed(2) : '';
      while (offset !== null && guard++ < 100_000) {
        const page: any = doc.entities(msg.model ?? 0, { offset, limit: 5000, maxOutputBytes: 128 << 20 });
        for (const { index, entity: e } of page.entities) {
          const k = e.kind ?? {};
          cols.kind[index] = k.type ?? '';
          cols.layer[index] = e.layer ?? '0';
          cols.color[index] = colorOf(e.color);
          cols.linetype[index] = e.linetype ?? 'ByLayer';
          cols.lw[index] = lwOf(e.lineweight);
          cols.block[index] = k.type === 'insert' ? String(k.block ?? '') : '';
          cols.text[index] = k.type === 'text' ? String(k.value ?? '') : k.type === 'm_text' ? String(k.plain ?? k.value ?? '') : k.type === 'dimension' ? String(k.text ?? '') : '';
          cols.style[index] = k.type === 'dimension' ? String(k.style ?? '') : (k.type === 'text' || k.type === 'm_text') ? String(k.style ?? '') : '';
        }
        offset = page.next;
      }
      post({ id, type: 'qprops', cols });
    } else if (msg.type === 'styles') {
      if (!doc || !aux) throw new Error('no-doc');
      const st = stylesCache ?? computeStyles(doc, aux, getTables());
      stylesCache = null;
      post({ id, type: 'styles', styles: st }, [st.itemLw.buffer, st.itemLt.buffer, st.itemLts.buffer, st.layerLw.buffer, ...(st.itemComplex ? [st.itemComplex.buffer] : [])]);
    } else if (msg.type === 'layout') {
      if (!doc) throw new Error('no-doc');
      const layout = buildLayout(doc, msg.model, msg.name ?? 'Layout', msg.background ?? [14, 15, 16], xrefBlocks, getTables());
      post({ id, type: 'layout', layout }, sceneTransfers(layout.scene));
    } else if (msg.type === 'xref') {
      const bytes = new Uint8Array(msg.buffer);
      if (!detect(bytes)) throw new Error('not-cad');
      const d2 = read(bytes);
      try {
        const r = buildCadSceneAux(d2, msg.name, { background: msg.background ?? [14, 15, 16] });
        post({ id, type: 'scene', scene: r.scene }, sceneTransfers(r.scene));
      } finally { try { d2.free(); } catch {} }
    } else if (msg.type === 'pick') {
      if (!doc) throw new Error('no-doc');
      const x = msg.x + origin[0], y = msg.y + origin[1];
      const hit = doc.pick(0, x, y, { tolerance: msg.tolerance });
      let entity: any = null;
      if (hit) {
        try { entity = doc.entity(0, hit.modelPath ?? hit.path); } catch { entity = null; }
      }
      post({ id, type: 'pick', hit, entity: entity ? slim(entity) : null });
    } else if (msg.type === 'toDxf') {
      if (!doc) throw new Error('no-doc');
      let out: Uint8Array;
      const extra = msg.extra as { blocks: any[]; entities: any[] } | undefined;
      const hasVis = curOps.some((o) => o.t === 'vis');
      if (hasVis || extra?.entities?.length) {
        // hidden objects are a screen setting: the exported drawing keeps them; OWLCAD dimensions go in as DIMENSION entities
        let json: any;
        if (baseJson) json = hasVis ? replay(CadDocument as any, baseJson, openModel, curOps.filter((o) => o.t !== 'vis')) : structuredClone(curJson);
        else json = doc.toJSON();
        if (extra?.entities?.length) addDimsToJson(json, msg.model ?? 0, extra);
        const ex = CadDocument.fromJsonString(JSON.stringify(json));
        try { out = (ex as any).toDxfBytes('R2018'); } finally { try { ex.free(); } catch {} }
      } else out = doc.toDxfBytes('R2018');
      post({ id, type: 'bytes', bytes: out }, [out.buffer]);
    } else if (msg.type === 'close') {
      if (doc) { try { doc.free(); } catch {} doc = null; }
      aux = null; tables = null;
      post({ id, type: 'closed' });
    }
  } catch (e: any) {
    post({ id, type: 'error', message: describe(e) });
  }
};

function slim(e: any) {
  // keep it small: drop block contents, cap arrays
  const k = { ...e.kind };
  for (const key of Object.keys(k)) {
    if (Array.isArray(k[key]) && k[key].length > 64) k[key] = `${k[key].length} items`;
  }
  return { ...e, kind: k, raw: undefined };
}
