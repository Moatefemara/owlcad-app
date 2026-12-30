// Mobile Chrome test of the 2.1–2.3 features on the pro fixture.
// Usage: node tests/e2e/pro.mjs <baseUrl> <fixturesDir> <outDir>
import { readFileSync, copyFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { chromium } from 'playwright';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const [base = 'http://localhost:4173/', dir = 'tests/fixtures', out = 'e2e-out/pro'] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const report = { steps: [], errors: [] };

const browser = await chromium.launch({
  channel: process.env.E2E_CHANNEL || 'chrome',
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
});
const ctx = await browser.newContext({ acceptDownloads: true, viewport: { width: 412, height: 892 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: 'ar-EG' });
const page = await ctx.newPage();
page.on('console', (m) => { if (m.type() === 'error') report.errors.push(`[${m.type()}] ${m.text()}`); });
page.on('pageerror', (e) => report.errors.push(`[pageerror] ${e.message}`));
const shot = (n) => page.screenshot({ path: join(out, `${n}.png`) });
const wait = (ms) => page.waitForTimeout(ms);
const step = async (name, fn) => {
  const r = { name, ok: false, note: '' };
  try { const v = await fn(); r.ok = true; if (v !== undefined) r.note = String(v); }
  catch (e) { r.note = String(e?.message ?? e).slice(0, 300); await shot(`zz-${name}`).catch(() => {}); }
  report.steps.push(r);
  console.log(r.ok ? 'ok  ' : 'FAIL', name, r.note);
};
const cmd = async (c) => {
  // close an open menu first; a plain Escape would also clear the selection, as in AutoCAD
  if (await page.locator('.popover-wrap, .sheet').count()) await page.keyboard.press('Escape').catch(() => {});
  await page.evaluate(() => { if (!document.querySelector('.cmdline input')) document.querySelector('.topbar [data-act=cmd]')?.click(); });
  await page.locator('.cmdline input').fill(c);
  await page.keyboard.press('Enter');
  await wait(350);
};
let rec_xlsx = '';
const canvasBox = async () => page.locator('.cv-overlay').boundingBox();

await page.goto(base);
await wait(700);

await step('open-pro-fixture', async () => {
  await page.setInputFiles('.home input[type=file]', join(dir, 'OWLCAD-pro-test.dxf'));
  await page.waitForSelector('.viewer .topbar', { timeout: 60000 });
  await wait(2500);
  await shot('01-lineweights-linetypes');
  return await page.locator('.topbar .title small').innerText();
});

await step('lineweights-off', async () => {
  await cmd('LWT OFF');
  await wait(300);
  await shot('02-lwt-off');
  await cmd('LWT ON');
});

await step('display-popover', async () => {
  await page.locator('.topbar .icon-btn').last().click();
  await page.locator('.menu button', { hasText: 'عرض سريع' }).click();
  await wait(300);
  await shot('03-display-popover');
  await page.locator('.popover .segmented').nth(1).locator('button').nth(1).click(); // by layer colours
  await wait(300);
  await shot('04-color-by-layer');
  await page.locator('.popover .segmented').nth(1).locator('button').nth(0).click();
  await page.locator('.popover-wrap').click({ position: { x: 5, y: 5 } });
});

await step('layout', async () => {
  await page.locator('.space-chip').click();
  await page.locator('.space-list button', { hasText: 'A3 Sheet' }).click();
  await page.waitForFunction(() => document.querySelector('.topbar .title b')?.textContent?.includes('A3 Sheet'), null, { timeout: 30000 });
  await wait(800);
  await shot('05-layout-a3');
  await page.locator('.space-chip').click();
  await page.locator('.space-list button').first().click();
  await wait(400);
});

await step('attach-xref-and-image', async () => {
  await cmd('XREF');
  await wait(300);
  await shot('06-refs-sheet');
  await page.locator('.refs li', { hasText: 'GRID-XREF' }).locator('button').click();
  await page.setInputFiles('input[data-kind=xref]', join(dir, 'grid.dxf'));
  await page.waitForFunction(() => [...document.querySelectorAll('.refs em.ok')].length >= 1, null, { timeout: 30000 });
  await page.locator('.refs li', { hasText: 'site-photo.png' }).locator('button').click();
  await page.setInputFiles('input[data-kind=img]', join(dir, 'site-photo.png'));
  await page.waitForFunction(() => [...document.querySelectorAll('.refs em.ok')].length >= 2, null, { timeout: 30000 });
  await shot('07-refs-attached');
  await page.keyboard.press('Escape');
  await cmd('ZE');
  await wait(500);
  await shot('08-with-xref-image');
});

await step('dimensions', async () => {
  await cmd('DLI');
  const b = await canvasBox();
  const cx = b.x + b.width / 2, cy = b.y + b.height / 2;
  await page.mouse.click(cx - 120, cy + 40);
  await page.mouse.click(cx + 60, cy + 40);
  await page.mouse.click(cx - 20, cy + 110);
  await cmd('DAL');
  await page.mouse.click(cx - 120, cy - 120);
  await page.mouse.click(cx + 40, cy - 40);
  await page.mouse.click(cx - 60, cy - 160);
  await cmd('DAN');
  await page.mouse.click(cx + 120, cy - 60);
  await page.mouse.click(cx + 60, cy + 20);
  await page.mouse.click(cx + 140, cy + 60);
  await page.keyboard.press('Escape');
  await wait(300);
  await shot('09-dimensions');
  return await page.evaluate(() => document.querySelectorAll('.result-card b').length);
});

await step('dimstyle-sheet', async () => {
  await cmd('DIMSTYLE');
  await page.waitForSelector('.ds-grid', { timeout: 5000 });
  await shot('09b-dimstyle');
  const v = await page.locator('.ds-grid input').first().inputValue();
  await page.keyboard.press('Escape');
  return `DIMTXT ${v}`;
});

await step('measure-chain-and-results', async () => {
  await cmd('CHAIN');
  const b = await canvasBox();
  const cx = b.x + b.width / 2, cy = b.y + b.height / 2;
  await page.mouse.click(cx - 150, cy + 200);
  await page.mouse.click(cx - 50, cy + 170);
  await page.mouse.click(cx + 50, cy + 220);
  await page.locator('.hintbar .chip.on', { hasText: /تم/ }).click();
  await wait(200);
  const v = await page.locator('.result-card b').innerText();
  await page.locator('.result-card').click();
  await wait(300);
  await shot('10-results');
  await page.keyboard.press('Escape');
  await cmd('ESC');
  return v;
});

await step('window-select', async () => {
  await cmd('SEL');
  const b = await canvasBox();
  // right → left: crossing
  await page.mouse.move(b.x + b.width * 0.85, b.y + b.height * 0.25);
  await page.mouse.down();
  await page.mouse.move(b.x + b.width * 0.15, b.y + b.height * 0.75, { steps: 8 });
  await page.mouse.up();
  await page.waitForSelector('.selbar', { timeout: 10000 });
  await wait(300);
  await shot('11-selection');
  const n = await page.locator('.sel-count b').innerText();
  const dock = await page.locator('.props-dock').count();
  await page.locator('.selbar .sel-act').nth(6).click(); // isolate
  await wait(300);
  await shot('12-isolate');
  await page.locator('.selbar .sel-act').nth(6).click();
  return `${n} objects, dock ${dock}`;
});

await step('props-dock-toggle-and-change-colour', async () => {
  await page.locator('.selbar .sel-act').nth(0).click(); // hide the panel
  await wait(200);
  const hidden = await page.locator('.props-dock').count();
  await page.locator('.selbar .sel-act').nth(0).click(); // show it again
  await page.waitForSelector('.props-dock .swatches.aci');
  await page.locator('.props-dock .swatches.aci .swatch').nth(1).click(); // ACI 1 red
  await page.waitForFunction(() => !document.querySelector('.busy'), null, { timeout: 30000 });
  await wait(400);
  await shot('12b-colour-red');
  return `hidden ${hidden}`;
});

await step('move-with-snap-and-undo', async () => {
  const b = await canvasBox();
  const before = await page.locator('.sel-count b').innerText();
  await cmd('M');
  await wait(200);
  await shot('12c-move-start');
  await page.mouse.click(b.x + b.width * 0.5, b.y + b.height * 0.5);
  await page.mouse.move(b.x + b.width * 0.6, b.y + b.height * 0.4, { steps: 4 });
  await wait(150);
  await shot('12d-move-preview');
  await page.mouse.click(b.x + b.width * 0.62, b.y + b.height * 0.38);
  await page.waitForFunction(() => !document.querySelector('.busy'), null, { timeout: 30000 });
  await wait(400);
  await shot('12e-moved');
  const after = await page.locator('.sel-count b').innerText().catch(() => '0');
  await cmd('OOPS');
  await page.waitForFunction(() => !document.querySelector('.busy'), null, { timeout: 30000 });
  await wait(300);
  await shot('12f-undo-move');
  return `${before} -> ${after}`;
});

await step('lasso-select-and-erase', async () => {
  await cmd('LASSO');
  const b = await canvasBox();
  const cx = b.x + b.width / 2, cy = b.y + b.height / 2;
  await page.mouse.move(cx - 120, cy - 100);
  await page.mouse.down();
  for (const [dx, dy] of [[120, -110], [130, 0], [100, 110], [-110, 120], [-130, 0], [-120, -100]]) await page.mouse.move(cx + dx, cy + dy, { steps: 4 });
  await wait(100);
  await shot('12g-lasso');
  await page.mouse.up();
  await page.waitForSelector('.selbar', { timeout: 10000 });
  const n = await page.locator('.sel-count b').innerText();
  await cmd('E');
  await page.waitForFunction(() => !document.querySelector('.busy'), null, { timeout: 30000 });
  await wait(400);
  await shot('12h-erased');
  await cmd('OOPS');
  await page.waitForFunction(() => !document.querySelector('.busy'), null, { timeout: 30000 });
  return n;
});

await step('select-all-and-tools-menu', async () => {
  await cmd('ALL');
  await page.waitForSelector('.selbar', { timeout: 10000 });
  const n = await page.locator('.sel-count b').innerText();
  await page.locator('.selbar .sel-act').nth(9).click(); // selection tools
  await wait(250);
  await shot('12i-selection-tools');
  await page.keyboard.press('Escape');
  await page.locator('.selbar .sel-x').click();
  return n;
});

await step('hold-and-drag-window', async () => {
  const b = await canvasBox();
  await cmd('ESC');
  await page.mouse.move(b.x + b.width * 0.2, b.y + b.height * 0.3);
  await page.mouse.down();
  await wait(450);
  await page.mouse.move(b.x + b.width * 0.7, b.y + b.height * 0.7, { steps: 8 });
  await shot('12j-hold-window');
  await page.mouse.up();
  await wait(300);
  const n = await page.locator('.sel-count b').innerText().catch(() => 'none');
  await page.locator('.selbar .sel-x').click().catch(() => {});
  return n;
});

await step('quick-select', async () => {
  await cmd('QS');
  await page.waitForSelector('.qs', { timeout: 20000 });
  await page.locator('.qs label.field', { hasText: 'القيمة' }).locator('select').selectOption('AXIS');
  await wait(150);
  await shot('13a-qselect-dialog');
  await page.locator('.qs > .btn').click();
  await page.waitForSelector('.selbar', { timeout: 10000 });
  await shot('13-qselect-axis');
  const n = await page.locator('.sel-count b').innerText();
  await page.locator('.selbar .sel-x').click();
  return n;
});


const idle = () => page.waitForFunction(() => !document.querySelector('.busy'), null, { timeout: 60000 });

await step('dims-select-move-delete', async () => {
  // the linear dimension from the first step: tap it, then the dock shows with its own controls
  // a fresh linear dimension in an empty spot (no snaps), then tap it
  await cmd('OSNAP OFF');
  await cmd('DLI');
  const b = await canvasBox();
  const cx = b.x + b.width / 2, cy = b.y + b.height - 330;
  await page.mouse.click(cx - 120, cy);
  await page.mouse.click(cx + 80, cy);
  await page.mouse.click(cx, cy + 40);
  await cmd('ESC');
  await cmd('OSNAP ON');
  await page.mouse.click(cx - 30, cy + 40);
  await page.waitForSelector('.dim-value', { timeout: 8000 });
  await wait(200);
  await shot('09c-dim-selected-grips');
  // drag the text grip somewhere else
  const before = await page.locator('.dim-value').innerText();
  await page.mouse.move(cx - 20, cy + 40);
  await page.mouse.down();
  await page.mouse.move(cx + 40, cy + 80, { steps: 6 });
  await page.mouse.up();
  await wait(200);
  await shot('09d-dim-text-moved');
  const styles = await page.locator('.dim-dock select, .props-dock select').count();
  await page.locator('.chip.danger').last().click();
  await wait(200);
  await shot('09e-dim-deleted');
  return `${before}, style picker ${styles}`;
});

await step('measure-to-dimension', async () => {
  await cmd('DI');
  const b = await canvasBox();
  const cx = b.x + b.width / 2, cy = b.y + b.height / 2;
  await page.mouse.click(cx - 140, cy - 220);
  await page.mouse.click(cx + 100, cy - 220);
  await cmd('ESC');
  await page.mouse.click(cx - 20, cy - 220);
  await page.waitForSelector('.dim-value', { timeout: 8000 });
  await shot('09f-measure-selected');
  await page.locator('.btn', { hasText: 'حوّل لبُعد' }).click();
  await wait(300);
  await shot('09g-measure-now-dimension');
  return await page.locator('.dim-value').innerText();
});

await step('file-dimstyles', async () => {
  await cmd('DIMSTYLE');
  await page.waitForSelector('.ds-grid', { timeout: 5000 });
  const n = await page.locator('.ds-row').count();
  await page.locator('.sheet').evaluate((e) => e.querySelector('.ds-list')?.scrollIntoView());
  await wait(150);
  await shot('09h-file-dimstyles');
  await page.keyboard.press('Escape');
  return `${n} styles listed`;
});

await step('draw-lines-pline-circle-rect-text', async () => {
  await cmd('OSNAP OFF');
  await cmd('L');
  const b = await canvasBox();
  const x0 = b.x + 60, y0 = b.y + b.height - 420;
  await page.mouse.click(x0, y0);
  await page.mouse.click(x0 + 120, y0);
  await page.locator('.draw-bar input.search').fill('@0,2500');
  await page.keyboard.press('Enter');
  await wait(150);
  await shot('30-draw-line-typed');
  await page.locator('.draw-bar [data-act=done]').click();
  await cmd('PL');
  await page.mouse.click(x0 + 160, y0 - 40);
  await page.mouse.click(x0 + 220, y0 - 90);
  await page.mouse.click(x0 + 280, y0 - 40);
  await page.locator('.draw-bar [data-act=close-shape]').click();
  await cmd('C');
  await page.mouse.click(x0 + 230, y0 + 60);
  await page.mouse.click(x0 + 270, y0 + 60);
  await cmd('REC');
  await page.mouse.click(x0 + 20, y0 + 40);
  await page.mouse.click(x0 + 110, y0 + 110);
  await cmd('TEXT');
  await page.mouse.click(x0 + 150, y0 - 120);
  await page.waitForSelector('.text-dlg textarea');
  await page.locator('.text-dlg textarea').fill('مخزن OWLCAD');
  await shot('31-text-dialog');
  await page.locator('.text-dlg .btn.primary').click();
  await wait(1200);
  await idle();
  await wait(400);
  await shot('32-drawn');
  return await page.evaluate(() => document.querySelector('.toast')?.textContent ?? '');
});

await step('trim-offset-fillet', async () => {
  const b = await canvasBox();
  const x0 = b.x + b.width - 260, y0 = b.y + 150;
  await cmd('L');
  await page.mouse.click(x0, y0 + 60); await page.mouse.click(x0 + 200, y0 + 60);
  await page.locator('.draw-bar [data-act=done]').click();
  await page.mouse.click(x0 + 100, y0); await page.mouse.click(x0 + 100, y0 + 140);
  await page.locator('.draw-bar [data-act=done]').click();
  await page.mouse.click(x0 + 20, y0 + 120); await page.mouse.click(x0 + 20, y0 + 200);
  await page.locator('.draw-bar [data-act=done]').click();
  await cmd('ESC');
  await wait(1300); await idle();
  await shot('33-before-trim');
  await cmd('TR');
  await page.mouse.click(x0 + 170, y0 + 60);
  await idle(); await wait(400);
  await shot('34-trimmed');
  await cmd('O');
  await page.mouse.click(x0 + 100, y0 + 20);
  await page.mouse.click(x0 + 140, y0 + 20);
  await idle(); await wait(400);
  await shot('35-offset');
  await cmd('F 0');
  await page.mouse.click(x0 + 40, y0 + 60);
  await page.mouse.click(x0 + 20, y0 + 160);
  await idle(); await wait(400);
  await shot('36-fillet');
  await cmd('ESC');
  return 'ok';
});

await step('mirror-and-scale-selection', async () => {
  const b = await canvasBox();
  await cmd('OSNAP ON');
  await page.mouse.move(b.x + 40, b.y + b.height - 560);
  await page.mouse.down();
  await wait(450);
  await page.mouse.move(b.x + 330, b.y + b.height - 330, { steps: 8 });
  await page.mouse.up();
  await page.waitForSelector('.selbar', { timeout: 10000 });
  await cmd('MI');
  await page.mouse.click(b.x + 345, b.y + b.height - 560);
  await page.mouse.move(b.x + 345, b.y + b.height - 380, { steps: 4 });
  await shot('37-mirror-preview');
  await page.mouse.click(b.x + 345, b.y + b.height - 360);
  await idle(); await wait(400);
  await shot('38-mirrored');
  return 'ok';
});

await step('plot-sheet', async () => {
  await cmd('ESC');
  await cmd('PLOT');
  await page.waitForSelector('.plot-sheet', { timeout: 8000 });
  await wait(700);
  await shot('39-plot-sheet');
  const sz = await page.locator('.plot-sheet p.muted[dir=ltr]').innerText();
  const dl = page.waitForEvent('download', { timeout: 60000 }).catch(() => null);
  await page.locator('.plot-sheet .btn.primary').click();
  const d = await dl;
  await page.keyboard.press('Escape');
  return `${sz} · ${d ? d.suggestedFilename() : 'no download'}`;
});

await step('hatch-select-and-edit', async () => {
  await cmd('ESC');
  await cmd('QS');
  await page.waitForSelector('.qs', { timeout: 20000 });
  await page.locator('.qs label.field', { hasText: 'نوع العنصر' }).locator('select').selectOption('hatch');
  await page.locator('.qs label.field', { hasText: 'الشرط' }).locator('select').selectOption('all');
  await page.locator('.qs > .btn').click();
  await page.waitForSelector('.selbar', { timeout: 10000 });
  await page.waitForSelector('.hatch-panel', { timeout: 10000 });
  await wait(300);
  await shot('42-hatches-selected');
  const head = await page.locator('.hatch-panel .hp-head').innerText();
  await page.locator('.hp-tile[data-pattern=ANSI37]').click();
  await page.locator('[data-act=hatch-apply]').click();
  await idle(); await wait(500);
  await shot('43-hatches-restyled');
  const after = await page.locator('.hatch-panel .hp-head').innerText().catch(() => 'panel gone');
  return `${head} -> ${after}`;
});

await step('hatch-display-toggle', async () => {
  await page.locator('.selbar .sel-x').click().catch(() => {});
  await cmd('HATCHES OFF');
  await wait(300);
  await shot('44-hatches-off');
  await cmd('HATCHES ON');
  return 'ok';
});

await step('hatch-new-from-rectangle', async () => {
  const b = await canvasBox();
  await cmd('OSNAP OFF');
  await cmd('REC');
  await page.mouse.click(b.x + b.width - 170, b.y + 170);
  await page.mouse.click(b.x + b.width - 60, b.y + 260);
  await cmd('ESC');
  await wait(1300); await idle(); await wait(300);
  await page.mouse.click(b.x + b.width - 115, b.y + 170);
  await page.waitForSelector('.selbar', { timeout: 10000 });
  await cmd('H');
  await page.waitForSelector('.hatch-panel', { timeout: 10000 });
  await page.locator('.sheet .hp-tile[data-pattern=NET]').click();
  await shot('45-hatch-new-sheet');
  await page.locator('.sheet [data-act=hatch-apply]').click();
  await idle(); await wait(500);
  await cmd('OSNAP ON');
  await shot('46-hatch-created');
  return 'ok';
});

await step('markup-highlighter', async () => {
  await cmd('HL');
  const b = await canvasBox();
  await page.mouse.move(b.x + 80, b.y + b.height - 260);
  await page.mouse.down();
  await page.mouse.move(b.x + b.width - 80, b.y + b.height - 240, { steps: 12 });
  await page.mouse.up();
  await cmd('EL');
  await page.mouse.move(b.x + 120, b.y + 200);
  await page.mouse.down();
  await page.mouse.move(b.x + 260, b.y + 300, { steps: 6 });
  await page.mouse.up();
  await wait(200);
  await shot('14-markup');
  await page.locator('.hintbar .chip').filter({ has: page.locator('svg') }).nth(0).click().catch(() => {});
  await cmd('ESC');
});

await step('take-off-and-tap-area', async () => {
  await cmd('ALL');
  await wait(600);
  await cmd('QTO');
  await page.waitForSelector('.qto-cards', { timeout: 20000 });
  await wait(300);
  await shot('47-take-off');
  const len = await page.locator('.qto-cards b').first().innerText();
  // the take-off as a real Excel workbook
  const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 15000 }), page.locator('[data-act=qto-xlsx]').click()]);
  const xp = await dl.path(); const head = readFileSync(xp).subarray(0, 2).toString('latin1');
  rec_xlsx = `${dl.suggestedFilename()} ${head === 'PK' ? 'zip ok' : 'not a zip'} ${readFileSync(xp).length} bytes`;
  await page.locator('.sheet [data-act=areatap]').click();
  await wait(300);
  const b = await canvasBox();
  // the plan's first room: inside its walls, away from the lines
  const r = await page.evaluate(() => { const el = document.querySelector('.cv-overlay').getBoundingClientRect(); return { w: el.width, h: el.height }; });
  let toast = '';
  for (const [fx, fy] of [[0.3, 0.45], [0.42, 0.42], [0.25, 0.55], [0.55, 0.5]]) {
    await page.mouse.click(b.x + r.w * fx, b.y + r.h * fy);
    await wait(500);
    toast = await page.evaluate(() => document.querySelector('.toast')?.textContent ?? '');
    if (/^[+−]/.test(toast.trim())) break;
  }
  await shot('48-tap-area');
  await cmd('ESC');
  return `${len} | ${toast} | ${rec_xlsx}`;
});

await step('leader-and-arabic-mtext', async () => {
  const b = await canvasBox();
  await cmd('OSNAP OFF');
  await cmd('LEADER');
  await page.mouse.click(b.x + 150, b.y + 250);
  await page.mouse.click(b.x + 230, b.y + 190);
  await page.waitForSelector('.text-dlg textarea', { timeout: 10000 });
  await page.locator('.text-dlg textarea').fill('عزل مائي 2 طبقة\nBitumen 4 mm');
  await shot('49-leader-dialog');
  await page.locator('.text-dlg .btn.primary').click();
  await wait(1300); await idle(); await wait(300);
  await cmd('MTEXT');
  await page.mouse.click(b.x + 60, b.y + 330);
  await page.waitForSelector('.text-dlg textarea', { timeout: 10000 });
  const mt = await page.locator('.text-dlg [data-act=mtext]').evaluate((e) => e.classList.contains('on'));
  await page.locator('.text-dlg textarea').fill('ملاحظات: الأبعاد بالملليمتر\nكود العزل W-01');
  await page.locator('.text-dlg .btn.primary').click();
  await wait(1300); await idle(); await wait(300);
  await cmd('OSNAP ON');
  await shot('50-leader-mtext');
  return `mtext chip on: ${mt}`;
});

await step('markup-cloud-edit-and-export', async () => {
  const b = await canvasBox();
  await cmd('RC');
  await page.mouse.move(b.x + 90, b.y + 420);
  await page.mouse.down();
  await page.mouse.move(b.x + 220, b.y + 500, { steps: 6 });
  await page.mouse.up();
  await cmd('ESC');
  await wait(300);
  // tap the cloud's edge: its edit card opens
  await page.mouse.click(b.x + 90, b.y + 460);
  await page.waitForSelector('.props-dock .mk-colors', { timeout: 10000 });
  await page.locator('.props-dock .mk-sw').nth(3).click();
  await page.locator('.props-dock .mk-row, .props-dock .chip').filter({ hasText: /سُمك|نقل/ }).count();
  await shot('51-markup-edit');
  await page.locator('.props-dock [data-act=mk-move]').click();
  await page.mouse.click(b.x + 150, b.y + 460);
  await page.mouse.click(b.x + 200, b.y + 380);
  await wait(400);
  await shot('52-markup-moved');
  return await page.evaluate(() => { const s = JSON.parse(localStorage.getItem('owlcad.settings') || '{}'); return s.markupColor; });
});

await step('dimscale-and-zoom-menu', async () => {
  await cmd('DIMSCALE 2');
  await wait(400);
  await shot('53-dimscale-2');
  await cmd('DIMSCALE 1');
  await page.locator('.topbar [data-act=zoom]').click();
  await wait(200);
  await shot('54-zoom-menu');
  await page.locator('.zoom-list [data-z=ext]').click();
  return await page.evaluate(() => JSON.parse(localStorage.getItem('owlcad.settings') || '{}').dimOverall);
});

await step('saved-view', async () => {
  await cmd('VIEW Living');
  await cmd('Z 4');
  await cmd('V');
  await wait(200);
  await shot('15-views');
  await page.locator('.view-row').first().click();
  await wait(300);
});

await step('settings-page', async () => {
  await page.locator('.topbar .icon-btn').last().click();
  await page.locator('.menu button', { hasText: 'الإعدادات' }).click();
  await page.waitForSelector('.settings-page');
  await shot('16-settings-1');
  await page.locator('.settings-body').evaluate((e) => e.scrollBy(0, 900));
  await wait(200);
  await shot('17-settings-2');
  await page.locator('.settings-body').evaluate((e) => e.scrollBy(0, 1100));
  await wait(200);
  await shot('18-settings-3');
  // midnight theme + cyan accent, add "dims" to the toolbar instead of "command"
  await page.locator('.settings-body .segmented').nth(1).locator('button').nth(1).click();
  await page.locator('.settings-body .swatch.lg').nth(3).click();
  await page.locator('.tb-list li', { hasText: 'حصر' }).first().locator('.tb-check').click();
  await page.locator('.tb-list li', { hasText: 'العرض' }).locator('.tb-check').click();
  await page.locator('.settings-body').evaluate((e) => e.scrollBy(0, 1400));
  await wait(200);
  await shot('19-settings-4');
  await page.locator('.settings-head .icon-btn').click();
  await wait(400);
  await shot('20-viewer-midnight');
  return await page.evaluate(() => [...document.querySelectorAll('.toolbar .tool-btn')].map((b) => b.getAttribute('title')).join(','));
});

await step('light-ui-and-bg', async () => {
  await page.locator('.topbar .icon-btn').last().click();
  await page.locator('.menu button', { hasText: 'الإعدادات' }).click();
  await page.locator('.settings-body .segmented').nth(1).locator('button').nth(2).click();
  await page.locator('.bg-tile').nth(2).click();
  await page.locator('.settings-head .icon-btn').click();
  await wait(400);
  await shot('21-light-ui-light-bg');
});

await step('persisted-after-reload', async () => {
  await page.goto(base);
  await wait(800);
  await shot('22-home-light');
  await page.locator('.recent-card').first().click();
  await page.waitForSelector('.viewer .topbar', { timeout: 60000 });
  await wait(2500);
  await shot('23-reopened-with-attachments');
  return await page.evaluate(() => document.documentElement.dataset.ui);
});

await step('complex-linetypes-and-hatch', async () => {
  for (const [f, n] of [['linetypes-complex.dxf', '40-complex-linetypes'], ['hatch-tips.dxf', '41-hatch-tips'], ['arabic-schedule.dxf', '42-arabic-schedule']]) {
    await page.goto(base);
    await wait(700);
    await page.setInputFiles('.home input[type=file]', join(dir, f));
    await page.waitForSelector('.viewer .topbar', { timeout: 60000 });
    await wait(2500);
    await shot(n);
  }
  return 'ok';
});

const touch = async (type, x, y) => page.evaluate(({ type, x, y }) => {
  const el = document.querySelector('.cv-overlay');
  el.dispatchEvent(new PointerEvent(type, { pointerType: 'touch', pointerId: 77, isPrimary: true, clientX: x, clientY: y, bubbles: true, button: 0, buttons: type === 'pointerup' ? 0 : 1 }));
}, { type, x, y });
const gripsOnScreen = () => page.evaluate(() => { const v = window.__owl2d; const r = document.querySelector('.cv-overlay').getBoundingClientRect(); return (v?.entGrips ?? []).map((g) => { const [x, y] = v.cam.toScreen(g.p.x, g.p.y); return { kind: g.kind, x: x + r.left, y: y + r.top }; }); });

await step('grips-drag-vertex-and-typed-length', async () => {
  await cmd('ESC');
  await cmd('OSNAP OFF');
  await cmd('PL');
  const b = await canvasBox();
  const x0 = b.x + 70, y0 = b.y + b.height - 300;
  await page.mouse.click(x0, y0);
  await page.mouse.click(x0 + 150, y0);
  await page.mouse.click(x0 + 150, y0 + 110);
  await page.locator('.draw-bar [data-act=done]').click();
  await wait(1200); await idle();
  await cmd('ESC');
  await page.mouse.click(x0 + 75, y0);
  await page.waitForSelector('.vtx-panel', { timeout: 15000 });
  await wait(500);
  await shot('70-grips-shown');
  // fold the properties so the grips are free to drag
  await page.locator('.dock-title').first().click().catch(() => {});
  await wait(300);
  let g = await gripsOnScreen();
  const v1 = g.filter((q) => q.kind === 'vertex').sort((a, c) => Math.hypot(a.x - (x0 + 150), a.y - y0) - Math.hypot(c.x - (x0 + 150), c.y - y0))[0];
  await page.mouse.move(v1.x, v1.y); await page.mouse.down();
  for (let k = 1; k <= 6; k++) await page.mouse.move(v1.x + k * 8, v1.y - k * 6);
  await wait(150);
  await shot('71-grip-dragging');
  await page.mouse.up();
  await wait(1500); await idle();
  g = await gripsOnScreen();
  const moved = g.some((q) => q.kind === 'vertex' && Math.abs(q.x - (v1.x + 48)) < 6 && Math.abs(q.y - (v1.y - 36)) < 6);
  // tap a grip: it turns hot and takes a typed length
  const v2 = g.filter((q) => q.kind === 'vertex').sort((a, c) => Math.hypot(a.x - (x0 + 150), a.y - (y0 + 110)) - Math.hypot(c.x - (x0 + 150), c.y - (y0 + 110)))[0];
  await page.mouse.click(v2.x, v2.y);
  await page.waitForSelector('[data-act=grip-bar]', { timeout: 5000 });
  await page.locator('[data-act=grip-len]').fill('3000');
  await page.locator('[data-act=grip-ang]').fill('270');
  await shot('72-hot-grip-typed');
  await page.locator('[data-act=grip-apply]').click();
  await wait(1500); await idle();
  // add a vertex in the middle of the first segment
  g = await gripsOnScreen();
  const sm = g.find((q) => q.kind === 'segmid');
  await page.mouse.click(sm.x, sm.y);
  await page.waitForSelector('[data-act=grip-addv]', { timeout: 5000 });
  await page.locator('[data-act=grip-addv]').click();
  await wait(1500); await idle();
  g = await gripsOnScreen();
  await shot('73-vertex-added');
  return `moved ${moved} · vertices ${g.filter((q) => q.kind === 'vertex').length}`;
});

await step('join-lines', async () => {
  await cmd('ESC');
  await cmd('L');
  const b = await canvasBox();
  const x0 = b.x + 200, y0 = b.y + b.height - 330;
  await page.mouse.click(x0, y0); await page.mouse.click(x0 + 90, y0); await page.locator('.draw-bar [data-act=done]').click();
  await cmd('L');
  await page.mouse.click(x0 + 90, y0); await page.mouse.click(x0 + 90, y0 - 70); await page.locator('.draw-bar [data-act=done]').click();
  await wait(1200); await idle();
  await cmd('ESC');
  await cmd('SEL');
  await page.mouse.move(x0 - 15, y0 + 15); await page.mouse.down(); await page.mouse.move(x0 + 60, y0 - 30); await page.mouse.move(x0 + 110, y0 - 90); await page.mouse.up();
  await wait(800);
  const canJoin = await page.locator('.selbar [aria-label="دمج"], [data-act=join]').count();
  await cmd('JOIN');
  await wait(1500); await idle();
  await shot('74-joined');
  return `join offered ${canJoin} · ${await page.locator('.toast').innerText().catch(() => '')}`;
});

await step('loupe-and-precise-placing', async () => {
  await cmd('ESC');
  await cmd('L');
  const b = await canvasBox();
  const x = b.x + b.width / 2, y = b.y + b.height / 2;
  await touch('pointerdown', x, y);
  for (let k = 1; k <= 5; k++) await touch('pointermove', x + k * 6, y - k * 4);
  await wait(200);
  await shot('75-loupe');
  await touch('pointerup', x + 30, y - 20);
  await cmd('ESC');
  await cmd('PRECISE ON');
  await cmd('L');
  await touch('pointerdown', x, y + 40); for (let k = 1; k <= 4; k++) await touch('pointermove', x + k * 10, y + 40); await touch('pointerup', x + 40, y + 40);
  await wait(200);
  const waiting = await page.locator('.draw-bar [data-act=place]').count();
  await shot('76-precise-waiting');
  await page.locator('.draw-bar [data-act=place]').click();
  await touch('pointerdown', x, y + 120); for (let k = 1; k <= 4; k++) await touch('pointermove', x + 60 + k * 10, y + 120); await touch('pointerup', x + 100, y + 120);
  await page.locator('.draw-bar [data-act=place]').click();
  await wait(300);
  await shot('77-precise-placed');
  await cmd('PRECISE OFF');
  await cmd('ESC');
  return `place button ${waiting}`;
});

await step('compare-revisions', async () => {
  // compare the test sheet with its revised copy, so the result shows the two real changes
  await page.goto(base);
  await wait(700);
  // a fresh copy under its own name, so the edits made on the test sheet earlier in this run are not part of the base
  const base0 = join(tmpdir(), 'OWLCAD-pro-test-rev1.dxf');
  copyFileSync(join(dir, 'OWLCAD-pro-test.dxf'), base0);
  await page.setInputFiles('.home input[type=file]', base0);
  await page.waitForSelector('.viewer .topbar', { timeout: 60000 });
  await wait(2500);
  await cmd('ZE');
  await wait(600);
  await page.setInputFiles('input[data-kind=compare]', join(dir, 'OWLCAD-pro-test-rev2.dxf'));
  await page.waitForSelector('[data-act=compare-chip]', { timeout: 30000 });
  await wait(1200);
  await shot('78-compare');
  const chip = await page.locator('[data-act=compare-chip]').innerText();
  if (await page.locator('[data-act=compare-zoom]').count()) { await page.locator('[data-act=compare-zoom]').click(); await wait(900); await shot('79-compare-zoom'); }
  await page.locator('[data-act=compare-chip] .icon-btn').last().click();
  await wait(400);
  return chip.replace(/\s+/g, ' ');
});

await step('launch-screen', async () => {
  await page.goto(`${base}?splash=1`);
  await wait(900);
  await shot('60-launch-screen');
  return await page.locator('.splash-slogan').innerText();
});

await step('whats-new-after-update', async () => {
  // as if 2.5 was installed before: settings from version 5
  await page.evaluate(() => { const s = JSON.parse(localStorage.getItem('owlcad.settings') || '{}'); s.v = 5; s.toolbar = ['select', 'draw', 'modify', 'dims', 'measure', 'display', 'command']; delete s.seenVersion; localStorage.setItem('owlcad.settings', JSON.stringify(s)); });
  await page.goto(`${base}?news=1`);
  await page.waitForSelector('.news-list', { timeout: 15000 });
  await wait(500);
  await shot('61-whats-new');
  const n = await page.locator('.news-list li').count();
  await page.locator('[data-act=news-ok]').click();
  await wait(400);
  await shot('62-home-version');
  const s = await page.evaluate(() => JSON.parse(localStorage.getItem('owlcad.settings') || '{}'));
  return `${n} items · bar ${s.toolbar.join(',')} · 3D ${s.bimMode} · seen ${s.seenVersion}`;
});

writeFileSync(join(out, 'report.json'), JSON.stringify(report, null, 2));
console.log(JSON.stringify({ failed: report.steps.filter((s) => !s.ok).map((s) => s.name), errors: report.errors.slice(0, 20) }, null, 2));
await browser.close();
