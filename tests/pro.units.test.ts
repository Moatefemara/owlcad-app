import { describe, it, expect } from 'vitest';
import { Formatter } from '../src/viewer2d/format';
import { sanitize, DEFAULTS } from '../src/settings';
import { dimGeom } from '../src/viewer2d/Viewer2D';
import { parseCommand } from '../src/ui/commands';

describe('formatter', () => {
  it('converts units and areas', () => {
    const f = new Formatter('millimeter', 0.001, { units: 'm', decimals: 2, areaUnit: 'auto', angleDecimals: 1 });
    expect(f.len(12345)).toBe('12.35 m');
    expect(f.area(2_000_000)).toBe('2.00 m²');
    const g = new Formatter('millimeter', 0.001, { units: 'auto', decimals: -1, areaUnit: 'cm2', angleDecimals: 2 });
    expect(g.len(1500)).toBe('1,500 mm');
    expect(g.area(10_000)).toBe('100 cm²'.replace('100', '100.00'));
  });
});

describe('settings', () => {
  it('sanitizes bad input', () => {
    const s = sanitize({ lineWidth: 99, toolbar: ['x', 'measure', 'measure', 'layers'], accent: 'red', snaps: { end: false } });
    expect(s.lineWidth).toBe(4);
    expect(s.toolbar).toEqual(['measure', 'layers']);
    expect(s.accent).toBe(DEFAULTS.accent);
    expect(s.snaps.end).toBe(false);
    expect(s.snaps.mid).toBe(true);
  });
});

describe('dimensions', () => {
  it('linear picks horizontal or vertical by the third point', () => {
    const a = { x: 0, y: 0 }, b = { x: 100, y: 40 };
    expect(dimGeom({ id: 1, kind: 'dimlin', pts: [a, b, { x: 50, y: 120 }] }).value).toBe(100);
    expect(dimGeom({ id: 1, kind: 'dimlin', pts: [a, b, { x: 180, y: 20 }] }).value).toBe(40);
    expect(dimGeom({ id: 1, kind: 'dimali', pts: [a, { x: 30, y: 40 }, { x: 0, y: 10 }] }).value).toBe(50);
  });
});

describe('new commands', () => {
  it('parses', () => {
    expect(parseCommand('dli')).toEqual({ a: 'tool', t: 'dimlin' });
    expect(parseCommand('LWT OFF')).toEqual({ a: 'lwt', on: false });
    expect(parseCommand('ltscale 2.5')).toEqual({ a: 'ltscale', v: 2.5 });
    expect(parseCommand('layout A3 Sheet')).toEqual({ a: 'layout', name: 'A3 Sheet' });
    expect(parseCommand('qs')).toEqual({ a: 'qselect' });
    expect(parseCommand('color layer')).toEqual({ a: 'color', v: 'layer' });
    expect(parseCommand('view Kitchen')).toEqual({ a: 'view', name: 'Kitchen' });
  });
});
