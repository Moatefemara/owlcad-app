// Installs the debug APK on the emulator, opens drawings inside the real WebView
// (through the WebView's DevTools protocol) and saves real device screenshots.
import { execSync, spawnSync, spawn } from 'node:child_process';
import { openSync } from 'node:fs';
import { readFileSync, writeFileSync, mkdirSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const [apk, dir, out] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const sh = (c) => execSync(c, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const cap = (name) => { const r = spawnSync('adb', ['exec-out', 'screencap', '-p'], { maxBuffer: 64 << 20 }); writeFileSync(join(out, `${name}.png`), r.stdout); };
const log = [];
const done = () => {
  writeFileSync(join(out, 'log.txt'), log.join('\n'));
  try { writeFileSync(join(out, 'logcat.txt'), sh('adb logcat -d -t 600')); } catch {}
  console.log(log.join('\n'));
};

sh('adb logcat -c');
const lc = spawn('adb', ['logcat', '-v', 'time'], { stdio: ['ignore', openSync(join(out, 'logcat-full.txt'), 'w'), 'ignore'] });
process.on('exit', () => { try { lc.kill(); } catch {} });
try { sh('adb uninstall com.owlcad.app'); } catch {}
sh(`adb install -r ${apk}`);
sh('adb shell am start -W -n com.owlcad.app/.MainActivity');
// the launch screen, frame by frame (the emulator draws slowly, so the moment it shows varies)
for (let k = 0; k < 12; k++) { cap(`00-launch-${String(k).padStart(2, '0')}`); await sleep(350); }
await sleep(3000);
cap('01-home');

const pid = sh('adb shell pidof com.owlcad.app').trim();
log.push(`pid ${pid}`);
sh(`adb forward tcp:9222 localabstract:webview_devtools_remote_${pid}`);
const targets = await (await fetch('http://127.0.0.1:9222/json')).json();
const target = targets.find((t) => t.type === 'page') ?? targets[0];
log.push(`target ${target.url}`);
const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
let seq = 0;
const waiting = new Map();
ws.onmessage = (ev) => {
  const m = JSON.parse(ev.data);
  if (m.id && waiting.has(m.id)) { waiting.get(m.id)(m); waiting.delete(m.id); }
  if (m.method === 'Runtime.exceptionThrown') log.push(`[exception] ${m.params.exceptionDetails?.exception?.description ?? m.params.exceptionDetails?.text}`);
  if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') log.push(`[console.error] ${m.params.args.map((a) => a.value ?? a.description).join(' ')}`);
};
ws.onclose = () => log.push('[devtools] connection closed');
const cdp = (method, params = {}) => new Promise((r, j) => {
  const id = ++seq;
  const timer = setTimeout(() => { waiting.delete(id); j(new Error(`devtools timeout on ${method}`)); }, 60000);
  waiting.set(id, (m) => { clearTimeout(timer); r(m); });
  ws.send(JSON.stringify({ id, method, params }));
});
process.on('exit', () => { try { writeFileSync(join(out, 'log.txt'), log.join('\n')); writeFileSync(join(out, 'logcat.txt'), sh('adb logcat -d -t 800')); } catch {} });
const evaluate = async (expression) => {
  const r = await cdp('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description ?? 'eval failed');
  return r.result?.result?.value;
};
await cdp('Runtime.enable');
log.push(`ua ${await evaluate('navigator.userAgent')}`);
log.push(`webgl2 ${await evaluate("!!document.createElement('canvas').getContext('webgl2')")}`);
// the new identity on the home screen: What's new and About
await evaluate("document.querySelector('[data-act=news]')?.click(); 1");
await sleep(1500);
cap('01b-whats-new');
await evaluate("document.querySelector('[data-act=news-ok]')?.click(); 1");
await sleep(900);
await evaluate("(() => { const b = [...document.querySelectorAll('.head-actions .icon-btn')].pop(); b?.click(); return 1; })()");
await sleep(1500);
cap('01c-about');
await evaluate("window.dispatchEvent(new KeyboardEvent('keydown', {key:'Escape'})); document.querySelector('.sheet .sheet-close, .sheet [data-act=close]')?.click(); 1");
await sleep(900);
// the in-app launch screen again, without the system splash in front of it
await evaluate("location.href = location.origin + '/?splash=1'; 1").catch(() => {});
for (let k = 0; k < 6; k++) { await sleep(300); cap(`00s-splash-${k}`); }
await sleep(3000);

async function waitFor(sel, ms) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    if (await evaluate(`!!document.querySelector(${JSON.stringify(sel)})`)) return Date.now() - t0;
    await sleep(300);
  }
  throw new Error(`timeout waiting for ${sel}`);
}


// real input through the WebView: taps in CSS pixels, commands typed into the command line
const tap = async (x, y) => {
  await cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
  await cdp('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 });
  await cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 });
  await sleep(250);
};
const idle = async () => { for (let k = 0; k < 120 && (await evaluate("!!document.querySelector('.busy')")); k++) await sleep(500); };
const command = async (c) => {
  await evaluate("(() => { if (document.querySelector('.popover-wrap, .sheet')) window.dispatchEvent(new KeyboardEvent('keydown', {key:'Escape'})); return 1; })()");
  await sleep(200);
  for (let k = 0; k < 4 && !(await evaluate("!!document.querySelector('.cmdline input')")); k++) {
    await evaluate(`(() => { const all = [...document.querySelectorAll('.toolbar .tool-btn')]; const b = document.querySelector('.topbar [data-act=cmd]'); if (!document.querySelector('.cmdline input')) b?.click(); return all.map((x) => x.getAttribute('title')).join(','); })()`);
    await sleep(700);
  }
  log.push(`command ${c}: line ${await evaluate("!!document.querySelector('.cmdline input')")}`);
  await evaluate(`(() => { const i = document.querySelector('.cmdline input'); if (!i) return 0; const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; set.call(i, ${JSON.stringify(c)}); i.dispatchEvent(new Event('input', { bubbles: true })); return new Promise((r) => setTimeout(() => { i.form.requestSubmit(); r(1); }, 150)); })()`);
  await sleep(600);
};
async function editFlow(tag, f) {
  const r = await evaluate("(() => { const b = document.querySelector('.cv-overlay').getBoundingClientRect(); return [b.x, b.y, b.width, b.height]; })()");
  const [bx, by, bw, bh] = r;
  const cx = bx + bw / 2, cy = by + bh / 2;
  // a real linear dimension, then tap it: grips + dock
  // the top of the screen is empty in this drawing; the bottom is under the bars on a small phone
  await command('OSNAP OFF');
  await command('DLI');
  await tap(cx - 100, by + 140); await tap(cx + 60, by + 140); await tap(cx - 20, by + 170);
  await command('ESC');
  await tap(cx - 40, by + 170);
  await sleep(800);
  log.push(`dimension selected: ${await evaluate("document.querySelector('.dim-value')?.innerText ?? 'no'")}`);
  cap(`${tag}g-${f}-dim-selected`);
  // draw lines, a circle and Arabic text into the drawing
  await command('L');
  await tap(bx + 40, by + 200); await tap(bx + 180, by + 200); await tap(bx + 180, by + 240);
  await evaluate("document.querySelector('.draw-bar [data-act=done]')?.click(); 1");
  await command('C');
  await tap(bx + 250, by + 210); await tap(bx + 280, by + 210);
  await command('TEXT');
  await tap(bx + 40, by + 235);
  await sleep(600);
  await evaluate(`(() => { const t = document.querySelector('.text-dlg textarea'); if (!t) return 0; const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set; set.call(t, 'نص من OWLCAD'); t.dispatchEvent(new Event('input', { bubbles: true })); return 1; })()`);
  await sleep(300);
  await evaluate("document.querySelector('.text-dlg .btn.primary')?.click(); 1");
  await sleep(2500); await idle(); await sleep(800);
  cap(`${tag}h-${f}-drawn`);
  // trim the first line where the second crosses nothing: trim the vertical's tail at the circle side
  await command('TR');
  await tap(bx + 110, by + 200);
  await sleep(1500); await idle(); await sleep(600);
  cap(`${tag}i-${f}-trim`);
  await command('PLOT');
  await sleep(2500);
  log.push(`plot: ${await evaluate("document.querySelector('.plot-sheet p.muted[dir=ltr]')?.innerText ?? 'no plot sheet'")}`);
  cap(`${tag}j-${f}-plot`);
  await evaluate("window.dispatchEvent(new KeyboardEvent('keydown', {key:'Escape'})); 1");
  await sleep(500);
  await command('ESC');
  try { await gripFlow(tag, f, bx, by, bw, bh); } catch (e) { log.push(`grips: ${e.message}`); }
}

// real touches through the WebView (pointerType touch), for the grips and the loupe
const touch = (type, x, y) => cdp('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y, id: 1 }] });
const grips = () => evaluate("(() => { const v = window.__owl2d; const r = document.querySelector('.cv-overlay').getBoundingClientRect(); return (v?.entGrips ?? []).map((g) => { const [x, y] = v.cam.toScreen(g.p.x, g.p.y); return { kind: g.kind, x: x + r.left, y: y + r.top }; }); })()");
async function gripFlow(tag, f, bx, by, bw, bh) {
  const x0 = bx + 30, y0 = by + 300;
  await command('PL');
  await tap(x0, y0); await tap(x0 + 100, y0); await tap(x0 + 100, y0 + 80);
  await evaluate("document.querySelector('.draw-bar [data-act=done]')?.click(); 1");
  await sleep(1500); await idle();
  await command('ESC');
  await tap(x0 + 50, y0);
  await waitFor('.vtx-panel', 15000);
  await sleep(600);
  cap(`${tag}k-${f}-grips`);
  await evaluate("document.querySelector('.dock-title')?.click(); 1");
  await sleep(500);
  let g = await grips();
  const v = g.filter((q) => q.kind === 'vertex').sort((a, b) => Math.hypot(a.x - (x0 + 100), a.y - y0) - Math.hypot(b.x - (x0 + 100), b.y - y0))[0];
  await touch('touchStart', v.x, v.y);
  for (let k = 1; k <= 8; k++) { await touch('touchMove', v.x + k * 5, v.y - k * 4); await sleep(40); }
  await sleep(400);
  cap(`${tag}l-${f}-grip-drag`);
  await touch('touchEnd');
  await sleep(1500); await idle();
  g = await grips();
  const w = g.filter((q) => q.kind === 'vertex').sort((a, b) => Math.hypot(a.x - (x0 + 100), a.y - (y0 + 80)) - Math.hypot(b.x - (x0 + 100), b.y - (y0 + 80)))[0];
  await tap(w.x, w.y);
  await sleep(600);
  await evaluate(`(() => { const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; for (const [k, val] of [['grip-len', '3000'], ['grip-ang', '270']]) { const i = document.querySelector('[data-act=' + k + ']'); if (i) { set.call(i, val); i.dispatchEvent(new Event('input', { bubbles: true })); } } return 1; })()`);
  await sleep(300);
  cap(`${tag}m-${f}-hot-grip`);
  log.push(`grips: ${g.length}, hot bar ${await evaluate("!!document.querySelector('[data-act=grip-bar]')")}`);
  await evaluate("document.querySelector('[data-act=grip-apply]')?.click(); 1");
  await sleep(1200); await idle();
  await command('ESC');
  // the loupe while drawing a line with a finger
  await command('L');
  const lx = bx + bw / 2, ly = by + bh / 2 - 40;
  await touch('touchStart', lx, ly);
  for (let k = 1; k <= 6; k++) { await touch('touchMove', lx + k * 6, ly - k * 3); await sleep(40); }
  await sleep(400);
  cap(`${tag}n-${f}-loupe`);
  await touch('touchEnd');
  await command('ESC');
  await sleep(500);
  // take-off of the whole drawing
  await command('QTO');
  await sleep(2500);
  cap(`${tag}o-${f}-takeoff`);
  await evaluate("window.dispatchEvent(new KeyboardEvent('keydown', {key:'Escape'})); 1");
  await sleep(500);
}

let n = 2;
const files = readdirSync(dir).sort((a, b) => Number(/\.ifc$/i.test(a)) - Number(/\.ifc$/i.test(b)) || a.localeCompare(b));
for (const f of files) {
  const tag = String(n++).padStart(2, '0');
  try {
    await evaluate("document.querySelector('.topbar .icon-btn')?.click(); 1");
    await sleep(800);
    const b64 = readFileSync(join(dir, f)).toString('base64');
    await evaluate(`(() => {
      const bin = atob(${JSON.stringify(b64)});
      const u8 = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
      const input = document.querySelector('input[type=file]');
      const dt = new DataTransfer();
      dt.items.add(new File([u8], ${JSON.stringify(f)}));
      input.files = dt.files;
      input.dispatchEvent(new Event('change', { bubbles: true }));
      return true;
    })()`);
    const ms = await waitFor('.viewer .topbar', 180000);
    log.push(`${f} opened in ${ms} ms: ${await evaluate("document.querySelector('.topbar .title small')?.innerText")}`);
    for (let k = 0; k < 120 && (await evaluate("!!document.querySelector('.load3d')")); k++) await sleep(500);
    await sleep(3000);
    cap(`${tag}-${f}`);
    if (/\.(dwg|dxf)$/i.test(f)) {
      await evaluate("document.querySelector('.toolbar [data-act=tb-display]').click(); 1");
      await sleep(1200);
      cap(`${tag}b-${f}-layers`);
      await evaluate("document.dispatchEvent(new KeyboardEvent('keydown', {key:'Escape'})); window.dispatchEvent(new KeyboardEvent('keydown', {key:'Escape'})); 1");
      await sleep(500);
      await evaluate("(() => { document.querySelector('.topbar [data-act=zoom]').click(); return 1; })()");
      await sleep(400);
      await evaluate("(() => { const z = document.querySelector('.zoom-list [data-z=in]'); z.click(); z.click(); return 1; })()");
      await evaluate("document.querySelector('.popover-wrap')?.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })); 1");
      await sleep(1500);
      cap(`${tag}c-${f}-zoom`);
      if (/pro-test/.test(f)) {
        await evaluate("document.querySelector('.space-chip').click(); 1");
        await sleep(600);
        await evaluate("(() => { const b = [...document.querySelectorAll('.space-list button')].find((x) => x.textContent.includes('A3')); b.click(); return 1; })()");
        await sleep(4000);
        log.push(`layout title: ${await evaluate("document.querySelector('.topbar .title b')?.innerText")}`);
        cap(`${tag}d-${f}-layout`);
        await evaluate("document.querySelector('.space-chip').click(); 1");
        await sleep(600);
        await evaluate("document.querySelector('.space-list button').click(); 1");
        await sleep(1500);
        await evaluate("(() => { document.querySelector('.topbar [data-act=more]').click(); return 1; })()");
        await sleep(700);
        await evaluate("(() => { const b = [...document.querySelectorAll('.menu button')].find((x) => x.textContent.includes('عرض سريع')); b.click(); return 1; })()");
        await sleep(1000);
        cap(`${tag}e-${f}-display`);
        await evaluate("document.querySelector('.popover-wrap')?.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })); 1");
        await sleep(600);
        await evaluate("document.querySelector('.topbar [data-act=more]').click(); 1");
        await sleep(800);
        await evaluate("(() => { const b = [...document.querySelectorAll('.menu button')].find((x) => x.textContent.includes('الإعدادات')); b.click(); return 1; })()");
        await sleep(1200);
        cap(`${tag}f-settings`);
        await evaluate("document.querySelector('.settings-head .icon-btn').click(); 1");
        await sleep(800);
        await editFlow(tag, f);
      }
    } else {
      await evaluate("document.querySelectorAll('.toolbar .tool-btn')[4].click(); 1");
      await sleep(1200);
      cap(`${tag}b-${f}-categories`);
      await evaluate("window.dispatchEvent(new KeyboardEvent('keydown', {key:'Escape'})); 1");
      await sleep(600);
      if (await evaluate("!!document.querySelector('.toolbar [data-act=schedules]')")) {
        await evaluate("document.querySelector('.toolbar [data-act=schedules]').click(); 1");
        await sleep(1800);
        cap(`${tag}b2-${f}-schedule`);
        await evaluate("window.dispatchEvent(new KeyboardEvent('keydown', {key:'Escape'})); 1");
        await sleep(600);
      }
      for (const m of ['realistic', 'edges']) {
        await evaluate("document.querySelectorAll('.toolbar .tool-btn')[1].click(); 1");
        await sleep(800);
        await evaluate(`document.querySelector('.modes3d [data-mode=${m}]').click(); 1`);
        await evaluate("window.dispatchEvent(new KeyboardEvent('keydown', {key:'Escape'})); 1");
        await sleep(3000);
        cap(`${tag}c-${f}-${m}`);
      }
      await evaluate("document.querySelector('.vc-top').click(); 1");
      await sleep(1500);
      cap(`${tag}d-${f}-top`);
      await evaluate("document.querySelector('.topbar [data-act=zoom]').click(); 1");
      await sleep(400);
      await evaluate("document.querySelector('.zoom-list [data-z=home]').click(); 1");
      await sleep(1200);
      if (/\.glb$/i.test(f)) {
        await evaluate("document.querySelectorAll('.toolbar .tool-btn')[1].click(); 1");
        await sleep(800);
        await evaluate("document.querySelector('.sheet [data-act=open-all]')?.click(); 1");
        await evaluate("window.dispatchEvent(new KeyboardEvent('keydown', {key:'Escape'})); 1");
        await sleep(1500);
        cap(`${tag}e-${f}-opened`);
        await evaluate("document.querySelector('.toolbar [data-act=walk]').click(); 1");
        // the emulator draws slowly: wait for the plan to be up before tapping
        await waitFor('[data-act=walk-here]', 20000).catch(() => {});
        await sleep(2500);
        cap(`${tag}e2-${f}-walk-pick`);
        await evaluate("document.querySelector('[data-act=walk-here]')?.click(); 1");
        await waitFor('.joystick', 20000).catch(() => {});
        await sleep(2500);
        cap(`${tag}f-${f}-walk`);
        await evaluate("document.querySelector('[data-act=exit-walk]')?.click(); 1");
        await sleep(1500);
        await evaluate("document.querySelector('.toolbar [data-act=plan]')?.click(); 1");
        await waitFor('[data-act=plan-bar]', 20000).catch(() => {});
        await sleep(4000);
        cap(`${tag}g-${f}-plan`);
        await evaluate("document.querySelector('[data-act=exit-plan]')?.click(); 1");
      }
      await sleep(1200);
    }
  } catch (e) {
    let alive = '';
    try { alive = sh('adb shell pidof com.owlcad.app').trim(); } catch {}
    log.push(`${f} FAILED: ${e.message} (app pid now: ${alive || 'none'})`);
    cap(`${tag}-${f}-fail`);
  }
}
// compare two revisions of the test sheet: a clean copy, then revision B through the compare button
try {
  await evaluate("document.querySelector('.topbar .icon-btn')?.click(); 1");
  await sleep(1200);
  const put = async (sel, name, file) => {
    const b64 = readFileSync(file).toString('base64');
    await evaluate(`(() => { const bin = atob(${JSON.stringify(b64)}); const u8 = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
      const input = document.querySelector(${JSON.stringify(sel)}); const dt = new DataTransfer(); dt.items.add(new File([u8], ${JSON.stringify(name)})); input.files = dt.files; input.dispatchEvent(new Event('change', { bubbles: true })); return 1; })()`);
  };
  await put('input[type=file]', 'OWLCAD test sheet rev A.dxf', 'tests/fixtures/OWLCAD-pro-test.dxf');
  await waitFor('.viewer .topbar', 120000);
  await sleep(3500);
  await put('input[data-kind=compare]', 'OWLCAD test sheet rev B.dxf', 'tests/fixtures/OWLCAD-pro-test-rev2.dxf');
  await waitFor('[data-act=compare-chip]', 60000);
  await sleep(3000);
  log.push(`compare: ${await evaluate("document.querySelector('[data-act=compare-chip]')?.innerText.replace(/\\s+/g, ' ')")}`);
  cap('91-compare');
  await evaluate("document.querySelector('[data-act=compare-zoom]')?.click(); 1");
  await sleep(3000);
  cap('92-compare-zoom');
} catch (e) { log.push(`compare: ${e.message}`); }
await evaluate("document.querySelector('.topbar .icon-btn')?.click(); 1").catch(() => {});
await sleep(1500);
cap('90-home-recent');
done();
ws.close();
process.exit(log.some((l) => l.includes('FAILED')) ? 1 : 0);
