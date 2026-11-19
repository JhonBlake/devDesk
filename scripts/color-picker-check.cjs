const { _electron: electron } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const root = path.resolve(__dirname, '..');
const artifacts = path.join(root, 'tests', 'artifacts');
fs.mkdirSync(artifacts, { recursive: true });
const profile = fs.mkdtempSync(path.join(artifacts, 'color-picker-profile-'));
let desktop, desktopProcess, swatches;
const errors = [];

async function showExternalSwatches() {
  // A separate Windows Forms process, not an Electron page or test-injected screenshot.
  const script = `Add-Type -AssemblyName System.Windows.Forms; Add-Type -AssemblyName System.Drawing; [System.Windows.Forms.Application]::EnableVisualStyles(); $form=New-Object System.Windows.Forms.Form; $form.Text='DevDesk external color test'; $form.FormBorderStyle='None'; $form.StartPosition='Manual'; $form.TopMost=$true; $form.Bounds=[System.Windows.Forms.Screen]::PrimaryScreen.Bounds; $form.BackColor=[System.Drawing.Color]::FromArgb(42,123,195); $panel=New-Object System.Windows.Forms.Panel; $panel.Dock='Right'; $panel.Width=[int]($form.Width/2); $panel.BackColor=[System.Drawing.Color]::FromArgb(231,76,60); $form.Controls.Add($panel); $form.Add_Shown({[Console]::WriteLine('READY')}); [System.Windows.Forms.Application]::Run($form)`;
  await new Promise((resolve, reject) => {
    swatches = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { stdio: ['ignore', 'pipe', 'pipe'] });
    let output = '', error = '';
    const timer = setTimeout(() => reject(new Error(`External test window timeout: ${error}`)), 30000);
    swatches.stdout.on('data', data => { output += data; if (output.includes('READY')) { clearTimeout(timer); resolve(); } });
    swatches.stderr.on('data', data => { error += data; });
    swatches.once('error', e => { clearTimeout(timer); reject(e); });
    swatches.once('exit', code => { clearTimeout(timer); reject(new Error(`External test window exited ${code}: ${error}`)); });
  });
}

(async () => {
  try {
    await showExternalSwatches();
    const args = process.env.DEVDESK_EXECUTABLE ? [] : [root];
    if (process.env.DEVDESK_TEST_SCALE) args.push(`--force-device-scale-factor=${Number(process.env.DEVDESK_TEST_SCALE)}`);
    if (process.env.DEVDESK_LOW_MEMORY === '1') args.push('--disable-gpu', '--js-flags=--max-old-space-size=256');
    desktop = await electron.launch({ executablePath: process.env.DEVDESK_EXECUTABLE || require('electron'), args, env: { ...process.env, ELECTRON_RUN_AS_NODE: undefined, DEVDESK_TEST_DATA: profile } });
    desktopProcess = desktop.process();
    const page = await desktop.firstWindow();
    page.on('pageerror', e => errors.push(e.message));
    await page.waitForSelector('.app-shell');
    await desktop.evaluate(({ BrowserWindow }) => { const win = BrowserWindow.getAllWindows()[0]; win.setAlwaysOnTop(true); win.show(); win.focus(); });
    await page.locator('.nav-item', { hasText: '颜色助手' }).click();
    const hex = page.locator('.tool-view:not([hidden]) input.code').nth(0);
    const button = page.getByRole('button', { name: '屏幕取色（应用外）', exact: true });
    const displays = await desktop.evaluate(({ screen }) => ({ count: screen.getAllDisplays().length, primary: screen.getPrimaryDisplay() }));

    async function openPicker() {
      const newWindow = desktop.waitForEvent('window');
      await button.click();
      await Promise.race([newWindow, page.getByText('屏幕取色失败：', { exact: false }).waitFor({ state: 'visible', timeout: 30000 }).then(async () => { throw new Error(await page.getByText('屏幕取色失败：', { exact: false }).textContent()); })]);
      await page.waitForFunction(() => document.querySelector('.tool-view:not([hidden]) button.btn.primary')?.disabled);
      // Await the main process's complete set of ready overlays, not just first-window creation.
      await desktop.evaluate(async ({ BrowserWindow }, count) => {
        const ready = () => {
          const overlays = BrowserWindow.getAllWindows().filter(win => win.webContents.getURL().endsWith('/color-picker.html'));
          return overlays.length === count && overlays.every(win => win.isVisible());
        };
        if (ready()) return;
        await new Promise((resolve, reject) => {
          const timer = setTimeout(() => { clearInterval(interval); reject(new Error('Overlays not ready')); }, 20000);
          const interval = setInterval(() => { if (ready()) { clearTimeout(timer); clearInterval(interval); resolve(); } }, 50);
        });
      }, displays.count);
      const overlays = desktop.windows().filter(win => win.url().endsWith('/color-picker.html'));
      assert.equal(overlays.length, displays.count);
      for (const overlay of overlays) {
        overlay.on('pageerror', e => errors.push(e.message));
        await overlay.waitForSelector('body[data-ready="true"]');
        assert.equal(await overlay.evaluate(() => typeof window.require), 'undefined');
        assert.equal(await overlay.evaluate(() => typeof window.devdesk), 'undefined');
      }
      assert.equal(await desktop.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find(win => win.webContents.getURL().endsWith('/index.html')).isVisible()), false);
      let target;
      for (const overlay of overlays) {
        const bounds = await overlay.evaluate(() => ({ x: screenX, y: screenY }));
        if (bounds.x === displays.primary.bounds.x && bounds.y === displays.primary.bounds.y) target = overlay;
      }
      assert.ok(target, 'primary display overlay exists');
      return target;
    }
    async function restored() {
      await button.waitFor({ state: 'visible' });
      await page.waitForFunction(() => !document.querySelector('.tool-view:not([hidden]) button.btn.primary')?.disabled);
      const state = await desktop.evaluate(({ BrowserWindow, globalShortcut }) => ({ windows: BrowserWindow.getAllWindows().length, visible: BrowserWindow.getAllWindows()[0].isVisible(), escapeRegistered: globalShortcut.isRegistered('Escape') }));
      assert.deepEqual(state, { windows: 1, visible: true, escapeRegistered: false });
    }

    let overlay = await openPicker();
    let size = await overlay.evaluate(() => ({ width: innerWidth, height: innerHeight }));
    await overlay.mouse.move(size.width * 0.15, size.height * 0.3);
    const preview = await overlay.locator('#hex').textContent();
    if (preview !== '#2A7BC3') {
      const frame = await overlay.evaluate(() => window.screenPicker.frame());
      console.log('Color diagnostic:', JSON.stringify({ display: displays.primary, overlay: size, preview, image: await desktop.evaluate(({ nativeImage }, dataUrl) => { const image = nativeImage.createFromDataURL(dataUrl); const size = image.getSize(); return { size, pixel: [...image.crop({ x: Math.floor(size.width * 0.15), y: Math.floor(size.height * 0.3), width: 1, height: 1 }).toBitmap()] }; }, frame.dataUrl) }));
    }
    assert.equal(preview, '#2A7BC3', 'magnifier reads actual external blue swatch');
    await overlay.mouse.click(size.width * 0.15, size.height * 0.3).catch(error => { if (!overlay.isClosed()) throw error; });
    await page.mouse.up();
    await restored();
    assert.equal(await hex.inputValue(), '#2A7BC3', 'selected external blue pixel reaches color UI');

    overlay = await openPicker();
    size = await overlay.evaluate(() => ({ width: innerWidth, height: innerHeight }));
    await overlay.mouse.click(size.width * 0.85, size.height * 0.3).catch(error => { if (!overlay.isClosed()) throw error; });
    await page.mouse.up();
    await restored();
    assert.equal(await hex.inputValue(), '#E74C3C', 'external red selected after reopening picker');

    overlay = await openPicker();
    await overlay.keyboard.press('Escape').catch(error => { if (!overlay.isClosed()) throw error; });
    // The overlay closes on keydown, so release the automation key on the surviving page.
    await page.keyboard.up('Escape');
    await restored();
    assert.equal(await hex.inputValue(), '#E74C3C', 'Escape preserves previous color');

    overlay = await openPicker();
    await overlay.mouse.click(100, 100, { button: 'right' }).catch(error => { if (!overlay.isClosed()) throw error; });
    await page.mouse.up({ button: 'right' });
    await restored();
    assert.equal(await hex.inputValue(), '#E74C3C', 'right click cancels without changing color');

    assert.deepEqual(errors, []);
    await page.screenshot({ path: path.join(artifacts, 'color-updated.png'), fullPage: true });
    const result = { success: true, checkedAt: new Date().toISOString(), packaged: !!process.env.DEVDESK_EXECUTABLE, physicalDisplaysTested: displays.count, scaleFactor: displays.primary.scaleFactor, checks: ['separate Windows Forms app pixel capture', 'two exact RGB samples', 'magnifier matches selected pixel', 'main hidden during capture', 'Escape and right-click cancellation', 'main restored and overlays/shortcut cleaned', 'sandboxed overlay'] };
    fs.writeFileSync(path.join(artifacts, 'color-picker-result.json'), JSON.stringify(result, null, 2));
    console.log(JSON.stringify(result, null, 2));
  } finally {
    if (desktopProcess?.exitCode === null) await desktop.close().catch(() => {});
    if (swatches && swatches.exitCode === null) await new Promise(resolve => {
      const killer = spawn('taskkill', ['/PID', String(swatches.pid), '/T', '/F'], { stdio: 'ignore' });
      killer.once('exit', resolve); killer.once('error', resolve);
    });
    fs.rmSync(profile, { recursive: true, force: true, maxRetries: 3, retryDelay: 200 });
  }
})().catch(e => { console.error(e); process.exitCode = 1; });
