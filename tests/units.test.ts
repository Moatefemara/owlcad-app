import { describe, it, expect } from 'vitest';
import { mtextToLines } from '../src/engine/cad/mtext';
import { patternSegments, triangulateRings, loopToRing } from '../src/engine/cad/hatch';
import { parseCommand } from '../src/ui/commands';
import { Camera2D } from '../src/viewer2d/Camera';
import { ACI } from '../src/engine/cad/aci';

describe('mtext', () => {
  it('splits paragraphs and strips codes', () => {
    expect(mtextToLines('{\\fArial|b1;Room}\\PArea 12.5 m\\S2^;')).toEqual(['Room', 'Area 12.5 m²']);
    expect(mtextToLines('%%c20 @ 15 cm')).toEqual(['Ø20 @ 15 cm']);
    expect(mtextToLines('\\A1;1/2\\S1#4;')).toEqual(['1/21/4']);
  });
});

describe('hatch', () => {
  const sq = [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }];
  const hole = [{ x: 4, y: 4 }, { x: 6, y: 4 }, { x: 6, y: 6 }, { x: 4, y: 6 }];
  it('triangulates with holes (area 100 - 4)', () => {
    const t = triangulateRings([sq, hole]);
    let a = 0;
    for (let i = 0; i < t.length; i += 6) a += Math.abs((t[i + 2] - t[i]) * (t[i + 5] - t[i + 1]) - (t[i + 4] - t[i]) * (t[i + 3] - t[i + 1])) / 2;
    expect(a).toBeCloseTo(96, 6);
  });
  it('clips 45° pattern lines to the square', () => {
    const s = patternSegments([sq], [[Math.PI / 4, 0, 0, -Math.SQRT1_2, Math.SQRT1_2]], 100000)!;
    expect(s.length / 4).toBeGreaterThan(10);
    for (let i = 0; i < s.length; i += 2) { expect(s[i]).toBeGreaterThanOrEqual(-1e-9); expect(s[i]).toBeLessThanOrEqual(10 + 1e-9); }
  });
  it('flattens arc edges', () => {
    const r = loopToRing({ edges: [{ type: 'arc', center: { x: 0, y: 0 }, radius: 5, start_angle: 0, end_angle: Math.PI * 2, ccw: true }] }, 0.01);
    expect(r.length).toBeGreaterThan(30);
    for (const p of r) expect(Math.hypot(p.x, p.y)).toBeCloseTo(5, 6);
  });
});

describe('commands', () => {
  it('parses AutoCAD aliases', () => {
    expect(parseCommand('ze')).toEqual({ a: 'extents' });
    expect(parseCommand('zoom e')).toEqual({ a: 'extents' });
    expect(parseCommand('di')).toEqual({ a: 'tool', t: 'dist' });
    expect(parseCommand('LAYOFF A-WALL')).toEqual({ a: 'layer', op: 'off', name: 'A-WALL' });
    expect(parseCommand('find غرفة')).toEqual({ a: 'find', q: 'غرفة' });
    expect(parseCommand('xyz')).toBeNull();
  });
});

describe('camera', () => {
  it('fits a 150 m plan in millimetres and keeps the point under the finger', () => {
    const c = new Camera2D();
    c.resize(400, 800);
    c.fit(0, 0, 150000, 40000);
    const [x0] = c.toScreen(0, 0);
    const [x1] = c.toScreen(150000, 0);
    expect(x0).toBeGreaterThan(0);
    expect(x1).toBeLessThan(400);
    const before = c.toWorld(120, 300);
    c.zoomAt(3.7, 120, 300);
    const after = c.toWorld(120, 300);
    expect(after[0]).toBeCloseTo(before[0], 6);
    expect(after[1]).toBeCloseTo(before[1], 6);
  });
});

describe('aci', () => {
  it('matches known palette entries', () => {
    expect(ACI[1]).toEqual([255, 0, 0]);
    expect(ACI[11]).toEqual([255, 128, 128]);
    expect(ACI[250]).toEqual([51, 51, 51]);
  });
});
