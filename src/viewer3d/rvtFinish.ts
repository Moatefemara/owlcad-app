import type { BimElement, RvtBim } from './bimIndex';
import type { Role, OperableKind } from './pieces';

/** a material of the model: name, colour as sRGB hex and opacity */
export interface FileMat { name: string; hex: number; opacity: number }
/** where a part's material comes from */
export type MatSource = 'file' | 'family' | 'suggested' | 'user';
export interface PartFinish { name: string; hex: number; opacity: number; source: MatSource }
export interface ElementFinish { roles: Partial<Record<Role, PartFinish>>; kind: OperableKind | null; family?: string; shutters?: boolean; fileOpen?: boolean; furnish?: import('./partMaterials').FurnishKind }

/** Revit keeps colours as 0x00BBGGRR */
const bgr = (c: number) => ((c & 0xff) << 16) | (c & 0xff00) | ((c >> 16) & 0xff);

/** the model's own materials, without the analytical and placeholder ones */
export function fileMaterials(bim: RvtBim | undefined): FileMat[] {
  const out: FileMat[] = [];
  const seen = new Set<string>();
  for (const [name, col, tr] of bim?.materials ?? []) {
    if (!name || seen.has(name) || /^(Default|Analytical|Phase|Poche|System-Zones|Air$|Electrical Analytical)/i.test(name)) continue;
    if (/^(Exterior Walls|Roofs|Slabs on Grade|Interior Walls|Interior Floors|Ceilings|Air Surfaces|Underground Walls|Operable (Windows|Skylights)|Sliding Doors|Air Openings|Shades)$/.test(name)) continue;
    seen.add(name);
    out.push({ name, hex: bgr(col >>> 0), opacity: Math.max(0.12, 1 - (tr || 0)) });
  }
  return out;
}

function byName(mats: FileMat[], name: string) { return mats.find((m) => m.name === name); }
function findMat(mats: FileMat[], ...res: RegExp[]) {
  for (const re of res) { const m = mats.find((x) => re.test(x.name)); if (m) return m; }
  return undefined;
}
const pf = (m: FileMat | undefined, source: MatSource): PartFinish | undefined => (m ? { name: m.name, hex: m.hex, opacity: m.opacity, source } : undefined);

export function operableKind(e: BimElement): OperableKind | null {
  if (e.ifc === 'IFCDOOR') return 'door';
  if (e.ifc === 'IFCWINDOW') return 'window';
  if (/curtain|drape/i.test(e.family) && e.switches) return 'curtain';
  if (/lift[ _-]?up|flap/i.test(e.family)) return 'lift';
  return null;
}
/** true when the file shows the element drawn open */
export function fileOpenState(e: BimElement): boolean | undefined {
  const s = e.switches;
  if (!s) return undefined;
  const open = Object.entries(s).find(([k]) => /\bopen\b/i.test(k) && !/shutter/i.test(k));
  const closed = Object.entries(s).find(([k]) => /\bclosed?\b/i.test(k) && !/shutter/i.test(k));
  if (open) return !!open[1];
  if (closed) return !closed[1];
  return undefined;
}

/**
 * The finish of each part of an element: the family's own material parameters first, then a
 * material of the same model that the element's mark, comments or category points to (marked as
 * suggested), else nothing and the viewer keeps its category finish.
 */
export function finishFor(e: BimElement, mats: FileMat[], hasFileMat = false): ElementFinish {
  const roles: Partial<Record<Role, PartFinish>> = {};
  const kind = operableKind(e);
  for (const [role, name] of Object.entries(e.matParams ?? {})) {
    const m = byName(mats, name);
    if (m) roles[role as Role] = pf(m, 'family');
  }
  // a door or window whose family names one material for everything
  if (roles.body && (kind === 'door' || kind === 'window')) { roles.frame ??= roles.body; roles.panel ??= roles.body; }
  if (kind === 'door' && roles.frame && !roles.panel) roles.panel = roles.frame;
  if ((kind === 'door' || kind === 'window') && roles.panel && !roles.frame) roles.frame = roles.panel;
  if ((kind === 'door' || kind === 'window' || kind === 'lift') && !roles.hardware) roles.hardware = pf(findMat(mats, /hardware|handle/i, /brushed metal|stainless/i), 'suggested');
  if ((kind === 'door' || kind === 'window' || kind === 'lift') && !roles.glass) roles.glass = pf(findMat(mats, /glass|glazing/i), 'suggested');
  if (!hasFileMat && !Object.keys(roles).some((r) => r !== 'hardware' && r !== 'glass')) {
    // a layered wall or floor: its top or outer layer
    const layer = e.layerMats?.map((n) => byName(mats, n)).find((m) => m && !/^Default|^Air/i.test(m.name));
    const s = layer ? pf(layer, 'file') : suggest(e, mats);
    if (s) roles.body = s;
  }
  return { roles, kind, family: e.family, shutters: !!e.matParams?.shutter, fileOpen: fileOpenState(e) };
}

/** a material of this model that the element's own words or category point to */
function suggest(e: BimElement, mats: FileMat[]): PartFinish | undefined {
  const words = `${e.comments ?? ''}`;
  // the comments name one of the model's materials
  const named = mats.filter((m) => m.name.length > 4 && words.includes(m.name)).sort((a, b) => b.name.length - a.name.length)[0];
  if (named) return pf(named, 'suggested');
  const mark = (e.mark ?? '').toUpperCase();
  const w = words.toLowerCase();
  const cat = e.category;
  let m: FileMat | undefined;
  // a wall, floor or ceiling type names its build-up: "Concrete slab 200mm"
  if (/^(Walls|Floors|Roofs|Ceilings|Structural)/.test(cat)) {
    const t = `${e.type} ${e.family}`.toLowerCase();
    // block, brick and concrete walls, columns and beams are plastered and painted in the finished
    // building, the way Revit shows them once painted: the model's own paint or plaster finish, else
    // the viewer's light wall finish, never the grey of bare blocks
    if (/^(Walls|Structural Columns|Structural Framing)/.test(cat) && /masonry|brick|block|concrete|cmu/.test(t)) {
      return pf(findMat(mats, /kemazet|paint|emulsion|دهان/i, /plaster(?!.*board)|محار/i), 'suggested');
    }
    for (const k of ['concrete', 'ceramic', 'gypsum', 'plaster', 'brick', 'masonry', 'timber', 'steel', 'marble', 'granite', 'stone', 'tile']) {
      if (!t.includes(k)) continue;
      const hit = mats.filter((x) => x.name.toLowerCase().includes(k)).sort((a, b) => Number(/^[A-Z0-9]{1,4}[ _-]/.test(b.name)) - Number(/^[A-Z0-9]{1,4}[ _-]/.test(a.name)))[0];
      if (hit) return pf(hit, 'suggested');
    }
    return undefined;
  }
  // the mark first (KB01 is a kitchen base), then what the comments say, then the category
  if (/^KT/.test(mark)) m = findMat(mats, /worktop|countertop/i);
  else if (/^KH/.test(mark)) m = findMat(mats, /extractor|hood/i, /appliance/i);
  else if (/^BV/.test(mark)) m = findMat(mats, /vanity.*(white|front)/i, /vanity/i);
  else if (/^WH/.test(mark)) m = findMat(mats, /heater/i);
  else if (/^K[BU]/.test(mark)) m = findMat(mats, /kitchen.*front/i, /kitchen/i);
  else if (/mirror/.test(w)) m = findMat(mats, /bath.*mirror/i, /mirror/i);
  else if (/worktop|countertop/.test(w)) m = findMat(mats, /worktop|countertop/i);
  else if (/vanity/.test(w)) m = findMat(mats, /vanity.*(white|front)/i, /vanity/i);
  else if (cat === 'Casework') m = findMat(mats, /kitchen.*front/i, /casework|cabinet/i, /kitchen/i);
  else if (cat === 'Plumbing Fixtures' || /^BF/.test(mark)) m = findMat(mats, /vitreous/i, /porcelain/i, /sanitary/i);
  else if (cat === 'Lighting Fixtures') m = /pendant/.test(w) ? findMat(mats, /pendant/i, /brushed metal/i, /diffuser/i) : findMat(mats, /led.*diffuser/i, /diffuser/i, /light/i);
  else if (/stair|riser|tread/.test(w)) m = findMat(mats, /light ceramic/i, /ceramic/i, /porcelain tile/i, /stone|marble|granite/i, /tile/i);
  else if (/plaster|finish allowance/.test(w)) m = findMat(mats, /plaster|kemazet/i, /paint/i);
  else if (/gypsum|fascia/.test(w)) m = findMat(mats, /gypsum board/i, /gypsum/i);
  return pf(m, 'suggested');
}

// ------------------------------------------------------------- the user's own choices, kept per file
/** scope: 'e:<entity>' for one element, 't:<category>|<family>|<type>' for a whole type or 'c:<category>' for a category; role or 'body' */
export type MatChoices = Record<string, { name: string; hex: number; opacity: number }>;
const LS = (fileKey: string) => `owlcad.mats.${fileKey}`;
export function loadChoices(fileKey: string): MatChoices { try { return JSON.parse(localStorage.getItem(LS(fileKey)) ?? '{}'); } catch { return {}; } }
export function saveChoices(fileKey: string, c: MatChoices) { try { localStorage.setItem(LS(fileKey), JSON.stringify(c)); } catch {} }
export const typeScope = (e: BimElement) => `t:${e.category}|${e.family}|${e.type}`;
export const elScope = (e: BimElement) => `e:${e.id}`;
export const catScope = (e: BimElement) => `c:${e.category}`;

/** the user's choices win over what the file or a suggestion gives */
export function withChoices(e: BimElement, f: ElementFinish, c: MatChoices): ElementFinish {
  const roles = { ...f.roles };
  // the narrower choice wins: category, then type, then the element itself
  for (const scope of [catScope(e), typeScope(e), elScope(e)]) for (const [k, v] of Object.entries(c)) {
    if (!k.startsWith(`${scope}#`)) continue;
    const role = k.slice(scope.length + 1) as Role;
    roles[role] = { ...v, source: 'user' };
  }
  return { ...f, roles };
}

/** material look from its name: glass is clear, chrome shines, fabric is matt */
export function pbrForName(name: string): { rough: number; metal: number; emissive?: number; mirror?: boolean } | null {
  const n = name.toLowerCase();
  if (/mirror/.test(n)) return { rough: 0.04, metal: 1, mirror: true };
  if (/chrome|polished/.test(n)) return { rough: 0.12, metal: 1 };
  if (/stainless|brushed|steel|alumin|metal|handle|hardware/.test(n)) return { rough: 0.32, metal: 0.85 };
  if (/glass|glazing|screen/.test(n)) return { rough: 0.04, metal: 0 };
  if (/led|diffuser|lamp/.test(n)) return { rough: 0.5, metal: 0, emissive: 0.55 };
  if (/porcelain|vitreous|enamel|ceramic|tile|worktop|stone|marble|granite/.test(n)) return { rough: 0.22, metal: 0 };
  if (/oak|timber|wood|veneer|walnut|pine|plywood|carcass/.test(n)) return { rough: 0.55, metal: 0 };
  if (/fabric|upholster|bedding|textile|curtain|carpet/.test(n)) return { rough: 0.95, metal: 0 };
  if (/plaster|paint|gypsum|kemazet|concrete|screed|masonry|brick/.test(n)) return { rough: 0.9, metal: 0 };
  return null;
}
