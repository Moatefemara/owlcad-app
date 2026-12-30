// Grip editing by touch on the emulator, on a drawing with the cases real files bring:
// large coordinates, mirrored polylines and arcs (normal −Z), a mirrored block, a spline, text.
// Every check reads the app's own state: grips must sit on the drawn lines, and a dragged grip
// must leave the shape where the finger let go. Results go to grips.json.
import { execSync, spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join, basename } from 'node:path';

const [apk, drawing, out] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const sh = (c) => execSync(c, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const cap = (name) => { const r = spawnSync('adb', ['exec-out', 'screencap', '-p'], { maxBuffer: 64 << 20 }); writeFileSync(join(out, `${name}.png`), r.stdout); };
const results = [];
const log = [];
const check = (name, ok, detail = '') => { results.push({ name, ok: !!ok, detail }); log.push(`${ok ? 'ok  ' : 'FAIL'} ${name} ${detail}`); };

try { sh('adb uninstall com.owlcad.app'); } catch {}
sh(`adb install -r ${apk}`);
sh('adb shell am start -W -n com.owlcad.app/.MainActivity');
await sleep(9000);
let pid = '';
for (let k = 0; k < 30 && !pid; k++) { try { pid = sh('adb shell pidof com.owlcad.app').trim(); } catch { await sleep(500); } }
sh('adb forward --remove-all');
sh(`adb forward tcp:9224 localabstract:webview_devtools_remote_${pid}`);
let targets = [];
for (let k = 0; k < 30 && !targets.length; k++) { try { targets = await (await fetch('http://127.0.0.1:9224/json')).json(); } catch { await sleep(500); } }
const ws = new WebSocket((targets.find((t) => t.type === 'page') ?? targets[0]).webSocketDebuggerUrl);
await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
let seq = 0; const waiting = new Map();
ws.onmessage = (ev) => { const m = JSON.parse(ev.data); if (m.id && waiting.has(m.id)) { waiting.get(m.id)(m); waiting.delete(m.id); } if (m.method === 'Runtime.exceptionThrown') log.push(`[exception] ${m.params.exceptionDetails?.exception?.description ?? ''}`); };
const cdp = (method, params = {}) => new Promise((r, j) => { const id = ++seq; const t = setTimeout(() => { waiting.delete(id); j(new Error(`timeout ${method}`)); }, 60000); waiting.set(id, (m) => { clearTimeout(t); r(m); }); ws.send(JSON.stringify({ id, method, params })); });
const ev = async (expression) => { const r = await cdp('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }); if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description ?? 'eval failed'); return r.result?.result?.value; };
await cdp('Runtime.enable');
await ev("document.querySelector('[data-act=news-ok]')?.click(); 1");
const idle = async () => { await sleep(400); for (let k = 0; k < 120 && (await ev("!!document.querySelector('.busy')")); k++) await sleep(400); await sleep(500); };
const waitFor = async (sel, ms) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await ev(`!!document.querySelector(${JSON.stringify(sel)})`)) return true; await sleep(300); } return false; };

// open the drawing
const b64 = readFileSync(drawing).toString('base64');
await ev(`(() => { const bin = atob(${JSON.stringify(b64)}); const u8 = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
  const input = document.querySelector('.home input[type=file]') || document.querySelector('input[type=file]'); const dt = new DataTransfer(); dt.items.add(new File([u8], ${JSON.stringify(basename(drawing))})); input.files = dt.files; input.dispatchEvent(new Event('change', { bubbles: true })); return 1; })()`);
check('drawing opens', await waitFor('.viewer .topbar', 120000));
await sleep(3500);
cap('g00-opened');

const command = async (c) => {
  for (let k = 0; k < 4 && !(await ev("!!document.querySelector('.cmdline input')")); k++) { await ev("document.querySelector('.topbar [data-act=cmd]')?.click(); 1"); await sleep(600); }
  await ev(`(() => { const i = document.querySelector('.cmdline input'); if (!i) return 0; const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; set.call(i, ${JSON.stringify(c)}); i.dispatchEvent(new Event('input', { bubbles: true })); return new Promise((r) => setTimeout(() => { i.form.requestSubmit(); r(1); }, 150)); })()`);
  await sleep(700);
};
await command('OSNAP OFF');
await command('ORTHO OFF');
await command('ESC');

const X0 = 3400000, Y0 = 830000;
// world → screen (CSS px) through the viewer's own camera
const S = (x, y) => ev(`(() => { const v = window.__owl2d, o = v.scene.origin, r = document.querySelector('.cv-overlay').getBoundingClientRect(); const [sx, sy] = v.cam.toScreen(${x} - o[0], ${y} - o[1]); return [sx + r.left, sy + r.top]; })()`);
const zoomTo = async (x0, y0, x1, y1) => { await ev(`(() => { const v = window.__owl2d, o = v.scene.origin; v.zoomToBox(${x0} - o[0], ${y0} - o[1], ${x1} - o[0], ${y1} - o[1]); v.requestRender?.(true); return 1; })()`); await sleep(700); };
const touch = (type, x, y) => cdp('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y, id: 1 }] });
const tapT = async (x, y) => { await touch('touchStart', x, y); await sleep(60); await touch('touchEnd'); await sleep(700); };
const drag = async ([ax, ay], [bx, by]) => { await touch('touchStart', ax, ay); await sleep(120); for (let k = 1; k <= 10; k++) { await touch('touchMove', ax + ((bx - ax) * k) / 10, ay + ((by - ay) * k) / 10); await sleep(45); } await sleep(250); await touch('touchEnd'); await idle(); };
// grips in world coordinates, and how far each is from the nearest drawn line (world units)
const gripsW = () => ev(`(() => { const v = window.__owl2d, o = v.scene.origin, s = v.scene.segs;
  return (v.entGrips ?? []).map((g) => { let d = Infinity; const px = g.p.x, py = g.p.y;
    for (let i = 0; i < s.length; i += 4) { const ax = s[i], ay = s[i + 1], bx = s[i + 2], by = s[i + 3], dx = bx - ax, dy = by - ay, L = dx * dx + dy * dy; let t = L ? ((px - ax) * dx + (py - ay) * dy) / L : 0; t = Math.max(0, Math.min(1, t)); d = Math.min(d, Math.hypot(ax + t * dx - px, ay + t * dy - py)); }
    return { kind: g.kind, x: g.p.x + o[0], y: g.p.y + o[1], d }; }); })()`);
const select = async (name, wx, wy, box) => {
  await command('ESC');
  await zoomTo(...box);
  const [x, y] = await S(wx, wy);
  await tapT(x, y);
  // the panel opens and the drawing may slide so the grips stay in reach: wait for it to settle
  for (let k = 0; k < 20; k++) { const g = await gripsW(); if (g.length) { await sleep(900); return gripsW(); } await sleep(300); }
  return [];
};
// every grip on screen and not under the panel or a bar
const reachable = () => ev(`(() => { const v = window.__owl2d, r = document.querySelector('.cv-overlay').getBoundingClientRect(); const d = document.querySelector('.props-dock')?.getBoundingClientRect();
  return (v.entGrips ?? []).every((g) => { const [x, y] = v.cam.toScreen(g.p.x, g.p.y); const sx = x + r.left, sy = y + r.top; if (sx < r.left || sx > r.right || sy < r.top || sy > r.bottom) return false; return !d || !(sx >= d.left && sx <= d.right && sy >= d.top && sy <= d.bottom); }); })()`);
const near = (g, x, y, tol) => Math.hypot(g.x - x, g.y - y) <= tol;
const onLines = (name, g, tol) => { const off = g.filter((q) => q.kind !== 'center' && q.kind !== 'base' && q.d > tol); check(`${name}: grips sit on the drawn lines`, g.length && !off.length, off.map((q) => `${q.kind} off by ${q.d.toFixed(3)}`).join(', ')); };
const W = (x, y) => [X0 + x, Y0 + y];

try {
  // 1 line: drag the end grip
  let g = await select('line', ...W(3, 0), [...W(-2, -5), ...W(14, 5)]);
  check('line: three grips', g.length === 3, g.map((q) => q.kind).join(','));
  check('line: no grip hidden under the panel', await reachable());
  onLines('line', g, 0.05);
  const end = g.find((q) => q.kind === 'end');
  if (end) {
    await drag(await S(end.x, end.y), await S(...W(12, 3)));
    cap('g01-line-dragged');
    g = await select('line', ...W(6, 1.5), [...W(-2, -5), ...W(14, 5)]);
    const e2 = g.find((q) => q.kind === 'end');
    check('line: end grip lands where the finger let go', e2 && near(e2, ...W(12, 3), 0.15), e2 ? `${(e2.x - X0).toFixed(2)},${(e2.y - Y0).toFixed(2)}` : 'no grip');
    onLines('line after drag', g, 0.05);
  }
  // undo brings it back
  await command('U'); await idle();
  g = await select('line', ...W(3, 0), [...W(-2, -5), ...W(14, 5)]);
  const e3 = g.find((q) => q.kind === 'end');
  check('line: undo puts the end back', e3 && near(e3, ...W(10, 0), 0.05), e3 ? `${(e3.x - X0).toFixed(2)},${(e3.y - Y0).toFixed(2)}` : 'no grip');

  // 2 open polyline: a vertex, then a segment middle
  g = await select('polyline', ...W(5, 10), [...W(-2, 6), ...W(14, 18)]);
  onLines('polyline', g, 0.05);
  check('polyline: no grip hidden under the panel', await reachable());
  const v1 = g.find((q) => q.kind === 'vertex' && near(q, ...W(10, 10), 0.05));
  if (v1) {
    await drag(await S(v1.x, v1.y), await S(...W(12, 11)));
    g = await select('polyline', ...W(5, 10.4), [...W(-2, 6), ...W(14, 18)]);
    check('polyline: vertex lands where the finger let go', g.some((q) => q.kind === 'vertex' && near(q, ...W(12, 11), 0.15)), g.filter((q) => q.kind === 'vertex').map((q) => `${(q.x - X0).toFixed(2)},${(q.y - Y0).toFixed(2)}`).join(' '));
    check('polyline: the other vertices stay', g.some((q) => q.kind === 'vertex' && near(q, ...W(0, 10), 0.02)) && g.some((q) => q.kind === 'vertex' && near(q, ...W(10, 16), 0.02)));
  } else check('polyline: vertex grip found', false);
  // add a vertex from the panel, then remove it with a hot grip
  const nv0 = g.filter((q) => q.kind === 'vertex').length;
  await ev("document.querySelector('[data-act=vtx-add]')?.click(); 1"); await idle();
  g = await select('polyline', ...W(5, 10.4), [...W(-2, 6), ...W(14, 18)]);
  check('polyline: add vertex', g.filter((q) => q.kind === 'vertex').length === nv0 + 1, `${nv0} → ${g.filter((q) => q.kind === 'vertex').length}`);
  // typed length on the last vertex: 3 m at 90° from its neighbour
  const last = g.filter((q) => q.kind === 'vertex').sort((a, b) => b.y - a.y)[0];
  await tapT(...(await S(last.x, last.y)));
  await ev(`(() => { const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; for (const [k, val] of [['grip-len', '3'], ['grip-ang', '90']]) { const i = document.querySelector('[data-act=' + k + ']'); if (i) { set.call(i, val); i.dispatchEvent(new Event('input', { bubbles: true })); } } return 1; })()`);
  check('polyline: hot grip shows the length bar', await ev("!!document.querySelector('[data-act=grip-bar]')"));
  await ev("document.querySelector('[data-act=grip-apply]')?.click(); 1"); await idle();
  g = await select('polyline', ...W(5, 10.4), [...W(-2, 6), ...W(14, 20)]);
  check('polyline: typed length and angle', g.some((q) => q.kind === 'vertex' && near(q, ...W(12, 14), 0.02)), g.filter((q) => q.kind === 'vertex').map((q) => `${(q.x - X0).toFixed(2)},${(q.y - Y0).toFixed(2)}`).join(' '));
  cap('g02-polyline');

  // 3 closed polyline with an arc
  g = await select('closed polyline', ...W(25, 0), [...W(17, -4), ...W(33, 10)]);
  onLines('closed polyline with an arc', g, 0.05);
  // 4 mirrored polyline with an arc: grips on the drawn arc, and the arc stays after a drag
  g = await select('mirrored polyline', ...W(30, 13), [...W(17, 4), ...W(33, 20)]);
  onLines('mirrored polyline', g, 0.05);
  const mv = g.find((q) => q.kind === 'vertex' && near(q, ...W(30, 16), 0.05));
  if (mv) {
    await drag(await S(mv.x, mv.y), await S(...W(31, 18)));
    g = await select('mirrored polyline', ...W(30.3, 13), [...W(17, 4), ...W(33, 20)]);
    check('mirrored polyline: vertex lands where the finger let go', g.some((q) => q.kind === 'vertex' && near(q, ...W(31, 18), 0.15)));
    onLines('mirrored polyline after drag', g, 0.05);
  } else check('mirrored polyline: vertex grip found', false);
  cap('g03-mirrored-polyline');

  // 5 arc, 6 mirrored arc
  g = await select('arc', ...W(48, 3), [...W(40, -2), ...W(50, 8)]);
  onLines('arc', g, 0.05);
  g = await select('mirrored arc', ...W(42, 13), [...W(40, 8), ...W(50, 18)]);
  onLines('mirrored arc', g, 0.05);
  const ae = g.find((q) => q.kind === 'end');
  if (ae) {
    await drag(await S(ae.x, ae.y), await S(...W(45, 16)));
    // the arc now runs from 60° to 90°: tap it at 75°
    g = await select('mirrored arc', ...W(45 + 3 * Math.cos(1.309), 13 + 3 * Math.sin(1.309)), [...W(40, 8), ...W(50, 18)]);
    check('mirrored arc: end lands where the finger let go', g.some((q) => q.kind === 'end' && near(q, ...W(45, 16), 0.15)));
    onLines('mirrored arc after drag', g, 0.05);
  }
  cap('g04-arcs');
  // 7 circle: a quadrant grip sets the radius
  g = await select('circle', ...W(57, 3), [...W(51, -2), ...W(59, 8)]);
  const q0 = g.find((q) => q.kind === 'quad' && near(q, ...W(57, 3), 0.05));
  if (q0) {
    await drag(await S(q0.x, q0.y), await S(...W(58.5, 3)));
    g = await select('circle', ...W(58.5, 3), [...W(51, -2), ...W(60, 8)]);
    check('circle: radius from the quadrant grip', g.some((q) => q.kind === 'quad' && near(q, ...W(58.5, 3), 0.15)));
  } else check('circle: quadrant grip found', false);
  // 8 spline
  g = await select('spline', ...W(54, 13.6), [...W(48, 8), ...W(60, 17)]);
  check('spline: control point grips', g.filter((q) => q.kind === 'vertex').length === 4, `${g.length}`);
  const sp = g.find((q) => near(q, ...W(52, 15), 0.05));
  if (sp) {
    await drag(await S(sp.x, sp.y), await S(...W(51, 16)));
    g = await select('spline', ...W(55, 14.2), [...W(48, 8), ...W(60, 17)]);
    check('spline: control point moved', g.some((q) => near(q, ...W(51, 16), 0.15)));
  }
  cap('g05-circle-spline');

  // 9 mirrored door block: one base grip moves it; EXPLODE gives its lines grips
  g = await select('block', ...W(5, 27), [...W(-1, 22), ...W(11, 31)]);
  const bg = g.find((q) => q.kind === 'base');
  check('block: base grip at its insertion point', bg && near(bg, ...W(5, 25), 0.05), bg ? `${(bg.x - X0).toFixed(2)},${(bg.y - Y0).toFixed(2)}` : g.map((q) => q.kind).join(','));
  if (bg) {
    await drag(await S(bg.x, bg.y), await S(...W(7, 26)));
    g = await select('block', ...W(7, 28), [...W(-1, 22), ...W(11, 31)]);
    const b2 = g.find((q) => q.kind === 'base');
    check('block: moved by its base grip', b2 && near(b2, ...W(7, 26), 0.15), b2 ? `${(b2.x - X0).toFixed(2)},${(b2.y - Y0).toFixed(2)}` : 'no grip');
  }
  await command('X'); await idle();
  g = await select('exploded line', ...W(7, 28), [...W(-1, 22), ...W(11, 31)]);
  check('explode: a line of the block takes its own grips', g.some((q) => q.kind === 'start') && g.some((q) => q.kind === 'end'), g.map((q) => q.kind).join(','));
  onLines('exploded line', g, 0.05);
  cap('g06-block');
  // 10 text: base grip
  g = await select('text', ...W(21, 25.6), [...W(17, 22), ...W(29, 30)]);
  check('text: base grip', g.some((q) => q.kind === 'base'));

  // zoomed far out: grips still catch on a crowded screen
  await command('ESC');
  await zoomTo(...W(-5, -10), ...W(65, 35));
  const [lx, ly] = await S(...W(3, 0));
  await tapT(lx, ly);
  g = await gripsW();
  check('zoomed out: a tap still selects the line', g.length >= 2, `${g.length}`);
  cap('g07-zoomed-out');
  // the edits are kept with the drawing
  const kept = await ev(`(async () => { const db = await new Promise((r, j) => { const q = indexedDB.open('owlcad'); q.onsuccess = () => r(q.result); q.onerror = () => j(q.error); }); const t = db.transaction('notes', 'readonly'); const all = await new Promise((r) => { const q = t.objectStore('notes').getAll(); q.onsuccess = () => r(q.result); }); return all.map((n) => (n?.edits ?? []).length).reduce((a, b) => a + b, 0); })()`);
  check('edits are saved with the drawing', kept >= 8, `${kept} edits`);
} catch (e) { check('grip run finished', false, String(e.message ?? e)); cap('g99-error'); }

writeFileSync(join(out, 'grips.json'), JSON.stringify({ results, log }, null, 2));
console.log(log.join('\n'));
ws.close();
try { sh('adb uninstall com.owlcad.app'); } catch {}
process.exit(0);
