/** Adds OWLCAD dimensions (from dimExport) to a drawing's JSON; kept apart so the worker needs no viewer code. */
export const DIM_LAYER = 'OWLCAD-DIM';

/** put the dimensions into a drawing's JSON: new layer, blocks and entities with fresh ids */
export function addDimsToJson(json: any, model: number, add: { blocks: any[]; entities: any[] }) {
  if (!add.entities.length) return json;
  let max = 0;
  const bump = (e: any) => { if (typeof e.id === 'number') max = Math.max(max, e.id); };
  for (const m of json.models) for (const e of m.entities ?? []) bump(e);
  for (const b of json.blocks ?? []) { bump(b); for (const e of b.entities ?? []) bump(e); }
  for (const b of add.blocks) { b.id = ++max; for (const e of b.entities) e.id = ++max; }
  for (const e of add.entities) e.id = ++max;
  // every layer the new entities use exists (OWLCAD-DIM, OWLCAD-MARKUP)
  const used = new Set(add.entities.map((e) => e.layer).filter(Boolean));
  for (const name of used) if (!json.layers.some((l: any) => l.name === name)) {
    json.layers.push({ name, color: { type: 'aci', index: name === DIM_LAYER ? 3 : 1 }, linetype: 'Continuous', lineweight: { type: 'millimeters', value: name === DIM_LAYER ? 0.18 : 0.35 }, visible: true, frozen: false, locked: false, plottable: true, description: null, props: {} });
  }
  json.blocks = [...(json.blocks ?? []), ...add.blocks];
  json.models[model].entities.push(...add.entities);
  return json;
}
