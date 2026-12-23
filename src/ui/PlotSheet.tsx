import { useEffect, useRef, useState } from 'preact/hooks';
import type { CadScene } from '../engine/cad/types';
import type { StyleResult } from '../engine/cad/styles';
import type { Viewer2D } from '../viewer2d/Viewer2D';
import type { AppSettings } from '../settings';
import type { Lang, StrKey } from '../i18n/strings';
import { contentExtents } from '../viewer2d/fitExtents';
import { PAPERS, MONO, GRAY, ctbText, parseCtb, plotToCanvas, plotScale, canvasToPlotPdf, type Ctb, type PlotOpts } from '../tools/plot';
import { saveFile } from '../platform/native';
import { Sheet, Segmented } from './kit';
import { Icon } from './Icon';

interface Props {
  t: (k: StrKey) => string;
  lang: Lang;
  scene: CadScene;
  viewer: Viewer2D;
  styles: StyleResult | null;
  settings: AppSettings;
  toast: (m: string) => void;
  onClose: () => void;
}

type Area = 'extents' | 'display' | 'selection';
const SCALES = [1, 2, 5, 10, 20, 25, 50, 75, 100, 125, 200, 250, 500, 1000];

/** PLOT: paper, area, scale and plot style, with a preview, to a PDF at the paper's real size */
export function PlotSheet({ t, scene, viewer, styles, toast, onClose }: Props) {
  const [paper, setPaper] = useState('A3');
  const [landscape, setLandscape] = useState(true);
  const [area, setArea] = useState<Area>(viewer.selectionBox ? 'selection' : 'extents');
  const [scaleN, setScaleN] = useState<number>(0); // 0 = fit
  const [styleSel, setStyleSel] = useState<'none' | 'mono' | 'gray' | 'file'>('mono');
  const [ctbFile, setCtbFile] = useState<Ctb | null>(null);
  const [lw, setLw] = useState(true);
  const [dpi, setDpi] = useState(200);
  const [busy, setBusy] = useState(false);
  const prev = useRef<HTMLCanvasElement>(null);
  const fileIn = useRef<HTMLInputElement>(null);
  const mpu = viewer.fmt.mpu;

  const box = () => {
    if (area === 'display') { const v = viewer.cam.view(); return { minX: v.x0, minY: v.y0, maxX: v.x1, maxY: v.y1 }; }
    if (area === 'selection' && viewer.selectionBox) {
      const o = scene.origin, b = viewer.selectionBox;
      return { minX: b.min[0] - o[0], minY: b.min[1] - o[1], maxX: b.max[0] - o[0], maxY: b.max[1] - o[1] };
    }
    return contentExtents(scene, viewer.visible);
  };
  const ctb = styleSel === 'mono' ? MONO : styleSel === 'gray' ? GRAY : styleSel === 'file' ? ctbFile : null;
  const opts = (d: number): PlotOpts => ({
    paper, landscape, dpi: d, box: box(), mmPerUnit: scaleN && mpu ? (mpu * 1000) / scaleN : null,
    ctb, lineweights: lw, visible: viewer.visible, texts: viewer.settings.showText !== false, fills: viewer.settings.showFills !== false, hatches: viewer.settings.showHatches !== false,
  });
  const info = plotScale(opts(dpi));
  const fitN = mpu ? (mpu * 1000) / info.fit : 0;

  useEffect(() => {
    const id = setTimeout(() => {
      const c = prev.current;
      if (!c) return;
      try {
        const tmp = document.createElement('canvas');
        plotToCanvas(scene, styles, opts(36), tmp);
        c.width = tmp.width; c.height = tmp.height;
        c.getContext('2d')!.drawImage(tmp, 0, 0);
      } catch { /* preview only */ }
    }, 120);
    return () => clearTimeout(id);
  }, [paper, landscape, area, scaleN, styleSel, ctbFile, lw]);

  const loadCtb = async (f: File) => {
    try {
      const c = parseCtb(await ctbText(new Uint8Array(await f.arrayBuffer())), f.name);
      setCtbFile(c); setStyleSel('file');
      toast(`${t('plotStyle')}: ${f.name}`);
    } catch { toast(t('badCtb')); }
  };
  const doPlot = async () => {
    setBusy(true);
    try {
      await new Promise((r) => setTimeout(r, 30));
      const cv = document.createElement('canvas');
      const P = plotToCanvas(scene, styles, opts(dpi), cv);
      const pdf = await canvasToPlotPdf(cv, P.wMm, P.hMm);
      cv.width = cv.height = 1;
      const nm = `${scene.name.replace(/\.[^.]+$/, '')} - ${paper}${scaleN ? ` 1-${scaleN}` : ''}.pdf`;
      await saveFile(nm, pdf, 'application/pdf');
      toast(t('plotDone'));
    } catch (e: any) { toast(`${t('failed')}: ${e?.message ?? e}`); } finally { setBusy(false); }
  };

  return (
    <Sheet title={t('plot')} onClose={onClose} wide>
      <div class="plot-sheet">
        <div class="plot-preview"><canvas ref={prev} /></div>
        <div class="field"><span>{t('paper')}</span>
          <select class="search" value={paper} onChange={(e) => setPaper((e.target as HTMLSelectElement).value)}>
            {Object.keys(PAPERS).map((p) => <option value={p}>{p} ({PAPERS[p][0]}×{PAPERS[p][1]} mm)</option>)}
          </select>
        </div>
        <div class="field"><span>{t('orientation')}</span>
          <Segmented value={landscape ? 'l' : 'p'} onChange={(v) => setLandscape(v === 'l')} options={[{ v: 'l', label: t('landscape') }, { v: 'p', label: t('portrait') }]} />
        </div>
        <div class="field"><span>{t('plotArea')}</span>
          <Segmented value={area} onChange={(v) => setArea(v as Area)} options={[{ v: 'extents', label: t('zoomExt') }, { v: 'display', label: t('display') }, ...(viewer.selectionBox ? [{ v: 'selection', label: t('selection') } as const] : [])]} />
        </div>
        <div class="field"><span>{t('plotScale')}</span>
          <select class="search" value={String(scaleN)} disabled={!mpu} onChange={(e) => setScaleN(Number((e.target as HTMLSelectElement).value))}>
            <option value="0">{t('fitPaper')}{fitN ? ` (≈ 1:${fitN >= 10 ? Math.round(fitN) : fitN.toFixed(1)})` : ''}</option>
            {SCALES.map((n) => <option value={String(n)}>1:{n}</option>)}
          </select>
        </div>
        {!mpu && <p class="muted small">{t('plotNoUnit')}</p>}
        <div class="field"><span>{t('plotStyle')}</span>
          <select class="search" value={styleSel} onChange={(e) => { const v = (e.target as HTMLSelectElement).value as any; if (v === 'load') fileIn.current?.click(); else setStyleSel(v); }}>
            <option value="none">{t('ctbNone')}</option>
            <option value="mono">monochrome.ctb</option>
            <option value="gray">grayscale.ctb</option>
            {ctbFile && <option value="file">{ctbFile.name}</option>}
            <option value="load">{t('ctbLoad')}</option>
          </select>
          <input ref={fileIn} type="file" accept=".ctb,.stb,application/octet-stream" hidden onChange={(e) => { const f = (e.target as HTMLInputElement).files?.[0]; if (f) loadCtb(f); (e.target as HTMLInputElement).value = ''; }} />
        </div>
        <div class="row gap wrap">
          <button class={`chip ${lw ? 'on' : ''}`} onClick={() => setLw(!lw)}>{t('plotLw')}</button>
          {[150, 200, 300].map((d) => <button class={`chip ${dpi === d ? 'on' : ''}`} onClick={() => setDpi(d)}>{d} dpi</button>)}
        </div>
        <p class="muted small" dir="ltr">{info.wMm}×{info.hMm} mm · {Math.round(info.dpi)} dpi · {info.wPx}×{info.hPx}px</p>
        <button class="btn primary" disabled={busy} onClick={doPlot}>{busy ? <span class="spinner" /> : <Icon name="plot" size={18} />}{t('plotPdf')}</button>
      </div>
    </Sheet>
  );
}
