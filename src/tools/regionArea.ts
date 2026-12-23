/**
 * Area of the closed region around a tapped point, like AutoCAD's BOUNDARY: the visible lines
 * near the point are drawn into a fine grid, the space around the point is filled, and the fill's
 * outline is traced back into drawing coordinates. The fill stops at any line; a gap wider than
 * `gap` lets it leak, and then the window grows until the region closes or gets too big.
 */
export interface RegionResult { pts: { x: number; y: number }[]; area: number; perimeter: number; cell: number }

interface Opts {
  /** segments x1,y1,x2,y2 relative to the drawing origin, grouped by layer */
  segs: Float32Array;
  layers: { segStart: number; segCount: number; hatchSegs?: number }[];
  visible: boolean[];
  /** first window half size in drawing units */
  start: number;
  /** largest window half size */
  max: number;
  /** gaps up to this size (drawing units) count as closed */
  gap?: number;
  grid?: number;
}

export function regionAt(px: number, py: number, o: Opts): RegionResult | null {
  const N = o.grid ?? 1400;
  for (let half = o.start; half <= o.max * 1.001; half *= 2) {
    const r = fillWindow(px, py, half, N, o);
    if (r === 'leak') continue;
    return r;
  }
  return null;
}

function fillWindow(px: number, py: number, half: number, N: number, o: Opts): RegionResult | 'leak' | null {
  const x0 = px - half, y0 = py - half, cell = (2 * half) / N;
  const wall = new Uint8Array(N * N);
  const thick = Math.max(0, Math.ceil(((o.gap ?? 0) / cell) / 2));
  const mark = (ix: number, iy: number) => {
    if (thick === 0) { if (ix >= 0 && iy >= 0 && ix < N && iy < N) wall[iy * N + ix] = 1; return; }
    for (let dy = -thick; dy <= thick; dy++) for (let dx = -thick; dx <= thick; dx++) {
      const X = ix + dx, Y = iy + dy;
      if (X >= 0 && Y >= 0 && X < N && Y < N) wall[Y * N + X] = 1;
    }
  };
  const s = o.segs;
  o.layers.forEach((L, li) => {
    if (!o.visible[li]) return;
    const end = L.segStart + L.segCount - (L.hatchSegs ?? 0); // hatch pattern lines are not boundaries
    for (let i = L.segStart; i < end; i++) {
      const a = i * 4;
      let ax = s[a], ay = s[a + 1], bx = s[a + 2], by = s[a + 3];
      if ((ax < x0 && bx < x0) || (ay < y0 && by < y0) || (ax > x0 + 2 * half && bx > x0 + 2 * half) || (ay > y0 + 2 * half && by > y0 + 2 * half)) continue;
      ax = (ax - x0) / cell; ay = (ay - y0) / cell; bx = (bx - x0) / cell; by = (by - y0) / cell;
      const steps = Math.ceil(Math.max(Math.abs(bx - ax), Math.abs(by - ay)) * 1.5) + 1;
      if (steps > N * 8) continue;
      for (let k = 0; k <= steps; k++) {
        const t = k / steps;
        mark(Math.floor(ax + (bx - ax) * t), Math.floor(ay + (by - ay) * t));
      }
    }
  });
  const sx = Math.floor((px - x0) / cell), sy = Math.floor((py - y0) / cell);
  if (wall[sy * N + sx]) return null; // tapped on a line
  // flood fill (scanline stack)
  const fill = new Uint8Array(N * N);
  const stack = [sx, sy];
  let count = 0;
  while (stack.length) {
    const y = stack.pop()!, x0i = stack.pop()!;
    let x = x0i;
    if (fill[y * N + x] || wall[y * N + x]) continue;
    while (x > 0 && !wall[y * N + x - 1] && !fill[y * N + x - 1]) x--;
    let up = false, dn = false;
    for (; x < N && !wall[y * N + x] && !fill[y * N + x]; x++) {
      fill[y * N + x] = 1; count++;
      if (x === 0 || x === N - 1 || y === 0 || y === N - 1) return 'leak';
      const u = (y + 1) * N + x, d = (y - 1) * N + x;
      if (!wall[u] && !fill[u]) { if (!up) { stack.push(x, y + 1); up = true; } } else up = false;
      if (!wall[d] && !fill[d]) { if (!dn) { stack.push(x, y - 1); dn = true; } } else dn = false;
    }
  }
  // the fill stops half a line short of each line: give the area back to the middle of the lines
  const ring = trace(fill, N);
  if (!ring || ring.length < 3) return null;
  const pts = simplify(ring.map(([x, y]) => ({ x: x0 + x * cell, y: y0 + y * cell })), cell * 0.9);
  const perimeter = pts.reduce((a, p, i) => { const q = pts[(i + 1) % pts.length]; return a + Math.hypot(q.x - p.x, q.y - p.y); }, 0);
  const area = count * cell * cell + perimeter * cell * (0.5 + thick);
  return { pts, area, perimeter, cell };
}

/** outer outline of the filled cells, as corner points (Moore-neighbour style walk on cell corners) */
function trace(fill: Uint8Array, N: number): [number, number][] | null {
  const f = (x: number, y: number) => (x >= 0 && y >= 0 && x < N && y < N ? fill[y * N + x] : 0);
  // start at the lowest-left filled cell's bottom-left corner, walk with the fill on the left
  let sx = -1, sy = -1;
  for (let y = 0; y < N && sx < 0; y++) for (let x = 0; x < N; x++) if (fill[y * N + x]) { sx = x; sy = y; break; }
  if (sx < 0) return null;
  const out: [number, number][] = [];
  let x = sx, y = sy, dir = 0; // 0 east, 1 north, 2 west, 3 south along corner lattice
  const DX = [1, 0, -1, 0], DY = [0, 1, 0, -1];
  // cell to the left/right of an edge going in dir from corner (x,y)
  const left = (cx: number, cy: number, d: number) => (d === 0 ? f(cx, cy) : d === 1 ? f(cx - 1, cy) : d === 2 ? f(cx - 1, cy - 1) : f(cx, cy - 1));
  const right = (cx: number, cy: number, d: number) => (d === 0 ? f(cx, cy - 1) : d === 1 ? f(cx, cy) : d === 2 ? f(cx - 1, cy) : f(cx - 1, cy - 1));
  const limit = N * N * 4;
  for (let i = 0; i < limit; i++) {
    out.push([x, y]);
    x += DX[dir]; y += DY[dir];
    if (x === sx && y === sy) return out;
    // turn right if possible (keep fill on the left), else straight, else left
    const r = (dir + 3) % 4, l = (dir + 1) % 4;
    if (left(x, y, r) && !right(x, y, r)) dir = r;
    else if (left(x, y, dir) && !right(x, y, dir)) { /* straight */ }
    else dir = l;
  }
  return null;
}

function simplify(p: { x: number; y: number }[], tol: number) {
  // drop collinear corners first, then Douglas-Peucker on the closed ring
  const keep: { x: number; y: number }[] = [];
  for (let i = 0; i < p.length; i++) {
    const a = p[(i - 1 + p.length) % p.length], b = p[i], c = p[(i + 1) % p.length];
    if ((b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x) !== 0) keep.push(b);
  }
  if (keep.length < 4) return keep;
  const dp = (pts: { x: number; y: number }[]): { x: number; y: number }[] => {
    if (pts.length < 3) return pts;
    const a = pts[0], b = pts[pts.length - 1];
    const L = Math.hypot(b.x - a.x, b.y - a.y) || 1e-12;
    let md = -1, mi = 0;
    for (let i = 1; i < pts.length - 1; i++) {
      const d = Math.abs((b.x - a.x) * (a.y - pts[i].y) - (a.x - pts[i].x) * (b.y - a.y)) / L;
      if (d > md) { md = d; mi = i; }
    }
    if (md <= tol) return [a, b];
    return [...dp(pts.slice(0, mi + 1)).slice(0, -1), ...dp(pts.slice(mi))];
  };
  const far = keep.reduce((best, q, i) => (Math.hypot(q.x - keep[0].x, q.y - keep[0].y) > Math.hypot(keep[best].x - keep[0].x, keep[best].y - keep[0].y) ? i : best), 0);
  const r1 = dp(keep.slice(0, far + 1)), r2 = dp([...keep.slice(far), keep[0]]);
  return [...r1.slice(0, -1), ...r2.slice(0, -1)];
}
