import { describe, it, expect } from 'vitest';
import { xlsx, measured } from '../src/tools/xlsx';
import { writeFileSync } from 'node:fs';

describe('xlsx', () => {
  it('reads units out of formatted values', () => {
    expect(measured('348,082 mm')).toEqual({ v: 348082, unit: 'mm', dp: 0 });
    expect(measured('4.52 m²')).toEqual({ v: 4.52, unit: 'm²', dp: 2 });
    expect(measured('Walls')).toBe('Walls');
  });
  it('writes a workbook', async () => {
    const b = xlsx([{ name: 'الحصر', rtl: true, header: [1], title: 'x', rows: [['الحصر'], ['الطبقة', 'العدد', 'الطول'], ['WALL', 6, measured('105,200 mm')], ['0', 15, { v: 87.552, unit: 'm', dp: 3 }]] }]);
    const u = new Uint8Array(await b.arrayBuffer());
    expect(u[0]).toBe(0x50); expect(u[1]).toBe(0x4b);
    writeFileSync('/tmp/owlcad-test.xlsx', u);
  });
});
