const { _electron: electron } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const jsQR = require('jsqr');
const root = path.resolve(__dirname, '..');
const artifacts = path.join(root, 'tests/artifacts');
const dataDir = path.join(artifacts, 'interaction-profile');
const recordingPath = path.join(artifacts, 'ui-recording-test.webm');
const note = `关闭前立即保存验证 ${Date.now()}`;
let desktop, page, desktopProcess;
async function nav(name) { await page.locator('.nav-item', { hasText: name }).click(); }
function current() { return page.locator('.tool-view:not([hidden])'); }
(async () => {
  fs.mkdirSync(artifacts, { recursive: true });
  console.log('Launching interaction test', require('electron'));
  desktop = await electron.launch({ executablePath: require('electron'), args: [root, ...(process.env.DEVDESK_LOW_MEMORY ? ['--disable-gpu', '--js-flags=--max-old-space-size=256'] : [])], env: { ...process.env, ELECTRON_RUN_AS_NODE: undefined, DEVDESK_TEST_DATA: dataDir } });
  desktopProcess = desktop.process();
  try {
    await desktop.evaluate(async ({ clipboard, ClipboardItem }) => { globalThis.__clipboardBeforeTest = await Promise.all((await clipboard.read()).map(async item => new ClipboardItem(Object.fromEntries(await Promise.all(item.types.map(async type => [type, await item.getType(type)])))))); });
    page = await desktop.firstWindow(); await page.waitForSelector('.app-shell');
    const errors = []; page.on('pageerror', e => errors.push(e.message));
    // Real JSON UI: edits, formatting, errors, tree search and virtualization.
    await page.getByRole('button', { name: '格式化', exact: true }).waitFor();
    await page.getByRole('textbox', { name: 'JSON 源码', exact: true }).fill('{"hello":"世界","list":[1,2,3]}');
    await page.getByRole('button', { name: '格式化', exact: true }).click();
    await page.waitForFunction(() => document.querySelector('textarea[aria-label="JSON 源码"]').value.includes('\n  "hello"'));
    await page.getByRole('button', { name: '树视图', exact: true }).click();
    await page.getByRole('searchbox', { name: '全局搜索键和值' }).fill('世界');
    await page.waitForFunction(() => document.querySelector('.tool-view:not([hidden])').textContent.includes('/hello'));
    await page.getByRole('searchbox', { name: '全局搜索键和值' }).fill('');
    const huge = JSON.stringify({ items: Array.from({ length: 70000 }, (_, i) => ({ id: i, value: `测试记录-${i}` })) });
    await page.getByLabel('选择 JSON 文件', { exact: true }).setInputFiles({ name: 'large-fixture.json', mimeType: 'application/json', buffer: Buffer.from(huge) });
    await page.waitForFunction(() => document.querySelector('.tool-view:not([hidden])').textContent.includes('210,002'), { timeout: 30000 });
    assert.ok(await page.getByLabel('JSON 树视图', { exact: true }).count());
    const nodes = await page.getByLabel('JSON 树视图', { exact: true }).locator('.code').count();
    assert.ok(nodes < 100, 'tree DOM is bounded');
    await page.getByRole('searchbox', { name: '全局搜索键和值' }).fill('测试记录-69999');
    await page.waitForFunction(() => document.querySelector('.tool-view:not([hidden])').textContent.includes('/items/69999/value'));
    await page.screenshot({ path: path.join(artifacts, 'json-tree.png'), fullPage: true });
    // QR generation and actual decode, including logo overlay.
    await nav('二维码');
    const qrText = 'DevDesk 离线二维码验证 2026';
    await current().getByPlaceholder('输入网址、Wi-Fi 信息或任意文本…').fill(qrText);
    await current().getByAltText('生成的二维码', { exact: true }).waitFor();
    const decodeQR = async () => {
      const data = await current().getByAltText('生成的二维码', { exact: true }).evaluate(img => {
        const canvas = document.createElement('canvas'); canvas.width = img.naturalWidth; canvas.height = img.naturalHeight;
        const ctx = canvas.getContext('2d'); ctx.drawImage(img, 0, 0);
        return { pixels: Array.from(ctx.getImageData(0, 0, canvas.width, canvas.height).data), width: canvas.width, height: canvas.height };
      });
      return jsQR(new Uint8ClampedArray(data.pixels), data.width, data.height)?.data;
    };
    assert.equal(await decodeQR(), qrText);
    const plainQR = await current().getByAltText('生成的二维码', { exact: true }).getAttribute('src');
    await current().getByLabel('选择二维码 Logo', { exact: true }).setInputFiles(path.join(root, 'assets/icon.png'));
    await current().getByAltText('所选 Logo', { exact: true }).waitFor();
    await page.waitForFunction(old => { const img = document.querySelector('img[alt="生成的二维码"]'); return img && img.complete && img.src !== old; }, plainQR);
    assert.equal(await decodeQR(), qrText);
    await page.screenshot({ path: path.join(artifacts, 'qr.png'), fullPage: true });
    // Color conversion through controlled fields.
    await nav('颜色助手');
    await current().locator('input.code').nth(0).fill('#ff000080');
    assert.match(await current().locator('input.code').nth(1).inputValue(), /^rgba\(255, 0, 0, 0\.502/);
    await current().locator('input.code').nth(2).fill('hsl(120, 100%, 50%)');
    assert.equal(await current().locator('input.code').nth(0).inputValue(), '#00FF00');
    assert.equal(await page.evaluate(() => typeof window.devdesk.pickScreenColor), 'function');
    await page.screenshot({ path: path.join(artifacts, 'color.png'), fullPage: true });
    // Actual capture UI, including recorder lifetime across tab switches.
    await nav('截图与录屏');
    const captureTitle = `DevDesk interaction check ${desktopProcess.pid}`;
    await desktop.evaluate(({ BrowserWindow }, title) => BrowserWindow.getAllWindows()[0].setTitle(title), captureTitle);
    await current().getByRole('button', { name: '读取屏幕 / 窗口', exact: true }).click();
    await current().getByRole('group', { name: '屏幕与窗口来源', exact: true }).waitFor();
    // Select this test window, never a user's already-open DevDesk window or desktop.
    const ownWindow = current().getByRole('group', { name: '屏幕与窗口来源' }).getByRole('button').filter({ hasText: captureTitle });
    await ownWindow.click();
    await current().getByRole('checkbox', { name: '截图时临时隐藏本窗口' }).uncheck();
    await current().getByRole('button', { name: '截取画面', exact: true }).click();
    const canvas = current().getByLabel('截图画布，拖拽选择裁剪区域，按 Escape 清除选区');
    await canvas.waitFor();
    const before = await canvas.evaluate(c => ({ width: c.width, height: c.height }));
    // Hover a concrete pixel so Playwright scrolls that pixel into view and waits
    // for a stable hit target; centering a tall canvas can leave its top clipped.
    await canvas.hover({ position: { x: 20, y: 20 } });
    // A large canvas can be clipped by both its preview and the workspace viewport.
    // Drag inside the visible intersection, not the offscreen top of the bitmap.
    const cropPoints = await canvas.evaluate(node => {
      const bounds = node.getBoundingClientRect();
      let left = Math.max(0, bounds.left), top = Math.max(0, bounds.top);
      let right = Math.min(innerWidth, bounds.right), bottom = Math.min(innerHeight, bounds.bottom);
      for (let parent = node.parentElement; parent; parent = parent.parentElement) {
        const style = getComputedStyle(parent), box = parent.getBoundingClientRect();
        if (/(auto|scroll|hidden|clip)/.test(style.overflowX)) { left = Math.max(left, box.left); right = Math.min(right, box.left + parent.clientWidth); }
        if (/(auto|scroll|hidden|clip)/.test(style.overflowY)) { top = Math.max(top, box.top); bottom = Math.min(bottom, box.top + parent.clientHeight); }
      }
      const start = { x: left + 10, y: top + 10 }, end = { x: Math.min(left + 180, right - 10), y: Math.min(top + 100, bottom - 10) };
      return {
        start, end, visibleWidth: right - left, visibleHeight: bottom - top,
        canvasBounds: { x: bounds.x, y: bounds.y, width: bounds.width, height: bounds.height },
        originalTarget: document.elementFromPoint(bounds.x + 10, bounds.y + 10)?.tagName,
        startTarget: document.elementFromPoint(start.x, start.y)?.outerHTML.slice(0, 500),
        startOnCanvas: document.elementFromPoint(start.x, start.y) === node,
        endOnCanvas: document.elementFromPoint(end.x, end.y) === node
      };
    });
    console.log('Crop visible intersection:', cropPoints);
    await page.screenshot({ path: path.join(artifacts, 'capture-scroll-diagnostic.png') });
    assert.ok(cropPoints.visibleWidth > 50 && cropPoints.visibleHeight > 50);
    assert.ok(cropPoints.startOnCanvas && cropPoints.endOnCanvas, 'crop gesture must hit the visible canvas');
    await page.mouse.move(cropPoints.start.x, cropPoints.start.y); await page.mouse.down();
    await page.mouse.move(cropPoints.end.x, cropPoints.end.y, { steps: 3 }); await page.mouse.up();
    await current().getByRole('button', { name: '裁剪选区', exact: true }).click();
    await page.waitForFunction(old => { const c = document.querySelector('canvas[aria-label^="截图画布"]'); return c.width < old.width && c.height < old.height; }, before);
    await desktop.evaluate(({ dialog }, out) => { dialog.showSaveDialog = async () => ({ canceled: false, filePath: out }); }, recordingPath);
    await current().getByLabel('录屏格式', { exact: true }).selectOption('webm');
    await current().getByRole('button', { name: '选择保存位置并开始录屏' }).click();
    await current().getByRole('button', { name: '停止并保存', exact: true }).waitFor();
    await nav('时间转换');
    await nav('截图与录屏');
    await current().getByText(/00:0[1-9] \/ 30:00/).waitFor();
    await current().getByRole('button', { name: '停止并保存', exact: true }).click();
    await current().getByText('最近文件：', { exact: false }).waitFor();
    assert.ok(fs.statSync(recordingPath).size > 100);
    await nav('每日工作');
    const noteEditor = current().getByPlaceholder('记下今天的工作进展与待办…');
    await noteEditor.waitFor();
    await noteEditor.fill('今日进展：完成核心工具\n待办：整理文档');
    await current().getByRole('button', { name: '立即保存', exact: true }).click();
    await page.waitForFunction(() => document.querySelector('.tool-view:not([hidden])').textContent.includes('全部更改已保存'));
    await page.screenshot({ path: path.join(artifacts, 'notes.png'), fullPage: true });
    // Close immediately after input, before the 600ms debounce has fired.
    await noteEditor.fill(note);
    await desktop.evaluate(async ({ BrowserWindow, clipboard }) => { if (globalThis.__clipboardBeforeTest.length) await clipboard.write(globalThis.__clipboardBeforeTest); else clipboard.clear(); delete globalThis.__clipboardBeforeTest; BrowserWindow.getAllWindows()[0].close(); });
    await new Promise((resolve, reject) => { const proc = desktopProcess; if (proc.exitCode !== null) return resolve(); const timer = setTimeout(() => reject(new Error('Window did not close')), 10000); proc.once('exit', () => { clearTimeout(timer); resolve(); }); });
    const stored = JSON.parse(fs.readFileSync(path.join(dataDir, 'notes.json'), 'utf8'));
    assert.ok(Object.values(stored.entries).includes(note), 'last edit was flushed before close');
    assert.deepEqual(errors, []);
    console.log('PASS: JSON UI and large file, scannable logo QR, color conversion, crop, recorder UI, notes close-flush.');
  } finally {
    if (desktopProcess?.exitCode === null) {
      await desktop.evaluate(async ({ clipboard }) => { if (globalThis.__clipboardBeforeTest?.length) await clipboard.write(globalThis.__clipboardBeforeTest); else if (globalThis.__clipboardBeforeTest) clipboard.clear(); }).catch(() => {});
      await desktop.close();
    }
    if (fs.existsSync(recordingPath)) fs.unlinkSync(recordingPath);
  }
})().catch(e => { console.error(e); process.exitCode = 1; });
