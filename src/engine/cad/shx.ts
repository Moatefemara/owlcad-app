/**
 * AutoCAD SHX fonts: shape fonts ("AutoCAD-86 shapes 1.0"), Unicode fonts
 * ("AutoCAD-86 unifont 1.0") and big fonts ("AutoCAD-86 bigfont 1.0").
 * Parses the compiled shape bytes and turns a glyph into strokes, so text drawn
 * in an old Arabic font looks and sits the way it does in AutoCAD.
 * Font files are data: they are only read, never run.
 * © 2026 OWLEMAR · Mohamed Atef Emara. All Rights Reserved.
 */

export interface ShxFont {
  kind: 'shapes' | 'unifont' | 'bigfont';
  name: string;
  /** the font's own description text (shape 0) */
  label: string;
  /** height of capitals above the baseline, in font units */
  above: number;
  below: number;
  defs: Map<number, Uint8Array>;
  /** big fonts: lead-byte ranges of two-byte codes */
  ranges: [number, number][];
  /** -1 when glyphs advance to the left (Arabic fonts drawn right to left) */
  dir: 1 | -1;
}

export interface ShxGlyph { strokes: number[][]; adv: [number, number] }

const DIRS: [number, number][] = [[1, 0], [1, 0.5], [1, 1], [0.5, 1], [0, 1], [-0.5, 1], [-1, 1], [-1, 0.5], [-1, 0], [-1, -0.5], [-1, -1], [-0.5, -1], [0, -1], [0.5, -1], [1, -1], [1, -0.5]];
const s8 = (b: number) => (b > 127 ? b - 256 : b);

export function parseShx(bytes: Uint8Array, name = ''): ShxFont | null {
  const n = Math.min(bytes.length, 64);
  let i = 0;
  while (i < n && bytes[i] !== 0x1a) i++;
  if (i >= n) return null;
  const head = String.fromCharCode(...bytes.subarray(0, i));
  i++;
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const u16 = (o: number) => dv.getUint16(o, true);
  const defs = new Map<number, Uint8Array>();
  const ranges: [number, number][] = [];
  let kind: ShxFont['kind'];
  const cut = (d: Uint8Array) => { let z = 0; while (z < d.length && d[z] !== 0) z++; return { label: String.fromCharCode(...d.subarray(0, Math.min(z, 200))), body: d.subarray(Math.min(z + 1, d.length)) }; };
  let label0 = '';
  try {
    if (/shapes/i.test(head)) {
      kind = 'shapes';
      const count = u16(i + 4); i += 6;
      const idx: [number, number][] = [];
      for (let k = 0; k < count; k++) idx.push([u16(i + 4 * k), u16(i + 4 * k + 2)]);
      i += 4 * count;
      for (const [num, len] of idx) {
        const d = bytes.subarray(i, i + len); i += len;
        const { label, body } = cut(d);
        if (num === 0) label0 = label;
        defs.set(num, body);
      }
    } else if (/unifont/i.test(head)) {
      kind = 'unifont';
      const count = dv.getUint32(i, true); i += 4;
      const infoLen = u16(i); i += 2;
      const info = bytes.subarray(i, i + infoLen); i += infoLen;
      const { label, body } = cut(info); label0 = label;
      defs.set(0, body);
      for (let k = 1; k < count && i + 4 <= bytes.length; k++) {
        const num = u16(i), len = u16(i + 2); i += 4;
        const d = bytes.subarray(i, i + len); i += len;
        defs.set(num, cut(d).body);
      }
    } else if (/bigfont/i.test(head)) {
      kind = 'bigfont';
      const count = u16(i + 2), nr = u16(i + 4); i += 6;
      for (let k = 0; k < nr; k++) { ranges.push([u16(i), u16(i + 2)]); i += 4; }
      for (let k = 0; k < count; k++, i += 8) {
        const num = u16(i), len = u16(i + 2), off = dv.getUint32(i + 4, true);
        if (!len || off + len > bytes.length) continue;
        const { label, body } = cut(bytes.subarray(off, off + len));
        if (num === 0) label0 = label;
        defs.set(num, body);
      }
    } else return null;
  } catch { return null; }
  const info = defs.get(0);
  const above = info && info.length >= 1 && info[0] > 0 ? info[0] : 10;
  const below = info && info.length >= 2 ? info[1] : 0;
  const font: ShxFont = { kind, name: name || label0, label: label0, above, below, defs, ranges, dir: 1 };
  // direction: the advance of a few common letters
  let sum = 0;
  for (const c of [0x68, 0x66, 0x61, 0x48, 0x41, 0x45]) { const g = shxGlyph(font, c); if (g) sum += g.adv[0]; }
  font.dir = sum < 0 ? -1 : 1;
  return font;
}

const glyphCache = new WeakMap<ShxFont, Map<number, ShxGlyph | null>>();

export function shxGlyph(font: ShxFont, code: number, depth = 0): ShxGlyph | null {
  let cache = glyphCache.get(font);
  if (!cache) glyphCache.set(font, (cache = new Map()));
  if (depth === 0 && cache.has(code)) return cache.get(code)!;
  const b = font.defs.get(code);
  if (!b || depth > 8) { if (depth === 0) cache.set(code, null); return null; }
  const out: number[][] = [];
  let x = 0, y = 0, pen = true, scale = 1, cur: number[] = [0, 0];
  const stack: [number, number][] = [];
  const flush = () => { if (cur.length >= 4) out.push(cur); cur = []; };
  const move = (nx: number, ny: number) => {
    if (pen) { if (!cur.length) cur = [x, y]; cur.push(nx, ny); }
    else { flush(); }
    x = nx; y = ny;
    if (!pen) cur = [];
  };
  const arcTo = (cx: number, cy: number, r: number, a0: number, da: number) => {
    const n = Math.max(2, Math.ceil(Math.abs(da) / (Math.PI / 12)));
    for (let k = 1; k <= n; k++) { const a = a0 + (da * k) / n; move(cx + r * Math.cos(a), cy + r * Math.sin(a)); }
  };
  const bulge = (dx: number, dy: number, bu: number) => {
    const ex = x + dx, ey = y + dy;
    if (bu === 0) { move(ex, ey); return; }
    const h = bu / 127, chord = Math.hypot(dx, dy);
    if (chord < 1e-9) return;
    // circle through both ends with sagitta h * chord / 2
    const theta = 4 * Math.atan(h); const r = chord / (2 * Math.sin(Math.abs(theta) / 2));
    const mx = (x + ex) / 2, my = (y + ey) / 2;
    const d = Math.sqrt(Math.max(0, r * r - (chord / 2) ** 2));
    const sgn = h > 0 ? 1 : -1;
    const cx = mx - (sgn * d * dy) / chord, cy = my + (sgn * d * dx) / chord;
    const a0 = Math.atan2(y - cy, x - cx);
    arcTo(cx, cy, r, a0, theta);
    x = ex; y = ey;
  };
  let i = 0, vert = false;
  const uni = font.kind === 'unifont';
  while (i < b.length) {
    const c = b[i++];
    const skip = vert; vert = false;
    if (c === 0) break;
    if (c > 0x0f) {
      const L = c >> 4, [dx, dy] = DIRS[c & 15];
      if (!skip) move(x + dx * L * scale, y + dy * L * scale);
      continue;
    }
    switch (c) {
      case 1: if (!skip && !pen) { pen = true; cur = [x, y]; } break;
      case 2: if (!skip) { flush(); pen = false; } break;
      case 3: { const v = b[i++]; if (!skip && v) scale /= v; break; }
      case 4: { const v = b[i++]; if (!skip && v) scale *= v; break; }
      case 5: if (!skip) stack.push([x, y]); break;
      case 6: if (!skip && stack.length) { flush(); [x, y] = stack.pop()!; if (pen) cur = [x, y]; } break;
      case 7: {
        let sub: number;
        if (uni) { sub = (b[i] << 8) | b[i + 1]; i += 2; }
        else if (font.kind === 'bigfont' && b[i] === 0) { sub = (b[i + 1] << 8) | b[i + 2]; i += 3; }
        else sub = b[i++];
        if (skip) break;
        const g = shxGlyph(font, sub, depth + 1);
        if (g) {
          flush();
          for (const s of g.strokes) { const t: number[] = []; for (let k = 0; k < s.length; k += 2) t.push(x + s[k] * scale, y + s[k + 1] * scale); out.push(t); }
          x += g.adv[0] * scale; y += g.adv[1] * scale;
          if (pen) cur = [x, y];
        }
        break;
      }
      case 8: { const dx = s8(b[i]), dy = s8(b[i + 1]); i += 2; if (!skip) move(x + dx * scale, y + dy * scale); break; }
      case 9: {
        for (;;) { const dx = s8(b[i]), dy = s8(b[i + 1]); i += 2; if ((dx === 0 && dy === 0) || i > b.length) break; if (!skip) move(x + dx * scale, y + dy * scale); }
        break;
      }
      case 10: {
        const r = b[i] * scale, o = s8(b[i + 1]); i += 2;
        if (skip) break;
        const cw = o < 0, oo = Math.abs(o) & 0x7f;
        const so = (oo >> 4) & 7, nOct = (oo & 7) || 8;
        const a0 = (so * Math.PI) / 4, cx = x - r * Math.cos(a0), cy = y - r * Math.sin(a0);
        arcTo(cx, cy, r, a0, (cw ? -1 : 1) * nOct * (Math.PI / 4));
        break;
      }
      case 11: {
        const so_ = b[i], eo = b[i + 1], rh = b[i + 2], rl = b[i + 3], o = s8(b[i + 4]); i += 5;
        if (skip) break;
        const r = (rh * 256 + rl) * scale, cw = o < 0, oo = Math.abs(o) & 0x7f;
        const so = (oo >> 4) & 7, nOct = (oo & 7) || 8;
        const startDeg = so * 45 + (so_ * 45) / 256;
        let span = nOct * 45 - (so_ * 45) / 256;
        if (eo) span -= 45 - (eo * 45) / 256;
        const a0 = (startDeg * Math.PI) / 180, cx = x - r * Math.cos(a0), cy = y - r * Math.sin(a0);
        arcTo(cx, cy, r, a0, (cw ? -1 : 1) * (span * Math.PI) / 180);
        break;
      }
      case 12: { const dx = s8(b[i]), dy = s8(b[i + 1]), bu = s8(b[i + 2]); i += 3; if (!skip) bulge(dx * scale, dy * scale, bu); break; }
      case 13: {
        for (;;) {
          const dx = s8(b[i]), dy = s8(b[i + 1]); i += 2;
          if ((dx === 0 && dy === 0) || i > b.length) break;
          const bu = s8(b[i++]);
          if (!skip) bulge(dx * scale, dy * scale, bu);
        }
        break;
      }
      case 14: vert = true; break;
      default: break;
    }
  }
  flush();
  const g: ShxGlyph = { strokes: out, adv: [x, y] };
  if (depth === 0) cache.set(code, g);
  return g;
}

/** Codes of a string for this font: one byte per character (the Windows code page the drawing was read with), two for a big font's lead bytes. */
export function shxCodes(font: ShxFont, text: string, byteOf: (ch: string) => number): number[] {
  const bytes: number[] = [];
  for (const ch of text) { const b = byteOf(ch); bytes.push(b >= 0 ? b : 0x3f); }
  if (font.kind !== 'bigfont' || !font.ranges.length) return bytes;
  const out: number[] = [];
  for (let k = 0; k < bytes.length; k++) {
    const b = bytes[k];
    if (k + 1 < bytes.length && font.ranges.some(([a, z]) => b >= a && b <= z)) { out.push((b << 8) | bytes[k + 1]); k++; }
    else out.push(b);
  }
  return out;
}

/** the glyph for a code: two-byte codes from the big font first, single bytes from the main font first */
function pick(main: ShxFont | null, big: ShxFont | null, code: number): { g: ShxGlyph; f: ShxFont } | null {
  const order = code > 0xff ? [big, main] : [main, big];
  for (const f of order) { if (!f) continue; const g = shxGlyph(f, code); if (g) return { g, f }; }
  return null;
}

/** true when every code (spaces aside) has a glyph in these fonts */
export function shxCovers(main: ShxFont | null, big: ShxFont | null, codes: number[]): boolean {
  if (!main && !big) return false;
  for (const c of codes) if (c !== 0x20 && !pick(main, big, c)) return false;
  return true;
}

/**
 * Lays a string out in units of the cap height (1 = text height): segments as
 * flat [x0,y0,x1,y1,...] and the signed advance. Each glyph is scaled by its own
 * font's height, like AutoCAD does with a big font. A missing space advances
 * half a cap height in the font's direction.
 */
export function shxLayout(main: ShxFont | null, big: ShxFont | null, codes: number[]): { segs: number[]; adv: number; minX: number; maxX: number } {
  const segs: number[] = [];
  const ref = main ?? big!;
  let x = 0, minX = Infinity, maxX = -Infinity;
  for (const code of codes) {
    const hit = pick(main, big, code);
    if (!hit) { x += 0.5 * ref.dir; continue; }
    const k = 1 / hit.f.above;
    for (const s of hit.g.strokes) {
      for (let j = 0; j + 3 < s.length; j += 2) {
        const x0 = x + s[j] * k, x1 = x + s[j + 2] * k;
        segs.push(x0, s[j + 1] * k, x1, s[j + 3] * k);
        minX = Math.min(minX, x0, x1); maxX = Math.max(maxX, x0, x1);
      }
    }
    x += hit.g.adv[0] * k;
  }
  if (!Number.isFinite(minX)) { minX = Math.min(0, x); maxX = Math.max(0, x); }
  return { segs, adv: x, minX, maxX };
}

/**
 * A TEXT entity drawn with an SHX font, placed the AutoCAD way: left-aligned
 * text starts at the insertion point and runs the way the font's glyphs advance
 * (to the left for most old Arabic fonts); backwards / upside-down mirror it;
 * centre / right line its drawn extent up on the alignment point.
 * Returns segments in units of the text height, relative to the anchor, x already
 * scaled by the width factor.
 */
export function placeShxText(main: ShxFont | null, big: ShxFont | null, codes: number[], o: { ha: number; va: number; wf: number; back?: boolean; upside?: boolean }) {
  const L = shxLayout(main, big, codes);
  const ref = main ?? big!;
  const sx = (o.back ? -1 : 1) * (o.wf || 1), sy = o.upside ? -1 : 1;
  let minX = L.minX * sx, maxX = L.maxX * sx;
  if (minX > maxX) [minX, maxX] = [maxX, minX];
  const dx = o.ha === 1 ? -(minX + maxX) / 2 : o.ha === 2 ? -maxX : 0;
  const dy = o.va === 3 ? -1 : o.va === 2 ? -0.5 : o.va === 1 ? ref.below / ref.above : 0;
  const out = new Float32Array(L.segs.length);
  for (let i = 0; i < L.segs.length; i += 2) { out[i] = L.segs[i] * sx + dx; out[i + 1] = L.segs[i + 1] * sy + dy; }
  return { segs: out, minX: minX + dx, maxX: maxX + dx };
}
