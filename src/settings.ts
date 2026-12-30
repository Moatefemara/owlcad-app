declare const __APP_VERSION__: string;
/** Every user-adjustable option of OWLCAD, with defaults and migration from 2.0. */
import type { SnapKind } from './viewer2d/SnapIndex';
import { loadSetting, saveSetting } from './platform/storage';

export type Lang = 'ar' | 'en';
export type UiTheme = 'graphite' | 'midnight' | 'light';
export type DrawingBg = 'dark' | 'charcoal' | 'light' | 'blueprint' | 'custom';
export type ColorMode = 'drawn' | 'layer' | 'mono' | 'gray';
export type LwMode = 'file' | 'on' | 'off';
export type UnitChoice = 'auto' | 'mm' | 'cm' | 'm' | 'in' | 'ft';
export type AreaChoice = 'auto' | 'mm2' | 'cm2' | 'm2' | 'ft2';
export type ToolbarId = 'qto' | 'select' | 'draw' | 'modify' | 'measure' | 'dims' | 'markup' | 'layers' | 'display' | 'command' | 'find' | 'layouts' | 'refs' | 'export' | 'extents' | 'settings';

export const TOOLBAR_ALL: ToolbarId[] = ['select', 'draw', 'modify', 'measure', 'dims', 'qto', 'markup', 'layers', 'display', 'command', 'find', 'layouts', 'refs', 'export', 'extents', 'settings'];
export const TOOLBAR_MAX = 8;

export interface AppSettings {
  v: number;
  lang: Lang;
  uiTheme: UiTheme;
  accent: string;
  bg: DrawingBg;
  bgCustom: string;
  colorMode: ColorMode;
  lineWidth: number;
  lwMode: LwMode;
  lwScale: number;
  linetypes: boolean;
  ltScale: number;
  showText: boolean;
  textScale: number;
  showFills: boolean;
  /** hatch patterns and solid hatches on screen (HATCH display) */
  showHatches: boolean;
  fillOpacity: number;
  showImages: boolean;
  grid: boolean;
  snapOn: boolean;
  snaps: Record<SnapKind, boolean>;
  snapRadius: number;
  units: UnitChoice;
  decimals: number; // -1 auto
  areaUnit: AreaChoice;
  angleDecimals: number;
  aimOffset: number;
  doubleTapZoom: boolean;
  haptics: boolean;
  toolbar: ToolbarId[];
  markupColor: string;
  markupWidth: number;
  dimArrow: 'arrow' | 'tick' | 'dot';
  dimTextPx: number;
  dimColor: string;
  reopenLast: boolean;
  bimBg: 'dark' | 'light' | 'sky';
  bimColors: 'auto' | 'file' | 'clay';
  bimMode: 'shaded' | 'edges' | 'realistic' | 'wire' | 'xray';
  bimGrid: boolean;
  /** soft contact shadows (ambient occlusion) in 3D */
  bimAO: boolean;
  /** magnifier above the finger while placing points and dragging grips */
  loupe: boolean;
  /** precise placing: the crosshair stays when the finger lifts, a button places the point */
  preciseMode: boolean;
  /** last version whose What's new was shown */
  seenVersion: string;
  bimCube: boolean;
  railCollapsed: boolean;
  /** properties panel of the selection shown (CAD and 3D) */
  propsOpen: boolean;
  /** picking adds to the selection (AutoCAD PICKADD) */
  pickAdd: boolean;
  dimDecimals: number; // -1 = like measurements
  dimScale: number;
  /** DIMSCALE: overall size of OWLCAD dimension text, arrows and gaps */
  dimOverall: number;
  dimShowUnit: boolean;
  dimSize: 'drawing' | 'screen';
}

export const ACCENTS = ['#DADDE1', '#8E959D', '#FFD166', '#FF9F43', '#4DD0E1', '#3EE07A', '#4DA3FF', '#FF5D5D', '#B388FF'];
export const MARKUP_COLORS = ['#FF4D4F', '#FF9F43', '#FFD166', '#3EE07A', '#4DD0E1', '#4DA3FF', '#B388FF', '#F2F3F4', '#111214'];

export const DEFAULTS: AppSettings = {
  v: 7,
  lang: 'ar',
  uiTheme: 'graphite',
  accent: '#DADDE1',
  bg: 'dark',
  bgCustom: '#202326',
  colorMode: 'drawn',
  lineWidth: 1.25,
  lwMode: 'on',
  lwScale: 1,
  linetypes: true,
  ltScale: 1,
  showText: true,
  textScale: 1,
  showFills: true,
  showHatches: true,
  fillOpacity: 1,
  showImages: true,
  grid: false,
  snapOn: true,
  snaps: { end: true, mid: true, center: true, inter: true, near: false, perp: true },
  snapRadius: 18,
  units: 'auto',
  decimals: -1,
  areaUnit: 'auto',
  angleDecimals: 2,
  aimOffset: 64,
  doubleTapZoom: true,
  haptics: true,
  toolbar: ['select', 'draw', 'modify', 'dims', 'measure', 'qto', 'markup', 'display'],
  markupColor: '#FF4D4F',
  markupWidth: 2.5,
  dimArrow: 'arrow',
  dimTextPx: 13,
  dimColor: '#4DD0E1',
  reopenLast: false,
  bimBg: 'sky',
  bimColors: 'auto',
  bimMode: 'realistic',
  bimGrid: true,
  bimAO: true,
  loupe: true,
  preciseMode: false,
  seenVersion: typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : '',
  bimCube: true,
  railCollapsed: true,
  propsOpen: true,
  pickAdd: true,
  dimDecimals: -1,
  dimScale: 1,
  dimOverall: 1,
  dimShowUnit: true,
  dimSize: 'drawing',
};

export const BACKGROUNDS: Record<Exclude<DrawingBg, 'custom'>, [number, number, number]> = {
  dark: [14, 15, 16],
  charcoal: [38, 41, 45],
  light: [250, 250, 248],
  blueprint: [16, 36, 64],
};

export function hexToRgb(h: string): [number, number, number] {
  const m = /^#?([0-9a-f]{6})$/i.exec(h.trim());
  if (!m) return [14, 15, 16];
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export function bgColor(s: Pick<AppSettings, 'bg' | 'bgCustom'>): [number, number, number] {
  return s.bg === 'custom' ? hexToRgb(s.bgCustom) : BACKGROUNDS[s.bg];
}
export function isLightRgb([r, g, b]: [number, number, number]) {
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 140;
}

/** Fills in missing keys and drops unknown ones, so an old or hand-edited file never breaks the app. */
export function sanitize(raw: any): AppSettings {
  const s: any = { ...DEFAULTS };
  if (!raw || typeof raw !== 'object') return s;
  for (const k of Object.keys(DEFAULTS) as (keyof AppSettings)[]) {
    const d = DEFAULTS[k];
    const v = raw[k];
    if (v === undefined || v === null) continue;
    if (typeof d === 'number' && typeof v === 'number' && Number.isFinite(v)) s[k] = v;
    else if (typeof d === 'boolean' && typeof v === 'boolean') s[k] = v;
    else if (typeof d === 'string' && typeof v === 'string') s[k] = v;
    else if (k === 'snaps' && typeof v === 'object') s.snaps = { ...DEFAULTS.snaps, ...pickBools(v) };
    else if (k === 'toolbar' && Array.isArray(v)) {
      const t = v.filter((x: any) => TOOLBAR_ALL.includes(x));
      s.toolbar = [...new Set(t)].slice(0, TOOLBAR_MAX);
      if (!s.toolbar.length) s.toolbar = DEFAULTS.toolbar.slice();
    }
  }
  const oneOf = <T extends string>(v: string, all: T[], d: T) => (all.includes(v as T) ? (v as T) : d);
  // 2.3: drawing, editing and dimensions on the main bar
  if (typeof raw.v === 'number' && raw.v < 4 && Array.isArray(s.toolbar)) {
    const old = ['select', 'measure', 'markup', 'layers', 'display', 'command'];
    if (s.toolbar.join() === old.join()) s.toolbar = DEFAULTS.toolbar.slice();
    else for (const id of ['dims', 'modify', 'draw'] as ToolbarId[]) if (!s.toolbar.includes(id)) { if (s.toolbar.length >= TOOLBAR_MAX) s.toolbar.pop(); s.toolbar.splice(1, 0, id); }
  }
  // 2.4: Display back on the bar (Layers is in the top bar already), zoom buttons folded away once
  if (typeof raw.v === 'number' && raw.v < 5 && Array.isArray(s.toolbar)) {
    if (!s.toolbar.includes('display')) {
      const i = s.toolbar.indexOf('layers');
      if (i >= 0) s.toolbar[i] = 'display';
      else if (s.toolbar.length < TOOLBAR_MAX) s.toolbar.push('display');
      else s.toolbar[s.toolbar.length - 2] = 'display';
    }
    s.railCollapsed = true;
  }
  // 2.6: take-off and markup on the bar, the command line moves to the top bar; realistic 3D with soft shadows
  if (typeof raw.v === 'number' && raw.v < 6 && Array.isArray(s.toolbar)) {
    s.toolbar = s.toolbar.filter((x: ToolbarId) => x !== 'command');
    for (const id of ['qto', 'markup'] as ToolbarId[]) {
      if (s.toolbar.includes(id)) continue;
      if (s.toolbar.length >= TOOLBAR_MAX) { const i = s.toolbar.findIndex((x: ToolbarId) => !['select', 'draw', 'modify', 'dims', 'measure', 'display'].includes(x)); if (i < 0) continue; s.toolbar.splice(i, 1); }
      const at = s.toolbar.indexOf('display');
      s.toolbar.splice(at >= 0 ? at : s.toolbar.length, 0, id);
    }
    if (s.bimMode === 'edges') s.bimMode = 'realistic';
    s.seenVersion = '';
  }
  // 2.8: the OWLEMAR family identity: steel replaces the old yellow default accent
  if (typeof raw.v === 'number' && raw.v < 7 && String(s.accent).toUpperCase() === '#FFD166') s.accent = '#DADDE1';
  s.v = 7;
  s.lang = oneOf(s.lang, ['ar', 'en'], 'ar');
  s.uiTheme = oneOf(s.uiTheme, ['graphite', 'midnight', 'light'], 'graphite');
  s.bg = oneOf(s.bg, ['dark', 'charcoal', 'light', 'blueprint', 'custom'], 'dark');
  s.colorMode = oneOf(s.colorMode, ['drawn', 'layer', 'mono', 'gray'], 'drawn');
  s.lwMode = oneOf(s.lwMode, ['file', 'on', 'off'], 'on');
  s.units = oneOf(s.units, ['auto', 'mm', 'cm', 'm', 'in', 'ft'], 'auto');
  s.areaUnit = oneOf(s.areaUnit, ['auto', 'mm2', 'cm2', 'm2', 'ft2'], 'auto');
  if (!/^#[0-9a-f]{6}$/i.test(s.accent)) s.accent = DEFAULTS.accent;
  if (!/^#[0-9a-f]{6}$/i.test(s.bgCustom)) s.bgCustom = DEFAULTS.bgCustom;
  if (!/^#[0-9a-f]{6}$/i.test(s.markupColor)) s.markupColor = DEFAULTS.markupColor;
  if (!/^#[0-9a-f]{6}$/i.test(s.dimColor)) s.dimColor = DEFAULTS.dimColor;
  s.bimBg = oneOf(s.bimBg, ['dark', 'light', 'sky'], 'sky');
  s.bimColors = oneOf(s.bimColors, ['auto', 'file', 'clay'], 'auto');
  s.bimMode = oneOf(s.bimMode, ['shaded', 'edges', 'realistic', 'wire', 'xray'], 'edges');
  s.dimArrow = oneOf(s.dimArrow, ['arrow', 'tick', 'dot'], 'arrow');
  s.dimTextPx = Math.min(28, Math.max(9, s.dimTextPx));
  s.dimSize = oneOf(s.dimSize, ['drawing', 'screen'], 'drawing');
  s.dimDecimals = Math.min(6, Math.max(-1, Math.round(s.dimDecimals)));
  if (!(s.dimScale > 0) || s.dimScale > 1e6) s.dimScale = 1;
  const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
  s.lineWidth = clamp(s.lineWidth, 0.5, 4);
  s.lwScale = clamp(s.lwScale, 0.25, 4);
  s.ltScale = clamp(s.ltScale, 0.05, 20);
  s.textScale = clamp(s.textScale, 0.5, 2);
  s.fillOpacity = clamp(s.fillOpacity, 0.1, 1);
  s.snapRadius = clamp(s.snapRadius, 8, 40);
  s.decimals = clamp(Math.round(s.decimals), -1, 6);
  s.angleDecimals = clamp(Math.round(s.angleDecimals), 0, 4);
  s.aimOffset = clamp(s.aimOffset, 0, 140);
  s.markupWidth = clamp(s.markupWidth, 1, 12);
  return s as AppSettings;
}
function pickBools(o: any) {
  const r: Record<string, boolean> = {};
  for (const k of ['end', 'mid', 'center', 'inter', 'near', 'perp']) if (typeof o[k] === 'boolean') r[k] = o[k];
  return r;
}

/** Reads settings, migrating the 2.0 "viewer" record once. */
export function loadSettings(): AppSettings {
  const v3 = loadSetting<any>('settings', null);
  // settings from an older version are saved back once, already moved to this version
  if (v3) { const s = sanitize(v3); if (v3.v !== s.v) storeSettings(s); return s; }
  const old = loadSetting<any>('viewer', null);
  const lang = loadSetting<any>('lang', 'ar');
  const s = sanitize({ lang });
  if (old) {
    if (old.theme === 'light') s.bg = 'light';
    else if (old.theme === 'blueprint') s.bg = 'blueprint';
    if (old.mono) s.colorMode = 'mono';
    if (typeof old.lineWidth === 'number') s.lineWidth = old.lineWidth;
    if (typeof old.showText === 'boolean') s.showText = old.showText;
    if (typeof old.grid === 'boolean') s.grid = old.grid;
    if (typeof old.snapOn === 'boolean') s.snapOn = old.snapOn;
    if (old.snaps) s.snaps = { ...s.snaps, ...pickBools(old.snaps) };
    if (typeof old.markupColor === 'string') s.markupColor = old.markupColor;
  }
  return sanitize(s);
}
export function storeSettings(s: AppSettings) { saveSetting('settings', s); }

/** CSS variables for the app chrome. */
export function applyChrome(s: AppSettings) {
  const root = document.documentElement;
  root.dataset.ui = s.uiTheme;
  const acc = s.uiTheme === 'light' && ['#C9CDD2', '#DADDE1', '#8E959D'].includes(s.accent.toUpperCase()) ? '#2A2D31' : s.accent;
  root.style.setProperty('--accent', acc);
  const [r, g, b] = hexToRgb(acc);
  root.style.setProperty('--accent-ink', 0.2126 * r + 0.7152 * g + 0.0722 * b > 150 ? '#0b0c0d' : '#ffffff');
  root.style.setProperty('--accent-soft', `rgba(${r},${g},${b},0.16)`);
}
