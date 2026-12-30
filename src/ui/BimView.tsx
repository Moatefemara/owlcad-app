import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { ScheduleSheet } from './ScheduleSheet';
import { loadOverrides, saveOverrides, ovKey, type ParamOverrides } from '../viewer3d/schedule';
import { Viewer3D, type DisplayMode, type ViewName, type BimColors, type BimBg } from '../viewer3d/Viewer3D';
import { fileMaterials, finishFor, withChoices, loadChoices, saveChoices, typeScope, elScope, catScope, type FileMat, type ElementFinish, type MatChoices } from '../viewer3d/rvtFinish';
import type { Role } from '../viewer3d/pieces';
import { indexRvt, indexBasic, buildTree, catLabel, groupLabel, propLabel, propValue, type BimIndex, type BimElement, type RvtBim, type TreeNode, type PropGroup } from '../viewer3d/bimIndex';
import { ifcProps } from '../engine/client';
import { Icon } from './Icon';
import { SelBar3D, Dock } from './SelectionUI';
import { Sheet, ToolButton, Popover, Segmented } from './kit';
import { saveFile } from '../platform/native';
import { canvasToPdf, withTitleStrip } from '../tools/pdf';
import { setThumb } from '../platform/storage';
import { furnishKind, partFinishes } from '../viewer3d/partMaterials';
import type { Lang, StrKey } from '../i18n/strings';
import type { AppSettings } from '../settings';

export interface BimModel {
  name: string;
  format: 'rvt' | 'ifc' | 'glb';
  glb?: ArrayBuffer;
  buckets?: any[];
  bim?: RvtBim;
  ifcElements?: Record<number, { type: string; name: string }>;
  meta: Record<string, string | number>;
  warnings: string[];
}

interface Props {
  model: BimModel;
  fileKey: string;
  lang: Lang;
  t: (k: StrKey) => string;
  light: boolean;
  settings: AppSettings;
  set: (p: Partial<AppSettings>) => void;
  onBack: () => void;
  toast: (s: string) => void;
  registerBack: (fn: (() => boolean) | null) => void;
}

type Panel = null | 'zoom' | 'schedule' | 'views' | 'display' | 'browser' | 'section' | 'props' | 'info' | 'more';

const MODES: { m: DisplayMode; icon: string; label: StrKey }[] = [
  { m: 'edges', icon: 'cube', label: 'edges' },
  { m: 'shaded', icon: 'display', label: 'shaded' },
  { m: 'realistic', icon: 'image', label: 'realistic' },
  { m: 'wire', icon: 'grid', label: 'wire' },
  { m: 'xray', icon: 'eye', label: 'xray' },
];

/** faces of the view cube: view, label key, css transform in a y-down frame */
const CUBE_FACES: { v: ViewName; label: StrKey; tr: string }[] = [
  { v: 'front', label: 'front', tr: 'translateZ(20px)' },
  { v: 'back', label: 'backV', tr: 'rotateY(180deg) translateZ(20px)' },
  { v: 'right', label: 'right', tr: 'rotateY(90deg) translateZ(20px)' },
  { v: 'left', label: 'left', tr: 'rotateY(-90deg) translateZ(20px)' },
  { v: 'top', label: 'top', tr: 'rotateX(90deg) translateZ(20px)' },
  { v: 'bottom', label: 'bottom', tr: 'rotateX(-90deg) translateZ(20px)' },
];

/** world-to-camera rotation as a css matrix: flip y on both sides because css y points down */
function cubeMatrix(e: ArrayLike<number>) {
  const f = (x: number) => (Math.abs(x) < 1e-10 ? 0 : x).toFixed(6);
  return `matrix3d(${f(e[0])},${f(-e[1])},${f(e[2])},0,${f(-e[4])},${f(e[5])},${f(-e[6])},0,${f(e[8])},${f(-e[9])},${f(e[10])},0,0,0,0,1)`;
}

interface Sel { ids: number[]; el?: BimElement; ifcAttrs?: Record<string, string>; ifcPsets?: Record<string, Record<string, string>> }

export function BimView({ model, fileKey, lang, t, light, settings, set, onBack, toast, registerBack }: Props) {
  // the user's own parameter values, kept per file (the model file is never changed)
  const [ov, setOv] = useState<ParamOverrides>(() => loadOverrides(fileKey));
  const setParam = (id: number, name: string, value: string | null) => {
    const next = { ...ov };
    if (value === null) delete next[ovKey(id, name)]; else next[ovKey(id, name)] = value;
    setOv(next); saveOverrides(fileKey, next);
  };
  // materials: the model's own list, and the user's picks kept per file
  const mats = useMemo<FileMat[]>(() => (model.format === 'rvt' ? fileMaterials(model.bim) : []), [model]);
  const finishable = model.format === 'rvt' || model.format === 'glb';
  const [choices, setChoices] = useState<MatChoices>(() => loadChoices(fileKey));
  const finRef = useRef<Map<number, ElementFinish>>(new Map());
  const [opCount, setOpCount] = useState(0);
  const [doorsOpen, setDoorsOpen] = useState(false);
  const [opTick, setOpTick] = useState(0);
  const opsKey = `owlcad.ops.${fileKey}`;
  /** every open, half open, flipped or other-handed part is kept with the file */
  const opChanged = () => { setOpTick((n) => n + 1); try { localStorage.setItem(opsKey, JSON.stringify(v.current?.opState() ?? {})); } catch { /* full */ } };
  const [matPick, setMatPick] = useState<{ el: BimElement; role: Role } | null>(null);
  const [walking, setWalking] = useState(false);
  const [sunHour, setSunHour] = useState(14);
  const [picking, setPicking] = useState<{ levels: number[]; i: number } | null>(null);
  const [planning, setPlanning] = useState<{ levels: number[]; i: number; cut: number } | null>(null);
  /** walk: first choose where it starts on the plan of a level */
  const toggleWalk = () => {
    const vw = v.current; if (!vw) return; setPanel(null);
    if (vw.walk.on) { vw.stopWalk(); return; }
    if (vw.walkPick !== null) { vw.cancelPick(); setPicking(null); return; }
    setMeasuring(false); cancelWin(); setSel(null); selRef.current = null; vw.select(null);
    const levels = vw.walkLevels();
    setPicking({ levels, i: 0 });
    vw.startPick(levels[0] ?? 0);
  };
  const togglePlan = () => {
    const vw = v.current; if (!vw) return; setPanel(null);
    if (vw.plan) { vw.stopPlan(); return; }
    cancelWin(); setSel(null); selRef.current = null; vw.select(null);
    const levels = vw.walkLevels();
    setPlanning({ levels, i: 0, cut: 1.2 });
    vw.startPlan(levels[0] ?? 0, 1.2);
  };
  const viewsKey = `owlcad.views3d.${fileKey}`;
  const [poses, setPoses] = useState<{ name: string; pose: any }[]>(() => { try { return JSON.parse(localStorage.getItem(`owlcad.views3d.${fileKey}`) || '[]'); } catch { return []; } });
  const savePose = () => {
    const vw = v.current; if (!vw) return;
    const name = `${t('viewN')} ${poses.length + 1}`;
    const next = [...poses, { name, pose: vw.getPose() }];
    setPoses(next); try { localStorage.setItem(viewsKey, JSON.stringify(next)); } catch { /* full */ }
    toast(`${t('viewSaved')}: ${name}`);
  };
  const dropPose = (i: number) => { const next = poses.filter((_, j) => j !== i); setPoses(next); try { localStorage.setItem(viewsKey, JSON.stringify(next)); } catch { /* full */ } };
  const [miniOn, setMiniOn] = useState(true);
  const finishOf = (e: BimElement, c: MatChoices) => {
    const f = finishFor(e, mats, !!v.current?.hasFileMaterial(e.id));
    // objects whose family colours the reader does not give: part by part, from the model's own materials
    // a generic model whose comments already named a material keeps it (a stair, a fascia)
    if (!f.kind && mats.length && !Object.values(f.roles).some((p) => p && p.source === 'family') && !(e.category === 'Generic Models' && f.roles.body)) {
      const k = furnishKind(e, v.current?.elementSizeM(e.id) ?? null);
      if (k) {
        const parts = partFinishes(k, mats, e);
        if (Object.keys(parts).length) {
          const keep = Object.fromEntries(Object.entries(f.roles).filter(([, p]) => p && p.source === 'file'));
          f.roles = { ...f.roles, ...parts, ...keep };
          f.furnish = k;
        }
      }
    }
    return withChoices(e, f, c);
  };
  const pickMaterial = (el: BimElement, role: Role, m: { name: string; hex: number; opacity: number } | null, scope: MatScope) => {
    const idx = indexRef.current, viewer = v.current;
    if (!idx || !viewer) return;
    const next = { ...choices };
    const key = `${scope === 'el' ? elScope(el) : scope === 'cat' ? catScope(el) : typeScope(el)}#${role}`;
    if (m) next[key] = m; else { delete next[`${elScope(el)}#${role}`]; delete next[`${typeScope(el)}#${role}`]; delete next[`${catScope(el)}#${role}`]; }
    setChoices(next); saveChoices(fileKey, next);
    const ids = scope === 'cat' || !m ? [...idx.elements.values()].filter((x) => x.category === el.category).map((x) => x.id)
      : scope === 'type' ? idx.groups.get(`t|${el.category}|${el.family}|${el.type}`) ?? [el.id] : [el.id];
    for (const id of ids) { const e = idx.elements.get(id); if (!e) continue; const f = finishOf(e, next); finRef.current.set(id, f); viewer.updateFinish(id, f); }
    setMatPick(null);
  };
  const host = useRef<HTMLDivElement>(null);
  const cube = useRef<HTMLDivElement>(null);
  const v = useRef<Viewer3D | null>(null);
  const [panel, setPanel] = useState<Panel>(null);
  const [mode, setMode] = useState<DisplayMode>(settings.bimMode);
  const [index, setIndex] = useState<BimIndex | null>(null);
  const [hidden, setHiddenState] = useState<Set<number>>(new Set());
  const [isolated, setIsolatedState] = useState<Set<number> | null>(null);
  const [measuring, setMeasuring] = useState(false);
  const [winZoom, setWinZoom] = useState(false);
  const [ready, setReady] = useState(false);
  const [sel, setSel] = useState<Sel | null>(null);
  const [roofCut, setRoofCut] = useState(false);
  const [showTip, setShowTip] = useState(() => { try { const n = Number(localStorage.getItem('owlcad.tip3d') ?? '0'); localStorage.setItem('owlcad.tip3d', String(n + 1)); return n < 2; } catch { return false; } });
  useEffect(() => { if (!showTip) return; const id = setTimeout(() => setShowTip(false), 7000); return () => clearTimeout(id); }, []);
  const [labels, setLabels] = useState<{ x: number; y: number; text: string }[]>([]);
  const [clip, setClip] = useState({ x: [0, 1], y: [0, 1], z: [0, 1] } as Record<'x' | 'y' | 'z', [number, number]>);
  const measuringRef = useRef(false);
  measuringRef.current = measuring;
  const indexRef = useRef<BimIndex | null>(null);
  const labelsShown = useRef(false);

  const [addMode, setAddMode] = useState(false);
  const addRef = useRef(false);
  addRef.current = addMode;
  const selRef = useRef<Sel | null>(null);
  const [dockCollapsed, setDockCollapsed] = useState(false);
  const applyHidden = (h: Set<number>) => { setHiddenState(h); v.current?.setHidden(h); };
  const applyIsolated = (s: Set<number> | null) => { setIsolatedState(s); v.current?.setIsolated(s); };

  const selectIds = async (ids: number[], fit = false, open = true) => {
    const viewer = v.current, idx = indexRef.current;
    if (!viewer) return;
    viewer.select(ids);
    if (!ids.length) { setSel(null); selRef.current = null; return; }
    if (fit) viewer.fitIds(ids);
    const el = ids.length === 1 ? idx?.elements.get(ids[0]) : undefined;
    selRef.current = { ids, el };
    setSel({ ids, el });
    if (open) setDockCollapsed(false);
    if (el && model.format === 'ifc') {
      try {
        const r = await ifcProps(el.id);
        setSel((s) => (s && s.ids.length === 1 && s.ids[0] === el.id ? { ...s, ifcAttrs: r.attrs, ifcPsets: r.psets } : s));
      } catch {}
    }
  };

  useEffect(() => {
    const viewer = new Viewer3D(host.current!, { bg: settings.bimBg, colors: settings.bimColors, mode: settings.bimMode, grid: settings.bimGrid, ao: settings.bimAO });
    v.current = viewer;
    (async () => {
      try {
        if (model.glb) await viewer.loadGlb(model.glb);
        else if (model.buckets) viewer.loadIfcBuckets(model.buckets);
        const list = viewer.elementList();
        const idx = model.bim && !model.bim.error && Object.keys(model.bim.els ?? {}).length
          ? indexRvt(model.bim, new Set(list.map((e) => e.id)))
          : indexBasic(list, model.ifcElements);
        // anything the reader drew but the index lacks still gets an entry
        if (idx.elements.size < list.length) {
          const extra = indexBasic(list.filter((e) => !idx.elements.has(e.id)));
          for (const [id, e] of extra.elements) idx.elements.set(id, e);
          for (const [k, ids] of extra.groups) idx.groups.set(k, [...(idx.groups.get(k) ?? []), ...ids]);
        }
        indexRef.current = idx;
        if (finishable) {
          const map = new Map<number, ElementFinish>();
          for (const e of idx.elements.values()) {
            const f = finishOf(e, choices);
            if (f.kind || Object.keys(f.roles).length) map.set(e.id, f);
          }
          finRef.current = map;
          viewer.setFinishes(map);
          try { viewer.setOpState(JSON.parse(localStorage.getItem(`owlcad.ops.${fileKey}`) || '{}')); } catch { /* none kept */ }
          try { viewer.setMoveState(JSON.parse(localStorage.getItem(`owlcad.moves.${fileKey}`) || '{}')); } catch { /* none kept */ }
          setOpCount(viewer.operableIds().length);
        }
        setIndex(idx);
        applyHidden(new Set(idx.groups.get('c|Rooms') ?? []));
        if (viewer.capHeight !== null) {
          const b = viewer.box;
          const hi = (viewer.capHeight - b.min.y) / Math.max(1e-9, b.max.y - b.min.y);
          viewer.setClip('y', 0, hi);
          setClip({ x: [0, 1], y: [0, hi], z: [0, 1] });
          setRoofCut(true);
        }
        setReady(true);
        if (viewer.empty) toast(t('noGeometry'));
        setTimeout(() => {
          try {
            const snap = viewer.snapshot();
            const c = document.createElement('canvas');
            c.width = 320; c.height = 240;
            const sw = snap.width, sh = snap.height;
            const cw = Math.min(sw, sh / 0.75), chh = cw * 0.75;
            c.getContext('2d')!.drawImage(snap, (sw - cw) / 2, (sh - chh) / 2, cw, chh, 0, 0, 320, 240);
            setThumb(fileKey, c.toDataURL('image/jpeg', 0.7));
          } catch {}
        }, 900);
      } catch (e: any) {
        setReady(true);
        toast(`${t('failed')}: ${e?.message ?? e}`);
      }
    })();
    viewer.onFrame = () => {
      if (cube.current) cube.current.style.transform = cubeMatrix(viewer.viewRotation());
      if (viewer.labels.length || labelsShown.current) {
        const ls = viewer.labels.map((l) => { const p = viewer.project(l.pos); return { x: p.x, y: p.y, text: l.text }; }).filter((l) => Number.isFinite(l.x));
        labelsShown.current = ls.length > 0;
        setLabels(ls);
      }
    };
    viewer.onZoomWindowEnd = () => setWinZoom(false);
    viewer.onWalkChange = (on) => setWalking(on);
    viewer.onWalkPick = (on) => { if (!on) setPicking(null); };
    viewer.onPlan = (on) => { if (!on) { setPlanning(null); setMeasuring(false); } };
    viewer.onTap = (hit) => {
      if (measuringRef.current) {
        if (hit) viewer.addMeasurePoint(hit.point);
        return;
      }
      if (addRef.current) {
        // add mode: a tap adds an element or takes it out again; a tap on empty space keeps the set
        if (!hit) return;
        const cur = selRef.current?.ids ?? [];
        const id = hit.eid!;
        selectIds(cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]);
        return;
      }
      selectIds(hit ? [hit.eid!] : []);
    };
    return () => { viewer.destroy(); v.current = null; };
  }, [model]);

  useEffect(() => {
    registerBack(() => {
      if (winZoom) { cancelWin(); return true; }
      if (panel) { setPanel(null); return true; }
      if (v.current?.walk.on) { v.current.stopWalk(); return true; }
      if (selRef.current) { closeProps(); return true; }
      if (measuring) { setMeasuring(false); return true; }
      onBack();
      return true;
    });
    return () => registerBack(null);
  }, [panel, measuring, winZoom, walking]);

  const setDisplay = (m: DisplayMode) => { setMode(m); v.current?.setMode(m); set({ bimMode: m }); };
  const setColors = (c: BimColors) => { v.current?.setColors(c); set({ bimColors: c }); };
  const setBg = (b: BimBg) => { v.current?.setBackground(b); set({ bimBg: b }); };
  const setGround = (on: boolean) => { v.current?.setGrid(on); set({ bimGrid: on }); };
  const updClip = (axis: 'x' | 'y' | 'z', i: 0 | 1, val: number) => {
    const n = { ...clip, [axis]: clip[axis].slice() as [number, number] };
    n[axis][i] = val;
    setClip(n);
    v.current?.setClip(axis, n[axis][0], n[axis][1]);
    if (axis === 'y') setRoofCut(false);
  };
  const resetClip = () => { setClip({ x: [0, 1], y: [0, 1], z: [0, 1] }); v.current?.resetClip(); setRoofCut(false); };
  const toggleRoof = () => {
    const viewer = v.current;
    if (!viewer || viewer.capHeight === null) return;
    if (roofCut) { resetClip(); return; }
    const b = viewer.box;
    const hi = (viewer.capHeight - b.min.y) / Math.max(1e-9, b.max.y - b.min.y);
    viewer.setClip('y', 0, hi);
    setClip({ ...clip, y: [0, hi] });
    setRoofCut(true);
  };
  const startWin = () => {
    const vw = v.current;
    if (!vw) return;
    setMeasuring(false); setPanel(null);
    vw.zoomWindow = !winZoom;
    setWinZoom(!winZoom);
  };
  const cancelWin = () => { if (v.current) v.current.zoomWindow = false; setWinZoom(false); };
  const closeProps = () => { setPanel(null); setSel(null); selRef.current = null; v.current?.select(null); };
  const copySel = async () => {
    const idx = indexRef.current;
    if (!sel || !idx) return;
    const lines = sel.ids.slice(0, 500).map((id) => { const e = idx.elements.get(id); return e ? [catLabel(e.category, lang), e.family, e.type, e.elementId ?? '', e.level ?? ''].join('\t') : String(id); });
    try { await navigator.clipboard.writeText(lines.join('\n')); toast(t('copied')); } catch {}
  };
  const sectionBox = () => { if (!sel) return; const c = v.current?.sectionBoxIds(sel.ids); if (c) { setClip(c); toast(t('sectionBoxOn')); } };

  // ----- visibility by group
  const idsOf = (key: string) => index?.groups.get(key) ?? [];
  const groupState = (ids: number[]) => {
    let shown = 0;
    for (const id of ids) if (!hidden.has(id)) shown++;
    return shown === 0 ? 'off' : shown === ids.length ? 'on' : 'some';
  };
  const toggleIds = (ids: number[]) => {
    const h = new Set(hidden);
    const on = groupState(ids) !== 'off';
    for (const id of ids) on ? h.add(id) : h.delete(id);
    applyHidden(h);
  };
  const isolateIds = (ids: number[]) => {
    const h = new Set(hidden);
    for (const id of ids) h.delete(id);
    applyHidden(h);
    applyIsolated(new Set(ids));
    v.current?.fitIds(ids);
  };
  const showEverything = () => { applyIsolated(null); applyHidden(new Set(idsOf('c|Rooms'))); };
  const somethingHidden = isolated !== null || [...hidden].some((id) => index?.elements.get(id)?.category !== 'Rooms');

  const exportAs = async (f: 'png' | 'pdf' | 'glb') => {
    const viewer = v.current;
    if (!viewer) return;
    setPanel(null);
    const base = model.name.replace(/\.[^.]+$/, '');
    try {
      if (f === 'glb') {
        if (!model.glb) return;
        await saveFile(`${base}.glb`, new Uint8Array(model.glb), 'model/gltf-binary');
      } else {
        const img = withTitleStrip(viewer.snapshot(), model.name, light);
        if (f === 'png') await saveFile(`${base}.png`, await new Promise<Blob>((r) => img.toBlob((b) => r(b!), 'image/png')), 'image/png');
        else await saveFile(`${base}.pdf`, await canvasToPdf(img, 'A3'), 'application/pdf');
      }
      toast(t('saved'));
    } catch (e: any) { toast(`${t('failed')}: ${e?.message ?? e}`); }
  };

  const views: { v: ViewName; label: StrKey }[] = [
    { v: 'iso', label: 'iso' }, { v: 'top', label: 'top' }, { v: 'front', label: 'front' }, { v: 'right', label: 'right' },
    { v: 'back', label: 'backV' }, { v: 'left', label: 'left' }, { v: 'bottom', label: 'bottom' },
  ];
  const clipActive = (['x', 'y', 'z'] as const).some((a) => clip[a][0] > 0.001 || clip[a][1] < 0.999);
  const total = index?.elements.size ?? 0;

  return (
    <div class="viewer bim" data-theme={light ? 'light' : 'dark'}>
      <div class="canvas-host" ref={host} />
      {!ready && <div class="load3d glass"><i class="spinner" /> {t('loading')}</div>}
      <div class="labels3d">
        {labels.map((l) => <span style={{ left: `${l.x}px`, top: `${l.y}px` }} dir="ltr">{l.text}</span>)}
      </div>

      <header class="topbar glass">
        <button class="icon-btn" onClick={onBack} aria-label={t('back')}><Icon name="back" /></button>
        <div class="title">
          <b dir="auto">{model.name}</b>
          <small>{model.format.toUpperCase()} · {total.toLocaleString('en-US')} {t('elements')}{index?.levels.length ? ` · ${index.levels.length} ${t('byLevel')}` : ''}</small>
        </div>
        <button class={`icon-btn ${panel === 'zoom' ? 'on' : ''}`} data-act="zoom" onClick={(e) => { const r = (e.currentTarget as HTMLElement).getBoundingClientRect(); document.documentElement.style.setProperty('--zx', `${r.left + r.width / 2}px`); document.documentElement.style.setProperty('--zy', `${r.bottom + 8}px`); setPanel(panel === 'zoom' ? null : 'zoom'); }} aria-label={t('zoomMenu')}><Icon name="zoom" /></button>
        <button class={`icon-btn ${panel === 'views' ? 'on' : ''}`} data-act="views" onClick={(e) => { const r = (e.currentTarget as HTMLElement).getBoundingClientRect(); document.documentElement.style.setProperty('--zx', `${r.left + r.width / 2}px`); document.documentElement.style.setProperty('--zy', `${r.bottom + 8}px`); setPanel(panel === 'views' ? null : 'views'); }} aria-label={t('views')}><Icon name="views" /></button>
        <button class="icon-btn" data-act="more" onClick={() => setPanel('more')} aria-label={t('more')}><Icon name="more" /></button>
      </header>

      {settings.bimCube && (
        <div class="viewcube" aria-label={t('viewCube')}>
          <div class="vc-cube" ref={cube}>
            {CUBE_FACES.map((f) => (
              <button class={`vc-face vc-${f.v}`} style={{ transform: f.tr }} onClick={() => v.current?.setView(f.v)}>{t(f.label)}</button>
            ))}
          </div>
        </div>
      )}

      {panel === 'zoom' && (
        <Popover onClose={() => setPanel(null)}>
          <div class="zoom-list">
            <button class="pop-item" data-z="ext" onClick={() => { setPanel(null); v.current?.fit(!!sel); }}><Icon name="extents" /> {sel ? t('fitSel') : t('fit3d')}</button>
            <button class={`pop-item ${winZoom ? 'on' : ''}`} data-z="win" onClick={startWin}><Icon name="zoomWin" /> {t('win3d')}</button>
            <button class="pop-item" data-z="home" onClick={() => { setPanel(null); v.current?.setView('iso'); }}><Icon name="home" /> {t('home3d')}</button>
            <button class={`pop-item ${settings.bimGrid ? 'on' : ''}`} data-z="ground" onClick={() => setGround(!settings.bimGrid)}><Icon name="ground" /> {t('ground')}</button>
          </div>
        </Popover>
      )}

      {picking && !walking && (
        <div class="hintbar glass walk-pick" data-act="walk-pick">
          <span class="hint">{t('walkPickHint')}</span>
          {picking.levels.length > 1 && (
            <div class="row gap wrap rot-in">
              {picking.levels.map((y, i) => <button class={`chip ${picking.i === i ? 'on' : ''}`} data-act="walk-level" onClick={() => { setPicking({ ...picking, i }); v.current?.startPick(y); }}>{t('levelN')} {i + 1} <small dir="ltr">{(y - picking.levels[0] >= 0 ? '+' : '') + (y - picking.levels[0]).toFixed(2)}</small></button>)}
            </div>
          )}
          <div class="hint-actions">
            <button class="chip" data-act="walk-here" onClick={() => { const vw = v.current; if (!vw) return; const c = vw.boxCenter(); vw.startWalkAt(c, picking.levels[picking.i]); }}><Icon name="walk" size={16} />{t('walkCenter')}</button>
            <button class="chip" onClick={() => { v.current?.cancelPick(); setPicking(null); }} aria-label={t('close')}><Icon name="close" size={16} /></button>
          </div>
        </div>
      )}
      {walking && (
        <>
          <div class="hintbar glass walk-bar">
            <span class="hint">{t('walkHint')}</span>
            <div class="hint-actions">
              <button class="chip" data-act="walk-repick" onClick={() => { const vw = v.current; if (!vw) return; const levels = vw.walkLevels(); vw.stopWalk(); setPicking({ levels, i: 0 }); vw.startPick(levels[0] ?? 0); }}><Icon name="pin" size={16} />{t('walkRepick')}</button>
              <button class="chip" data-act="save-view" onClick={savePose}><Icon name="views" size={16} />{t('saveView')}</button>
              <button class={`chip ${miniOn ? 'on' : ''}`} data-act="minimap" onClick={() => { const on = !miniOn; setMiniOn(on); if (v.current) { v.current.minimap = on; v.current.requestRender(); } }}><Icon name="grid" size={16} />{t('minimap')}</button>
              <button class="chip" data-act="exit-walk" onClick={() => v.current?.stopWalk()}><Icon name="close" size={16} />{t('exitWalk')}</button>
            </div>
          </div>
          {miniOn && v.current && (() => { const r = v.current.minimapRect(); return (
            <div class="minimap-hit" data-act="minimap-tap" style={{ right: `${r.right}px`, bottom: `${r.bottom}px`, width: `${r.size}px`, height: `${r.size}px` }}
              onPointerUp={(e) => { const b = (e.currentTarget as HTMLElement).getBoundingClientRect(); const vw = v.current; if (!vw) return; vw.teleport(vw.minimapToWorld((e.clientX - b.left) / b.width, (e.clientY - b.top) / b.height)); }} />
          ); })()}
          <Joystick onMove={(x, y) => { if (v.current) v.current.walk.move = { x, y }; }} />
        </>
      )}
      {(measuring || winZoom) && (
        <div class="hintbar glass">
          <span class="hint">{winZoom ? t('win3dHint') : t('tapToMeasure')}</span>
          <div class="hint-actions">
            {measuring && <button class="chip" onClick={() => v.current?.clearMeasure()}><Icon name="trash" size={16} /></button>}
            {measuring && <button class="chip" onClick={() => setMeasuring(false)}><Icon name="close" size={16} /></button>}
            {winZoom && <button class="chip" onClick={cancelWin}><Icon name="close" size={16} /></button>}
          </div>
        </div>
      )}
      {!measuring && !winZoom && panel === null && (showTip || roofCut || somethingHidden) && (
        <div class="float-chips">
          {showTip && <button class="tip-chip glass" onClick={() => setShowTip(false)}>{t('pickHint')} {t('tapTwice')} <Icon name="close" size={14} /></button>}
          {roofCut && <button class="chip glass roof-chip" onClick={toggleRoof}><Icon name="eye" size={16} />{t('showRoof')}</button>}
          {somethingHidden && <button class="chip glass show-all" onClick={showEverything}><Icon name="eye" size={16} />{t('showAllEl')}</button>}
        </div>
      )}

      {planning && !walking && (
        <div class="hintbar glass plan-bar" data-act="plan-bar">
          <span class="hint">{t('planHint')}</span>
          {planning.levels.length > 1 && (
            <div class="row gap wrap rot-in">
              {planning.levels.map((y, i) => <button class={`chip ${planning.i === i ? 'on' : ''}`} data-act="plan-level" onClick={() => { setPlanning({ ...planning, i }); v.current?.startPlan(y, planning.cut); }}>{t('levelN')} {i + 1} <small dir="ltr">{(y - planning.levels[0] >= 0 ? '+' : '') + (y - planning.levels[0]).toFixed(2)}</small></button>)}
            </div>
          )}
          <div class="row gap plan-cuts">
            <span class="muted small">{t('cutAt')} <span dir="ltr">(m)</span></span>
            {[0.9, 1.2, 1.5, 2.1].map((c) => <button class={`chip ${planning.cut === c ? 'on' : ''}`} data-act="plan-cut" onClick={() => { setPlanning({ ...planning, cut: c }); v.current?.setPlanCut(c); }}><span dir="ltr">{c.toFixed(1)}</span></button>)}
          </div>
          <div class="hint-actions">
            <button class={`chip ${measuring ? 'on' : ''}`} data-act="plan-measure" onClick={() => setMeasuring(!measuring)}><Icon name="ruler" size={16} />{t('measure')}</button>
            <button class="chip" data-act="exit-plan" onClick={() => v.current?.stopPlan()}><Icon name="close" size={16} />{t('exitPlan')}</button>
          </div>
        </div>
      )}

      <nav class={`toolbar glass ${walking || planning ? 'hidden' : ''}`}>
        <ToolButton act="plan" icon="plan" label={t('planShort')} active={!!planning} onClick={togglePlan} />
        <ToolButton icon="display" label={t('display')} active={panel === 'display'} onClick={() => setPanel(panel === 'display' ? null : 'display')} />
        <ToolButton icon="section" label={t('section')} active={panel === 'section' || clipActive} onClick={() => setPanel('section')} />
        <ToolButton icon="ruler" label={t('measure')} active={measuring} onClick={() => { cancelWin(); setMeasuring(!measuring); setPanel(null); }} />
        <ToolButton icon="layers" label={t('browserShort')} active={panel === 'browser'} onClick={() => setPanel('browser')} />
        {index && <ToolButton act="schedules" icon="schedule" label={t('schedules')} active={panel === 'schedule'} onClick={() => setPanel('schedule')} />}
        {opCount > 0 && <ToolButton act="doors" icon="door" label={t('doorsShort')} active={doorsOpen} onClick={() => { const vw = v.current; if (!vw) return; const open = !doorsOpen; vw.operableIds().forEach((id) => vw.setOpen(id, open)); setDoorsOpen(open); opChanged(); }} />}
        <ToolButton act="walk" icon="walk" label={t('walk')} active={walking} onClick={toggleWalk} />
      </nav>

      {panel === 'schedule' && index && (
        <ScheduleSheet index={index} ov={ov} lang={lang} t={t} hidden={hidden} name={model.name} toast={toast}
          onSelect={(ids) => { setPanel(null); selectIds(ids, true); }} onClose={() => setPanel(null)} />
      )}

      {panel === 'views' && (
        <Popover onClose={() => setPanel(null)}>
          <div class="pop-grid">
            {views.map((x) => (
              <button class="pop-tile" onClick={() => { v.current?.setView(x.v); setPanel(null); }}><Icon name={x.v === 'iso' ? 'home' : 'cube'} /><span>{t(x.label)}</span></button>
            ))}
          </div>
          <hr />
          <div class="saved-views">
            {poses.map((p, i) => (
              <div class="row gap"><button class="pop-item grow" data-act="pose" onClick={() => { setPanel(null); v.current?.setPose(p.pose); }}><Icon name={p.pose.walk ? 'walk' : 'views'} /> {p.name}</button><button class="icon-btn sm" onClick={() => dropPose(i)} aria-label={t('remove')}><Icon name="trash" size={15} /></button></div>
            ))}
            <button class="pop-item" data-act="save-view" onClick={() => { savePose(); setPanel(null); }}><Icon name="plus" /> {t('saveView')}</button>
          </div>
        </Popover>
      )}

      {panel === 'display' && (
        <Sheet title={t('display')} onClose={() => setPanel(null)}>
          <h4 class="sub">{t('mode3d')}</h4>
          <div class="pop-grid modes3d">
            {MODES.map((x) => (
              <button class={`pop-tile ${mode === x.m ? 'on' : ''}`} data-mode={x.m} onClick={() => setDisplay(x.m)}><Icon name={x.icon} /><span>{t(x.label)}</span></button>
            ))}
          </div>
          {mode === 'realistic' && (
            <div class="field sun-field">
              <span><Icon name="sun" size={16} /> {t('sunTime')} <b dir="ltr">{String(Math.floor(sunHour)).padStart(2, '0')}:{sunHour % 1 ? '30' : '00'}</b></span>
              <input type="range" min="6" max="18" step="0.5" value={sunHour} onInput={(e) => { const h = parseFloat((e.target as HTMLInputElement).value); setSunHour(h); v.current?.setSunHour(h); }} />
            </div>
          )}
          <h4 class="sub">{t('colors3d')}</h4>
          <Segmented value={settings.bimColors} onChange={setColors} options={[{ v: 'auto', label: t('colorsAuto') }, { v: 'clay', label: t('colorsClay') }, { v: 'file', label: t('colorsFile') }]} />
          <h4 class="sub">{t('bg3d')}</h4>
          <Segmented value={settings.bimBg} onChange={setBg} options={[{ v: 'sky', label: t('sky') }, { v: 'light', label: t('light') }, { v: 'dark', label: t('dark') }]} />
          <div class="row gap wrap" style={{ marginTop: '12px' }}>
            <button class={`chip ${settings.bimGrid ? 'on' : ''}`} onClick={() => setGround(!settings.bimGrid)}><Icon name="ground" size={16} />{t('ground')}</button>
            <button class={`chip ${settings.bimAO ? 'on' : ''}`} data-act="ao" onClick={() => { const on = !settings.bimAO; v.current?.setAO(on); set({ bimAO: on }); }}><Icon name="sun" size={16} />{t('softShadows')}</button>
            <button class={`chip ${settings.bimCube ? 'on' : ''}`} onClick={() => set({ bimCube: !settings.bimCube })}><Icon name="cube" size={16} />{t('viewCube')}</button>
            {v.current?.capHeight != null && <button class={`chip ${roofCut ? 'on' : ''}`} onClick={toggleRoof}><Icon name="section" size={16} />{t('cutRoof')}</button>}
          </div>
          {opCount > 0 && (
            <>
              <h4 class="sub">{t('operation')} <small class="muted">{opCount} {t('operableN')}</small></h4>
              <div class="row gap wrap">
                <button class="chip" data-act="open-all" onClick={() => { const vw = v.current; if (!vw) return; vw.operableIds().forEach((id) => vw.setOpen(id, true)); opChanged(); }}><Icon name="door" size={16} />{t('openAll')}</button>
                <button class="chip" data-act="close-all" onClick={() => { const vw = v.current; if (!vw) return; vw.operableIds().forEach((id) => vw.setOpen(id, false)); opChanged(); }}><Icon name="close" size={16} />{t('closeAll')}</button>
              </div>
            </>
          )}
        </Sheet>
      )}

      {panel === 'section' && (
        <Sheet title={t('section')} onClose={() => setPanel(null)}>
          {(['x', 'y', 'z'] as const).map((a) => (
            <div class="field">
              <span dir="ltr">{a === 'y' ? 'Z (↑)' : a.toUpperCase()}</span>
              <div class="dual">
                <input type="range" min="0" max="1" step="0.005" value={clip[a][0]} onInput={(e) => updClip(a, 0, parseFloat((e.target as HTMLInputElement).value))} />
                <input type="range" min="0" max="1" step="0.005" value={clip[a][1]} onInput={(e) => updClip(a, 1, parseFloat((e.target as HTMLInputElement).value))} />
              </div>
            </div>
          ))}
          <button class="btn ghost" onClick={resetClip}>{t('resetSection')}</button>
        </Sheet>
      )}

      {panel === 'browser' && index && (
        <ModelBrowser index={index} lang={lang} t={t} hidden={hidden} groupState={groupState}
          onToggle={toggleIds} onIsolate={(ids) => { isolateIds(ids); setPanel(null); }} onPick={(id) => selectIds([id], true)}
          onAll={(on) => applyHidden(on ? new Set() : new Set(index.elements.keys()))} onClose={() => setPanel(null)} />
      )}

      {sel && !measuring && !winZoom && panel === null && (
        <SelBar3D t={t} count={sel.ids.length} add={addMode} setAdd={setAddMode} propsOpen={settings.propsOpen}
          typeCount={sel.el && index ? (index.groups.get(`t|${sel.el.category}|${sel.el.family}|${sel.el.type}`)?.length ?? 1) : 1}
          onAction={(a) => {
            const ids = sel.ids;
            if (a === 'props') { set({ propsOpen: !settings.propsOpen }); setDockCollapsed(false); }
            else if (a === 'fit') v.current?.fitIds(ids);
            else if (a === 'isolate') isolateIds(ids);
            else if (a === 'hide') { const h = new Set(hidden); ids.forEach((id) => h.add(id)); applyHidden(h); closeProps(); }
            else if (a === 'type' && sel.el && index) selectIds(index.groups.get(`t|${sel.el.category}|${sel.el.family}|${sel.el.type}`) ?? ids, false);
            else if (a === 'section') sectionBox();
            else if (a === 'copy') copySel();
            else closeProps();
          }} />
      )}

      {settings.propsOpen && sel && !measuring && (
        <PropsSheet key={sel.el?.id ?? -1} fin={sel.el ? finRef.current.get(sel.el.id) : undefined} opTick={opTick}
          onOperate={(ids, open) => { const vw = v.current; if (!vw) return; ids.forEach((id) => vw.setOpen(id, open)); opChanged(); }}
          onFlip={(id) => { v.current?.flipSwing(id); opChanged(); }}
          onMove={(id, d) => { const vw = v.current; if (!vw) return; vw.moveElement(id, d); try { localStorage.setItem(`owlcad.moves.${fileKey}`, JSON.stringify(vw.moveState())); } catch { /* full */ } setOpTick((n) => n + 1); }}
          onPart={(id, i, a) => { const vw = v.current; if (!vw) return; if (a.open !== undefined) vw.setPartOpen(id, i, a.open, !a.now); if (a.flip) vw.flipPart(id, i); if (a.hand) vw.handPart(id, i); opChanged(); }}
          onPickMat={(el, role) => setMatPick({ el, role })}
          collapsed={dockCollapsed} setCollapsed={setDockCollapsed} onHideDock={() => set({ propsOpen: false })} sel={sel} index={index} lang={lang} t={t} viewer={v.current} format={model.format} toast={toast} onClose={closeProps} ov={ov} onParam={setParam}
          onFit={() => v.current?.fitIds(sel.ids)}
          onIsolate={(ids) => { isolateIds(ids); }}
          onHide={(ids) => { const h = new Set(hidden); ids.forEach((id) => h.add(id)); applyHidden(h); closeProps(); }}
          onSelect={(ids) => selectIds(ids, false)}
          onPick={(id) => selectIds([id], true)} />
      )}

      {matPick && (
        <MatPicker t={t} el={matPick.el} role={matPick.role} mats={mats} current={finRef.current.get(matPick.el.id)?.roles[matPick.role]}
          onPick={(m, scope) => pickMaterial(matPick.el, matPick.role, m, scope)} onClose={() => setMatPick(null)} />
      )}

      {panel === 'more' && (
        <Sheet title={t('more')} onClose={() => setPanel(null)}>
          <div class="menu">
            <button onClick={() => exportAs('png')}><Icon name="image" /> {t('exportPng')}</button>
            <button onClick={() => exportAs('pdf')}><Icon name="pdf" /> {t('exportPdf')}</button>
            {model.glb && <button onClick={() => exportAs('glb')}><Icon name="cube" /> GLB</button>}
            {index && <button onClick={() => setPanel('schedule')}><Icon name="schedule" /> {t('schedules')}</button>}
            <button onClick={() => setPanel('info')}><Icon name="info" /> {t('info')}</button>
          </div>
        </Sheet>
      )}

      {panel === 'info' && (
        <Sheet title={t('info')} onClose={() => setPanel(null)}>
          <dl class="props">
            <dt>{t('file')}</dt><dd dir="auto">{model.name}</dd>
            {index?.project && <><dt>Project</dt><dd dir="auto">{index.project}</dd></>}
            {Object.entries(model.meta).filter(([, x]) => x !== undefined && x !== null && x !== '').map(([k, x]) => <><dt dir="ltr">{k}</dt><dd dir="auto">{String(x)}</dd></>)}
            {index && index.levels.length > 0 && <><dt>{t('byLevel')}</dt><dd dir="auto">{index.levels.join(' · ')}</dd></>}
            {model.warnings.length > 0 && <><dt>!</dt><dd><small>{model.warnings.slice(0, 6).join(' · ')}</small></dd></>}
          </dl>
        </Sheet>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ model browser
function ModelBrowser({ index, lang, t, hidden, groupState, onToggle, onIsolate, onPick, onAll, onClose }: {
  index: BimIndex; lang: Lang; t: (k: StrKey) => string; hidden: Set<number>; groupState: (ids: number[]) => string;
  onToggle: (ids: number[]) => void; onIsolate: (ids: number[]) => void; onPick: (id: number) => void; onAll: (on: boolean) => void; onClose: () => void;
}) {
  const [tab, setTab] = useState<'cat' | 'level'>('cat');
  const [q, setQ] = useState('');
  const [open, setOpen] = useState<Set<string>>(new Set());
  const ql = q.trim().toLowerCase();
  const match = (e: BimElement) => !ql || `${e.name} ${e.family} ${e.type} ${e.category} ${catLabel(e.category, lang)} ${e.elementId ?? ''}`.toLowerCase().includes(ql);
  const tree = useMemo(() => buildTree(index, lang, ql ? match : undefined), [index, lang, ql]);
  const idsFor = (key: string) => (ql ? (index.groups.get(key) ?? []).filter((id) => match(index.elements.get(id)!)) : index.groups.get(key) ?? []);
  const flip = (k: string) => { const n = new Set(open); n.has(k) ? n.delete(k) : n.add(k); setOpen(n); };
  const levelIds = (i: number) => [...index.elements.values()].filter((e) => e.levelIndex === i).map((e) => e.id);
  const eye = (ids: number[]) => {
    const st = groupState(ids);
    return <button class={`eye-btn ${st}`} onClick={(e) => { e.stopPropagation(); onToggle(ids); }} aria-label="eye"><Icon name={st === 'off' ? 'eyeOff' : 'eye'} size={18} /></button>;
  };
  const iso = (ids: number[]) => <button class="iso-btn" onClick={(e) => { e.stopPropagation(); onIsolate(ids); }} title={t('isolateL')}><Icon name="selbox" size={17} /></button>;
  const row = (n: TreeNode, depth: number): any => {
    const ids = idsFor(n.key);
    const isOpen = open.has(n.key) || (!!ql && depth < 2);
    const isType = n.key.startsWith('t|');
    return (
      <li class={`tree-li d${depth} ${groupState(ids) === 'off' ? 'off' : ''}`}>
        <div class="tree-row" onClick={() => flip(n.key)}>
          <i class={`chev ${isOpen ? 'open' : ''}`}><Icon name="down" size={14} /></i>
          <span dir="auto">{n.label}</span>
          <small>{n.count.toLocaleString('en-US')}</small>
          {iso(ids)}
          {eye(ids)}
        </div>
        {isOpen && n.children && <ul>{n.children.map((c) => row(c, depth + 1))}</ul>}
        {isOpen && isType && (
          <ul>
            {ids.slice(0, 150).map((id) => {
              const e = index.elements.get(id)!;
              return (
                <li class={`tree-li d3 ${hidden.has(id) ? 'off' : ''}`}>
                  <div class="tree-row inst" onClick={() => onPick(id)}>
                    <i class="dot" />
                    <span dir="auto">{e.elementId ? `${e.type} · ${e.elementId}` : e.name}</span>
                    {e.level && <small dir="auto">{e.level}</small>}
                    {eye([id])}
                  </div>
                </li>
              );
            })}
            {ids.length > 150 && <li class="tree-more">{t('moreInst')} {ids.length - 150}</li>}
          </ul>
        )}
      </li>
    );
  };
  return (
    <Sheet title={`${t('browser')} · ${index.elements.size}`} onClose={onClose} side="end">
      <div class="segmented browser-tabs">
        <button class={tab === 'cat' ? 'on' : ''} onClick={() => setTab('cat')}>{t('byCategory')}</button>
        <button class={tab === 'level' ? 'on' : ''} onClick={() => setTab('level')}>{t('byLevel')}</button>
      </div>
      {tab === 'cat' && (
        <>
          <input class="search-in" type="search" placeholder={t('searchEl')} value={q} onInput={(e) => setQ((e.target as HTMLInputElement).value)} dir="auto" />
          <div class="row gap">
            <button class="chip" onClick={() => onAll(true)}><Icon name="eye" size={16} />{t('allOn')}</button>
            <button class="chip" onClick={() => onAll(false)}><Icon name="eyeOff" size={16} />{t('allOff')}</button>
          </div>
          <ul class="tree">{tree.map((n) => row(n, 0))}</ul>
        </>
      )}
      {tab === 'level' && (
        index.levels.length === 0 ? <p class="muted">{t('noLevels')}</p> : (
          <ul class="tree">
            {index.levels.map((name, i) => {
              const ids = levelIds(i);
              return (
                <li class={`tree-li d0 ${groupState(ids) === 'off' ? 'off' : ''}`}>
                  <div class="tree-row">
                    <i class="dot lvl" />
                    <span dir="auto">{name}</span>
                    <small>{ids.length}</small>
                    {ids.length > 0 && iso(ids)}
                    {ids.length > 0 && eye(ids)}
                  </div>
                </li>
              );
            })}
          </ul>
        )
      )}
    </Sheet>
  );
}

// ------------------------------------------------------------------ properties
function PropsSheet({ sel, index, lang, t, viewer, format, toast, onClose, onFit, onIsolate, onHide, onSelect, onPick, collapsed, setCollapsed, onHideDock, ov, onParam, fin, opTick, onOperate, onFlip, onPart, onMove, onPickMat }: {
  fin?: ElementFinish; opTick: number; onOperate: (ids: number[], open: boolean) => void; onFlip: (id: number) => void;
  onPart: (id: number, i: number, a: { open?: number; now?: boolean; flip?: boolean; hand?: boolean }) => void; onMove: (id: number, d: [number, number, number]) => void; onPickMat: (el: BimElement, role: Role) => void;
  ov: ParamOverrides; onParam: (id: number, name: string, value: string | null) => void;
  collapsed: boolean; setCollapsed: (c: boolean) => void; onHideDock: () => void;
  sel: Sel; index: BimIndex | null; lang: Lang; t: (k: StrKey) => string; viewer: Viewer3D | null; format: string; toast: (s: string) => void;
  onClose: () => void; onFit: () => void; onIsolate: (ids: number[]) => void; onHide: (ids: number[]) => void; onSelect: (ids: number[]) => void; onPick: (id: number) => void;
}) {
  const el = sel.el;
  const [editP, setEditP] = useState<string | null>(null);
  const [editV, setEditV] = useState('');
  const [newName, setNewName] = useState('');
  const [newVal, setNewVal] = useState('');
  if (!el) {
    // several elements (a whole type)
    const first = index?.elements.get(sel.ids[0]);
    return (
      <Dock t={t} title={`${sel.ids.length} ${t('selectedN')}`} collapsed={collapsed} setCollapsed={setCollapsed} onClose={onHideDock}>
        {first && <p class="muted" dir="auto">{catLabel(first.category, lang)} · {first.family} · {first.type}</p>}
        <div class="row gap wrap el-actions">
          <button class="chip" onClick={onFit}><Icon name="extents" size={16} />{t('fitSel')}</button>
          <button class="chip" onClick={() => onIsolate(sel.ids)}><Icon name="selbox" size={16} />{t('isolateL')}</button>
          <button class="chip" onClick={() => onHide(sel.ids)}><Icon name="eyeOff" size={16} />{t('hideType')}</button>
        </div>
      </Dock>
    );
  }
  const typeIds = index?.groups.get(`t|${el.category}|${el.family}|${el.type}`) ?? [el.id];
  const size = viewer?.elementSize(el.id);
  const hostEl = el.host !== undefined ? index?.elements.get(el.host) : undefined;
  const mat = viewer?.elementMaterial(el.id);
  const identity: [string, string][] = [
    [t('category'), catLabel(el.category, lang)], [t('family'), el.family], [t('typeName'), el.type],
  ];
  if (el.elementId) identity.push([t('elementId'), el.elementId]);
  if (el.typeId) identity.push([t('typeId'), el.typeId]);
  if (el.level) identity.push([t('levelL'), el.level]);
  if (el.mark) identity.push([t('markL'), el.mark]);
  identity.push([t('ifcClass'), el.ifc]);
  const groups: PropGroup[] = [...el.groups];
  if (size && !groups.some((g) => g.name === 'Dimensions')) {
    groups.unshift({ name: 'Dimensions', props: [
      { name: 'Width', kind: 'len', value: size.x * 1000 }, { name: 'Depth', kind: 'len', value: size.z * 1000 }, { name: 'Height', kind: 'len', value: size.y * 1000 },
    ] });
  }
  if (mat && !groups.some((g) => g.name === 'Materials')) groups.push({ name: 'Materials', props: [{ name: 'Material', kind: 'text', value: mat }] });
  const copy = async () => {
    const lines = [el.name, ...identity.map(([k, val]) => `${k}: ${val}`)];
    for (const g of groups) { lines.push('', groupLabel(g.name, lang)); for (const p of g.props) lines.push(`${propLabel(p.name, lang)}: ${propValue(p, lang)}`); }
    try { await navigator.clipboard.writeText(lines.join('\n')); toast(t('copied')); } catch {}
  };
  return (
    <Dock t={t} title={el.type || el.name} collapsed={collapsed} setCollapsed={setCollapsed} onClose={onHideDock}>

      <h4 class="sub">{t('identity')}</h4>
      <dl class="props">
        {identity.map(([k, val]) => <><dt>{k}</dt><dd dir="auto">{val}</dd></>)}
        {hostEl && <><dt>{t('hostL')}</dt><dd><button class="linkish" onClick={() => onPick(hostEl.id)} dir="auto">{hostEl.type} · {hostEl.elementId}</button></dd></>}
      </dl>
      {viewer?.canOperate(el.id) && (
        <>
          <h4 class="sub">{t('operation')}</h4>
          <div class="row gap wrap op-row" data-op={opTick}>
            <button class="chip on" data-act="operate" onClick={() => onOperate([el.id], !viewer.isOpen(el.id))}><Icon name="door" size={16} />{viewer.isOpen(el.id) ? t('closeIt') : t('openIt')}</button>
            <button class="chip" onClick={() => onFlip(el.id)}><Icon name="undo" size={16} />{t('flipSwing')}</button>
            {typeIds.length > 1 && <button class="chip" onClick={() => onOperate(typeIds, !viewer.isOpen(el.id))}><Icon name="door" size={16} />{t('openType')} ({typeIds.length})</button>}
          </div>
          <OpParts t={t} parts={viewer.opParts(el.id)} tick={opTick} onPart={(i, a) => onPart(el.id, i, a)} />
        </>
      )}
      {!viewer?.canOperate(el.id) && fin?.fileOpen === true && fin.kind && <p class="muted small">{t('openInFile')}</p>}
      {viewer && format === 'rvt' && <MoveBox t={t} d={viewer.elementOffset(el.id)} tick={opTick} onMove={(d) => onMove(el.id, d)} />}
      {fin && format === 'rvt' && (
        <>
          <h4 class="sub">{t('matTitle')}</h4>
          <ul class="mat-roles">
            {matRoles(fin, viewer?.partRoles(el.id)).map((r) => {
              const f = fin.roles[r];
              return (
                <li><button class="mat-role" data-role={r} onClick={() => onPickMat(el, r)}>
                  <i class="sw" style={{ background: f ? `#${f.hex.toString(16).padStart(6, '0')}` : 'transparent', opacity: f ? Math.max(0.35, f.opacity) : 1 }} />
                  <span class="mr-name"><b>{t(ROLE_KEY[r])}</b><small dir="auto">{f?.name ?? t('srcNone')}</small></span>
                  <small class={`src ${f?.source ?? 'none'}`}>{t(SRC_KEY[f?.source ?? 'none'])}</small>
                </button></li>
              );
            })}
          </ul>
        </>
      )}
      {groups.map((g) => {
        const body = (
          <dl class="props">
            {g.props.map((p) => {
              const k = ovKey(el.id, p.name), own = ov[k];
              if (editP === p.name) return <><dt dir="auto">{propLabel(p.name, lang)}</dt><dd class="param-edit"><input class="search" dir="auto" value={editV} autoFocus onInput={(e) => setEditV((e.target as HTMLInputElement).value)} onKeyDown={(e) => { if (e.key === 'Enter') { onParam(el.id, p.name, editV); setEditP(null); } if (e.key === 'Escape') setEditP(null); }} /><button class="icon-btn sm" onClick={() => { onParam(el.id, p.name, editV); setEditP(null); }} aria-label={t('apply')}><Icon name="check" size={16} /></button>{own !== undefined && <button class="icon-btn sm" onClick={() => { onParam(el.id, p.name, null); setEditP(null); }} aria-label={t('paramReset')}><Icon name="undo" size={16} /></button>}</dd></>;
              return <><dt dir="auto">{propLabel(p.name, lang)}</dt><dd dir="auto" class={own !== undefined ? 'param-ov editable' : 'editable'} onClick={() => { setEditP(p.name); setEditV(own ?? String(p.value)); }}>{own ?? propValue(p, lang)}</dd></>;
            })}
          </dl>
        );
        const main = g.name === 'Dimensions' || g.name === 'Materials';
        return main ? <><h4 class="sub">{groupLabel(g.name, lang)}</h4>{body}</> : (
          <details class="pset" open={!g.advanced && g.props.length <= 6}><summary dir="auto">{groupLabel(g.name, lang)} <small>{g.props.length}</small></summary>{body}</details>
        );
      })}
      {(() => {
        const names = Object.keys(ov).filter((k) => k.startsWith(`${el.id}\u0001`)).map((k) => k.split('\u0001')[1]).filter((n) => !groups.some((g) => g.props.some((p) => p.name === n)));
        return (
          <details class="pset" open={names.length > 0}><summary>{t('myParams')} <small>{names.length}</small></summary>
            <dl class="props">
              {names.map((n) => <><dt dir="auto">{n}</dt><dd dir="auto" class="param-ov">{ov[ovKey(el.id, n)]} <button class="icon-btn sm" onClick={() => onParam(el.id, n, null)} aria-label={t('delete')}><Icon name="trash" size={14} /></button></dd></>)}
            </dl>
            <div class="row gap wrap">
              <input class="search" dir="auto" placeholder={t('paramName')} value={newName} onInput={(e) => setNewName((e.target as HTMLInputElement).value)} />
              <input class="search" dir="auto" placeholder={t('paramValue')} value={newVal} onInput={(e) => setNewVal((e.target as HTMLInputElement).value)} />
              <button class="chip on" disabled={!newName.trim()} onClick={() => { onParam(el.id, newName.trim(), newVal); setNewName(''); setNewVal(''); }}><Icon name="plus" size={16} />{t('paramAdd')}</button>
            </div>
            <p class="muted small">{t('paramNote')}</p>
          </details>
        );
      })()}
      {format === 'ifc' && sel.ifcAttrs && (
        <details class="pset"><summary>IFC</summary>
          <dl class="props">{Object.entries(sel.ifcAttrs).slice(0, 40).map(([k, val]) => <><dt dir="ltr">{k}</dt><dd dir="auto">{val}</dd></>)}</dl>
        </details>
      )}
      {sel.ifcPsets && Object.entries(sel.ifcPsets).map(([name, rec]) => (
        <details class="pset" open={Object.keys(rec).length <= 6}><summary dir="auto">{name} <small>{Object.keys(rec).length}</small></summary>
          <dl class="props">{Object.entries(rec).map(([k, val]) => <><dt dir="auto">{k}</dt><dd dir="auto">{val}</dd></>)}</dl>
        </details>
      ))}
    </Dock>
  );
}

const ROLE_KEY: Record<Role, StrKey> = { body: 'roleBody', frame: 'roleFrame', panel: 'rolePanel', glass: 'roleGlass', shutter: 'roleShutter', hardware: 'roleHardware', fabric: 'roleFabric', top: 'roleTop', front: 'roleFront' };
const SRC_KEY: Record<string, StrKey> = { family: 'srcFamily', suggested: 'srcSuggested', user: 'srcUser', file: 'srcFile', none: 'srcNone' };
/** the parts an element shows: its split geometry's roles, else what its family names, else its body */
function matRoles(fin: ElementFinish, parts: Role[] | null | undefined): Role[] {
  if (parts?.length) return [...new Set(parts)];
  const r = Object.keys(fin.roles) as Role[];
  return r.length ? r : ['body'];
}

/** moves one element by typed distances (mm) along the model's axes; kept with the file and reset in one tap */
function MoveBox({ t, d, tick, onMove }: { t: (k: StrKey) => string; d: [number, number, number]; tick: number; onMove: (d: [number, number, number]) => void }) {
  const [open, setOpen] = useState(d.some((x) => x !== 0));
  const mm = d.map((x) => Math.round(x * 1000));
  const setAx = (a: number, v: number) => { const n = [...d] as [number, number, number]; n[a] = v / 1000; onMove(n); };
  return (
    <div class="move-box" data-tick={tick}>
      <button class="sub-toggle" data-act="move-el" onClick={() => setOpen(!open)}><Icon name="move" size={16} /><span>{t('moveEl')}</span>{d.some((x) => x !== 0) && <small class="muted" dir="ltr">{mm.join(', ')} mm</small>}</button>
      {open && (
        <div class="move-grid">
          {(['X', 'Y', 'Z'] as const).map((ax, a) => (
            <label class="move-ax"><b dir="ltr">{ax}</b>
              <button class="icon-btn sm" aria-label={`${ax} -`} onClick={() => setAx(a, mm[a] - 50)}><Icon name="minus" size={14} /></button>
              <input type="number" inputMode="decimal" step="10" value={mm[a]} dir="ltr" onChange={(e) => setAx(a, Number((e.target as HTMLInputElement).value) || 0)} />
              <button class="icon-btn sm" aria-label={`${ax} +`} onClick={() => setAx(a, mm[a] + 50)}><Icon name="plus" size={14} /></button>
            </label>
          ))}
          <p class="muted small">{t('moveHint')}</p>
          {d.some((x) => x !== 0) && <button class="chip" onClick={() => onMove([0, 0, 0])}><Icon name="undo" size={16} />{t('moveBack')}</button>}
        </div>
      )}
    </div>
  );
}

const PART_KEY = { leaf: 'partLeaf', sash: 'partSash', shutter: 'partShutter', curtain: 'partCurtain', front: 'partFront', drawer: 'partDrawer' } as const;

/** each moving part on its own: how far open, which way, and from which edge it hangs */
function OpParts({ t, parts, tick, onPart }: {
  t: (k: StrKey) => string; tick: number; parts: ReturnType<Viewer3D['opParts']>;
  onPart: (i: number, a: { open?: number; now?: boolean; flip?: boolean; hand?: boolean }) => void;
}) {
  if (!parts.length) return null;
  const count = (l: string) => parts.filter((p) => p.label === l).length;
  const seen: Record<string, number> = {};
  return (
    <ul class="op-parts" data-tick={tick}>
      {parts.map((p, i) => {
        seen[p.label] = (seen[p.label] ?? 0) + 1;
        const name = `${t(PART_KEY[p.label])}${count(p.label) > 1 ? ` ${seen[p.label]}` : ''}`;
        return (
          <li class="op-part" data-part={i}>
            <span class="op-name">{name}<small class="muted">{Math.round(p.open * 100)}%</small></span>
            <input type="range" min="0" max="100" step="5" value={Math.round(p.open * 100)} aria-label={name}
              onInput={(e) => onPart(i, { open: Number((e.target as HTMLInputElement).value) / 100, now: true })} />
            <button class={`chip sm ${p.open > 0.5 ? 'on' : ''}`} data-act="part-toggle" onClick={() => onPart(i, { open: p.open > 0.5 ? 0 : 1 })}>{p.open > 0.5 ? t('closeIt') : t('openIt')}</button>
            {p.dir && <button class={`icon-btn sm ${p.flipped ? 'on' : ''}`} data-act="part-flip" title={t(p.kind === 'slide' ? 'slideOther' : 'swingOther')} aria-label={t(p.kind === 'slide' ? 'slideOther' : 'swingOther')} onClick={() => onPart(i, { flip: true })}><Icon name="undo" size={16} /></button>}
            {p.hinge && <button class={`icon-btn sm ${p.otherHand ? 'on' : ''}`} data-act="part-hand" title={t('otherHand')} aria-label={t('otherHand')} onClick={() => onPart(i, { hand: true })}><Icon name="swap" size={16} /></button>}
          </li>
        );
      })}
    </ul>
  );
}

/** where a picked material applies: this element, every element of its type, or its whole category */
type MatScope = 'el' | 'type' | 'cat';

function MatPicker({ t, el, role, mats, current, onPick, onClose }: {
  t: (k: StrKey) => string; el: BimElement; role: Role; mats: FileMat[]; current?: { name: string; hex: number; source: string };
  onPick: (m: { name: string; hex: number; opacity: number } | null, scope: MatScope) => void; onClose: () => void;
}) {
  const [scope, setScope] = useState<MatScope>('type');
  const [q, setQ] = useState('');
  const [custom, setCustom] = useState('#c8b49a');
  const ql = q.trim().toLowerCase();
  const list = mats.filter((m) => !ql || m.name.toLowerCase().includes(ql));
  return (
    <Sheet title={`${t('pickMat')} · ${t(ROLE_KEY[role])}`} onClose={onClose}>
      <p class="muted small" dir="auto">{el.family} · {el.type}</p>
      <Segmented value={scope} onChange={setScope} options={[{ v: 'el', label: t('applyEl') }, { v: 'type', label: t('applyType') }, { v: 'cat', label: t('applyCat') }]} />
      <input class="search-in" type="search" placeholder={t('fileMats')} value={q} onInput={(e) => setQ((e.target as HTMLInputElement).value)} dir="auto" />
      <ul class="mat-list">
        {list.map((m) => (
          <li><button class={`mat-item ${current?.name === m.name ? 'on' : ''}`} onClick={() => onPick(m, scope)}>
            <i class="sw" style={{ background: `#${m.hex.toString(16).padStart(6, '0')}`, opacity: Math.max(0.35, m.opacity) }} />
            <span dir="auto">{m.name}</span>
          </button></li>
        ))}
      </ul>
      <div class="row gap wrap" style={{ marginTop: '10px' }}>
        <label class="chip"><input type="color" value={custom} onInput={(e) => setCustom((e.target as HTMLInputElement).value)} />{t('customColor')}</label>
        <button class="chip on" onClick={() => onPick({ name: custom.toUpperCase(), hex: parseInt(custom.slice(1), 16), opacity: role === 'glass' ? 0.35 : 1 }, scope)}><Icon name="check" size={16} />{t('apply')}</button>
        {current?.source === 'user' && <button class="chip" onClick={() => onPick(null, scope)}><Icon name="undo" size={16} />{t('resetMat')}</button>}
      </div>
    </Sheet>
  );
}

/** a thumb stick for walking: up is forward */
function Joystick({ onMove }: { onMove: (x: number, y: number) => void }) {
  const [k, setK] = useState<{ x: number; y: number } | null>(null);
  const base = useRef<HTMLDivElement>(null);
  const upd = (e: PointerEvent) => {
    const r = base.current!.getBoundingClientRect();
    const R = r.width / 2;
    let x = (e.clientX - (r.left + R)) / R, y = (e.clientY - (r.top + R)) / R;
    const l = Math.hypot(x, y); if (l > 1) { x /= l; y /= l; }
    setK({ x, y }); onMove(x, -y);
  };
  const end = () => { setK(null); onMove(0, 0); };
  return (
    <div class="joystick glass" ref={base} onPointerDown={(e) => { (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); upd(e as any); }}
      onPointerMove={(e) => { if (k) upd(e as any); }} onPointerUp={end} onPointerCancel={end}>
      <i style={{ transform: `translate(${(k?.x ?? 0) * 34}px, ${(k?.y ?? 0) * 34}px)` }} />
    </div>
  );
}
