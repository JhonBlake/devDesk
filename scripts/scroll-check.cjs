'use strict';
// Real native scroll interaction checks. Use synthetic data in a disposable profile;
// do not access the user's notes/clipboard or stop any process not launched here.
const { _electron: electron } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { promisify } = require('node:util');
const execFile = promisify(require('node:child_process').execFile);
const root = path.resolve(__dirname, '..');
const artifacts = path.join(root, 'tests/artifacts');
const result = { success: false, packaged: !!process.env.DEVDESK_EXECUTABLE, checks: [], errors: [], cleanup: {} };
let desktop, child, page, profile;
const current = () => page.locator('.tool-view:not([hidden])');
const viewport = () => page.locator('.workspace-scroll');
const top = () => viewport().evaluate(node => node.scrollTop);
async function nav(name) { await page.locator('.nav-item').filter({ hasText: name }).click(); }
async function setTop(value) { await viewport().evaluate((node, y) => node.scrollTo({ top: y, behavior: 'instant' }), value); }
async function settleScroll() {
  await page.evaluate(() => new Promise(resolve => {
    let last, stable = 0;
    const tick = () => {
      const value = [...document.querySelectorAll('.workspace-scroll, .nav-list, textarea')].map(node => node.scrollTop).join(',');
      stable = value === last ? stable + 1 : 0;
      last = value;
      if (stable >= 8) resolve(); else requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }));
}
function waitExit(process, timeout = 15000) {
  if (process.exitCode !== null) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const done = () => { clearTimeout(timer); resolve(); };
    const timer = setTimeout(() => { process.removeListener('exit', done); reject(new Error('Test process did not exit')); }, timeout);
    process.once('exit', done);
  });
}
async function layout() {
  return page.evaluate(() => {
    const main = document.querySelector('.workspace-scroll');
    const content = document.querySelector('.workspace');
    const footer = document.querySelector('.workspace-footer').getBoundingClientRect();
    const bounds = main.getBoundingClientRect();
    return {
      bodyTop: window.scrollY, bodyHeight: document.documentElement.scrollHeight, height: innerHeight,
      bodyWidth: document.documentElement.scrollWidth, width: innerWidth,
      scrollWidth: main.scrollWidth, clientWidth: main.clientWidth,
      scrollHeight: main.scrollHeight, clientHeight: main.clientHeight,
      headerY: document.querySelector('.topbar').getBoundingClientRect().y,
      footerBottom: footer.bottom, viewportBottom: bounds.bottom, viewportTop: bounds.top,
      contentWidth: content.getBoundingClientRect().width,
      scrollbar: getComputedStyle(main, '::-webkit-scrollbar').width,
      thumb: getComputedStyle(main, '::-webkit-scrollbar-thumb').backgroundColor,
      gutter: getComputedStyle(main).scrollbarGutter
    };
  });
}
(async () => {
  fs.mkdirSync(artifacts, { recursive: true });
  profile = fs.mkdtempSync(path.join(artifacts, '.scroll-profile-'));
  fs.writeFileSync(path.join(profile, 'notes.json'), JSON.stringify({ entries: { '2026-11-18': '滚动验证：保留每日工作与灵感数据。' } }));
  fs.writeFileSync(path.join(profile, 'ideas.json'), JSON.stringify({ version: 1, draft: '', items: Array.from({ length: 12 }, (_, i) => ({
    id: `scroll-test-${i}`, content: `灵感 ${i + 1}：优化日常使用体验\n只滚动内容区，随时可以使用顶部操作。\n切换工具后回到刚才的位置。`,
    createdAt: '2026-11-18T00:00:00.000Z', updatedAt: '2026-11-18T00:00:00.000Z'
  })) }));
  try {
    desktop = await electron.launch({ executablePath: process.env.DEVDESK_EXECUTABLE || require('electron'), args: process.env.DEVDESK_EXECUTABLE ? [] : [root], env: { ...process.env, ELECTRON_RUN_AS_NODE: undefined, DEVDESK_TEST_DATA: profile } });
    child = desktop.process();
    page = await desktop.firstWindow();
    page.setDefaultTimeout(20000);
    page.on('pageerror', error => result.errors.push(error.message));
    await page.waitForSelector('.workspace-scroll');
    await desktop.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1060, 700));
    await nav('每日工作');
    await current().getByText('灵感 12：优化日常使用体验', { exact: false }).waitFor({ state: 'attached' });
    const initial = await layout();
    assert.equal(initial.scrollbar, '14px');
    assert.equal(initial.gutter, 'stable');
    assert.ok(initial.scrollHeight > initial.clientHeight + 1000);
    assert.equal(initial.bodyHeight, initial.height);
    assert.equal(initial.headerY, 0);

    // Wheel in the content margin must move only the right viewport.
    const box = await viewport().boundingBox();
    await page.mouse.move(box.x + 10, box.y + 160);
    await page.mouse.wheel(0, 420);
    await page.waitForFunction(() => document.querySelector('.workspace-scroll').scrollTop > 100);
    await settleScroll();
    assert.equal((await layout()).headerY, 0);
    assert.equal((await layout()).bodyTop, 0);
    result.checks.push('native wheel scrolls only the content; topbar remains fixed; no document scrollbar');

    // New pages start at the top; revisited pages keep their own position.
    await setTop(350);
    await nav('JWT 工具');
    assert.equal(await top(), 0);
    await setTop(60);
    const jwtTop = await top();
    await nav('每日工作');
    assert.equal(await top(), 350);
    await nav('每日工作');
    assert.equal(await top(), 350, 'reselecting active tool must not jump');
    await nav('JWT 工具');
    assert.equal(await top(), jwtTop);
    result.checks.push('first visit starts at top; per-tool positions restored; active item click does not jump');

    // Exercise the native scrollbar hit target, not a scripted scroll event.
    await nav('每日工作');
    await setTop(0);
    const drag = await viewport().evaluate(node => {
      const b = node.getBoundingClientRect();
      const thumbHeight = Math.max(44, node.clientHeight * node.clientHeight / node.scrollHeight);
      return { x: b.right - 7, y: b.top + thumbHeight / 2, endY: b.bottom - 20 };
    });
    await page.mouse.move(drag.x, drag.y);
    await page.mouse.down();
    await page.mouse.move(drag.x, drag.endY, { steps: 12 });
    await page.mouse.up();
    await page.waitForFunction(() => { const n = document.querySelector('.workspace-scroll'); return n.scrollTop > (n.scrollHeight - n.clientHeight) * 0.7; });
    result.checks.push('14px native scrollbar can be dragged from the top to the lower content');

    await viewport().focus();
    await page.keyboard.press('Home');
    await page.waitForFunction(() => document.querySelector('.workspace-scroll').scrollTop === 0);
    await page.keyboard.press('PageDown');
    await page.waitForFunction(() => document.querySelector('.workspace-scroll').scrollTop > 100);
    await settleScroll();
    const afterDown = await top();
    await page.keyboard.press('PageUp');
    await page.waitForFunction(before => document.querySelector('.workspace-scroll').scrollTop < before, afterDown);
    await page.keyboard.press('End');
    await page.waitForFunction(() => { const n = document.querySelector('.workspace-scroll'); return Math.abs(n.scrollTop + n.clientHeight - n.scrollHeight) <= 1; });
    assert.ok((await layout()).footerBottom <= (await layout()).viewportBottom + 1);
    result.checks.push('focusable main supports Home/End/PageUp/PageDown; footer remains reachable');

    // Keep native textarea scrolling independent from the outer viewport.
    await nav('JSON 工作台');
    const editor = current().getByRole('textbox', { name: 'JSON 源码', exact: true });
    const input = JSON.stringify({ lines: Array.from({ length: 1000 }, (_, i) => `独立滚动 ${i}`) }, null, 2);
    await editor.fill(input);
    await editor.scrollIntoViewIfNeeded();
    await editor.evaluate(node => { node.scrollTop = 200; });
    const beforeOuter = await top();
    const innerBox = await editor.boundingBox();
    await page.mouse.move(innerBox.x + 80, Math.max(100, Math.min(innerBox.y + 80, box.y + box.height - 60)));
    await page.mouse.wheel(0, 180);
    await page.waitForFunction(() => document.querySelector('[aria-label="JSON 源码"]').scrollTop > 250);
    await settleScroll();
    assert.equal(await top(), beforeOuter);
    await nav('每日工作'); await nav('JSON 工作台');
    assert.equal(await editor.inputValue(), input, 'navigation must not unmount editors');
    result.checks.push('long JSON textarea scrolls independently; input survives tool switches');

    const names = await page.locator('.nav-item span:first-of-type').allTextContents();
    assert.equal(names.length, 18);
    for (const size of [[1060, 700], [1400, 900]]) {
      await desktop.evaluate(({ BrowserWindow }, [width, height]) => BrowserWindow.getAllWindows()[0].setSize(width, height), size);
      let width;
      for (const name of names) {
        await nav(name);
        await setTop(1e7);
        const metrics = await layout();
        assert.equal(metrics.bodyHeight, metrics.height, `${name}: no vertical document overflow`);
        assert.ok(metrics.bodyWidth <= metrics.width, `${name}: no horizontal document overflow`);
        assert.ok(metrics.scrollWidth <= metrics.clientWidth, `${name}: no horizontal content overflow`);
        assert.equal(metrics.headerY, 0, `${name}: header fixed`);
        assert.ok(metrics.footerBottom <= metrics.viewportBottom + 1, `${name}: footer reachable`);
        if (width !== undefined) assert.equal(metrics.contentWidth, width, `${name}: stable content width`);
        width = metrics.contentWidth;
        assert.equal(await current().getByText('此工具遇到错误：', { exact: false }).count(), 0);
      }
    }
    result.checks.push('all 18 tools at 1060x700 and 1400x900: stable width, no clipping/extra scrollbar, reachable bottom');

    await desktop.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1060, 700));
    await nav('每日工作'); await setTop(0);
    await page.mouse.move(600, 50);
    await page.screenshot({ path: path.join(artifacts, result.packaged ? 'scroll-packaged-light.png' : 'scroll-light.png') });
    const lightThumb = (await layout()).thumb;
    await page.getByRole('button', { name: '切换主题', exact: true }).click();
    await page.waitForFunction(() => document.documentElement.dataset.theme === 'dark');
    const darkThumb = (await layout()).thumb;
    assert.notEqual(lightThumb, darkThumb);
    assert.notEqual(darkThumb, 'rgba(0, 0, 0, 0)');
    await setTop(350);
    await page.screenshot({ path: path.join(artifacts, result.packaged ? 'scroll-packaged-dark.png' : 'scroll-dark.png') });
    await page.getByRole('button', { name: '使用说明', exact: true }).click();
    const help = page.getByRole('dialog', { name: '使用说明' });
    await help.waitFor();
    await help.evaluate(node => { node.scrollTop = node.scrollHeight; });
    assert.equal(await top(), 350);
    await page.keyboard.press('Escape');
    await help.waitFor({ state: 'hidden' });
    assert.equal(await top(), 350);
    result.checks.push('light/dark native thumb colors; help stays available when scrolled and does not move the underlying tool');
    assert.deepEqual(result.errors, []);
    result.success = true;
    await desktop.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close());
    await waitExit(child);
  } catch (error) {
    result.failure = error.stack;
    await page?.screenshot({ path: path.join(artifacts, 'scroll-failure.png') }).catch(() => {});
    throw error;
  } finally {
    if (child?.exitCode === null) {
      await desktop.evaluate(({ app }) => app.exit(0)).catch(() => {});
      try { await waitExit(child, 5000); }
      catch { await execFile('taskkill.exe', ['/PID', String(child.pid), '/T', '/F']); await waitExit(child); }
    }
    result.cleanup.processExited = !child || child.exitCode !== null;
    if (result.cleanup.processExited) fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    result.cleanup.profileRemoved = !fs.existsSync(profile);
    result.checkedAt = new Date().toISOString();
    fs.writeFileSync(path.join(artifacts, result.packaged ? 'scroll-packaged-result.json' : 'scroll-result.json'), JSON.stringify(result, null, 2));
  }
  console.log(JSON.stringify(result, null, 2));
})().catch(error => { console.error(error); process.exitCode = 1; });
