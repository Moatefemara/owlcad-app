/** The drawing's dimension styles: from the DXF DIMSTYLE table when the file is DXF text, otherwise
 * the current style from the header plus every style its dimensions use, measured from their pictures. */
import { dimVars } from './dimsynth';

export interface FileDimStyleRec {
  name: string; txt: number; asz: number; exo: number; exe: number; gap: number;
  arrow?: 'arrow' | 'tick' | 'dot'; dec?: number; lfac?: number; post?: string; source: 'table' | 'header' | 'measured';
}

/** DIMSTYLE table of an ASCII DXF */
export function dimStylesFromDxf(bytes: Uint8Array): FileDimStyleRec[] {
  // the tables come early; reading the first few MB is enough and keeps big files quick
  const head = new TextDecoder('latin1').decode(bytes.subarray(0, Math.min(bytes.length, 8 << 20)));
  const t0 = head.search(/\n\s*2\r?\n\s*DIMSTYLE\r?\n/);
  if (t0 < 0) return [];
  const end = head.indexOf('ENDTAB', t0);
  const lines = head.slice(t0 + 1, end > 0 ? end : undefined).split(/\r?\n/);
  const out: FileDimStyleRec[] = [];
  let cur: Record<string, string> | null = null;
  const flush = () => {
    if (!cur || !cur['2']) return;
    const n = (c: string, d: number) => { const v = parseFloat(cur![c]); return Number.isFinite(v) ? v : d; };
    const sc = n('40', 1) || 1;
    const tsz = n('142', 0);
    out.push({
      name: cur['2'], txt: n('140', 2.5) * sc, asz: n('41', 2.5) * sc, exo: n('42', 0.625) * sc, exe: n('44', 1.25) * sc, gap: Math.abs(n('147', 0.625)) * sc,
      arrow: tsz > 0 ? 'tick' : 'arrow', dec: Math.round(n('271', 2)), lfac: n('144', 1) || 1, post: cur['3'] ?? '', source: 'table',
    });
  };
  for (let i = 0; i + 1 < lines.length; i += 2) {
    const code = lines[i].trim(), val = lines[i + 1].trim();
    if (code === '0') { flush(); cur = val === 'DIMSTYLE' ? {} : null; continue; }
    if (cur && !(code in cur)) cur[code] = val;
  }
  flush();
  return out;
}

const arrowKind = (block: string): 'arrow' | 'tick' | 'dot' | undefined => {
  const b = block.toUpperCase();
  if (/TICK|OBLIQUE|ARCHTICK/.test(b)) return 'tick';
  if (/DOT/.test(b)) return 'dot';
  if (/CLOSED|OPEN|ARROW|_/.test(b)) return 'arrow';
  return undefined;
};

/** styles from the header and from the dimensions in the model (DWG and binary DXF) */
export function dimStylesFromDoc(doc: any, model: number, header: Record<string, any>): FileDimStyleRec[] {
  const out = new Map<string, FileDimStyleRec>();
  const hv = dimVars(header);
  let curName = String(header?.['dxf.$DIMSTYLE'] ?? header?.['dwg.header.DIMSTYLE'] ?? header?.DIMSTYLE ?? 'Standard');
  // DWG keeps a handle there, not a name
  if (/^[0-9A-F]+$/i.test(curName)) curName = 'Current';
  out.set(curName, { name: curName, txt: hv.txt * hv.scale, asz: hv.asz * hv.scale, exo: hv.exo * hv.scale, exe: hv.exe * hv.scale, gap: Math.abs(hv.gap) * hv.scale, arrow: hv.tsz > 0 ? 'tick' : 'arrow', dec: hv.dec, lfac: hv.lfac, post: hv.post, source: 'header' });
  try {
    const page: any = doc.entities(model, { kinds: ['dimension'], limit: 400 });
    const seen = new Set<string>();
    for (const { entity } of page.entities ?? []) {
      const k = entity.kind ?? {};
      const name = String(k.style ?? '');
      if (!name || seen.has(name) || !k.block) continue;
      let b: any = null;
      try { b = doc.block(k.block); } catch { b = null; }
      if (!b) continue;
      let txt = 0, asz = 0, arrow: FileDimStyleRec['arrow'];
      for (const e of b.entities ?? []) {
        const ek = e.kind ?? {};
        if ((ek.type === 'text' || ek.type === 'm_text') && ek.height > 0) txt = Math.max(txt, ek.height);
        if (ek.type === 'insert' && ek.scale) { asz = Math.max(asz, Math.abs(ek.scale.x ?? 0)); arrow = arrowKind(String(ek.block ?? '')) ?? arrow; }
      }
      if (!(txt > 0)) continue;
      seen.add(name);
      if (out.has(name) && out.get(name)!.source !== 'measured') { const h = out.get(name)!; h.txt = txt; if (asz > 0) h.asz = asz; if (arrow) h.arrow = arrow; continue; }
      out.set(name, { name, txt, asz: asz > 0 ? asz : txt, exo: txt * 0.25, exe: txt * 0.5, gap: txt * 0.25, arrow: arrow ?? 'arrow', dec: hv.dec, lfac: hv.lfac, source: 'measured' });
    }
  } catch { /* header style only */ }
  return [...out.values()];
}
