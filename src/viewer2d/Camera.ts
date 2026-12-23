/**
 * 2D camera: world (relative to scene origin) ↔ screen (CSS px).
 * screen.x = (x - cx) * scale + w/2 ; screen.y = h/2 - (y - cy) * scale
 */
export class Camera2D {
  cx = 0;
  cy = 0;
  scale = 1; // px per drawing unit
  w = 1;
  h = 1;
  static MIN_SCALE = 1e-9;
  static MAX_SCALE = 1e9;

  resize(w: number, h: number) { this.w = Math.max(1, w); this.h = Math.max(1, h); }

  toScreen(x: number, y: number): [number, number] {
    return [(x - this.cx) * this.scale + this.w / 2, this.h / 2 - (y - this.cy) * this.scale];
  }
  toWorld(sx: number, sy: number): [number, number] {
    return [(sx - this.w / 2) / this.scale + this.cx, (this.h / 2 - sy) / this.scale + this.cy];
  }

  /** Zoom by factor keeping the world point under (sx, sy) fixed. */
  zoomAt(factor: number, sx: number, sy: number) {
    const [wx, wy] = this.toWorld(sx, sy);
    const s = Math.min(Camera2D.MAX_SCALE, Math.max(Camera2D.MIN_SCALE, this.scale * factor));
    this.scale = s;
    this.cx = wx - (sx - this.w / 2) / s;
    this.cy = wy - (this.h / 2 - sy) / s;
  }

  panBy(dx: number, dy: number) {
    this.cx -= dx / this.scale;
    this.cy += dy / this.scale;
  }

  fit(minX: number, minY: number, maxX: number, maxY: number, marginPx = 24, insets = { top: 0, bottom: 0, left: 0, right: 0 }) {
    const bw = Math.max(maxX - minX, 1e-9);
    const bh = Math.max(maxY - minY, 1e-9);
    const aw = Math.max(1, this.w - insets.left - insets.right - 2 * marginPx);
    const ah = Math.max(1, this.h - insets.top - insets.bottom - 2 * marginPx);
    let s = Math.min(aw / bw, ah / bh);
    if (!(s > 0) || !Number.isFinite(s)) s = 1;
    if (maxX - minX < 1e-9 && maxY - minY < 1e-9) s = Math.min(this.w, this.h) / 10;
    this.scale = Math.min(Camera2D.MAX_SCALE, Math.max(Camera2D.MIN_SCALE, s));
    // centre of the free area
    const offX = (insets.left - insets.right) / 2;
    const offY = (insets.top - insets.bottom) / 2;
    this.cx = (minX + maxX) / 2 - offX / this.scale;
    this.cy = (minY + maxY) / 2 + offY / this.scale;
  }

  /** visible world box (relative coords) */
  view() {
    const [x0, y1] = this.toWorld(0, 0);
    const [x1, y0] = this.toWorld(this.w, this.h);
    return { x0, y0, x1, y1 };
  }

  snapshot() { return { cx: this.cx, cy: this.cy, scale: this.scale }; }
  restore(s: { cx: number; cy: number; scale: number }) { this.cx = s.cx; this.cy = s.cy; this.scale = s.scale; }
}
