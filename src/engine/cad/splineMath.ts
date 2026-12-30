/**
 * JCAD Mobile: spline evaluation for DWG/DXF curve entities.
 *
 * Why this exists: a SPLINE is defined by control points and a knot vector, and
 * the control points are NOT on the curve (except the first and last). Joining
 * them as a polyline (what the reader used to do) flattens every spline into a
 * polygonal zig-zag, which is what "curves turn into straight lines" looks like
 * on screen. This module evaluates the real curve.
 *
 * Two entry points:
 * - evaluateBSpline(): non-rational and rational (NURBS) B-splines, de Boor.
 * - catmullRomThroughPoints(): smooth interpolation for splines that only carry
 *   fit points, which by definition lie on the curve.
 *
 * © 2026 OWLEMAR · Mohamed Atef Emara. All Rights Reserved.
 */

export interface Pt2 {
  x: number;
  y: number;
}

/** Uniform sampling density: samples per knot span. */
const DEFAULT_SAMPLES_PER_SPAN = 10;
const MAX_TOTAL_SAMPLES = 2000;

function findSpan(knots: number[], degree: number, n: number, t: number): number {
  // Last non-empty span for t at the end of the range, else knots[k] <= t < knots[k+1].
  if (t >= knots[n + 1]) {
    let k = n;
    while (k > degree && knots[k] >= knots[k + 1]) k -= 1;
    return k;
  }
  let lo = degree;
  let hi = n + 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (t < knots[mid]) hi = mid;
    else lo = mid;
  }
  return lo;
}

function deBoor(
  controlPoints: Pt2[],
  weights: number[] | undefined,
  knots: number[],
  degree: number,
  t: number,
  span?: number,
): Pt2 {
  const n = controlPoints.length - 1;
  const k = span ?? findSpan(knots, degree, n, t);

  const px: number[] = [];
  const py: number[] = [];
  const pw: number[] = [];
  for (let j = 0; j <= degree; j += 1) {
    const idx = k - degree + j;
    const w = weights ? weights[idx] ?? 1 : 1;
    px.push(controlPoints[idx].x * w);
    py.push(controlPoints[idx].y * w);
    pw.push(w);
  }

  for (let r = 1; r <= degree; r += 1) {
    for (let j = degree; j >= r; j -= 1) {
      const i = k - degree + j;
      const denom = knots[i + degree - r + 1] - knots[i];
      const alpha = denom === 0 ? 0 : (t - knots[i]) / denom;
      px[j] = (1 - alpha) * px[j - 1] + alpha * px[j];
      py[j] = (1 - alpha) * py[j - 1] + alpha * py[j];
      pw[j] = (1 - alpha) * pw[j - 1] + alpha * pw[j];
    }
  }

  const w = pw[degree] || 1;
  return { x: px[degree] / w, y: py[degree] / w };
}

/**
 * Evaluates a B-spline from its control points and knot vector.
 * Returns [] when the definition is not evaluable (caller keeps its fallback).
 *
 * Sampling is per non-empty knot span, sized by how much of the control
 * polygon the span covers. Uniform sampling of the whole parameter range put
 * as many points in a tiny span as in a long one, so long spans of a
 * non-uniform spline came out visibly faceted while short ones were wasted.
 */
export function evaluateBSpline(
  controlPoints: Pt2[],
  knots: number[],
  degree: number,
  weights?: number[],
  samplesPerSpan = DEFAULT_SAMPLES_PER_SPAN,
): Pt2[] {
  if (controlPoints.length < 2) return [];
  const p = Math.max(1, Math.min(10, Math.round(degree || 3)));
  if (controlPoints.length < p + 1) return [];
  if (knots.length < controlPoints.length + p + 1) return [];
  if (!knots.every((k) => Number.isFinite(k))) return [];
  const n = controlPoints.length - 1;
  const tMin = knots[p];
  const tMax = knots[n + 1];
  if (!Number.isFinite(tMin) || !Number.isFinite(tMax) || tMax <= tMin) return [];

  // Control polygon length per span (span k is shaped by points k-p..k).
  const spans: { k: number; weight: number }[] = [];
  let totalLen = 0;
  for (let k = p; k <= n; k += 1) {
    if (!(knots[k + 1] > knots[k])) continue;
    let len = 0;
    for (let i = k - p; i < k; i += 1) {
      len += Math.hypot(controlPoints[i + 1].x - controlPoints[i].x, controlPoints[i + 1].y - controlPoints[i].y);
    }
    spans.push({ k, weight: len });
    totalLen += len;
  }
  if (spans.length === 0) return [];
  const base = Math.max(4, samplesPerSpan);
  const budget = Math.min(MAX_TOTAL_SAMPLES, Math.max(base * spans.length, 32));

  const out: Pt2[] = [];
  const pushPt = (pt: Pt2) => {
    if (!Number.isFinite(pt.x) || !Number.isFinite(pt.y)) return;
    const last = out[out.length - 1];
    if (!last || Math.abs(last.x - pt.x) > 1e-9 || Math.abs(last.y - pt.y) > 1e-9) out.push(pt);
  };
  pushPt(deBoor(controlPoints, weights, knots, p, tMin, spans[0].k));
  for (const { k, weight } of spans) {
    const share = totalLen > 0 ? weight / totalLen : 1 / spans.length;
    const steps = Math.max(4, Math.min(64, Math.round(budget * share)));
    const a = knots[k];
    const b = knots[k + 1];
    for (let s = 1; s <= steps; s += 1) {
      const t = s === steps ? b : a + ((b - a) * s) / steps;
      pushPt(deBoor(controlPoints, weights, knots, p, t, k));
    }
  }
  return out;
}

/**
 * Smooth curve through the given points: centripetal Catmull-Rom (alpha 0.5).
 * Used for SPLINE entities that only carry fit points, which sit on the curve.
 * The uniform form used before overshoots and can loop where fit points are
 * unevenly spaced (a short segment next to a long one); the centripetal form
 * cannot self-intersect inside a segment and follows the points closely.
 */
export function catmullRomThroughPoints(
  points: Pt2[],
  samplesPerSegment = DEFAULT_SAMPLES_PER_SPAN,
  closed = false,
): Pt2[] {
  let pts = points.filter((p) => Number.isFinite(p.x) && Number.isFinite(p.y));
  pts = pts.filter((p, i) => i === 0 || Math.hypot(p.x - pts[i - 1].x, p.y - pts[i - 1].y) > 1e-12);
  if (pts.length < 2) return pts;
  if (pts.length === 2) return [pts[0], pts[1]];
  if (closed && Math.hypot(pts[0].x - pts[pts.length - 1].x, pts[0].y - pts[pts.length - 1].y) <= 1e-12) {
    pts = pts.slice(0, -1);
  }
  const count = pts.length;
  const segs = closed ? count : count - 1;
  const at = (i: number): Pt2 => {
    if (closed) return pts[((i % count) + count) % count];
    if (i < 0) return { x: 2 * pts[0].x - pts[1].x, y: 2 * pts[0].y - pts[1].y };
    if (i >= count) {
      const a = pts[count - 1];
      const b = pts[count - 2];
      return { x: 2 * a.x - b.x, y: 2 * a.y - b.y };
    }
    return pts[i];
  };
  const knot = (ti: number, a: Pt2, b: Pt2) => ti + Math.max(1e-12, Math.sqrt(Math.hypot(b.x - a.x, b.y - a.y)));
  const lerp = (a: Pt2, b: Pt2, ta: number, tb: number, t: number): Pt2 => {
    const d = tb - ta;
    const u = d === 0 ? 0 : (t - ta) / d;
    return { x: a.x + (b.x - a.x) * u, y: a.y + (b.y - a.y) * u };
  };
  const out: Pt2[] = [pts[0]];
  const steps = Math.max(2, samplesPerSegment);
  for (let i = 0; i < segs; i += 1) {
    const p0 = at(i - 1);
    const p1 = at(i);
    const p2 = at(i + 1);
    const p3 = at(i + 2);
    const t0 = 0;
    const t1 = knot(t0, p0, p1);
    const t2 = knot(t1, p1, p2);
    const t3 = knot(t2, p2, p3);
    for (let s = 1; s <= steps; s += 1) {
      const t = t1 + ((t2 - t1) * s) / steps;
      const a1 = lerp(p0, p1, t0, t1, t);
      const a2 = lerp(p1, p2, t1, t2, t);
      const a3 = lerp(p2, p3, t2, t3, t);
      const b1 = lerp(a1, a2, t0, t2, t);
      const b2 = lerp(a2, a3, t1, t3, t);
      out.push(s === steps ? { x: p2.x, y: p2.y } : lerp(b1, b2, t1, t2, t));
    }
  }
  return out;
}
