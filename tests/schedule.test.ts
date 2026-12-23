import { describe, it, expect } from 'vitest';
import type { BimIndex, BimElement } from '../src/viewer3d/bimIndex';
import { scheduleRows, scheduleCsv, paramNames, categories, ovKey } from '../src/viewer3d/schedule';

const el = (id: number, type: string, w: number, area: number): BimElement => ({
  id, name: `Door ${id}`, ifc: 'IFCDOOR', category: 'Doors', family: 'Single-Flush', type, level: 'Level 1', mark: String(id),
  groups: [{ name: 'Dimensions', props: [{ name: 'Width', kind: 'len', value: w }, { name: 'Area', kind: 'area', value: area }] }],
});
const ix: BimIndex = {
  elements: new Map([[1, el(1, '900x2100', 900, 1.89)], [2, el(2, '900x2100', 900, 1.89)], [3, el(3, '800x2100', 800, 1.68)]]),
  levels: ['Level 1'],
  groups: new Map([['c|Doors', [1, 2, 3]], ['f|Doors|Single-Flush', [1, 2, 3]]]),
};

describe('Revit-style schedules', () => {
  it('groups by type with counts and totals, and lists parameters', () => {
    expect(categories(ix)).toEqual([{ name: 'Doors', n: 3 }]);
    expect(paramNames(ix, 'Doors')).toEqual(['Area', 'Width']);
    const rows = scheduleRows(ix, 'Doors', ['Type', 'Count', 'Width', 'Area'], false, {}, 'en');
    const big = rows.find((r) => r.cells[0].text === '900x2100')!;
    expect(big.cells[1].text).toBe('2');
    expect(big.cells[2].text).toBe('900 mm');
    expect(big.cells[3].num).toBeCloseTo(3.78);
  });
  it('uses the user’s own values and writes CSV for Excel', () => {
    const ov = { [ovKey(3, 'Width')]: '850', [ovKey(1, 'Supplier')]: 'مصنع النصر' };
    expect(paramNames(ix, 'Doors', ov)).toContain('Supplier');
    const rows = scheduleRows(ix, 'Doors', ['Mark', 'Width', 'Supplier'], true, ov, 'ar');
    expect(rows.find((r) => r.ids[0] === 3)!.cells[1]).toMatchObject({ text: '850', own: true });
    const csv = scheduleCsv(['Mark', 'Width', 'Supplier'], rows, (c) => c);
    expect(csv.startsWith('\ufeffMark,Width,Supplier')).toBe(true);
    expect(csv).toContain('1,900,مصنع النصر');
  });
});
