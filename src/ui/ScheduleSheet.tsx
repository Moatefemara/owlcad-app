import { xlsx, measured, XLSX_MIME } from '../tools/xlsx';
import { useMemo, useState } from 'preact/hooks';
import type { BimIndex } from '../viewer3d/bimIndex';
import { catLabel, propLabel } from '../viewer3d/bimIndex';
import { BASE_COLS, categories, paramNames, scheduleRows, scheduleCsv, type ParamOverrides } from '../viewer3d/schedule';
import type { Lang, StrKey } from '../i18n/strings';
import { saveFile } from '../platform/native';
import { Sheet, Segmented } from './kit';
import { Icon } from './Icon';

/** a Revit-style schedule of one category, from the model's own parameters plus the user's values */
export function ScheduleSheet({ index, ov, lang, t, hidden, name, onSelect, onClose, toast }: {
  index: BimIndex; ov: ParamOverrides; lang: Lang; t: (k: StrKey) => string; hidden: Set<number>; name: string;
  onSelect: (ids: number[]) => void; onClose: () => void; toast: (m: string) => void;
}) {
  const cats = useMemo(() => categories(index), [index]);
  const [cat, setCat] = useState(() => cats.find((c) => /^(Doors|Windows|Walls|Rooms)$/.test(c.name))?.name ?? cats[0]?.name ?? '');
  const [itemized, setItemized] = useState(false);
  const params = useMemo(() => paramNames(index, cat, ov), [index, cat, ov]);
  const [extra, setExtra] = useState<string[]>([]);
  const [sortCol, setSortCol] = useState(-1);
  const [desc, setDesc] = useState(false);
  const cols = useMemo(() => {
    const base = itemized ? ['Family', 'Type', 'Level', 'Mark'] : ['Family', 'Type', 'Count'];
    return [...base, ...extra.filter((c) => !base.includes(c))];
  }, [itemized, extra]);
  const rows = useMemo(() => {
    const r = scheduleRows(index, cat, cols, itemized, ov, lang, hidden);
    if (sortCol >= 0) {
      r.sort((a, b) => {
        const x = a.cells[sortCol], y = b.cells[sortCol];
        const d = x.num !== null && y.num !== null ? x.num - y.num : x.text.localeCompare(y.text, undefined, { numeric: true });
        return desc ? -d : d;
      });
    }
    return r;
  }, [index, cat, cols, itemized, ov, lang, hidden, sortCol, desc]);
  const label = (c: string) => (BASE_COLS as readonly string[]).includes(c) ? t(c === 'Family' ? 'family' : c === 'Type' ? 'typeName' : c === 'Level' ? 'levelL' : c === 'Mark' ? 'markL' : 'schedCount') : propLabel(c, lang);
  const total = rows.reduce((a, r) => a + r.ids.length, 0);
  const exportXlsx = async () => {
    try {
      const head = cols.map((c) => label(c));
      const body = rows.map((r) => r.cells.map((c) => (c.num !== null && !c.own ? measured(c.text) : c.text)));
      await saveFile(`${name.replace(/\.[^.]+$/, '')} - ${cat}.xlsx`, xlsx([{ name: cat, rows: [head, ...body], header: [0], rtl: lang === 'ar' }]), XLSX_MIME);
      toast(t('saved'));
    } catch (e: any) { toast(`${t('failed')}: ${e?.message ?? e}`); }
  };
  const exportCsv = async () => {
    try {
      await saveFile(`${name.replace(/\.[^.]+$/, '')} - ${cat}.csv`, new Blob([scheduleCsv(cols, rows, label)], { type: 'text/csv' }), 'text/csv');
      toast(t('csvSaved'));
    } catch (e: any) { toast(`${t('failed')}: ${e?.message ?? e}`); }
  };
  return (
    <Sheet title={t('schedules')} onClose={onClose} wide>
      <div class="sched">
        <div class="row gap wrap">
          <select class="search" dir="auto" value={cat} onChange={(e) => { setCat((e.target as HTMLSelectElement).value); setExtra([]); setSortCol(-1); }}>
            {cats.map((c) => <option value={c.name}>{catLabel(c.name, lang)} ({c.n})</option>)}
          </select>
          <Segmented value={itemized ? 'i' : 'g'} onChange={(v) => { setItemized(v === 'i'); setSortCol(-1); }} options={[{ v: 'g', label: t('schedByType') }, { v: 'i', label: t('schedItemized') }]} />
        </div>
        <div class="row gap wrap">
          <select class="search" dir="auto" value="" onChange={(e) => { const x = (e.target as HTMLSelectElement).value; if (x) setExtra([...extra, x]); (e.target as HTMLSelectElement).value = ''; }}>
            <option value="">+ {t('schedAddCol')}</option>
            {params.filter((p) => !extra.includes(p)).map((p) => <option value={p}>{propLabel(p, lang)}</option>)}
          </select>
          {extra.map((c) => <button class="chip" onClick={() => setExtra(extra.filter((x) => x !== c))} dir="auto">{propLabel(c, lang)} <Icon name="close" size={14} /></button>)}
        </div>
        <div class="sched-wrap">
          <table class="sched-table">
            <thead><tr>{cols.map((c, i) => <th dir="auto" onClick={() => { if (sortCol === i) setDesc(!desc); else { setSortCol(i); setDesc(false); } }}>{label(c)}{sortCol === i ? (desc ? ' ▼' : ' ▲') : ''}</th>)}</tr></thead>
            <tbody>
              {rows.slice(0, 1500).map((r) => (
                <tr onClick={() => onSelect(r.ids)}>{r.cells.map((c) => <td dir="auto" class={c.own ? 'param-ov' : ''}>{c.text}</td>)}</tr>
              ))}
            </tbody>
          </table>
        </div>
        <p class="muted small">{t('schedTotal')}: {total.toLocaleString('en-US')} · {rows.length.toLocaleString('en-US')} {t('schedRows')}{rows.length > 1500 ? ` · ${t('schedFirst')}` : ''}</p>
        <div class="row gap">
          <button class="btn primary" data-act="sched-xlsx" onClick={exportXlsx}><Icon name="excel" size={18} />Excel</button>
          <button class="btn ghost" onClick={exportCsv}><Icon name="csv" size={18} />{t('schedCsv')}</button>
        </div>
        <p class="muted small">{t('schedNote')}</p>
      </div>
    </Sheet>
  );
}
