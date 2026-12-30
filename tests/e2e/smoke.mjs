// End-to-end smoke test in a real Chrome (mobile viewport, touch).
// Usage: node tests/e2e/smoke.mjs <baseUrl> <samplesDir> <outDir>
import { chromium } from 'playwright';
import { readdirSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const [base = 'http://localhost:4173/', dir = 'samples', out = 'e2e-out'] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const report = { files: [], errors: [] };

const browser = await chromium.launch({
  channel: process.env.E2E_CHANNEL || 'chrome',
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
});
const ctx = await browser.newContext({ acceptDownloads: true, viewport: { width: 412, height: 892 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: 'ar-EG' });
const page = await ctx.newPage();
page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') report.errors.push(`[${m.type()}] ${m.text()}`); });
page.on('pageerror', (e) => report.errors.push(`[pageerror] ${e.message}`));

const shot = async (name) => { await page.screenshot({ path: join(out, `${name}.png`) }); };
const wait = (ms) => page.waitForTimeout(ms);

await page.goto(base);
await wait(800);
await shot('00-home');

const files = readdirSync(dir).filter((f) => /\.(dwg|dxf|dgn|rvt|ifc|glb)$/i.test(f)).sort();
let i = 0;
for (const f of files) {
  i++;
  const tag = `${String(i).padStart(2, '0')}-${f.replace(/[^a-z0-9.]+/gi, '_')}`;
  const rec = { file: f, ok: false, ms: 0, note: '' };
  const t0 = Date.now();
  try {
    await page.goto(base);
    await page.setInputFiles('input[type=file]', join(dir, f));
    await page.waitForSelector('.viewer .topbar', { timeout: 120000 });
    await page.waitForSelector('.load3d', { state: 'detached', timeout: 120000 });
    rec.ms = Date.now() - t0;
    await wait(1500);
    await shot(`${tag}-a-view`);
    rec.title = await page.locator('.topbar .title small').innerText();
    if (!/\.(rvt|ifc|glb)$/i.test(f)) {
      // layers sheet
      await page.locator('.topbar [data-act=layers]').click();
      await wait(400);
      await shot(`${tag}-b-layers`);
      await page.keyboard.press('Escape');
      await wait(200);
      // measure distance with two drags (touch aims above the finger, mouse does not)
      await page.locator('.toolbar .tool-btn').nth(4).click();
      await page.locator('.pop-tile').first().click();
      const box = await page.locator('.cv-overlay').boundingBox();
      const cx = box.x + box.width / 2, cy = box.y + box.height / 2;
      await page.mouse.move(cx - 100, cy); await page.mouse.down(); await page.mouse.up();
      await page.mouse.move(cx + 90, cy + 60); await page.mouse.down(); await page.mouse.up();
      await wait(300);
      await shot(`${tag}-c-measure`);
      rec.measure = await page.locator('.result-card b').innerText().catch(() => '');
      // commands: theme light then zoom window back to extents
      await page.evaluate(() => { if (!document.querySelector('.cmdline input')) document.querySelector('.topbar [data-act=cmd]')?.click(); });
      await page.locator('.cmdline input').fill('THEME LIGHT');
      await page.keyboard.press('Enter');
      await page.evaluate(() => { if (!document.querySelector('.cmdline input')) document.querySelector('.topbar [data-act=cmd]')?.click(); });
      await page.locator('.cmdline input').fill('ZE');
      await page.keyboard.press('Enter');
      await wait(500);
      await shot(`${tag}-d-light`);
      await page.evaluate(() => { if (!document.querySelector('.cmdline input')) document.querySelector('.topbar [data-act=cmd]')?.click(); });
      await page.locator('.cmdline input').fill('THEME DARK');
      await page.keyboard.press('Enter');
      // pinch-free zoom with the + button, then tap to select
      await page.locator('.topbar [data-act=zoom]').click();
      await shot(`${tag}-d2-zoom-menu`);
      await page.locator('.zoom-list [data-z=in]').click();
      await page.locator('.zoom-list [data-z=in]').click();
      await page.evaluate(() => document.querySelector('.popover-wrap')?.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })));
      await page.mouse.click(cx, cy);
      await wait(700);
      await shot(`${tag}-e-select`);
    } else {
      await page.locator('.toolbar .tool-btn').nth(4).click();
      await wait(400);
      await shot(`${tag}-b-categories`);
      await page.keyboard.press('Escape');
      // schedules (Revit-style) from the model's parameters
      const sb = page.locator('.toolbar [data-act=schedules]');
      if (await sb.count()) {
        await sb.click();
        await page.waitForSelector('.sched-table', { timeout: 10000 }).catch(() => {});
        await wait(400);
        await shot(`${tag}-b2-schedule`);
        rec.schedule = await page.locator('.sched-table tbody tr').count();
        if (await page.locator('[data-act=sched-xlsx]').count()) {
          const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 15000 }), page.locator('[data-act=sched-xlsx]').click()]).catch(() => [null]);
          rec.schedXlsx = dl ? dl.suggestedFilename() : 'no download';
        }
        await page.keyboard.press('Escape');
        await wait(300);
      }
      const box = await page.locator('canvas').first().boundingBox();
      await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
      await wait(600);
      await shot(`${tag}-c-pick`);
      rec.bim = {};
      // isolate the picked element, then show everything again
      if (await page.locator('.selbar').count()) {
        await page.locator('.selbar .sel-act').nth(2).click();
        await wait(900);
        await page.keyboard.press('Escape');
        await wait(200);
        await shot(`${tag}-d-isolate`);
        await page.locator('.float-chips .show-all').first().click();
        await wait(300);
        rec.bim.isolate = true;
      } else {
        await page.keyboard.press('Escape');
      }
      // every display mode
      for (const m of ['realistic', 'shaded', 'xray', 'wire', 'edges']) {
        await page.locator('.toolbar .tool-btn').nth(1).click();
        await page.locator(`.modes3d [data-mode=${m}]`).click();
        await wait(200);
        await page.locator('.sheet-head .icon-btn').first().click().catch(() => {});
        await wait(m === 'realistic' ? 1400 : 700);
        await shot(`${tag}-e-mode-${m}`);
        if (m === 'realistic') {
          rec.bim.diag = await page.evaluate(() => {
            const v = window.__owl3d; if (!v) return null;
            let cast = 0, recv = 0, meshes = 0;
            v.root.traverse((o) => { if (o.isMesh) { meshes++; if (o.castShadow) cast++; if (o.receiveShadow) recv++; } });
            const sc = v.sun.shadow.camera; const f = (a) => a.map((x) => +(+x).toFixed(2));
            return { sm: v.renderer.shadowMap.enabled, sun: v.sun.castShadow, meshes, cast, recv, sunPos: f(v.sun.position.toArray()), tgt: f(v.sun.target.position.toArray()), cam: f([sc.left, sc.right, sc.top, sc.bottom, sc.near, sc.far]), box: f([...v.box.min.toArray(), ...v.box.max.toArray()]), ground: !!v.ground?.visible, mode: v.opts.mode, ao: !!v.gtao, shadowMap: !!v.sun.shadow.map, gl: v.renderer.getContext().getParameter(v.renderer.getContext().VERSION) };
          });
          await page.evaluate(() => window.__owl3d?.setAO(false));
          await wait(900);
          await shot(`${tag}-e-mode-realistic-noao`);
          await page.evaluate(() => window.__owl3d?.setAO(true));
          await wait(600);
        }
      }
      // white model on a dark background, then back to file materials on the sky
      await page.locator('.toolbar .tool-btn').nth(1).click();
      await page.locator('.sheet .segmented').nth(0).locator('button').nth(1).click();
      await page.locator('.sheet .segmented').nth(1).locator('button').nth(2).click();
      await wait(300);
      await shot(`${tag}-f-display-sheet`);
      await page.keyboard.press('Escape');
      await wait(500);
      await shot(`${tag}-g-clay-dark`);
      await page.locator('.toolbar .tool-btn').nth(1).click();
      await page.locator('.sheet .segmented').nth(0).locator('button').nth(0).click();
      await page.locator('.sheet .segmented').nth(1).locator('button').nth(0).click();
      await page.keyboard.press('Escape');
      // view cube: top, then the home button
      await page.locator('.vc-top').dispatchEvent('click');
      await wait(900);
      await shot(`${tag}-h-cube-top`);
      const z3 = async (k) => { await page.locator('.topbar [data-act=zoom]').click(); await page.locator(`.zoom-list [data-z=${k}]`).click(); await page.evaluate(() => document.querySelector('.popover-wrap')?.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))); };
      await z3('home');
      await wait(900);
      // window zoom by dragging a rectangle
      await page.locator('.topbar [data-act=zoom]').click(); await page.locator('.zoom-list [data-z=win]').click();
      const cx = box.x + box.width / 2, cy = box.y + box.height / 2;
      await page.mouse.move(cx - 60, cy - 50); await page.mouse.down();
      await page.mouse.move(cx + 20, cy + 10, { steps: 5 }); await page.mouse.move(cx + 60, cy + 50, { steps: 5 }); await page.mouse.up();
      await wait(900);
      await shot(`${tag}-i-window-zoom`);
      rec.bim.windowOff = !(await page.locator('.hintbar').count());
      // fit all and ground toggle
      await z3('ext');
      await page.locator('.topbar [data-act=zoom]').click(); await page.locator('.zoom-list [data-z=ground]').click(); await page.evaluate(() => document.querySelector('.popover-wrap')?.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })));
      await wait(900);
      await shot(`${tag}-j-fit-noground`);
      await page.locator('.topbar [data-act=zoom]').click(); await page.locator('.zoom-list [data-z=ground]').click(); await page.evaluate(() => document.querySelector('.popover-wrap')?.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })));
      // doors and windows open (the sample's door is one slab, the window one pane)
      await page.locator('.toolbar .tool-btn').nth(1).click();
      rec.bim.operable = await page.locator('.sheet [data-act=open-all]').count();
      if (rec.bim.operable) { await page.locator('.sheet [data-act=open-all]').click(); await wait(900); }
      await wait(300);
      await page.locator('.sheet-head .icon-btn').first().click();
      await page.locator('.sheet-wrap').waitFor({ state: 'detached', timeout: 5000 }).catch(() => {});
      await wait(400);
      await shot(`${tag}-k-opened`);
      // walk inside
      await page.locator('.toolbar [data-act=walk]').click();
      await wait(900);
      rec.bim.pick = await page.locator('[data-act=walk-pick]').count();
      await shot(`${tag}-l0-walk-pick`);
      if (rec.bim.pick) { await page.locator('[data-act=walk-here]').click(); }
      await wait(1000);
      await shot(`${tag}-l-walk`);
      rec.bim.walk = await page.locator('.joystick').count();
      await page.locator('[data-act=exit-walk]').click();
      await wait(600);
      // the level plan cut from the model
      await page.locator('.toolbar [data-act=plan]').click();
      await page.waitForSelector('[data-act=plan-bar]', { timeout: 10000 });
      await wait(1500);
      await shot(`${tag}-m-plan`);
      rec.bim.plan = await page.evaluate(() => !!window.__owl3d?.planLines);
      await page.locator('[data-act=plan-cut]').nth(2).click();
      await wait(1200);
      await shot(`${tag}-m2-plan-cut`);
      await page.locator('[data-act=exit-plan]').click();
      await wait(800);
      rec.bim.settings = await page.evaluate(() => { try { const s = JSON.parse(localStorage.getItem('owlcad.settings') || 'null'); return s && { bimMode: s.bimMode, bimColors: s.bimColors, bimBg: s.bimBg, bimGrid: s.bimGrid }; } catch { return null; } });
    }
    rec.ok = true;
  } catch (e) {
    rec.note = String(e.message ?? e).slice(0, 400);
    await shot(`${tag}-z-fail`).catch(() => {});
  }
  report.files.push(rec);
}
// home with recents and the about sheet
await page.goto(base);
await wait(600);
await shot('90-home-recent');
await page.locator('.head-actions .icon-btn').nth(1).click();
await wait(300);
await shot('91-about');
await page.keyboard.press('Escape');
await page.locator('.head-actions .chip').click();
await wait(300);
await shot('92-home-en');

writeFileSync(join(out, 'report.json'), JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));
await browser.close();
