// Update test: installs the previous version, uses it like a person would
// (settings, a drawing in Recent, an edit saved on that drawing), then installs
// the new APK over it and checks that everything is still there.
// Both debug APKs are signed with the same CI debug key, like two real releases share one key.
import { execSync, spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join, basename } from 'node:path';

const [oldApk, newApk, drawing, out, schedule] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const sh = (c) => execSync(c, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const cap = (name) => { const r = spawnSync('adb', ['exec-out', 'screencap', '-p'], { maxBuffer: 64 << 20 }); writeFileSync(join(out, `${name}.png`), r.stdout); };
const log = [];
const result = {};
const fail = (m) => { log.push(`FAILED ${m}`); };

async function connect() {
  let pid = '';
  for (let k = 0; k < 30 && !pid; k++) { try { pid = sh('adb shell pidof com.owlcad.app').trim(); } catch { await sleep(500); } }
  sh(`adb forward --remove-all`);
  sh(`adb forward tcp:9223 localabstract:webview_devtools_remote_${pid}`);
  let targets = [];
  for (let k = 0; k < 30 && !targets.length; k++) { try { targets = await (await fetch('http://127.0.0.1:9223/json')).json(); } catch { await sleep(500); } }
  const target = targets.find((t) => t.type === 'page') ?? targets[0];
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
  let seq = 0; const waiting = new Map();
  ws.onmessage = (ev) => { const m = JSON.parse(ev.data); if (m.id && waiting.has(m.id)) { waiting.get(m.id)(m); waiting.delete(m.id); } };
  const cdp = (method, params = {}) => new Promise((r, j) => { const id = ++seq; const t = setTimeout(() => { waiting.delete(id); j(new Error(`timeout ${method}`)); }, 60000); waiting.set(id, (m) => { clearTimeout(t); r(m); }); ws.send(JSON.stringify({ id, method, params })); });
  const evaluate = async (expression) => { const r = await cdp('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }); if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description ?? 'eval failed'); return r.result?.result?.value; };
  await cdp('Runtime.enable');
  const waitFor = async (sel, ms) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await evaluate(`!!document.querySelector(${JSON.stringify(sel)})`)) return true; await sleep(300); } return false; };
  return { ws, evaluate, waitFor, cdp };
}
const openFile = async (c, path) => {
  const b64 = readFileSync(path).toString('base64');
  await c.evaluate(`(() => { const bin = atob(${JSON.stringify(b64)}); const u8 = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
    const input = document.querySelector('.home input[type=file]') || document.querySelector('input[type=file]'); const dt = new DataTransfer(); dt.items.add(new File([u8], ${JSON.stringify(basename(path))})); input.files = dt.files; input.dispatchEvent(new Event('change', { bubbles: true })); return 1; })()`);
  const ok = await c.waitFor('.viewer .topbar', 120000);
  await sleep(4000);
  return ok;
};
const launch = async () => { sh('adb shell am start -W -n com.owlcad.app/.MainActivity'); };
const readStore = (ev) => ev(`(async () => {
  const s = JSON.parse(localStorage.getItem('owlcad.settings') || 'null');
  const db = await new Promise((r, j) => { const q = indexedDB.open('owlcad'); q.onsuccess = () => r(q.result); q.onerror = () => j(q.error); });
  const get = (store, fn) => new Promise((r) => { const t = db.transaction(store, 'readonly'); const q = fn(t.objectStore(store)); q.onsuccess = () => r(q.result); q.onerror = () => r(null); });
  const recent = await get('recent', (o) => o.getAll());
  const keys = await get('notes', (o) => o.getAllKeys());
  const notes = await Promise.all(keys.map((k) => get('notes', (o) => o.get(k))));
  return { uiTheme: s?.uiTheme, accent: s?.accent, seen: s?.seenVersion, marker: s?.__updateTest, recent: recent.map((x) => x.name), edits: notes.map((n) => (n?.edits ?? []).length), measures: notes.map((n) => (n?.measurements ?? []).length) };
})()`);

try { sh('adb uninstall com.owlcad.app'); } catch {}
// ---------- the previous version
sh(`adb install ${oldApk}`);
await launch(); await sleep(9000);
let c = await connect();
log.push(`old version ${await c.evaluate("document.querySelector('.ver-chip')?.innerText ?? '?'")}`);
await c.evaluate("document.querySelector('[data-act=news-ok]')?.click(); 1"); await sleep(600);
// open the drawing (it goes into Recent)
const b64 = readFileSync(drawing).toString('base64');
await c.evaluate(`(() => { const bin = atob(${JSON.stringify(b64)}); const u8 = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
  const input = document.querySelector('.home input[type=file]') || document.querySelector('input[type=file]'); const dt = new DataTransfer(); dt.items.add(new File([u8], ${JSON.stringify(basename(drawing))})); input.files = dt.files; input.dispatchEvent(new Event('change', { bubbles: true })); return 1; })()`);
if (!(await c.waitFor('.viewer .topbar', 120000))) fail('old version did not open the drawing');
await sleep(3500);
// an edit on the drawing: erase everything on one layer through the command line, the way a person types it
const typeCmd = async (cmd) => {
  await c.evaluate("(() => { const b = document.querySelector('.topbar [data-act=cmd]'); if (!document.querySelector('.cmdline input')) b?.click(); return 1; })()"); await sleep(800);
  await c.evaluate(`(() => { const i = document.querySelector('.cmdline input'); if (!i) return 0; const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; set.call(i, ${JSON.stringify(cmd)}); i.dispatchEvent(new Event('input', { bubbles: true })); return new Promise((r) => setTimeout(() => { i.form.requestSubmit(); r(1); }, 150)); })()`);
  await sleep(1200);
};
const r0 = await c.evaluate("(() => { const b = document.querySelector('.cv-overlay').getBoundingClientRect(); return [b.x, b.y, b.width, b.height]; })()");
const tapAt = async (x, y) => { await c.cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y }); await c.cdp('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 }); await c.cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 }); await sleep(250); };
await typeCmd('L');
await tapAt(r0[0] + 40, r0[1] + 160); await sleep(300); await tapAt(r0[0] + 200, r0[1] + 160); await sleep(300);
await c.evaluate("document.querySelector('.draw-bar [data-act=done]')?.click(); 1"); await sleep(800);
await typeCmd('ESC');
await sleep(1500);
cap('u1-old-version-edited');
await c.evaluate("document.querySelector('.topbar .icon-btn')?.click(); 1"); await sleep(2000);
// a setting changed through the settings page, the way a person does it
await c.evaluate("document.querySelector('.head-actions .icon-btn')?.click(); 1"); await sleep(1200);
const themed = await c.evaluate("(() => { const b = [...document.querySelectorAll('.settings-page .segmented button')].find((x) => /^(Midnight|ليلي)$/.test(x.innerText.trim())); b?.click(); return !!b; })()");
log.push(`theme switched in old version: ${themed}`);
await sleep(800);
cap('u2a-old-version-settings');
await c.evaluate("(() => { const b = document.querySelector('.settings-head button'); b?.click(); return 1; })()"); await sleep(1200);
// the same Arabic schedule in the old version, for the before / after pictures
if (schedule) {
  if (await openFile(c, schedule)) cap('u0-old-version-schedule'); else log.push('old version did not open the schedule');
  await c.evaluate("document.querySelector('.topbar .icon-btn')?.click(); 1"); await sleep(2000);
}
result.before = await readStore(c.evaluate);
log.push(`before ${JSON.stringify(result.before)}`);
cap('u2-old-version-home');
c.ws.close();

// ---------- install the new version over it
try { sh(`adb install -r ${newApk}`); } catch (e) { fail(`install over the old version: ${String(e.stderr || e.message).trim()}`); writeFileSync(join(out, 'update.json'), JSON.stringify({ result, log }, null, 2)); try { sh('adb uninstall com.owlcad.app'); } catch {} process.exit(1); }
await launch(); await sleep(1600);
cap('u3-new-version-launch');
await sleep(7000);
c = await connect();
cap('u4-new-version-first-open');
result.after = await readStore(c.evaluate);
log.push(`after ${JSON.stringify(result.after)}`);
result.version = await c.evaluate("document.querySelector('.ver-chip')?.innerText ?? '?'");
result.whatsNew = await c.evaluate("!!document.querySelector('[data-act=news-ok]')");
const b = result.before, a = result.after;
if (a.uiTheme !== 'midnight') fail(`setting lost: uiTheme ${a.uiTheme}`);
if (a.accent !== '#DADDE1' && b.accent === '#FFD166') fail(`old default accent not moved to steel: ${a.accent}`);
if (!b.recent.every((n) => a.recent.includes(n))) fail('recent files lost');
if (a.edits.reduce((x, y) => x + y, 0) < b.edits.reduce((x, y) => x + y, 0)) fail('saved edits lost');
if (!(b.edits.reduce((x, y) => x + y, 0) > 0)) fail('no edit was saved in the old version, so the edit check proves nothing');
if (!result.whatsNew) fail("What's new did not open after the update");
await c.evaluate("document.querySelector('[data-act=news-ok]')?.click(); 1"); await sleep(800);
cap('u5-new-version-home');
// reopen the drawing from Recent: the edit must be on it
await c.evaluate("document.querySelector('.recent-card')?.click(); 1");
const opened = await c.waitFor('.viewer .topbar', 120000);
await sleep(3500);
result.reopened = opened;
result.editsOnScreen = opened ? await c.evaluate("window.__owl2d?.scene?.ents?.length ?? null") : null;
cap('u6-new-version-reopened');
if (schedule) {
  await c.evaluate("document.querySelector('.topbar .icon-btn')?.click(); 1"); await sleep(2000);
  if (await openFile(c, schedule)) {
    cap('u7-new-version-schedule');
    result.schedule = await c.evaluate("(() => { const t = window.__owl2d?.scene?.texts ?? []; return { texts: t.length, shx: t.filter((x) => x.shx).length, sample: t.slice(0, 3).map((x) => x.lines[0]) }; })()");
    log.push(`schedule ${JSON.stringify(result.schedule)}`);
    if (!(result.schedule?.shx > 10)) fail('Arabic schedule not drawn with its SHX font on the phone');
  } else fail('new version did not open the schedule');
}
c.ws.close();
writeFileSync(join(out, 'update.json'), JSON.stringify({ result, log }, null, 2));
console.log(log.join('\n'));
// leave the emulator clean for the main device test
try { sh('adb uninstall com.owlcad.app'); } catch {}
process.exit(log.some((l) => l.startsWith('FAILED')) ? 1 : 0);
