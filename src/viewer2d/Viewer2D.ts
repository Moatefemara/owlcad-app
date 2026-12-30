import type { CadScene, CadLayout, CadXref } from '../engine/cad/types';
import { Camera2D } from './Camera';
import { Renderer2D, type RenderStyle, type SceneGpu, type ColorModeCode } from './Renderer2D';
import { TextLayer } from './TextLayer';
import { SnapIndex, type SnapHit, type SnapKind } from './SnapIndex';
import { Formatter, fmtNum, polyArea, polyPerimeter, angleDeg, METERS, unitLabel, type P } from './format';
import { contentExtents } from './fitExtents';
import { segmentStyles, type StyleResult } from '../engine/cad/styles';
import { bgColor, isLightRgb, hexToRgb, type AppSettings } from '../settings';

export type Tool =
  | 'select' | 'zoomwin' | 'selbox' | 'lasso' | 'xmove' | 'xcopy' | 'xrotate' | 'xmirror' | 'xscale'
  | 'dline' | 'dpline' | 'dcircle' | 'darc' | 'drect' | 'dtext' | 'dleader' | 'trim' | 'offset' | 'fillet' | 'areatap'
  | 'dist' | 'chain' | 'area' | 'angle' | 'coord' | 'radius' | 'calib'
  | 'dimlin' | 'dimali' | 'dimang' | 'dimrad' | 'dimdia' | 'dimcont' | 'dimbase' | 'dimmove' | 'dimtext'
  | 'pen' | 'hl' | 'line' | 'arrow' | 'rect' | 'ellipse' | 'cloud' | 'note';
/** move / copy / rotate the selected objects: base point, then target point */
export const XFORM_TOOLS: Tool[] = ['xmove', 'xcopy', 'xrotate', 'xmirror', 'xscale'];
/** drawing new objects into the drawing */
export const DRAW_TOOLS: Tool[] = ['dline', 'dpline', 'dcircle', 'darc', 'drect', 'dtext', 'dleader'];
/** editing tools that pick objects one at a time (TRIM, OFFSET, FILLET) */
export const PICK_TOOLS: Tool[] = ['trim', 'offset', 'fillet'];
export type DrawKind = 'line' | 'pline' | 'circle' | 'arc' | 'rect' | 'text' | 'leader';
export const DIM_TOOLS: Tool[] = ['dimlin', 'dimali', 'dimcont', 'dimbase', 'dimang', 'dimrad', 'dimdia'];
/** one-tap edits of an existing dimension */
export const DIM_EDIT_TOOLS: Tool[] = ['dimmove', 'dimtext'];
export const MEASURE_TOOLS: Tool[] = ['dist', 'chain', 'area', 'angle', 'coord', 'radius', 'calib', ...DIM_TOOLS, ...DIM_EDIT_TOOLS];
export const PRECISE_TOOLS: Tool[] = ['dline', 'dpline', 'dcircle', 'darc', 'drect', 'dtext', 'dleader', 'dist', 'chain', 'area', 'angle', 'coord', 'radius', 'calib', 'dimlin', 'dimali', 'dimcont', 'dimbase', 'dimang', 'dimrad', 'dimdia', 'xmove', 'xcopy', 'xrotate', 'xmirror', 'xscale', 'note'];
export const MARKUP_TOOLS: Tool[] = ['pen', 'hl', 'line', 'arrow', 'rect', 'ellipse', 'cloud', 'note'];
const DRAG_MARKUPS: Tool[] = ['line', 'arrow', 'rect', 'ellipse', 'cloud'];

export type { P };
export type MeasureKind = 'dist' | 'chain' | 'area' | 'angle' | 'coord' | 'radius' | 'dimlin' | 'dimali' | 'dimang' | 'dimrad';
export interface Measurement {
  id: number; kind: MeasureKind; pts: P[]; r?: number; arc?: boolean;
  /** dimension text: empty for the measured value, '<>' stands for it inside other text */
  text?: string;
  /** dimension style of the drawing this dimension uses */
  style?: string;
  /** where the dimension text sits when the user moved it */
  tp?: P;
}
export interface Markup { id: number; kind: 'pen' | 'hl' | 'line' | 'arrow' | 'rect' | 'ellipse' | 'cloud' | 'note'; pts: P[]; color: string; text?: string; width: number }

/** dimension sizes in drawing units, like DIMTXT, DIMASZ, DIMEXO, DIMEXE and DIMGAP */
export interface DimStyle { txt: number; asz: number; exo: number; exe: number; gap: number }
/** a dimension style found in the drawing, sizes already multiplied by its DIMSCALE */
export interface FileDimStyle extends DimStyle { name: string; arrow?: 'arrow' | 'tick' | 'dot'; dec?: number; lfac?: number; post?: string; source: 'table' | 'header' | 'measured' }

export interface ViewerEvents {
  onViewChange?: () => void;
  onPick?: (worldX: number, worldY: number, tolerance: number, segIndex: number) => void;
  onMeasure?: (m: Measurement) => void;
  onMarkupNote?: (p: P) => void;
  onToolPoints?: (n: number) => void;
  onRadiusPick?: (p: P, tolerance: number) => void;
  onCalibrate?: (a: P, b: P) => void;
  onHistory?: () => void;
  onBoxSelect?: (a: P, b: P, crossing: boolean) => void;
  /** a dimension made in OWLCAD was tapped */
  onDimPick?: (m: Measurement) => void;
  /** continue or baseline asked for with no dimension to start from */
  onNeedBaseDim?: () => void;
  /** a freehand lasso was drawn: crossing when it was drawn leftwards */
  onLasso?: (poly: P[], crossing: boolean) => void;
  /** base and target point of a move / copy / rotate */
  onXform?: (tool: Tool, a: P, b: P) => void;
  onAreaTap?: (p: P) => void;
  /** a grip of a selected line / polyline / arc / circle is being dragged: the shape it would take, and a readout */
  onGripDrag?: (gi: number, p: P, from: P) => { outline: P[][]; label: string } | null;
  onGripDrop?: (gi: number, p: P, from: P) => void;
  onGripTap?: (gi: number) => void;
  onMarkupPick?: (m: Markup) => void;
  /** a new object drawn with a draw tool (points relative to the scene origin) */
  onDraw?: (kind: DrawKind, pts: P[], closed?: boolean) => void;
  /** an object tapped with TRIM / OFFSET / FILLET */
  onEntTap?: (tool: Tool, p: P, tol: number, seg: number) => void;
}

/** an attached external reference, already moved into this drawing's coordinates */
export interface XrefOverlay { key: string; name: string; gpu: SceneGpu; scene: CadScene; visible: boolean[]; shown: boolean; tint?: [number, number, number] }

type HistOp = { list: 'm' | 'k'; op: 'add' | 'del' | 'clear' | 'edit'; items: (Measurement | Markup)[]; before?: any; after?: any };

let nextId = 1;
const COLOR_CODE: Record<AppSettings['colorMode'], ColorModeCode> = { drawn: 0, layer: 1, mono: 2, gray: 3 };

export class Viewer2D {
  cam = new Camera2D();
  renderer: Renderer2D;
  text: TextLayer;
  scene: CadScene | null = null;
  snap: SnapIndex | null = null;
  visible: boolean[] = [];
  tool: Tool = 'select';
  measurements: Measurement[] = [];
  markups: Markup[] = [];
  draft: P[] = [];
  hover: P | null = null;
  hoverSnap: SnapHit | null = null;
  selectionBox: { min: number[]; max: number[] } | null = null;
  /** outlines of selected hatches (absolute coords), drawn with a light fill */
  selOutline: { x: number; y: number }[][] | null = null;
  insets = { top: 64, bottom: 96, left: 56, right: 56 };
  styles: StyleResult | null = null;
  /** metres per drawing unit from a calibration (overrides the file) */
  calibMpu: number | null = null;
  layout: (CadLayout & { gpu: SceneGpu; visible: boolean[] }) | null = null;
  xrefs: XrefOverlay[] = [];
  showMeasureLabels = true;
  /** fade everything but the highlighted selection */
  isolateSelection = false;
  private undoStack: HistOp[] = [];
  private redoStack: HistOp[] = [];
  private overlay: CanvasRenderingContext2D;
  private raf = 0;
  private textTimer = 0;
  private interacting = false;
  /** ms the last full text pass took; past ~9 ms the text layer moves as a picture while the view moves */
  private textMs = 0;
  /** camera of the last full text pass */
  private textCam: { cx: number; cy: number; scale: number } | null = null;
  private fling: { vx: number; vy: number; last: number; raf: number } | null = null;
  private panTrail: { x: number; y: number; t: number }[] = [];
  private camAnim: { raf: number } | null = null;
  /** grips of the selected drawing objects (relative coordinates); hot = tapped, waiting for a destination */
  entGrips: { p: P; kind: string; ent: number; gi: number }[] = [];
  hotGrip = -1;
  private gripPreview: { outline: P[][]; label: string } | null = null;
  /** finger position while placing a point: the loupe shows what is under it */
  private loupe: { fx: number; fy: number } | null = null;
  /** precise mode: the crosshair stays where it is when the finger lifts, a button places the point */
  preciseHold = false;
  private ro: ResizeObserver;
  private pointers = new Map<number, { x: number; y: number; type: string }>();
  private gesture: any = null;
  private lastTap = 0;
  private lastSnapKind = '';
  private modelCam: { cx: number; cy: number; scale: number } | null = null;

  constructor(private host: HTMLElement, public settings: AppSettings, private ev: ViewerEvents = {}) {
    host.innerHTML = '';
    const mk = (cls: string) => {
      const c = document.createElement('canvas');
      c.className = cls;
      host.appendChild(c);
      return c;
    };
    const gl = mk('cv cv-gl');
    const tx = mk('cv cv-text');
    const ov = mk('cv cv-overlay');
    this.renderer = new Renderer2D(gl);
    this.text = new TextLayer(tx);
    this.overlay = ov.getContext('2d')!;
    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(host);
    window.addEventListener('owlcad-fonts', this.onFonts);
    this.resize();
    ov.addEventListener('pointerdown', this.onDown);
    ov.addEventListener('pointermove', this.onMove);
    ov.addEventListener('pointerup', this.onUp);
    ov.addEventListener('pointercancel', this.onUp);
    ov.addEventListener('pointerleave', () => { if (!this.pointers.size) { this.hover = null; this.hoverSnap = null; this.drawOverlay(); } });
    ov.addEventListener('wheel', this.onWheel, { passive: false });
    ov.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  private onFonts = () => { this.text.resetFonts(); this.requestRender(); };
  destroy() {
    window.removeEventListener('owlcad-fonts', this.onFonts);
    cancelAnimationFrame(this.raf);
    this.ro.disconnect();
    this.layout?.gpu.dispose();
    for (const x of this.xrefs) x.gpu.dispose();
    this.renderer.dispose();
    this.host.innerHTML = '';
  }

  setScene(scene: CadScene) {
    this.scene = scene;
    this.renderer.setScene(scene);
    this.visible = scene.layers.map((l) => l.visible);
    this.snap = null;
    this.styles = null;
    const build = () => { if (this.scene === scene && !this.snap) this.snap = new SnapIndex(scene); };
    const ric = (window as any).requestIdleCallback as ((cb: () => void, o?: any) => number) | undefined;
    if (ric) ric(build, { timeout: 1500 }); else setTimeout(build, 400);
    this.zoomExtents();
  }

  /** the drawing after an edit: same view, same layer switches, new geometry */
  replaceScene(scene: CadScene) {
    const old = this.scene;
    const vis = new Map<string, boolean>();
    if (old) old.layers.forEach((l, i) => vis.set(l.name, this.visible[i] ?? true));
    this.scene = scene;
    this.renderer.setScene(scene);
    this.visible = scene.layers.map((l) => vis.get(l.name) ?? l.visible);
    this.snap = null;
    this.styles = null;
    this.xformPreview = null;
    this.selectionBox = null;
    this.renderer.setHighlight(null);
    const build = () => { if (this.scene === scene && !this.snap) this.snap = new SnapIndex(scene); };
    setTimeout(build, 50);
    this.requestRender();
  }

  applyStyles(st: StyleResult) {
    const s = this.scene;
    const g = this.renderer.main;
    if (!s || !g) return;
    this.styles = st;
    const { style, dash } = segmentStyles(s.segs, s.segItems, s.layers, st);
    g.setStyles(style, dash, st.linetypes);
    this.requestRender();
  }

  /** formatter for the current units, decimals and calibration */
  get fmt(): Formatter {
    const s = this.scene;
    const u = this.unitOverride ?? s?.unitGuess ?? null;
    const mpu = this.calibMpu ?? (u ? METERS[unitLabel(u)] ?? null : s?.metersPerUnit ?? null);
    return Formatter.from(u ?? s?.units ?? '', mpu, this.settings);
  }
  /** drawing unit the user picked for this file, over the header and the guess */
  unitOverride: string | null = null;

  resize() {
    const r = this.host.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 3);
    this.cam.resize(r.width, r.height);
    this.renderer.resize(r.width, r.height, dpr);
    this.text.resize(r.width, r.height, dpr);
    const ov = this.overlay.canvas;
    ov.width = Math.round(r.width * dpr);
    ov.height = Math.round(r.height * dpr);
    this.requestRender();
  }

  /** scene the camera currently looks at */
  private get active(): CadScene | null { return this.layout ? this.layout.scene : this.scene; }

  zoomExtents(animate = false) {
    const s = this.active;
    if (!s) return;
    if (this.host) this.measureInsets();
    const e = contentExtents(s, this.layout ? undefined : this.visible);
    const from = this.cam.snapshot();
    this.cam.fit(e.minX, e.minY, e.maxX, e.maxY, 16, this.insets);
    this.fitScale = this.cam.scale;
    if (animate && this.textCam) { const to = this.cam.snapshot(); Object.assign(this.cam, from); this.animateTo(to); }
    else this.requestRender();
  }
  /** free area = canvas minus the floating bars over it (top bar, sheet tabs, bottom toolbar, side rail) */
  measureInsets() {
    const root = this.host.parentElement;
    const r = this.host.getBoundingClientRect();
    if (!root || r.width < 50 || r.height < 50) return;
    const ins = { top: 8, bottom: 8, left: 8, right: 8 };
    root.querySelectorAll<HTMLElement>('.topbar, .space-tabs, .toolbar, .zoom-rail, .hintbar').forEach((el) => {
      const b = el.getBoundingClientRect();
      if (b.width < 2 || b.height < 2 || getComputedStyle(el).display === 'none') return;
      const cx = (b.left + b.right) / 2 - r.left, cy = (b.top + b.bottom) / 2 - r.top;
      if (b.width > r.width * 0.5) {
        // a bar across the screen: it takes space from the top or the bottom
        if (cy < r.height / 2) ins.top = Math.max(ins.top, b.bottom - r.top + 4);
        else ins.bottom = Math.max(ins.bottom, r.bottom - b.top + 4);
      } else if (b.height < r.height * 0.6 && b.width < r.width * 0.25) {
        // a narrow side rail: only a small share, so the drawing keeps the width
        if (cx > r.width / 2) ins.right = Math.max(ins.right, Math.min(b.width * 0.5, r.right - b.left));
        else ins.left = Math.max(ins.left, Math.min(b.width * 0.5, b.right - r.left));
      }
    });
    // the properties panel: a sheet across the bottom on a phone held upright, a side panel otherwise
    root.querySelectorAll<HTMLElement>('.props-dock').forEach((el) => {
      const b = el.getBoundingClientRect();
      if (b.width < 2 || b.height < 2) return;
      if (b.width > r.width * 0.5) {
        if ((b.top + b.bottom) / 2 - r.top > r.height / 2) ins.bottom = Math.max(ins.bottom, r.bottom - b.top + 4);
        else ins.top = Math.max(ins.top, b.bottom - r.top + 4);
      } else if ((b.left + b.right) / 2 - r.left > r.width / 2) ins.right = Math.max(ins.right, r.right - b.left + 4);
      else ins.left = Math.max(ins.left, b.right - r.left + 4);
    });
    this.insets = ins;
  }
  /**
   * Keeps picked points where a finger can reach them: when any lies under a panel or off screen,
   * the drawing slides (and zooms out only if it has to) so all of them sit in the free area.
   */
  keepInView(pts: { x: number; y: number }[]) {
    if (!pts.length) return;
    this.measureInsets();
    const ins = this.insets, pad = 28;
    const x0 = ins.left + pad, x1 = this.cam.w - ins.right - pad, y0 = ins.top + pad, y1 = this.cam.h - ins.bottom - pad;
    if (x1 - x0 < 40 || y1 - y0 < 40) return;
    const sp = pts.map((p) => this.cam.toScreen(p.x, p.y));
    if (sp.every(([x, y]) => x >= x0 && x <= x1 && y >= y0 && y <= y1)) return;
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const p of pts) { minX = Math.min(minX, p.x); minY = Math.min(minY, p.y); maxX = Math.max(maxX, p.x); maxY = Math.max(maxY, p.y); }
    const from = this.cam.snapshot();
    const fitsNow = (maxX - minX) * this.cam.scale <= x1 - x0 && (maxY - minY) * this.cam.scale <= y1 - y0;
    if (fitsNow) {
      // slide only: the centre of the points to the centre of the free area
      const offX = (ins.left - ins.right) / 2, offY = (ins.top - ins.bottom) / 2;
      this.cam.cx = (minX + maxX) / 2 - offX / this.cam.scale;
      this.cam.cy = (minY + maxY) / 2 + offY / this.cam.scale;
    } else this.cam.fit(minX, minY, maxX, maxY, pad, ins);
    const to = this.cam.snapshot(); Object.assign(this.cam, from); this.animateTo(to, 260);
  }
  /** scale that shows the whole drawing (100%) */
  fitScale = 1;
  zoomBy(f: number) { const from = this.cam.snapshot(); this.cam.zoomAt(f, this.cam.w / 2, this.cam.h / 2); const to = this.cam.snapshot(); Object.assign(this.cam, from); this.animateTo(to, 200); }
  zoomToBox(x0: number, y0: number, x1: number, y1: number) {
    const from = this.cam.snapshot();
    this.cam.fit(Math.min(x0, x1), Math.min(y0, y1), Math.max(x0, x1), Math.max(y0, y1), 12, this.insets);
    const to = this.cam.snapshot(); Object.assign(this.cam, from); this.animateTo(to);
  }

  setLayerVisible(i: number, v: boolean) { this.visible[i] = v; this.requestRender(); }
  setAllLayers(v: boolean) { this.visible = this.visible.map(() => v); this.requestRender(); }

  /** switch to a paper layout, or back to the model with null */
  setLayout(l: CadLayout | null) {
    if (this.layout) { this.layout.gpu.dispose(); }
    if (!l) {
      this.layout = null;
      if (this.modelCam) this.cam.restore(this.modelCam);
      this.modelCam = null;
      this.zoomExtentsIfLost();
      this.requestRender();
      return;
    }
    if (!this.layout) this.modelCam = this.cam.snapshot();
    this.layout = { ...l, gpu: this.renderer.makeGpu(l.scene), visible: l.scene.layers.map((x) => x.visible) };
    this.setTool('select');
    this.zoomExtents();
  }
  private zoomExtentsIfLost() {
    const s = this.scene;
    if (!s) return;
    if (!this.modelCam) this.zoomExtents();
    else { const e = s.extents; void e; this.fitScale = this.fitScale || this.cam.scale; }
  }

  addXref(x: XrefOverlay) { this.xrefs.push(x); this.requestRender(); }
  removeXref(key: string) {
    const i = this.xrefs.findIndex((x) => x.key === key);
    if (i >= 0) { this.xrefs[i].gpu.dispose(); this.xrefs.splice(i, 1); this.requestRender(); }
  }

  setTool(t: Tool) {
    this.tool = t;
    this.draft = [];
    this.lineStart = null;
    this.ev.onToolPoints?.(0);
    this.drawOverlay();
  }

  requestRender(fast = false) {
    if (fast) this.interacting = true;
    cancelAnimationFrame(this.raf);
    this.raf = requestAnimationFrame(() => this.render());
  }

  get bg(): [number, number, number] { return bgColor(this.settings); }
  get light() { return isLightRgb(this.bg); }

  style(): RenderStyle {
    const st = this.settings;
    const lwOn = st.lwMode === 'on' || (st.lwMode === 'file' && !!this.styles?.lwDisplay);
    this.renderer.hideHatches = st.showHatches === false;
    return {
      light: this.light, colorMode: COLOR_CODE[st.colorMode], lineWidth: st.lineWidth, background: this.bg,
      lwOn, lwScale: st.lwScale, ltOn: st.linetypes, ltScale: st.ltScale, fills: st.showFills, fillAlpha: st.fillOpacity,
    };
  }

  private textOpts(fast: boolean) {
    return { light: this.light, colorMode: this.settings.colorMode, fast, scale: this.settings.textScale };
  }

  render() {
    const s = this.scene;
    const st = this.style();
    const fastText = this.interacting && (s?.texts.length ?? 0) > 3000;
    if (this.layout) this.renderLayout(st, fastText);
    else {
      this.renderer.clear(st.background);
      if (s && this.renderer.main) {
        this.renderer.draw(this.renderer.main, this.cam, st, this.visible, null, this.settings.showImages, { alpha: this.isolateSelection ? 0.14 : 1 });
        for (const x of this.xrefs) if (x.shown) this.renderer.draw(x.gpu, this.cam, st, x.visible, null, false, { tint: x.tint, alpha: x.tint ? 0.85 : 1 });
        this.renderer.drawHighlight(this.cam, st, hexToRgb(this.settings.accent));
      }
      if (s && this.settings.showText) {
        if (this.interacting && this.textCam && this.textMs > 9) this.moveTextPicture();
        else {
          const t0 = performance.now();
          this.text.canvas.style.transform = '';
          const slow = this.interacting && fastText;
          this.text.draw(s, this.cam, this.visible, this.textOpts(slow));
          for (const x of this.xrefs) if (x.shown) this.text.draw(x.scene, this.cam, x.visible, { ...this.textOpts(slow), keep: true });
          if (!slow) { this.textMs = performance.now() - t0; this.textCam = this.cam.snapshot(); }
        }
      } else { this.text.clear(); this.text.canvas.style.transform = ''; this.textCam = null; }
    }
    if (this.interacting) {
      clearTimeout(this.textTimer);
      this.textTimer = window.setTimeout(() => { this.interacting = false; this.requestRender(); }, 140);
    }
    this.drawOverlay();
    this.ev.onViewChange?.();
  }

  /** heavy drawings: while the view moves, the last text picture is moved and scaled with it, then drawn again once the hand stops */
  private moveTextPicture() {
    const a = this.textCam!, c = this.cam;
    const k = c.scale / a.scale;
    const tx = (c.w / 2) * (1 - k) + (a.cx - c.cx) * c.scale;
    const ty = (c.h / 2) * (1 - k) - (a.cy - c.cy) * c.scale;
    const el = this.text.canvas;
    el.style.transformOrigin = '0 0';
    el.style.transform = `translate(${tx}px, ${ty}px) scale(${k})`;
  }

  /** eased move of the view to a camera (fit, zoom window, double tap) */
  animateTo(to: { cx: number; cy: number; scale: number }, ms = 260) {
    this.stopMotion();
    const from = this.cam.snapshot();
    if (!this.scene || ms <= 0 || !(from.scale > 0)) { Object.assign(this.cam, to); this.requestRender(); return; }
    const t0 = performance.now();
    const ls0 = Math.log(from.scale), ls1 = Math.log(to.scale);
    // keep the screen centre on a straight line in screen space while the scale changes
    const step = () => {
      const k = Math.min(1, (performance.now() - t0) / ms);
      const e = 1 - Math.pow(1 - k, 3);
      const sc = Math.exp(ls0 + (ls1 - ls0) * e);
      const w = from.scale === to.scale ? e : (1 / sc - 1 / from.scale) / (1 / to.scale - 1 / from.scale);
      this.cam.scale = sc;
      this.cam.cx = from.cx + (to.cx - from.cx) * (Number.isFinite(w) ? w : e);
      this.cam.cy = from.cy + (to.cy - from.cy) * (Number.isFinite(w) ? w : e);
      if (k < 1) { this.requestRender(true); this.camAnim = { raf: requestAnimationFrame(step) }; }
      else { this.camAnim = null; Object.assign(this.cam, to); this.requestRender(); }
    };
    this.camAnim = { raf: requestAnimationFrame(step) };
  }
  private stopMotion() {
    if (this.camAnim) { cancelAnimationFrame(this.camAnim.raf); this.camAnim = null; }
    if (this.fling) { cancelAnimationFrame(this.fling.raf); this.fling = null; }
  }
  private startFling() {
    const tr = this.panTrail;
    this.panTrail = [];
    if (tr.length < 2) return;
    const a = tr[0], b = tr[tr.length - 1];
    const dt = b.t - a.t;
    if (dt < 8 || performance.now() - b.t > 60) return;
    let vx = (b.x - a.x) / dt, vy = (b.y - a.y) / dt; // px per ms
    if (Math.hypot(vx, vy) < 0.35) return;
    const f = { vx, vy, last: performance.now(), raf: 0 };
    const step = () => {
      const now = performance.now();
      const ms = Math.min(40, now - f.last);
      f.last = now;
      this.cam.panBy(f.vx * ms, f.vy * ms);
      const d = Math.pow(0.9955, ms);
      f.vx *= d; f.vy *= d;
      if (Math.hypot(f.vx, f.vy) < 0.02) { this.fling = null; this.requestRender(); return; }
      this.requestRender(true);
      f.raf = requestAnimationFrame(step);
    };
    f.raf = requestAnimationFrame(step);
    this.fling = f;
  }

  /** paper sheet, the model through each viewport, then paper-space geometry */
  private renderLayout(st: RenderStyle, fastText: boolean) {
    const L = this.layout!;
    const ps = L.scene;
    const [br, bgg, bb] = st.background;
    const light = this.light;
    const desk: [number, number, number] = light ? [214, 216, 219] : [Math.max(0, br - 8), Math.max(0, bgg - 8), Math.max(0, bb - 8)];
    this.renderer.clear(desk);
    const op = ps.origin;
    const sh = L.sheet;
    const rel = (x: number, y: number) => [x - op[0], y - op[1]];
    const [sx0, sy0] = rel(sh.x0, sh.y0), [sx1, sy1] = rel(sh.x1, sh.y1);
    const shadow = 5 / this.cam.scale;
    this.renderer.rects(this.cam, [
      { x0: sx0 + shadow, y0: sy0 - shadow, x1: sx1 + shadow, y1: sy1 - shadow, rgb: light ? [170, 172, 176] : [4, 4, 5] },
      { x0: sx0, y0: sy0, x1: sx1, y1: sy1, rgb: st.background },
    ]);
    const showText = this.settings.showText;
    this.text.clear();
    const m = this.scene;
    const g = this.renderer.main;
    if (m && g) {
      for (const vp of L.viewports) {
        const k = vp.h / vp.vh;
        if (!(k > 0) || !Number.isFinite(k)) continue;
        const [a0x, a0y] = this.cam.toScreen(vp.cx - vp.w / 2 - op[0], vp.cy + vp.h / 2 - op[1]);
        const [a1x, a1y] = this.cam.toScreen(vp.cx + vp.w / 2 - op[0], vp.cy - vp.h / 2 - op[1]);
        const clip = { x: Math.min(a0x, a1x), y: Math.min(a0y, a1y), w: Math.abs(a1x - a0x), h: Math.abs(a1y - a0y) };
        if (clip.w < 1 || clip.h < 1 || clip.x > this.cam.w || clip.y > this.cam.h || clip.x + clip.w < 0 || clip.y + clip.h < 0) continue;
        const mc = new Camera2D();
        mc.resize(this.cam.w, this.cam.h);
        mc.scale = this.cam.scale * k;
        mc.cx = vp.vcx - m.origin[0] + (this.cam.cx + op[0] - vp.cx) / k;
        mc.cy = vp.vcy - m.origin[1] + (this.cam.cy + op[1] - vp.cy) / k;
        this.renderer.draw(g, mc, st, this.visible, clip, this.settings.showImages);
        if (showText) this.text.draw(m, mc, this.visible, { ...this.textOpts(fastText), clip, keep: true });
      }
      this.renderer.rects(this.cam, L.viewports.map((vp) => {
        const [x0, y0] = rel(vp.cx - vp.w / 2, vp.cy - vp.h / 2), [x1, y1] = rel(vp.cx + vp.w / 2, vp.cy + vp.h / 2);
        return { x0, y0, x1, y1, rgb: (light ? [150, 154, 160] : [90, 96, 104]) as [number, number, number], outline: true };
      }));
    }
    this.renderer.draw(L.gpu, this.cam, st, L.visible, null, this.settings.showImages);
    if (showText) this.text.draw(ps, this.cam, L.visible, { ...this.textOpts(fastText), keep: true });
  }

  // ---------------------------------------------------------------- input
  private local(e: PointerEvent | WheelEvent) {
    const r = (e.target as HTMLElement).getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }

  private isPointTool() { return !this.layout && (MEASURE_TOOLS.includes(this.tool) || MARKUP_TOOLS.includes(this.tool) || XFORM_TOOLS.includes(this.tool) || DRAW_TOOLS.includes(this.tool) || PICK_TOOLS.includes(this.tool) || this.tool === 'selbox' || this.tool === 'lasso') || this.tool === 'zoomwin'; }
  /** ORTHO: draw tools keep to horizontal / vertical from the last point */
  ortho = false;
  /** SCALE factor used by the scale tool */
  scaleFactor = 2;
  /** objects just drawn, shown at once while they are written into the drawing (absolute coords) */
  pendingEnts: any[] = [];
  /** start of the current LINE run, for Close */
  private lineStart: P | null = null;
  /** segments of the selection (relative coords), drawn moved while a move / copy / rotate is being placed */
  xformPreview: Float32Array | null = null;
  /** the angle of a rotate, from its base point to the target */
  private rotAngle(a: P, b: P) { return Math.atan2(b.y - a.y, b.x - a.x); }

  /** touch aims above the finger so the point is visible */
  private aimOffset(type: string) { return type === 'touch' && (MEASURE_TOOLS.includes(this.tool) || XFORM_TOOLS.includes(this.tool) || DRAW_TOOLS.includes(this.tool)) ? this.settings.aimOffset : 0; }

  private snapAt(sx: number, sy: number): { p: P; snap: SnapHit | null } {
    const [wx, wy] = this.cam.toWorld(sx, sy);
    if (!this.layout && this.settings.snapOn && this.snap && (MEASURE_TOOLS.includes(this.tool) || DRAG_MARKUPS.includes(this.tool) || XFORM_TOOLS.includes(this.tool) || DRAW_TOOLS.includes(this.tool))) {
      const r = this.settings.snapRadius / this.cam.scale;
      const h = this.snap.query(wx, wy, r, this.settings.snaps, this.visible, this.draft.length ? this.draft[this.draft.length - 1] : null);
      if (h) return { p: { x: h.x, y: h.y }, snap: h };
    }
    // ORTHO (object snaps win over it, as in AutoCAD)
    if (this.ortho && this.draft.length && (DRAW_TOOLS.includes(this.tool) || XFORM_TOOLS.includes(this.tool) || this.tool === 'dist' || this.tool === 'chain')) {
      const a = this.draft[this.draft.length - 1];
      return { p: Math.abs(wx - a.x) >= Math.abs(wy - a.y) ? { x: wx, y: a.y } : { x: a.x, y: wy }, snap: null };
    }
    return { p: { x: wx, y: wy }, snap: null };
  }

  private onDown = (e: PointerEvent) => {
    try { (e.target as HTMLElement).setPointerCapture(e.pointerId); } catch { /* a synthetic pointer */ }
    this.stopMotion();
    this.pointerKind = e.pointerType;
    const p = this.local(e);
    this.pointers.set(e.pointerId, { ...p, type: e.pointerType });
    if (this.pointers.size === 2) {
      const [a, b] = [...this.pointers.values()];
      this.gesture = { kind: 'pinch', d: Math.hypot(a.x - b.x, a.y - b.y), cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2 };
      if (this.tool === 'pen' || this.tool === 'hl') this.draft = [];
      this.hover = null;
      return;
    }
    if (this.pointers.size > 2) return;
    const btn = e.button;
    // a grip of a selected line or polyline: drag it to stretch, tap it to make it hot
    if ((this.tool === 'select' || this.tool === 'selbox' || this.tool === 'lasso') && !this.layout && this.entGrips.length && btn === 0) {
      const tol = e.pointerType === 'touch' ? 24 : 10;
      let best = -1, bd = tol;
      this.entGrips.forEach((gp, i) => { const [x, y] = this.cam.toScreen(gp.p.x, gp.p.y); const d = Math.hypot(x - p.x, y - p.y); if (d <= bd) { bd = d; best = i; } });
      if (best >= 0) {
        const gp = this.entGrips[best];
        const [gx, gy] = this.cam.toScreen(gp.p.x, gp.p.y);
        this.gesture = { kind: 'egrip', gi: best, from: { ...gp.p }, ox: gx - p.x, oy: gy - p.y, sx: p.x, sy: p.y, moved: false, type: e.pointerType };
        return;
      }
    }
    // a grip of the dimension being edited: drag it, as AutoCAD's grips
    if (this.tool === 'select' && !this.layout && this.editDimId !== null && btn === 0) {
      const m = this.measurements.find((x) => x.id === this.editDimId);
      const hit = m ? this.gripAt(m, p.x, p.y, e.pointerType === 'touch' ? 22 : 12) : null;
      if (m && hit) {
        this.gesture = { kind: 'grip', m, key: hit, before: { pts: m.pts.map((q) => ({ ...q })), tp: m.tp ? { ...m.tp } : undefined }, type: e.pointerType };
        return;
      }
    }
    if (btn === 1 || btn === 2 || !this.isPointTool()) {
      this.gesture = { kind: 'pan', x: p.x, y: p.y, sx: p.x, sy: p.y, t: performance.now(), moved: false, type: e.pointerType };
      return;
    }
    const off = this.aimOffset(e.pointerType);
    if (this.preciseHold && e.pointerType === 'touch' && PRECISE_TOOLS.includes(this.tool) && btn === 0) {
      // the finger works like a trackpad: the crosshair moves by as much as the finger, and stays when it lifts
      const h = this.hover ? this.cam.toScreen(this.hover.x, this.hover.y) : null;
      this.gesture = { kind: 'track', fx: p.x, fy: p.y, hx: h ? h[0] : p.x, hy: h ? h[1] : p.y - off, had: !!h, moved: false, off, type: e.pointerType };
      return;
    }
    this.gesture = { kind: 'aim', x: p.x, y: p.y, sx: p.x, sy: p.y, off, type: e.pointerType, t: performance.now() };
    if (this.tool === 'pen' || this.tool === 'hl' || this.tool === 'lasso') {
      const [wx, wy] = this.cam.toWorld(p.x, p.y - off);
      this.draft = [{ x: wx, y: wy }];
    }
    if (this.tool === 'zoomwin' || this.tool === 'selbox' || DRAG_MARKUPS.includes(this.tool)) {
      const { p: wp } = this.snapAt(p.x, p.y - off);
      this.gesture.start = wp;
    }
    this.updateHover(p.x, p.y - off, e.pointerType);
  };

  private onMove = (e: PointerEvent) => {
    const p = this.local(e);
    if (!this.pointers.has(e.pointerId)) {
      if (e.pointerType === 'mouse' && this.isPointTool()) this.updateHover(p.x, p.y, 'mouse');
      return;
    }
    this.pointers.set(e.pointerId, { ...p, type: e.pointerType });
    const g = this.gesture;
    if (!g) return;
    if (g.kind === 'pinch' && this.pointers.size >= 2) {
      const [a, b] = [...this.pointers.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      const cx = (a.x + b.x) / 2, cy = (a.y + b.y) / 2;
      this.cam.panBy(cx - g.cx, cy - g.cy);
      if (g.d > 0) this.cam.zoomAt(d / g.d, cx, cy);
      g.d = d; g.cx = cx; g.cy = cy;
      this.requestRender(true);
      return;
    }
    if (g.kind === 'pan') {
      const dx = p.x - g.x, dy = p.y - g.y;
      if (!g.moved && Math.hypot(p.x - g.sx, p.y - g.sy) < 6) return;
      if (!g.moved && this.tool === 'select' && !this.layout && g.t && performance.now() - g.t > 350 && this.pointers.size === 1) {
        // press and hold, then drag: a selection window (right) or crossing (left), like AutoCAD
        const [wx, wy] = this.cam.toWorld(g.sx, g.sy);
        this.gesture = { kind: 'aim', x: p.x, y: p.y, sx: g.sx, sy: g.sy, off: 0, type: g.type, t: g.t, start: { x: wx, y: wy }, box: true };
        try { if (this.settings.haptics) navigator.vibrate?.(8); } catch { /* not allowed */ }
        this.updateHover(p.x, p.y, g.type);
        return;
      }
      g.moved = true;
      this.cam.panBy(dx, dy);
      g.x = p.x; g.y = p.y;
      const now = performance.now();
      this.panTrail.push({ x: p.x, y: p.y, t: now });
      while (this.panTrail.length > 2 && now - this.panTrail[0].t > 90) this.panTrail.shift();
      this.requestRender(true);
      return;
    }
    if (g.kind === 'egrip') {
      if (!g.moved && Math.hypot(p.x - g.sx, p.y - g.sy) < 6) return;
      g.moved = true;
      const tx = p.x + g.ox, ty = p.y + g.oy;
      const { p: wp, snap } = this.snapGrip(tx, ty);
      this.hover = wp; this.hoverSnap = snap;
      this.gripPreview = this.ev.onGripDrag?.(g.gi, wp, g.from) ?? null;
      if (g.type === 'touch' && this.settings.loupe !== false) this.loupe = { fx: p.x, fy: p.y };
      this.drawOverlay();
      return;
    }
    if (g.kind === 'track') {
      if (!g.moved && Math.hypot(p.x - g.fx, p.y - g.fy) < 4) return;
      g.moved = true;
      const tx = g.hx + (p.x - g.fx), ty = g.hy + (p.y - g.fy);
      this.updateHover(tx, ty, 'touch');
      if (this.settings.loupe !== false) this.loupe = { fx: p.x, fy: p.y };
      this.drawOverlay();
      return;
    }
    if (g.kind === 'grip') {
      const { p: wp } = this.snapAtAny(p.x, p.y, g.key === 'tp' || g.key === 'p2');
      const m: Measurement = g.m;
      if (g.key === 'tp') m.tp = wp;
      else { const i = parseInt(g.key.slice(1), 10); m.pts[i] = wp; if (i < 2 && m.kind === 'dimrad' && m.pts.length >= 2) m.r = Math.hypot(m.pts[1].x - m.pts[0].x, m.pts[1].y - m.pts[0].y); }
      this.hover = wp;
      this.drawOverlay();
      return;
    }
    if (g.kind === 'aim') {
      g.x = p.x; g.y = p.y;
      if (g.type === 'touch' && this.settings.loupe !== false && this.tool !== 'zoomwin' && this.tool !== 'selbox' && this.tool !== 'lasso') this.loupe = { fx: p.x, fy: p.y };
      if (this.tool === 'pen' || this.tool === 'hl' || this.tool === 'lasso') {
        const [wx, wy] = this.cam.toWorld(p.x, p.y - g.off);
        this.draft.push({ x: wx, y: wy });
      }
      this.updateHover(p.x, p.y - g.off, e.pointerType);
    }
  };

  private onUp = (e: PointerEvent) => {
    const p = this.local(e);
    const g = this.gesture;
    this.pointers.delete(e.pointerId);
    if (g?.kind === 'pinch') {
      if (this.pointers.size === 0) this.gesture = null;
      else {
        this.panTrail = [];
        const [a] = [...this.pointers.values()];
        this.gesture = { kind: 'pan', x: a.x, y: a.y, sx: a.x, sy: a.y, t: 0, moved: true };
      }
      return;
    }
    this.gesture = null;
    if (this.loupe) { this.loupe = null; }
    if (!g) return;
    if (g.kind === 'egrip') {
      const gp = this.entGrips[g.gi];
      if (g.moved && this.hover && gp) {
        const to = { ...this.hover };
        this.hover = null; this.hoverSnap = null; this.gripPreview = null; this.hotGrip = -1;
        this.ev.onGripDrop?.(g.gi, to, g.from);
      } else {
        this.hotGrip = this.hotGrip === g.gi ? -1 : g.gi;
        this.ev.onGripTap?.(this.hotGrip);
      }
      this.drawOverlay();
      return;
    }
    if (g.kind === 'track') {
      if (!g.moved) this.updateHover(p.x, p.y - g.off, 'touch');
      this.drawOverlay();
      return;
    }
    if (g.kind === 'grip') {
      const m: Measurement = g.m;
      const after = { pts: m.pts.map((q) => ({ ...q })), tp: m.tp ? { ...m.tp } : undefined, r: m.r };
      m.pts = g.before.pts; m.tp = g.before.tp;
      this.editMeasurement(m, after.tp ? after : { pts: after.pts, r: after.r });
      this.hover = null;
      return;
    }
    if (g.kind === 'pan') {
      if (!g.moved && e.button !== 2 && e.button !== 1) {
        const now = performance.now();
        if (this.settings.doubleTapZoom && now - this.lastTap < 300) {
          const from = this.cam.snapshot(); this.cam.zoomAt(2, p.x, p.y); const to = this.cam.snapshot(); Object.assign(this.cam, from);
          this.animateTo(to, 220);
          this.lastTap = 0;
          return;
        }
        this.lastTap = now;
        if (this.tool === 'areatap' && !this.layout) {
          const [wx, wy] = this.cam.toWorld(p.x, p.y);
          this.ev.onAreaTap?.({ x: wx, y: wy });
          return;
        }
        if (this.tool === 'select' && !this.layout && this.hotGrip >= 0 && this.entGrips[this.hotGrip]) {
          const gp = this.entGrips[this.hotGrip];
          const { p: wp } = this.snapGrip(p.x, p.y);
          this.hotGrip = -1; this.gripPreview = null;
          this.ev.onGripDrop?.(gp.gi, wp, { ...gp.p });
          this.drawOverlay();
          return;
        }
        if (this.tool === 'select' && !this.layout) {
          const [wx, wy] = this.cam.toWorld(p.x, p.y);
          const tol = (g.type === 'touch' ? 16 : 8) / this.cam.scale;
          const mk = this.showMarkups ? this.hitMarkup(wx, wy, tol) : null;
          if (mk) { this.ev.onMarkupPick?.(mk); return; }
          const dm = this.hitDim(wx, wy, tol);
          if (dm) { this.editDimId = dm.id; this.ev.onDimPick?.(dm); this.requestRender(); return; }
          if (this.editDimId !== null) { this.editDimId = null; this.drawOverlay(); }
          const seg = this.snap ? this.snap.nearestSegment(wx, wy, tol, this.visible) : -1;
          this.ev.onPick?.(wx, wy, tol, seg);
        }
      } else if (g.moved && this.pointers.size === 0) this.startFling();
      this.panTrail = [];
      this.requestRender();
      return;
    }
    if (g.kind === 'aim') {
      const sy = p.y - g.off;
      const { p: wp } = this.snapAt(p.x, sy);
      this.commitPoint(wp, g);
      if (g.type === 'touch') { this.hover = null; this.hoverSnap = null; }
      this.drawOverlay();
    }
  };

  private onWheel = (e: WheelEvent) => {
    e.preventDefault();
    const p = this.local(e);
    if (e.shiftKey) { this.cam.panBy(-e.deltaY, 0); this.requestRender(true); return; }
    const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 400 : 1;
    const f = Math.exp(-(e.deltaY * unit) * 0.0015);
    this.cam.zoomAt(f, p.x, p.y);
    this.requestRender(true);
  };

  private updateHover(sx: number, sy: number, type: string) {
    const { p, snap } = this.snapAt(sx, sy);
    this.hover = p;
    this.hoverSnap = snap;
    const k = snap ? `${snap.kind}:${snap.x.toFixed(6)}:${snap.y.toFixed(6)}` : '';
    if (k && k !== this.lastSnapKind && type === 'touch' && this.settings.haptics) { try { navigator.vibrate?.(6); } catch { /* not allowed */ } }
    this.lastSnapKind = k;
    this.drawOverlay();
  }

  /** change a measurement or dimension, with undo */
  editMeasurement(m: Measurement, change: Partial<Measurement>) {
    const before: any = {}, after: any = {};
    for (const k of Object.keys(change) as (keyof Measurement)[]) { before[k] = (m as any)[k] === undefined ? undefined : structuredClone((m as any)[k]); after[k] = change[k]; }
    for (const k of Object.keys(before)) if (before[k] === undefined) delete before[k];
    Object.assign(m, change);
    for (const k of Object.keys(change)) if ((change as any)[k] === undefined) delete (m as any)[k];
    this.undoStack.push({ list: 'm', op: 'edit', items: [m], before, after });
    this.redoStack = [];
    this.ev.onHistory?.();
    this.drawOverlay();
  }
  /** changes a markup (colour, width, text, points) with undo */
  editMarkup(m: Markup, change: Partial<Markup>) {
    const before: any = {}, after: any = {};
    for (const k of Object.keys(change) as (keyof Markup)[]) { before[k] = structuredClone((m as any)[k]); after[k] = change[k]; }
    Object.assign(m, change);
    this.undoStack.push({ list: 'k', op: 'edit', items: [m], before, after });
    this.redoStack = [];
    this.ev.onHistory?.();
    this.drawOverlay();
  }
  /** markups shown on the drawing (they stay saved when hidden) */
  showMarkups = true;
  /** the markup a tap is on, if any */
  hitMarkup(x: number, y: number, tol: number): Markup | null {
    let best: Markup | null = null, bd = tol;
    const seg = (a: P, b: P) => { const dx = b.x - a.x, dy = b.y - a.y, L = dx * dx + dy * dy || 1e-12; const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (y - a.y) * dy) / L)); return Math.hypot(a.x + dx * t - x, a.y + dy * t - y); };
    for (const m of this.markups) {
      const ps = m.pts;
      let dd = Infinity;
      if (m.kind === 'note') dd = Math.hypot(ps[0].x - x, ps[0].y - y) - tol * 0.5;
      else if (m.kind === 'rect' || m.kind === 'cloud' || m.kind === 'ellipse') {
        const [a, b] = ps; const x0 = Math.min(a.x, b.x), x1 = Math.max(a.x, b.x), y0 = Math.min(a.y, b.y), y1 = Math.max(a.y, b.y);
        const c = [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }];
        for (let i = 0; i < 4; i++) dd = Math.min(dd, seg(c[i], c[(i + 1) % 4]));
      } else for (let i = 1; i < ps.length; i++) dd = Math.min(dd, seg(ps[i - 1], ps[i]));
      if (dd < bd) { bd = dd; best = m; }
    }
    return best;
  }
  /** markup picked for editing: drawn with handles */
  selMarkupId: number | null = null;
  /** dimension styles of the drawing, and the one new dimensions use */
  fileDimStyles: FileDimStyle[] = [];
  curDimStyle: string | null = null;
  /** sizes of OWLCAD dimensions in drawing units (null: worked out from the drawing's own text) */
  dimStyle: DimStyle | null = null;
  get dimSizes(): DimStyle {
    if (this.dimStyle) return this.dimStyle;
    const s = this.scene;
    const hs = (s?.texts ?? []).map((t) => t.h).filter((h) => h > 0).sort((a, b) => a - b);
    const e = s?.extents;
    const diag = e ? Math.hypot(e.maxX - e.minX, e.maxY - e.minY) : 100;
    let txt = hs.length ? hs[hs.length >> 1] : diag / 150;
    txt = Math.min(diag / 40, Math.max(diag / 600, txt));
    return { txt, asz: txt, exo: txt * 0.25, exe: txt * 0.5, gap: txt * 0.3 };
  }
  /** dimension that continue / baseline start from, and the one being edited */
  baseDimId: number | null = null;
  editDimId: number | null = null;
  private baseDim(): Measurement | undefined {
    const ms = this.measurements.filter((m) => m.kind === 'dimlin' || m.kind === 'dimali');
    return ms.find((m) => m.id === this.baseDimId) ?? ms[ms.length - 1];
  }
  /** grips of a dimension: its points and its text (screen positions are worked out when drawn) */
  gripsOf(m: Measurement): { key: string; p: P }[] {
    const out: { key: string; p: P }[] = m.pts.map((q, i) => ({ key: `p${i}`, p: q }));
    if (m.kind === 'dimlin' || m.kind === 'dimali') {
      if (m.pts.length >= 2) {
        const g = dimGeom(m);
        out.push({ key: 'tp', p: m.tp ?? { x: (g.p1.x + g.p2.x) / 2, y: (g.p1.y + g.p2.y) / 2 } });
        if (m.pts.length < 3) out.push({ key: 'p2', p: { x: (g.p1.x + g.p2.x) / 2, y: (g.p1.y + g.p2.y) / 2 } });
        else out[2] = { key: 'p2', p: { x: g.p1.x * 0.75 + g.p2.x * 0.25, y: g.p1.y * 0.75 + g.p2.y * 0.25 } };
      }
    } else if (m.tp) out.push({ key: 'tp', p: m.tp });
    return out;
  }
  private gripAt(m: Measurement, sx: number, sy: number, tol: number): string | null {
    let best: string | null = null, bd = tol;
    for (const g of this.gripsOf(m)) {
      const [x, y] = this.cam.toScreen(g.p.x, g.p.y);
      const d = Math.hypot(x - sx, y - sy);
      if (d < bd) { bd = d; best = g.key; }
    }
    return best;
  }
  /** a snapped point for a grip drag (no snaps for text and the dimension line) */
  private snapAtAny(sx: number, sy: number, free: boolean): { p: P } {
    const [wx, wy] = this.cam.toWorld(sx, sy);
    if (!free && this.settings.snapOn && this.snap) {
      const h = this.snap.query(wx, wy, this.settings.snapRadius / this.cam.scale, this.settings.snaps, this.visible, null);
      if (h) return { p: { x: h.x, y: h.y } };
    }
    return { p: { x: wx, y: wy } };
  }
  /** the OWLCAD dimension under a screen tap, if any */
  hitDim(wx: number, wy: number, tol: number): Measurement | undefined {
    const near = (a: P, b: P) => {
      const dx = b.x - a.x, dy = b.y - a.y, L2 = dx * dx + dy * dy || 1e-12;
      const t = Math.max(0, Math.min(1, ((wx - a.x) * dx + (wy - a.y) * dy) / L2));
      return Math.hypot(wx - (a.x + dx * t), wy - (a.y + dy * t));
    };
    let best: Measurement | undefined, bd = tol;
    // dimensions first, then measurements (a measurement can be turned into a dimension)
    for (const pass of [0, 1]) {
      for (const m of this.measurements) {
        const isDim = m.kind.startsWith('dim');
        if ((pass === 0) !== isDim) continue;
        let d = Infinity;
        if ((m.kind === 'dimlin' || m.kind === 'dimali') && m.pts.length >= 2) {
          const g = dimGeom(m);
          d = Math.min(near(g.p1, g.p2), Math.hypot(wx - (g.p1.x + g.p2.x) / 2, wy - (g.p1.y + g.p2.y) / 2) * 0.6);
        } else if (m.kind === 'dimrad' || m.kind === 'radius') d = near(m.pts[0], m.pts[1] ?? m.pts[0]);
        else if ((m.kind === 'dimang' || m.kind === 'angle') && m.pts.length >= 3) d = Math.min(near(m.pts[1], m.pts[0]), near(m.pts[1], m.pts[2]));
        else if (m.kind === 'coord') d = Math.hypot(wx - m.pts[0].x, wy - m.pts[0].y);
        else for (let i = 1; i < m.pts.length + (m.kind === 'area' ? 1 : 0); i++) d = Math.min(d, near(m.pts[i - 1], m.pts[i % m.pts.length]));
        if (m.tp) d = Math.min(d, Math.hypot(wx - m.tp.x, wy - m.tp.y));
        if (d < bd) { bd = d; best = m; }
      }
      if (best) break;
    }
    return best;
  }

  private push(list: 'm' | 'k', item: Measurement | Markup) {
    if (list === 'm' && (item as Measurement).kind.startsWith('dim') && !(item as Measurement).style && this.curDimStyle) (item as Measurement).style = this.curDimStyle;
    if (list === 'm') this.measurements.push(item as Measurement); else this.markups.push(item as Markup);
    this.undoStack.push({ list, op: 'add', items: [item] });
    this.redoStack = [];
    this.ev.onHistory?.();
  }

  private commitPoint(p: P, g: any) {
    const t = this.tool;
    if (t === 'coord') {
      const m: Measurement = { id: nextId++, kind: 'coord', pts: [p] };
      this.push('m', m);
      this.ev.onMeasure?.(m);
      return;
    }
    if (g?.box && g.start) {
      const a = g.start;
      if (Math.abs(a.x - p.x) * this.cam.scale > 6 || Math.abs(a.y - p.y) * this.cam.scale > 6) this.ev.onBoxSelect?.(a, p, p.x < a.x);
      return;
    }
    if (t === 'lasso') {
      const poly = this.draft.slice();
      this.draft = [];
      if (poly.length >= 3) {
        // drawn leftwards first = crossing, rightwards = window (as AutoCAD's lasso)
        let dir = 0;
        for (const q of poly) { const dx = (q.x - poly[0].x) * this.cam.scale; if (Math.abs(dx) > 12) { dir = Math.sign(dx); break; } }
        this.ev.onLasso?.(poly, dir < 0);
      }
      return;
    }
    if (PICK_TOOLS.includes(t)) {
      const tol = (g?.type === 'touch' ? 16 : 8) / this.cam.scale;
      const seg = this.snap ? this.snap.nearestSegment(p.x, p.y, tol, this.visible) : -1;
      this.ev.onEntTap?.(t, p, tol, seg);
      return;
    }
    if (DRAW_TOOLS.includes(t)) {
      if (t === 'dtext') { this.ev.onDraw?.('text', [p]); return; }
      this.draft.push(p);
      const n = this.draft.length;
      if (t === 'dline') {
        if (n === 1) this.lineStart = p;
        else { this.ev.onDraw?.('line', [this.draft[0], p]); this.draft = [p]; }
      } else if ((t === 'dcircle' || t === 'drect') && n === 2) {
        this.ev.onDraw?.(t === 'dcircle' ? 'circle' : 'rect', this.draft.slice()); this.draft = [];
      } else if (t === 'darc' && n === 3) {
        this.ev.onDraw?.('arc', this.draft.slice()); this.draft = [];
      } else if (t === 'dleader' && n === 2) {
        this.ev.onDraw?.('leader', this.draft.slice()); this.draft = [];
      }
      this.ev.onToolPoints?.(this.draft.length);
      return;
    }
    if (t === 'xscale') { this.ev.onXform?.(t, p, p); return; }
    if (XFORM_TOOLS.includes(t)) {
      if (!this.draft.length) { this.draft = [p]; this.ev.onToolPoints?.(1); return; }
      const a = this.draft[0];
      this.draft = [];
      this.ev.onToolPoints?.(0);
      this.ev.onXform?.(t, a, p);
      return;
    }
    if (t === 'selbox' && g.start) {
      const a = g.start;
      if (Math.abs(a.x - p.x) * this.cam.scale > 6 || Math.abs(a.y - p.y) * this.cam.scale > 6) this.ev.onBoxSelect?.(a, p, p.x < a.x);
      return;
    }
    if (t === 'dimmove' || t === 'dimtext') {
      const m = this.measurements.find((x) => x.id === this.editDimId);
      if (m) {
        if (t === 'dimmove' && (m.kind === 'dimlin' || m.kind === 'dimali')) this.editMeasurement(m, { pts: [m.pts[0], m.pts[1], p] });
        else if (t === 'dimmove' && m.kind === 'dimrad') {
          const c = m.pts[0], a = Math.atan2(p.y - c.y, p.x - c.x), r = m.r ?? Math.hypot(m.pts[1].x - c.x, m.pts[1].y - c.y);
          this.editMeasurement(m, { pts: [c, { x: c.x + r * Math.cos(a), y: c.y + r * Math.sin(a) }] });
        } else this.editMeasurement(m, { tp: p });
        this.ev.onDimPick?.(m);
      }
      return;
    }
    if (t === 'dimcont' || t === 'dimbase') {
      const base = this.baseDim();
      if (!base) { this.ev.onNeedBaseDim?.(); return; }
      const g = dimGeom(base);
      const a0 = base.pts[0];
      const start = t === 'dimcont' ? base.pts[1] : base.pts[0];
      const step = t === 'dimbase' ? (this.settings.dimTextPx * 2.6) / this.cam.scale : 0;
      let c: P;
      if (base.kind === 'dimlin') {
        if (g.horizontal) { const s0 = Math.sign(g.p1.y - a0.y) || 1; c = { x: p.x, y: g.p1.y + s0 * step }; }
        else { const s0 = Math.sign(g.p1.x - a0.x) || 1; c = { x: g.p1.x + s0 * step, y: p.y }; }
      } else {
        const ox = g.p1.x - a0.x, oy = g.p1.y - a0.y, L = Math.hypot(ox, oy) || 1;
        c = { x: p.x + ox + (ox / L) * step, y: p.y + oy + (oy / L) * step };
      }
      const m: Measurement = { id: nextId++, kind: base.kind, pts: [start, p, c] };
      if (base.kind === 'dimlin') {
        // keep the direction of the first dimension
        const gm = dimGeom(m);
        if (gm.horizontal !== g.horizontal) m.pts[2] = g.horizontal ? { x: (start.x + p.x) / 2, y: c.y } : { x: c.x, y: (start.y + p.y) / 2 };
      }
      this.push('m', m);
      this.baseDimId = t === 'dimbase' ? m.id : m.id;
      this.ev.onMeasure?.(m);
      return;
    }
    if (t === 'radius' || t === 'dimrad' || t === 'dimdia') {
      const tol = (g.type === 'touch' ? 16 : 8) / this.cam.scale;
      this.ev.onRadiusPick?.(p, tol);
      return;
    }
    if (t === 'dist' || t === 'angle' || t === 'area' || t === 'chain' || t === 'calib' || t === 'dimlin' || t === 'dimali' || t === 'dimang') {
      this.draft.push(p);
      this.ev.onToolPoints?.(this.draft.length);
      const need = t === 'dist' || t === 'calib' ? 2 : t === 'angle' || t === 'dimlin' || t === 'dimali' || t === 'dimang' ? 3 : Infinity;
      if (this.draft.length >= need) {
        if (t === 'calib') { const [a, b] = this.draft; this.draft = []; this.ev.onToolPoints?.(0); this.ev.onCalibrate?.(a, b); return; }
        const m: Measurement = { id: nextId++, kind: t, pts: this.draft.slice() };
        this.push('m', m);
        if (t === 'dimlin' || t === 'dimali') this.baseDimId = m.id;
        this.draft = [];
        this.ev.onToolPoints?.(0);
        this.ev.onMeasure?.(m);
      }
      return;
    }
    if (t === 'zoomwin' && g.start) {
      const a = g.start;
      if (Math.abs(a.x - p.x) * this.cam.scale > 8 && Math.abs(a.y - p.y) * this.cam.scale > 8) this.zoomToBox(a.x, a.y, p.x, p.y);
      return;
    }
    const color = this.settings.markupColor;
    const width = t === 'hl' ? Math.max(10, this.settings.markupWidth * 5) : this.settings.markupWidth;
    if ((t === 'pen' || t === 'hl') && this.draft.length > 1) {
      this.push('k', { id: nextId++, kind: t, pts: simplify(this.draft, 1.2 / this.cam.scale), color, width });
      this.draft = [];
    } else if (DRAG_MARKUPS.includes(t) && g.start) {
      const a = g.start;
      if (Math.hypot(a.x - p.x, a.y - p.y) * this.cam.scale > 6) this.push('k', { id: nextId++, kind: t as Markup['kind'], pts: [a, p], color, width });
    } else if (t === 'note') {
      this.ev.onMarkupNote?.(p);
    }
  }

  addRadius(center: P, r: number, onCurve: P, arc: boolean) {
    const m: Measurement = { id: nextId++, kind: this.tool === 'dimrad' || this.tool === 'dimdia' ? 'dimrad' : 'radius', pts: [center, onCurve], r, arc: this.tool === 'dimdia' ? false : arc };
    this.push('m', m);
    this.ev.onMeasure?.(m);
    this.drawOverlay();
    return m;
  }

  /** finish an open area / chain */
  /** a point typed on the keyboard: a distance along the rubber band, x,y, @dx,dy or distance<angle */
  typedPoint(input: string): boolean {
    const s = input.trim().replace(/\s+/g, '');
    if (!s) return false;
    const last = this.draft[this.draft.length - 1];
    const org = this.scene?.origin ?? [0, 0];
    let p: P | null = null;
    let m: RegExpMatchArray | null;
    if ((m = s.match(/^(@)?(-?[\d.]+)<(-?[\d.]+)$/))) {
      if (!last) return false;
      const d = +m[2], a = (+m[3] * Math.PI) / 180;
      p = { x: last.x + d * Math.cos(a), y: last.y + d * Math.sin(a) };
    } else if ((m = s.match(/^(@)?(-?[\d.]+),(-?[\d.]+)$/))) {
      if (m[1]) { if (!last) return false; p = { x: last.x + +m[2], y: last.y + +m[3] }; }
      else p = { x: +m[2] - org[0], y: +m[3] - org[1] };
    } else if (/^-?[\d.]+$/.test(s)) {
      const d = +s;
      if (!last || !this.hover) return false;
      let dx = this.hover.x - last.x, dy = this.hover.y - last.y;
      if (this.ortho) { if (Math.abs(dx) >= Math.abs(dy)) dy = 0; else dx = 0; }
      const L = Math.hypot(dx, dy);
      if (!(L > 0)) return false;
      if (this.tool === 'dcircle') p = { x: last.x + (dx / L) * d, y: last.y + (dy / L) * d };
      else p = { x: last.x + (dx / L) * d, y: last.y + (dy / L) * d };
    }
    if (!p || !Number.isFinite(p.x) || !Number.isFinite(p.y)) return false;
    this.commitPoint(p, { type: 'mouse' });
    this.drawOverlay();
    return true;
  }
  /** close a LINE run or a PLINE */
  closeDraft() {
    if (this.tool === 'dpline' && this.draft.length >= 3) {
      this.ev.onDraw?.('pline', this.draft.slice(), true);
    } else if (this.tool === 'dline' && this.lineStart && this.draft.length === 1) {
      this.ev.onDraw?.('line', [this.draft[0], this.lineStart]);
    }
    this.draft = []; this.lineStart = null;
    this.ev.onToolPoints?.(0);
    this.drawOverlay();
  }
  finishDraft() {
    const t = this.tool;
    if (t === 'dpline' && this.draft.length >= 2) this.ev.onDraw?.('pline', this.draft.slice(), false);
    if (t === 'dline') this.lineStart = null;
    if ((t === 'area' && this.draft.length >= 3) || (t === 'chain' && this.draft.length >= 2)) {
      const m: Measurement = { id: nextId++, kind: t, pts: this.draft.slice() };
      this.push('m', m);
      this.ev.onMeasure?.(m);
    }
    this.draft = [];
    this.ev.onToolPoints?.(0);
    this.drawOverlay();
  }
  undo() {
    if (this.draft.length) { this.draft.pop(); this.ev.onToolPoints?.(this.draft.length); this.drawOverlay(); return; }
    const op = this.undoStack.pop();
    if (!op) return;
    const arr: any[] = op.list === 'm' ? this.measurements : this.markups;
    if (op.op === 'edit') { for (const k of Object.keys(op.after ?? {})) delete (op.items[0] as any)[k]; Object.assign(op.items[0], op.before); }
    else if (op.op === 'add') { for (const it of op.items) { const i = arr.indexOf(it); if (i >= 0) arr.splice(i, 1); } }
    else arr.push(...op.items);
    this.redoStack.push(op);
    this.ev.onHistory?.();
    this.drawOverlay();
  }
  redo() {
    const op = this.redoStack.pop();
    if (!op) return;
    const arr: any[] = op.list === 'm' ? this.measurements : this.markups;
    if (op.op === 'edit') { for (const k of Object.keys(op.before ?? {})) delete (op.items[0] as any)[k]; Object.assign(op.items[0], op.after); }
    else if (op.op === 'add') arr.push(...op.items);
    else for (const it of op.items) { const i = arr.indexOf(it); if (i >= 0) arr.splice(i, 1); }
    this.undoStack.push(op);
    this.ev.onHistory?.();
    this.drawOverlay();
  }
  /** how many markup and measurement steps can be undone */
  get undoDepth() { return this.undoStack.length; }
  get canUndo() { return this.draft.length > 0 || this.undoStack.length > 0; }
  get canRedo() { return this.redoStack.length > 0; }
  /** OWLCAD dimensions in the selection, drawn highlighted */
  selDims = new Set<number>();
  addMeasurements(ms: Measurement[]) {
    for (const m of ms) { m.id = nextId++; this.push('m', m); }
    this.drawOverlay();
  }
  remove(list: 'm' | 'k', item: Measurement | Markup) {
    const arr: any[] = list === 'm' ? this.measurements : this.markups;
    const i = arr.indexOf(item);
    if (i < 0) return;
    arr.splice(i, 1);
    this.undoStack.push({ list, op: 'del', items: [item] });
    this.redoStack = [];
    this.ev.onHistory?.();
    this.drawOverlay();
  }
  clearMeasurements() {
    if (this.measurements.length) this.undoStack.push({ list: 'm', op: 'clear', items: this.measurements.slice() });
    this.measurements = []; this.draft = []; this.ev.onHistory?.(); this.drawOverlay();
  }
  clearMarkups() {
    if (this.markups.length) this.undoStack.push({ list: 'k', op: 'clear', items: this.markups.slice() });
    this.markups = []; this.ev.onHistory?.(); this.drawOverlay();
  }
  addNote(p: P, text: string) {
    this.push('k', { id: nextId++, kind: 'note', pts: [p], color: this.settings.markupColor, text, width: 2 });
    this.drawOverlay();
  }
  /** keep ids unique after loading saved items */
  adopt(ms: Measurement[], ks: Markup[]) {
    this.measurements = ms; this.markups = ks;
    for (const x of [...ms, ...ks]) nextId = Math.max(nextId, (x.id ?? 0) + 1);
    this.undoStack = []; this.redoStack = [];
    this.drawOverlay();
  }

  // ---------------------------------------------------------------- overlay
  private drawPending(ctx: CanvasRenderingContext2D, color: string) {
    const o = this.scene?.origin ?? [0, 0];
    const S = (q: { x: number; y: number }) => this.cam.toScreen(q.x - o[0], q.y - o[1]);
    ctx.strokeStyle = color; ctx.fillStyle = color; ctx.lineWidth = 1.4; ctx.setLineDash([]);
    for (const e of this.pendingEnts) {
      const k = e.kind ?? {};
      ctx.beginPath();
      if (k.type === 'line') { const [x0, y0] = S(k.start), [x1, y1] = S(k.end); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); }
      else if (k.type === 'polyline') { k.vertices.forEach((v: any, i: number) => { const [x, y] = S(v.position); i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); }); if (k.closed) ctx.closePath(); }
      else if (k.type === 'circle' || k.type === 'arc') {
        const [cx, cy] = S(k.center), r = k.radius * this.cam.scale;
        if (k.type === 'circle') ctx.arc(cx, cy, r, 0, Math.PI * 2); else ctx.arc(cx, cy, r, -k.start_angle, -k.end_angle, true);
      } else if (k.type === 'text' || k.type === 'm_text') {
        const [x, y] = S(k.position);
        const px = Math.max(6, k.height * this.cam.scale);
        ctx.save(); ctx.translate(x, y); ctx.rotate(-(k.rotation || 0)); ctx.font = `${px}px Roboto, sans-serif`; ctx.textBaseline = k.type === 'm_text' ? 'top' : 'alphabetic';
        String(k.plain ?? k.value ?? '').split('\n').forEach((ln, i) => ctx.fillText(ln, 0, i * px * 1.4));
        ctx.restore();
        continue;
      }
      ctx.stroke();
    }
  }
  /** rubber band of a LINE / PLINE / CIRCLE / ARC / RECTANGLE being drawn */
  private drawDraftShape(ctx: CanvasRenderingContext2D, pts: P[], accent: string, light: boolean) {
    const h = this.hover;
    const S = (q: P) => this.cam.toScreen(q.x, q.y);
    ctx.strokeStyle = accent; ctx.lineWidth = 1.6; ctx.setLineDash([]);
    ctx.beginPath();
    const t = this.tool;
    if (t === 'dcircle' && h) {
      const [cx, cy] = S(pts[0]); const r = Math.hypot(h.x - pts[0].x, h.y - pts[0].y) * this.cam.scale;
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.moveTo(cx, cy); const [hx, hy] = S(h); ctx.lineTo(hx, hy);
    } else if (t === 'drect' && h) {
      const [x0, y0] = S(pts[0]), [x1, y1] = S(h);
      ctx.rect(Math.min(x0, x1), Math.min(y0, y1), Math.abs(x1 - x0), Math.abs(y1 - y0));
    } else if (t === 'darc' && h && pts.length === 2) {
      const c = circleOf3(pts[0], pts[1], h);
      if (c) {
        const [cx, cy] = S(c.c); const r = c.r * this.cam.scale;
        // screen y is flipped: angles change sign
        const a0 = -Math.atan2(pts[0].y - c.c.y, pts[0].x - c.c.x), a1 = -Math.atan2(h.y - c.c.y, h.x - c.c.x), am = -Math.atan2(pts[1].y - c.c.y, pts[1].x - c.c.x);
        const norm = (x: number) => ((x % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
        const ccw = norm(am - a0) < norm(a1 - a0);
        ctx.arc(cx, cy, r, a0, a1, !ccw);
      } else { const [x0, y0] = S(pts[0]); const [x1, y1] = S(h); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); }
    } else {
      const all = h ? [...pts, h] : pts;
      all.forEach((q, i) => { const [x, y] = S(q); i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); });
    }
    ctx.stroke();
    for (const q of pts) { const [x, y] = S(q); ctx.fillStyle = accent; ctx.fillRect(x - 3, y - 3, 6, 6); }
    if (h && (t === 'dline' || t === 'dpline' || t === 'dcircle')) {
      const a = pts[pts.length - 1];
      const d = Math.hypot(h.x - a.x, h.y - a.y);
      const ang = (Math.atan2(h.y - a.y, h.x - a.x) * 180) / Math.PI;
      const [x, y] = S({ x: (a.x + h.x) / 2, y: (a.y + h.y) / 2 });
      label(ctx, x, y - 14, t === 'dcircle' ? `R ${this.fmt.len(d)}` : `${this.fmt.len(d)} < ${((ang + 360) % 360).toFixed(1)}°`, light);
    }
  }

  drawOverlay() {
    const ctx = this.overlay;
    const dpr = this.renderer.dpr;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const light = this.light;
    if (this.layout) return;
    if (this.settings.grid) this.drawGrid(ctx, light ? 'rgba(0,0,0,0.06)' : 'rgba(255,255,255,0.05)');
    this.drawRefFrames(ctx, light);
    if (this.showMarkups) drawMarkups(ctx, this.cam, this.markups, this.selMarkupId);
    const accent = light ? '#0b6bcb' : this.settings.accent;
    const fmt = this.fmt;
    drawMeasurements(ctx, this.cam, this.measurements.filter((m) => !m.kind.startsWith('dim')), fmt, light, accent, this.scene?.origin ?? [0, 0], this.showMeasureLabels);
    drawDims(ctx, this.cam, this.measurements.filter((m) => m.kind.startsWith('dim')), fmt, light, this.settings, this.editDimId, this.dimSizes, this.selDims, (n) => this.fileDimStyles.find((x) => x.name === n));
    if (this.pendingEnts.length) this.drawPending(ctx, accent);
    // draft
    const pts = this.draft.slice();
    if ((this.tool === 'pen' || this.tool === 'hl') && pts.length > 1) {
      const w = this.tool === 'hl' ? Math.max(10, this.settings.markupWidth * 5) : this.settings.markupWidth;
      drawMarkups(ctx, this.cam, [{ id: 0, kind: this.tool, pts, color: this.settings.markupColor, width: w }]);
    } else if (pts.length && DIM_TOOLS.includes(this.tool) && this.hover && pts.length === 2) {
      drawDims(ctx, this.cam, [{ id: 0, kind: this.tool as MeasureKind, pts: [...pts, this.hover], style: this.curDimStyle ?? undefined }], fmt, light, this.settings, null, this.dimSizes, undefined, (n) => this.fileDimStyles.find((x) => x.name === n));
    } else if (pts.length && DRAW_TOOLS.includes(this.tool)) {
      this.drawDraftShape(ctx, pts, accent, light);
    } else if (pts.length) {
      const all = this.hover ? [...pts, this.hover] : pts;
      ctx.strokeStyle = accent;
      ctx.lineWidth = 1.5;
      ctx.setLineDash([6, 4]);
      ctx.beginPath();
      all.forEach((q, i) => { const [x, y] = this.cam.toScreen(q.x, q.y); i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); });
      if (this.tool === 'area' && all.length > 2) ctx.closePath();
      ctx.stroke();
      ctx.setLineDash([]);
      if (this.tool === 'area' && all.length > 2) { ctx.globalAlpha = 0.12; ctx.fillStyle = accent; ctx.fill(); ctx.globalAlpha = 1; }
      for (const q of pts) { const [x, y] = this.cam.toScreen(q.x, q.y); ctx.fillStyle = accent; ctx.fillRect(x - 3, y - 3, 6, 6); }
      if (this.hover && (this.tool === 'dist' || this.tool === 'chain' || this.tool === 'calib')) {
        const a = pts[pts.length - 1];
        const d = Math.hypot(this.hover.x - a.x, this.hover.y - a.y);
        const [x, y] = this.cam.toScreen((a.x + this.hover.x) / 2, (a.y + this.hover.y) / 2);
        const total = this.tool === 'chain' ? polyPerimeter([...pts, this.hover], false) : d;
        label(ctx, x, y - 14, this.tool === 'chain' ? `${fmt.len(d)} · Σ ${fmt.len(total)}` : fmt.len(d), light);
      }
    }
    // move / copy / rotate preview
    if (XFORM_TOOLS.includes(this.tool) && (this.draft.length === 1 || this.tool === 'xscale') && this.hover) {
      const a = this.tool === 'xscale' ? this.hover : this.draft[0], b = this.hover;
      const pv = this.xformPreview;
      let tf: (x: number, y: number) => [number, number];
      if (this.tool === 'xrotate') {
        const r = this.rotAngle(a, b), c = Math.cos(r), sn = Math.sin(r);
        tf = (x, y) => [a.x + (x - a.x) * c - (y - a.y) * sn, a.y + (x - a.x) * sn + (y - a.y) * c];
      } else if (this.tool === 'xscale') {
        const k = this.scaleFactor;
        tf = (x, y) => [a.x + (x - a.x) * k, a.y + (y - a.y) * k];
      } else if (this.tool === 'xmirror') {
        const L = Math.hypot(b.x - a.x, b.y - a.y) || 1, ux = (b.x - a.x) / L, uy = (b.y - a.y) / L;
        tf = (x, y) => { const d = (x - a.x) * ux + (y - a.y) * uy; const fx = a.x + ux * d, fy = a.y + uy * d; return [2 * fx - x, 2 * fy - y]; };
      } else { const dx = b.x - a.x, dy = b.y - a.y; tf = (x, y) => [x + dx, y + dy]; }
      if (pv) {
        ctx.strokeStyle = '#4DA3FF'; ctx.lineWidth = 1.2; ctx.globalAlpha = 0.85;
        ctx.beginPath();
        const step = Math.max(1, Math.floor(pv.length / 4 / 30000));
        for (let i = 0; i < pv.length; i += 4 * step) {
          const [x1, y1] = tf(pv[i], pv[i + 1]), [x2, y2] = tf(pv[i + 2], pv[i + 3]);
          const [sx1, sy1] = this.cam.toScreen(x1, y1), [sx2, sy2] = this.cam.toScreen(x2, y2);
          ctx.moveTo(sx1, sy1); ctx.lineTo(sx2, sy2);
        }
        ctx.stroke(); ctx.globalAlpha = 1;
      }
      const [ax, ay] = this.cam.toScreen(a.x, a.y), [bx, by] = this.cam.toScreen(b.x, b.y);
      ctx.strokeStyle = accent; ctx.setLineDash([5, 4]); ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(bx, by); ctx.stroke(); ctx.setLineDash([]);
      const txt = this.tool === 'xrotate' ? fmt.angle((this.rotAngle(a, b) * 180) / Math.PI) : this.tool === 'xscale' ? `×${this.scaleFactor}` : fmt.len(Math.hypot(b.x - a.x, b.y - a.y));
      label(ctx, (ax + bx) / 2, (ay + by) / 2 - 14, txt, light);
    }
    // lasso path
    if (this.tool === 'lasso' && this.draft.length > 1) {
      let dir = 0;
      const d0 = this.draft[0];
      for (const q of this.draft) { const dx = (q.x - d0.x) * this.cam.scale; if (Math.abs(dx) > 12) { dir = Math.sign(dx); break; } }
      const crossing = dir < 0;
      ctx.beginPath();
      this.draft.forEach((q, i) => { const [x, y] = this.cam.toScreen(q.x, q.y); if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y); });
      ctx.closePath();
      ctx.fillStyle = crossing ? 'rgba(62,224,122,0.10)' : 'rgba(77,163,255,0.10)'; ctx.fill();
      ctx.strokeStyle = crossing ? '#3EE07A' : '#4DA3FF'; ctx.lineWidth = 1.5; ctx.setLineDash(crossing ? [5, 4] : []); ctx.stroke(); ctx.setLineDash([]);
    }
    // rubber band for drag tools
    const g = this.gesture;
    const selDrag = this.tool === 'selbox' || !!g?.box;
    if (g?.kind === 'aim' && g.start && this.hover && (this.tool === 'zoomwin' || selDrag || DRAG_MARKUPS.includes(this.tool))) {
      if (this.tool === 'zoomwin' || selDrag) {
        const [x0, y0] = this.cam.toScreen(g.start.x, g.start.y);
        const [x1, y1] = this.cam.toScreen(this.hover.x, this.hover.y);
        const crossing = selDrag && x1 < x0;
        if (selDrag) { ctx.fillStyle = crossing ? 'rgba(62,224,122,0.10)' : 'rgba(77,163,255,0.10)'; ctx.fillRect(Math.min(x0, x1), Math.min(y0, y1), Math.abs(x1 - x0), Math.abs(y1 - y0)); }
        ctx.strokeStyle = selDrag ? (crossing ? '#3EE07A' : '#4DA3FF') : accent; ctx.lineWidth = 1.5; ctx.setLineDash(crossing || this.tool === 'zoomwin' ? [5, 4] : []);
        ctx.strokeRect(Math.min(x0, x1), Math.min(y0, y1), Math.abs(x1 - x0), Math.abs(y1 - y0));
        ctx.setLineDash([]);
        if (selDrag) {
          ctx.font = '600 11px Roboto, sans-serif'; ctx.textAlign = 'left'; ctx.textBaseline = 'bottom';
          ctx.fillStyle = crossing ? '#3EE07A' : '#4DA3FF';
          ctx.fillText(crossing ? 'Crossing' : 'Window', Math.min(x0, x1) + 4, Math.min(y0, y1) - 4);
        }
      } else {
        drawMarkups(ctx, this.cam, [{ id: 0, kind: this.tool as Markup['kind'], pts: [g.start, this.hover], color: this.settings.markupColor, width: this.settings.markupWidth }]);
      }
    }
    // selected hatches: their boundary, so it is clear what is picked
    if (this.selOutline && this.scene && this.tool === 'select') {
      const o = this.scene.origin;
      ctx.beginPath();
      for (const r of this.selOutline) r.forEach((q, i) => { const [x, y] = this.cam.toScreen(q.x - o[0], q.y - o[1]); if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y); });
      ctx.closePath();
      ctx.globalAlpha = 0.16; ctx.fillStyle = accent; ctx.fill('evenodd'); ctx.globalAlpha = 1;
      ctx.strokeStyle = accent; ctx.lineWidth = 2; ctx.setLineDash([6, 4]); ctx.stroke(); ctx.setLineDash([]);
    }
    // selection
    if (this.selectionBox && this.scene) {
      const s = this.scene;
      const [x0, y0] = this.cam.toScreen(this.selectionBox.min[0] - s.origin[0], this.selectionBox.min[1] - s.origin[1]);
      const [x1, y1] = this.cam.toScreen(this.selectionBox.max[0] - s.origin[0], this.selectionBox.max[1] - s.origin[1]);
      ctx.strokeStyle = accent;
      ctx.setLineDash([4, 3]);
      ctx.lineWidth = 1;
      ctx.strokeRect(Math.min(x0, x1) - 4, Math.min(y0, y1) - 4, Math.abs(x1 - x0) + 8, Math.abs(y1 - y0) + 8);
      ctx.setLineDash([]);
    }
    // grips of the dimension being edited
    if (this.editDimId !== null && this.tool === 'select') {
      const m = this.measurements.find((x) => x.id === this.editDimId);
      if (m) for (const gp of this.gripsOf(m)) {
        const [x, y] = this.cam.toScreen(gp.p.x, gp.p.y);
        ctx.fillStyle = gp.key === 'tp' ? '#4DA3FF' : '#3E8BFF';
        ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.2;
        if (gp.key === 'tp') { ctx.beginPath(); ctx.arc(x, y, 6, 0, Math.PI * 2); ctx.fill(); ctx.stroke(); }
        else { ctx.fillRect(x - 5.5, y - 5.5, 11, 11); ctx.strokeRect(x - 5.5, y - 5.5, 11, 11); }
      }
    }
    // grips of the selected objects: blue squares at vertices, outlined bars at the middles, a circle at a centre
    if ((this.tool === 'select' || this.tool === 'selbox' || this.tool === 'lasso') && this.entGrips.length && !this.layout) {
      if (this.gripPreview) {
        ctx.strokeStyle = accent; ctx.lineWidth = 1.6; ctx.setLineDash([7, 4]);
        for (const line of this.gripPreview.outline) {
          ctx.beginPath();
          line.forEach((q, i) => { const [x, y] = this.cam.toScreen(q.x, q.y); i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); });
          ctx.stroke();
        }
        ctx.setLineDash([]);
      }
      const big = this.pointerKind === 'touch' ? 1.35 : 1;
      this.entGrips.forEach((gp, i) => {
        const [x, y] = this.cam.toScreen(gp.p.x, gp.p.y);
        if (x < -20 || y < -20 || x > this.cam.w + 20 || y > this.cam.h + 20) return;
        const hot = i === this.hotGrip;
        ctx.fillStyle = hot ? '#FF4D4F' : gp.kind === 'segmid' || gp.kind === 'mid' || gp.kind === 'arcmid' ? 'rgba(62,139,255,0.25)' : '#3E8BFF';
        ctx.strokeStyle = hot ? '#fff' : light ? '#0b3f8a' : '#ffffff'; ctx.lineWidth = 1.4;
        const r = 6 * big;
        if (gp.kind === 'center') { ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill(); ctx.stroke(); }
        else if (gp.kind === 'segmid' || gp.kind === 'mid' || gp.kind === 'arcmid') { ctx.fillRect(x - r * 1.25, y - r * 0.6, r * 2.5, r * 1.2); ctx.strokeRect(x - r * 1.25, y - r * 0.6, r * 2.5, r * 1.2); }
        else { ctx.fillRect(x - r, y - r, 2 * r, 2 * r); ctx.strokeRect(x - r, y - r, 2 * r, 2 * r); }
      });
      if (this.gripPreview && this.hover) {
        const [x, y] = this.cam.toScreen(this.hover.x, this.hover.y);
        ctx.strokeStyle = light ? 'rgba(0,0,0,0.6)' : 'rgba(255,255,255,0.7)'; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(x - 18, y); ctx.lineTo(x + 18, y); ctx.moveTo(x, y - 18); ctx.lineTo(x, y + 18); ctx.stroke();
        if (this.hoverSnap) drawSnapMarker(ctx, x, y, this.hoverSnap.kind);
        if (this.gripPreview.label) label(ctx, x + 14, y - 30, this.gripPreview.label, light);
      }
    }
    // cursor + snap marker
    if (this.hover && this.isPointTool()) {
      const [x, y] = this.cam.toScreen(this.hover.x, this.hover.y);
      ctx.strokeStyle = light ? 'rgba(0,0,0,0.55)' : 'rgba(255,255,255,0.6)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(x - 22, y); ctx.lineTo(x - 5, y); ctx.moveTo(x + 5, y); ctx.lineTo(x + 22, y);
      ctx.moveTo(x, y - 22); ctx.lineTo(x, y - 5); ctx.moveTo(x, y + 5); ctx.lineTo(x, y + 22);
      ctx.stroke();
      if (this.hoverSnap) drawSnapMarker(ctx, x, y, this.hoverSnap.kind);
      else ctx.strokeRect(x - 4, y - 4, 8, 8);
      // precise mode: a ring shows the crosshair is waiting for the place button
      if (this.preciseHold && PRECISE_TOOLS.includes(this.tool)) { ctx.strokeStyle = accent; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(x, y, 14, 0, Math.PI * 2); ctx.stroke(); }
    }
    if (this.loupe && this.hover) this.drawLoupe(ctx, light, accent);
  }

  private pointerKind: string = 'mouse';
  /** a magnifier above the finger: what is under the crosshair, two and a half times bigger, with the snap marker */
  private drawLoupe(ctx: CanvasRenderingContext2D, light: boolean, accent: string) {
    const L = this.loupe!, h = this.hover!;
    const [hx, hy] = this.cam.toScreen(h.x, h.y);
    const R = 64, zoom = 2.5, dpr = this.renderer.dpr;
    let cx = L.fx, cy = L.fy - 150;
    if (cy - R < 70) cy = L.fy + 150;                   // near the top: show it under the finger
    cx = Math.min(this.cam.w - R - 8, Math.max(R + 8, cx - (L.fx > this.cam.w / 2 ? 90 : -90)));
    const src = (R / zoom) * dpr;
    ctx.save();
    ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2); ctx.closePath();
    ctx.fillStyle = `rgb(${this.bg.join(',')})`; ctx.fill();
    ctx.clip();
    const sx = hx * dpr - src, sy = hy * dpr - src;
    try {
      ctx.drawImage(this.renderer.canvas, sx, sy, src * 2, src * 2, cx - R, cy - R, 2 * R, 2 * R);
      ctx.drawImage(this.text.canvas, sx, sy, src * 2, src * 2, cx - R, cy - R, 2 * R, 2 * R);
      ctx.drawImage(ctx.canvas, sx, sy, src * 2, src * 2, cx - R, cy - R, 2 * R, 2 * R);
    } catch { /* canvas not ready */ }
    ctx.strokeStyle = accent; ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.moveTo(cx - R, cy); ctx.lineTo(cx - 6, cy); ctx.moveTo(cx + 6, cy); ctx.lineTo(cx + R, cy); ctx.moveTo(cx, cy - R); ctx.lineTo(cx, cy - 6); ctx.moveTo(cx, cy + 6); ctx.lineTo(cx, cy + R); ctx.stroke();
    if (this.hoverSnap) drawSnapMarker(ctx, cx, cy, this.hoverSnap.kind);
    ctx.restore();
    ctx.strokeStyle = light ? 'rgba(0,0,0,0.5)' : 'rgba(255,255,255,0.85)'; ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2); ctx.stroke();
  }

  /** a snapped point for a grip drag: object snaps (end, middle, centre, intersection, perpendicular, nearest), then ORTHO */
  private snapGrip(sx: number, sy: number): { p: P; snap: SnapHit | null } {
    const [wx, wy] = this.cam.toWorld(sx, sy);
    if (this.settings.snapOn && this.snap) {
      const h = this.snap.query(wx, wy, this.settings.snapRadius / this.cam.scale, this.settings.snaps, this.visible, null);
      if (h) return { p: { x: h.x, y: h.y }, snap: h };
    }
    return { p: { x: wx, y: wy }, snap: null };
  }
  /** precise mode: place the point where the crosshair waits */
  placeHover(): boolean {
    if (!this.hover) return false;
    this.commitPoint({ ...this.hover }, { type: 'touch' });
    this.drawOverlay();
    return true;
  }
  /** start a grip drag from outside (a grip picked in the panel) */
  setGrips(g: { p: P; kind: string; ent: number; gi: number }[]) { this.entGrips = g; if (this.hotGrip >= g.length) this.hotGrip = -1; this.gripPreview = null; this.drawOverlay(); }

  /** frames of images with no picture and of references not attached yet */
  private drawRefFrames(ctx: CanvasRenderingContext2D, light: boolean) {
    const s = this.scene;
    if (!s) return;
    const col = light ? 'rgba(60,64,70,0.75)' : 'rgba(201,205,210,0.55)';
    ctx.lineWidth = 1;
    for (const im of s.images ?? []) {
      if (!this.visible[im.layer]) continue;
      if (this.settings.showImages && this.renderer.textures.has(im.path)) continue;
      const c = [[im.x, im.y], [im.x + im.ux, im.y + im.uy], [im.x + im.ux + im.vx, im.y + im.uy + im.vy], [im.x + im.vx, im.y + im.vy]].map(([x, y]) => this.cam.toScreen(x, y));
      ctx.strokeStyle = col;
      ctx.setLineDash([6, 4]);
      ctx.beginPath(); c.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); ctx.closePath(); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(c[0][0], c[0][1]); ctx.lineTo(c[2][0], c[2][1]); ctx.moveTo(c[1][0], c[1][1]); ctx.lineTo(c[3][0], c[3][1]); ctx.stroke();
      ctx.setLineDash([]);
      const w = Math.hypot(c[1][0] - c[0][0], c[1][1] - c[0][1]);
      if (w > 60) label(ctx, (c[0][0] + c[2][0]) / 2, (c[0][1] + c[2][1]) / 2, `🖼 ${baseName(im.path)}`, light);
    }
    for (const x of s.xrefs ?? []) {
      if (this.xrefs.some((o) => o.name === x.name)) continue;
      const [ax, ay] = xrefPoint(x, s);
      const [sx, sy] = this.cam.toScreen(ax, ay);
      ctx.strokeStyle = col; ctx.beginPath(); ctx.arc(sx, sy, 5, 0, Math.PI * 2); ctx.stroke();
      label(ctx, sx, sy - 18, `XREF ${x.name}`, light);
    }
  }

  private drawGrid(ctx: CanvasRenderingContext2D, color: string) {
    const cam = this.cam;
    const targetPx = 60;
    const raw = targetPx / cam.scale;
    const pow = Math.pow(10, Math.floor(Math.log10(raw)));
    const step = [1, 2, 5, 10].map((m) => m * pow).find((s) => s >= raw) ?? raw;
    const { x0, y0, x1, y1 } = cam.view();
    if ((x1 - x0) / step > 400) return;
    ctx.strokeStyle = color;
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = Math.ceil(x0 / step) * step; x <= x1; x += step) { const [sx] = cam.toScreen(x, 0); ctx.moveTo(Math.round(sx) + 0.5, 0); ctx.lineTo(Math.round(sx) + 0.5, cam.h); }
    for (let y = Math.ceil(y0 / step) * step; y <= y1; y += step) { const [, sy] = cam.toScreen(0, y); ctx.moveTo(0, Math.round(sy) + 0.5); ctx.lineTo(cam.w, Math.round(sy) + 0.5); }
    ctx.stroke();
  }

  /** small picture of the whole drawing for the recent-files list */
  thumbnail(maxPx = 320): string | null {
    const s = this.scene;
    const g = this.renderer.main;
    if (!s || !g || this.layout) return null;
    const saved = this.cam.snapshot();
    const e = contentExtents(s, this.visible);
    const cw = this.cam.w, ch = this.cam.h;
    let bw = cw, bh = cw * 0.75;
    if (bh > ch) { bh = ch; bw = ch / 0.75; }
    const ins = { left: (cw - bw) / 2, right: (cw - bw) / 2, top: (ch - bh) / 2, bottom: (ch - bh) / 2 };
    this.cam.fit(e.minX, e.minY, e.maxX, e.maxY, 8, ins);
    const st = this.style();
    this.renderer.clear(st.background);
    this.renderer.draw(g, this.cam, st, this.visible, null, this.settings.showImages);
    const dpr = this.renderer.dpr;
    const c = document.createElement('canvas');
    c.width = maxPx;
    c.height = Math.round(maxPx * 0.75);
    c.getContext('2d')!.drawImage(this.renderer.canvas, ins.left * dpr, ins.top * dpr, bw * dpr, bh * dpr, 0, 0, c.width, c.height);
    this.cam.restore(saved);
    this.render();
    return c.toDataURL('image/jpeg', 0.75);
  }

  /** composite picture of the current view */
  snapshot(): HTMLCanvasElement {
    this.interacting = false;
    this.render();
    const W = this.renderer.canvas.width, H = this.renderer.canvas.height;
    const c = document.createElement('canvas');
    c.width = W; c.height = H;
    const x = c.getContext('2d')!;
    x.drawImage(this.renderer.canvas, 0, 0);
    x.drawImage(this.text.canvas, 0, 0);
    const hv = this.hover; this.hover = null; this.drawOverlay();
    x.drawImage(this.overlay.canvas, 0, 0);
    this.hover = hv; this.drawOverlay();
    return c;
  }
}

// ------------------------------------------------------------------ helpers
export function baseName(p: string) { return (p || '').split(/[\\/]/).pop() || p; }

/** insertion point of a reference in this scene's relative coordinates */
export function xrefPoint(x: CadXref, s: CadScene): [number, number] { return [x.m[4] - s.origin[0], x.m[5] - s.origin[1]]; }

/** a reference drawing moved into the host drawing's coordinates, as an overlay scene */
export function placeXref(x: CadScene, m: number[], hostOrigin: [number, number], prefix: string): CadScene {
  const [a, b, c, d, e, f] = m;
  const ox = x.origin[0], oy = x.origin[1];
  const tx = (px: number, py: number): [number, number] => {
    const X = px + ox, Y = py + oy;
    return [a * X + c * Y + e - hostOrigin[0], b * X + d * Y + f - hostOrigin[1]];
  };
  const segs = new Float32Array(x.segs.length);
  for (let i = 0; i < x.segs.length; i += 2) { const [X, Y] = tx(x.segs[i], x.segs[i + 1]); segs[i] = X; segs[i + 1] = Y; }
  const tri = new Float32Array(x.triPos.length);
  for (let i = 0; i < x.triPos.length; i += 2) { const [X, Y] = tx(x.triPos[i], x.triPos[i + 1]); tri[i] = X; tri[i + 1] = Y; }
  const sx = Math.hypot(a, b), rotA = Math.atan2(b, a), det = a * d - b * c;
  const texts = x.texts.map((t) => {
    const [X, Y] = tx(t.x, t.y);
    return { ...t, x: X, y: Y, h: t.h * Math.sqrt(Math.abs(det)), rot: t.rot + rotA, boxW: t.boxW * sx };
  });
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const [px, py] of [[x.extents.minX, x.extents.minY], [x.extents.maxX, x.extents.minY], [x.extents.minX, x.extents.maxY], [x.extents.maxX, x.extents.maxY]]) {
    const [X, Y] = tx(px, py); minX = Math.min(minX, X); maxX = Math.max(maxX, X); minY = Math.min(minY, Y); maxY = Math.max(maxY, Y);
  }
  return {
    ...x, name: prefix, origin: hostOrigin, segs, triPos: tri, texts, images: [], xrefs: [], layouts: [],
    segItems: new Uint32Array(x.segItems.length).fill(0xffffffff),
    layers: x.layers.map((l) => ({ ...l, name: `${prefix}|${l.name}` })),
    extents: { minX, minY, maxX, maxY },
  };
}

export function label(ctx: CanvasRenderingContext2D, x: number, y: number, s: string, light: boolean) {
  ctx.direction = 'ltr';
  ctx.font = '600 12px Roboto, "Noto Sans Arabic", sans-serif';
  const w = ctx.measureText(s).width + 12;
  ctx.fillStyle = light ? 'rgba(255,255,255,0.92)' : 'rgba(14,15,16,0.88)';
  ctx.strokeStyle = light ? 'rgba(0,0,0,0.25)' : 'rgba(201,205,210,0.35)';
  ctx.lineWidth = 1;
  roundRect(ctx, x - w / 2, y - 11, w, 22, 6);
  ctx.fill(); ctx.stroke();
  ctx.fillStyle = light ? '#111' : '#F2F3F4';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(s, x, y + 0.5);
}
function smallLabel(ctx: CanvasRenderingContext2D, x: number, y: number, s: string, light: boolean) {
  ctx.direction = 'ltr';
  ctx.font = '600 11px Roboto, "Noto Sans Arabic", sans-serif';
  const w = ctx.measureText(s).width + 10;
  ctx.fillStyle = light ? 'rgba(255,255,255,0.9)' : 'rgba(14,15,16,0.82)';
  roundRect(ctx, x - w / 2, y - 9, w, 18, 5);
  ctx.fill();
  ctx.fillStyle = light ? '#111' : '#F2F3F4';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(s, x, y + 0.5);
}
function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function drawSnapMarker(ctx: CanvasRenderingContext2D, x: number, y: number, k: SnapKind) {
  ctx.strokeStyle = '#3EE07A';
  ctx.lineWidth = 2;
  ctx.beginPath();
  if (k === 'end') ctx.rect(x - 6, y - 6, 12, 12);
  else if (k === 'mid') { ctx.moveTo(x, y - 7); ctx.lineTo(x + 7, y + 5); ctx.lineTo(x - 7, y + 5); ctx.closePath(); }
  else if (k === 'center') ctx.arc(x, y, 7, 0, Math.PI * 2);
  else if (k === 'inter') { ctx.moveTo(x - 6, y - 6); ctx.lineTo(x + 6, y + 6); ctx.moveTo(x + 6, y - 6); ctx.lineTo(x - 6, y + 6); }
  else if (k === 'perp') { ctx.moveTo(x - 6, y + 6); ctx.lineTo(x + 6, y + 6); ctx.moveTo(x - 6, y + 6); ctx.lineTo(x - 6, y - 6); ctx.moveTo(x - 6, y); ctx.lineTo(x, y); ctx.lineTo(x, y + 6); }
  else { ctx.moveTo(x - 6, y - 6); ctx.lineTo(x + 6, y - 6); ctx.lineTo(x - 6, y + 6); ctx.lineTo(x + 6, y + 6); ctx.closePath(); }
  ctx.stroke();
}

/** text of a measurement: main value and a detail line */
export function measureText(m: Measurement, fmt: Formatter, origin: [number, number], perimeterWord = 'P'): [string, string] {
  if (m.kind === 'dist') {
    const [a, b] = m.pts;
    const d = Math.hypot(b.x - a.x, b.y - a.y);
    return [fmt.len(d), `ΔX ${fmt.coord(fmt.lenValue(b.x - a.x))}   ΔY ${fmt.coord(fmt.lenValue(b.y - a.y))}   ∠ ${fmt.angle((Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI)}`];
  }
  if (m.kind === 'chain') return [fmt.len(polyPerimeter(m.pts, false)), `${m.pts.length - 1} × ─`];
  if (m.kind === 'dimlin' || m.kind === 'dimali') { const d = dimGeom(m); return [fmt.len(d.value), m.kind === 'dimlin' ? (d.horizontal ? 'H' : 'V') : '']; }
  if (m.kind === 'dimang') return [fmt.angle(angleDeg(m.pts[0], m.pts[1], m.pts[2])), ''];
  if (m.kind === 'dimrad') return [`${m.arc ? 'R' : 'Ø'} ${fmt.len(m.arc ? (m.r ?? 0) : (m.r ?? 0) * 2)}`, ''];
  if (m.kind === 'area') return [fmt.area(polyArea(m.pts)), `${perimeterWord}: ${fmt.len(polyPerimeter(m.pts))}`];
  if (m.kind === 'angle') return [fmt.angle(angleDeg(m.pts[0], m.pts[1], m.pts[2])), ''];
  if (m.kind === 'radius') {
    const r = m.r ?? 0;
    return [`R ${fmt.len(r)}`, `Ø ${fmt.len(r * 2)}${m.arc ? '' : `   ${fmt.area(Math.PI * r * r)}`}`];
  }
  const p = m.pts[0];
  return [`X ${fmt.coord(p.x + origin[0])}`, `Y ${fmt.coord(p.y + origin[1])}`];
}

function drawMeasurements(ctx: CanvasRenderingContext2D, cam: Camera2D, ms: Measurement[], fmt: Formatter, light: boolean, col: string, origin: [number, number], labels0: boolean) {
  let labels = labels0;
  // labels stay small, skip measurements that are tiny on screen, and never pile on each other
  const taken: [number, number, number, number][] = [];
  const label = (c: CanvasRenderingContext2D, x: number, y: number, t: string, lt: boolean) => {
    c.font = '600 11px Roboto, "Noto Sans Arabic", sans-serif';
    const w = c.measureText(t).width + 10, h = 18;
    const r: [number, number, number, number] = [x - w / 2, y - h / 2, x + w / 2, y + h / 2];
    if (taken.some((q) => r[0] < q[2] && r[2] > q[0] && r[1] < q[3] && r[3] > q[1])) return;
    taken.push(r);
    smallLabel(c, x, y, t, lt);
  };
  for (const m of ms) {
    const s = m.pts.map((p) => cam.toScreen(p.x, p.y));
    let sx0 = Infinity, sy0 = Infinity, sx1 = -Infinity, sy1 = -Infinity;
    for (const [x, y] of s) { sx0 = Math.min(sx0, x); sx1 = Math.max(sx1, x); sy0 = Math.min(sy0, y); sy1 = Math.max(sy1, y); }
    const big = m.kind === 'coord' || m.kind === 'radius' ? (m.r ?? 1) * cam.scale >= 14 || m.kind === 'coord' : Math.max(sx1 - sx0, sy1 - sy0) >= 28;
    labels = labels0 && big;
    ctx.strokeStyle = col;
    ctx.fillStyle = col;
    ctx.lineWidth = 1.6;
    if (m.kind === 'coord') {
      const [x, y] = s[0];
      ctx.beginPath(); ctx.arc(x, y, 4, 0, Math.PI * 2); ctx.fill();
      if (labels) label(ctx, x, y - 18, `X ${fmt.coord(m.pts[0].x + origin[0])}  Y ${fmt.coord(m.pts[0].y + origin[1])}`, light);
      continue;
    }
    if (m.kind === 'radius') {
      const [c, q] = s;
      const rpx = (m.r ?? 0) * cam.scale;
      ctx.setLineDash([5, 4]);
      ctx.beginPath(); ctx.arc(c[0], c[1], rpx, 0, Math.PI * 2); ctx.stroke();
      ctx.setLineDash([]);
      ctx.beginPath(); ctx.moveTo(c[0], c[1]); ctx.lineTo(q[0], q[1]); ctx.stroke();
      ctx.beginPath(); ctx.arc(c[0], c[1], 3, 0, Math.PI * 2); ctx.fill();
      if (labels) label(ctx, (c[0] + q[0]) / 2, (c[1] + q[1]) / 2 - 14, `R ${fmt.len(m.r ?? 0)}`, light);
      continue;
    }
    ctx.beginPath();
    s.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    if (m.kind === 'area') { ctx.closePath(); ctx.globalAlpha = 0.14; ctx.fill(); ctx.globalAlpha = 1; }
    ctx.stroke();
    for (const [x, y] of s) { ctx.beginPath(); ctx.arc(x, y, 3, 0, Math.PI * 2); ctx.fill(); }
    if (!labels) continue;
    if (m.kind === 'dist') {
      const [a, b] = m.pts;
      label(ctx, (s[0][0] + s[1][0]) / 2, (s[0][1] + s[1][1]) / 2 - 14, fmt.len(Math.hypot(b.x - a.x, b.y - a.y)), light);
    } else if (m.kind === 'chain') {
      const e = s[s.length - 1];
      label(ctx, e[0], e[1] - 18, `Σ ${fmt.len(polyPerimeter(m.pts, false))}`, light);
    } else if (m.kind === 'area') {
      const cx = s.reduce((a, p) => a + p[0], 0) / s.length, cy = s.reduce((a, p) => a + p[1], 0) / s.length;
      label(ctx, cx, cy, fmt.area(polyArea(m.pts)), light);
    } else if (m.kind === 'angle') {
      const [, b] = s;
      label(ctx, b[0], b[1] - 18, fmt.angle(angleDeg(m.pts[0], m.pts[1], m.pts[2])), light);
    }
  }
}

function drawMarkups(ctx: CanvasRenderingContext2D, cam: Camera2D, ms: Markup[], selId: number | null = null) {
  for (const m of ms) {
    ctx.strokeStyle = m.color;
    ctx.fillStyle = m.color;
    ctx.lineWidth = m.width;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    const s = m.pts.map((p) => cam.toScreen(p.x, p.y));
    if (m.kind === 'pen' || m.kind === 'hl') {
      if (m.kind === 'hl') { ctx.globalAlpha = 0.32; ctx.lineCap = 'butt'; }
      ctx.beginPath();
      s.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
      ctx.stroke();
      ctx.globalAlpha = 1;
    } else if (m.kind === 'line') {
      const [[x0, y0], [x1, y1]] = s;
      ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke();
    } else if (m.kind === 'rect') {
      const [[x0, y0], [x1, y1]] = s;
      ctx.strokeRect(Math.min(x0, x1), Math.min(y0, y1), Math.abs(x1 - x0), Math.abs(y1 - y0));
    } else if (m.kind === 'ellipse') {
      const [[x0, y0], [x1, y1]] = s;
      ctx.beginPath(); ctx.ellipse((x0 + x1) / 2, (y0 + y1) / 2, Math.abs(x1 - x0) / 2, Math.abs(y1 - y0) / 2, 0, 0, Math.PI * 2); ctx.stroke();
    } else if (m.kind === 'cloud') {
      const [[x0, y0], [x1, y1]] = s;
      cloud(ctx, Math.min(x0, x1), Math.min(y0, y1), Math.abs(x1 - x0), Math.abs(y1 - y0));
    } else if (m.kind === 'arrow') {
      const [[x0, y0], [x1, y1]] = s;
      ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke();
      const a = Math.atan2(y1 - y0, x1 - x0), L = 10 + m.width * 2;
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x1 - L * Math.cos(a - 0.4), y1 - L * Math.sin(a - 0.4));
      ctx.lineTo(x1 - L * Math.cos(a + 0.4), y1 - L * Math.sin(a + 0.4));
      ctx.closePath(); ctx.fill();
    } else if (m.kind === 'note') {
      const [x, y] = s[0];
      ctx.font = '600 14px "OWLCAD Arabic", Roboto, "Noto Sans Arabic", sans-serif';
      ctx.direction = 'inherit';
      const lines = (m.text ?? '').split('\n');
      const w = Math.max(...lines.map((l) => ctx.measureText(l).width)) + 16;
      const h = lines.length * 18 + 10;
      ctx.globalAlpha = 0.92;
      ctx.fillStyle = '#1F2124';
      roundRect(ctx, x, y - h, w, h, 6);
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.strokeStyle = m.color; ctx.lineWidth = 2; ctx.stroke();
      ctx.beginPath(); ctx.arc(x, y, 4, 0, Math.PI * 2); ctx.fillStyle = m.color; ctx.fill();
      ctx.fillStyle = '#F2F3F4';
      ctx.textAlign = 'left'; ctx.textBaseline = 'top';
      lines.forEach((l, i) => ctx.fillText(l, x + 8, y - h + 6 + i * 18));
    }
    if (m.id === selId && s.length) {
      // the picked markup: a dashed box around it
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (const [x, y] of s) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
      if (m.kind === 'note') { y0 -= 40; x1 += 80; }
      ctx.save(); ctx.setLineDash([6, 4]); ctx.lineWidth = 1.5; ctx.strokeStyle = '#FFC94A'; ctx.globalAlpha = 1;
      ctx.strokeRect(x0 - 8, y0 - 8, x1 - x0 + 16, y1 - y0 + 16); ctx.restore();
    }
  }
}

function cloud(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number) {
  const r = Math.max(6, Math.min(16, Math.min(w, h) / 6));
  ctx.beginPath();
  const edge = (x0: number, y0: number, x1: number, y1: number) => {
    const L = Math.hypot(x1 - x0, y1 - y0);
    const n = Math.max(1, Math.round(L / (r * 1.6)));
    const ang = Math.atan2(y1 - y0, x1 - x0);
    for (let i = 0; i < n; i++) {
      const cx = x0 + ((i + 0.5) / n) * (x1 - x0), cy = y0 + ((i + 0.5) / n) * (y1 - y0);
      const rr = L / n / 2;
      ctx.arc(cx, cy, rr, ang + Math.PI, ang, false);
    }
  };
  edge(x, y, x + w, y); edge(x + w, y, x + w, y + h); edge(x + w, y + h, x, y + h); edge(x, y + h, x, y);
  ctx.stroke();
}

function simplify(pts: P[], tol: number): P[] {
  if (pts.length < 3) return pts;
  const out = [pts[0]];
  for (let i = 1; i < pts.length; i++) {
    const l = out[out.length - 1];
    if (Math.hypot(pts[i].x - l.x, pts[i].y - l.y) > tol) out.push(pts[i]);
  }
  return out;
}

export { fmtNum };

/** geometry of a linear (horizontal / vertical by the third point) or aligned dimension */
export function dimGeom(m: Measurement) {
  const [a, b, c] = m.pts;
  if (m.kind === 'dimlin') {
    const dx = Math.abs(b.x - a.x), dy = Math.abs(b.y - a.y);
    const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
    // the side the user pulls to decides: pulled up/down → horizontal, left/right → vertical
    const horizontal = c ? Math.abs(c.y - my) * Math.max(dx, 1e-9) >= Math.abs(c.x - mx) * Math.max(dy, 1e-9) * 0.5 : dx >= dy;
    if (horizontal) { const y = c ? c.y : Math.max(a.y, b.y); return { p1: { x: a.x, y }, p2: { x: b.x, y }, value: dx, horizontal: true }; }
    const x = c ? c.x : Math.max(a.x, b.x);
    return { p1: { x, y: a.y }, p2: { x, y: b.y }, value: dy, horizontal: false };
  }
  const L = Math.hypot(b.x - a.x, b.y - a.y) || 1e-9;
  const nx = -(b.y - a.y) / L, ny = (b.x - a.x) / L;
  const off = c ? (c.x - a.x) * nx + (c.y - a.y) * ny : 0;
  return { p1: { x: a.x + nx * off, y: a.y + ny * off }, p2: { x: b.x + nx * off, y: b.y + ny * off }, value: L, horizontal: false };
}

function arrowHead(ctx: CanvasRenderingContext2D, x: number, y: number, ang: number, kind: AppSettings['dimArrow'], size: number) {
  if (kind === 'tick') {
    const a = ang + Math.PI / 4, L = size * 0.7;
    ctx.beginPath(); ctx.moveTo(x - L * Math.cos(a), y - L * Math.sin(a)); ctx.lineTo(x + L * Math.cos(a), y + L * Math.sin(a)); ctx.stroke();
  } else if (kind === 'dot') {
    ctx.beginPath(); ctx.arc(x, y, size * 0.28, 0, Math.PI * 2); ctx.fill();
  } else {
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x - size * Math.cos(ang - 0.3), y - size * Math.sin(ang - 0.3));
    ctx.lineTo(x - size * Math.cos(ang + 0.3), y - size * Math.sin(ang + 0.3));
    ctx.closePath(); ctx.fill();
  }
}

function dimText(ctx: CanvasRenderingContext2D, x: number, y: number, ang: number, s: string, px: number, color: string, light: boolean, gap = 3) {
  if (px < 3) return;
  let a = ang;
  if (a > Math.PI / 2) a -= Math.PI; else if (a < -Math.PI / 2) a += Math.PI;
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(a);
  ctx.direction = 'ltr';
  ctx.font = `600 ${px}px Roboto, "Noto Sans Arabic", sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'bottom';
  const w = ctx.measureText(s).width;
  ctx.fillStyle = light ? 'rgba(255,255,255,0.78)' : 'rgba(14,15,16,0.72)';
  ctx.fillRect(-w / 2 - 3, -px - gap - 1, w + 6, px + 3);
  ctx.fillStyle = color;
  ctx.fillText(s, 0, -gap);
  ctx.restore();
}

/** dimensions drawn the CAD way: extension lines, dimension line, arrows and text */
function drawDims(ctx: CanvasRenderingContext2D, cam: Camera2D, ms: Measurement[], fmt0: Formatter, light: boolean, st0: AppSettings, activeId: number | null = null, ds0?: DimStyle, selIds?: Set<number>, styleOf?: (name: string) => FileDimStyle | undefined) {
  const col = st0.dimColor || st0.accent;
  const color = light && /^#4DD0E1$/i.test(col) ? '#00838F' : col;
  for (const m of ms) {
    // a dimension drawn with one of the file's styles takes its sizes, arrows, decimals and factor
    const fs = m.style && styleOf ? styleOf(m.style) : undefined;
    const ds = fs ?? ds0;
    const st: AppSettings = fs ? { ...st0, dimArrow: fs.arrow ?? st0.dimArrow, dimDecimals: fs.dec ?? st0.dimDecimals, dimScale: fs.lfac ?? st0.dimScale } : st0;
    const fmt = st.dimDecimals >= 0 ? new Formatter(fmt0.drawingUnits, fmt0.mpu, { ...fmt0.o, decimals: st.dimDecimals }) : fmt0;
    const unitSuffix = fmt.unit ? ` ${fmt.unit}` : '';
    const lenTxt = (v: number) => { const s = fmt.len(v * (st.dimScale || 1)); return !st.dimShowUnit && unitSuffix && s.endsWith(unitSuffix) ? s.slice(0, -unitSuffix.length) : s; };
    const label = (mm: Measurement, measured: string) => (mm.text ? mm.text.replace('<>', measured) : measured);
    const at = (mm: Measurement, x: number, y: number): [number, number] => (mm.tp ? cam.toScreen(mm.tp.x, mm.tp.y) : [x, y]);
    // sizes: in the drawing (they grow and shrink with zoom, like CAD) or fixed on screen
    const world = (st.dimSize === 'drawing' || !!fs) && !!ds;
    const K = st0.dimOverall > 0 ? st0.dimOverall : 1; // DIMSCALE
    const px = world ? Math.max(2, ds!.txt * K * cam.scale) : st.dimTextPx * K;
    const head = world ? Math.max(2, ds!.asz * K * cam.scale) : Math.max(7, px * 0.75);
    const exoPx = world ? ds!.exo * K * cam.scale : 3 * K, exePx = world ? ds!.exe * K * cam.scale : 6 * K;
    const gapPx = world ? ds!.gap * K * cam.scale : 3 * K;
    const active = m.id === activeId || !!selIds?.has(m.id);
    ctx.strokeStyle = color; ctx.fillStyle = color; ctx.lineWidth = active ? 2.4 : 1.2; ctx.lineCap = 'round';
    if (m.kind === 'dimlin' || m.kind === 'dimali') {
      if (m.pts.length < 3) continue;
      const g = dimGeom(m);
      const [a, b] = m.pts;
      const S = (q: P) => cam.toScreen(q.x, q.y);
      const [ax, ay] = S(a), [bx, by] = S(b), [p1x, p1y] = S(g.p1), [p2x, p2y] = S(g.p2);
      const ext = (x0: number, y0: number, x1: number, y1: number) => {
        const L = Math.hypot(x1 - x0, y1 - y0);
        if (L < 1) return;
        const ux = (x1 - x0) / L, uy = (y1 - y0) / L;
        ctx.beginPath(); ctx.moveTo(x0 + ux * exoPx, y0 + uy * exoPx); ctx.lineTo(x1 + ux * exePx, y1 + uy * exePx); ctx.stroke();
      };
      ctx.globalAlpha = 0.85; ext(ax, ay, p1x, p1y); ext(bx, by, p2x, p2y); ctx.globalAlpha = 1;
      ctx.beginPath(); ctx.moveTo(p1x, p1y); ctx.lineTo(p2x, p2y); ctx.stroke();
      const ang = Math.atan2(p2y - p1y, p2x - p1x);
      arrowHead(ctx, p2x, p2y, ang, st.dimArrow, head);
      arrowHead(ctx, p1x, p1y, ang + Math.PI, st.dimArrow, head);
      const [tx, ty] = at(m, (p1x + p2x) / 2, (p1y + p2y) / 2);
      dimText(ctx, tx, ty, ang, label(m, lenTxt(g.value)), px, color, light, gapPx);
    } else if (m.kind === 'dimang') {
      if (m.pts.length < 3) continue;
      const [a, v, c] = m.pts.map((q) => cam.toScreen(q.x, q.y));
      const r = Math.max(24, Math.min(Math.hypot(a[0] - v[0], a[1] - v[1]), Math.hypot(c[0] - v[0], c[1] - v[1])) * 0.6);
      let a1 = Math.atan2(a[1] - v[1], a[0] - v[0]), a2 = Math.atan2(c[1] - v[1], c[0] - v[0]);
      let d = a2 - a1; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI;
      if (d < 0) { const tmp = a1; a1 = a2; a2 = tmp; d = -d; }
      ctx.globalAlpha = 0.85;
      ctx.beginPath(); ctx.moveTo(v[0], v[1]); ctx.lineTo(a[0], a[1]); ctx.moveTo(v[0], v[1]); ctx.lineTo(c[0], c[1]); ctx.stroke();
      ctx.globalAlpha = 1;
      ctx.beginPath(); ctx.arc(v[0], v[1], r, a1, a1 + d); ctx.stroke();
      arrowHead(ctx, v[0] + r * Math.cos(a1 + d), v[1] + r * Math.sin(a1 + d), a1 + d + Math.PI / 2, st.dimArrow, head);
      arrowHead(ctx, v[0] + r * Math.cos(a1), v[1] + r * Math.sin(a1), a1 - Math.PI / 2, st.dimArrow, head);
      const mid = a1 + d / 2;
      const [tx, ty] = at(m, v[0] + (r + 4) * Math.cos(mid), v[1] + (r + 4) * Math.sin(mid));
      dimText(ctx, tx, ty, mid + Math.PI / 2, label(m, fmt.angle(angleDeg(m.pts[0], m.pts[1], m.pts[2]))), px, color, light, gapPx);
    } else if (m.kind === 'dimrad') {
      const [c, q] = m.pts.map((p) => cam.toScreen(p.x, p.y));
      const ang = Math.atan2(q[1] - c[1], q[0] - c[0]);
      const r = (m.r ?? 0) * cam.scale;
      const startX = m.arc ? c[0] : c[0] - r * Math.cos(ang), startY = m.arc ? c[1] : c[1] - r * Math.sin(ang);
      ctx.beginPath(); ctx.moveTo(startX, startY); ctx.lineTo(q[0], q[1]); ctx.stroke();
      arrowHead(ctx, q[0], q[1], ang, st.dimArrow, head);
      if (!m.arc) arrowHead(ctx, startX, startY, ang + Math.PI, st.dimArrow, head);
      if (m.arc) { ctx.beginPath(); ctx.arc(c[0], c[1], 2.5, 0, Math.PI * 2); ctx.fill(); }
      const txt = m.arc ? `R ${lenTxt(m.r ?? 0)}` : `Ø ${lenTxt((m.r ?? 0) * 2)}`;
      const [tx, ty] = at(m, (startX + q[0]) / 2, (startY + q[1]) / 2);
      dimText(ctx, tx, ty, ang, label(m, txt), px, color, light, gapPx);
    }
  }
}

function circleOf3(a: P, b: P, c: P): { c: P; r: number } | null {
  const d = 2 * (a.x * (b.y - c.y) + b.x * (c.y - a.y) + c.x * (a.y - b.y));
  if (Math.abs(d) < 1e-12) return null;
  const a2 = a.x * a.x + a.y * a.y, b2 = b.x * b.x + b.y * b.y, c2 = c.x * c.x + c.y * c.y;
  const x = (a2 * (b.y - c.y) + b2 * (c.y - a.y) + c2 * (a.y - b.y)) / d;
  const y = (a2 * (c.x - b.x) + b2 * (a.x - c.x) + c2 * (b.x - a.x)) / d;
  return { c: { x, y }, r: Math.hypot(a.x - x, a.y - y) };
}
