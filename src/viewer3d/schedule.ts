/**
 * Schedules from the model's element index (like Revit's schedule views), with the user's own
 * parameter values laid over the file's. The model file itself is never changed.
 */
import type { BimIndex, BimElement, Prop } from './bimIndex';
import { propValue } from './bimIndex';

/** parameter values the user set in OWLCAD: `${elementId}\u0001${name}` → value */
export type ParamOverrides = Record<string, string>;
export const ovKey = (id: number, name: string) => `${id}\u0001${name}`;

const KEY = (fileKey: string) => `owlcad.params.${fileKey}`;
export function loadOverrides(fileKey: string): ParamOverrides {
  try { return JSON.parse(localStorage.getItem(KEY(fileKey)) ?? '{}') ?? {}; } catch { return {}; }
}
export function saveOverrides(fileKey: string, ov: ParamOverrides) {
  try { localStorage.setItem(KEY(fileKey), JSON.stringify(ov)); } catch { /* storage full */ }
}

/** built-in columns; anything else is a parameter name */
export const BASE_COLS = ['Family', 'Type', 'Level', 'Mark', 'Count'] as const;

export function categories(ix: BimIndex): { name: string; n: number }[] {
  const out: { name: string; n: number }[] = [];
  for (const [k, ids] of ix.groups) if (k.startsWith('c|')) out.push({ name: k.slice(2), n: ids.length });
  return out.sort((a, b) => b.n - a.n);
}

/** parameter names found on the elements of a category, most common first */
export function paramNames(ix: BimIndex, cat: string, ov: ParamOverrides = {}): string[] {
  const cnt = new Map<string, number>();
  const ids = ix.groups.get(`c|${cat}`) ?? [];
  for (const id of ids.slice(0, 4000)) {
    const e = ix.elements.get(id);
    if (!e) continue;
    for (const g of e.groups) for (const p of g.props) cnt.set(p.name, (cnt.get(p.name) ?? 0) + 1);
  }
  const idSet = new Set(ids);
  for (const k of Object.keys(ov)) { const [id, name] = k.split('\u0001'); if (idSet.has(+id) && !cnt.has(name)) cnt.set(name, 1); }
  return [...cnt.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([n]) => n);
}

export function findProp(e: BimElement, name: string): Prop | undefined {
  for (const g of e.groups) for (const p of g.props) if (p.name === name) return p;
  return undefined;
}

/** a parameter's value as shown, the user's own value first */
export function cellValue(e: BimElement, col: string, ov: ParamOverrides, lang: 'ar' | 'en'): { text: string; num: number | null; own: boolean } {
  const o = ov[ovKey(e.id, col)];
  if (o !== undefined) { const n = parseFloat(o); return { text: o, num: Number.isFinite(n) ? n : null, own: true }; }
  switch (col) {
    case 'Family': return { text: e.family, num: null, own: false };
    case 'Type': return { text: e.type, num: null, own: false };
    case 'Level': return { text: e.level ?? '', num: null, own: false };
    case 'Mark': return { text: e.mark ?? '', num: null, own: false };
    case 'Count': return { text: '1', num: 1, own: false };
  }
  const p = findProp(e, col);
  if (!p) return { text: '', num: null, own: false };
  return { text: propValue(p, lang), num: typeof p.value === 'number' ? p.value : null, own: false };
}

export interface ScheduleRow { key: string; ids: number[]; cells: { text: string; num: number | null; own: boolean }[] }

/**
 * rows of a schedule. Itemized: one row per element. Grouped: one row per family and type,
 * with Count, and numeric columns summed (lengths, areas, volumes) like Revit's "Calculate totals".
 */
export function scheduleRows(ix: BimIndex, cat: string, cols: string[], itemized: boolean, ov: ParamOverrides, lang: 'ar' | 'en', hidden?: Set<number>): ScheduleRow[] {
  const ids = (ix.groups.get(`c|${cat}`) ?? []).filter((id) => !hidden?.has(id));
  const els = ids.map((id) => ix.elements.get(id)).filter(Boolean) as BimElement[];
  if (itemized) return els.map((e) => ({ key: String(e.id), ids: [e.id], cells: cols.map((c) => cellValue(e, c, ov, lang)) }));
  const groups = new Map<string, BimElement[]>();
  for (const e of els) { const k = `${e.family}\u0001${e.type}`; const a = groups.get(k); if (a) a.push(e); else groups.set(k, [e]); }
  const rows: ScheduleRow[] = [];
  for (const [k, g] of groups) {
    const cells = cols.map((c) => {
      if (c === 'Count') return { text: String(g.length), num: g.length, own: false };
      const vals = g.map((e) => cellValue(e, c, ov, lang));
      const same = vals.every((v) => v.text === vals[0].text);
      const p = c !== 'Family' && c !== 'Type' && c !== 'Level' && c !== 'Mark' ? findProp(g[0], c) : undefined;
      const summable = p && (p.kind === 'len' || p.kind === 'area' || p.kind === 'vol') && /length|area|volume|perimeter/i.test(c);
      if (summable && vals.every((v) => v.num !== null)) {
        const sum = vals.reduce((a, v) => a + (v.num ?? 0), 0);
        return { text: propValue({ ...p!, value: sum }, lang), num: sum, own: vals.some((v) => v.own) };
      }
      if (same) return vals[0];
      return { text: lang === 'ar' ? 'متغير' : '<varies>', num: null, own: vals.some((v) => v.own) };
    });
    rows.push({ key: k, ids: g.map((e) => e.id), cells });
  }
  return rows;
}

/** CSV for Excel (UTF-8 with BOM so Arabic opens right) */
export function scheduleCsv(cols: string[], rows: ScheduleRow[], label: (c: string) => string): string {
  const q = (s: string) => /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  const lines = [cols.map((c) => q(label(c))).join(',')];
  for (const r of rows) lines.push(r.cells.map((c) => q(c.num !== null && !c.own && /^[\d.,\s]+(mm|m²|m³|°)?$/.test(c.text) ? String(+c.num.toFixed(6)) : c.text)).join(','));
  return '\ufeff' + lines.join('\r\n');
}
