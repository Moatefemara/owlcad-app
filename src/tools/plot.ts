/**
 * PLOT: the drawing on a sheet of paper at a true scale or fitted, with a plot style table
 * (built-in monochrome / grayscale, or the user's own .ctb), written as a lossless PDF.
 */
import type { CadScene } from '../engine/cad/types';
import type { StyleResult } from '../engine/cad/styles';
import { ACI } from '../engine/cad/aci';
import { segmentStyles } from '../engine/cad/styles';
import { CAP_TO_EM, shxPath } from '../viewer2d/TextLayer';

export const PAPERS: Record<string, [number, number]> = { A4: [297, 210], A3: [420, 297], A2: [594, 420], A1: [841, 594], A0: [1189, 841], Letter: [279.4, 215.9], Tabloid: [431.8, 279.4] };

/** one pen of a plot style table: null = use the object's own value */
export interface CtbPen { rgb: [number, number, number] | null; lw: number | null; gray: boolean; screen: number }
export interface Ctb { name: string; pens: CtbPen[] }

/** monochrome.ctb and grayscale.ctb as AutoCAD ships them */
export const MONO: Ctb = { name: 'monochrome.ctb', pens: Array.from({ length: 255 }, () => ({ rgb: [0, 0, 0] as [number, number, number], lw: null, gray: false, screen: 100 })) };
export const GRAY: Ctb = { name: 'grayscale.ctb', pens: Array.from({ length: 255 }, () => ({ rgb: null, lw: null, gray: true, screen: 100 })) };

/** text of a .ctb / .stb: a short header then a zlib stream */
export async function ctbText(bytes: Uint8Array): Promise<string> {
  let z = -1;
  for (let i = 0; i < Math.min(bytes.length - 1, 256); i++) {
    if (bytes[i] === 0x78 && (bytes[i + 1] === 0x9c || bytes[i + 1] === 0xda || bytes[i + 1] === 0x01 || bytes[i + 1] === 0x5e)) { z = i; break; }
  }
  if (z < 0) throw new Error('not-ctb');
  const ds = new DecompressionStream('deflate');
  const out = new Response(new Blob([bytes.slice(z)]).stream().pipeThrough(ds));
  return await out.text();
}

/** pens of a .ctb file (index = ACI − 1) */
export function parseCtb(text: string, name = 'plot style'): Ctb {
  const lwTable: number[] = [];
  const lwm = text.match(/custom_lineweight_table\s*\{([\s\S]*?)\}/);
  if (lwm) for (const m of lwm[1].matchAll(/(\d+)\s*=\s*([\d.]+)/g)) lwTable[+m[1]] = +m[2];
  const pens: CtbPen[] = [];
  const ps = text.match(/plot_style\s*\{([\s\S]*)\}\s*custom_lineweight_table/) ?? text.match(/plot_style\s*\{([\s\S]*)$/);
  const body = ps ? ps[1] : '';
  for (const m of body.matchAll(/(\d+)\s*\{([^{}]*)\}/g)) {
    const i = +m[1], b = m[2];
    const get = (k: string) => { const r = b.match(new RegExp(`(?:^|\\n)\\s*${k}=([^\\r\\n]*)`)); return r ? r[1].trim() : null; };
    const c = get('color');
    const policy = parseInt(get('color_policy') ?? '1', 10) || 0;
    const lwi = parseInt(get('lineweight') ?? '255', 10);
    let rgb: CtbPen['rgb'] = null;
    if (c !== null) {
      const u = parseInt(c, 10) >>> 0;
      // 0xC3FFFFFF (AutoCAD) or -1: "use object colour"
      if (u !== 0xc3ffffff && u !== 0xffffffff && Number.isFinite(u)) rgb = [(u >> 16) & 255, (u >> 8) & 255, u & 255];
    }
    pens[i] = { rgb, lw: lwi === 255 || !Number.isFinite(lwi) ? null : lwTable[lwi] ?? null, gray: (policy & 2) !== 0, screen: parseInt(get('screen') ?? '100', 10) || 100 };
  }
  for (let i = 0; i < 255; i++) pens[i] ??= { rgb: null, lw: null, gray: false, screen: 100 };
  return { name, pens };
}

/** ACI of a drawn colour (the nearest palette entry; white and the dark-background stand-in plot as 7) */
const aciCache = new Map<number, number>();
export function aciOf(r: number, g: number, b: number): number {
  const key = (r << 16) | (g << 8) | b;
  let a = aciCache.get(key);
  if (a !== undefined) return a;
  if ((r === 200 && g === 204 && b === 210) || (r > 245 && g > 245 && b > 245)) a = 7;
  else {
    let best = 7, bd = Infinity;
    for (let i = 1; i < 256; i++) { const c = ACI[i]; const d = (c[0] - r) ** 2 + (c[1] - g) ** 2 + (c[2] - b) ** 2; if (d < bd) { bd = d; best = i; } }
    a = best;
  }
  aciCache.set(key, a);
  return a;
}

/** colour of a drawn colour on white paper under a pen table (null: as drawn, white turned black) */
export function penColor(r: number, g: number, b: number, ctb: Ctb | null): [number, number, number] {
  const aci = aciOf(r, g, b);
  const pen = ctb?.pens[aci - 1];
  let c: [number, number, number] = pen?.rgb ? pen.rgb : aci === 7 ? [0, 0, 0] : [r, g, b];
  if (!ctb && aci !== 7 && 0.2126 * r + 0.7152 * g + 0.0722 * b > 225) c = [0, 0, 0];
  if (pen?.gray) { const l = Math.round(0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]); c = [l, l, l]; }
  if (pen && pen.screen < 100) { const k = pen.screen / 100; c = c.map((v) => Math.round(255 - (255 - v) * k)) as any; }
  return c;
}

export interface PlotOpts {
  paper: string;
  landscape: boolean;
  /** world box, relative to the scene origin */
  box: { minX: number; minY: number; maxX: number; maxY: number };
  /** paper mm per drawing unit, or null to fit */
  mmPerUnit: number | null;
  ctb: Ctb | null;
  lineweights: boolean;
  dpi: number;
  visible: boolean[];
  texts: boolean;
  fills: boolean;
  /** false: hatches left out, as on screen with HATCH display off */
  hatches?: boolean;
}

/** paper size in mm and the pixel size of its picture (kept under ~16 MP for phones) */
export function sheetSize(o: Pick<PlotOpts, 'paper' | 'landscape' | 'dpi'>) {
  const [a, b] = PAPERS[o.paper] ?? PAPERS.A3;
  const w = o.landscape ? Math.max(a, b) : Math.min(a, b), h = o.landscape ? Math.min(a, b) : Math.max(a, b);
  let dpi = o.dpi;
  const maxPx = 16e6;
  if ((w / 25.4) * dpi * (h / 25.4) * dpi > maxPx) dpi = Math.sqrt(maxPx / ((w / 25.4) * (h / 25.4)));
  return { wMm: w, hMm: h, dpi, wPx: Math.round((w / 25.4) * dpi), hPx: Math.round((h / 25.4) * dpi) };
}

/** the scale the plot ends up at: paper mm per drawing unit */
export function plotScale(o: PlotOpts) {
  const S = sheetSize(o);
  const margin = 10;
  const bw = o.box.maxX - o.box.minX || 1, bh = o.box.maxY - o.box.minY || 1;
  const fit = Math.min((S.wMm - 2 * margin) / bw, (S.hMm - 2 * margin) / bh);
  return { ...S, mmPerUnit: o.mmPerUnit ?? fit, fit };
}

/** draw the plot on a canvas the size of the paper */
export function plotToCanvas(scene: CadScene, st: StyleResult | null, o: PlotOpts, canvas: HTMLCanvasElement | OffscreenCanvas) {
  const P = plotScale(o);
  canvas.width = P.wPx; canvas.height = P.hPx;
  const ctx = canvas.getContext('2d') as CanvasRenderingContext2D;
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, P.wPx, P.hPx);
  const pxPerMm = P.dpi / 25.4;
  const k = P.mmPerUnit * pxPerMm; // px per drawing unit
  const cx = (o.box.minX + o.box.maxX) / 2, cy = (o.box.minY + o.box.maxY) / 2;
  const X = (x: number) => P.wPx / 2 + (x - cx) * k, Y = (y: number) => P.hPx / 2 - (y - cy) * k;
  const col = (r: number, g: number, b: number) => { const c = penColor(r, g, b, o.ctb); return `rgb(${c[0]},${c[1]},${c[2]})`; };
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';

  // fills (hatches, solids) first
  if (o.fills) {
    let cur = '';
    ctx.beginPath();
    scene.layers.forEach((L, li) => {
      if (!o.visible[li]) return;
      const tEnd = L.triStart + L.triCount - (o.hatches === false ? L.hatchTris ?? 0 : 0);
      for (let v = L.triStart; v < tEnd; v += 3) {
        const c = col(scene.triColors[v * 3], scene.triColors[v * 3 + 1], scene.triColors[v * 3 + 2]);
        if (c !== cur) { if (cur) { ctx.fillStyle = cur; ctx.fill(); } ctx.beginPath(); cur = c; }
        ctx.moveTo(X(scene.triPos[v * 2]), Y(scene.triPos[v * 2 + 1]));
        ctx.lineTo(X(scene.triPos[v * 2 + 2]), Y(scene.triPos[v * 2 + 3]));
        ctx.lineTo(X(scene.triPos[v * 2 + 4]), Y(scene.triPos[v * 2 + 5]));
        ctx.closePath();
      }
    });
    if (cur) { ctx.fillStyle = cur; ctx.fill(); }
  }

  // lines, batched by colour and width; dashed linetypes stroked with their pattern
  const segs = scene.segs, cols = scene.segColors;
  const sty = st ? segmentStyles(segs, scene.segItems, scene.layers, st) : null;
  const minPx = Math.max(0.6, 0.1 * pxPerMm);
  const lwPx = (lw100: number, aci: number) => {
    const pen = o.ctb?.pens[aci - 1];
    const mm = pen?.lw ?? (o.lineweights ? (lw100 || 25) / 100 : 0.18);
    return Math.max(minPx, mm * pxPerMm);
  };
  let key = '';
  const flush = () => { if (key) ctx.stroke(); };
  scene.layers.forEach((L, li) => {
    if (!o.visible[li]) return;
    const sEnd = L.segStart + L.segCount - (o.hatches === false ? L.hatchSegs ?? 0 : 0);
    for (let i = L.segStart; i < sEnd; i++) {
      const r = cols[i * 6], g = cols[i * 6 + 1], b = cols[i * 6 + 2];
      const aci = aciOf(r, g, b);
      const w = lwPx(sty ? sty.style[i * 4] : 25, aci);
      const c = col(r, g, b);
      const lt = sty ? sty.style[i * 4 + 1] : 0;
      const x1 = X(segs[i * 4]), y1 = Y(segs[i * 4 + 1]), x2 = X(segs[i * 4 + 2]), y2 = Y(segs[i * 4 + 3]);
      if (lt && st && st.linetypes[lt]) {
        flush(); key = '';
        const inv = sty!.dash[i * 2 + 1] || 1;
        const pat = st.linetypes[lt].pattern.map((v) => Math.max(Math.abs(v) / inv * k, v === 0 ? 0.01 : 0.5));
        ctx.strokeStyle = c; ctx.lineWidth = w;
        ctx.setLineDash(pat.length % 2 ? [...pat, ...pat] : pat);
        ctx.lineDashOffset = (sty!.dash[i * 2] / inv) * k;
        ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
        ctx.setLineDash([]);
        continue;
      }
      const kk = `${c}|${w.toFixed(2)}`;
      if (kk !== key) { flush(); key = kk; ctx.strokeStyle = c; ctx.lineWidth = w; ctx.beginPath(); }
      ctx.moveTo(x1, y1); ctx.lineTo(x2, y2);
    }
  });
  flush();

  // text
  if (o.texts) {
    const FONT = 'Roboto, "Noto Sans Arabic", "Segoe UI", Tahoma, Arial, sans-serif';
    for (const t of scene.texts) {
      if (!o.visible[t.layer]) continue;
      const h = t.h * k;
      if (h < 0.8) continue;
      const c = penColor((t.color >> 16) & 255, (t.color >> 8) & 255, t.color & 255, o.ctb);
      ctx.save();
      ctx.translate(X(t.x), Y(t.y));
      ctx.rotate(-t.rot);
      if (t.shx) {
        ctx.scale(h, -h);
        ctx.strokeStyle = `rgb(${c[0]},${c[1]},${c[2]})`;
        ctx.lineWidth = Math.max(0.6, h * 0.05) / h;
        ctx.lineCap = 'round'; ctx.lineJoin = 'round';
        ctx.stroke(shxPath(t));
        ctx.restore();
        continue;
      }
      if (t.wf && Math.abs(t.wf - 1) > 1e-3) ctx.scale(t.wf, 1);
      ctx.font = `${(h * CAP_TO_EM).toFixed(2)}px ${FONT}`;
      ctx.fillStyle = `rgb(${c[0]},${c[1]},${c[2]})`;
      ctx.textAlign = t.ha === 1 ? 'center' : t.ha === 2 ? 'right' : 'left';
      const pitch = h * (5 / 3) * (t.ls || 1), n = t.lines.length;
      let first: number;
      if (t.mtext) { const total = h + (n - 1) * pitch; first = (t.va === 3 ? 0 : t.va === 2 ? -total / 2 : -total) + h; }
      else first = t.va === 3 ? h : t.va === 2 ? h / 2 : t.va === 1 ? -h * 0.3 : 0;
      t.lines.forEach((s, i) => { if (s) ctx.fillText(s, 0, first + i * pitch); });
      ctx.restore();
    }
  }
  return P;
}

/** a one-page PDF holding the canvas as a lossless (Flate) picture the exact size of the paper */
export async function canvasToPlotPdf(canvas: HTMLCanvasElement | OffscreenCanvas, wMm: number, hMm: number): Promise<Blob> {
  const ctx = canvas.getContext('2d') as CanvasRenderingContext2D;
  const W = canvas.width, H = canvas.height;
  const cs = new CompressionStream('deflate');
  const writer = cs.writable.getWriter();
  const done = new Response(cs.readable).arrayBuffer();
  const strip = 256;
  for (let y = 0; y < H; y += strip) {
    const h = Math.min(strip, H - y);
    const d = ctx.getImageData(0, y, W, h).data;
    const rgb = new Uint8Array(W * h * 3);
    for (let i = 0, j = 0; i < d.length; i += 4, j += 3) { rgb[j] = d[i]; rgb[j + 1] = d[i + 1]; rgb[j + 2] = d[i + 2]; }
    await writer.write(rgb);
  }
  await writer.close();
  const img = new Uint8Array(await done);
  const pw = (wMm / 25.4) * 72, ph = (hMm / 25.4) * 72;
  const enc = new TextEncoder();
  const parts: Uint8Array[] = [];
  const offsets: number[] = [];
  let len = 0;
  const push = (d: string | Uint8Array) => { const b = typeof d === 'string' ? enc.encode(d) : d; parts.push(b); len += b.length; };
  const obj = (n: number, body: (string | Uint8Array)[]) => { offsets[n] = len; push(`${n} 0 obj\n`); body.forEach(push); push('\nendobj\n'); };
  push('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');
  obj(1, ['<< /Type /Catalog /Pages 2 0 R >>']);
  obj(2, ['<< /Type /Pages /Kids [3 0 R] /Count 1 >>']);
  obj(3, [`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pw.toFixed(2)} ${ph.toFixed(2)}] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>`]);
  obj(4, [`<< /Type /XObject /Subtype /Image /Width ${W} /Height ${H} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /FlateDecode /Length ${img.length} >>\nstream\n`, img, '\nendstream']);
  const content = `q ${pw.toFixed(2)} 0 0 ${ph.toFixed(2)} 0 0 cm /Im0 Do Q`;
  obj(5, [`<< /Length ${content.length} >>\nstream\n${content}\nendstream`]);
  obj(6, [`<< /Producer (OWLCAD) /Creator (OWLCAD) /CreationDate (D:${new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14)}) >>`]);
  const xref = len;
  let x = 'xref\n0 7\n0000000000 65535 f \n';
  for (let i = 1; i <= 6; i++) x += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  push(x);
  push(`trailer\n<< /Size 7 /Root 1 0 R /Info 6 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  return new Blob(parts as BlobPart[], { type: 'application/pdf' });
}
