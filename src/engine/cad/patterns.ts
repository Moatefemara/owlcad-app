/**
 * Hatch patterns OWLCAD can apply (the common ones from AutoCAD's metric pattern file,
 * in millimetres), turned into the pattern lines a hatch record carries, and hatch areas.
 */
import { loopToRings, type P2 } from './hatch';

/** angle°, base x, base y, offset along, offset across, dashes… (mm) */
export const PATTERNS: Record<string, number[][]> = {
  ANSI31: [[45, 0, 0, 0, 3.175]],
  ANSI32: [[45, 0, 0, 0, 9.525], [45, 4.49013, 0, 0, 9.525]],
  ANSI33: [[45, 0, 0, 0, 6.35], [45, 4.49013, 0, 0, 6.35, 3.175, -1.5875]],
  ANSI34: [[45, 0, 0, 0, 19.05], [45, 4.49013, 0, 0, 19.05], [45, 8.98026, 0, 0, 19.05], [45, 13.4704, 0, 0, 19.05]],
  ANSI35: [[45, 0, 0, 0, 6.35], [45, 4.49013, 0, 0, 6.35, 7.9375, -1.5875, 0, -1.5875]],
  ANSI36: [[45, 0, 0, 5.55625, 3.175, 7.9375, -1.5875, 0, -1.5875]],
  ANSI37: [[45, 0, 0, 0, 3.175], [135, 0, 0, 0, 3.175]],
  ANSI38: [[45, 0, 0, 0, 3.175], [135, 0, 0, 6.35, 3.175, 7.9375, -4.7625]],
  LINE: [[0, 0, 0, 0, 3.175]],
  NET: [[0, 0, 0, 0, 3.175], [90, 0, 0, 0, 3.175]],
  NET3: [[0, 0, 0, 0, 3.175], [60, 0, 0, 0, 3.175], [120, 0, 0, 0, 3.175]],
  DASH: [[0, 0, 0, 3.175, 3.175, 3.175, -3.175]],
  DOTS: [[0, 0, 0, 0.79375, 1.5875, 0, -1.5875]],
  SQUARE: [[0, 0, 0, 0, 3.175, 3.175, -3.175], [90, 0, 0, 0, 3.175, 3.175, -3.175]],
  ANGLE: [[0, 0, 0, 0, 6.985, 5.08, -1.905], [90, 0, 0, 0, 6.985, 5.08, -1.905]],
  CROSS: [[0, 0, 0, 6.35, 6.35, 3.175, -9.525], [90, 1.5875, -1.5875, 6.35, 6.35, 3.175, -9.525]],
  BRICK: [[0, 0, 0, 0, 6.35], [90, 0, 0, 6.35, 6.35, 6.35, -6.35], [90, 3.175, 0, 6.35, 6.35, -6.35, 6.35]],
  HONEY: [[0, 0, 0, 4.7625, 2.749630, 3.175, -6.35], [120, 0, 0, 4.7625, 2.749630, 3.175, -6.35], [60, 3.175, 0, 4.7625, 2.749630, 3.175, -6.35]],
  EARTH: [[0, 0, 0, 6.35, 6.35, 6.35, -6.35], [0, 0, 2.38125, 6.35, 6.35, 6.35, -6.35], [0, 0, 4.7625, 6.35, 6.35, 6.35, -6.35],
    [90, 0.79375, 5.55625, 6.35, 6.35, 6.35, -6.35], [90, 3.175, 5.55625, 6.35, 6.35, 6.35, -6.35], [90, 5.55625, 5.55625, 6.35, 6.35, 6.35, -6.35]],
  GRATE: [[0, 0, 0, 0, 0.79375], [90, 0, 0, 0, 3.175]],
};
export const PATTERN_NAMES = ['SOLID', ...Object.keys(PATTERNS)];

/** pattern lines in drawing units, laid out the way DWG hatch records keep them */
export function patternLines(name: string, scale: number, angle: number): number[][] | null {
  const def = PATTERNS[name.toUpperCase()];
  if (!def) return null;
  const ch = Math.cos(angle), sh = Math.sin(angle);
  return def.map(([a, x, y, dx, dy, ...dash]) => {
    const ang = (a * Math.PI) / 180 + angle;
    const ca = Math.cos(ang), sa = Math.sin(ang);
    return [ang, (x * ch - y * sh) * scale, (x * sh + y * ch) * scale, (dx * ca - dy * sa) * scale, (dx * sa + dy * ca) * scale, ...dash.map((d) => d * scale)];
  });
}

/** a scale that gives a readable spacing for a boundary of this size (about 1/40 of it for ANSI31) */
export function suggestScale(size: number): number {
  const s = size / 40 / 3.175;
  const p = Math.pow(10, Math.floor(Math.log10(s)));
  const m = s / p;
  return +(p * (m < 1.5 ? 1 : m < 3.5 ? 2 : m < 7.5 ? 5 : 10)).toPrecision(2);
}

/** a hatch record with a new pattern, scale, angle or fill, everything else kept */
export function restyleHatch(e: any, o: { pattern?: string; scale?: number; angle?: number }): any {
  const k = e.kind ?? {};
  const pattern = (o.pattern ?? k.pattern ?? 'ANSI31').toUpperCase();
  const scale = o.scale ?? k.pattern_scale ?? 1;
  const angle = o.angle ?? k.pattern_angle ?? 0;
  const solid = pattern === 'SOLID';
  const props = { ...(e.props ?? {}) };
  let key = Object.keys(props).find((x) => /pattern_lines$/.test(x)) ?? 'dwg.hatch_pattern_lines';
  if (solid) { for (const x of Object.keys(props)) if (/pattern_lines$/.test(x)) delete props[x]; }
  else {
    const lines = patternLines(pattern, scale, angle) ?? rescaleLines(props[key], k.pattern_scale || 1, scale, k.pattern_angle || 0, angle);
    if (lines) props[key] = lines;
    for (const x of Object.keys(props)) if (/pattern_type$/.test(x)) props[x] = 1;
  }
  return { ...e, kind: { ...k, solid, pattern, pattern_scale: scale, pattern_angle: angle }, props };
}

/** a pattern OWLCAD has no definition for keeps its own lines, scaled and turned */
function rescaleLines(lines: number[][] | undefined, s0: number, s1: number, a0: number, a1: number): number[][] | null {
  if (!Array.isArray(lines) || !lines.length) return null;
  const f = s1 / (s0 || 1), da = a1 - a0, c = Math.cos(da), s = Math.sin(da);
  return lines.map(([ang, bx, by, ox, oy, ...dash]) => [ang + da, (bx * c - by * s) * f, (bx * s + by * c) * f, (ox * c - oy * s) * f, (ox * s + oy * c) * f, ...dash.map((d) => d * f)]);
}

function ringArea(r: P2[]): number {
  let a = 0;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) a += (r[j].x + r[i].x) * (r[j].y - r[i].y);
  return a / 2;
}
/** area of a hatch (outer rings minus the holes inside them, even-odd like the fill) */
export function hatchArea(e: any): number {
  const rings: P2[][] = [];
  for (const L of e.kind?.loops ?? []) rings.push(...loopToRings(L, 1e-9));
  const valid = rings.filter((r) => r.length >= 3);
  let total = 0;
  valid.forEach((r, i) => {
    const a = Math.abs(ringArea(r));
    let depth = 0;
    for (let j = 0; j < valid.length; j++) if (j !== i && Math.abs(ringArea(valid[j])) > a && inside(r[0], valid[j])) depth++;
    total += depth % 2 ? -a : a;
  });
  return Math.max(0, total);
}
function inside(p: P2, r: P2[]) {
  let c = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const a = r[i], b = r[j];
    if ((a.y > p.y) !== (b.y > p.y) && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) c = !c;
  }
  return c;
}
/** boundary rings of a hatch (absolute coords), for its outline on screen */
export function hatchRings(e: any, chord: number): P2[][] {
  const out: P2[][] = [];
  for (const L of e.kind?.loops ?? []) out.push(...loopToRings(L, chord));
  return out;
}

/** a new hatch from closed boundaries (each ring a list of points) */
export function makeHatch(rings: P2[][], o: { pattern: string; scale: number; angle: number; layer: string }): any {
  const pattern = o.pattern.toUpperCase();
  const solid = pattern === 'SOLID';
  const props: any = { 'dwg.hatch_style': 0, 'dwg.hatch_pattern_type': 1 };
  if (!solid) props['dwg.hatch_pattern_lines'] = patternLines(pattern, o.scale, o.angle);
  return {
    id: 0, layer: o.layer, color: { type: 'by_layer' }, linetype: null, lineweight: { type: 'by_layer' }, visible: true,
    kind: {
      type: 'hatch',
      loops: rings.map((r) => ({ edges: r.map((p, i) => { const q = r[(i + 1) % r.length]; return { type: 'line', start: { x: p.x, y: p.y, z: 0 }, end: { x: q.x, y: q.y, z: 0 } }; }), external: true })),
      solid, pattern, pattern_scale: o.scale, pattern_angle: o.angle, normal: { x: 0, y: 0, z: 1 },
    },
    attributes: [], props,
  };
}

/** closed boundaries from drawing objects: closed polylines, circles, ellipses, or lines and arcs that meet end to end */
export function boundariesOf(ents: any[], chord: number): P2[][] {
  const edges: any[] = [];
  const rings: P2[][] = [];
  for (const e of ents) {
    const k = e?.kind ?? {};
    if (k.type === 'line') edges.push({ type: 'line', start: k.start, end: k.end });
    else if (k.type === 'arc') edges.push({ type: 'arc', center: k.center, radius: k.radius, start_angle: k.start_angle, end_angle: k.end_angle, ccw: true });
    else if (k.type === 'circle') edges.push({ type: 'arc', center: k.center, radius: k.radius, start_angle: 0, end_angle: Math.PI * 2, ccw: true });
    else if (k.type === 'ellipse') edges.push({ type: 'ellipse', center: k.center, major_axis: k.major_axis, ratio: k.ratio, start_param: k.start_param ?? 0, end_param: k.end_param ?? Math.PI * 2, ccw: true });
    else if (k.type === 'polyline' && k.vertices?.length >= 2) {
      if (k.closed) rings.push(...loopToRings({ edges: [{ type: 'polyline', vertices: k.vertices, closed: true }] }, chord));
      else edges.push({ type: 'polyline', vertices: k.vertices, closed: false });
    }
  }
  // circles and closed shapes stand alone; open pieces join end to end
  const loose: any[] = [];
  for (const ed of edges) {
    if (ed.type === 'arc' && Math.abs(Math.abs(ed.end_angle - ed.start_angle) - Math.PI * 2) < 1e-9) rings.push(...loopToRings({ edges: [ed] }, chord));
    else loose.push(ed);
  }
  if (loose.length) {
    for (const r of loopToRings({ edges: loose }, chord, true)) if (r.length >= 3) rings.push(r);
  }
  return rings;
}
