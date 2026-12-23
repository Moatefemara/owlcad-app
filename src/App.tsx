import { useEffect, useRef, useState, useCallback } from 'preact/hooks';
import { Home } from './ui/Home';
import { CadView } from './ui/CadView';
import { BimView, type BimModel } from './ui/BimView';
import { OwlcadOwl } from './brand/OwlcadLogo';
import { Splash } from './brand/Splash';
import { STRINGS, type StrKey } from './i18n/strings';
import { SettingsPage } from './ui/SettingsPage';
import { WhatsNew } from './ui/WhatsNew';
import { loadSettings, storeSettings, applyChrome, bgColor, type AppSettings } from './settings';
import type { CadScene } from './engine/cad/types';
import { openCad, openIfc, openRvt, resetCadWorker } from './engine/client';
import { rememberFile, loadBytes, fileKey, listRecent, type RecentFile } from './platform/storage';
import { watchIncomingFiles, setupChrome, onBackButton } from './platform/native';

declare const __APP_VERSION__: string;


type Screen =
  | { s: 'home' }
  | { s: 'loading'; name: string; pct: number; stage: string }
  | { s: 'cad'; scene: CadScene; key: string }
  | { s: 'bim'; model: BimModel; key: string };

const CAD_EXT = new Set(['dwg', 'dxf', 'dgn']);
const RVT_EXT = new Set(['rvt', 'rfa', 'rte', 'rft']);

function sniff(name: string, buf: ArrayBuffer): string {
  const ext = (name.split('.').pop() ?? '').toLowerCase();
  const b = new Uint8Array(buf, 0, Math.min(64, buf.byteLength));
  const head = String.fromCharCode(...b);
  if (head.startsWith('AC10')) return 'dwg';
  if (head.startsWith('glTF')) return 'glb';
  if (/^ISO-10303-21/.test(head)) return 'ifc';
  if (b[0] === 0xd0 && b[1] === 0xcf && b[2] === 0x11 && b[3] === 0xe0) return RVT_EXT.has(ext) ? ext : (ext === 'dgn' ? 'dgn' : 'rvt');
  if (/^\s*0\s*\r?\n\s*SECTION/.test(head)) return 'dxf';
  return ext;
}

export function App() {
  const [settings, setSettings] = useState<AppSettings>(loadSettings);
  const [showSettings, setShowSettings] = useState(false);
  const lang = settings.lang;
  const [screen, setScreen] = useState<Screen>({ s: 'home' });
  const set = useCallback((p: Partial<AppSettings>) => setSettings((prev) => { const n = { ...prev, ...p }; storeSettings(n); return n; }), []);
  const replace = useCallback((n: AppSettings) => { storeSettings(n); setSettings(n); }, []);
  useEffect(() => { applyChrome(settings); }, [settings.uiTheme, settings.accent]);
  const [toastMsg, setToastMsg] = useState('');
  const toastTimer = useRef(0);
  const backHandler = useRef<(() => boolean) | null>(null);
  const openSeq = useRef(0);

  const t = useCallback((k: StrKey) => STRINGS[lang][k] ?? STRINGS.en[k] ?? k, [lang]);
  const setLang = (l: AppSettings['lang']) => set({ lang: l });
  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
  }, [lang]);

  const toast = useCallback((m: string) => {
    setToastMsg(m);
    clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToastMsg(''), 3200);
  }, []);

  const openBytes = useCallback(async (name: string, buf: ArrayBuffer) => {
    const seq = ++openSeq.current;
    const kind = sniff(name, buf);
    const key = fileKey(name, buf.byteLength);
    const progress = (pct: number, stage: string) => {
      if (openSeq.current === seq) setScreen({ s: 'loading', name, pct, stage });
    };
    progress(2, 'read');
    rememberFile(name, buf.slice(0)).catch(() => {});
    try {
      if (CAD_EXT.has(kind)) {
        const scene = await openCad(buf, name, bgColor(settings), progress);
        if (openSeq.current !== seq) return;
        setScreen({ s: 'cad', scene, key });
      } else if (RVT_EXT.has(kind)) {
        const r = await openRvt(buf, (p, m) => progress(p, m));
        if (openSeq.current !== seq) return;
        const h = r.header ?? {};
        setScreen({
          s: 'bim', key, model: {
            name, format: 'rvt', glb: r.glb, bim: r.bim ? { ...r.bim, params: r.params ?? undefined } : r.bim, warnings: r.warnings ?? [],
            meta: { 'Revit': h.revitVersion ?? '', Build: h.build ?? '', Title: h.title ?? '', 'Last saved': h.lastSaved ?? '', Elements: r.elementCount, Levels: r.storeyCount, 'Read in': `${(r.elapsedMs / 1000).toFixed(1)} s` },
          },
        });
      } else if (kind === 'ifc') {
        const r = await openIfc(buf, progress);
        if (openSeq.current !== seq) return;
        setScreen({ s: 'bim', key, model: { name, format: 'ifc', buckets: r.buckets, ifcElements: r.elements, warnings: [], meta: { Schema: r.schema, Elements: Object.keys(r.elements).length } } });
      } else if (kind === 'glb' || kind === 'gltf') {
        setScreen({ s: 'bim', key, model: { name, format: 'glb', glb: buf, warnings: [], meta: {} } });
      } else {
        setScreen({ s: 'home' });
        toast(t('unsupported'));
      }
    } catch (e: any) {
      if (openSeq.current !== seq) return;
      console.error(e);
      if (CAD_EXT.has(kind)) resetCadWorker();
      setScreen({ s: 'home' });
      const msg = String(e?.message ?? e);
      toast(msg === 'not-cad' ? t('unsupported') : `${t('failed')}: ${msg.slice(0, 160)}`);
    }
  }, [settings.bg, settings.bgCustom, t, toast]);

  const openRecent = async (r: RecentFile) => {
    const buf = await loadBytes(r.key);
    if (!buf) { toast(t('failed')); return; }
    openBytes(r.name, buf);
  };

  useEffect(() => {
    setupChrome(settings.uiTheme !== 'light');
  }, [settings.uiTheme]);

  useEffect(() => {
    let incoming = false;
    watchIncomingFiles((name, buf) => { incoming = true; openBytes(name, buf); });
    onBackButton(() => {
      if (showSettingsRef.current) { setShowSettings(false); return true; }
      if (backHandler.current) return backHandler.current();
      return false;
    });
    if (settings.reopenLast) {
      setTimeout(async () => {
        if (incoming) return;
        const r = (await listRecent()).sort((a, b) => b.openedAt - a.openedAt)[0];
        if (r) openRecent(r);
      }, 300);
    }
  }, []);
  // after an update: what changed and where it is (not on a fresh install, not under test unless asked)
  const [news, setNews] = useState(() => {
    if (settings.seenVersion === __APP_VERSION__) return false;
    const auto = typeof navigator !== 'undefined' && (navigator as any).webdriver;
    return !auto || /news/.test(location.search);
  });
  const closeNews = () => { setNews(false); set({ seenVersion: __APP_VERSION__ }); };
  const showSettingsRef = useRef(false);
  showSettingsRef.current = showSettings;

  const goHome = () => { openSeq.current++; setScreen({ s: 'home' }); };
  const registerBack = useCallback((fn: (() => boolean) | null) => { backHandler.current = fn; }, []);

  return (
    <div class="app">
      {screen.s === 'home' && <Home lang={lang} setLang={setLang} t={t} onFile={openBytes} onRecent={openRecent} version={__APP_VERSION__} onSettings={() => setShowSettings(true)} onNews={() => setNews(true)} />}
      {screen.s === 'loading' && (
        <div class="loading">
          <div class="loading-owl"><OwlcadOwl size={120} /></div>
          <b dir="auto">{screen.name}</b>
          <div class="progress"><i style={{ width: `${Math.max(4, Math.min(100, screen.pct))}%` }} /></div>
          <small>{(STRINGS[lang] as any)[`stage_${screen.stage}`] ?? screen.stage}</small>
          <button class="btn ghost" onClick={goHome}>{t('back')}</button>
        </div>
      )}
      {screen.s === 'cad' && (
        <CadView key={screen.key} scene={screen.scene} fileKey={screen.key} lang={lang} t={t} settings={settings} set={set} openSettings={() => setShowSettings(true)} onBack={goHome} toast={toast} registerBack={registerBack} />
      )}
      {screen.s === 'bim' && (
        <BimView model={screen.model} fileKey={screen.key} lang={lang} t={t} light={settings.uiTheme === 'light'} settings={settings} set={set} onBack={goHome} toast={toast} registerBack={registerBack} />
      )}
      {showSettings && <SettingsPage s={settings} set={set} replace={replace} t={t} onClose={() => setShowSettings(false)} toast={toast} />}
      {toastMsg && <div class="toast" role="status">{toastMsg}</div>}
      {news && screen.s === 'home' && <WhatsNew lang={lang} version={__APP_VERSION__} onClose={closeNews} />}
      <Splash dark={settings.uiTheme !== 'light'} version={__APP_VERSION__} />
    </div>
  );
}
