import { describe, it, expect } from 'vitest';
import { mkLine, mkCircle, mkPoly, trimEntity, offsetEntity, filletLines, arc3 } from '../src/engine/cad/draft';

const cut = (x1: number, y1: number, x2: number, y2: number) => [x1, y1, x2, y2] as [number, number, number, number];

describe('TRIM', () => {
  it('cuts the picked middle of a line between two crossing lines', () => {
    const r = trimEntity(mkLine({ x: 0, y: 0 }, { x: 100, y: 0 }, '0'), { x: 50, y: 1 }, [cut(30, -10, 30, 10), cut(70, -10, 70, 10)])!;
    expect(r.length).toBe(2);
    expect(r[0].kind.end.x).toBeCloseTo(30);
    expect(r[1].kind.start.x).toBeCloseTo(70);
  });
  it('cuts the end of a line', () => {
    const r = trimEntity(mkLine({ x: 0, y: 0 }, { x: 100, y: 0 }, '0'), { x: 90, y: 0 }, [cut(30, -10, 30, 10), cut(70, -10, 70, 10)])!;
    expect(r.length).toBe(1);
    expect(r[0].kind.end.x).toBeCloseTo(70);
  });
  it('turns a circle into an arc', () => {
    const r = trimEntity(mkCircle({ x: 0, y: 0 }, 10, '0'), { x: 10, y: 0 }, [cut(5, -20, 5, 20)])!;
    expect(r[0].kind.type).toBe('arc');
  });
  it('cuts an open polyline', () => {
    const r = trimEntity(mkPoly([{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }], false, '0'), { x: 100, y: 50 }, [cut(90, 30, 110, 30)])!;
    expect(r.length).toBe(1);
    expect(r[0].kind.vertices.at(-1).position.y).toBeCloseTo(30);
  });
  it('returns null when nothing crosses', () => {
    expect(trimEntity(mkLine({ x: 0, y: 0 }, { x: 100, y: 0 }, '0'), { x: 50, y: 0 }, [cut(0, 10, 100, 10)])).toBeNull();
  });
});

describe('OFFSET and FILLET', () => {
  it('offsets a line to the picked side', () => {
    const r = offsetEntity(mkLine({ x: 0, y: 0 }, { x: 100, y: 0 }, '0'), 5, { x: 50, y: -20 })!;
    expect(r.kind.start.y).toBeCloseTo(-5);
  });
  it('offsets a closed polyline inwards with mitred corners', () => {
    const r = offsetEntity(mkPoly([{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }, { x: 0, y: 100 }], true, '0'), 10, { x: 50, y: 50 })!;
    const xs = r.kind.vertices.map((v: any) => [Math.round(v.position.x), Math.round(v.position.y)]);
    expect(xs).toEqual([[10, 10], [90, 10], [90, 90], [10, 90]]);
  });
  it('fillets two lines with an arc tangent to both', () => {
    const r = filletLines(mkLine({ x: 0, y: 0 }, { x: 100, y: 0 }, '0'), { x: 50, y: 0 }, mkLine({ x: 0, y: 0 }, { x: 0, y: 100 }, '0'), { x: 0, y: 50 }, 10, '0')!;
    expect(r.length).toBe(3);
    expect(r[0].kind.end.x).toBeCloseTo(10);
    expect(r[1].kind.end.y).toBeCloseTo(10);
    expect(r[2].kind.radius).toBe(10);
    expect(r[2].kind.center.x).toBeCloseTo(10);
  });
  it('fillet with radius 0 makes a sharp corner from lines that miss each other', () => {
    const r = filletLines(mkLine({ x: 10, y: 0 }, { x: 100, y: 0 }, '0'), { x: 50, y: 0 }, mkLine({ x: 0, y: 10 }, { x: 0, y: 100 }, '0'), { x: 0, y: 50 }, 0, '0')!;
    expect(r[0].kind.end).toMatchObject({ x: 0, y: 0 });
    expect(r[1].kind.end).toMatchObject({ x: 0, y: 0 });
  });
  it('arc through three points', () => {
    const a = arc3({ x: 10, y: 0 }, { x: 0, y: 10 }, { x: -10, y: 0 }, '0')!;
    expect(a.kind.radius).toBeCloseTo(10);
    expect(a.kind.start_angle).toBeCloseTo(0);
    expect(a.kind.end_angle).toBeCloseTo(Math.PI);
  });
});
