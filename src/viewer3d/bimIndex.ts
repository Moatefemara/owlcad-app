/** One searchable index of the elements of a Revit, IFC or glTF model: category, family, type, level and properties. */

export interface RvtBim {
  project?: string;
  units?: string[];
  storeys?: [string, number][];
  materials?: [string, number, number][];
  layerSets?: { n: string; l: [number, number][] }[];
  openings?: Record<string, number>;
  els: Record<string, RvtEl>;
  error?: string;
  /** family and instance parameters the reader saved for each ElementId (rvt-rs savedParameters) */
  params?: RvtParams;
}
/** [name or built-in id, 1 = type parameter, storage type, value, target name, target family, SI value, SI unit] */
export type RvtParamRow = [string | number, 0 | 1, string, any, string | null, string | null, number | null, string | null];
export interface RvtParams { release?: number; els: Record<string, RvtParamRow[]> }
interface RvtSet { n: string; p: [string, string, any][] }
interface RvtEl {
  name: string; ifc: string; pre?: string; st?: number; loc?: number[]; ext?: { width_feet?: number; depth_feet?: number; height_feet?: number };
  host?: number; ls?: number; mi?: number; rot?: number; guid?: string; rec?: RvtSet | null; ps: RvtSet[];
}

export type PropKind = 'len' | 'area' | 'vol' | 'angle' | 'bool' | 'text' | 'num';
export interface Prop { name: string; kind: PropKind; value: string | number | boolean }
export interface PropGroup { name: string; props: Prop[]; advanced?: boolean }

export interface BimElement {
  id: number;
  name: string;
  ifc: string;
  category: string;
  family: string;
  type: string;
  typeId?: string;
  elementId?: string;
  level?: string;
  levelIndex?: number;
  mark?: string;
  typeMark?: string;
  comments?: string;
  host?: number;
  /** DirectShape, FamilyInstance, SWall... */
  revitClass?: string;
  /** material parameters of the family by role (frame, panel, glass, shutter, fabric, other): material name */
  matParams?: Record<string, string>;
  /** materials of its layers, outer or top first */
  layerMats?: string[];
  /** Yes/No parameters of the instance (Door Open, Door Closed, Shutters Open...) */
  switches?: Record<string, boolean>;
  groups: PropGroup[];
}

export interface BimIndex {
  elements: Map<number, BimElement>;
  levels: string[];
  project?: string;
  /** element ids of each category, family and type: 'c|cat', 'f|cat|fam', 't|cat|fam|type' */
  groups: Map<string, number[]>;
}

/** Revit category names for IFC classes, when the file does not give one */
const CAT_BY_IFC: Record<string, string> = {
  IFCWALL: 'Walls', IFCWALLSTANDARDCASE: 'Walls', IFCCURTAINWALL: 'Curtain Walls', IFCSLAB: 'Floors', IFCROOF: 'Roofs', IFCCOVERING: 'Ceilings',
  IFCDOOR: 'Doors', IFCWINDOW: 'Windows', IFCCOLUMN: 'Structural Columns', IFCBEAM: 'Structural Framing', IFCMEMBER: 'Structural Framing',
  IFCSTAIR: 'Stairs', IFCSTAIRFLIGHT: 'Stairs', IFCRAMP: 'Ramps', IFCRAILING: 'Railings', IFCFURNITURE: 'Furniture', IFCFURNISHINGELEMENT: 'Furniture',
  IFCSANITARYTERMINAL: 'Plumbing Fixtures', IFCLIGHTFIXTURE: 'Lighting Fixtures', IFCSPACE: 'Rooms', IFCBUILDINGELEMENTPROXY: 'Generic Models',
  IFCFOOTING: 'Structural Foundations', IFCPILE: 'Structural Foundations', IFCPLATE: 'Plates', IFCFLOWTERMINAL: 'Mechanical Equipment',
  IFCFLOWSEGMENT: 'Pipes', IFCPIPESEGMENT: 'Pipes', IFCDUCTSEGMENT: 'Ducts', IFCFLOWFITTING: 'Fittings', IFCSITE: 'Site', IFCOPENINGELEMENT: 'Openings',
};
const CAT_AR: Record<string, string> = {
  Walls: 'حوائط', 'Curtain Walls': 'حوائط ستائرية', Floors: 'أرضيات وبلاطات', Roofs: 'أسقف', Ceilings: 'أسقف معلقة', Doors: 'أبواب', Windows: 'شبابيك',
  'Structural Columns': 'أعمدة', 'Structural Framing': 'كمرات', Stairs: 'سلالم', Ramps: 'رامبات', Railings: 'درابزين', Furniture: 'فرش', Casework: 'دواليب ونجارة',
  'Plumbing Fixtures': 'أجهزة صحية', 'Lighting Fixtures': 'إضاءة', Rooms: 'الغرف', 'Generic Models': 'عناصر عامة', 'Structural Foundations': 'أساسات',
  Plates: 'ألواح', 'Mechanical Equipment': 'معدات ميكانيكية', 'Specialty Equipment': 'معدات خاصة', Pipes: 'مواسير', Ducts: 'دكتات', Fittings: 'وصلات',
  Site: 'الموقع', Openings: 'فتحات', 'Electrical Fixtures': 'كهرباء', 'Electrical Equipment': 'لوحات كهرباء', Columns: 'أعمدة معمارية', Topography: 'الأرض',
};
export function catLabel(cat: string, lang: 'ar' | 'en') { return lang === 'ar' && CAT_AR[cat] ? CAT_AR[cat] : cat; }
export function categoryForIfc(ifc: string) {
  const up = ifc.toUpperCase();
  return CAT_BY_IFC[up] ?? (up.startsWith('IFC') ? up.slice(3).charAt(0) + up.slice(4).toLowerCase() : ifc);
}

const FT = 0.3048;
const KIND: Record<string, PropKind> = {
  LengthFeet: 'len', PositiveLengthFeet: 'len', AreaSquareFeet: 'area', VolumeCubicFeet: 'vol', AngleRadians: 'angle', PlaneAngleRadians: 'angle',
  Boolean: 'bool', Logical: 'bool', Integer: 'num', Real: 'num', Count: 'num',
};
/** a Revit/IFC value converted to metric: lengths in mm, areas in m², volumes in m³, angles in degrees */
function toProp(name: string, kind: string, v: any): Prop | null {
  if (v === null || v === undefined || (typeof v === 'object' && !Array.isArray(v))) return null;
  const k = KIND[kind] ?? (typeof v === 'boolean' ? 'bool' : typeof v === 'number' ? 'num' : 'text');
  let value: any = typeof v === 'bigint' ? Number(v) : v;
  if (k === 'len') value = value * FT * 1000;
  else if (k === 'area') value = value * FT * FT;
  else if (k === 'vol') value = value * FT * FT * FT;
  else if (k === 'angle') value = (value * 180) / Math.PI;
  else if (k === 'text' && Array.isArray(value)) value = value.join(', ');
  return { name, kind: k, value };
}

/** rvt-rs bookkeeping that says how the reader got the geometry, kept apart under "advanced" */
const READER_KEYS = /Source$|Resolved$|^SourceStream$|^Join|^Profile(VertexCount|VoidCount|PieceCount)$|^PlacementAxesSource$|^StoreyBind|^LevelBind/;

function splitName(name: string) {
  const parts = name.split(':').map((s) => s.trim()).filter(Boolean);
  if (parts.length >= 3 && /^\d+$/.test(parts[parts.length - 1])) return { family: parts[0], type: parts.slice(1, -1).join(':'), id: parts[parts.length - 1] };
  if (parts.length === 2) return { family: parts[0], type: parts[1], id: undefined };
  const m = /^(.*?)[-_ ](\d{3,})$/.exec(name);
  if (m) return { family: '', type: '', id: m[2] };
  return { family: '', type: '', id: undefined };
}

function addGroup(idx: BimIndex, e: BimElement) {
  const keys = [`c|${e.category}`, `f|${e.category}|${e.family}`, `t|${e.category}|${e.family}|${e.type}`];
  for (const k of keys) { const a = idx.groups.get(k); if (a) a.push(e.id); else idx.groups.set(k, [e.id]); }
}


const BUILTIN: Record<number, string> = { [-1010106]: 'Comments', [-1001203]: 'Mark', [-1001405]: 'Type Mark' };
const LEN_NAME = /width|depth|height|bottom|length|thickness|projection|sill|offset|radius|diameter|clearance|elevation/i;
export function materialRole(name: string) {
  const n = name.toLowerCase();
  if (/glass|glaz/.test(n)) return 'glass';
  if (/shutter/.test(n)) return 'shutter';
  if (/frame|alumin/.test(n)) return 'frame';
  if (/panel|leaf|door|front/.test(n)) return 'panel';
  if (/fabric|upholst|cloth|textile/.test(n)) return 'fabric';
  if (/handle|hardware/.test(n)) return 'hardware';
  return 'body';
}
/** turns the reader's saved parameters into property groups and the facts the 3D view uses */
function applyParams(e: BimElement, rows: RvtParamRow[], matNames: Set<string>) {
  const ident: Prop[] = [], inst: Prop[] = [], type: Prop[] = [], mats: Prop[] = [], sw: Prop[] = [];
  for (const [nm, isType, storage, value, tname, tfam, si, siUnit] of rows) {
    if (typeof nm === 'number') {
      if (nm === -1002050 && tfam) { e.family = tfam; if (tname) e.type = tname; continue; }
      const label = BUILTIN[nm];
      if (!label || value === null || value === undefined || value === '') continue;
      if (label === 'Mark') e.mark = String(value);
      if (label === 'Type Mark') e.typeMark = String(value);
      if (label === 'Comments') e.comments = String(value);
      ident.push({ name: label, kind: 'text', value: String(value) });
      continue;
    }
    if (storage === 'ElementId') {
      if (tname && (matNames.has(tname) || /material/i.test(nm))) {
        (e.matParams ??= {})[materialRole(nm)] ??= tname;
        mats.push({ name: nm, kind: 'text', value: tname });
      } else if (tname) (isType ? type : inst).push({ name: nm, kind: 'text', value: tname });
      continue;
    }
    if (typeof value === 'boolean') {
      (e.switches ??= {})[nm] = value;
      sw.push({ name: nm, kind: 'bool', value });
      continue;
    }
    if (value === null || value === undefined) continue;
    let pr: Prop;
    if (typeof value === 'number' && storage === 'Double' && (siUnit === 'm' || (!siUnit && LEN_NAME.test(nm)))) pr = { name: nm, kind: 'len', value: (siUnit === 'm' && si !== null ? si : value * FT) * 1000 };
    else if (typeof value === 'number' && siUnit === 'm2' && si !== null) pr = { name: nm, kind: 'area', value: si };
    else if (typeof value === 'number' && siUnit === 'm3' && si !== null) pr = { name: nm, kind: 'vol', value: si };
    else if (typeof value === 'number') pr = { name: nm, kind: 'num', value };
    else pr = { name: nm, kind: 'text', value: String(value) };
    (isType ? type : inst).push(pr);
  }
  const add = (name: string, props: Prop[], first = false) => { if (!props.length) return; const g = { name, props }; if (first) e.groups.unshift(g); else e.groups.push(g); };
  add('Identity Data', ident, true);
  add('Operation', sw, true);
  if (mats.length) {
    const g = e.groups.find((x) => x.name === 'Materials');
    if (g) g.props.push(...mats); else e.groups.push({ name: 'Materials', props: mats });
  }
  add('Instance Parameters', inst);
  add('Type Parameters', type);
}

/** index for a Revit file read by rvt-rs */
export function indexRvt(bim: RvtBim, meshIds: Set<number>): BimIndex {
  const idx: BimIndex = { elements: new Map(), levels: (bim.storeys ?? []).map((s) => s[0]), project: bim.project, groups: new Map() };
  const elev = (bim.storeys ?? []).map((s) => s[1]);
  const matNames = new Set((bim.materials ?? []).map((m) => m[0]));
  for (const [k, el] of Object.entries(bim.els ?? {})) {
    const id = Number(k);
    if (!meshIds.has(id)) continue;
    const rec = new Map((el.rec?.p ?? []).map((p) => [p[0], p]));
    const other = new Map(el.ps.filter((s) => s.n === 'Other').flatMap((s) => s.p).map((p) => [p[0], p[2]]));
    const sp = splitName(el.name);
    const category = String(other.get('Category') ?? categoryForIfc(el.ifc));
    const revitClass = rec.get('RevitClass')?.[2];
    let family = String(other.get('Family') ?? rec.get('FamilyName')?.[2] ?? sp.family ?? '');
    let type = String(other.get('Type') ?? rec.get('TypeName')?.[2] ?? sp.type ?? '');
    if (!family) family = revitClass === 'DirectShape' ? 'DirectShape' : category;
    if (!type) type = el.name.replace(/[-_ :]\d{3,}$/, '') || family;
    let levelIndex = el.st;
    if (levelIndex === undefined && el.loc && elev.length) {
      const z = el.loc[2] ?? 0;
      levelIndex = 0;
      for (let i = 0; i < elev.length; i++) if (z >= elev[i] - 0.05) levelIndex = i;
    }
    const e: BimElement = {
      id, name: el.name, ifc: el.ifc, category, family, type, typeId: other.get('Type Id') as string | undefined,
      elementId: (rec.get('ElementId')?.[2] as any)?.toString?.() ?? sp.id ?? el.guid, levelIndex,
      level: levelIndex !== undefined ? idx.levels[levelIndex] : undefined, mark: rec.get('Type Mark')?.[2] as string | undefined, host: el.host, groups: [],
    };
    // dimensions: quantities first, then the element's own extents
    const dims: Prop[] = [];
    const q = el.ps.filter((s) => s.n.startsWith('Qto_'));
    for (const s of q) for (const p of s.p) { const pr = toProp(p[0], p[1], p[2]); if (pr) dims.push(pr); }
    if (el.ext) {
      const have = new Set(dims.map((d) => d.name));
      const ext: [string, number | undefined][] = [['Width', el.ext.width_feet], ['Depth', el.ext.depth_feet], ['Height', el.ext.height_feet]];
      for (const [n, v] of ext) if (v && !have.has(n)) dims.push({ name: n, kind: 'len', value: v * FT * 1000 });
    }
    const th = rec.get('Thickness');
    if (th && !dims.some((d) => d.name === 'Thickness')) { const p = toProp('Thickness', th[1], th[2]); if (p) dims.push(p); }
    if (el.loc) dims.push({ name: 'Elevation', kind: 'len', value: ((el.loc[2] ?? 0) - (levelIndex !== undefined ? elev[levelIndex] ?? 0 : 0)) * FT * 1000 });
    if (el.rot !== undefined) dims.push({ name: 'Rotation', kind: 'angle', value: (el.rot * 180) / Math.PI });
    if (dims.length) e.groups.push({ name: 'Dimensions', props: dims });
    // materials and layers
    const mats: Prop[] = [];
    const ls = el.ls !== undefined ? bim.layerSets?.[el.ls] : undefined;
    if (ls) { ls.l.forEach(([mi, t], i) => mats.push({ name: `${i + 1}. ${bim.materials?.[mi]?.[0] ?? 'Material'}`, kind: 'len', value: t * FT * 1000 })); e.layerMats = ls.l.map(([mi]) => bim.materials?.[mi]?.[0] ?? '').filter(Boolean); }
    if (el.mi !== undefined && bim.materials?.[el.mi]) mats.push({ name: 'Material', kind: 'text', value: bim.materials[el.mi][0] });
    if (mats.length) e.groups.push({ name: 'Materials', props: mats });
    // every property set the file holds
    for (const s of el.ps) {
      if (s.n === 'Other' || s.n.startsWith('Qto_')) continue;
      const props = s.p.map((p) => toProp(p[0], p[1], p[2])).filter(Boolean) as Prop[];
      if (props.length) e.groups.push({ name: s.n, props });
    }
    const typeProps: Prop[] = [];
    for (const [n, v] of other) if (!['Category', 'Family', 'Type', 'Type Id', 'Family and Type'].includes(n)) typeProps.push({ name: n, kind: 'text', value: String(v) });
    for (const p of el.rec?.p ?? []) {
      if (READER_KEYS.test(p[0]) || ['FamilyName', 'TypeName', 'Type Mark', 'ElementId', 'Thickness', 'BoundingBoxHeight', 'RevitClass', 'LevelElementId'].includes(p[0])) continue;
      const pr = toProp(p[0], p[1], p[2]); if (pr) typeProps.push(pr);
    }
    if (typeProps.length) e.groups.push({ name: 'Other', props: typeProps });
    const adv = (el.rec?.p ?? []).map((p) => toProp(p[0], p[1], p[2])).filter(Boolean) as Prop[];
    if (adv.length) e.groups.push({ name: 'Reader', props: adv, advanced: true });
    e.revitClass = revitClass ? String(revitClass) : undefined;
    const rows = el.guid ? bim.params?.els?.[el.guid] : undefined;
    if (rows) applyParams(e, rows, matNames);
    // DirectShapes have no type: group them by the letters of their mark (KB01 and KB02 are kitchen bases)
    if (e.family === 'DirectShape' && e.mark && e.mark !== 'None') { const pre = e.mark.replace(/[-_ ]?\d+$/, ''); if (pre) e.type = pre; }
    idx.elements.set(id, e);
    addGroup(idx, e);
  }
  return idx;
}

/** index for an IFC file or a plain glTF: one entry per element the viewer found */
export function indexBasic(list: { id: number; ifc: string; name: string }[], ifcElements?: Record<number, { type: string; name: string }>): BimIndex {
  const idx: BimIndex = { elements: new Map(), levels: [], groups: new Map() };
  for (const it of list) {
    const info = ifcElements?.[it.id];
    const name = info?.name || it.name || `#${it.id}`;
    const ifc = (info?.type || it.ifc || 'IFCBUILDINGELEMENTPROXY').toUpperCase();
    const sp = splitName(name);
    const category = categoryForIfc(ifc);
    const family = sp.family || category;
    const type = sp.type || name.replace(/[-_ :]\d{3,}$/, '') || family;
    const e: BimElement = { id: it.id, name, ifc, category, family, type, elementId: sp.id ?? String(it.id), groups: [] };
    idx.elements.set(it.id, e);
    addGroup(idx, e);
  }
  return idx;
}

export interface TreeNode { key: string; label: string; count: number; children?: TreeNode[] }
/** category > family > type tree, biggest first */
export function buildTree(idx: BimIndex, lang: 'ar' | 'en', filter?: (e: BimElement) => boolean): TreeNode[] {
  const cats = new Map<string, Map<string, Map<string, number>>>();
  for (const e of idx.elements.values()) {
    if (filter && !filter(e)) continue;
    let f = cats.get(e.category); if (!f) cats.set(e.category, (f = new Map()));
    let t = f.get(e.family); if (!t) f.set(e.family, (t = new Map()));
    t.set(e.type, (t.get(e.type) ?? 0) + 1);
  }
  const out: TreeNode[] = [];
  for (const [c, fams] of cats) {
    const fn: TreeNode[] = [];
    for (const [f, types] of fams) {
      const tn: TreeNode[] = [...types].map(([t, n]) => ({ key: `t|${c}|${f}|${t}`, label: t, count: n }));
      fn.push({ key: `f|${c}|${f}`, label: f, count: tn.reduce((a, x) => a + x.count, 0), children: tn.sort((a, b) => a.label.localeCompare(b.label)) });
    }
    out.push({ key: `c|${c}`, label: catLabel(c, lang), count: fn.reduce((a, x) => a + x.count, 0), children: fn.sort((a, b) => a.label.localeCompare(b.label)) });
  }
  return out.sort((a, b) => a.label.localeCompare(b.label));
}

const GROUP_AR: Record<string, string> = {
  Dimensions: 'المقاسات والكميات', Materials: 'الخامات والطبقات', Other: 'بيانات أخرى', Reader: 'بيانات القراءة (متقدم)',
  'Identity Data': 'بيانات التعريف', Operation: 'التشغيل (فتح وقفل)', 'Instance Parameters': 'باراميترات العنصر', 'Type Parameters': 'باراميترات النوع',
};
const PROP_AR: Record<string, string> = {
  Width: 'العرض', Depth: 'العمق', Height: 'الارتفاع', Length: 'الطول', Thickness: 'السُمك', Area: 'المساحة', Elevation: 'المنسوب من الدور', Rotation: 'الدوران',
  GrossSideArea: 'مساحة الوجه الإجمالية', NetSideArea: 'مساحة الوجه الصافية', GrossVolume: 'الحجم الإجمالي', NetVolume: 'الحجم الصافي', GrossArea: 'المساحة الإجمالية',
  NetArea: 'المساحة الصافية', GrossFootprintArea: 'مساحة البصمة', CrossSectionArea: 'مساحة القطاع', OuterSurfaceArea: 'المساحة الخارجية', GrossSurfaceArea: 'المساحة السطحية',
  NetSurfaceArea: 'المساحة السطحية الصافية', IsExternal: 'خارجي', LoadBearing: 'حامل', Reference: 'المرجع', FloorCovering: 'تشطيب الأرضية', Finish: 'التشطيب',
  Span: 'البحر', Slope: 'الميل', Roll: 'الدوران حول المحور', PitchAngle: 'زاوية الميل', ExtendToStructure: 'ممتد للهيكل', Material: 'الخامة', Comments: 'ملاحظات', Mark: 'العلامة', 'Type Mark': 'علامة النوع',
};
export function groupLabel(n: string, lang: 'ar' | 'en') { return lang === 'ar' ? GROUP_AR[n] ?? n : n; }
export function propLabel(n: string, lang: 'ar' | 'en') { return lang === 'ar' ? PROP_AR[n] ?? n : n; }
export function propValue(p: Prop, lang: 'ar' | 'en') {
  const v = p.value;
  const num = (x: number, d: number) => x.toLocaleString('en-US', { maximumFractionDigits: d, minimumFractionDigits: 0 });
  switch (p.kind) {
    case 'len': return `${num(v as number, (v as number) >= 100 ? 0 : 1)} mm`;
    case 'area': return `${num(v as number, 2)} m²`;
    case 'vol': return `${num(v as number, 3)} m³`;
    case 'angle': return `${num(v as number, 1)}°`;
    case 'bool': return v ? (lang === 'ar' ? 'نعم' : 'Yes') : lang === 'ar' ? 'لا' : 'No';
    case 'num': return num(v as number, 3);
    default: return String(v);
  }
}
