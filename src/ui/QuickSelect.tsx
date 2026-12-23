/** Quick Select, as AutoCAD's QSELECT: scope, object type, property, operator, value, include or exclude, append. */
import { useMemo, useState } from 'preact/hooks';
import { Icon } from './Icon';
import { Sheet, Segmented } from './kit';
import type { StrKey } from '../i18n/strings';

export type QProp = 'layer' | 'color' | 'linetype' | 'lw' | 'block' | 'text' | 'style';
export type QOp = 'eq' | 'ne' | 'like' | 'gt' | 'lt' | 'all';
export interface QRule { scope: 'all' | 'sel'; type: string; prop: QProp; op: QOp; value: string; exclude: boolean; append: boolean }

/** wildcard like AutoCAD: * any run, ? one character, case not minded */
export function wildcard(pattern: string) {
  const re = '^' + pattern.split('').map((c) => (c === '*' ? '.*' : c === '?' ? '.' : c.replace(/[.+^${}()|[\]\\]/g, '\\$&'))).join('') + '$';
  return new RegExp(re, 'i');
}

/** the entities a rule picks out of the drawing */
export function quickSelect(cols: Record<string, string[]>, rule: QRule, within: Set<number> | null): number[] {
  const n = cols.kind.length;
  const vals = cols[rule.prop] ?? [];
  const re = rule.op === 'like' ? wildcard(rule.value) : null;
  const num = parseFloat(rule.value);
  const test = (v: string) => {
    switch (rule.op) {
      case 'all': return true;
      case 'eq': return v.toLowerCase() === rule.value.toLowerCase();
      case 'ne': return v.toLowerCase() !== rule.value.toLowerCase();
      case 'like': return re!.test(v);
      case 'gt': return parseFloat(v) > num;
      case 'lt': return parseFloat(v) < num;
    }
  };
  const out: number[] = [];
  for (let i = 0; i < n; i++) {
    if (cols.kind[i] === undefined) continue;
    if (within && !within.has(i)) continue;
    if (rule.type && cols.kind[i] !== rule.type) continue;
    const hit = test(vals[i] ?? '');
    if (hit !== rule.exclude) out.push(i);
  }
  return out;
}

const PROPS: { v: QProp; label: StrKey }[] = [
  { v: 'layer', label: 'layer' }, { v: 'color', label: 'color' }, { v: 'linetype', label: 'linetype' }, { v: 'lw', label: 'lineweight' },
  { v: 'block', label: 'block' }, { v: 'text', label: 'text' }, { v: 'style', label: 'qsStyle' },
];

export function QuickSelectSheet({ t, cols, hasSel, onClose, onApply }: {
  t: (k: StrKey) => string; cols: Record<string, string[]> | null; hasSel: boolean; onClose: () => void; onApply: (r: QRule) => void;
}) {
  const [rule, setRule] = useState<QRule>({ scope: 'all', type: '', prop: 'layer', op: 'eq', value: '', exclude: false, append: false });
  const up = (p: Partial<QRule>) => setRule((r) => ({ ...r, ...p }));
  const types = useMemo(() => {
    const m = new Map<string, number>();
    for (const k of cols?.kind ?? []) if (k) m.set(k, (m.get(k) ?? 0) + 1);
    return [...m.entries()].sort((a, b) => b[1] - a[1]);
  }, [cols]);
  const values = useMemo(() => {
    if (!cols) return [];
    const m = new Map<string, number>();
    const vs = cols[rule.prop] ?? [];
    for (let i = 0; i < cols.kind.length; i++) {
      if (cols.kind[i] === undefined || (rule.type && cols.kind[i] !== rule.type)) continue;
      const v = vs[i] ?? '';
      if (v === '' && rule.prop !== 'text') continue;
      m.set(v, (m.get(v) ?? 0) + 1);
    }
    return [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, 400);
  }, [cols, rule.prop, rule.type]);
  const count = useMemo(() => (cols ? quickSelect(cols, rule, null).length : 0), [cols, rule]);
  return (
    <Sheet title={t('qselect')} onClose={onClose}>
      {!cols ? <p class="muted"><span class="spinner" /> {t('loading')}</p> : (
        <div class="qs">
          <div class="field"><span>{t('qsApply')}</span>
            <Segmented value={rule.scope} onChange={(v) => up({ scope: v })} options={[{ v: 'all', label: t('qsWhole') }, ...(hasSel ? [{ v: 'sel' as const, label: t('qsCurrent') }] : [])]} />
          </div>
          <label class="field"><span>{t('qsType')}</span>
            <select class="search" value={rule.type} onChange={(e) => up({ type: (e.target as HTMLSelectElement).value, value: '' })}>
              <option value="">{t('qsMultiple')} ({cols.kind.filter(Boolean).length})</option>
              {types.map(([k, n]) => <option value={k}>{k} ({n})</option>)}
            </select>
          </label>
          <div class="qs-row">
            <label class="field"><span>{t('qsProp')}</span>
              <select class="search" value={rule.prop} onChange={(e) => up({ prop: (e.target as HTMLSelectElement).value as QProp, value: '' })}>
                {PROPS.map((p) => <option value={p.v}>{t(p.label)}</option>)}
              </select>
            </label>
            <label class="field"><span>{t('qsOp')}</span>
              <select class="search" value={rule.op} onChange={(e) => up({ op: (e.target as HTMLSelectElement).value as QOp })}>
                <option value="eq">= {t('qsEq')}</option>
                <option value="ne">≠ {t('qsNe')}</option>
                <option value="like">* {t('qsLike')}</option>
                {rule.prop === 'lw' && <option value="gt">&gt; {t('qsGt')}</option>}
                {rule.prop === 'lw' && <option value="lt">&lt; {t('qsLt')}</option>}
                <option value="all">{t('qsAll')}</option>
              </select>
            </label>
          </div>
          {rule.op !== 'all' && (
            <label class="field"><span>{t('qsValue')}</span>
              {rule.op === 'like' || (rule.prop === 'text' && values.length > 60) ? (
                <input class="search" dir="auto" placeholder="*WALL*" value={rule.value} onInput={(e) => up({ value: (e.target as HTMLInputElement).value })} />
              ) : (
                <select class="search" value={rule.value} onChange={(e) => up({ value: (e.target as HTMLSelectElement).value })}>
                  <option value="">—</option>
                  {values.map(([v, n]) => <option value={v}>{v === '' ? '(—)' : v.length > 40 ? v.slice(0, 40) + '…' : v} ({n})</option>)}
                </select>
              )}
            </label>
          )}
          <div class="field"><span>{t('qsHow')}</span>
            <Segmented value={rule.exclude ? 'ex' : 'in'} onChange={(v) => up({ exclude: v === 'ex' })} options={[{ v: 'in', label: t('qsInclude') }, { v: 'ex', label: t('qsExclude') }]} />
          </div>
          <label class="toggle-row"><input type="checkbox" checked={rule.append} onChange={(e) => up({ append: (e.target as HTMLInputElement).checked })} /> {t('qsAppend')}</label>
          <button class="btn" disabled={rule.op !== 'all' && rule.value === '' && rule.op !== 'ne'} onClick={() => onApply(rule)}><Icon name="check" size={18} /> {t('doSelect')} ({count.toLocaleString('en-US')})</button>
        </div>
      )}
    </Sheet>
  );
}
