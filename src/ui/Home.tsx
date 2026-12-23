import { useEffect, useRef, useState } from 'preact/hooks';
import { OwlcadOwl, OwlcadWordmark } from '../brand/OwlcadLogo';
import { Icon } from './Icon';
import { Sheet, Segmented, fmtSize } from './kit';
import { listRecent, forget, togglePin, type RecentFile } from '../platform/storage';
import type { Lang, StrKey } from '../i18n/strings';

interface Props {
  lang: Lang;
  setLang: (l: Lang) => void;
  t: (k: StrKey) => string;
  onFile: (name: string, buf: ArrayBuffer) => void;
  onRecent: (r: RecentFile) => void;
  version: string;
  onSettings: () => void;
  onNews: () => void;
}

export const ACCEPT = '.dwg,.dxf,.dgn,.rvt,.rfa,.ifc,.glb,.gltf';

export function Home({ lang, setLang, t, onFile, onRecent, version, onSettings, onNews }: Props) {
  const [recent, setRecent] = useState<RecentFile[]>([]);
  const [drag, setDrag] = useState(false);
  const [about, setAbout] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const refresh = () => listRecent().then(setRecent);
  useEffect(() => { refresh(); }, []);

  const pick = () => input.current?.click();
  const take = async (f: File | undefined | null) => {
    if (!f) return;
    onFile(f.name, await f.arrayBuffer());
  };

  return (
    <div class={`home ${drag ? 'drag' : ''}`}
      onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
      onDragLeave={() => setDrag(false)}
      onDrop={(e) => { e.preventDefault(); setDrag(false); take(e.dataTransfer?.files?.[0]); }}>
      <div class="home-bg" aria-hidden="true" />
      <header class="home-head">
        <div class="brand">
          <OwlcadOwl size={44} />
          <div>
            <OwlcadWordmark height={20} />
            <small>{t('tagline')} <span class="ver-chip" dir="ltr">v{version}</span></small>
          </div>
        </div>
        <div class="head-actions">
          <button class="chip" onClick={() => setLang(lang === 'ar' ? 'en' : 'ar')}><Icon name="lang" size={16} />{lang === 'ar' ? 'EN' : 'ع'}</button>
          <button class="icon-btn" onClick={onSettings} aria-label={t('settings')}><Icon name="gear" /></button>
          <button class="icon-btn" onClick={() => setAbout(true)} aria-label={t('about')}><Icon name="info" /></button>
        </div>
      </header>

      <section class="hero">
        <button class="open-card" onClick={pick}>
          <div class="open-icon"><Icon name="open" size={34} stroke={1.6} /></div>
          <div>
            <b>{t('open')}</b>
            <small dir="ltr">{t('openHint')}</small>
          </div>
        </button>
        <button class="news-card" data-act="news" onClick={onNews}>
          <span class="news-dot" />
          <div><b>{lang === 'ar' ? `الجديد في ${version}` : `What's new in ${version}`}</b><small>{lang === 'ar' ? 'ريفيت واقعي، فتح الأبواب، تجوّل، حصر، ماركب، تحريك أنعم' : 'Realistic Revit, doors that open, walk, take-off, markup, smoother moving'}</small></div>
          <Icon name="back" size={18} />
        </button>
        <p class="drop-hint">{t('dropHint')}</p>
        <input ref={input} type="file" hidden onChange={(e) => { const f = (e.target as HTMLInputElement).files?.[0]; (e.target as HTMLInputElement).value = ''; take(f); }} />
      </section>

      <section class="recent">
        <h2>{t('recent')}</h2>
        {!recent.length && <p class="muted empty">{t('noRecent')}</p>}
        <ul class="recent-grid">
          {recent.map((r) => (
            <li>
              <button class="recent-card" onClick={() => onRecent(r)}>
                <div class="thumb">{r.thumb ? <img src={r.thumb} alt="" /> : <span class="ext">{r.ext.toUpperCase()}</span>}</div>
                <div class="meta">
                  <b dir="auto">{r.name}</b>
                  <small><span class="badge">{r.ext.toUpperCase()}</span> {fmtSize(r.size)} · {new Date(r.openedAt).toLocaleDateString(lang === 'ar' ? 'ar-EG' : 'en-GB')}</small>
                </div>
              </button>
              <div class="recent-actions">
                <button class={`icon-btn sm ${r.pinned ? 'on' : ''}`} onClick={async () => { await togglePin(r.key); refresh(); }} title={r.pinned ? t('unpin') : t('pin')}><Icon name="pin" size={16} /></button>
                <button class="icon-btn sm" onClick={async () => { await forget(r.key); refresh(); }} title={t('remove')}><Icon name="trash" size={16} /></button>
              </div>
            </li>
          ))}
        </ul>
      </section>

      {about && (
        <Sheet title={t('about')} onClose={() => setAbout(false)}>
          <div class="about">
            <OwlcadOwl size={96} />
            <OwlcadWordmark height={26} />
            <p>{t('tagline')} · {t('version_')} {version}</p>
            <p class="muted">{t('offline')}</p>
            <div class="field"><span>{t('language')}</span>
              <Segmented value={lang} onChange={setLang} options={[{ v: 'ar', label: 'العربية' }, { v: 'en', label: 'English' }]} />
            </div>
            <h4>{t('engines')}</h4>
            <ul class="licenses" dir="ltr">
              <li>cadkit-wasm 0.5.8 — DWG/DXF/DGN reader (MIT OR Apache-2.0)</li>
              <li>rvt-rs 0.29.0 — Revit reader (Apache-2.0)</li>
              <li>web-ifc 0.0.72 — IFC reader (MPL-2.0)</li>
              <li>three.js (MIT) · Preact (MIT) · earcut (ISC) · Capacitor (MIT)</li>
            </ul>
            <p class="credit">{t('credit')}</p>
          </div>
        </Sheet>
      )}
    </div>
  );
}
