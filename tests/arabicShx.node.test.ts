/**
 * A door / window schedule written in the old Arabic SHX font that Egyptian
 * offices call «خط السوسة» (SOSA.SHX = XARAB.SHX): the text must read back as
 * Arabic for search and export, and be drawn with the font's own strokes,
 * growing to the left of its insertion point the way AutoCAD draws it.
 */
import { describe, it, expect, beforeAll } from 'vitest';
import { readFileSync } from 'node:fs';
import { read } from 'cadkit-wasm';
import { buildCadScene } from '../src/engine/cad/buildScene';
import { parseShx, type ShxFont } from '../src/engine/cad/shx';
import { setShxFontsForTest, shxFontFor } from '../src/engine/cad/shxFonts';
import { recoverLegacyArabic } from '../src/engine/cad/legacyArabicText';

const FONTS = 'public/fonts/shx/';

function dxf(styles: [string, string, number][], texts: { x: number; y: number; s: string; style: string; ha?: number; h?: number }[]): Buffer {
  const L: (string | number)[] = [0, 'SECTION', 2, 'HEADER', 9, '$ACADVER', 1, 'AC1015', 9, '$DWGCODEPAGE', 3, 'ANSI_1252', 0, 'ENDSEC',
    0, 'SECTION', 2, 'TABLES', 0, 'TABLE', 2, 'STYLE', 70, styles.length];
  for (const [n, f, gen] of styles) L.push(0, 'STYLE', 2, n, 70, 0, 40, 0, 41, 1, 50, 0, 71, gen, 42, 2.5, 3, f, 4, '');
  L.push(0, 'ENDTAB', 0, 'ENDSEC', 0, 'SECTION', 2, 'ENTITIES');
  for (const t of texts) {
    L.push(0, 'TEXT', 8, 'SCHEDULE', 10, t.x, 20, t.y, 30, 0, 40, t.h ?? 2.5, 1, t.s, 7, t.style);
    if (t.ha) L.push(72, t.ha, 11, t.x, 21, t.y, 31, 0);
  }
  L.push(0, 'ENDSEC', 0, 'EOF');
  return Buffer.from(L.join('\r\n') + '\r\n', 'latin1');
}

beforeAll(() => {
  const m = JSON.parse(readFileSync(FONTS + 'manifest.json', 'utf8'));
  const fonts: Record<string, ShxFont> = {};
  for (const f of Object.values(m.fonts) as { file: string }[]) {
    const p = parseShx(new Uint8Array(readFileSync(FONTS + f.file)), f.file);
    if (p) fonts[f.file] = p;
  }
  setShxFontsForTest(m, fonts);
});

describe('the SOSA family ships inside the app', () => {
  it('finds SOSA, XARAB, XARB and their relatives by the name a drawing uses', () => {
    for (const n of ['SOSA.SHX', 'sosa', 'C:\\Fonts\\xarab.shx', 'XARB.shx', 'xarab1.shx', 'ARAB-5.SHX', 'arab.shx', 'naskh.shx', 'kufi.shx', 'roqa.shx', 'arab11.shx']) {
      expect(shxFontFor(n), n).not.toBeNull();
    }
    expect(shxFontFor('sosa')!.dir).toBe(-1);
    expect(shxFontFor('txt.shx')).toBeNull();
  });
});

describe('door schedule in خط السوسة', () => {
  const head = 'klh`[ H\x92f,hF'; // نماذج الأبواب
  const desc = 'j,wd\x9f HgfhF'; // توصيف الباب
  const win = 'Hgafh;'; // الشباك
  let scene: ReturnType<typeof buildCadScene>;
  beforeAll(() => {
    const bytes = dxf([['SOSA', 'sosa.shx', 0], ['Standard', 'txt', 0]], [
      { x: 100, y: 50, s: head, style: 'SOSA' },
      { x: 100, y: 45, s: desc, style: 'SOSA' },
      { x: 100, y: 40, s: win, style: 'SOSA', ha: 2 },
      { x: 60, y: 40, s: win, style: 'SOSA', ha: 1 },
      { x: 10, y: 45, s: 'D1', style: 'Standard' },
      { x: 20, y: 45, s: 'PVC', style: 'Standard' },
    ]);
    const doc = read(bytes);
    scene = buildCadScene(doc, 'schedule.dxf', { background: [14, 15, 16] });
    doc.free();
  });
  const at = (x: number, y: number) => scene.texts.find((t) => Math.abs(t.x + scene.origin[0] - x) < 1e-6 && Math.abs(t.y + scene.origin[1] - y) < 1e-6)!;

  it('reads the text back as Arabic for search, Quick Select and Excel', () => {
    expect(at(100, 50).lines[0]).toBe('نماذج الأبواب');
    expect(at(100, 45).lines[0]).toBe('توصيف الباب');
    expect(at(100, 40).lines[0]).toBe('الشباك');
  });

  it('keeps real Latin codes as they are', () => {
    expect(at(10, 45).lines[0]).toBe('D1');
    expect(at(20, 45).lines[0]).toBe('PVC');
    expect(at(10, 45).shx).toBeUndefined();
  });

  it('draws the Arabic with the font strokes, to the left of the insertion point', () => {
    for (const y of [50, 45]) {
      const t = at(100, y);
      expect(t.shx && t.shx.length).toBeGreaterThan(100);
      expect(t.shxX![1]).toBeLessThan(0.3);
      expect(t.shxX![0]).toBeLessThan(-4);
    }
  });

  it('lines right- and centre-aligned text up on its alignment point', () => {
    const r = at(100, 40), c = at(60, 40);
    expect(Math.abs(r.shxX![1])).toBeLessThan(1e-6);
    expect(Math.abs(c.shxX![0] + c.shxX![1])).toBeLessThan(1e-6);
  });

  it('a description never reaches into the number column on its right', () => {
    // the D1 column sits left of the description cell; the text must stay inside x <= 100
    const t = at(100, 45);
    expect(t.x + t.shxX![1] * t.h + scene.origin[0]).toBeLessThanOrEqual(100 + 0.75);
  });
});

describe('letters and brackets', () => {
  it('reads keyboard-layout Arabic with codes and brackets', () => {
    const r = recoverLegacyArabic("fhF oa'f (l) D1", 'SOSA sosa.shx', { styleProvenArabic: true });
    expect(r.text).toContain('D1');
    expect(r.text).toMatch(/[\u0600-\u06ff]/);
  });
  it('leaves Latin alone in a Latin style', () => {
    expect(recoverLegacyArabic('HPL door', 'Standard txt').text).toBe('HPL door');
  });
});

describe('SOSA letters the keyboard has no key for', () => {
  const sosa = (s: string) => recoverLegacyArabic(s, 'SOSA sosa.shx', { styleProvenArabic: true }).text;
  it('reads its high codes and its own آ / أ', () => {
    expect(sosa('Hgahl\x8d')).toBe('الشامه'); // 0x8D = ه at the end of a word
    expect(sosa('nlk')).toBe('آمن');
    expect(sosa('xfuh]')).toBe('أبعاد');
    expect(sosa('\xb0Hv')).toBe('جار');
  });
});

describe('brackets in a right-to-left font', () => {
  it('reads ")l(" typed to look like (م) as (م)', () => {
    expect(recoverLegacyArabic('Hglrhshj )l(', 'SOSA sosa.shx', { styleProvenArabic: true, rtlFont: true }).text).toBe('المقاسات (م)');
  });
  it('a backwards style in a right-to-left font cancels out', () => {
    expect(recoverLegacyArabic('Hglrhshj (l)', 'SOSA sosa.shx', { styleProvenArabic: true, rtlFont: true, backward: true }).text).toBe('المقاسات (م)');
  });
});
