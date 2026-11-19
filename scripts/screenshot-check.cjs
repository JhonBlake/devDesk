const { _electron: electron } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const root = path.resolve(__dirname, '..');
const artifacts = path.join(root, 'tests/artifacts');
const profile = fs.mkdtempSync(path.join(artifacts, 'screenshot-profile-'));
let desktop, desktopProcess, swatches, savedClipboard = false;

async function externalWindow() {
  const script = `Add-Type -AssemblyName System.Windows.Forms; Add-Type -AssemblyName System.Drawing; [System.Windows.Forms.Application]::EnableVisualStyles(); $f=New-Object System.Windows.Forms.Form; $f.Text='DevDesk screenshot test'; $f.FormBorderStyle='None'; $f.StartPosition='Manual'; $f.TopMost=$true; $f.Bounds=[System.Windows.Forms.Screen]::PrimaryScreen.Bounds; $f.BackColor=[System.Drawing.Color]::FromArgb(42,123,195); $p=New-Object System.Windows.Forms.Panel; $p.Dock='Right'; $p.Width=[int]($f.Width/2); $p.BackColor=[System.Drawing.Color]::FromArgb(231,76,60); $f.Controls.Add($p); $f.Add_Shown({[Console]::WriteLine('READY')}); [System.Windows.Forms.Application]::Run($f)`;
  await new Promise((resolve, reject) => {
    let output = '', error = '';
    const timer = setTimeout(() => reject(new Error('External window timeout '+error)), 30000);
    swatches = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { stdio: ['ignore', 'pipe', 'pipe'] });
    swatches.stdout.on('data', data => { output += data; if (output.includes('READY')) { clearTimeout(timer); resolve(); } });
    swatches.stderr.on('data', data => { error += data; });
    swatches.once('error', e => { clearTimeout(timer); reject(e); });
    swatches.once('exit', code => { clearTimeout(timer); reject(new Error(`External window exit ${code} ${error}`)); });
  });
}

(async () => {
  try {
    console.log('Screenshot check: opening external test window');
    await externalWindow();
    console.log('Screenshot check: launching Electron');
    const args = process.env.DEVDESK_EXECUTABLE ? [] : [root];
    if (process.env.DEVDESK_TEST_SCALE) args.push(`--force-device-scale-factor=${Number(process.env.DEVDESK_TEST_SCALE)}`);
    desktop = await electron.launch({ executablePath: process.env.DEVDESK_EXECUTABLE || require('electron'), args, env: { ...process.env, ELECTRON_RUN_AS_NODE: undefined, DEVDESK_TEST_DATA: profile } });
    desktopProcess = desktop.process();
    const page = await desktop.firstWindow();
    page.setDefaultTimeout(15000);
    await page.waitForSelector('.app-shell');
    await desktop.evaluate(async ({ clipboard, ClipboardItem, BrowserWindow }) => {
      globalThis.__savedClipboard = await Promise.all((await clipboard.read()).map(async item => new ClipboardItem(Object.fromEntries(await Promise.all(item.types.map(async type => [type, await item.getType(type)]))))));
      const win = BrowserWindow.getAllWindows()[0]; win.setAlwaysOnTop(true); win.show(); win.focus();
    });
    savedClipboard = true;
    console.log('Screenshot check: opening region overlay');
    const errors = []; page.on('pageerror', e => errors.push(e.message));
    await page.waitForSelector('.app-shell');
    await page.locator('.nav-item', { hasText: '截图与录屏' }).click();
    const button = page.getByRole('button', { name: '自定义选区截图', exact: true });
    const view = page.locator('.tool-view:not([hidden])');
    const primary = await desktop.evaluate(({ screen }) => screen.getPrimaryDisplay());
    async function openRegion() {
      const event = desktop.waitForEvent('window'); await button.click();
      await Promise.race([event, page.getByText('选区截图失败：', { exact: false }).waitFor({ timeout: 30000 }).then(async () => { throw new Error(await page.getByText('选区截图失败：', { exact: false }).textContent()); })]);
      let target;
      for (const overlay of desktop.windows().filter(item => item.url().endsWith('/color-picker.html'))) {
        await overlay.waitForSelector('body[data-ready="true"][data-mode="region"]');
        if (await overlay.evaluate(({ x, y }) => screenX === x && screenY === y, primary.bounds)) target = overlay;
      }
      assert.ok(target);
      await target.waitForFunction(() => document.visibilityState === 'visible');
      assert.equal(await desktop.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find(win => win.webContents.getURL().endsWith('/index.html')).isVisible()), false);
      return target;
    }
    async function restored() {
      await page.waitForFunction(() => Array.from(document.querySelectorAll('button')).some(button => button.textContent.includes('自定义选区截图') && !button.disabled));
      assert.deepEqual(await desktop.evaluate(({ BrowserWindow, globalShortcut }) => ({ count: BrowserWindow.getAllWindows().length, visible: BrowserWindow.getAllWindows()[0].isVisible(), escape: globalShortcut.isRegistered('Escape') })), { count: 1, visible: true, escape: false });
    }
    const clipboardInfo = () => desktop.evaluate(async ({ clipboard, nativeImage }) => {
      const item = (await clipboard.read()).find(item => item.types.includes('image/png'));
      const image = item ? nativeImage.createFromBuffer(Buffer.from(await (await item.getType('image/png')).arrayBuffer())) : nativeImage.createEmpty();
      const size = image.getSize();
      const samples = image.isEmpty() ? [] : [[0,0], [size.width-1,0], [0,size.height-1], [size.width-1,size.height-1], [Math.floor(size.width/2),Math.floor(size.height/2)]].map(([x,y]) => [...image.crop({ x, y, width: 1, height: 1 }).toBitmap()].slice(0,3).reverse());
      return { ...size, samples, hash: Buffer.from(await crypto.subtle.digest('SHA-256', image.toPNG())).toString('hex') };
    });
    let overlay = await openRegion();
    const dimensions = await overlay.evaluate(() => ({ w: innerWidth, h: innerHeight, nativeW: document.querySelector('#screen').width, nativeH: document.querySelector('#screen').height }));
    const start = { x: Math.floor(dimensions.w * 0.1), y: Math.floor(dimensions.h * 0.2) };
    const end = { x: Math.floor(dimensions.w * 0.3), y: Math.floor(dimensions.h * 0.5) };
    await overlay.mouse.move(start.x, start.y); await overlay.mouse.down(); await overlay.mouse.move(end.x, end.y, { steps: 8 });
    assert.equal(await overlay.locator('#region-selection').isVisible(), true);
    await overlay.mouse.up().catch(error => { if (!overlay.isClosed()) throw error; });
    await page.mouse.up(); await restored();
    const first = await clipboardInfo();
    assert.equal(first.width, Math.round(end.x / dimensions.w * dimensions.nativeW) - Math.round(start.x / dimensions.w * dimensions.nativeW));
    assert.equal(first.height, Math.round(end.y / dimensions.h * dimensions.nativeH) - Math.round(start.y / dimensions.h * dimensions.nativeH));
    assert.ok(first.samples.every(rgb => JSON.stringify(rgb) === '[42,123,195]'), 'image contains source pixels, not mask or borders');
    // Verify actual Ctrl+V exposes a PNG image, rather than a text data URL.
    await page.evaluate(() => { const node = document.createElement('div'); node.id = 'paste-test'; node.contentEditable = 'true'; document.body.appendChild(node); globalThis.__pasteResult = null; node.addEventListener('paste', e => { e.preventDefault(); globalThis.__pasteResult = Array.from(e.clipboardData.items).map(item => ({ kind: item.kind, type: item.type })); }); node.focus(); });
    await page.keyboard.press('Control+V');
    await page.waitForFunction(() => globalThis.__pasteResult !== null);
    assert.ok((await page.evaluate(() => globalThis.__pasteResult)).some(item => item.kind === 'file' && item.type === 'image/png'));
    await page.evaluate(() => document.getElementById('paste-test').remove());
    // Preview crop also auto-copies on mouse release.
    const canvas = view.locator('canvas');
    await canvas.scrollIntoViewIfNeeded();
    const bounds = await canvas.boundingBox();
    await page.mouse.move(bounds.x + bounds.width * 0.2, bounds.y + bounds.height * 0.2); await page.mouse.down();
    await page.mouse.move(bounds.x + bounds.width * 0.6, bounds.y + bounds.height * 0.6, { steps: 6 }); await page.mouse.up();
    await page.waitForFunction(() => document.querySelector('.toast')?.textContent.includes('选区已复制'));
    const cropped = await clipboardInfo();
    assert.ok(cropped.width < first.width && cropped.height < first.height && cropped.width > 1);
    assert.ok(cropped.samples.every(rgb => JSON.stringify(rgb) === '[42,123,195]'));
    await view.getByRole('button', { name: '清除选区', exact: true }).click();
    await view.getByRole('button', { name: '复制截图', exact: true }).click();
    assert.equal((await clipboardInfo()).hash, first.hash);
    // Reverse drag on the red half verifies both direction and exact source selection.
    overlay = await openRegion();
    await overlay.mouse.move(dimensions.w * 0.85, dimensions.h * 0.5); await overlay.mouse.down();
    await overlay.mouse.move(dimensions.w * 0.65, dimensions.h * 0.2, { steps: 6 });
    await overlay.mouse.up().catch(error => { if (!overlay.isClosed()) throw error; }); await page.mouse.up(); await restored();
    const red = await clipboardInfo(); assert.ok(red.samples.every(rgb => JSON.stringify(rgb) === '[231,76,60]'));
    // Tiny selection must keep the overlay and the clipboard unchanged.
    overlay = await openRegion();
    await overlay.mouse.click(100,100);
    assert.equal(overlay.isClosed(), false); assert.equal((await clipboardInfo()).hash, red.hash);
    await overlay.keyboard.press('Escape').catch(error => { if (!overlay.isClosed()) throw error; }); await page.keyboard.up('Escape'); await restored();
    assert.equal((await clipboardInfo()).hash, red.hash);
    overlay = await openRegion();
    await overlay.mouse.click(100,100,{button:'right'}).catch(error => { if (!overlay.isClosed()) throw error; }); await page.mouse.up({button:'right'}); await restored();
    assert.equal((await clipboardInfo()).hash, red.hash);
    await assert.rejects(page.evaluate(() => window.devdesk.copyImage('not-png')), /PNG/);
    await button.scrollIntoViewIfNeeded();
    await page.screenshot({ path: path.join(artifacts, 'capture-updated.png'), fullPage: true });
    assert.deepEqual(errors, []);
    const result = { success: true, checkedAt: new Date().toISOString(), packaged: !!process.env.DEVDESK_EXECUTABLE, scaleFactor: primary.scaleFactor, selectedSize: { width: first.width, height: first.height }, checks: ['real external desktop region', 'automatic image clipboard and Ctrl+V paste', 'source pixels without selection decorations', 'reverse drag', 'preview selection auto-copy', 'manual copy', 'tiny region and cancellation preserve clipboard', 'restore window and release Escape'] };
    fs.writeFileSync(path.join(artifacts,'screenshot-result.json'), JSON.stringify(result,null,2)); console.log(JSON.stringify(result,null,2));
  } finally {
    if (desktop && savedClipboard) await desktop.evaluate(async ({ clipboard }) => { if (globalThis.__savedClipboard.length) await clipboard.write(globalThis.__savedClipboard); else clipboard.clear(); delete globalThis.__savedClipboard; }).catch(() => {});
    if (desktopProcess?.exitCode === null) {
      await desktop.evaluate(({ app }) => app.exit()).catch(() => {});
      await new Promise(resolve => { if (desktopProcess.exitCode !== null) resolve(); else desktopProcess.once('exit', resolve); });
      await desktop.close().catch(() => {});
    }
    if (swatches?.exitCode === null) await new Promise(resolve => { const kill = spawn('taskkill',['/PID',String(swatches.pid),'/T','/F'],{stdio:'ignore'}); kill.once('exit',resolve); kill.once('error',resolve); });
    fs.rmSync(profile,{recursive:true,force:true,maxRetries:3,retryDelay:200});
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
