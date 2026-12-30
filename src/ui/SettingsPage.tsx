import { SLOGAN_EN, COPYRIGHT, AUTHOR } from '../brand/Splash';
import { OwlcadOwl, OwlcadWordmark } from '../brand/OwlcadLogo';
declare const __APP_VERSION__: string;
import { useRef } from 'preact/hooks';
import { Icon } from './Icon';
import { Toggle, Segmented } from './kit';
import { ACCENTS, MARKUP_COLORS, TOOLBAR_ALL, TOOLBAR_MAX, DEFAULTS, sanitize, type AppSettings, type ToolbarId } from '../settings';
import type { StrKey } from '../i18n/strings';
import { saveFile } from '../platform/native';
import { clearRecent } from '../platform/storage';

interface Props {
  s: AppSettings;
  set: (p: Partial<AppSettings>) => void;
  replace: (s: AppSettings) => void;
  t: (k: StrKey) => string;
  onClose: () => void;
  toast: (m: string) => void;
}

export const TOOL_META: Record<ToolbarId, { icon: string; label: StrKey }> = {
  select: { icon: 'hand', label: 'select' },
  draw: { icon: 'line', label: 'draw' },
  modify: { icon: 'move', label: 'modify' },
  measure: { icon: 'ruler', label: 'measure' },
  dims: { icon: 'dims', label: 'dims' },
  markup: { icon: 'pen', label: 'markup' },
  qto: { icon: 'qto', label: 'qtoShort' },
  layers: { icon: 'layers', label: 'layers' },
  display: { icon: 'display', label: 'display' },
  command: { icon: 'terminal', label: 'command' },
  find: { icon: 'search', label: 'find' },
  layouts: { icon: 'sheet', label: 'layouts' },
  refs: { icon: 'link', label: 'refs' },
  export: { icon: 'share', label: 'export' },
  extents: { icon: 'extents', label: 'zoomExt' },
  settings: { icon: 'gear', label: 'settings' },
};

function Slider({ label, value, min, max, step, fmt, onChange }: { label: string; value: number; min: number; max: number; step: number; fmt?: (v: number) => string; onChange: (v: number) => void }) {
  return (
    <div class="field"><span>{label} <b dir="ltr">{fmt ? fmt(value) : value}</b></span>
      <input type="range" min={min} max={max} step={step} value={value} onInput={(e) => onChange(parseFloat((e.target as HTMLInputElement).value))} />
    </div>
  );
}

function Section({ icon, title, children }: { icon: string; title: string; children: any }) {
  return (
    <section class="set-sec">
      <h3><Icon name={icon} size={18} />{title}</h3>
      <div class="set-card">{children}</div>
    </section>
  );
}

export function SettingsPage({ s, set, replace, t, onClose, toast }: Props) {
  const fileIn = useRef<HTMLInputElement>(null);
  const tb = s.toolbar;
  const toggleTool = (id: ToolbarId) => {
    if (tb.includes(id)) { if (tb.length > 1) set({ toolbar: tb.filter((x) => x !== id) }); }
    else if (tb.length < TOOLBAR_MAX) set({ toolbar: [...tb, id] });
    else toast(t('max6'));
  };
  const move = (id: ToolbarId, d: -1 | 1) => {
    const i = tb.indexOf(id), j = i + d;
    if (i < 0 || j < 0 || j >= tb.length) return;
    const n = tb.slice(); [n[i], n[j]] = [n[j], n[i]];
    set({ toolbar: n });
  };
  const exportSettings = async () => {
    try {
      await saveFile('owlcad-settings.json', new Blob([JSON.stringify(s, null, 2)], { type: 'application/json' }), 'application/json');
      toast(t('saved'));
    } catch (e: any) { toast(`${t('failed')}: ${e?.message ?? e}`); }
  };
  const importSettings = async (f: File | undefined) => {
    if (!f) return;
    try { replace(sanitize(JSON.parse(await f.text()))); toast(t('imported')); } catch { toast(t('failed')); }
  };
  const off = (v: number) => `${Math.round(v)} px`;
  const x = (v: number) => `× ${v.toFixed(2)}`;
  const ordered: ToolbarId[] = [...tb, ...TOOLBAR_ALL.filter((id) => !tb.includes(id))];

  return (
    <div class="settings-page" role="dialog" aria-label={t('settings')}>
      <header class="settings-head">
        <button class="icon-btn" onClick={onClose} aria-label={t('back')}><Icon name="back" /></button>
        <h2>{t('settings')}</h2>
        <span />
      </header>
      <div class="settings-body">
        <Section icon="palette" title={t('appearance')}>
          <div class="field"><span>{t('language')}</span>
            <Segmented value={s.lang} onChange={(v) => set({ lang: v })} options={[{ v: 'ar', label: 'العربية' }, { v: 'en', label: 'English' }]} />
          </div>
          <div class="field"><span>{t('uiTheme')}</span>
            <Segmented value={s.uiTheme} onChange={(v) => set({ uiTheme: v })} options={[{ v: 'graphite', label: t('uiGraphite') }, { v: 'midnight', label: t('uiMidnight') }, { v: 'light', label: t('uiLight') }]} />
          </div>
          <div class="field"><span>{t('accent')}</span>
            <div class="swatches">
              {ACCENTS.map((c) => <button class={`swatch lg ${s.accent.toUpperCase() === c ? 'on' : ''}`} style={{ background: c }} onClick={() => set({ accent: c })} aria-label={c} />)}
            </div>
          </div>
        </Section>

        <Section icon="image" title={t('drawingBg')}>
          <div class="bg-grid">
            {(['dark', 'charcoal', 'light', 'blueprint'] as const).map((b) => (
              <button class={`bg-tile bg-${b} ${s.bg === b ? 'on' : ''}`} onClick={() => set({ bg: b })}>
                <i /><span>{t(({ dark: 'dark', charcoal: 'bgCharcoal', light: 'light', blueprint: 'blueprint' } as const)[b])}</span>
              </button>
            ))}
            <label class={`bg-tile ${s.bg === 'custom' ? 'on' : ''}`}>
              <i style={{ background: s.bgCustom }} /><span>{t('bgCustom')}</span>
              <input type="color" value={s.bgCustom} onInput={(e) => set({ bg: 'custom', bgCustom: (e.target as HTMLInputElement).value })} />
            </label>
          </div>
        </Section>

        <Section icon="layers" title={t('drawing')}>
          <div class="field"><span>{t('colorMode')}</span>
            <Segmented value={s.colorMode} onChange={(v) => set({ colorMode: v })} options={[{ v: 'drawn', label: t('cmDrawn') }, { v: 'layer', label: t('cmLayer') }, { v: 'mono', label: t('cmMono') }, { v: 'gray', label: t('cmGray') }]} />
          </div>
          <Slider label={t('lineWidth')} value={s.lineWidth} min={0.5} max={4} step={0.25} fmt={(v) => v.toFixed(2)} onChange={(v) => set({ lineWidth: v })} />
          <div class="field"><span>{t('lineweights')}</span>
            <Segmented value={s.lwMode} onChange={(v) => set({ lwMode: v })} options={[{ v: 'on', label: t('on') }, { v: 'file', label: t('lwFile') }, { v: 'off', label: t('off') }]} />
          </div>
          <Slider label={t('lwScale')} value={s.lwScale} min={0.25} max={4} step={0.25} fmt={x} onChange={(v) => set({ lwScale: v })} />
          <Toggle label={t('linetypes')} checked={s.linetypes} onChange={(b) => set({ linetypes: b })} />
          <Slider label={t('ltScale')} value={s.ltScale} min={0.1} max={10} step={0.1} fmt={x} onChange={(v) => set({ ltScale: v })} />
          <Toggle label={t('showText')} checked={s.showText} onChange={(b) => set({ showText: b })} />
          <Slider label={t('textScale')} value={s.textScale} min={0.5} max={2} step={0.05} fmt={x} onChange={(v) => set({ textScale: v })} />
          <Toggle label={t('fills')} checked={s.showFills} onChange={(b) => set({ showFills: b })} />
          <Slider label={t('fillOpacity')} value={s.fillOpacity} min={0.1} max={1} step={0.05} fmt={(v) => `${Math.round(v * 100)}%`} onChange={(v) => set({ fillOpacity: v })} />
          <Toggle label={t('showImages')} checked={s.showImages} onChange={(b) => set({ showImages: b })} />
          <Toggle label={t('grid')} checked={s.grid} onChange={(b) => set({ grid: b })} />
        </Section>

        <Section icon="cube" title={t('bim3d')}>
          <div class="field"><span>{t('mode3d')}</span>
            <Segmented value={s.bimMode} onChange={(v) => set({ bimMode: v })} options={[{ v: 'edges', label: t('edges') }, { v: 'shaded', label: t('shaded') }, { v: 'realistic', label: t('realistic') }, { v: 'wire', label: t('wire') }, { v: 'xray', label: t('xray') }]} />
          </div>
          <div class="field"><span>{t('colors3d')}</span>
            <Segmented value={s.bimColors} onChange={(v) => set({ bimColors: v })} options={[{ v: 'auto', label: t('colorsAuto') }, { v: 'clay', label: t('colorsClay') }, { v: 'file', label: t('colorsFile') }]} />
          </div>
          <div class="field"><span>{t('bg3d')}</span>
            <Segmented value={s.bimBg} onChange={(v) => set({ bimBg: v })} options={[{ v: 'sky', label: t('sky') }, { v: 'light', label: t('light') }, { v: 'dark', label: t('dark') }]} />
          </div>
          <Toggle label={t('ground')} checked={s.bimGrid} onChange={(b) => set({ bimGrid: b })} />
          <Toggle label={t('viewCube')} checked={s.bimCube} onChange={(b) => set({ bimCube: b })} />
        </Section>

        <Section icon="ruler" title={t('measuring')}>
          <div class="field"><span>{t('displayUnits')}</span>
            <Segmented value={s.units} onChange={(v) => set({ units: v })} options={[{ v: 'auto', label: t('auto') }, { v: 'mm', label: t('u_mm') }, { v: 'cm', label: t('u_cm') }, { v: 'm', label: t('u_m') }, { v: 'in', label: t('u_in') }, { v: 'ft', label: t('u_ft') }]} />
          </div>
          <div class="field"><span>{t('areaUnit')}</span>
            <Segmented value={s.areaUnit} onChange={(v) => set({ areaUnit: v })} options={[{ v: 'auto', label: t('auto') }, { v: 'mm2', label: t('a_mm2') }, { v: 'cm2', label: t('a_cm2') }, { v: 'm2', label: t('a_m2') }, { v: 'ft2', label: t('a_ft2') }]} />
          </div>
          <Slider label={t('decimals')} value={s.decimals} min={-1} max={6} step={1} fmt={(v) => (v < 0 ? t('auto') : String(v))} onChange={(v) => set({ decimals: v })} />
          <Slider label={t('angleDecimals')} value={s.angleDecimals} min={0} max={4} step={1} onChange={(v) => set({ angleDecimals: v })} />
          <Toggle label={t('snaps')} checked={s.snapOn} onChange={(b) => set({ snapOn: b })} />
          <div class="snaps">
            {(['end', 'mid', 'center', 'inter', 'perp', 'near'] as const).map((k) => (
              <button class={`chip ${s.snaps[k] ? 'on' : ''}`} onClick={() => set({ snaps: { ...s.snaps, [k]: !s.snaps[k] } })}>
                {t(({ end: 'snapEnd', mid: 'snapMid', center: 'snapCenter', inter: 'snapInter', perp: 'snapPerp', near: 'snapNear' } as const)[k])}
              </button>
            ))}
          </div>
          <Slider label={t('snapRadius')} value={s.snapRadius} min={8} max={40} step={1} fmt={off} onChange={(v) => set({ snapRadius: v })} />
          <Slider label={t('aimOffset')} value={s.aimOffset} min={0} max={140} step={4} fmt={off} onChange={(v) => set({ aimOffset: v })} />
        </Section>

        <Section icon="pen" title={t('markupDefaults')}>
          <div class="field"><span>{t('color')}</span>
            <div class="swatches">
              {MARKUP_COLORS.map((c) => <button class={`swatch lg ${s.markupColor.toUpperCase() === c ? 'on' : ''}`} style={{ background: c }} onClick={() => set({ markupColor: c })} aria-label={c} />)}
            </div>
          </div>
          <Slider label={t('width')} value={s.markupWidth} min={1} max={12} step={0.5} fmt={off} onChange={(v) => set({ markupWidth: v })} />
        </Section>

        <Section icon="grid" title={t('toolbar')}>
          <p class="muted small">{t('toolbarHint')}</p>
          <ul class="tb-list">
            {ordered.map((id) => {
              const on = tb.includes(id);
              const m = TOOL_META[id];
              return (
                <li class={on ? 'on' : ''}>
                  <button class="tb-check" onClick={() => toggleTool(id)} aria-pressed={on}>
                    <i class="tick">{on && <Icon name="check" size={14} stroke={2.4} />}</i>
                    <Icon name={m.icon} size={20} />
                    <span>{t(m.label)}</span>
                  </button>
                  {on && <>
                    <button class="icon-btn sm" onClick={() => move(id, -1)} aria-label={t('moveUp')}><Icon name="up" size={16} /></button>
                    <button class="icon-btn sm" onClick={() => move(id, 1)} aria-label={t('moveDown')}><Icon name="down" size={16} /></button>
                  </>}
                </li>
              );
            })}
          </ul>
          <div class="tb-preview">
            {tb.map((id) => <span><Icon name={TOOL_META[id].icon} size={18} /><small>{t(TOOL_META[id].label)}</small></span>)}
          </div>
        </Section>

        <Section icon="hand" title={t('gestures')}>
          <Toggle label={t('doubleTap')} checked={s.doubleTapZoom} onChange={(b) => set({ doubleTapZoom: b })} />
          <Toggle label={t('haptics')} checked={s.haptics} onChange={(b) => set({ haptics: b })} />
        </Section>

        <Section icon="file" title={t('data')}>
          <Toggle label={t('reopenLast')} checked={s.reopenLast} onChange={(b) => set({ reopenLast: b })} />
          <div class="menu">
            <button onClick={exportSettings}><Icon name="share" /> {t('exportSettings')}</button>
            <button onClick={() => fileIn.current?.click()}><Icon name="open" /> {t('importSettings')}</button>
            <button onClick={async () => { await clearRecent(); toast(t('cleared')); }}><Icon name="trash" /> {t('clearRecent')}</button>
            <button class="danger" onClick={() => { replace({ ...DEFAULTS, lang: s.lang }); toast(t('resetDone')); }}><Icon name="undo" /> {t('resetAll')}</button>
          </div>
          <input ref={fileIn} type="file" accept="application/json,.json" hidden onChange={(e) => { const f = (e.target as HTMLInputElement).files?.[0]; (e.target as HTMLInputElement).value = ''; importSettings(f); }} />
        </Section>
        <div class="about-card">
          <OwlcadOwl size={88} />
          <OwlcadWordmark height={22} isDark={s.uiTheme !== 'light'} />
          <p dir="ltr">{SLOGAN_EN}</p>
          <p class="credit">{t('credit')}</p>
          <small dir="ltr">{COPYRIGHT} · {AUTHOR} · v{__APP_VERSION__}</small>
        </div>
      </div>
    </div>
  );
}
