/** Editing the real drawing: delete, move, copy, rotate, scale, change layer / colour / lineweight.
 * Edits are a list of ops keyed by entity id, replayed on the document's JSON, so undo is
 * "replay one fewer" and DXF export carries every edit. Geometry goes through cadkit's own
 * transform, so every entity kind (inserts, hatches, text, dimensions…) moves correctly. */

export type EntColor = { type: 'by_layer' } | { type: 'by_block' } | { type: 'aci'; index: number };
export type EntLw = { type: 'by_layer' } | { type: 'millimeters'; value: number };
export interface XformSpec { translate?: [number, number]; rotateZ?: number; scale?: number; origin?: [number, number]; /** row-major 3x4 affine matrix (MIRROR) */ matrix?: number[] }

export type EditOp =
  | { t: 'del'; ids: number[] }
  | { t: 'xf'; ids: number[]; spec: XformSpec }
  | { t: 'copy'; ids: number[]; spec: XformSpec }
  | { t: 'prop'; ids: number[]; layer?: string; color?: EntColor; lw?: EntLw }
  /** hide / show on screen only (left out of an export) */
  | { t: 'vis'; ids: number[]; show: boolean }
  /** new entities (LINE, PLINE, CIRCLE, TEXT…) */
  | { t: 'add'; ids: number[]; items: any[] }
  /** entities replaced by others (TRIM, FILLET, explode…) */
  | { t: 'replace'; ids: number[]; items: any[] }
  /** blocks broken into their pieces, one level (EXPLODE) */
  | { t: 'explode'; ids: number[] };

/** an op as the viewer sends it: entity indices in the document as shown now */
export type EditOpIn =
  | { t: 'del'; ents: number[] }
  | { t: 'xf'; ents: number[]; spec: XformSpec }
  | { t: 'copy'; ents: number[]; spec: XformSpec }
  | { t: 'prop'; ents: number[]; layer?: string; color?: EntColor; lw?: EntLw }
  | { t: 'vis'; ents: number[]; show: boolean }
  | { t: 'add'; ents?: number[]; items: any[] }
  | { t: 'replace'; ents: number[]; items: any[] }
  | { t: 'explode'; ents: number[] };

export interface CadModule { fromJsonString(text: string): any }

/** the inserts broken into their pieces (one level), in world coordinates, through cadkit's own expansion */
function exploded(CadDocument: CadModule, json: any, model: number, list: any[]): any[] {
  const ins = list.filter((e) => e?.kind?.type === 'insert');
  if (!ins.length) return list;
  const tmp = { ...json, models: json.models.map((m: any, i: number) => ({ ...m, entities: i === model ? ins : [] })) };
  const d = CadDocument.fromJsonString(JSON.stringify(tmp));
  try {
    d.explodeInserts({ maxDepth: 1, maxEntities: 200_000 });
    return [...list.filter((e) => e?.kind?.type !== 'insert'), ...(d.toJSON().models[model].entities as any[])];
  } finally { try { d.free(); } catch { /* ignore */ } }
}

/** give every entity of every model a unique id (some readers leave them empty) */
export function normalizeIds(json: any) {
  let max = 0;
  const seen = new Set<number>();
  for (const m of json.models ?? []) for (const e of m.entities ?? []) if (typeof e.id === 'number') max = Math.max(max, e.id);
  for (const m of json.models ?? []) for (const e of m.entities ?? []) {
    if (typeof e.id !== 'number' || seen.has(e.id)) e.id = ++max;
    seen.add(e.id);
  }
}

export function toIds(json: any, model: number, op: EditOpIn): EditOp {
  const ents = json.models?.[model]?.entities ?? [];
  const ids = [...new Set(op.ents ?? [])].filter((i) => i >= 0 && i < ents.length).map((i) => ents[i].id as number);
  const { ents: _drop, ...rest } = op as any;
  return { ...rest, ids } as EditOp;
}

function transformed(CadDocument: CadModule, json: any, model: number, list: any[], spec: XformSpec): any[] {
  if (!list.length) return [];
  const tmp = { ...json, models: json.models.map((m: any, i: number) => ({ ...m, entities: i === model ? list : [] })) };
  const d = CadDocument.fromJsonString(JSON.stringify(tmp));
  try {
    let s: any = {};
    if (spec.matrix) s = { matrix: spec.matrix };
    else if (spec.scale && spec.scale !== 1) s.scale = spec.scale;
    if (!spec.matrix) {
      if (spec.rotateZ) s.rotateZ = spec.rotateZ;
      if (spec.translate) s.translate = spec.translate;
      if (spec.origin) s.origin = spec.origin;
    }
    d.transform(s);
    const out = d.toJSON().models[model].entities as any[];
    // keep ids / colours exactly as they were; only geometry changes
    return out.map((e, i) => ({ ...e, id: list[i]?.id ?? e.id }));
  } finally { try { d.free(); } catch { /* ignore */ } }
}

/** apply ops to a deep copy of the base JSON */
export function replay(CadDocument: CadModule, base: any, model: number, ops: EditOp[]): any {
  const json = structuredClone(base);
  const m = json.models?.[model];
  if (!m) return json;
  let maxId = 0;
  for (const mm of json.models) for (const e of mm.entities ?? []) maxId = Math.max(maxId, e.id ?? 0);
  for (const op of ops) {
    const set = new Set(op.ids);
    const pickIdx = (): number[] => { const r: number[] = []; m.entities.forEach((e: any, i: number) => { if (set.has(e.id)) r.push(i); }); return r; };
    if (op.t === 'add' || op.t === 'replace') {
      for (const it of op.items) if (it.layer && !json.layers.some((l: any) => l.name === it.layer)) json.layers.push({ name: it.layer, color: { type: 'aci', index: 7 }, linetype: 'Continuous', lineweight: { type: 'default' }, visible: true, frozen: false, locked: false, plottable: true, description: null, props: {} });
    }
    if (op.t === 'add') {
      for (const it of op.items) m.entities.push({ ...structuredClone(it), id: ++maxId });
    } else if (op.t === 'replace') {
      const at = m.entities.findIndex((e: any) => set.has(e.id));
      m.entities = m.entities.filter((e: any) => !set.has(e.id));
      const items = op.items.map((it) => ({ ...structuredClone(it), id: ++maxId }));
      m.entities.splice(at < 0 ? m.entities.length : Math.min(at, m.entities.length), 0, ...items);
    } else if (op.t === 'explode') {
      const idx = pickIdx();
      if (!idx.length) continue;
      const parts = exploded(CadDocument, json, model, idx.map((i) => m.entities[i]));
      const at = idx[0];
      m.entities = m.entities.filter((e: any) => !set.has(e.id));
      m.entities.splice(Math.min(at, m.entities.length), 0, ...parts.map((e) => ({ ...e, id: ++maxId })));
    } else if (op.t === 'vis') {
      for (const i of pickIdx()) m.entities[i].visible = op.show;
    } else if (op.t === 'del') {
      m.entities = m.entities.filter((e: any) => !set.has(e.id));
    } else if (op.t === 'prop') {
      for (const i of pickIdx()) {
        const e = m.entities[i];
        if (op.layer) e.layer = op.layer;
        if (op.color) e.color = op.color;
        if (op.lw) e.lineweight = op.lw;
      }
      if (op.layer && !json.layers.some((l: any) => l.name === op.layer)) {
        json.layers.push({ name: op.layer, color: { type: 'aci', index: 7 }, linetype: 'Continuous', lineweight: { type: 'default' }, visible: true, frozen: false, locked: false, plottable: true, description: null, props: {} });
      }
    } else {
      const idx = pickIdx();
      const moved = transformed(CadDocument, json, model, idx.map((i) => m.entities[i]), op.spec);
      if (op.t === 'xf') idx.forEach((i, k) => { if (moved[k]) m.entities[i] = moved[k]; });
      else for (const e of moved) m.entities.push({ ...e, id: ++maxId });
    }
  }
  return json;
}

/** short Arabic-free label of an op for the history list */
export function opName(op: EditOp | EditOpIn): string {
  return op.t;
}
