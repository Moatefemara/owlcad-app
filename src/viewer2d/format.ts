/** Length, area and angle text in the units the user picked. */
import type { AppSettings, UnitChoice, AreaChoice } from '../settings';

const UNIT_ALIASES: Record<string, string> = {
  millimeter: 'mm', millimeters: 'mm', centimeter: 'cm', meter: 'm', meters: 'm', inch: 'in', foot: 'ft', feet: 'ft',
  kilometer: 'km', micrometer: 'µm', micron: 'µm', decimeter: 'dm', yard: 'yd', mile: 'mi', us_survey_foot: 'ft',
};
export function unitLabel(u: string) {
  const k = u?.toLowerCase?.() ?? '';
  return UNIT_ALIASES[k] ?? (u && u !== 'unitless' && u !== 'custom' ? u : '');
}
export const METERS: Record<string, number> = { mm: 0.001, cm: 0.01, m: 1, in: 0.0254, ft: 0.3048 };
const AREA_M2: Record<string, number> = { mm2: 1e-6, cm2: 1e-4, m2: 1, ft2: 0.09290304 };
const AREA_LABEL: Record<string, string> = { mm2: 'mm²', cm2: 'cm²', m2: 'm²', ft2: 'ft²' };

export function fmtNum(v: number, d: number) {
  return v.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
}

export interface FmtOptions { units: UnitChoice; decimals: number; areaUnit: AreaChoice; angleDecimals: number }

/**
 * `drawingUnits` is the file's unit name; `mpu` metres per drawing unit (null when unknown,
 * then a chosen unit only relabels the numbers).
 */
export class Formatter {
  constructor(public drawingUnits: string, public mpu: number | null, public o: FmtOptions) {}

  static from(units: string, mpu: number | null, s: Pick<AppSettings, 'units' | 'decimals' | 'areaUnit' | 'angleDecimals'>) {
    return new Formatter(units, mpu, { units: s.units, decimals: s.decimals, areaUnit: s.areaUnit, angleDecimals: s.angleDecimals });
  }

  /** display unit label */
  get unit(): string {
    if (this.o.units !== 'auto') return this.o.units;
    return unitLabel(this.drawingUnits);
  }
  private factor(): number {
    if (this.o.units === 'auto' || !this.mpu) return 1;
    return this.mpu / METERS[this.o.units];
  }
  private dec(label: string) {
    if (this.o.decimals >= 0) return this.o.decimals;
    return label === 'mm' ? 0 : label === 'cm' ? 1 : label === 'm' ? 3 : label === 'in' || label === 'ft' ? 2 : 3;
  }
  len(v: number): string {
    const u = this.unit;
    const s = `${fmtNum(v * this.factor(), this.dec(u))}${u ? ' ' + u : ''}`;
    // unusual drawing unit with a known scale: add metres
    if (this.o.units === 'auto' && this.mpu && u && !['m', 'mm', 'cm'].includes(u)) return `${s} (${fmtNum(v * this.mpu, 3)} m)`;
    return s;
  }
  /** plain number in display units (for CSV) */
  lenValue(v: number) { return v * this.factor(); }
  area(a: number): string {
    const choice = this.o.areaUnit;
    if (this.mpu) {
      const m2 = a * this.mpu * this.mpu;
      let key = choice;
      if (key === 'auto') key = this.o.units === 'ft' || this.o.units === 'in' ? 'ft2' : 'm2';
      const d = this.o.decimals >= 0 ? this.o.decimals : key === 'mm2' ? 0 : 2;
      return `${fmtNum(m2 / AREA_M2[key], d)} ${AREA_LABEL[key]}`;
    }
    const u = this.unit;
    const f = this.factor();
    return `${fmtNum(a * f * f, this.o.decimals >= 0 ? this.o.decimals : 2)}${u ? ' ' + u + '²' : ''}`;
  }
  areaValue(a: number) {
    if (!this.mpu) { const f = this.factor(); return a * f * f; }
    let key = this.o.areaUnit;
    if (key === 'auto') key = this.o.units === 'ft' || this.o.units === 'in' ? 'ft2' : 'm2';
    return (a * this.mpu * this.mpu) / AREA_M2[key];
  }
  areaLabel() {
    if (!this.mpu) return this.unit ? this.unit + '²' : '';
    let key = this.o.areaUnit;
    if (key === 'auto') key = this.o.units === 'ft' || this.o.units === 'in' ? 'ft2' : 'm2';
    return AREA_LABEL[key];
  }
  angle(deg: number) { return `${fmtNum(deg, this.o.angleDecimals)}°`; }
  coord(v: number) { return fmtNum(v, this.o.decimals >= 0 ? this.o.decimals : 3); }
}

export type P = { x: number; y: number };
export function polyArea(pts: P[]) {
  let s = 0;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) s += (pts[j].x + pts[i].x) * (pts[j].y - pts[i].y);
  return Math.abs(s / 2);
}
export function polyPerimeter(pts: P[], closed = true) {
  let s = 0;
  for (let i = 1; i < pts.length; i++) s += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
  if (closed && pts.length > 2) s += Math.hypot(pts[0].x - pts[pts.length - 1].x, pts[0].y - pts[pts.length - 1].y);
  return s;
}
export function angleDeg(a: P, b: P, c: P) {
  const a1 = Math.atan2(a.y - b.y, a.x - b.x), a2 = Math.atan2(c.y - b.y, c.x - b.x);
  let d = Math.abs(a1 - a2) * 180 / Math.PI;
  if (d > 180) d = 360 - d;
  return d;
}

const median = (a: number[]) => { const b = [...a].sort((x, y) => x - y); return b[Math.floor(b.length / 2)]; };
/**
 * The unit a drawing really uses when its header says otherwise: door swings are 0.6 to 1.5 m wide
 * whatever the unit, and room labels are a few tenths of a metre high.
 */
export function guessUnits(declared: string, doorRadii: number[], textHeights: number[]): string | null {
  const dec = unitLabel(declared);
  let g: string | null = null;
  if (doorRadii.length >= 3) {
    const r = median(doorRadii);
    if (r >= 0.55 && r <= 1.6) g = 'm';
    else if (r >= 55 && r <= 160) g = 'cm';
    else if (r >= 550 && r <= 1600) g = 'mm';
    else if (r >= 22 && r <= 64) g = 'in';
    else if (r >= 1.8 && r <= 5.3) g = 'ft';
  } else if (textHeights.length >= 5 && (dec === 'mm' || dec === '')) {
    const h = median(textHeights.filter((x) => x > 0));
    if (h > 0.05 && h < 0.8) g = 'm';
  }
  return g && g !== dec ? g : null;
}
