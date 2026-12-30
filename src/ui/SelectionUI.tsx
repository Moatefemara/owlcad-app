/** Selection tools, the action bar shown while something is selected, and the docked properties panel. */
import type { ComponentChildren } from 'preact';
import { Icon } from './Icon';
import { ACI } from '../engine/cad/aci';
import type { SelMode } from '../viewer2d/selection';
import type { EntColor, EntLw } from '../engine/cad/edit';
import type { StrKey } from '../i18n/strings';

type T = (k: StrKey) => string;

export type SelAction =
  | 'props' | 'move' | 'copy' | 'rotate' | 'erase' | 'hide' | 'isolate' | 'zoom' | 'similar' | 'clear' | 'undoEdit' | 'tools' | 'info' | 'join' | 'explode';

/** a strip over the bottom toolbar: count, then what can be done with the selection */
export function SelBar({ t, objects, mode, setMode, propsOpen, isolated, canUndo, canJoin, onAction }: {
  t: T; objects: number; mode: SelMode; setMode: (m: SelMode) => void; propsOpen: boolean; isolated: boolean; canUndo: boolean; canJoin?: boolean; onAction: (a: SelAction) => void;
}) {
  const B = ({ a, icon, label, on, danger }: { a: SelAction; icon: string; label: string; on?: boolean; danger?: boolean }) => (
    <button class={`sel-act ${on ? 'on' : ''} ${danger ? 'danger' : ''}`} onClick={() => onAction(a)} title={label} aria-label={label}>
      <Icon name={icon} size={19} /><span>{label}</span>
    </button>
  );
  return (
    <div class="selbar glass" role="toolbar">
      <div class="sel-count" title={t('selCount')}><b>{objects.toLocaleString('en-US')}</b><small>{t('objects')}</small></div>
      <button class={`sel-mode ${mode}`} onClick={() => setMode(mode === 'add' ? 'remove' : mode === 'remove' ? 'replace' : 'add')} title={t('selMode')}>
        <Icon name={mode === 'add' ? 'plus' : mode === 'remove' ? 'minus' : 'swap'} size={16} />
        <span>{t(mode === 'add' ? 'selAdd' : mode === 'remove' ? 'selRemove' : 'selReplace')}</span>
      </button>
      <div class="sel-scroll">
        <B a="props" icon="props" label={t('props')} on={propsOpen} />
        <B a="move" icon="move" label={t('move')} />
        <B a="copy" icon="copy" label={t('copyObj')} />
        <B a="rotate" icon="rotate" label={t('rotate')} />
        {canJoin && <B a="join" icon="dpline" label={t('join')} />}
        <B a="erase" icon="trash" label={t('delete')} danger />
        <B a="hide" icon="eyeOff" label={t('hide')} />
        <B a="isolate" icon="extents" label={t('isolateObj')} on={isolated} />
        <B a="zoom" icon="zoomIn" label={t('zoomTo')} />
        <B a="similar" icon="cube" label={t('selectSimilar')} />
        <B a="tools" icon="selbox" label={t('selTools')} />
        {canUndo && <B a="undoEdit" icon="undo" label={t('undoEdit')} />}
        <B a="info" icon="csv" label={t('copyInfo')} />
      </div>
      <button class="icon-btn sm sel-x" onClick={() => onAction('clear')} aria-label={t('clearSel')}><Icon name="close" size={18} /></button>
    </div>
  );
}

export type SelTool = 'pick' | 'selbox' | 'lasso' | 'all' | 'similar' | 'qselect' | 'clear' | 'unhide';

/** the Select button's menu: every way to select, with the drag directions spelled out */
export function SelToolsMenu({ t, active, mode, setMode, hasHidden, onPick }: { t: T; active: string; mode: SelMode; setMode: (m: SelMode) => void; hasHidden: boolean; onPick: (s: SelTool) => void }) {
  const tile = (id: SelTool, icon: string, label: string, on = false) => (
    <button class={`pop-tile ${on ? 'on' : ''}`} onClick={() => onPick(id)}><Icon name={icon} /> <span>{label}</span></button>
  );
  return (
    <>
      <div class="sel-legend">
        <div><i class="win" /><b>{t('winSel')}</b><small>{t('winSelHint')}</small></div>
        <div><i class="cross" /><b>{t('crossSel')}</b><small>{t('crossSelHint')}</small></div>
      </div>
      <div class="pop-grid">
        {tile('pick', 'hand', t('tapSel'), active === 'select')}
        {tile('selbox', 'selbox', t('dragSel'), active === 'selbox')}
        {tile('lasso', 'lasso', t('lassoSel'), active === 'lasso')}
        {tile('all', 'selall', t('selAll'))}
        {tile('similar', 'cube', t('selectSimilar'))}
        {tile('qselect', 'search', t('qselect'))}
        {hasHidden && tile('unhide', 'eye', t('unhide'))}
        {tile('clear', 'close', t('clearSel'))}
      </div>
      <hr />
      <div class="unit-row">
        <span>{t('selMode')}</span>
        <div class="segmented small">
          {(['add', 'remove', 'replace'] as SelMode[]).map((m) => (
            <button class={mode === m ? 'on' : ''} onClick={() => setMode(m)}>{t(m === 'add' ? 'selAdd' : m === 'remove' ? 'selRemove' : 'selReplace')}</button>
          ))}
        </div>
      </div>
      <p class="muted small">{t('holdDragHint')}</p>
    </>
  );
}

const ACI_PICKS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 30, 40, 140, 200, 250, 253];
export const LW_PICKS = [0.09, 0.13, 0.18, 0.25, 0.35, 0.5, 0.7, 1.0, 1.4, 2.0];
export const aciHex = (i: number) => { const c = ACI[i] ?? [255, 255, 255]; return `#${c.map((x) => x.toString(16).padStart(2, '0')).join('')}`; };

/** a panel docked at the side that can be folded to its title or closed; it never covers the whole screen */
export function Dock({ t, title, collapsed, setCollapsed, onClose, children }: { t: T; title: string; collapsed: boolean; setCollapsed: (c: boolean) => void; onClose: () => void; children: ComponentChildren }) {
  return (
    <aside class={`props-dock glass ${collapsed ? 'collapsed' : ''}`}>
      <header>
        <button class="dock-title" onClick={() => setCollapsed(!collapsed)}>
          <Icon name={collapsed ? 'down' : 'up'} size={16} /><b dir="auto">{title}</b>
        </button>
        <button class="icon-btn sm" onClick={onClose} aria-label={t('close')}><Icon name="close" size={16} /></button>
      </header>
      {!collapsed && <div class="dock-body">{children}</div>}
    </aside>
  );
}

/** the 3D selection strip: count, then what can be done with the elements */
export function SelBar3D({ t, count, add, setAdd, propsOpen, typeCount, onAction }: {
  t: T; count: number; add: boolean; setAdd: (a: boolean) => void; propsOpen: boolean; typeCount: number;
  onAction: (a: 'props' | 'fit' | 'isolate' | 'hide' | 'type' | 'section' | 'clear' | 'copy') => void;
}) {
  const B = ({ a, icon, label, on }: { a: Parameters<typeof onAction>[0]; icon: string; label: string; on?: boolean }) => (
    <button class={`sel-act ${on ? 'on' : ''}`} onClick={() => onAction(a)} title={label} aria-label={label}><Icon name={icon} size={19} /><span>{label}</span></button>
  );
  return (
    <div class="selbar glass" role="toolbar">
      <div class="sel-count"><b>{count.toLocaleString('en-US')}</b><small>{t('objects')}</small></div>
      <button class={`sel-mode ${add ? 'add' : 'replace'}`} onClick={() => setAdd(!add)} title={t('selMode')}>
        <Icon name={add ? 'plus' : 'swap'} size={16} /><span>{t(add ? 'selAdd' : 'selReplace')}</span>
      </button>
      <div class="sel-scroll">
        <B a="props" icon="props" label={t('props')} on={propsOpen} />
        <B a="fit" icon="extents" label={t('fitSel')} />
        <B a="isolate" icon="selbox" label={t('isolateObj')} />
        <B a="hide" icon="eyeOff" label={t('hide')} />
        <B a="section" icon="section" label={t('sectionBox')} />
        {typeCount > 1 && <B a="type" icon="layers" label={`${t('selType')} (${typeCount})`} />}
        <B a="copy" icon="sheet" label={t('copyProps')} />
      </div>
      <button class="icon-btn sm sel-x" onClick={() => onAction('clear')} aria-label={t('clearSel')}><Icon name="close" size={18} /></button>
    </div>
  );
}

/** docked properties panel: the facts of what is selected, and the fields that change it */
export function PropsDock({ t, title, collapsed, setCollapsed, onClose, layers, layer, color, lw, onLayer, onColor, onLw, children, editable }: {
  t: T; title: string; collapsed: boolean; setCollapsed: (c: boolean) => void; onClose: () => void;
  layers: string[]; layer: string | null; color: EntColor | null; lw: EntLw | null;
  onLayer: (l: string) => void; onColor: (c: EntColor) => void; onLw: (w: EntLw) => void; children: ComponentChildren; editable: boolean;
}) {
  const colorKey = !color ? '' : color.type === 'aci' ? `a${color.index}` : color.type;
  const lwKey = !lw ? '' : lw.type === 'millimeters' ? String(lw.value) : lw.type;
  return (
    <Dock t={t} title={title} collapsed={collapsed} setCollapsed={setCollapsed} onClose={onClose}>
          {editable && (
            <div class="dock-edit">
              <div class="dock-row">
              <label class="field"><span>{t('layer')}</span>
                <select class="search" value={layer ?? ''} onChange={(e) => onLayer((e.target as HTMLSelectElement).value)}>
                  {layer === null && <option value="">{t('varies')}</option>}
                  {layers.map((l) => <option value={l}>{l}</option>)}
                </select>
              </label>
              <label class="field"><span>{t('lineweight')}</span>
                <select class="search" value={lwKey} onChange={(e) => { const v = (e.target as HTMLSelectElement).value; onLw(v === 'by_layer' ? { type: 'by_layer' } : { type: 'millimeters', value: parseFloat(v) }); }}>
                  {!lw && <option value="">{t('varies')}</option>}
                  <option value="by_layer">ByLayer</option>
                  {LW_PICKS.map((w) => <option value={String(w)}>{w.toFixed(2)} mm</option>)}
                </select>
              </label>
              </div>
              <div class="swatches aci" aria-label={t('color')}>
                <button class={`swatch bylayer ${colorKey === 'by_layer' ? 'on' : ''}`} onClick={() => onColor({ type: 'by_layer' })} title="ByLayer">L</button>
                {ACI_PICKS.map((i) => <button class={`swatch ${colorKey === `a${i}` ? 'on' : ''}`} style={{ background: aciHex(i) }} onClick={() => onColor({ type: 'aci', index: i })} aria-label={`ACI ${i}`} />)}
              </div>
            </div>
          )}
          {children}
    </Dock>
  );
}
