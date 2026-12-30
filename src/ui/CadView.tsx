import { diffScenes } from '../engine/cad/diff';
import { xlsx, measured, XLSX_MIME } from '../tools/xlsx';
import { useEffect, useMemo, useRef, useState, useCallback } from 'preact/hooks';
import type { CadScene, CadLayout } from '../engine/cad/types';
import type { StyleResult } from '../engine/cad/styles';
import { ItemIndex, boxSelect, selectWhere, summarize, highlightSegs, entitiesOf, fromEntities, wholeEntities, combine, lassoSelect, type SelectionSet, type SelMode } from '../viewer2d/selection';
import { QuickSelectSheet, quickSelect } from './QuickSelect';
import { SelBar, SelToolsMenu, PropsDock, Dock, type SelAction, type SelTool } from './SelectionUI';
import type { EditOp, EditOpIn, EntColor, EntLw } from '../engine/cad/edit';
import { dimEntities } from '../engine/cad/dimExport';
import { markupEntities } from '../engine/cad/markupExport';
import { regionAt } from '../tools/regionArea';
import { entityQty, summarize as qtySummarize, toCsv, type QtySummary } from '../tools/quantities';
import { type DimStyle, Viewer2D, MEASURE_TOOLS, MARKUP_TOOLS, DIM_TOOLS, XFORM_TOOLS, DRAW_TOOLS, PICK_TOOLS, type DrawKind, type Tool, type Measurement, type Markup, measureText, placeXref, baseName } from '../viewer2d/Viewer2D';
import { fmtNum, unitLabel, polyArea, polyPerimeter, angleDeg, type Formatter } from '../viewer2d/format';
import { pickCad, cadToDxf, cadStyles, cadLayout, cadXref, cadEdit, cadQProps, cadEnts } from '../engine/client';
import { mkLine, mkPoly, mkCircle, arc3, mkText, mkLeader, trimEntity, offsetEntity, filletLines } from '../engine/cad/draft';
import { gripsFor, toPlan, isBaseMove, moveGrip, addVertex, removeVertex, toggleArc, setClosed, setWidth, reverse, setLineLengthAngle, joinEntities, outline, gripReadout, gripAnchor, canGrip, isPoly, type Grip } from '../engine/cad/grips';
import { PlotSheet } from './PlotSheet';
import { HatchPanel, type HatchStyle } from './HatchPanel';
import { restyleHatch, hatchArea, hatchRings, makeHatch, boundariesOf, suggestScale } from '../engine/cad/patterns';
import { Icon } from './Icon';
import { Sheet, ToolButton, Toggle, Segmented, Popover } from './kit';
import { TOOL_META } from './SettingsPage';
import { parseCommand, suggest } from './commands';
import { saveFile } from '../platform/native';
import { canvasToPdf, withTitleStrip } from '../tools/pdf';
import { loadNotes, saveNotes, setThumb, listAttachments, loadAttachment, saveAttachment, removeAttachment } from '../platform/storage';
import { MARKUP_COLORS, bgColor, isLightRgb, type AppSettings, type ToolbarId } from '../settings';
import type { Lang, StrKey } from '../i18n/strings';

interface Props {
  scene: CadScene;
  fileKey: string;
  lang: Lang;
  t: (k: StrKey) => string;
  settings: AppSettings;
  set: (p: Partial<AppSettings>) => void;
  openSettings: () => void;
  onBack: () => void;
  toast: (msg: string) => void;
  registerBack: (fn: (() => boolean) | null) => void;
}

type Panel = null | 'qto' | 'mkedit' | 'zoom' | 'spaces' | 'hatchnew' | 'draw' | 'modify' | 'plot' | 'dimstyle' | 'seltools' | 'dimedit' | 'layers' | 'measure' | 'dims' | 'markup' | 'more' | 'info' | 'find' | 'props' | 'results' | 'cmd' | 'display' | 'layouts' | 'refs' | 'export' | 'markups' | 'selection' | 'qselect' | 'views';
interface SavedView { name: string; cx: number; cy: number; scale: number }
interface Notes { measurements: Measurement[]; markups: Markup[]; calibMpu?: number | null; views?: SavedView[]; unitOverride?: string | null; edits?: EditOp[]; dimStyle?: DimStyle | null; curDimStyle?: string | null }

const METERS: Record<string, number> = { mm: 0.001, cm: 0.01, m: 1, in: 0.0254, ft: 0.3048 };
const MEASURE_LIST: Tool[] = ['dist', 'chain', 'area', 'areatap', 'angle', 'radius', 'coord', 'calib', 'selbox'];
const MARKUP_LIST: Tool[] = ['pen', 'hl', 'line', 'arrow', 'rect', 'ellipse', 'cloud', 'note'];

export function CadView({ scene: scene0, fileKey, lang, t, settings, set, openSettings, onBack, toast, registerBack }: Props) {
  const host = useRef<HTMLDivElement>(null);
  // the drawing as shown; replaced after each edit (move, delete, layer…)
  const [scene, setSceneSt] = useState<CadScene>(scene0);
  const sceneRef = useRef<CadScene>(scene0);
  sceneRef.current = scene;
  const viewer = useRef<Viewer2D | null>(null);
  const xrefIn = useRef<HTMLInputElement>(null);
  const imgIn = useRef<HTMLInputElement>(null);
  const pendingRef = useRef<{ kind: 'xref' | 'img'; name: string } | null>(null);
  const [tool, setTool] = useState<Tool>('select');
  const [panel, setPanel] = useState<Panel>(null);
  const [vis, setVis] = useState<boolean[]>(scene.layers.map((l) => l.visible));
  const [layerQ, setLayerQ] = useState('');
  const [draftN, setDraftN] = useState(0);
  const [last, setLast] = useState<Measurement | null>(null);
  const [pick, setPick] = useState<any>(null);
  const [findQ, setFindQ] = useState('');
  const [cmd, setCmd] = useState('');
  const [zoomPct, setZoomPct] = useState('');
  const [busy, setBusy] = useState('');
  const [noteAt, setNoteAt] = useState<{ x: number; y: number } | null>(null);
  const [noteText, setNoteText] = useState('');
  const [calib, setCalib] = useState<{ d: number } | null>(null);
  const [calibVal, setCalibVal] = useState('');
  const [calibUnit, setCalibUnit] = useState<'mm' | 'cm' | 'm' | 'in' | 'ft'>('m');
  const [calibMpu, setCalibMpu] = useState<number | null>(null);
  const [unitOv, setUnitOv] = useState<string | null>(null);
  const [dimEdit, setDimEdit] = useState<Measurement | null>(null);
  const [styles, setStyles] = useState<StyleResult | null>(null);
  const [layout, setLayoutState] = useState<CadLayout | null>(null);
  const layoutCache = useRef(new Map<number, CadLayout>());
  const [attached, setAttached] = useState<{ xref: Set<string>; img: Set<string> }>({ xref: new Set(), img: new Set() });
  const [, force] = useState(0);
  const refresh = () => force((n) => n + 1);
  const itemIdx = useRef<ItemIndex | null>(null);
  const [sel, setSel] = useState<SelectionSet | null>(null);
  const selRef = useRef<SelectionSet | null>(null);
  selRef.current = sel;
  const [selDims, setSelDims] = useState<number[]>([]);
  const [selMode, setSelMode] = useState<SelMode>(settings.pickAdd ? 'add' : 'replace');
  const [scaleRef, setScaleRef] = useState<{ o: string; n: string } | null>(null);
  // quantity take-off: selection totals, and areas found by a tap inside a closed region (+ or -)
  const [qto, setQto] = useState<{ sum: QtySummary | null; regions: { id: number; area: number; perimeter: number; sign: 1 | -1 }[]; sign: 1 | -1; gap: string; busy: boolean }>({ sum: null, regions: [], sign: 1, gap: '0', busy: false });
  const qtoRef = useRef(qto); qtoRef.current = qto;
  const [mkSel, setMkSel] = useState<Markup | null>(null);
  const mkMoveRef = useRef<Markup | null>(null);
  const mtextPref = useRef(false);
  const [showMk, setShowMk] = useState(true);
  const [dockCollapsed, setDockCollapsed] = useState(false);
  const [edits, setEdits] = useState<EditOp[]>([]);
  const editsRef = useRef<EditOp[]>([]);
  editsRef.current = edits;
  const [rotVal, setRotVal] = useState('');
  const [dsDraft, setDsDraft] = useState<DimStyle | null>(null);
  const [qcols, setQcols] = useState<Record<string, string[]> | null>(null);
  // drawing: current layer (CLAYER), ORTHO, typed distance / point, text dialog, TRIM / OFFSET / FILLET state
  const [drawLayer, setDrawLayer] = useState<string>(() => (scene.layers.find((l) => l.name === '0') ?? scene.layers[0])?.name ?? '0');
  const [ortho, setOrtho] = useState(false);
  const [typed, setTyped] = useState('');
  const [textDlg, setTextDlg] = useState<{ p: { x: number; y: number }; value: string; h: string; rot: string; align: 'left' | 'center' | 'right'; ent?: number; e?: any; tip?: { x: number; y: number }; mtext?: boolean; width?: string } | null>(null);
  const [offDist, setOffDist] = useState('');
  const [filletR, setFilletR] = useState('0');
  const [scaleVal, setScaleVal] = useState('2');
  const [mirrorKeep, setMirrorKeep] = useState(true);
  const pickState = useRef<{ ent: number; e: any; p: { x: number; y: number } } | null>(null);
  const [pickStep, setPickStep] = useState(0);
  const drawQ = useRef<any[]>([]);
  const flushT = useRef<any>(0);
  const flushing = useRef(false);
  // Quick Select reads the entity properties once per drawing state
  useEffect(() => { if (panel === 'qselect' && !qcols) cadQProps().then(setQcols).catch(() => toast(t('failed'))); }, [panel, qcols]);
  useEffect(() => { setQcols(null); }, [scene]);
  // callbacks the viewer calls; refreshed every render so they see the current state
  const H = useRef<any>({});
  const [pickItem, setPickItem] = useState(-1);
  const [qsLayer, setQsLayer] = useState(-1);
  const [qsKind, setQsKind] = useState(-1);
  const [views, setViews] = useState<SavedView[]>([]);
  const viewsRef = useRef<SavedView[]>([]);
  const [viewName, setViewName] = useState('');
  const compareIn = useRef<HTMLInputElement>(null);
  const [compareName, setCompareName] = useState<string | null>(null);
  const [compareStat, setCompareStat] = useState<{ added: number; removed: number; box: [number, number, number, number] | null } | null>(null);

  const persist = useCallback(() => {
    const v = viewer.current;
    if (!v) return;
    saveNotes(fileKey, { measurements: v.measurements, markups: v.markups, calibMpu: v.calibMpu, views: viewsRef.current, unitOverride: v.unitOverride, edits: editsRef.current, dimStyle: v.dimStyle, curDimStyle: v.curDimStyle } as Notes);
  }, [fileKey]);

  const setDrawingUnit = (u: string | null) => {
    const v = viewer.current;
    if (!v) return;
    v.unitOverride = u;
    setUnitOv(u);
    persist();
    v.drawOverlay();
    refresh();
  };

  const idx = () => (itemIdx.current ??= new ItemIndex(sceneRef.current));
  const applySelection = (s2: SelectionSet | null) => {
    const v = viewer.current;
    if (!v) return;
    const empty = !s2 || (!s2.items.length && !s2.texts.length && !(s2.ents?.length));
    setSel(empty ? null : s2);
    selRef.current = empty ? null : s2;
    if (empty) {
      v.renderer.setHighlight(null); v.isolateSelection = false; v.selectionBox = null; v.xformPreview = null; v.requestRender();
      setPanel((p) => (p === 'selection' ? null : p));
      return;
    }
    const hs = highlightSegs(idx(), s2!);
    v.renderer.setHighlight(hs);
    v.xformPreview = hs;
    const sm = summarize(idx(), s2!);
    v.selectionBox = sm.bbox ? { min: [sm.bbox.minX + scene.origin[0], sm.bbox.minY + scene.origin[1]], max: [sm.bbox.maxX + scene.origin[0], sm.bbox.maxY + scene.origin[1]] } : null;
    v.requestRender();
  };
  const summary = useMemo(() => (sel ? summarize(idx(), sel) : null), [sel]);
  const selEnts = useMemo(() => (sel ? entitiesOf(idx(), sel) : []), [sel]);
  // hatches in the selection: their records (pattern, scale, angle, boundary) for HATCHEDIT
  const [hatchSel, setHatchSel] = useState<{ ents: number[]; recs: any[] } | null>(null);
  const [newHatch, setNewHatch] = useState<{ rings: { x: number; y: number }[][]; scale: number } | null>(null);
  useEffect(() => {
    const v = viewer.current;
    let live = true;
    if (!selEnts.length || selEnts.length > 400) { setHatchSel(null); if (v) { v.selOutline = null; v.drawOverlay(); } return; }
    cadEnts(selEnts).then((recs) => {
      if (!live) return;
      const ents: number[] = [], hs: any[] = [];
      recs.forEach((r, i) => { if (r?.kind?.type === 'hatch') { ents.push(selEnts[i]); hs.push(r); } });
      setHatchSel(hs.length ? { ents, recs: hs } : null);
      if (v) {
        const sc = sceneRef.current, e = sc.extents;
        const chord = Math.max(e.maxX - e.minX, e.maxY - e.minY) / 4000;
        v.selOutline = hs.length && hs.length <= 60 ? hs.flatMap((h) => hatchRings(h, chord)) : null;
        v.drawOverlay();
      }
    }).catch(() => { if (live) setHatchSel(null); });
    return () => { live = false; };
  }, [selEnts]);
  const hatchAreaText = (recs: any[]) => {
    const v = viewer.current;
    if (!v) return null;
    const a = recs.reduce((s2, h) => s2 + hatchArea(h), 0);
    return a > 0 ? v.fmt.area(a) : null;
  };
  const applyHatch = async (st: HatchStyle) => {
    const hs = hatchSel;
    if (!hs) return;
    const items = hs.recs.map((h) => restyleHatch(h, st));
    const at = Math.min(...hs.ents);
    await runEdit({ t: 'replace', ents: hs.ents, items }, editsRef.current, items.map((_, i) => at + i));
  };
  /** HATCH: closed boundaries from the selected objects, then pattern, scale and angle */
  const startHatch = async () => {
    if (layout) { toast(t('layoutView')); return; }
    const ents = selRef.current ? entitiesOf(idx(), selRef.current) : [];
    if (!ents.length) { toast(t('hatchPickBoundary')); selectTool('select'); setPanel(null); return; }
    let recs: any[] = [];
    try { recs = await cadEnts(ents.slice(0, 2000)); } catch { recs = []; }
    const e = sceneRef.current.extents;
    const rings = boundariesOf(recs.filter((r) => r?.kind?.type !== 'hatch'), Math.max(e.maxX - e.minX, e.maxY - e.minY) / 20000);
    if (!rings.length) { toast(t('hatchNoBoundary')); return; }
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const r of rings) for (const q of r) { x0 = Math.min(x0, q.x); x1 = Math.max(x1, q.x); y0 = Math.min(y0, q.y); y1 = Math.max(y1, q.y); }
    setNewHatch({ rings, scale: suggestScale(Math.max(x1 - x0, y1 - y0)) });
    setPanel('hatchnew');
  };
  const createHatch = async (st: HatchStyle) => {
    const nh = newHatch;
    if (!nh) return;
    setPanel(null); setNewHatch(null);
    await runEdit({ t: 'add', items: [makeHatch(nh.rings, { ...st, layer: drawLayer })] }, editsRef.current, false, true);
  };

  /** OWLCAD dimensions caught by a box or lasso */
  const dimsWhere = (inside: (x: number, y: number) => boolean, crossing: boolean) => {
    const v = viewer.current;
    if (!v) return [];
    return v.measurements.filter((m) => m.kind.startsWith('dim')).filter((m) => (crossing ? m.pts.some((p) => inside(p.x, p.y)) : m.pts.every((p) => inside(p.x, p.y)))).map((m) => m.id);
  };
  const setDims = (ids: number[], how: SelMode) => {
    const v = viewer.current;
    if (!v) return;
    const cur = new Set(how === 'replace' ? [] : selDimsRef.current);
    for (const i of ids) { if (how === 'remove') cur.delete(i); else cur.add(i); }
    const out = [...cur];
    selDimsRef.current = out;
    setSelDims(out);
    v.selDims = new Set(out);
    v.drawOverlay();
  };
  const selDimsRef = useRef<number[]>([]);
  /** put a new set into the selection, the way the mode says */
  const select = (next: SelectionSet, how: SelMode = selMode) => {
    applySelection(combine(idx(), selRef.current, next, how));
  };
  const clearSelection = () => { applySelection(null); setDims([], 'replace'); setPick(null); setPickItem(-1); };

  H.current.tapPick = async (x: number, y: number, tol: number, seg: number) => {
    const v = viewer.current;
    if (!v) return;
    const sc = sceneRef.current, ix = idx();
    let ent = -1;
    const k = seg >= 0 ? sc.segItems[seg] : 0xffffffff;
    if (k !== 0xffffffff) { ent = ix.itemEnt(k); setPickItem(k); } else setPickItem(-1);
    let r: any = null;
    try { r = await pickCad(x, y, tol); } catch { r = null; }
    if (ent < 0 && r?.hit) ent = (r.hit.modelPath ?? r.hit.path)?.[0] ?? -1;
    if (ent < 0 && k === 0xffffffff) {
      // empty space: in replace mode a tap clears, as on a phone; otherwise the selection stays (AutoCAD)
      if (selMode === 'replace') clearSelection();
      return;
    }
    setPick(r?.hit ? { ...r.hit, entity: r.entity } : null);
    const one: SelectionSet = ent >= 0 ? fromEntities(ix, [ent]) : { items: [k], texts: [] };
    if (ent >= 0 && !one.items.length && !one.texts.length && !(one.ents?.length)) one.ents = [ent];
    const already = ent >= 0 && !!selRef.current && entitiesOf(ix, selRef.current).includes(ent);
    select(one, selMode === 'add' && already ? 'remove' : selMode);
  };
  H.current.box = (a: { x: number; y: number }, b: { x: number; y: number }, crossing: boolean) => {
    const v = viewer.current;
    if (!v) return;
    const raw = boxSelect(idx(), v.visible, a.x, a.y, b.x, b.y, crossing);
    select(wholeEntities(idx(), raw, crossing));
    const x0 = Math.min(a.x, b.x), x1 = Math.max(a.x, b.x), y0 = Math.min(a.y, b.y), y1 = Math.max(a.y, b.y);
    setDims(dimsWhere((x, y) => x >= x0 && x <= x1 && y >= y0 && y <= y1, crossing), selMode);
  };
  H.current.lasso = (poly: { x: number; y: number }[], crossing: boolean) => {
    const v = viewer.current;
    if (!v) return;
    select(wholeEntities(idx(), lassoSelect(idx(), v.visible, poly, crossing), crossing));
    const inside = (x: number, y: number) => {
      let c = false;
      for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
        const p = poly[i], q = poly[j];
        if ((p.y > y) !== (q.y > y) && x < ((q.x - p.x) * (y - p.y)) / (q.y - p.y) + p.x) c = !c;
      }
      return c;
    };
    setDims(dimsWhere(inside, crossing), selMode);
  };

  /** a tap on an OWLCAD dimension or measurement: select it (grips show), as AutoCAD selects a dimension */
  H.current.dimTap = (m: Measurement, force?: SelMode) => {
    const v = viewer.current;
    if (!v) return;
    const how: SelMode = force ?? (selMode === 'replace' ? 'replace' : selMode === 'remove' ? 'remove' : selDimsRef.current.includes(m.id) ? 'remove' : 'add');
    if (how === 'replace') { applySelection(null); setPick(null); }
    setDims([m.id], how);
    v.editDimId = how === 'remove' ? null : m.id;
    setDimEdit({ ...m });
    setDockCollapsed(false);
    v.drawOverlay();
    refresh();
  };
  /** turn a measurement into a dimension the user can move, restyle and export */
  const measureToDim = (m: Measurement) => {
    const v = viewer.current;
    if (!v) return;
    const ds = v.dimSizes;
    if (m.kind === 'dist' && m.pts.length >= 2) {
      const [a, b] = m.pts, L = Math.hypot(b.x - a.x, b.y - a.y) || 1;
      const c = { x: (a.x + b.x) / 2 - ((b.y - a.y) / L) * ds.txt * 2, y: (a.y + b.y) / 2 + ((b.x - a.x) / L) * ds.txt * 2 };
      v.editMeasurement(m, { kind: Math.abs(a.x - b.x) < 1e-9 * L || Math.abs(a.y - b.y) < 1e-9 * L ? 'dimlin' : 'dimali', pts: [a, b, c], style: v.curDimStyle ?? undefined });
    } else if (m.kind === 'radius') v.editMeasurement(m, { kind: 'dimrad', style: v.curDimStyle ?? undefined });
    else if (m.kind === 'angle') v.editMeasurement(m, { kind: 'dimang', style: v.curDimStyle ?? undefined });
    else { toast(t('cantConvert')); return; }
    persist(); setDimEdit({ ...m }); v.drawOverlay(); refresh(); toast(t('convertedDim'));
  };
  /** a dimension of the drawing becomes an OWLCAD dimension with grips (the original is removed) */
  const fileDimToOwl = async () => {
    const v = viewer.current;
    const e = pick?.entity;
    const ents = selRef.current ? entitiesOf(idx(), selRef.current) : [];
    if (!v || !e || e.kind?.type !== 'dimension' || ents.length !== 1) return;
    const k = e.kind, o = sceneRef.current.origin;
    const P = (q: any) => ({ x: q.x - o[0], y: q.y - o[1] });
    const pts = (k.points ?? []).map(P);
    let m: Measurement | null = null;
    if ((k.dimension_type === 'linear' || k.dimension_type === 'aligned') && pts.length >= 3) {
      m = { id: 0, kind: k.dimension_type === 'linear' ? 'dimlin' : 'dimali', pts: [pts[1], pts[2], pts[0]], style: k.style ?? undefined };
      const rot = Number(e.props?.['dxf.dim.rotation'] ?? e.props?.['dwg.dim_rotation'] ?? 0);
      if (k.dimension_type === 'linear' && Math.abs(rot % 90) > 0.5) m.kind = 'dimali';
    } else if ((k.dimension_type === 'angular' || k.dimension_type === 'angular3_point') && pts.length >= 3) {
      m = { id: 0, kind: 'dimang', pts: [pts[1], pts[0], pts[2]], style: k.style ?? undefined };
    }
    if (!m) { toast(t('cantConvert')); return; }
    if (k.text && k.text !== '<>') m.text = String(k.text);
    if (k.text_position) m.tp = P(k.text_position);
    if (await runEdit({ t: 'del', ents }, editsRef.current, false, true)) {
      v.addMeasurements([m]);
      persist();
      H.current.dimTap(m, 'replace');
      toast(t('convertedDim'));
    }
  };

  /** apply edits to the drawing in the worker and show the result, keeping the view */
  const runEdit = async (add: EditOpIn | null, ops: EditOp[] = editsRef.current, keepSel: boolean | number[] = false, quiet = false) => {
    const v = viewer.current;
    if (!v || layout) return false;
    const keep = Array.isArray(keepSel) ? keepSel : keepSel && selRef.current ? entitiesOf(idx(), selRef.current) : null;
    setBusy(t('applying'));
    try {
      const r = await cadEdit(ops, add);
      v.replaceScene(r.scene);
      itemIdx.current = null;
      sceneRef.current = r.scene;
      setSceneSt(r.scene);
      layoutCache.current.clear();
      // the order of drawing edits and markup steps, so U undoes whichever came last
      if (r.ops.length > editsRef.current.length) actLog.current.push('e');
      else if (r.ops.length < editsRef.current.length) { const i = actLog.current.lastIndexOf('e'); if (i >= 0) actLog.current.splice(i, 1); }
      editsRef.current = r.ops;
      setEdits(r.ops);
      persist();
      cadStyles().then((st) => { if (viewer.current === v) { v.applyStyles(st); setStyles(st); } }).catch(() => {});
      if (keep && keep.length) applySelection(fromEntities(idx(), keep)); else { applySelection(null); setPick(null); setPickItem(-1); }
      if (!quiet) toast(t('edited'));
      return true;
    } catch (e: any) {
      toast(`${t('failed')}: ${e?.message ?? e}`);
      return false;
    } finally { setBusy(''); }
  };
  // ---- grips: vertices and middles of the selected lines, polylines, arcs and circles
  const gripCtx = useRef<{ list: { ent: number; e: any }[]; flat: { li: number; g: Grip }[] }>({ list: [], flat: [] });
  const [gripSel, setGripSel] = useState<{ ent: number; e: any }[]>([]);
  const [hotGrip, setHotGrip] = useState<{ gi: number; g: Grip; li: number } | null>(null);
  const [gripTyped, setGripTyped] = useState({ len: '', ang: '' });
  const refreshGrips = async () => {
    const v = viewer.current;
    if (!v) return;
    const ents = (tool === 'select' || tool === 'selbox' || tool === 'lasso') && !layout && selRef.current ? entitiesOf(idx(), selRef.current) : [];
    if (!ents.length || ents.length > 40) { gripCtx.current = { list: [], flat: [] }; v.setGrips([]); setGripSel([]); setHotGrip(null); return; }
    let all: any[] = [];
    try { all = await cadEnts(ents); } catch { all = []; }
    if (viewer.current !== v) return;
    const list = ents.map((ent, i) => ({ ent, e: all[i] ? toPlan(all[i]) : all[i] })).filter((x) => x.e && canGrip(x.e));
    const o = sceneRef.current.origin;
    const flat: { li: number; g: Grip }[] = [];
    list.forEach((x, li) => { for (const g of gripsFor(x.e)) flat.push({ li, g }); });
    gripCtx.current = { list, flat };
    v.hotGrip = -1;
    v.setGrips(flat.map((f, gi) => ({ p: { x: f.g.p.x - o[0], y: f.g.p.y - o[1] }, kind: f.g.kind, ent: list[f.li].ent, gi })));
    setGripSel(list);
    setHotGrip(null);
    // after the panel has opened: grips under it or off screen slide into reach
    if (flat.length && flat.length <= 400) requestAnimationFrame(() => requestAnimationFrame(() => {
      if (viewer.current === v) v.keepInView(flat.map((f) => ({ x: f.g.p.x - o[0], y: f.g.p.y - o[1] })));
    }));
  };
  useEffect(() => { refreshGrips(); }, [sel, tool, layout, scene]);
  const gripLabel = (e: any, g: Grip) => {
    const r = gripReadout(e, g);
    const f = viewer.current?.fmt;
    if (!r || !f) return '';
    if (e.kind.type === 'circle' || e.kind.type === 'arc') return `R ${f.len(r.len)}`;
    return `${f.len(r.len)} · ${r.ang.toFixed(1)}°`;
  };
  H.current.gripDrag = (gi: number, p: { x: number; y: number }, from: { x: number; y: number }) => {
    const f = gripCtx.current.flat[gi];
    if (!f) return null;
    const { e } = gripCtx.current.list[f.li];
    const o = sceneRef.current.origin;
    const e2 = moveGrip(e, f.g, absP(p), absP(from));
    const g2 = gripsFor(e2).find((x) => x.kind === f.g.kind && x.i === f.g.i) ?? f.g;
    return { outline: outline(e2).map((l) => l.map((q) => ({ x: q.x - o[0], y: q.y - o[1] }))), label: gripLabel(e2, g2) };
  };
  const commitGripEdit = async (li: number, e2: any | null) => {
    const x = gripCtx.current.list[li];
    if (!x || !e2) { toast(t('cantDo')); return; }
    // a block, text or ellipse moves as a whole through the drawing's own transform
    if (isBaseMove(e2)) { const [dx, dy] = e2.__move; if (dx || dy) await runEdit({ t: 'xf', ents: [x.ent], spec: { translate: [dx, dy] } }, editsRef.current, [x.ent], true); return; }
    await runEdit({ t: 'replace', ents: [x.ent], items: [e2] }, editsRef.current, [x.ent], true);
  };
  H.current.gripDrop = async (gi: number, p: { x: number; y: number }, from: { x: number; y: number }) => {
    const f = gripCtx.current.flat[gi];
    if (!f) return;
    setHotGrip(null);
    await commitGripEdit(f.li, moveGrip(gripCtx.current.list[f.li].e, f.g, absP(p), absP(from)));
  };
  H.current.gripTap = (gi: number) => {
    const f = gi >= 0 ? gripCtx.current.flat[gi] : null;
    setHotGrip(f ? { gi, g: f.g, li: f.li } : null);
    setGripTyped({ len: '', ang: '' });
  };
  /** typed length and angle for the hot grip, from its fixed neighbour (AutoCAD's @len<ang) */
  const gripByTyped = async () => {
    if (!hotGrip) return;
    const { e } = gripCtx.current.list[hotGrip.li];
    const a = gripAnchor(e, hotGrip.g);
    if (!a) { toast(t('cantDo')); return; }
    const L = parseFloat(gripTyped.len);
    const cur = gripReadout(e, hotGrip.g);
    const ang = gripTyped.ang.trim() ? parseFloat(gripTyped.ang) : cur ? cur.ang : 0;
    if (!(L > 0) && !gripTyped.ang.trim()) { toast(t('badNumber')); return; }
    const len = L > 0 ? L : cur?.len ?? 0;
    let target: { x: number; y: number };
    if (e.kind.type === 'circle' || e.kind.type === 'arc') { const c = e.kind.center, q = hotGrip.g.p, d = Math.hypot(q.x - c.x, q.y - c.y) || 1; target = { x: c.x + ((q.x - c.x) / d) * len, y: c.y + ((q.y - c.y) / d) * len }; }
    else {
      // for a line's start the angle reads from its end, so the line keeps its direction
      const sgn = hotGrip.g.kind === 'start' || (isPoly(e) && hotGrip.g.kind === 'vertex' && hotGrip.g.i === 0 && !e.kind.closed) ? Math.PI : 0;
      const tr = (ang * Math.PI) / 180 + sgn;
      target = { x: a.x + len * Math.cos(tr), y: a.y + len * Math.sin(tr) };
    }
    const li = hotGrip.li, g = hotGrip.g;
    setHotGrip(null); if (viewer.current) viewer.current.hotGrip = -1;
    await commitGripEdit(li, moveGrip(e, g, target, g.p));
  };
  const gripAction = async (what: 'addv' | 'delv' | 'arc' | 'close' | 'open' | 'reverse' | 'width', li?: number, extra?: number) => {
    const L = li ?? hotGrip?.li ?? 0;
    const x = gripCtx.current.list[L];
    if (!x) return;
    const g = hotGrip?.li === L ? hotGrip.g : null;
    let e2: any = null;
    if (what === 'addv') e2 = addVertex(x.e, g ? (g.kind === 'vertex' ? Math.max(0, g.i - 1) : g.i) : 0, g && g.kind !== 'vertex' ? undefined : undefined);
    else if (what === 'delv') e2 = g && g.kind === 'vertex' ? removeVertex(x.e, g.i) : null;
    else if (what === 'arc') e2 = g && g.kind === 'segmid' ? toggleArc(x.e, g.i) : null;
    else if (what === 'close' || what === 'open') e2 = setClosed(x.e, what === 'close');
    else if (what === 'reverse') e2 = reverse(x.e);
    else if (what === 'width') e2 = setWidth(x.e, extra ?? 0);
    setHotGrip(null); if (viewer.current) viewer.current.hotGrip = -1;
    await commitGripEdit(L, e2);
  };
  /** JOIN: the selected lines, arcs and open polylines that meet end to end become one polyline */
  const joinSelected = async () => {
    const list = gripCtx.current.list;
    if (list.length < 2) { toast(t('joinNeedTwo')); return; }
    const ext = sceneRef.current.extents;
    const tol = Math.max(1e-6, Math.hypot((ext?.maxX ?? 1) - (ext?.minX ?? 0), (ext?.maxY ?? 1) - (ext?.minY ?? 0)) * 1e-6, (8 / (viewer.current?.cam.scale || 1)));
    const j = joinEntities(list.map((x) => x.e), tol);
    if (!j) { toast(t('cantJoin')); return; }
    await runEdit({ t: 'replace', ents: list.map((x) => x.ent), items: [j] }, editsRef.current, false, true);
    toast(t('joined'));
  };
  H.current.join = joinSelected;
  /** EXPLODE: the selected blocks broken into their pieces, one level, so their points can be edited */
  const explodeSelected = async () => {
    const ents = selRef.current ? entitiesOf(idx(), selRef.current) : [];
    let all: any[] = [];
    try { all = await cadEnts(ents); } catch { all = []; }
    const blocks = ents.filter((_, i) => all[i]?.kind?.type === 'insert');
    if (!blocks.length) { toast(t('explodeNone')); return; }
    if (await runEdit({ t: 'explode', ents: blocks }, editsRef.current, false, true)) toast(t('exploded'));
  };
  H.current.explode = explodeSelected;
  H.current.restoreEdits = async (ops: EditOp[]) => { if (await runEdit(null, ops, false, true)) toast(t('editsRestored')); };
  /** OWLCAD dimensions erased together with drawing objects, so undoing the erase brings them back */
  const erasedDims = useRef<{ at: number; dims: Measurement[] }[]>([]);
  const actLog = useRef<('e' | 'm')[]>([]);
  const mkDepth = useRef(0);
  const undoEdit = () => {
    const n = editsRef.current.length;
    if (!n) return;
    const top = erasedDims.current[erasedDims.current.length - 1];
    if (top && top.at === n) { erasedDims.current.pop(); viewer.current?.addMeasurements(top.dims.map((m) => structuredClone(m))); persist(); }
    runEdit(null, editsRef.current.slice(0, -1));
  };

  const needSel = () => { if (!selRef.current && !selDimsRef.current.length) { toast(t('selectFirst')); selectTool('select'); return true; } return false; };
  const startXform = (tl: 'xmove' | 'xcopy' | 'xrotate' | 'xmirror' | 'xscale') => {
    if (needSel()) return;
    if (layout) { toast(t('layoutView')); return; }
    setPanel(null);
    selectTool(tl);
    const v = viewer.current;
    if (v && selRef.current) { v.xformPreview = highlightSegs(idx(), selRef.current); v.renderer.setHighlight(v.xformPreview); }
    setRotVal('');
  };
  /** SCALETEXT / TEXTSIZE: text heights in place, each text keeps its insertion point */
  const scaleTexts = async (o: { k?: number; h?: number }) => {
    if (needSel()) return;
    const ents = selRef.current ? entitiesOf(idx(), selRef.current) : [];
    if (!ents.length) return;
    const all = await cadEnts(ents);
    const pick: number[] = [], items: any[] = [];
    all.forEach((e: any, i: number) => {
      const k = e?.kind;
      if (!k || (k.type !== 'text' && k.type !== 'm_text') || !(k.height > 0)) return;
      pick.push(ents[i]);
      items.push({ ...e, kind: { ...k, height: o.h ?? k.height * (o.k ?? 1), ...(k.type === 'm_text' && k.rect_width ? { rect_width: k.rect_width * (o.h ? o.h / k.height : o.k ?? 1) } : {}) } });
    });
    if (!pick.length) { toast(t('noTextSel')); return; }
    await runEdit({ t: 'replace', ents: pick, items }, editsRef.current, false, true);
    toast(`${pick.length} ${t('textsScaled')}`);
  };
  H.current.xform = async (tl: Tool, a: { x: number; y: number }, b: { x: number; y: number }, angleDeg?: number) => {
    const v = viewer.current;
    if (!v) return;
    if (mkMoveRef.current && tl === 'xmove') {
      const m = mkMoveRef.current; mkMoveRef.current = null;
      const dx = b.x - a.x, dy = b.y - a.y;
      v.editMarkup(m, { pts: m.pts.map((p) => ({ x: p.x + dx, y: p.y + dy })) });
      persist(); selectTool('select'); setMkSel(m); v.selMarkupId = m.id; v.drawOverlay();
      return;
    }
    const o = sceneRef.current.origin;
    const rot = tl === 'xrotate' ? (angleDeg !== undefined ? (angleDeg * Math.PI) / 180 : Math.atan2(b.y - a.y, b.x - a.x)) : 0;
    const dx = b.x - a.x, dy = b.y - a.y;
    const k = v.scaleFactor;
    const th = Math.atan2(dy, dx), c2 = Math.cos(2 * th), s2 = Math.sin(2 * th);
    if (tl === 'xmirror' && !(Math.hypot(dx, dy) > 0)) return;
    // OWLCAD dimensions in the selection move with it
    const dims = v.measurements.filter((m) => selDimsRef.current.includes(m.id));
    const tf = (p: { x: number; y: number }) => tl === 'xrotate'
      ? { x: a.x + (p.x - a.x) * Math.cos(rot) - (p.y - a.y) * Math.sin(rot), y: a.y + (p.x - a.x) * Math.sin(rot) + (p.y - a.y) * Math.cos(rot) }
      : tl === 'xscale' ? { x: a.x + (p.x - a.x) * k, y: a.y + (p.y - a.y) * k }
      : tl === 'xmirror' ? { x: a.x + c2 * (p.x - a.x) + s2 * (p.y - a.y), y: a.y + s2 * (p.x - a.x) - c2 * (p.y - a.y) }
      : { x: p.x + dx, y: p.y + dy };
    const copyMode = tl === 'xcopy' || (tl === 'xmirror' && mirrorKeep);
    if (dims.length) {
      if (copyMode) v.addMeasurements(dims.map((m) => ({ ...structuredClone(m), pts: m.pts.map(tf), tp: m.tp ? tf(m.tp) : m.tp })));
      else for (const m of dims) v.editMeasurement(m, { pts: m.pts.map(tf), ...(m.tp ? { tp: tf(m.tp) } : {}) });
      persist();
    }
    selectTool('select');
    const ents = selRef.current ? entitiesOf(idx(), selRef.current) : [];
    if (ents.length) {
      const ax = a.x + o[0], ay = a.y + o[1];
      const spec = tl === 'xrotate' ? { rotateZ: rot, origin: [ax, ay] as [number, number] }
        : tl === 'xscale' ? { scale: k, origin: [ax, ay] as [number, number] }
        : tl === 'xmirror' ? { matrix: [c2, s2, 0, ax - (c2 * ax + s2 * ay), s2, -c2, 0, ay - (s2 * ax - c2 * ay), 0, 0, 1, 0] }
        : { translate: [dx, dy] as [number, number] };
      await runEdit({ t: copyMode ? 'copy' : 'xf', ents, spec }, editsRef.current, !copyMode);
    } else if (selRef.current) applySelection(selRef.current);
  };
  const rotateBy = (deg: number) => {
    const v = viewer.current;
    if (!v || !v.draft.length || !Number.isFinite(deg)) return;
    const a = v.draft[0];
    v.draft = [];
    H.current.xform('xrotate', a, a, deg);
  };
  // ---- drawing new objects
  const flushDraw = async () => {
    clearTimeout(flushT.current);
    if (flushing.current) { flushT.current = setTimeout(flushDraw, 300); return; }
    const items = drawQ.current.slice();
    if (!items.length) return;
    flushing.current = true;
    try {
      await runEdit({ t: 'add', items }, editsRef.current, false, true);
    } finally {
      drawQ.current = drawQ.current.slice(items.length);
      const v = viewer.current;
      if (v) { v.pendingEnts = drawQ.current; v.drawOverlay(); }
      flushing.current = false;
      if (drawQ.current.length) flushT.current = setTimeout(flushDraw, 300);
    }
  };
  const queueAdd = (items: any[], now = false) => {
    const v = viewer.current;
    if (!v || !items.length) return;
    drawQ.current = [...drawQ.current, ...items];
    v.pendingEnts = drawQ.current;
    v.drawOverlay();
    clearTimeout(flushT.current);
    flushT.current = setTimeout(flushDraw, now ? 0 : 900);
  };
  const absP = (q: { x: number; y: number }) => ({ x: q.x + sceneRef.current.origin[0], y: q.y + sceneRef.current.origin[1] });
  /** text height for new text: the drawing's usual text size */
  const defTextH = () => { const v = viewer.current; const h = v ? v.dimSizes.txt : 2.5; return String(+h.toPrecision(3)); };
  H.current.draw = (kind: DrawKind, pts: { x: number; y: number }[], closed?: boolean) => {
    if (layout) { toast(t('layoutView')); return; }
    const L = drawLayer, A = pts.map(absP);
    let items: any[] = [];
    if (kind === 'line') { if (Math.hypot(A[1].x - A[0].x, A[1].y - A[0].y) > 0) items = [mkLine(A[0], A[1], L)]; }
    else if (kind === 'pline') items = [mkPoly(A, !!closed, L)];
    else if (kind === 'circle') { const r = Math.hypot(A[1].x - A[0].x, A[1].y - A[0].y); if (r > 0) items = [mkCircle(A[0], r, L)]; }
    else if (kind === 'arc') { const a = arc3(A[0], A[1], A[2], L); if (a) items = [a]; else toast(t('cantDraw')); }
    else if (kind === 'rect') {
      const [p, q] = A;
      if (p.x !== q.x && p.y !== q.y) items = [mkPoly([p, { x: q.x, y: p.y }, q, { x: p.x, y: q.y }], true, L)];
    } else if (kind === 'text') { setTextDlg({ p: A[0], value: '', h: defTextH(), rot: '0', align: 'left', mtext: mtextPref.current }); mtextPref.current = false; return; }
    else if (kind === 'leader') { setTextDlg({ p: A[1], tip: A[0], value: '', h: defTextH(), rot: '0', align: 'left', mtext: true }); return; }
    queueAdd(items);
  };
  const saveText = async () => {
    const d = textDlg;
    if (!d) return;
    const h = parseFloat(d.h), rot = ((parseFloat(d.rot) || 0) * Math.PI) / 180;
    if (!d.value.trim() || !(h > 0)) { setTextDlg(null); return; }
    setTextDlg(null);
    if (d.ent !== undefined && d.e) {
      // edit an existing TEXT / MTEXT and keep its style, layer and colour
      const e = d.e, k = e.kind;
      const multi = d.value.includes('\n');
      let item: any;
      if (k.type === 'm_text') item = { ...e, kind: { ...k, value: d.value.split(/\r?\n/).join('\\P'), plain: d.value, height: h, rotation: rot } };
      else if (k.type === 'text' && !multi) item = { ...e, kind: { ...k, value: d.value, height: h, rotation: rot } };
      else { const n = mkText(d.p, d.value, h, rot, e.layer, d.align); item = { ...n, color: e.color, lineweight: e.lineweight }; }
      await runEdit({ t: 'replace', ents: [d.ent], items: [item] }, editsRef.current, false, true);
      return;
    }
    if (d.tip) {
      const solid = (ring: { x: number; y: number }[]) => makeHatch([ring], { pattern: 'SOLID', scale: 1, angle: 0, layer: drawLayer });
      queueAdd(mkLeader(d.tip, d.p, d.value, h, drawLayer, solid), true);
      return;
    }
    const w = parseFloat(d.width ?? '');
    queueAdd([mkText(d.p, d.value, h, rot, drawLayer, d.align, { mtext: !!d.mtext, width: w > 0 ? w : 0 })], true);
  };
  const editText = async (ent: number) => {
    try {
      const [e] = await cadEnts([ent]);
      const k = e?.kind;
      if (!k || (k.type !== 'text' && k.type !== 'm_text')) return;
      const value = k.type === 'm_text' ? String(k.plain ?? String(k.value ?? '').replace(/\\P/g, '\n')) : String(k.value ?? '');
      setTextDlg({ p: { x: k.position.x, y: k.position.y }, value, h: String(+(+k.height).toPrecision(4)), rot: String(+(((k.rotation || 0) * 180) / Math.PI).toFixed(2)), align: 'left', ent, e });
    } catch { toast(t('failed')); }
  };
  /** an entity under a tap (TRIM / OFFSET / FILLET) */
  const entAt = async (x: number, y: number, tol: number, seg: number): Promise<number> => {
    const sc = sceneRef.current, ix = idx();
    const k = seg >= 0 ? sc.segItems[seg] : 0xffffffff;
    let ent = k !== 0xffffffff ? ix.itemEnt(k) : -1;
    if (ent < 0) { try { const r = await pickCad(x, y, tol); ent = (r?.hit?.modelPath ?? r?.hit?.path)?.[0] ?? -1; } catch { ent = -1; } }
    return ent;
  };
  /** cutting edges for TRIM: every visible segment of other objects near the one picked (absolute coords) */
  const cuttersFor = (ent: number): [number, number, number, number][] => {
    const v = viewer.current!, sc = sceneRef.current, ix = idx(), o = sc.origin;
    const S = sc.segs, I = sc.segItems, n = S.length / 4;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (let i = 0; i < n; i++) {
      const k = I[i]; if (k === 0xffffffff || ix.itemEnt(k) !== ent) continue;
      x0 = Math.min(x0, S[4 * i], S[4 * i + 2]); x1 = Math.max(x1, S[4 * i], S[4 * i + 2]);
      y0 = Math.min(y0, S[4 * i + 1], S[4 * i + 3]); y1 = Math.max(y1, S[4 * i + 1], S[4 * i + 3]);
    }
    if (!(x1 >= x0)) return [];
    const m = Math.max(x1 - x0, y1 - y0) * 0.01 + 1e-9;
    x0 -= m; y0 -= m; x1 += m; y1 += m;
    const out: [number, number, number, number][] = [];
    for (let i = 0; i < n && out.length < 200000; i++) {
      const k = I[i]; if (k === 0xffffffff || !v.visible[ix.layer[k]] || ix.itemEnt(k) === ent) continue;
      const ax = S[4 * i], ay = S[4 * i + 1], bx = S[4 * i + 2], by = S[4 * i + 3];
      if (Math.max(ax, bx) < x0 || Math.min(ax, bx) > x1 || Math.max(ay, by) < y0 || Math.min(ay, by) > y1) continue;
      out.push([ax + o[0], ay + o[1], bx + o[0], by + o[1]]);
    }
    return out;
  };
  H.current.entTap = async (tl: Tool, p: { x: number; y: number }, tol: number, seg: number) => {
    // OFFSET's second tap only gives the side: it needs no object under it
    if (tl === 'offset' && pickState.current) {
      const d = parseFloat(offDist);
      const r = d > 0 ? offsetEntity(pickState.current.e, d, absP(p)) : null;
      pickState.current = null; setPickStep(0); applySelection(null);
      if (!r) { toast(t('cantOffset')); return; }
      await runEdit({ t: 'add', items: [r] }, editsRef.current, false, true);
      return;
    }
    const ent = await entAt(p.x, p.y, tol, seg);
    if (ent < 0) { toast(t('pickObject')); return; }
    const A = absP(p);
    let e: any;
    try { [e] = await cadEnts([ent]); } catch { e = null; }
    if (!e) { toast(t('failed')); return; }
    if (tl === 'trim') {
      const pieces = trimEntity(e, A, cuttersFor(ent));
      if (!pieces) { toast(t('cantTrim')); return; }
      await runEdit({ t: 'replace', ents: [ent], items: pieces }, editsRef.current, false, true);
    } else if (tl === 'offset') {
      const d = parseFloat(offDist);
      if (!(d > 0)) { toast(t('offsetDistFirst')); return; }
      if (!pickState.current) {
        pickState.current = { ent, e, p: A }; setPickStep(1);
        applySelection(fromEntities(idx(), [ent]));
        return;
      }
      const r = offsetEntity(pickState.current.e, d, A);
      pickState.current = null; setPickStep(0); applySelection(null);
      if (!r) { toast(t('cantOffset')); return; }
      await runEdit({ t: 'add', items: [r] }, editsRef.current, false, true);
    } else if (tl === 'fillet') {
      if (!pickState.current) {
        if (e.kind?.type !== 'line') { toast(t('filletLines')); return; }
        pickState.current = { ent, e, p: A }; setPickStep(1);
        applySelection(fromEntities(idx(), [ent]));
        return;
      }
      const f = pickState.current;
      if (f.ent === ent) return;
      pickState.current = null; setPickStep(0); applySelection(null);
      const res = filletLines(f.e, f.p, e, A, Math.max(0, parseFloat(filletR) || 0), f.e.layer);
      if (!res) { toast(t('cantFillet')); return; }
      await runEdit({ t: 'replace', ents: [f.ent, ent], items: res }, editsRef.current, false, true);
    }
  };
  const startDraw = (tl: Tool) => {
    if (layout) { toast(t('layoutView')); return; }
    setPanel(null);
    pickState.current = null; setPickStep(0);
    // drawing and TRIM / OFFSET / FILLET work on what is tapped, not on a selection
    clearSelection();
    const v0 = viewer.current;
    if (v0) { v0.editDimId = null; v0.drawOverlay(); }
    if (tl === 'offset' && !offDist) { const v = viewer.current; if (v) setOffDist(String(+(v.dimSizes.txt * 4).toPrecision(2))); }
    selectTool(tl);
  };
  const drawUndo = () => {
    const v = viewer.current;
    if (!v) return;
    if (v.draft.length) { v.undo(); return; }
    if (drawQ.current.length) { drawQ.current = drawQ.current.slice(0, -1); v.pendingEnts = drawQ.current; v.drawOverlay(); if (!drawQ.current.length) clearTimeout(flushT.current); return; }
    undoEdit();
  };
  const eraseSel = async () => {
    const v = viewer.current;
    if (!v || needSel()) return;
    const dims = v.measurements.filter((m) => selDimsRef.current.includes(m.id));
    for (const m of dims) v.remove('m', m);
    if (dims.length) { setDims([], 'replace'); persist(); }
    const ents = selRef.current ? entitiesOf(idx(), selRef.current) : [];
    if (ents.length) { const ok = await runEdit({ t: 'del', ents }); if (ok && dims.length) erasedDims.current.push({ at: editsRef.current.length, dims: dims.map((m) => structuredClone(m)) }); }
    else if (dims.length) toast(t('deleted'));
  };
  const changeProps = (p: { layer?: string; color?: EntColor; lw?: EntLw }) => {
    if (!selRef.current) { toast(t('selectFirst')); return; }
    const ents = entitiesOf(idx(), selRef.current);
    if (ents.length) runEdit({ t: 'prop', ents, ...p }, editsRef.current, true);
  };
  const hideSel = () => {
    if (needSel() || !selRef.current) return;
    runEdit({ t: 'vis', ents: entitiesOf(idx(), selRef.current), show: false });
  };
  const hiddenCount = edits.filter((o) => o.t === 'vis' && !(o as any).show).length;
  const unhideAll = () => runEdit(null, editsRef.current.filter((o) => o.t !== 'vis'));
  const selectAll = () => {
    const v = viewer.current;
    if (!v) return;
    const ix = idx(), sc = sceneRef.current;
    const ents = new Set<number>();
    const loose = selectWhere(ix, v.visible, () => true);
    for (const k of loose.items) { const e = ix.itemEnt(k); if (e >= 0) ents.add(e); }
    sc.texts.forEach((tx) => { if (v.visible[tx.layer] && (tx.ent ?? -1) >= 0) ents.add(tx.ent!); });
    for (const [e] of ix.allEntBoxes()) ents.add(e);
    applySelection(fromEntities(ix, ents));
    setDims(v.measurements.filter((m) => m.kind.startsWith('dim')).map((m) => m.id), 'replace');
  };
  const selectSimilar = () => {
    const v = viewer.current;
    const cur = selRef.current;
    if (!v) return;
    const k0 = pickItem >= 0 ? pickItem : cur?.items[0] ?? -1;
    if (k0 < 0) { toast(t('selectFirst')); return; }
    const ix = idx(), sc = sceneRef.current;
    const L = ix.layer[k0], K = sc.itemKind[k0];
    select(wholeEntities(ix, selectWhere(ix, v.visible, (k) => ix.layer[k] === L && sc.itemKind[k] === K), true), 'add');
  };
  const selAction = (a: SelAction) => {
    const v = viewer.current;
    if (!v) return;
    switch (a) {
      case 'props': set({ propsOpen: !settings.propsOpen }); setDockCollapsed(false); break;
      case 'move': startXform('xmove'); break;
      case 'copy': startXform('xcopy'); break;
      case 'rotate': startXform('xrotate'); break;
      case 'erase': eraseSel(); break;
      case 'hide': hideSel(); break;
      case 'isolate': v.isolateSelection = !v.isolateSelection; v.requestRender(); refresh(); break;
      case 'zoom': if (summary?.bbox) { const b = summary.bbox; v.zoomToBox(b.minX, b.minY, b.maxX, b.maxY); } break;
      case 'similar': selectSimilar(); break;
      case 'clear': clearSelection(); break;
      case 'undoEdit': undoEdit(); break;
      case 'tools': setPanel('seltools'); break;
      case 'info': copySelection(); break;
      case 'join': joinSelected(); break;
      case 'explode': explodeSelected(); break;
    }
  };
  H.current.clear = clearSelection;
  H.current.erase = eraseSel;
  const selToolPick = (s2: SelTool) => {
    setPanel(null);
    switch (s2) {
      case 'pick': selectTool('select'); break;
      case 'selbox': selectTool('selbox'); break;
      case 'lasso': selectTool('lasso'); break;
      case 'all': selectTool('select'); selectAll(); break;
      case 'similar': selectSimilar(); break;
      case 'qselect': setPanel('qselect'); break;
      case 'clear': clearSelection(); break;
      case 'unhide': unhideAll(); break;
    }
  };

  // ---- mount viewer
  useEffect(() => {
    const v = new Viewer2D(host.current!, settings, {
      onPick: (x, y, tol, seg) => H.current.tapPick(x, y, tol, seg),
      onLasso: (poly, crossing) => H.current.lasso(poly, crossing),
      onXform: (tl, a, b) => H.current.xform(tl, a, b),
      onDraw: (kind, pts, closed) => H.current.draw(kind, pts, closed),
      onEntTap: (tl, p, tol, seg) => H.current.entTap(tl, p, tol, seg),
      onMeasure: (m) => { setLast(m); persist(); refresh(); },
      onAreaTap: (p) => H.current.areaTap(p),
      onGripDrag: (gi, p, from) => H.current.gripDrag?.(gi, p, from) ?? null,
      onGripDrop: (gi, p, from) => H.current.gripDrop?.(gi, p, from),
      onGripTap: (gi) => H.current.gripTap?.(gi),
      onMarkupPick: (m) => { const vv = viewer.current; if (!vv) return; vv.selMarkupId = m.id; vv.drawOverlay(); setMkSel(m); },
      onDimPick: (m) => H.current.dimTap(m),
      onNeedBaseDim: () => toast(t('needBaseDim')),
      onToolPoints: (n) => setDraftN(n),
      onMarkupNote: (p) => { setNoteAt(p); setNoteText(''); },
      onHistory: () => {
        const d = viewer.current?.undoDepth ?? 0;
        if (d > mkDepth.current) actLog.current.push('m');
        else if (d < mkDepth.current) { const i = actLog.current.lastIndexOf('m'); if (i >= 0) actLog.current.splice(i, 1); }
        mkDepth.current = d;
        persist(); refresh();
      },
      onRadiusPick: async (p, tol) => {
        try {
          const r = await pickCad(p.x, p.y, tol);
          const h = r.hit;
          const o = sceneRef.current.origin;
          if (h && (h.kind === 'circle' || h.kind === 'arc')) {
            let cx: number, cy: number, rad: number;
            const e = r.entity?.kind;
            if (e && (e.type === 'circle' || e.type === 'arc') && h.path.length === 1) { cx = e.center.x - o[0]; cy = e.center.y - o[1]; rad = e.radius; }
            else if (h.kind === 'circle' && h.bbox) {
              cx = (h.bbox.min[0] + h.bbox.max[0]) / 2 - o[0]; cy = (h.bbox.min[1] + h.bbox.max[1]) / 2 - o[1];
              rad = ((h.bbox.max[0] - h.bbox.min[0]) + (h.bbox.max[1] - h.bbox.min[1])) / 4;
            } else { toast(t('noCircle')); return; }
            const a = Math.atan2(p.y - cy, p.x - cx);
            v.addRadius({ x: cx, y: cy }, rad, { x: cx + rad * Math.cos(a), y: cy + rad * Math.sin(a) }, h.kind === 'arc');
          } else toast(t('noCircle'));
        } catch { toast(t('noCircle')); }
      },
      onCalibrate: (a, b) => { setCalib({ d: Math.hypot(b.x - a.x, b.y - a.y) }); setCalibVal(''); },
      onBoxSelect: (a, b, crossing) => H.current.box(a, b, crossing),
      onViewChange: () => {
        const pct = (v.cam.scale / (v.fitScale || 1)) * 100;
        setZoomPct(pct >= 10 ? `${Math.round(pct)}%` : `${pct.toPrecision(2)}%`);
      },
    });
    viewer.current = v;
    (window as any).__owl2d = v;
    v.setScene(scene0);
    v.fileDimStyles = (scene0.dimStyles ?? []) as any;
    loadNotes<Notes>(fileKey).then((n) => {
      if (!n) return;
      v.adopt(n.measurements ?? [], n.markups ?? []);
      if (n.calibMpu && n.calibMpu > 0) { v.calibMpu = n.calibMpu; setCalibMpu(n.calibMpu); }
      if (n.unitOverride) { v.unitOverride = n.unitOverride; setUnitOv(n.unitOverride); }
      if (Array.isArray(n.views)) { viewsRef.current = n.views; setViews(n.views); }
      if (n.dimStyle && n.dimStyle.txt > 0) v.dimStyle = n.dimStyle;
      if (n.curDimStyle && v.fileDimStyles.some((d) => d.name === n.curDimStyle)) v.curDimStyle = n.curDimStyle;
      if (Array.isArray(n.edits) && n.edits.length) H.current.restoreEdits(n.edits);
      v.drawOverlay();
      refresh();
    });
    // lineweights + linetypes come a moment later from the worker
    cadStyles().then((st) => { if (viewer.current === v) { v.applyStyles(st); setStyles(st); } }).catch(() => {});
    // attached references and pictures from earlier visits
    restoreAttachments(v);
    setTimeout(() => { try { const u = v.thumbnail(320); if (u) setThumb(fileKey, u); } catch {} }, 1200);
    const key = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      if (e.key === 'Escape') { if (v.tool === 'select' && !document.querySelector('.popover-wrap, .sheet')) H.current.clear?.(); selectTool('select'); setPanel(null); }
      else if ((e.key === 'Delete' || e.key === 'Backspace') && v.tool === 'select') { H.current.erase?.(); e.preventDefault(); }
      else if (e.key === 'Enter' && (v.tool === 'area' || v.tool === 'chain' || v.tool === 'dpline' || v.tool === 'dline') && !(e.target instanceof HTMLInputElement)) v.finishDraft();
      else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { if (e.shiftKey) v.redo(); else v.undo(); e.preventDefault(); }
      else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') { v.redo(); e.preventDefault(); }
      else if (/^[a-zA-Z]$/.test(e.key) && !e.ctrlKey && !e.metaKey) { setPanel('cmd'); setCmd(e.key.toUpperCase()); e.preventDefault(); }
    };
    window.addEventListener('keydown', key);
    return () => { window.removeEventListener('keydown', key); v.destroy(); viewer.current = null; };
  }, [scene0]);

  useEffect(() => {
    const v = viewer.current;
    if (!v) return;
    v.settings = settings;
    v.preciseHold = settings.preciseMode;
    v.requestRender();
  }, [settings]);

  // android back: close panel → leave tool → leave layout → leave file
  useEffect(() => {
    registerBack(() => {
      if (calib) { setCalib(null); return true; }
      if (panel) { setPanel(null); return true; }
      if (tool !== 'select') { selectTool('select'); return true; }
      if (selRef.current || selDimsRef.current.length) { clearSelection(); return true; }
      if (layout) { showLayout(null); return true; }
      onBack();
      return true;
    });
    return () => registerBack(null);
  }, [panel, tool, layout, calib]);

  /** BOUNDARY-style area: the closed region around the tap becomes an area measurement */
  H.current.areaTap = (p: { x: number; y: number }) => {
    const v = viewer.current, sc = sceneRef.current;
    if (!v) return;
    const e = sc.extents, size = Math.max(e.maxX - e.minX, e.maxY - e.minY) || 1;
    const view = Math.max(host.current?.clientWidth ?? 400, host.current?.clientHeight ?? 400) / v.cam.scale;
    const gap = parseFloat(qtoRef.current.gap) || 0;
    const r = regionAt(p.x, p.y, { segs: sc.segs, layers: sc.layers, visible: v.visible, start: Math.min(size, view) / 6, max: size * 1.2, gap: gap > 0 ? gap / (v.fmt.mpu ? 1 : 1) : 0 });
    if (!r) { toast(t('areaNotClosed')); return; }
    const m: Measurement = { id: Date.now() % 1e9, kind: 'area', pts: r.pts };
    v.addMeasurements([m]);
    setLast(m); persist(); refresh();
    const sign = qtoRef.current.sign;
    setQto({ ...qtoRef.current, regions: [...qtoRef.current.regions, { id: m.id, area: r.area, perimeter: r.perimeter, sign }] });
    toast(`${sign < 0 ? '−' : '+'} ${v.fmt.area(r.area)}`);
  };
  /** totals of the selected objects: lengths, areas, perimeters and blocks, by layer */
  const qtoFromSelection = async () => {
    const ents = selRef.current ? entitiesOf(idx(), selRef.current) : [];
    if (!ents.length) { setQto({ ...qtoRef.current, sum: null }); return; }
    setQto({ ...qtoRef.current, busy: true });
    try {
      const out: any[] = [];
      for (let i = 0; i < ents.length; i += 2000) out.push(...(await cadEnts(ents.slice(i, i + 2000))));
      setQto({ ...qtoRef.current, busy: false, sum: qtySummarize(out.map((e) => entityQty(e))) });
    } catch { setQto({ ...qtoRef.current, busy: false }); toast(t('failed')); }
  };
  const openQto = () => { setPanel('qto'); qtoFromSelection(); };
  const qtoRows = (): (string | number)[][] => {
    const f = viewer.current?.fmt, q = qtoRef.current;
    const L = (x: number) => (f ? f.len(x) : String(x)), A = (x: number) => (f ? f.area(x) : String(x));
    const rows: (string | number)[][] = [];
    if (q.sum) {
      rows.push([t('qtoSelection')], [t('qtoCount'), t('qtoLength'), t('qtoArea'), t('perimeter')], [q.sum.count, L(q.sum.length), A(q.sum.area), L(q.sum.perimeter)], []);
      rows.push([t('qtoByLayer')], [t('layer'), t('qtoCount'), t('qtoLength'), t('qtoArea'), t('perimeter')]);
      for (const r of q.sum.byLayer) rows.push([r.key, r.count, L(r.length), A(r.area), L(r.perimeter)]);
      if (q.sum.blocks.length) { rows.push([], [t('qtoBlocks')], [t('block'), t('qtoCount')]); for (const b of q.sum.blocks) rows.push([b.key, b.count]); }
    }
    if (q.regions.length) {
      rows.push([], [t('qtoRegions')], ['#', t('qtoArea'), t('perimeter')]);
      q.regions.forEach((r, i) => rows.push([`${r.sign < 0 ? '−' : '+'}${i + 1}`, A(r.area), L(r.perimeter)]));
      rows.push([t('qtoNet'), A(q.regions.reduce((a, r) => a + r.sign * r.area, 0))]);
    }
    return rows;
  };
  const qtoExport = async (how: 'copy' | 'csv' | 'xlsx') => {
    const rows = qtoRows();
    if (!rows.length) return;
    if (how === 'xlsx') {
      const header: number[] = [];
      rows.forEach((r, i) => { if (r.length === 1) header.push(i, i + 1); });
      const cells = rows.map((r) => r.map((c) => (typeof c === 'string' ? measured(c) : c)));
      try { await saveFile(`${scene.name.replace(/\.[^.]+$/, '')}-QTO.xlsx`, xlsx([{ name: t('qto'), rows: [[scene.name], [], ...cells], header: header.map((i) => i + 2), title: scene.name, rtl: lang === 'ar' }]), XLSX_MIME); toast(t('saved')); } catch (e: any) { toast(`${t('failed')}: ${e?.message ?? e}`); }
      return;
    }
    if (how === 'copy') { try { await navigator.clipboard.writeText(rows.map((r) => r.join('\t')).join('\n')); toast(t('copied')); } catch {} return; }
    try { await saveFile(`${scene.name.replace(/\.[^.]+$/, '')}-QTO.csv`, new Blob([toCsv(rows)], { type: 'text/csv' }), 'text/csv'); toast(t('saved')); } catch (e: any) { toast(`${t('failed')}: ${e?.message ?? e}`); }
  };

  const zoomToMarkup = (m: Markup) => {
    const v = viewer.current; if (!v || !m.pts.length) return;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const p of m.pts) { x0 = Math.min(x0, p.x); y0 = Math.min(y0, p.y); x1 = Math.max(x1, p.x); y1 = Math.max(y1, p.y); }
    const pad = Math.max(x1 - x0, y1 - y0, 1) * 0.6;
    v.zoomToBox?.(x0 - pad, y0 - pad, x1 + pad, y1 + pad);
    v.drawOverlay();
  };
  const selectTool = (tl: Tool) => {
    const v = viewer.current;
    if (!v) return;
    if (layout && tl !== 'select' && tl !== 'zoomwin') { toast(t('layoutView')); return; }
    if (drawQ.current.length && !DRAW_TOOLS.includes(tl)) flushDraw();
    if (!PICK_TOOLS.includes(tl)) { pickState.current = null; setPickStep(0); }
    if (tl === 'areatap') H.current.clear?.();
    setTool(tl);
    v.setTool(tl);
    if (tl !== 'select') { v.selectionBox = null; v.renderer.setHighlight(null); v.requestRender(); }
  };

  const setLayer = (i: number, on: boolean) => {
    viewer.current?.setLayerVisible(i, on);
    setVis((prev) => { const n = prev.slice(); n[i] = on; return n; });
  };
  const allLayers = (on: boolean) => {
    viewer.current?.setAllLayers(on);
    setVis(scene.layers.map(() => on));
  };
  const isolate = (i: number) => {
    const n = scene.layers.map((_, j) => j === i);
    n.forEach((on, j) => viewer.current?.setLayerVisible(j, on));
    setVis(n);
  };
  const findLayer = (name: string) => scene.layers.findIndex((l) => l.name.toLowerCase() === name.toLowerCase());

  // ---- layouts
  const showLayout = async (index: number | null) => {
    const v = viewer.current;
    if (!v) return;
    setPanel(null);
    if (index === null) { v.setLayout(null); setLayoutState(null); return; }
    setTool('select');
    let L = layoutCache.current.get(index);
    if (!L) {
      const info = scene.layouts.find((x) => x.index === index);
      setBusy(t('rebuilding'));
      try { L = await cadLayout(index, info?.name ?? 'Layout', bgColor(settings)); layoutCache.current.set(index, L); }
      catch (e: any) { toast(`${t('failed')}: ${e?.message ?? e}`); return; }
      finally { setBusy(''); }
    }
    if (viewer.current !== v) return;
    v.setLayout(L);
    setLayoutState(L);
  };

  // ---- references and pictures
  async function restoreAttachments(v: Viewer2D) {
    const list = await listAttachments(fileKey);
    const xs = new Set<string>(), is = new Set<string>();
    for (const a of list) {
      const blob = await loadAttachment(fileKey, a.kind, a.name);
      if (!blob || viewer.current !== v) continue;
      try {
        if (a.kind === 'img') { await attachImage(v, a.name, blob); is.add(a.name); }
        else { await attachXref(v, a.name, await blob.arrayBuffer()); xs.add(a.name); }
      } catch { /* a broken attachment is skipped */ }
    }
    if (viewer.current === v) setAttached({ xref: xs, img: is });
  }
  async function attachImage(v: Viewer2D, path: string, blob: Blob) {
    const bmp = await createImageBitmap(blob);
    v.renderer.setTexture(path, bmp);
    v.requestRender();
  }
  async function attachXref(v: Viewer2D, name: string, buf: ArrayBuffer) {
    const xs = await cadXref(buf, name, bgColor(settings));
    const inserts = scene.xrefs.filter((x) => x.name === name);
    inserts.forEach((ins, i) => {
      const placed = placeXref(xs, ins.m, scene.origin, name);
      v.addXref({ key: `${name}#${i}`, name, gpu: v.renderer.makeGpu(placed), scene: placed, visible: placed.layers.map(() => true), shown: true });
    });
  }
  const startAttach = (kind: 'xref' | 'img', name: string) => {
    pendingRef.current = { kind, name };
    (kind === 'img' ? imgIn : xrefIn).current?.click();
  };
  const onAttachFile = async (f: File | undefined) => {
    const pend = pendingRef.current;
    const v = viewer.current;
    pendingRef.current = null;
    if (!f || !pend || !v) return;
    try {
      setBusy(t('attach'));
      if (pend.kind === 'img') { await attachImage(v, pend.name, f); }
      else {
        for (const o of v.xrefs.filter((x) => x.name === pend.name)) v.removeXref(o.key);
        await attachXref(v, pend.name, await f.arrayBuffer());
      }
      await saveAttachment(fileKey, pend.kind, pend.name, f);
      setAttached((a) => { const n = { xref: new Set(a.xref), img: new Set(a.img) }; n[pend.kind].add(pend.name); return n; });
      toast(t('attached'));
    } catch (e: any) {
      toast(`${pend.kind === 'xref' ? t('xrefFailed') : t('failed')}: ${String(e?.message ?? e).slice(0, 120)}`);
    } finally { setBusy(''); }
  };
  const detach = async (kind: 'xref' | 'img', name: string) => {
    const v = viewer.current;
    if (!v) return;
    if (kind === 'xref') for (const o of v.xrefs.filter((x) => x.name === name)) v.removeXref(o.key);
    else { const tx = v.renderer.textures.get(name); if (tx) { v.renderer.gl.deleteTexture(tx.tex); v.renderer.textures.delete(name); } v.requestRender(); }
    await removeAttachment(fileKey, kind, name);
    setAttached((a) => { const n = { xref: new Set(a.xref), img: new Set(a.img) }; n[kind].delete(name); return n; });
  };

  const onCompareFile = async (f: File | undefined) => {
    const v = viewer.current;
    if (!f || !v) return;
    try {
      setBusy(t('compare'));
      for (const o of v.xrefs.filter((x) => x.key.startsWith('compare#'))) v.removeXref(o.key);
      const xs = await cadXref(await f.arrayBuffer(), f.name, bgColor(settings));
      const placed = placeXref(xs, [1, 0, 0, 1, 0, 0], scene.origin, f.name);
      // only what changed: red is new in the other drawing, green is gone from it
      const d = diffScenes(scene, placed, f.name);
      for (const [k, sc, tint] of [['rem', d.removed, [46, 196, 110]], ['add', d.added, [255, 77, 79]]] as const) {
        if (sc.segs.length || sc.texts.length) v.addXref({ key: `compare#${k}#${f.name}`, name: f.name, gpu: v.renderer.makeGpu(sc), scene: sc, visible: sc.layers.map(() => true), shown: true, tint: [...tint] as [number, number, number] });
      }
      const added = d.addedSegs + d.addedTexts, removed = d.removedSegs + d.removedTexts;
      const ex = [d.added, d.removed].filter((x) => x.segs.length).map((x) => x.extents);
      const box: [number, number, number, number] | null = ex.length ? [Math.min(...ex.map((x) => x.minX)), Math.min(...ex.map((x) => x.minY)), Math.max(...ex.map((x) => x.maxX)), Math.max(...ex.map((x) => x.maxY))] : null;
      setCompareStat({ added, removed, box });
      setCompareName(f.name);
      setPanel(null);
      toast(added + removed ? `${t('compareFound')}: +${added} / −${removed}` : t('compareSame'));
    } catch (e: any) { toast(`${t('failed')}: ${String(e?.message ?? e).slice(0, 120)}`); }
    finally { setBusy(''); }
  };
  const endCompare = () => {
    const v = viewer.current;
    if (!v) return;
    for (const o of v.xrefs.filter((x) => x.key.startsWith('compare#'))) v.removeXref(o.key);
    setCompareName(null); setCompareStat(null);
  };
  const saveView = (name: string) => {
    const v = viewer.current;
    if (!v || layout) return;
    const nm = name.trim() || `${t('savedViews')} ${viewsRef.current.length + 1}`;
    const list = [...viewsRef.current.filter((x) => x.name !== nm), { name: nm, ...v.cam.snapshot() }];
    viewsRef.current = list; setViews(list); setViewName(''); persist();
  };
  const goView = (vw: SavedView) => {
    const v = viewer.current;
    if (!v) return;
    if (layout) showLayout(null);
    v.cam.restore(vw); v.requestRender(); setPanel(null);
  };
  const delView = (vw: SavedView) => { const list = viewsRef.current.filter((x) => x !== vw); viewsRef.current = list; setViews(list); persist(); };
  const copySelection = async () => {
    if (!summary || !fmt) return;
    const lines = [`OWLCAD — ${scene.name}`, `${t('selection')}: ${summary.count} (+${summary.texts} ${t('texts')})`, `${t('totalLength')}: ${fmt.len(summary.length)}`,
      `${t('byKind')}: ${summary.byKind.map(([k, n]) => `${k} ${n}`).join(', ')}`, `${t('byLayer')}: ${summary.byLayer.map(([k, n]) => `${k} ${n}`).join(', ')}`];
    try { await navigator.clipboard.writeText(lines.join('\n')); toast(t('copied')); }
    catch { await saveFile(`${scene.name} - selection.txt`, new Blob([lines.join('\r\n')], { type: 'text/plain' }), 'text/plain'); }
  };

  // ---- export
  const exportAs = async (f: 'png' | 'pdf' | 'dxf' | 'csv') => {
    const v = viewer.current;
    if (!v) return;
    const base = scene.name.replace(/\.[^.]+$/, '') + (layout ? ` - ${layout.name}` : '');
    setPanel(null);
    try {
      setBusy(f.toUpperCase());
      if (f === 'dxf') {
        const dims = v.measurements.filter((m) => m.kind.startsWith('dim'));
        const lab = (m: Measurement) => { const val = fmt0 ? measureText(m, fmt0, scene.origin, '')[0] : ''; return m.text ? m.text.replace('<>', val) : val; };
        const fmt0 = v.fmt;
        const extra = dims.length ? dimEntities(dims, scene.origin, v.dimSizes, lab, (n) => v.fileDimStyles.find((d) => d.name === n)) : { blocks: [], entities: [] };
        // markups go in too, on their own layer, when they are shown
        if (v.showMarkups && v.markups.length) extra.entities.push(...markupEntities(v.markups, scene.origin, v.dimSizes.txt || 2.5));
        const bytes = await cadToDxf(extra.entities.length ? extra : undefined);
        if (dims.length) toast(t('dimsExported'));
        await saveFile(`${base}.dxf`, bytes, 'application/dxf');
      } else if (f === 'csv') {
        await saveFile(`${base} - measurements.csv`, new Blob(['\ufeff' + measurementsCsv(v)], { type: 'text/csv' }), 'text/csv');
        toast(t('csvSaved'));
        return;
      } else {
        const img = withTitleStrip(v.snapshot(), layout ? `${scene.name} — ${layout.name}` : scene.name, isLightRgb(bgColor(settings)));
        if (f === 'png') {
          const blob: Blob = await new Promise((r) => img.toBlob((b) => r(b!), 'image/png'));
          await saveFile(`${base}.png`, blob, 'image/png');
        } else {
          await saveFile(`${base}.pdf`, await canvasToPdf(img, 'A3'), 'application/pdf');
        }
      }
      toast(t('saved'));
    } catch (e: any) {
      toast(`${t('failed')}: ${e?.message ?? e}`);
    } finally { setBusy(''); }
  };

  function measurementsCsv(v: Viewer2D) {
    const f = v.fmt;
    const o = scene.origin;
    const rows = [['#', 'type', 'value', 'unit', 'perimeter', 'points'].join(',')];
    v.measurements.forEach((m, i) => {
      let val = 0, unit = f.unit, per = '';
      if (m.kind === 'dist') val = f.lenValue(Math.hypot(m.pts[1].x - m.pts[0].x, m.pts[1].y - m.pts[0].y));
      else if (m.kind === 'chain') val = f.lenValue(polyPerimeter(m.pts, false));
      else if (m.kind === 'area') { val = f.areaValue(polyArea(m.pts)); unit = f.areaLabel(); per = String(f.lenValue(polyPerimeter(m.pts))); }
      else if (m.kind === 'angle') { val = angleDeg(m.pts[0], m.pts[1], m.pts[2]); unit = 'deg'; }
      else if (m.kind === 'radius') val = f.lenValue(m.r ?? 0);
      const pts = m.pts.map((p) => `${(p.x + o[0]).toFixed(4)} ${(p.y + o[1]).toFixed(4)}`).join(' | ');
      rows.push([i + 1, m.kind, m.kind === 'coord' ? '' : val.toFixed(6), unit, per, `"${pts}"`].join(','));
    });
    return rows.join('\r\n');
  }

  // ---- find text
  const found = useMemo(() => {
    const q = findQ.trim().toLowerCase();
    if (!q) return [];
    const out: { i: number; s: string }[] = [];
    for (let i = 0; i < scene.texts.length && out.length < 200; i++) {
      const s = scene.texts[i].lines.join(' ');
      if (s.toLowerCase().includes(q)) out.push({ i, s });
    }
    return out;
  }, [findQ, scene]);
  const zoomToText = (i: number) => {
    if (layout) showLayout(null);
    const tx = scene.texts[i];
    const r = tx.h * Math.max(8, tx.lines.join(' ').length);
    viewer.current?.zoomToBox(tx.x - r, tx.y - r, tx.x + r, tx.y + r);
    if (!vis[tx.layer]) setLayer(tx.layer, true);
    setPanel(null);
  };

  // ---- commands
  const runCmd = (raw: string) => {
    const a = parseCommand(raw);
    const v = viewer.current!;
    setCmd('');
    if (!a) { toast(`${t('unknownCmd')}: ${raw}`); return; }
    setPanel(null);
    switch (a.a) {
      case 'extents': v.zoomExtents(); break;
      case 'zoom': v.zoomBy(a.f); break;
      case 'zoomwin': selectTool('zoomwin'); break;
      // ESC as in AutoCAD: ends the command and drops the selection and its grips
      case 'tool': if (a.clear && viewer.current?.tool === 'select') H.current.clear?.(); selectTool(a.t); break;
      case 'dimedit': {
        const vv = viewer.current;
        const dm = vv?.measurements.filter((m) => m.kind.startsWith('dim')).pop();
        if (vv && dm) { H.current.dimTap(dm, 'replace'); set({ propsOpen: true }); setDockCollapsed(false); } else toast(t('noDims'));
        break;
      }
      case 'units': setDrawingUnit(['mm', 'cm', 'm', 'in', 'ft'].includes(a.u) ? a.u : null); toast(`${t('drawUnit')}: ${['mm', 'cm', 'm', 'in', 'ft'].includes(a.u) ? a.u : t('auto')}`); break;
      case 'layers': setPanel('layers'); break;
      case 'layer': {
        const i = findLayer(a.name);
        if (i < 0) { toast(`${t('layer')}? ${a.name}`); break; }
        if (a.op === 'iso') isolate(i); else setLayer(i, a.op === 'on');
        break;
      }
      case 'alllayers': allLayers(a.on); break;
      case 'find': setFindQ(a.q); setPanel('find'); break;
      case 'text': set({ showText: a.on ?? !settings.showText }); break;
      case 'grid': set({ grid: a.on ?? !settings.grid }); break;
      case 'snap': set({ snapOn: a.on ?? !settings.snapOn }); break;
      case 'fill': set({ showFills: a.on ?? !settings.showFills }); break;
      case 'theme': {
        const order: AppSettings['bg'][] = ['dark', 'charcoal', 'light', 'blueprint'];
        set({ bg: a.v ?? order[(order.indexOf(settings.bg) + 1) % order.length] });
        break;
      }
      case 'mono': set({ colorMode: settings.colorMode === 'mono' ? 'drawn' : 'mono' }); break;
      case 'color': {
        const order: AppSettings['colorMode'][] = ['drawn', 'layer', 'mono', 'gray'];
        set({ colorMode: a.v ?? order[(order.indexOf(settings.colorMode) + 1) % order.length] });
        break;
      }
      case 'lw': set({ lineWidth: a.v > 0 ? Math.min(4, a.v) : settings.lineWidth >= 2 ? 1 : settings.lineWidth + 0.5 }); break;
      case 'lwt': set({ lwMode: a.on === undefined ? (settings.lwMode === 'off' ? 'on' : 'off') : a.on ? 'on' : 'off' }); break;
      case 'ltype': set({ linetypes: a.on ?? !settings.linetypes }); break;
      // LTSCALE as in AutoCAD: the drawing's own value is replaced, not multiplied
      case 'ltscale': { const base = styles?.ltscale || 1; if (a.v > 0) { set({ ltScale: Math.min(1e4, a.v / base) }); toast(`LTSCALE ${a.v}`); } else toast(`LTSCALE ${+(base * settings.ltScale).toPrecision(6)}`); break; }
      case 'qto': openQto(); break;
      case 'join': H.current.join?.(); break;
      case 'explode': H.current.explode?.(); break;
      case 'pedit': if (!gripSel.length) { toast(t('selectFirst')); selectTool('select'); } else { set({ propsOpen: true }); setDockCollapsed(false); } break;
      case 'loupe': { const on = a.on ?? !settings.loupe; set({ loupe: on }); toast(`${t('loupe')}: ${on ? 'ON' : 'OFF'}`); break; }
      case 'precise': { const on = a.on ?? !settings.preciseMode; set({ preciseMode: on }); toast(`${t('precise')}: ${on ? 'ON' : 'OFF'}`); break; }
      case 'dimscale': if (a.v > 0) { set({ dimOverall: a.v }); toast(`DIMSCALE ${a.v}`); } else toast(`DIMSCALE ${settings.dimOverall ?? 1}`); break;
      case 'dimlfac': if (a.v > 0) { set({ dimScale: a.v }); toast(`DIMLFAC ${a.v}`); } else toast(`DIMLFAC ${settings.dimScale}`); break;
      case 'scaletext': case 'textsize': if (a.v > 0) scaleTexts(a.a === 'scaletext' ? { k: a.v } : { h: a.v }); else toast(a.a.toUpperCase()); break;
      case 'layout': {
        const q = a.name.trim().toLowerCase();
        const L = (q ? scene.layouts.find((x) => x.name.toLowerCase() === q) ?? scene.layouts.find((x) => x.name.toLowerCase().includes(q)) : scene.layouts[0]);
        if (L) showLayout(L.index); else toast(`${t('layouts')}: —`);
        break;
      }
      case 'model': showLayout(null); break;
      case 'undo': if (v.draft.length) v.undo(); else if (actLog.current[actLog.current.length - 1] === 'e' || (!v.canUndo && editsRef.current.length)) undoEdit(); else v.undo(); break;
      case 'redo': v.redo(); break;
      case 'refs': setPanel('refs'); break;
      case 'export': exportAs(a.f); break;
      case 'info': setPanel('info'); break;
      case 'clear': v.clearMeasurements(); v.clearMarkups(); persist(); setLast(null); break;
      case 'regen': v.resize(); break;
      case 'settings': openSettings(); break;
      case 'select': selectTool('selbox'); break;

      case 'qselect': setPanel('qselect'); break;
      case 'similar': selectSimilar(); break;
      case 'isolatesel': if (sel) { v.isolateSelection = a.on ?? !v.isolateSelection; v.requestRender(); refresh(); } else toast(t('nothingSel')); break;
      case 'copyclip': if (sel) copySelection(); else toast(t('nothingSel')); break;
      case 'compare': compareIn.current?.click(); break;
      case 'views': setPanel('views'); break;
      case 'view': { const vw = viewsRef.current.find((x) => x.name.toLowerCase() === a.name.toLowerCase()); if (vw) goView(vw); else saveView(a.name); break; }
      case 'list': if (sel) { set({ propsOpen: true }); setDockCollapsed(false); } else toast(t('nothingSel')); break;
      case 'erase': eraseSel(); break;
      case 'xform':
        if (a.t === 'xscale' && 'n' in a && a.n) { setScaleVal(String(a.n)); v.scaleFactor = a.n; }
        if (a.t === 'xscale' && 'ref' in a && a.ref) { setScaleRef(a.ref[0] ? { o: String(a.ref[0]), n: String(a.ref[1]) } : { o: '', n: '' }); }
        else if (a.t === 'xscale') setScaleRef(null);
        startXform(a.t); break;
      case 'draw':
        if (a.t === 'dtext') mtextPref.current = a.n === 1;
        if (a.t === 'offset' && a.n) setOffDist(String(a.n));
        if (a.t === 'fillet' && a.n !== undefined) setFilletR(String(a.n));
        startDraw(a.t); break;
      case 'clayer': {
        const L = scene.layers.find((l) => l.name.toLowerCase() === a.name.toLowerCase());
        if (L) { setDrawLayer(L.name); toast(`${t('curLayer')}: ${L.name}`); } else if (a.name) { setDrawLayer(a.name); toast(`${t('curLayer')}: ${a.name}`); } else setPanel('draw');
        break;
      }
      case 'ortho': { const on = a.on ?? !ortho; setOrtho(on); v.ortho = on; toast(`ORTHO ${on ? 'ON' : 'OFF'}`); break; }
      case 'plot': setPanel('plot'); break;
      case 'hatch': startHatch(); break;
      case 'hatchedit': if (hatchSel) { set({ propsOpen: true }); setDockCollapsed(false); } else { toast(t('hatchSelectFirst')); selectTool('select'); } break;
      case 'hatchdisp': set({ showHatches: a.on ?? !settings.showHatches }); break;
      case 'selall': selectAll(); break;
      case 'lasso': selectTool('lasso'); break;
      case 'hidesel': hideSel(); break;
      case 'unhide': unhideAll(); break;
      case 'props': set({ propsOpen: a.on ?? !settings.propsOpen }); setDockCollapsed(false); break;
      case 'chprop': if (sel) { set({ propsOpen: true }); setDockCollapsed(false); } else toast(t('selectFirst')); break;
      case 'undoedit': undoEdit(); break;
      case 'dimstyle': setDsDraft({ ...v.dimSizes }); setPanel('dimstyle'); break;
    }
  };

  const hintKey = (`hint_${tool}`) as StrKey;
  const isMeasure = MEASURE_TOOLS.includes(tool) || tool === 'selbox';
  const isXform = XFORM_TOOLS.includes(tool);
  const isDraw = DRAW_TOOLS.includes(tool);
  const isPickEdit = PICK_TOOLS.includes(tool);
  const isMarkup = MARKUP_TOOLS.includes(tool);

  const toolbarAction = (id: ToolbarId) => {
    switch (id) {
      case 'select': if (tool === 'select' && !panel) setPanel('seltools'); else if (panel === 'seltools') setPanel(null); else { selectTool('select'); setPanel(null); } break;
      case 'measure': setPanel(panel === 'measure' ? null : 'measure'); break;
      case 'dims': setPanel(panel === 'dims' ? null : 'dims'); break;
      case 'draw': setPanel(panel === 'draw' ? null : 'draw'); break;
      case 'modify': setPanel(panel === 'modify' ? null : 'modify'); break;
      case 'markup': setPanel(panel === 'markup' ? null : 'markup'); break;
      case 'qto': if (panel === 'qto') setPanel(null); else openQto(); break;
      case 'layers': setPanel('layers'); break;
      case 'display': setPanel(panel === 'display' ? null : 'display'); break;
      case 'command': setPanel(panel === 'cmd' ? null : 'cmd'); break;
      case 'find': setPanel('find'); break;
      case 'layouts': if (scene.layouts.length) setPanel(panel === 'layouts' ? null : 'layouts'); else toast(`${t('layouts')}: —`); break;
      case 'refs': setPanel('refs'); break;
      case 'export': setPanel(panel === 'export' ? null : 'export'); break;
      case 'extents': viewer.current?.zoomExtents(true); break;
      case 'settings': openSettings(); break;
    }
  };
  const toolbarActive = (id: ToolbarId) =>
    (id === 'select' && (tool === 'select' || tool === 'selbox' || tool === 'lasso' || panel === 'seltools')) || (id === 'measure' && ((isMeasure && !DIM_TOOLS.includes(tool)) || tool === 'selbox' || panel === 'measure')) || (id === 'dims' && (DIM_TOOLS.includes(tool) || panel === 'dims')) || (id === 'draw' && (isDraw || panel === 'draw')) || (id === 'modify' && (isPickEdit || tool === 'xmirror' || tool === 'xscale' || panel === 'modify')) || (id === 'markup' && (isMarkup || panel === 'markup')) || (id === 'qto' && (panel === 'qto' || tool === 'areatap')) ||
    (id === 'layers' && panel === 'layers') || (id === 'display' && panel === 'display') || (id === 'command' && panel === 'cmd') || (id === 'find' && panel === 'find') ||
    (id === 'layouts' && (panel === 'layouts' || !!layout)) || (id === 'refs' && panel === 'refs') || (id === 'export' && panel === 'export');

  const filteredLayers = scene.layers.map((l, i) => ({ l, i })).filter(({ l }) => !layerQ || l.name.toLowerCase().includes(layerQ.toLowerCase()));
  const v = viewer.current;
  const fmt = v?.fmt;
  const light = isLightRgb(bgColor(settings));
  const ul = (fmt?.unit || unitLabel(scene.units) || scene.units) + (scene.unitGuess && !unitOv && !calibMpu ? ` (${t('estimated')})` : '');
  const mt = (m: Measurement): [string, string] => (fmt ? measureText(m, fmt, scene.origin, t('perimeter')) : ['', '']);
  const refsCount = new Set(scene.xrefs.map((x) => x.name)).size + new Set(scene.images.map((i) => i.path)).size;

  return (
    <div class="viewer" data-theme={settings.uiTheme === 'light' ? 'light' : 'dark'} data-drawing={light ? 'light' : 'dark'}>
      <div class="canvas-host" ref={host} />

      <header class="topbar glass">
        <button class="icon-btn" onClick={onBack} aria-label={t('back')}><Icon name="back" /></button>
        <div class="title">
          <b dir="auto">{scene.name}{layout ? ` — ${layout.name}` : ''}</b>
          <small>{scene.format.toUpperCase()} {scene.version} · {ul}{calibMpu ? ` · ${t('calibrated')}` : ''} · {zoomPct}</small>
        </div>
        {scene.layouts.length > 0 && (
          <button class={`space-chip ${layout ? 'on' : ''}`} data-act="spaces" onClick={() => setPanel(panel === 'spaces' ? null : 'spaces')} dir="auto">
            <span>{layout ? layout.name : t('model')}</span><Icon name="down" size={14} />
          </button>
        )}
        <button class={`icon-btn ${compareStat ? 'on' : ''}`} data-act="compare-top" onClick={() => compareIn.current?.click()} aria-label={t('compare')}><Icon name="compare" /></button>
        <button class={`icon-btn ${panel === 'zoom' ? 'on' : ''}`} data-act="zoom" onClick={(e) => { const r = (e.currentTarget as HTMLElement).getBoundingClientRect(); document.documentElement.style.setProperty('--zx', `${r.left + r.width / 2}px`); document.documentElement.style.setProperty('--zy', `${r.bottom + 8}px`); setPanel(panel === 'zoom' ? null : 'zoom'); }} aria-label={t('zoomMenu')}><Icon name="zoom" /></button>
        <button class={`icon-btn ${panel === 'cmd' ? 'on' : ''}`} data-act="cmd" onClick={() => setPanel(panel === 'cmd' ? null : 'cmd')} aria-label={t('command')}><Icon name="terminal" /></button>
        <button class="icon-btn" data-act="layers" onClick={() => setPanel('layers')} aria-label={t('layers')}><Icon name="layers" /></button>
        <button class="icon-btn" data-act="more" onClick={() => setPanel('more')} aria-label={t('more')}><Icon name="more" /></button>
      </header>

      {panel === 'spaces' && scene.layouts.length > 0 && (
        <Popover onClose={() => setPanel(null)}>
          <div class="space-list" role="tablist">
            <button role="tab" class={`pop-item ${!layout ? 'on' : ''}`} onClick={() => { setPanel(null); showLayout(null); }}><Icon name="grid" /> {t('model')}</button>
            {scene.layouts.map((L) => <button role="tab" dir="auto" class={`pop-item ${layout?.index === L.index ? 'on' : ''}`} onClick={() => { setPanel(null); showLayout(L.index); }}><Icon name="sheet" /> {L.name}</button>)}
          </div>
        </Popover>
      )}

      {panel === 'zoom' && (
        <Popover onClose={() => setPanel(null)}>
          <div class="zoom-list">
            <button class="pop-item" data-z="ext" onClick={() => { setPanel(null); v?.zoomExtents(true); }}><Icon name="extents" /> {t('zoomExt')}</button>
            <button class={`pop-item ${tool === 'zoomwin' ? 'on' : ''}`} data-z="win" onClick={() => { setPanel(null); selectTool(tool === 'zoomwin' ? 'select' : 'zoomwin'); }}><Icon name="zoomWin" /> {t('zoomWin')}</button>
            <button class="pop-item" data-z="in" onClick={() => v?.zoomBy(1.6)}><Icon name="zoomIn" /> {t('zoomIn')}</button>
            <button class="pop-item" data-z="out" onClick={() => v?.zoomBy(1 / 1.6)}><Icon name="zoomOut" /> {t('zoomOut')}</button>
          </div>
        </Popover>
      )}

      {compareName && (
        <div class="compare-chip glass" data-act="compare-chip">
          <span class="cmp-legend"><i class="add" />{t('compareNew')} <b dir="ltr">{compareStat?.added ?? 0}</b></span>
          <span class="cmp-legend"><i class="rem" />{t('compareGone')} <b dir="ltr">{compareStat?.removed ?? 0}</b></span>
          <span class="cmp-name" dir="auto">{compareName}</span>
          {compareStat?.box && <button class="icon-btn sm" data-act="compare-zoom" onClick={() => { const b = compareStat.box!; const e = scene.extents; const full = Math.hypot(e.maxX - e.minX, e.maxY - e.minY) || 1; const pad = Math.max(Math.max(b[2] - b[0], b[3] - b[1]) * 0.15, full * 0.06); viewer.current?.zoomToBox(b[0] - pad, b[1] - pad, b[2] + pad, b[3] + pad); }} aria-label={t('compareZoom')}><Icon name="zoom" size={16} /></button>}
          <button class="icon-btn sm" onClick={endCompare} aria-label={t('close')}><Icon name="close" size={16} /></button>
        </div>
      )}

      {(isDraw || isPickEdit) && (
        <div class="hintbar glass draw-bar" data-tool={tool}>
          <span class="hint">{t(`hint_${tool}${isPickEdit && pickStep ? '2' : ''}` as StrKey)}</span>
          {(tool === 'dline' || tool === 'dpline' || tool === 'dcircle') && draftN > 0 && (
            <div class="row gap rot-in">
              <input class="search" inputMode="decimal" dir="ltr" placeholder={t('typedPh')} value={typed} onInput={(e) => setTyped((e.target as HTMLInputElement).value)} onKeyDown={(e) => { if (e.key === 'Enter') { if (v?.typedPoint(typed)) setTyped(''); else toast(t('badNumber')); } }} />
              <button class="chip on" disabled={!typed.trim()} onClick={() => { if (v?.typedPoint(typed)) setTyped(''); else toast(t('badNumber')); }}><Icon name="check" size={16} /></button>
            </div>
          )}
          {tool === 'offset' && (
            <div class="row gap rot-in"><span class="lbl">{t('distance')}</span>
              <input class="search" inputMode="decimal" dir="ltr" value={offDist} onInput={(e) => setOffDist((e.target as HTMLInputElement).value)} />
            </div>
          )}
          {tool === 'fillet' && (
            <div class="row gap rot-in"><span class="lbl">{t('radius')}</span>
              <input class="search" inputMode="decimal" dir="ltr" value={filletR} onInput={(e) => setFilletR((e.target as HTMLInputElement).value)} />
              <button class={`chip ${filletR === '0' ? 'on' : ''}`} onClick={() => setFilletR('0')}>R0</button>
            </div>
          )}
          <div class="hint-actions">
            {isDraw && (
              <button class="chip layer-chip" onClick={() => setPanel('draw')} dir="auto"><Icon name="layers" size={16} />{drawLayer}</button>
            )}
            {isDraw && <button class={`chip ${ortho ? 'on' : ''}`} onClick={() => { const on = !ortho; setOrtho(on); if (v) v.ortho = on; }}><Icon name="ortho" size={16} />ORTHO</button>}
            {isDraw && <button class={`chip ${settings.snapOn ? 'on' : ''}`} onClick={() => set({ snapOn: !settings.snapOn })}><Icon name="snap" size={16} />Snap</button>}
            {isDraw && <button class={`chip ${settings.loupe ? 'on' : ''}`} data-act="loupe" onClick={() => set({ loupe: !settings.loupe })}><Icon name="zoom" size={16} />{t('loupe')}</button>}
            {isDraw && <button class={`chip ${settings.preciseMode ? 'on' : ''}`} data-act="precise" onClick={() => set({ preciseMode: !settings.preciseMode })}><Icon name="hand" size={16} />{t('precise')}</button>}
            {isDraw && settings.preciseMode && <button class="chip on place-btn" data-act="place" onClick={() => { if (!v?.placeHover()) toast(t('hotGripHint')); }}><Icon name="check" size={16} />{t('placePoint')}</button>}
            {tool === 'dpline' && draftN >= 3 && <button class="chip" data-act="close-shape" onClick={() => v?.closeDraft()}>{t('closeShape')}</button>}
            {tool === 'dline' && draftN === 1 && <button class="chip" data-act="close-shape" onClick={() => v?.closeDraft()}>{t('closeShape')}</button>}
            {(tool === 'dpline' && draftN >= 2) && <button class="chip on" data-act="done" onClick={() => v?.finishDraft()}><Icon name="check" size={16} />{t('done')}</button>}
            {tool === 'dline' && draftN === 1 && <button class="chip on" data-act="done" onClick={() => v?.finishDraft()}><Icon name="check" size={16} />{t('done')}</button>}
            <button class="chip" onClick={drawUndo} aria-label={t('undo')}><Icon name="undo" size={16} /></button>
            <button class="chip" onClick={() => { selectTool('select'); }} aria-label={t('close')}><Icon name="close" size={16} /></button>
          </div>
        </div>
      )}

      {(isMeasure || isMarkup || tool === 'zoomwin' || tool === 'lasso' || isXform) && !((tool === 'selbox' || tool === 'lasso') && (sel || selDims.length > 0)) && (
        <div class="hintbar glass">
          <span class="hint">{t(hintKey)}</span>
          {(tool === 'selbox' || tool === 'lasso') && (
            <div class="sel-legend inline"><span><i class="win" />{t('winSel')} →</span><span><i class="cross" />← {t('crossSel')}</span></div>
          )}
          {tool === 'xscale' && scaleRef && (
            <div class="row gap rot-in scale-ref"><span class="lbl">{t('scaleRef')}</span>
              <input class="search" inputMode="decimal" dir="ltr" placeholder={t('refOld')} value={scaleRef.o} onInput={(e) => { const r = { ...scaleRef, o: (e.target as HTMLInputElement).value }; setScaleRef(r); const k = parseFloat(r.n) / parseFloat(r.o); if (v && k > 0 && Number.isFinite(k)) { v.scaleFactor = k; setScaleVal(String(+k.toFixed(6))); v.drawOverlay(); } }} />
              <span>→</span>
              <input class="search" inputMode="decimal" dir="ltr" placeholder={t('refNew')} value={scaleRef.n} onInput={(e) => { const r = { ...scaleRef, n: (e.target as HTMLInputElement).value }; setScaleRef(r); const k = parseFloat(r.n) / parseFloat(r.o); if (v && k > 0 && Number.isFinite(k)) { v.scaleFactor = k; setScaleVal(String(+k.toFixed(6))); v.drawOverlay(); } }} />
              {last?.kind === 'dist' && last.pts.length >= 2 && <button class="chip" onClick={() => { const [p0, p1] = last.pts; const len = Math.hypot(p1.x - p0.x, p1.y - p0.y); setScaleRef({ ...scaleRef, o: String(+len.toFixed(4)) }); }}>{t('refFromMeasure')}</button>}
            </div>
          )}
          {tool === 'xscale' && (
            <div class="row gap rot-in"><span class="lbl">{t('scaleFactor')}</span>
              <input class="search" inputMode="decimal" dir="ltr" value={scaleVal} onInput={(e) => { const x = (e.target as HTMLInputElement).value; setScaleVal(x); const k = parseFloat(x); if (v && k > 0) { v.scaleFactor = k; v.drawOverlay(); } }} />
              {[0.5, 2, 10].map((k) => <button class="chip" onClick={() => { setScaleVal(String(k)); if (v) { v.scaleFactor = k; v.drawOverlay(); } }}>×{k}</button>)}
              <button class={`chip ${scaleRef ? 'on' : ''}`} data-act="scale-ref" onClick={() => setScaleRef(scaleRef ? null : { o: '', n: '' })}>{t('scaleRefBtn')}</button>
            </div>
          )}
          {tool === 'xmirror' && (
            <div class="row gap rot-in"><button class={`chip ${mirrorKeep ? 'on' : ''}`} onClick={() => setMirrorKeep(!mirrorKeep)}>{t('keepSource')}</button></div>
          )}
          {tool === 'xrotate' && draftN === 1 && (
            <div class="row gap rot-in">
              <input class="search" inputMode="decimal" dir="ltr" placeholder={t('angleDeg')} value={rotVal} onInput={(e) => setRotVal((e.target as HTMLInputElement).value)} onKeyDown={(e) => { if (e.key === 'Enter') rotateBy(parseFloat(rotVal)); }} />
              {[90, -90, 180].map((d) => <button class="chip" onClick={() => rotateBy(d)}>{d}°</button>)}
              <button class="chip on" disabled={!Number.isFinite(parseFloat(rotVal))} onClick={() => rotateBy(parseFloat(rotVal))}><Icon name="check" size={16} /></button>
            </div>
          )}
          <div class="hint-actions">
            {isXform && (
              <button class={`chip ${settings.snapOn ? 'on' : ''}`} onClick={() => set({ snapOn: !settings.snapOn })}><Icon name="snap" size={16} />Snap</button>
            )}
            {isMeasure && tool !== 'selbox' && (
              <button class={`chip ${settings.snapOn ? 'on' : ''}`} onClick={() => set({ snapOn: !settings.snapOn })}><Icon name="snap" size={16} />Snap</button>
            )}
            {isMeasure && tool !== 'selbox' && !!v?.measurements.length && <button class="chip" onClick={() => { v.clearMeasurements(); setLast(null); persist(); }} aria-label={t('clear')}><Icon name="trash" size={16} /></button>}
            {((tool === 'area' && draftN >= 3) || (tool === 'chain' && draftN >= 2)) && <button class="chip on" onClick={() => v?.finishDraft()}><Icon name="check" size={16} />{t('done')}</button>}
            <button class="chip" disabled={!v?.canUndo} onClick={() => v?.undo()} aria-label={t('undo')}><Icon name="undo" size={16} /></button>
            <button class="chip" disabled={!v?.canRedo} onClick={() => v?.redo()} aria-label={t('redo')}><Icon name="redo" size={16} /></button>
            <button class="chip" onClick={() => selectTool('select')} aria-label={t('close')}><Icon name="close" size={16} /></button>
          </div>
          {isMarkup && (
            <div class="markup-opts">
              <div class="swatches">
                {MARKUP_COLORS.map((c) => <button class={`swatch ${settings.markupColor.toUpperCase() === c ? 'on' : ''}`} style={{ background: c }} onClick={() => set({ markupColor: c })} aria-label={c} />)}
              </div>
              {tool !== 'note' && (
                <label class="width-ctl"><Icon name="lwt" size={16} />
                  <input type="range" min="1" max="12" step="0.5" value={settings.markupWidth} onInput={(e) => set({ markupWidth: parseFloat((e.target as HTMLInputElement).value) })} aria-label={t('width')} />
                </label>
              )}
            </div>
          )}
        </div>
      )}

      {last && (isMeasure || panel === 'results') && (
        <button class="result-card glass" onClick={() => setPanel('results')}>
          <small>{t(last.kind as StrKey)}</small>
          <b dir="ltr">{mt(last)[0]}</b>
          {mt(last)[1] && <em dir="ltr">{mt(last)[1]}</em>}
        </button>
      )}

      {(sel || selDims.length > 0) && !hotGrip && !layout && !isXform && !isDraw && !isPickEdit && (!isMeasure || tool === 'selbox') && !isMarkup && tool !== 'zoomwin' && (
        <SelBar t={t} objects={(summary?.objects ?? 0) + selDims.length} mode={selMode} setMode={setSelMode} propsOpen={settings.propsOpen}
          isolated={!!v?.isolateSelection} canUndo={edits.length > 0} canJoin={gripSel.length > 1} onAction={selAction} />
      )}

      {hotGrip && gripSel[hotGrip.li] && tool === 'select' && (() => {
        const e = gripSel[hotGrip.li].e;
        const g = hotGrip.g;
        const poly = isPoly(e);
        const canLen = !!gripAnchor(e, g);
        return (
          <div class="hintbar glass grip-bar" data-act="grip-bar">
            <span class="hint">{t('hotGripHint')}</span>
            {canLen && (
              <div class="row gap rot-in">
                <span class="lbl">{t('lenL')}</span>
                <input class="search" inputMode="decimal" dir="ltr" data-act="grip-len" value={gripTyped.len} onInput={(ev) => { const len = (ev.target as HTMLInputElement).value; setGripTyped((g) => ({ ...g, len })); }} onKeyDown={(ev) => { if (ev.key === 'Enter') gripByTyped(); }} />
                {e.kind.type !== 'circle' && e.kind.type !== 'arc' && <><span class="lbl">{t('angL')}</span>
                <input class="search" inputMode="decimal" dir="ltr" data-act="grip-ang" value={gripTyped.ang} onInput={(ev) => { const ang = (ev.target as HTMLInputElement).value; setGripTyped((g) => ({ ...g, ang })); }} onKeyDown={(ev) => { if (ev.key === 'Enter') gripByTyped(); }} /></>}
                <button class="chip on" data-act="grip-apply" onClick={gripByTyped}><Icon name="check" size={16} /></button>
              </div>
            )}
            <div class="hint-actions">
              {(poly && g.kind === 'segmid' || e.kind.type === 'line') && <button class="chip" data-act="grip-addv" onClick={() => gripAction('addv')}><Icon name="plus" size={16} />{t('addVertex')}</button>}
              {poly && g.kind === 'vertex' && e.kind.vertices.length > 2 && <button class="chip" data-act="grip-delv" onClick={() => gripAction('delv')}><Icon name="minus" size={16} />{t('delVertex')}</button>}
              {poly && g.kind === 'segmid' && <button class="chip" data-act="grip-arc" onClick={() => gripAction('arc')}><Icon name="darc" size={16} />{t('arcSeg')}</button>}
              <button class="chip" onClick={() => { setHotGrip(null); if (v) { v.hotGrip = -1; v.drawOverlay(); } }} aria-label={t('close')}><Icon name="close" size={16} /></button>
            </div>
          </div>
        );
      })()}

      {settings.propsOpen && (sel || selDims.length > 1) && !layout && !isXform && !isDraw && !isPickEdit && v && fmt && (() => {
        const one = selEnts.length === 1 && pick && ((pick.modelPath ?? pick.path)?.[0] === selEnts[0]) ? pick : null;
        const lyr = summary && summary.byLayer.length === 1 ? summary.byLayer[0][0] : one ? one.layer : null;
        const title = one ? `${one.modelKind ?? one.kind}` : `${t('selection')} · ${(summary?.objects ?? 0) + selDims.length}`;
        return (
          <PropsDock t={t} title={title} collapsed={dockCollapsed} setCollapsed={setDockCollapsed} onClose={() => set({ propsOpen: false })}
            editable={selEnts.length > 0} layers={scene.layers.map((l) => l.name)} layer={lyr}
            color={one?.entity?.color ?? null} lw={one?.entity?.lineweight ?? null}
            onLayer={(l) => changeProps({ layer: l })} onColor={(c) => changeProps({ color: c })} onLw={(w) => changeProps({ lw: w })}>
            {hatchSel && (
              <HatchPanel t={t} mode="edit" count={hatchSel.recs.length} area={hatchAreaText(hatchSel.recs)}
                start={{ pattern: hatchSel.recs[0].kind.solid ? 'SOLID' : String(hatchSel.recs[0].kind.pattern ?? 'ANSI31'), scale: hatchSel.recs[0].kind.pattern_scale || 1, angle: hatchSel.recs[0].kind.pattern_angle || 0 }}
                onApply={applyHatch} />
            )}
            {gripSel.length === 1 && gripSel[0].e.kind.type !== 'insert' && gripSel[0].e.kind.type !== 'text' && gripSel[0].e.kind.type !== 'm_text' && (() => {
              const x = gripSel[0], e = x.e, k = e.kind;
              const poly = isPoly(e);
              const L = k.type === 'line' ? Math.hypot(k.end.x - k.start.x, k.end.y - k.start.y) : 0;
              const A = k.type === 'line' ? ((Math.atan2(k.end.y - k.start.y, k.end.x - k.start.x) * 180) / Math.PI + 360) % 360 : 0;
              return (
                <div class="vtx-panel" data-act="vtx-panel">
                  <h4 class="sub"><Icon name="dpline" size={15} /> {t('vertices')} {poly && <small class="muted">{k.vertices.length}</small>}</h4>
                  <p class="muted small">{t('gripHint')}</p>
                  {k.type === 'line' && (
                    <div class="dock-row">
                      <label class="field"><span>{t('lineLen')}</span><input class="search" inputMode="decimal" dir="ltr" data-act="line-len" key={`l${L}`} defaultValue={String(+L.toFixed(4))} onKeyDown={(ev) => { if (ev.key === 'Enter') { const n = parseFloat((ev.target as HTMLInputElement).value); if (n > 0) commitGripEdit(0, setLineLengthAngle(e, n)); } }} onBlur={(ev) => { const n = parseFloat((ev.target as HTMLInputElement).value); if (n > 0 && Math.abs(n - L) > 1e-9) commitGripEdit(0, setLineLengthAngle(e, n)); }} /></label>
                      <label class="field"><span>{t('lineAng')}</span><input class="search" inputMode="decimal" dir="ltr" data-act="line-ang" key={`a${A}`} defaultValue={String(+A.toFixed(3))} onKeyDown={(ev) => { if (ev.key === 'Enter') { const n = parseFloat((ev.target as HTMLInputElement).value); if (Number.isFinite(n)) commitGripEdit(0, setLineLengthAngle(e, undefined, n)); } }} onBlur={(ev) => { const n = parseFloat((ev.target as HTMLInputElement).value); if (Number.isFinite(n) && Math.abs(n - A) > 1e-6) commitGripEdit(0, setLineLengthAngle(e, undefined, n)); }} /></label>
                    </div>
                  )}
                  <div class="chips-row">
                    {(k.type === 'line' || poly) && <button class="chip" data-act="vtx-add" onClick={() => gripAction('addv', 0)}><Icon name="plus" size={16} />{t('addVertex')}</button>}
                    {poly && <button class="chip" data-act="vtx-close" onClick={() => gripAction(k.closed ? 'open' : 'close', 0)}><Icon name={k.closed ? 'drect' : 'dpline'} size={16} />{k.closed ? t('openPoly') : t('closePoly')}</button>}
                    {(k.type === 'line' || poly) && <button class="chip" data-act="vtx-rev" onClick={() => gripAction('reverse', 0)}><Icon name="swap" size={16} />{t('reversePoly')}</button>}
                  </div>
                  {(k.type === 'line' || poly) && (
                    <label class="field"><span>{t('polyWidth')}</span>
                      <input class="search" inputMode="decimal" dir="ltr" data-act="vtx-width" defaultValue={poly ? String(k.vertices[0].start_width || 0) : '0'} onKeyDown={(ev) => { if (ev.key === 'Enter') { const n = parseFloat((ev.target as HTMLInputElement).value); if (n >= 0) gripAction('width', 0, n); } }} />
                    </label>
                  )}
                </div>
              );
            })()}
            {(one?.modelKind ?? one?.kind) === 'insert' && <button class="btn" data-act="explode" onClick={explodeSelected}><Icon name="modify" size={18} /> {t('explode')}</button>}
            {gripSel.length > 1 && <button class="btn" data-act="join" onClick={joinSelected}><Icon name="dpline" size={18} /> {t('join')} ({gripSel.length})</button>}
            {one ? (<>
              <dl class="props">
                <dt>{t('kind')}</dt><dd>{one.modelKind === one.kind ? one.kind : `${one.modelKind} › ${one.kind}`}</dd>
                <dt>{t('color')}</dt><dd><i class="lc" style={{ background: one.color }} /> {one.color}</dd>
                {one.entity && <><dt>{t('lineweight')}</dt><dd dir="ltr">{lwText(one.entity.lineweight, styles?.layerInfo[one.layer]?.lw)}</dd></>}
                {one.entity && <><dt>{t('linetype')}</dt><dd dir="ltr">{one.entity.linetype ?? `ByLayer (${styles?.layerInfo[one.layer]?.lt ?? 'Continuous'})`}</dd></>}
                {one.block && <><dt>{t('block')}</dt><dd dir="auto">{one.block}</dd></>}
                {one.text && <><dt>{t('text')}</dt><dd dir="auto">{one.text}</dd></>}
                {one.bbox && <><dt>{t('size')}</dt><dd dir="ltr">{fmt.len(one.bbox.max[0] - one.bbox.min[0])} × {fmt.len(one.bbox.max[1] - one.bbox.min[1])}</dd></>}
                {entityExtras(one.entity, fmt).map(([k, val]) => <><dt>{k}</dt><dd dir="ltr">{val}</dd></>)}
                {one.attributes?.length > 0 && <><dt>{t('attributes')}</dt><dd>{one.attributes.map((a: any) => <div dir="auto"><small>{a.tag}</small> {a.value}</div>)}</dd></>}
              </dl>
              {one.entity?.kind?.type === 'dimension' && <button class="btn" onClick={fileDimToOwl}><Icon name="dims" size={18} /> {t('toOwlDim')}</button>}
              {(one.entity?.kind?.type === 'text' || one.entity?.kind?.type === 'm_text') && selEnts.length === 1 && <button class="btn" data-act="edittext" onClick={() => editText(selEnts[0])}><Icon name="dtext" size={18} /> {t('editText')}</button>}
            </>) : summary && (
              <>
                <div class="sel-stats">
                  <div><small>{t('objects')}</small><b>{(summary.objects + selDims.length).toLocaleString('en-US')}</b></div>
                  <div><small>{t('texts')}</small><b>{summary.texts.toLocaleString('en-US')}</b></div>
                  <div><small>{t('totalLength')}</small><b dir="ltr">{fmt.len(summary.length)}</b></div>
                </div>
                {selDims.length > 0 && <div class="chips-row"><span class="chip static">{t('dims')} <b>{selDims.length}</b></span></div>}
                {summary.byKind.length > 0 && <><h4 class="sub">{t('byKind')}</h4><div class="chips-row">{summary.byKind.map(([k, n]) => <span class="chip static">{k} <b>{n}</b></span>)}</div></>}
                {summary.byLayer.length > 0 && <><h4 class="sub">{t('byLayer')}</h4><div class="chips-row">{summary.byLayer.slice(0, 30).map(([k, n]) => <button class="chip" onClick={() => { const i = findLayer(k); if (i >= 0) isolate(i); }} dir="auto">{k} <b>{n}</b></button>)}</div></>}
              </>
            )}
          </PropsDock>
        );
      })()}

      <nav class="toolbar glass">
        {settings.toolbar.map((id) => (
          <ToolButton act={`tb-${id}`} icon={TOOL_META[id].icon} label={t(TOOL_META[id].label)} active={toolbarActive(id)} onClick={() => toolbarAction(id)} />
        ))}
      </nav>

      {busy && <div class="busy glass"><span class="spinner" />{busy}</div>}

      {panel === 'seltools' && (
        <Popover onClose={() => setPanel(null)}>
          <SelToolsMenu t={t} active={tool} mode={selMode} setMode={setSelMode} hasHidden={hiddenCount > 0} onPick={selToolPick} />
        </Popover>
      )}

      {panel === 'measure' && (
        <Popover onClose={() => setPanel(null)}>
          <div class="pop-grid">
            {MEASURE_LIST.map((m) => (
              <button class={`pop-tile ${tool === m ? 'on' : ''}`} onClick={() => { selectTool(m); setPanel(null); }}>
                <Icon name={m} /> <span>{t(m as StrKey)}</span>
              </button>
            ))}
          </div>
          <hr />
          <div class="unit-row">
            <span>{t('drawUnit')}</span>
            <div class="segmented small">
              {(['auto', 'mm', 'cm', 'm', 'in', 'ft'] as const).map((u) => (
                <button class={(unitOv ?? 'auto') === u ? 'on' : ''} onClick={() => setDrawingUnit(u === 'auto' ? null : u)}>{u === 'auto' ? t('auto') : u}</button>
              ))}
            </div>
          </div>
          {scene.unitGuess && !unitOv && <p class="unit-note">{t('unitGuessed').replace('{u}', scene.unitGuess).replace('{d}', unitLabel(scene.units) || scene.units)}</p>}
          <button class="pop-item" data-act="qto" onClick={openQto}><Icon name="qto" /> {t('qto')}</button>
          <button class="pop-item" onClick={() => setPanel('results')}><Icon name="info" /> {t('results')} ({v?.measurements.length ?? 0})</button>
          {calibMpu && <button class="pop-item" onClick={() => { if (v) { v.calibMpu = null; setCalibMpu(null); persist(); v.drawOverlay(); refresh(); } setPanel(null); }}><Icon name="calib" /> {t('calibReset')}</button>}
        </Popover>
      )}
      {panel === 'draw' && (
        <Popover onClose={() => setPanel(null)}>
          <div class="pop-grid">
            {DRAW_TOOLS.map((m) => (
              <button class={`pop-tile ${tool === m ? 'on' : ''}`} data-tool={m} onClick={() => startDraw(m)}>
                <Icon name={m} /> <span>{t(m as StrKey)}</span>
              </button>
            ))}
            <button class="pop-tile" data-tool="hatch" onClick={() => { setPanel(null); startHatch(); }}><Icon name="hatch" /> <span>{t('hatch')}</span></button>
          </div>
          <hr />
          <div class="pop-pad">
            <div class="field"><span>{t('curLayer')}</span>
              <select class="search" dir="auto" value={drawLayer} onChange={(e) => setDrawLayer((e.target as HTMLSelectElement).value)}>
                {!scene.layers.some((l) => l.name === drawLayer) && <option value={drawLayer}>{drawLayer}</option>}
                {scene.layers.map((l) => <option value={l.name}>{l.name}</option>)}
              </select>
            </div>
            <div class="row gap wrap">
              <input class="search" dir="auto" placeholder={t('newLayerPh')} onKeyDown={(e) => { const x = (e.target as HTMLInputElement).value.trim(); if (e.key === 'Enter' && x) { setDrawLayer(x); (e.target as HTMLInputElement).value = ''; toast(`${t('curLayer')}: ${x}`); } }} />
              <button class={`chip ${ortho ? 'on' : ''}`} onClick={() => { const on = !ortho; setOrtho(on); if (v) v.ortho = on; }}><Icon name="ortho" size={16} />ORTHO</button>
            </div>
            <p class="muted small">{t('drawNote')}</p>
          </div>
        </Popover>
      )}

      {panel === 'modify' && (
        <Popover onClose={() => setPanel(null)}>
          <div class="pop-grid">
            {(['trim', 'offset', 'fillet'] as Tool[]).map((m) => (
              <button class={`pop-tile ${tool === m ? 'on' : ''}`} data-tool={m} onClick={() => startDraw(m)}>
                <Icon name={m} /> <span>{t(m as StrKey)}</span>
              </button>
            ))}
            {(['xmove', 'xcopy', 'xrotate', 'xmirror', 'xscale'] as const).map((m) => (
              <button class={`pop-tile ${tool === m ? 'on' : ''}`} data-tool={m} onClick={() => startXform(m)}>
                <Icon name={m === 'xmove' ? 'move' : m === 'xcopy' ? 'copy' : m === 'xrotate' ? 'rotate' : m} /> <span>{t(m === 'xmove' ? 'move' : m === 'xcopy' ? 'copyObj' : m === 'xrotate' ? 'rotate' : m as StrKey)}</span>
              </button>
            ))}
            <button class="pop-tile" data-tool="erase" onClick={() => { setPanel(null); eraseSel(); }}><Icon name="trash" /> <span>{t('delete')}</span></button>
            <button class="pop-tile" disabled={!edits.length} onClick={() => { setPanel(null); undoEdit(); }}><Icon name="undo" /> <span>{t('undoEdit')}</span></button>
          </div>
          <p class="muted small pop-pad">{t('modifyNote')}</p>
        </Popover>
      )}

      {textDlg && (
        <Sheet title={t(textDlg.ent !== undefined ? 'editText' : textDlg.tip ? 'dleader' : 'dtext')} onClose={() => setTextDlg(null)}>
          <div class="text-dlg">
            <textarea class="search" dir="auto" rows={3} autoFocus value={textDlg.value} placeholder={t('textPh')} onInput={(e) => setTextDlg({ ...textDlg, value: (e.target as HTMLTextAreaElement).value })} />
            <div class="row gap wrap">
              <label class="field-in"><span>{t('textHeight')}</span><input class="search" inputMode="decimal" dir="ltr" value={textDlg.h} onInput={(e) => setTextDlg({ ...textDlg, h: (e.target as HTMLInputElement).value })} /></label>
              <label class="field-in"><span>{t('rotation')}</span><input class="search" inputMode="decimal" dir="ltr" value={textDlg.rot} onInput={(e) => setTextDlg({ ...textDlg, rot: (e.target as HTMLInputElement).value })} /></label>
            </div>
            <div class="row gap wrap sym-row">
              {['Ø', '±', '°', 'm²', 'm³', '×', '≈', '→'].map((c) => <button class="chip" onClick={() => setTextDlg({ ...textDlg, value: textDlg.value + c })}>{c}</button>)}
            </div>
            {textDlg.ent === undefined && !textDlg.tip && (
              <div class="row gap wrap">
                <button class={`chip ${textDlg.mtext ? 'on' : ''}`} data-act="mtext" onClick={() => setTextDlg({ ...textDlg, mtext: !textDlg.mtext })}><Icon name="text" size={16} />{t('mtextOn')}</button>
                {textDlg.mtext && <label class="field-in"><span>{t('textWidth')}</span><input class="search" inputMode="decimal" dir="ltr" placeholder="0" value={textDlg.width ?? ''} onInput={(e) => setTextDlg({ ...textDlg, width: (e.target as HTMLInputElement).value })} /></label>}
              </div>
            )}
            {textDlg.ent === undefined && !textDlg.tip && (
              <div class="field"><span>{t('justify')}</span>
                <Segmented value={textDlg.align} onChange={(a) => setTextDlg({ ...textDlg, align: a as any })} options={[{ v: 'left', label: t('alignL') }, { v: 'center', label: t('alignC') }, { v: 'right', label: t('alignR') }]} />
              </div>
            )}
            <div class="row gap">
              <button class="btn primary" disabled={!textDlg.value.trim() || !(parseFloat(textDlg.h) > 0)} onClick={saveText}><Icon name="check" size={18} />{t('apply')}</button>
              <button class="btn" onClick={() => setTextDlg(null)}>{t('close')}</button>
            </div>
          </div>
        </Sheet>
      )}

      {panel === 'hatchnew' && newHatch && (
        <Sheet title={t('hatchNew')} onClose={() => { setPanel(null); setNewHatch(null); }}>
          <HatchPanel t={t} mode="new" count={1} area={viewer.current ? viewer.current.fmt.area(hatchArea(makeHatch(newHatch.rings, { pattern: 'SOLID', scale: 1, angle: 0, layer: '0' }))) : null}
            start={{ pattern: 'ANSI31', scale: newHatch.scale, angle: 0 }} onApply={createHatch} onCancel={() => { setPanel(null); setNewHatch(null); }} />
          <p class="muted small">{t('hatchNewNote')} <b dir="auto">{drawLayer}</b></p>
        </Sheet>
      )}

      {panel === 'plot' && <PlotSheet t={t} lang={lang} scene={scene} viewer={v!} styles={styles} settings={settings} toast={toast} onClose={() => setPanel(null)} />}

      {panel === 'dims' && (
        <Popover onClose={() => setPanel(null)}>
          <div class="pop-grid">
            {DIM_TOOLS.map((m) => (
              <button class={`pop-tile ${tool === m ? 'on' : ''}`} data-tool={m} onClick={() => { selectTool(m); setPanel(null); }}>
                <Icon name={m} /> <span>{t(m as StrKey)}</span>
              </button>
            ))}
          </div>
          <hr />
          <div class="pop-pad">
            <div class="field"><span>{t('dimArrow')}</span>
              <Segmented value={settings.dimArrow} onChange={(a) => set({ dimArrow: a })} options={[{ v: 'arrow', label: t('arrowA') }, { v: 'tick', label: t('arrowT') }, { v: 'dot', label: t('arrowD') }]} />
            </div>
            <div class="field"><span>{t('dimDec')}</span>
              <Segmented value={String(settings.dimDecimals)} onChange={(d) => set({ dimDecimals: Number(d) })} options={[{ v: '-1', label: t('auto') }, { v: '0', label: '0' }, { v: '1', label: '0.0' }, { v: '2', label: '0.00' }, { v: '3', label: '0.000' }]} />
            </div>
            <div class="row gap wrap">
              <button class={`chip ${settings.dimShowUnit ? 'on' : ''}`} onClick={() => set({ dimShowUnit: !settings.dimShowUnit })}>{t('dimUnitShow')}</button>
              <button class="chip" onClick={() => set({ dimTextPx: Math.max(9, settings.dimTextPx - 1) })}>A−</button>
              <button class="chip" onClick={() => set({ dimTextPx: Math.min(28, settings.dimTextPx + 1) })}>A+</button>
              <label class="chip scale-in">{t('dimScaleL')} <input type="number" step="any" min="0" value={settings.dimScale} onChange={(e) => { const x = parseFloat((e.target as HTMLInputElement).value); if (x > 0) set({ dimScale: x }); }} /></label>
              <label class="chip scale-in">{t('dimOverallL')} <input type="number" step="any" min="0" data-act="dimscale" value={settings.dimOverall ?? 1} onChange={(e) => { const x = parseFloat((e.target as HTMLInputElement).value); if (x > 0) set({ dimOverall: x }); }} /></label>
            </div>
            <div class="swatches">
              {MARKUP_COLORS.map((c) => <button class={`swatch ${settings.dimColor.toUpperCase() === c ? 'on' : ''}`} style={{ background: c }} onClick={() => set({ dimColor: c })} aria-label={c} />)}
            </div>
            <button class="btn ghost" onClick={() => { const v2 = viewer.current; if (v2) setDsDraft({ ...v2.dimSizes }); setPanel('dimstyle'); }}><Icon name="dims" size={18} /> {t('dimStyleT')}</button>
            <p class="unit-note">{t('dimTapHint')}</p>
          </div>
        </Popover>
      )}

      {panel === 'dimstyle' && v && dsDraft && (
        <Sheet title={t('dimStyleT')} onClose={() => setPanel(null)}>
          {v.fileDimStyles.length > 0 && (
            <div class="field"><span>{t('fileDimStyles')}</span>
              <div class="ds-list">
                <button class={`ds-row ${!v.curDimStyle ? 'on' : ''}`} onClick={() => { v.curDimStyle = null; persist(); refresh(); }}><b>{t('owlStyle')}</b><small>{t('owlStyleHint')}</small></button>
                {v.fileDimStyles.map((d) => (
                  <button class={`ds-row ${v.curDimStyle === d.name ? 'on' : ''}`} onClick={() => { v.curDimStyle = d.name; persist(); v.drawOverlay(); refresh(); }}>
                    <b dir="auto">{d.name}</b><small dir="ltr">{t('dsTxt')} {+d.txt.toPrecision(3)} · {d.arrow === 'tick' ? t('arrowT') : d.arrow === 'dot' ? t('arrowD') : t('arrowA')}{d.lfac && d.lfac !== 1 ? ` · ×${d.lfac}` : ''}</small>
                  </button>
                ))}
              </div>
              {selDims.length > 0 && v.curDimStyle && (
                <button class="chip" onClick={() => { for (const m of v.measurements.filter((x) => selDims.includes(x.id) && x.kind.startsWith('dim'))) v.editMeasurement(m, { style: v.curDimStyle ?? undefined }); persist(); v.drawOverlay(); toast(t('saved')); }}><Icon name="check" size={16} />{t('applyToSel')} ({selDims.length})</button>
              )}
            </div>
          )}
          <div class="field"><span>{t('dimSizeMode')}</span>
            <Segmented value={settings.dimSize} onChange={(d) => set({ dimSize: d })} options={[{ v: 'drawing', label: t('dimSizeDrawing') }, { v: 'screen', label: t('dimSizeScreen') }]} />
          </div>
          {settings.dimSize === 'drawing' && (
            <div class="ds-grid">
              {([['txt', 'DIMTXT', t('dsTxt')], ['asz', 'DIMASZ', t('dsAsz')], ['exo', 'DIMEXO', t('dsExo')], ['exe', 'DIMEXE', t('dsExe')], ['gap', 'DIMGAP', t('dsGap')]] as const).map(([k, code, lab]) => (
                <label class="field"><span>{lab} <small dir="ltr">{code}</small></span>
                  <input class="search" type="number" step="any" min="0" dir="ltr" value={+dsDraft[k].toPrecision(4)} onChange={(e) => { const x = parseFloat((e.target as HTMLInputElement).value); if (x >= 0) setDsDraft({ ...dsDraft, [k]: x }); }} />
                </label>
              ))}
            </div>
          )}
          <div class="field"><span>{t('dimArrow')}</span>
            <Segmented value={settings.dimArrow} onChange={(a) => set({ dimArrow: a })} options={[{ v: 'arrow', label: t('arrowA') }, { v: 'tick', label: t('arrowT') }, { v: 'dot', label: t('arrowD') }]} />
          </div>
          <div class="field"><span>{t('dimDec')}</span>
            <Segmented value={String(settings.dimDecimals)} onChange={(d) => set({ dimDecimals: Number(d) })} options={[{ v: '-1', label: t('auto') }, { v: '0', label: '0' }, { v: '1', label: '0.0' }, { v: '2', label: '0.00' }, { v: '3', label: '0.000' }]} />
          </div>
          <div class="row gap wrap">
            <button class={`chip ${settings.dimShowUnit ? 'on' : ''}`} onClick={() => set({ dimShowUnit: !settings.dimShowUnit })}>{t('dimUnitShow')}</button>
            <label class="chip scale-in">{t('dimScaleL')} <input type="number" step="any" min="0" value={settings.dimScale} onChange={(e) => { const x = parseFloat((e.target as HTMLInputElement).value); if (x > 0) set({ dimScale: x }); }} /></label>
          </div>
          <div class="row gap">
            <button class="btn" onClick={() => { v.dimStyle = { ...dsDraft }; persist(); v.drawOverlay(); setPanel(null); toast(t('saved')); }}><Icon name="check" size={18} /> {t('apply')}</button>
            <button class="btn ghost" onClick={() => { v.dimStyle = null; setDsDraft({ ...v.dimSizes }); persist(); v.drawOverlay(); }}>{t('auto')}</button>
          </div>
          <p class="unit-note">{t('dimStyleNote')}</p>
        </Sheet>
      )}

      {v && fmt && !sel && selDims.length === 1 && !layout && !isXform && !isDraw && !isPickEdit && (settings.propsOpen || panel === 'dimedit') && (() => {
        const m = v.measurements.find((x) => x.id === selDims[0]);
        if (!m) return null;
        const [val] = mt(m);
        const isDim = m.kind.startsWith('dim');
        const close = () => { if (panel === 'dimedit') setPanel(null); set({ propsOpen: false }); };
        const upd = (c: Partial<Measurement>) => { v.editMeasurement(m, c); setDimEdit({ ...m }); persist(); refresh(); };
        return (
          <Dock t={t} title={isDim ? t('dimEditT') : t(m.kind as StrKey)} collapsed={dockCollapsed} setCollapsed={setDockCollapsed} onClose={close}>
            <div class="dim-value" dir="ltr">{m.text ? m.text.replace('<>', val) : val}</div>
            {!isDim ? (
              <>
                <p class="unit-note">{t('measureNotDim')}</p>
                {['dist', 'radius', 'angle'].includes(m.kind) && <button class="btn" onClick={() => measureToDim(m)}><Icon name="dims" size={18} /> {t('toDim')}</button>}
              </>
            ) : (
              <>
                <p class="unit-note">{t('dimGripHint')}</p>
                <div class="field"><span>{t('dimTextL')}</span>
                  <input class="search-in" dir="auto" placeholder={t('dimTextPh')} value={m.text ?? ''} onInput={(e) => upd({ text: (e.target as HTMLInputElement).value || undefined })} />
                </div>
                {v.fileDimStyles.length > 0 && (
                  <label class="field"><span>{t('dimStyleOf')}</span>
                    <select class="search" value={m.style ?? ''} onChange={(e) => upd({ style: (e.target as HTMLSelectElement).value || undefined })}>
                      <option value="">{t('owlStyle')}</option>
                      {v.fileDimStyles.map((d) => <option value={d.name}>{d.name}</option>)}
                    </select>
                  </label>
                )}
                <div class="row gap wrap">
                  {m.tp && <button class="chip" onClick={() => upd({ tp: undefined })}><Icon name="undo" size={16} />{t('dimTextHome')}</button>}
                  {(m.kind === 'dimlin' || m.kind === 'dimali') && <>
                    <button class="chip" onClick={() => { v.baseDimId = m.id; selectTool('dimcont'); }}><Icon name="dimcont" size={16} />{t('dimcont')}</button>
                    <button class="chip" onClick={() => { v.baseDimId = m.id; selectTool('dimbase'); }}><Icon name="dimbase" size={16} />{t('dimbase')}</button>
                  </>}
                </div>
              </>
            )}
            <button class="chip danger" onClick={() => { v.remove('m', m); setDims([], 'replace'); v.editDimId = null; persist(); refresh(); }}><Icon name="trash" size={16} />{t('delete')}</button>
          </Dock>
        );
      })()}

      {panel === 'qselect' && v && (
        <QuickSelectSheet t={t} cols={qcols} hasSel={!!sel} onClose={() => setPanel(null)} onApply={(r) => {
          const within = r.scope === 'sel' && selRef.current ? new Set(entitiesOf(idx(), selRef.current)) : null;
          const ents = quickSelect(qcols!, r, within);
          setPanel(null);
          const next = fromEntities(idx(), ents);
          if (r.append) select(next, 'add'); else applySelection(next);
          toast(`${t('qselect')}: ${ents.length.toLocaleString('en-US')}`);
        }} />
      )}

      {panel === 'views' && (
        <Sheet title={t('savedViews')} onClose={() => setPanel(null)}>
          <div class="row gap">
            <input class="search" placeholder={t('viewName')} value={viewName} onInput={(e) => setViewName((e.target as HTMLInputElement).value)} dir="auto" />
            <button class="btn" onClick={() => saveView(viewName)} disabled={!!layout}><Icon name="check" size={18} /> {t('saveView')}</button>
          </div>
          {!views.length && <p class="muted">{t('noViews')}</p>}
          <ul class="results">
            {views.map((vw) => (
              <li><button class="view-row" onClick={() => goView(vw)}><Icon name="views" size={18} /><span dir="auto">{vw.name}</span></button><button class="icon-btn sm" onClick={() => delView(vw)} aria-label={t('remove')}><Icon name="trash" size={16} /></button></li>
            ))}
          </ul>
        </Sheet>
      )}
      <input ref={compareIn} class="file-in" data-kind="compare" type="file" accept=".dwg,.dxf,.dgn" hidden onChange={(e) => { const f = (e.target as HTMLInputElement).files?.[0]; (e.target as HTMLInputElement).value = ''; onCompareFile(f); }} />

      {panel === 'markup' && (
        <Popover onClose={() => setPanel(null)}>
          <div class="pop-grid">
            {MARKUP_LIST.map((m) => (
              <button class={`pop-tile ${tool === m ? 'on' : ''}`} onClick={() => { selectTool(m); setPanel(null); }}>
                <Icon name={m} /> <span>{t(m as StrKey)}</span>
              </button>
            ))}
          </div>
          <button class="pop-item" data-act="compare" onClick={() => { setPanel(null); compareIn.current?.click(); }}><Icon name="compare" /> {t('compare')}</button>
          <hr />
          <div class="mk-style">
            <div class="mk-colors">{MARKUP_COLORS.map((c) => <button class={`mk-sw ${settings.markupColor === c ? 'on' : ''}`} style={{ background: c }} onClick={() => set({ markupColor: c })} aria-label={c} />)}</div>
            <div class="row gap">{[1.5, 2.5, 4, 6].map((w) => <button class={`chip ${settings.markupWidth === w ? 'on' : ''}`} onClick={() => set({ markupWidth: w })}><i class="mk-w" style={{ height: `${w}px`, background: settings.markupColor }} /></button>)}</div>
          </div>
          <Toggle label={t('showMarkups')} checked={showMk} onChange={(b) => { setShowMk(b); if (v) { v.showMarkups = b; v.drawOverlay(); } }} />
          <button class="pop-item" onClick={() => setPanel('markups')}><Icon name="note" /> {t('markups')} ({v?.markups.length ?? 0})</button>
        </Popover>
      )}

      {panel === 'display' && (
        <Popover onClose={() => setPanel(null)}>
          <div class="pop-pad">
            <div class="field"><span>{t('lineweights')}{styles && !styles.lwDisplay && settings.lwMode === 'file' ? ' · OFF' : ''}</span>
              <Segmented value={settings.lwMode} onChange={(m) => set({ lwMode: m })} options={[{ v: 'on', label: t('on') }, { v: 'file', label: t('lwFile') }, { v: 'off', label: t('off') }]} />
            </div>
            <div class="field"><span>{t('colorMode')}</span>
              <Segmented value={settings.colorMode} onChange={(m) => set({ colorMode: m })} options={[{ v: 'drawn', label: t('cmDrawn') }, { v: 'layer', label: t('cmLayer') }, { v: 'mono', label: t('cmMono') }, { v: 'gray', label: t('cmGray') }]} />
            </div>
            <div class="chips-row">
              <button class={`chip ${settings.linetypes ? 'on' : ''}`} onClick={() => set({ linetypes: !settings.linetypes })}><Icon name="chain" size={16} />{t('linetype')}</button>
              <button class={`chip ${settings.showText ? 'on' : ''}`} onClick={() => set({ showText: !settings.showText })}><Icon name="text" size={16} />{t('text')}</button>
              <button class={`chip ${settings.showFills ? 'on' : ''}`} onClick={() => set({ showFills: !settings.showFills })}><Icon name="area" size={16} />{t('fills')}</button>
              <button class={`chip ${settings.showHatches ? 'on' : ''}`} data-act="hatches" onClick={() => set({ showHatches: !settings.showHatches })}><Icon name="hatch" size={16} />{t('hatches')}</button>
              <button class={`chip ${settings.grid ? 'on' : ''}`} onClick={() => set({ grid: !settings.grid })}><Icon name="grid" size={16} />{t('grid')}</button>
            </div>
            <div class="bg-chips">
              {(['dark', 'charcoal', 'light', 'blueprint'] as const).map((b) => (
                <button class={`bg-dot bg-${b} ${settings.bg === b ? 'on' : ''}`} onClick={() => set({ bg: b })} aria-label={b} title={b} />
              ))}
            </div>
            <button class="btn ghost wide" onClick={() => { setPanel(null); openSettings(); }}><Icon name="gear" size={18} /> {t('allSettings')}</button>
          </div>
        </Popover>
      )}

      {panel === 'layouts' && (
        <Popover onClose={() => setPanel(null)}>
          <button class={`pop-item ${!layout ? 'on' : ''}`} onClick={() => showLayout(null)}><Icon name="extents" /> {t('model')}</button>
          {scene.layouts.map((L) => <button class={`pop-item ${layout?.index === L.index ? 'on' : ''}`} onClick={() => showLayout(L.index)}><Icon name="sheet" /> <span dir="auto">{L.name}</span></button>)}
        </Popover>
      )}

      {panel === 'export' && (
        <Popover onClose={() => setPanel(null)}>
          <button class="pop-item" onClick={() => exportAs('png')}><Icon name="image" /> {t('exportPng')}</button>
          <button class="pop-item" data-act="plot" onClick={() => setPanel('plot')}><Icon name="plot" /> {t('plot')}</button>
          <button class="pop-item" onClick={() => exportAs('pdf')}><Icon name="pdf" /> {t('exportPdf')}</button>
          <button class="pop-item" onClick={() => exportAs('dxf')}><Icon name="dxf" /> {t('exportDxf')}</button>
          {(v?.measurements.length ?? 0) > 0 && <button class="pop-item" onClick={() => exportAs('csv')}><Icon name="csv" /> {t('copyCsv')}</button>}
          <p class="muted small pop-pad">{t('dwgNote')}</p>
        </Popover>
      )}

      {panel === 'cmd' && (
        <div class="cmdline glass">
          <div class="cmd-sugs">
            {suggest(cmd).map((c) => (
              <button class="cmd-sug" onClick={() => (c.usage ? setCmd(c.names[0] + ' ') : runCmd(c.names[0]))}>
                <b>{c.names[0]}</b><span>{c.desc[lang]}</span>
              </button>
            ))}
          </div>
          <form onSubmit={(e) => { e.preventDefault(); runCmd(cmd); }}>
            <span class="prompt">›</span>
            <input autoFocus dir="ltr" value={cmd} placeholder={t('cmdPh')} onInput={(e) => setCmd((e.target as HTMLInputElement).value)} autocapitalize="characters" autocomplete="off" spellcheck={false} />
            <button class="icon-btn" type="submit"><Icon name="check" /></button>
          </form>
        </div>
      )}

      {panel === 'layers' && (
        <Sheet title={`${t('layers')} (${scene.layers.length})`} onClose={() => setPanel(null)} side="end">
          <div class="row gap">
            <input class="search" placeholder={t('searchLayers')} value={layerQ} onInput={(e) => setLayerQ((e.target as HTMLInputElement).value)} />
          </div>
          <div class="row gap">
            <button class="chip" onClick={() => allLayers(true)}><Icon name="eye" size={16} />{t('allOn')}</button>
            <button class="chip" onClick={() => allLayers(false)}><Icon name="eyeOff" size={16} />{t('allOff')}</button>
          </div>
          <ul class="layer-list">
            {filteredLayers.map(({ l, i }) => {
              const n = l.segCount + l.triCount / 3 + l.textCount;
              const li = styles?.layerInfo[l.name];
              return (
                <li class={vis[i] ? '' : 'off'}>
                  <button class="layer-row" onClick={() => setLayer(i, !vis[i])}>
                    <i class="lc" style={{ background: `rgb(${l.color.join(',')})` }} />
                    <span dir="auto">{l.name}{li && <em dir="ltr">{li.lw.toFixed(2)} mm{li.lt && !/^continuous$/i.test(li.lt) ? ` · ${li.lt}` : ''}</em>}</span>
                    <small>{n ? n.toLocaleString('en-US') : '—'}</small>
                    <Icon name={vis[i] ? 'eye' : 'eyeOff'} size={18} />
                  </button>
                  <button class="icon-btn sm" onClick={() => isolate(i)} title={t('isolate')}><Icon name="extents" size={16} /></button>
                </li>
              );
            })}
          </ul>
        </Sheet>
      )}

      {panel === 'find' && (
        <Sheet title={t('find')} onClose={() => setPanel(null)} side="end">
          <input class="search" autoFocus placeholder={t('findPh')} value={findQ} onInput={(e) => setFindQ((e.target as HTMLInputElement).value)} />
          <ul class="find-list">
            {findQ.trim() && !found.length && <li class="muted">{t('noResults')}</li>}
            {found.map((f) => (
              <li><button onClick={() => zoomToText(f.i)} dir="auto">{f.s}<small>{scene.layers[scene.texts[f.i].layer]?.name}</small></button></li>
            ))}
          </ul>
        </Sheet>
      )}

      {panel === 'qto' && v && (
        <Sheet title={t('qto')} onClose={() => setPanel(null)}>
          <div class="qto">
            {qto.busy && <p class="muted"><i class="spinner" /> {t('loading')}</p>}
            {!qto.busy && !qto.sum && <p class="muted small">{t('qtoSelectHint')}</p>}
            {qto.sum && (
              <>
                <div class="qto-cards">
                  <div><small>{t('qtoLength')}</small><b dir="ltr">{v.fmt.len(qto.sum.length)}</b></div>
                  <div><small>{t('qtoArea')}</small><b dir="ltr">{v.fmt.area(qto.sum.area)}</b></div>
                  <div><small>{t('perimeter')}</small><b dir="ltr">{v.fmt.len(qto.sum.perimeter)}</b></div>
                  <div><small>{t('qtoCount')}</small><b dir="ltr">{qto.sum.count} <em>· {qto.sum.closedCount} {t('qtoClosed')}</em></b></div>
                </div>
                {qto.sum.approx && <p class="muted small">{t('approxNote')}</p>}
                <h4 class="sub">{t('qtoByLayer')}</h4>
                <table class="qto-table"><thead><tr><th>{t('layer')}</th><th>{t('qtoCount')}</th><th>{t('qtoLength')}</th><th>{t('qtoArea')}</th></tr></thead>
                  <tbody>{qto.sum.byLayer.slice(0, 60).map((r) => <tr><td dir="auto">{r.key}</td><td>{r.count}</td><td dir="ltr">{r.length ? v.fmt.len(r.length) : '—'}</td><td dir="ltr">{r.area ? v.fmt.area(r.area) : '—'}</td></tr>)}</tbody></table>
                {qto.sum.blocks.length > 0 && (
                  <>
                    <h4 class="sub">{t('qtoBlocks')}</h4>
                    <table class="qto-table"><thead><tr><th>{t('block')}</th><th>{t('qtoCount')}</th></tr></thead>
                      <tbody>{qto.sum.blocks.slice(0, 80).map((r) => <tr><td dir="auto">{r.key}</td><td>{r.count}</td></tr>)}</tbody></table>
                  </>
                )}
              </>
            )}
            <h4 class="sub">{t('qtoRegions')}</h4>
            <div class="row gap wrap">
              <button class="chip on" data-act="areatap" onClick={() => { setPanel(null); selectTool('areatap'); }}><Icon name="areatap" size={16} />{t('areatap')}</button>
              <Segmented value={qto.sign > 0 ? 'add' : 'sub'} onChange={(x) => setQto({ ...qto, sign: x === 'add' ? 1 : -1 })} options={[{ v: 'add', label: t('qtoAdd') }, { v: 'sub', label: t('qtoSub') }]} />
            </div>
            {qto.regions.length > 0 && (
              <ul class="results">
                {qto.regions.map((r, i) => (
                  <li><div><small>{r.sign < 0 ? '−' : '+'}{i + 1}</small><b dir="ltr">{v.fmt.area(r.area)}</b><em dir="ltr">{t('perimeter')}: {v.fmt.len(r.perimeter)}</em></div>
                    <button class="icon-btn sm" onClick={() => setQto({ ...qto, regions: qto.regions.map((x) => (x.id === r.id ? { ...x, sign: (x.sign * -1) as 1 | -1 } : x)) })} aria-label="±">±</button>
                    <button class="icon-btn sm" onClick={() => { const m = v.measurements.find((x) => x.id === r.id); if (m) v.remove('m', m); setQto({ ...qto, regions: qto.regions.filter((x) => x.id !== r.id) }); persist(); }} aria-label={t('remove')}><Icon name="trash" size={16} /></button></li>
                ))}
                <li class="qto-net"><div><small>{t('qtoNet')}</small><b dir="ltr">{v.fmt.area(qto.regions.reduce((a, r) => a + r.sign * r.area, 0))}</b></div></li>
              </ul>
            )}
            <div class="row gap wrap" style={{ marginTop: '10px' }}>
              <button class="btn ghost" onClick={qtoFromSelection}><Icon name="undo" size={18} /> {t('qtoSelection')}</button>
              <button class="btn ghost" data-act="qto-copy" onClick={() => qtoExport('copy')}><Icon name="copy" size={18} /> {t('copyTable')}</button>
              <button class="btn primary" data-act="qto-xlsx" onClick={() => qtoExport('xlsx')}><Icon name="excel" size={18} /> Excel</button>
              <button class="btn ghost" data-act="qto-csv" onClick={() => qtoExport('csv')}><Icon name="csv" size={18} /> CSV</button>
            </div>
          </div>
        </Sheet>
      )}

      {tool === 'areatap' && panel === null && (
        <div class="hintbar glass" data-tool="areatap">
          <span class="hint">{t('hint_areatap')}</span>
          <div class="row gap rot-in">
            <Segmented value={qto.sign > 0 ? 'add' : 'sub'} onChange={(x) => setQto({ ...qto, sign: x === 'add' ? 1 : -1 })} options={[{ v: 'add', label: t('qtoAdd') }, { v: 'sub', label: t('qtoSub') }]} />
            <label class="chip scale-in">{t('qtoGap')} <input type="number" step="any" min="0" value={qto.gap} onInput={(e) => setQto({ ...qto, gap: (e.target as HTMLInputElement).value })} /></label>
            {qto.regions.length > 0 && <b class="qto-run" dir="ltr">{t('qtoNet')}: {v?.fmt.area(qto.regions.reduce((a, r) => a + r.sign * r.area, 0))}</b>}
          </div>
          <div class="hint-actions">
            <button class="chip" onClick={() => setPanel('qto')}><Icon name="qto" size={16} /></button>
            <button class="chip" onClick={() => selectTool('select')}><Icon name="close" size={16} /></button>
          </div>
        </div>
      )}

      {mkSel && v && panel === null && tool === 'select' && (
        <Dock t={t} title={t('mkEdit')} collapsed={false} setCollapsed={() => {}} onClose={() => { v.selMarkupId = null; setMkSel(null); v.drawOverlay(); }}>
          <div class="mk-style">
            <div class="mk-colors">{MARKUP_COLORS.map((c) => <button class={`mk-sw ${mkSel.color === c ? 'on' : ''}`} style={{ background: c }} onClick={() => { v.editMarkup(mkSel, { color: c }); persist(); refresh(); }} aria-label={c} />)}</div>
            <div class="row gap">{[1.5, 2.5, 4, 6].map((w) => <button class={`chip ${mkSel.width === w ? 'on' : ''}`} onClick={() => { v.editMarkup(mkSel, { width: w }); persist(); refresh(); }}><i class="mk-w" style={{ height: `${w}px`, background: mkSel.color }} /></button>)}</div>
          </div>
          {mkSel.kind === 'note' && <textarea class="search" dir="auto" rows={2} value={mkSel.text ?? ''} onChange={(e) => { v.editMarkup(mkSel, { text: (e.target as HTMLTextAreaElement).value }); persist(); refresh(); }} />}
          <div class="row gap wrap el-actions">
            <button class="chip" data-act="mk-move" onClick={() => { mkMoveRef.current = mkSel; selectTool('xmove'); }}><Icon name="move" size={16} />{t('mkMove')}</button>
            <button class="chip" onClick={() => { v.remove('k', mkSel); v.selMarkupId = null; setMkSel(null); persist(); refresh(); }}><Icon name="trash" size={16} />{t('delete')}</button>
          </div>
        </Dock>
      )}

      {panel === 'results' && v && (
        <Sheet title={`${t('results')} (${v.measurements.length})`} onClose={() => setPanel(null)}>
          <Toggle label={t('showLabels')} checked={v.showMeasureLabels} onChange={(b) => { v.showMeasureLabels = b; v.drawOverlay(); refresh(); }} />
          <ul class="results">
            {v.measurements.slice().reverse().map((m) => (
              <li>
                <div><small>{t(m.kind as StrKey)}</small><b dir="ltr">{mt(m)[0]}</b>{mt(m)[1] && <em dir="ltr">{mt(m)[1]}</em>}</div>
                <button class="icon-btn sm" onClick={() => { v.remove('m', m); if (last === m) setLast(null); }} aria-label={t('remove')}><Icon name="trash" size={16} /></button>
              </li>
            ))}
          </ul>
          <div class="row gap">
            {v.measurements.length > 0 && <button class="btn ghost" onClick={() => exportAs('csv')}><Icon name="csv" size={18} /> {t('copyCsv')}</button>}
            <button class="btn ghost" onClick={() => { v.clearMeasurements(); setLast(null); persist(); setPanel(null); }}><Icon name="trash" size={18} /> {t('clear')}</button>
          </div>
        </Sheet>
      )}

      {panel === 'markups' && v && (
        <Sheet title={`${t('markups')} (${v.markups.length})`} onClose={() => setPanel(null)}>
          <ul class="results">
            {v.markups.slice().reverse().map((m) => (
              <li>
                <div class="mk-row" onClick={() => { v.selMarkupId = m.id; setMkSel(m); setPanel(null); zoomToMarkup(m); }}><i class="lc" style={{ background: m.color }} /><Icon name={m.kind} size={18} /><span dir="auto">{m.kind === 'note' ? m.text : t(m.kind as StrKey)}</span></div>
                <button class="icon-btn sm" onClick={() => { v.remove('k', m); persist(); refresh(); }} aria-label={t('remove')}><Icon name="trash" size={16} /></button>
              </li>
            ))}
          </ul>
          <button class="btn ghost" onClick={() => { v.clearMarkups(); persist(); setPanel(null); }}><Icon name="trash" size={18} /> {t('clear')}</button>
        </Sheet>
      )}

      {panel === 'refs' && (
        <Sheet title={`${t('refs')} (${refsCount})`} onClose={() => setPanel(null)}>
          {refsCount === 0 ? <p class="muted">{t('refsEmpty')}</p> : <p class="muted small">{t('refsHint')}</p>}
          {scene.xrefs.length > 0 && <h4 class="sub">{t('xrefs')}</h4>}
          <ul class="refs">
            {[...new Set(scene.xrefs.map((x) => x.name))].map((name) => {
              const x = scene.xrefs.find((q) => q.name === name)!;
              const on = attached.xref.has(name);
              return (
                <li>
                  <Icon name="link" />
                  <div><b dir="auto">{name}</b><small dir="ltr">{x.path ?? ''}</small><em class={on ? 'ok' : ''}>{on ? t('attached') : t('notAttached')}</em></div>
                  {on ? <button class="chip" onClick={() => detach('xref', name)}>{t('detach')}</button> : <button class="chip on" onClick={() => startAttach('xref', name)}>{t('attach')}</button>}
                </li>
              );
            })}
          </ul>
          {scene.images.length > 0 && <h4 class="sub">{t('images')}</h4>}
          <ul class="refs">
            {[...new Set(scene.images.map((i) => i.path))].map((path) => {
              const on = attached.img.has(path);
              return (
                <li>
                  <Icon name="image" />
                  <div><b dir="auto">{baseName(path)}</b><small dir="ltr">{path}</small><em class={on ? 'ok' : ''}>{on ? t('attached') : t('notAttached')}</em></div>
                  {on ? <button class="chip" onClick={() => detach('img', path)}>{t('detach')}</button> : <button class="chip on" onClick={() => startAttach('img', path)}>{t('attach')}</button>}
                </li>
              );
            })}
          </ul>
        </Sheet>
      )}
      <input ref={xrefIn} class="file-in" data-kind="xref" type="file" accept=".dwg,.dxf,.dgn" hidden onChange={(e) => { const f = (e.target as HTMLInputElement).files?.[0]; (e.target as HTMLInputElement).value = ''; onAttachFile(f); }} />
      <input ref={imgIn} class="file-in" data-kind="img" type="file" accept="image/*" hidden onChange={(e) => { const f = (e.target as HTMLInputElement).files?.[0]; (e.target as HTMLInputElement).value = ''; onAttachFile(f); }} />

      {panel === 'more' && (
        <Sheet title={t('more')} onClose={() => setPanel(null)}>
          <div class="menu">
            <button data-act="find" onClick={() => setPanel('find')}><Icon name="search" /> {t('find')}</button>
            <button onClick={() => exportAs('png')}><Icon name="image" /> {t('exportPng')}</button>
            <button data-act="plot" onClick={() => setPanel('plot')}><Icon name="plot" /> {t('plot')}</button>
            <button onClick={() => exportAs('pdf')}><Icon name="pdf" /> {t('exportPdf')}</button>
            <button onClick={() => exportAs('dxf')}><Icon name="dxf" /> {t('exportDxf')}</button>
            <button onClick={() => setPanel('draw')}><Icon name="draw" /> {t('draw')}</button>
            <button onClick={() => setPanel('modify')}><Icon name="modify" /> {t('modify')}</button>
            {(v?.measurements.length ?? 0) > 0 && <button onClick={() => exportAs('csv')}><Icon name="csv" /> {t('copyCsv')}</button>}
            <button onClick={() => setPanel('display')}><Icon name="display" /> {t('quickDisplay')}</button>
            <button onClick={() => setPanel('qselect')}><Icon name="selbox" /> {t('qselect')}</button>
            {edits.length > 0 && <button onClick={() => { setPanel(null); undoEdit(); }}><Icon name="undo" /> {t('undoEdit')} ({edits.length})</button>}
            {edits.length > 0 && <button onClick={() => { setPanel(null); if (confirm(t('resetEditsQ'))) runEdit(null, []); }}><Icon name="trash" /> {t('resetEdits')}</button>}
            {hiddenCount > 0 && <button onClick={() => { setPanel(null); unhideAll(); }}><Icon name="eye" /> {t('unhide')}</button>}
            <button onClick={() => setPanel('views')}><Icon name="views" /> {t('savedViews')} ({views.length})</button>
            <button onClick={() => compareIn.current?.click()}><Icon name="compare" /> {t('compare')}</button>
            {scene.layouts.length > 0 && <button onClick={() => setPanel('layouts')}><Icon name="sheet" /> {t('layouts')} ({scene.layouts.length})</button>}
            <button onClick={() => setPanel('refs')}><Icon name="link" /> {t('refs')} ({refsCount})</button>
            <button onClick={() => setPanel('info')}><Icon name="info" /> {t('info')}</button>
            <button onClick={() => { setPanel(null); openSettings(); }}><Icon name="gear" /> {t('settings')}</button>
          </div>
        </Sheet>
      )}

      {noteAt && (
        <Sheet title={t('notePrompt')} onClose={() => setNoteAt(null)}>
          <textarea class="note-input" autoFocus dir="auto" rows={3} value={noteText} onInput={(e) => setNoteText((e.target as HTMLTextAreaElement).value)} />
          <button class="btn" onClick={() => { if (noteText.trim()) { viewer.current?.addNote(noteAt, noteText.trim()); persist(); } setNoteAt(null); }}><Icon name="check" size={18} /> {t('done')}</button>
        </Sheet>
      )}

      {calib && (
        <Sheet title={t('calibTitle')} onClose={() => setCalib(null)}>
          <p class="muted small">{t('calibHint')}</p>
          <div class="row gap calib-row">
            <input class="search num" type="number" inputMode="decimal" min="0" step="any" autoFocus dir="ltr" value={calibVal} onInput={(e) => setCalibVal((e.target as HTMLInputElement).value)} />
            <Segmented value={calibUnit} onChange={setCalibUnit} options={(['mm', 'cm', 'm', 'in', 'ft'] as const).map((u) => ({ v: u, label: t(`u_${u}` as StrKey) }))} />
          </div>
          <button class="btn" onClick={() => {
            const val = parseFloat(calibVal);
            if (!(val > 0) || !(calib.d > 0)) { toast(t('badNumber')); return; }
            const mpu = (val * METERS[calibUnit]) / calib.d;
            if (v) { v.calibMpu = mpu; v.drawOverlay(); }
            setCalibMpu(mpu); persist(); setCalib(null); selectTool('dist'); toast(t('calibDone'));
          }}><Icon name="check" size={18} /> {t('done')}</button>
        </Sheet>
      )}

      {panel === 'info' && (
        <Sheet title={t('info')} onClose={() => setPanel(null)}>
          <dl class="props">
            <dt>{t('file')}</dt><dd dir="auto">{scene.name}</dd>
            <dt>{t('format')}</dt><dd>{scene.format.toUpperCase()} {scene.version}</dd>
            <dt>{t('units')}</dt><dd>{scene.units}{scene.metersPerUnit ? ` (1 = ${scene.metersPerUnit} m)` : ''}{calibMpu ? ` · ${t('calibrated')} (1 = ${fmtNum(calibMpu, 6)} m)` : ''}</dd>
            <dt>{t('entities')}</dt><dd>{scene.stats.entities.toLocaleString('en-US')}</dd>
            <dt>{t('layers')}</dt><dd>{scene.layers.length}</dd>
            {fmt && <><dt>{t('size')}</dt><dd dir="ltr">{fmt.len(scene.extents.maxX - scene.extents.minX)} × {fmt.len(scene.extents.maxY - scene.extents.minY)}</dd></>}
            {styles && <><dt>LTSCALE</dt><dd dir="ltr">{styles.ltscale}</dd></>}
            {styles && styles.linetypes.length > 1 && <><dt>{t('linetype')}</dt><dd dir="ltr">{styles.linetypes.slice(1).map((l) => l.name).join(' · ')}</dd></>}
            {styles && <><dt>LWDISPLAY</dt><dd dir="ltr">{styles.lwDisplay ? 'ON' : 'OFF'}</dd></>}
            {scene.layouts.length > 0 && <><dt>{t('layouts')}</dt><dd dir="auto">{scene.layouts.map((l) => l.name).join(' · ')}</dd></>}
            {refsCount > 0 && <><dt>{t('refs')}</dt><dd>{refsCount}</dd></>}
            <dt>GPU</dt><dd dir="ltr">{scene.stats.segments.toLocaleString('en-US')} lines · {scene.stats.triangles.toLocaleString('en-US')} fills · {scene.stats.texts.toLocaleString('en-US')} texts · {scene.stats.ms} ms</dd>
            {Object.entries(scene.stats.kinds ?? {}).length > 0 && <><dt>{t('kind')}</dt><dd dir="ltr">{Object.entries(scene.stats.kinds).map(([k, n]) => `${k} ${n}`).join(' · ')}</dd></>}
            {scene.warnings.some((w) => w.startsWith('hatch-dense')) && <><dt>!</dt><dd>{t('warnDense')}</dd></>}
          </dl>
        </Sheet>
      )}
    </div>
  );
}

function lwText(lw: any, layerMm?: number) {
  if (!lw || lw.type === 'by_layer') return `ByLayer${layerMm !== undefined ? ` (${layerMm.toFixed(2)} mm)` : ''}`;
  if (lw.type === 'by_block') return 'ByBlock';
  if (lw.type === 'default') return 'Default (0.25 mm)';
  return `${Number(lw.value).toFixed(2)} mm`;
}

function entityExtras(e: any, fmt: Formatter): [string, string][] {
  if (!e?.kind) return [];
  const k = e.kind;
  const out: [string, string][] = [];
  const L = (v: number) => fmt.len(v);
  switch (k.type) {
    case 'line': out.push(['L', L(Math.hypot(k.end.x - k.start.x, k.end.y - k.start.y))]); break;
    case 'circle': out.push(['R', L(k.radius)], ['Ø', L(k.radius * 2)], ['A', fmt.area(Math.PI * k.radius * k.radius)]); break;
    case 'arc': {
      let sw = k.end_angle - k.start_angle; while (sw <= 0) sw += Math.PI * 2;
      out.push(['R', L(k.radius)], ['L', L(k.radius * sw)], ['∠', fmt.angle((sw * 180) / Math.PI)]);
      break;
    }
    case 'polyline': {
      if (Array.isArray(k.vertices)) {
        const pts = k.vertices.map((v: any) => ({ x: v.position.x, y: v.position.y }));
        out.push(['L', L(polyPerimeter(pts, k.closed))]);
        if (k.closed) out.push(['A', fmt.area(polyArea(pts))]);
      }
      break;
    }
    case 'insert': out.push(['S', `${fmtNum(k.scale?.x ?? 1, 3)} / ${fmtNum(k.scale?.y ?? 1, 3)}`], ['∠', fmt.angle(((k.rotation ?? 0) * 180) / Math.PI)]); break;
    case 'dimension': if (typeof k.measurement === 'number') out.push(['=', fmtNum(k.measurement, 4)]); break;
  }
  return out;
}
