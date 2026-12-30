/**
 * The old Arabic SHX fonts that ship inside OWLCAD (public/fonts/shx), found by
 * the file name a drawing's text style asks for. Loaded once, on demand.
 * © 2026 OWLEMAR · Mohamed Atef Emara. All Rights Reserved.
 */
import { parseShx, type ShxFont } from './shx';

interface Manifest { fonts: Record<string, { file: string; dir: number }>; alias: Record<string, string> }

let manifest: Manifest | null = null;
let manifestTried = false;
const loaded = new Map<string, ShxFont | null>();

/** "C:\Fonts\SOSA.SHX", "sosa", "Sosa.shx" → "sosa.shx" */
export function shxKey(font: string): string {
  let n = (font || '').trim().split(/[\\/]/).pop()!.toLowerCase();
  if (!n) return '';
  if (!/\.[a-z0-9]+$/.test(n)) n += '.shx';
  return n;
}

function fileFor(key: string): string | null {
  if (!manifest) return null;
  if (manifest.fonts[key]) return manifest.fonts[key].file;
  const a = manifest.alias[key];
  return a && manifest.fonts[a] ? manifest.fonts[a].file : null;
}

/** fetch the fonts these style font names need (unknown names are skipped) */
export async function ensureShxFonts(names: string[], base: string, get: (url: string) => Promise<ArrayBuffer | null> = defaultGet): Promise<void> {
  if (!base) return;
  if (!manifestTried) {
    manifestTried = true;
    try {
      const b = await get(new URL('manifest.json', base).href);
      if (b) manifest = JSON.parse(new TextDecoder().decode(b));
    } catch { manifest = null; }
  }
  if (!manifest) return;
  const want = new Set<string>();
  for (const n of names) { const f = fileFor(shxKey(n)); if (f && !loaded.has(f)) want.add(f); }
  await Promise.all([...want].map(async (f) => {
    try {
      const b = await get(new URL(f, base).href);
      loaded.set(f, b ? parseShx(new Uint8Array(b), f) : null);
    } catch { loaded.set(f, null); }
  }));
}

async function defaultGet(url: string): Promise<ArrayBuffer | null> {
  const r = await fetch(url);
  return r.ok ? r.arrayBuffer() : null;
}

/** a font already loaded for this style font name, or null */
export function shxFontFor(font: string): ShxFont | null {
  const f = fileFor(shxKey(font));
  return f ? loaded.get(f) ?? null : null;
}

/** tests: use these fonts directly */
export function setShxFontsForTest(m: Manifest, fonts: Record<string, ShxFont>) {
  manifest = m; manifestTried = true;
  for (const [k, v] of Object.entries(fonts)) loaded.set(k, v);
}
