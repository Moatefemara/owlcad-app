import type { CadScene, CadText } from '../engine/cad/types';
import type { Camera2D } from './Camera';

/** cap height → font-size (em) for a sans-serif display font */
export const CAP_TO_EM = 1.38;
const FONT = '"OWLCAD Arabic", Roboto, "Noto Sans Arabic", "Segoe UI", Tahoma, Arial, sans-serif';
/** first strong letter is Arabic (or Hebrew): the line reads right to left */
const RTL = /^[^A-Za-z\u00C0-\u024F]*[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFF]/;
const PITCH = 5 / 3; // MTEXT line pitch in cap heights

export interface TextOpts {
  light: boolean;
  colorMode: 'drawn' | 'layer' | 'mono' | 'gray';
  fast: boolean;
  minPx?: number;
  scale?: number;
  clip?: { x: number; y: number; w: number; h: number } | null;
  /** draw on top of what is there (paper viewports) */
  keep?: boolean;
}

export class TextLayer {
  private ctx: CanvasRenderingContext2D;
  private wrapCache = new Map<CadText, string[]>();
  private measureCtx: CanvasRenderingContext2D;
  dpr = 1;

  constructor(public canvas: HTMLCanvasElement) {
    this.ctx = canvas.getContext('2d')!;
    const m = document.createElement('canvas');
    this.measureCtx = m.getContext('2d')!;
  }

  resize(w: number, h: number, dpr: number) {
    this.dpr = dpr;
    const W = Math.round(w * dpr), H = Math.round(h * dpr);
    if (this.canvas.width !== W || this.canvas.height !== H) { this.canvas.width = W; this.canvas.height = H; }
  }

  /** fonts arrived: measure again */
  resetFonts() { this.wrapCache.clear(); }
  clear() {
    this.ctx.setTransform(1, 0, 0, 1, 0, 0);
    this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
  }

  /** wrapped lines of an MTEXT with a reference width */
  private wrapped(t: CadText): string[] {
    if (!t.mtext || !(t.boxW > 0)) return t.lines;
    const hit = this.wrapCache.get(t);
    if (hit) return hit;
    const m = this.measureCtx;
    m.font = `100px ${FONT}`;
    const em = 100 / (t.h * CAP_TO_EM); // px per drawing unit at 100px font
    const maxW = t.boxW * em * 1.02;
    const out: string[] = [];
    for (const line of t.lines) {
      const words = line.split(/(\s+)/);
      let cur = '';
      for (const w of words) {
        const next = cur + w;
        if (cur && m.measureText(next).width > maxW && w.trim()) {
          out.push(cur.trimEnd());
          cur = w.trimStart();
        } else cur = next;
      }
      out.push(cur);
    }
    this.wrapCache.set(t, out);
    return out;
  }

  draw(scene: CadScene, cam: Camera2D, visible: boolean[], opts: TextOpts) {
    const ctx = this.ctx;
    if (!opts.keep) this.clear();
    const texts = scene.texts;
    if (!texts.length) return 0;
    let { x0, y0, x1, y1 } = cam.view();
    const minPx = opts.fast ? 5 : (opts.minPx ?? 2.2);
    const dpr = this.dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.save();
    if (opts.clip) {
      const c = opts.clip;
      ctx.beginPath(); ctx.rect(c.x, c.y, c.w, c.h); ctx.clip();
      const [ax, ay] = cam.toWorld(c.x, c.y + c.h), [bx, by] = cam.toWorld(c.x + c.w, c.y);
      x0 = Math.max(x0, ax); y0 = Math.max(y0, ay); x1 = Math.min(x1, bx); y1 = Math.min(y1, by);
    }
    this.scaleF = opts.scale ?? 1;
    this.layerRgb = opts.colorMode === 'layer' ? scene.layers.map((l) => (l.color[0] << 16) | (l.color[1] << 8) | l.color[2]) : null;
    ctx.textBaseline = 'alphabetic';
    ctx.direction = 'ltr';
    let drawn = 0;
    const budget = opts.fast ? 2500 : 20000;
    for (let i = 0; i < texts.length; i++) {
      const t = texts[i];
      if (!visible[t.layer]) continue;
      const px = t.h * cam.scale;
      if (px < minPx) continue;
      // rough cull with a radius of the text extent
      const lines = t.lines;
      let r: number;
      if (t.shxX) r = t.h * (Math.max(Math.abs(t.shxX[0]), Math.abs(t.shxX[1])) + 2);
      else {
        let maxLen = 0;
        for (const l of lines) if (l.length > maxLen) maxLen = l.length;
        r = t.h * (Math.max(maxLen, 1) * 1.0 * t.wf + lines.length * PITCH + 2);
      }
      if (t.x + r < x0 || t.x - r > x1 || t.y + r < y0 || t.y - r > y1) continue;
      if (drawn++ > budget) break;
      this.drawOne(t, cam, opts);
    }
    ctx.restore();
    return drawn;
  }
  private scaleF = 1;
  private layerRgb: number[] | null = null;

  private colorOf(c: number, light: boolean, mode: TextOpts['colorMode']) {
    let r = (c >> 16) & 255, g = (c >> 8) & 255, b = c & 255;
    if (mode === 'mono') return light ? '#141416' : '#e6e6e6';
    const l = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
    if (mode === 'gray') { const v = Math.round((light ? Math.min(l, 0.55) : Math.max(l, 0.45)) * 255); return `rgb(${v},${v},${v})`; }
    if (!light && l < 0.18) return '#c8ccd2';
    if (light && l > 0.82) return '#1a1a1c';
    if (light && l > 0.6) { r = Math.round(r * 0.62); g = Math.round(g * 0.62); b = Math.round(b * 0.62); }
    return `rgb(${r},${g},${b})`;
  }

  private drawOne(t: CadText, cam: Camera2D, opts: TextOpts) {
    const ctx = this.ctx;
    const [sx, sy] = cam.toScreen(t.x, t.y);
    const k = this.scaleF;
    if (t.shx) {
      // the drawing's own SHX font: its strokes, the way AutoCAD draws them
      const s = t.h * cam.scale * k;
      ctx.save();
      ctx.translate(sx, sy);
      ctx.rotate(-t.rot);
      ctx.scale(s, -s);
      ctx.strokeStyle = this.colorOf(this.layerRgb ? this.layerRgb[t.layer] ?? t.color : t.color, opts.light, opts.colorMode);
      ctx.lineWidth = Math.min(3, Math.max(1, s * 0.045)) / s;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.stroke(shxPath(t));
      ctx.restore();
      return;
    }
    const fontPx = t.h * cam.scale * CAP_TO_EM * k;
    const lines = this.wrapped(t);
    ctx.save();
    ctx.translate(sx, sy);
    ctx.rotate(-t.rot);
    if (t.wf && Math.abs(t.wf - 1) > 1e-3) ctx.scale(t.wf, 1);
    ctx.font = `${fontPx.toFixed(2)}px ${FONT}`;
    ctx.fillStyle = this.colorOf(this.layerRgb ? this.layerRgb[t.layer] ?? t.color : t.color, opts.light, opts.colorMode);
    ctx.textAlign = t.ha === 1 ? 'center' : t.ha === 2 ? 'right' : 'left';
    const h = t.h * cam.scale * k; // cap height px
    const pitch = h * PITCH * (t.ls || 1);
    const n = lines.length;
    let firstBaseline: number;
    if (t.mtext) {
      const total = h + (n - 1) * pitch;
      const top = t.va === 3 ? 0 : t.va === 2 ? -total / 2 : -total;
      firstBaseline = top + h;
    } else {
      firstBaseline = t.va === 3 ? h : t.va === 2 ? h / 2 : t.va === 1 ? -h * 0.3 : 0;
    }
    for (let i = 0; i < n; i++) {
      const s = lines[i];
      if (!s) continue;
      ctx.direction = RTL.test(s) ? 'rtl' : 'ltr';
      ctx.fillText(s, 0, firstBaseline + i * pitch);
    }
    ctx.restore();
  }
}

const shxPaths = new WeakMap<CadText, Path2D>();
/** the text's SHX strokes as one path, in units of its height (y up) */
export function shxPath(t: CadText): Path2D {
  let p = shxPaths.get(t);
  if (p) return p;
  p = new Path2D();
  const g = t.shx!;
  let lx = NaN, ly = NaN;
  for (let i = 0; i + 3 < g.length; i += 4) {
    if (g[i] !== lx || g[i + 1] !== ly) p.moveTo(g[i], g[i + 1]);
    p.lineTo(g[i + 2], g[i + 3]);
    lx = g[i + 2]; ly = g[i + 3];
  }
  shxPaths.set(t, p);
  return p;
}
