'use strict';
const { _electron: electron } = require('playwright');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const assert = require('node:assert/strict');
const { promisify } = require('node:util');
const execFile = promisify(require('node:child_process').execFile);
const root = path.resolve(__dirname, '..');
const result = { success: false, checks: [] };
let desktop, child, profile;
function within(promise, ms) {
  let timer;
  return Promise.race([promise, new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('Timed out')), ms); })]).finally(() => clearTimeout(timer));
}
(async () => {
  try {
    profile = fs.mkdtempSync(path.join(os.tmpdir(), 'devdesk-jwt-check-'));
    const env = { ...process.env, DEVDESK_TEST_DATA: profile };
    delete env.ELECTRON_RUN_AS_NODE;
    desktop = await electron.launch({ executablePath: process.env.DEVDESK_EXECUTABLE || require('electron'), args: process.env.DEVDESK_EXECUTABLE ? [] : [root], cwd: root, env });
    child = desktop.process();
    const page = await desktop.firstWindow();
    page.setDefaultTimeout(15000);
    await page.locator('.app-shell').waitFor();
    await page.locator('.nav-item').filter({ hasText: 'JWT 工具' }).click();
    const panel = page.locator('.jwt-tool');
    const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
    const payload = Buffer.from(JSON.stringify({ sub: 'synthetic-user', name: '布局验收', roles: ['reader', 'tester'], note: '仅合成数据' })).toString('base64url');
    await panel.locator('.jwt-main-input').fill(`${header}.${payload}.c3ludGhldGlj`);
    await panel.getByRole('button', { name: '解析 JWT', exact: true }).click();
    await page.waitForFunction(() => !!document.querySelector('.jwt-tool .output-pane textarea').value);
    assert.equal(await panel.getByRole('alert').count(), 0);
    for (const [width, height] of [[1440, 960], [1060, 700]]) {
      await desktop.evaluate(({ BrowserWindow }, size) => BrowserWindow.getAllWindows()[0].setSize(...size), [width, height]);
      await page.waitForFunction(() => [...document.querySelectorAll('.jwt-main-input,.jwt-tool .output-pane textarea')].every(node => node.getBoundingClientRect().height >= 360));
      const metrics = await panel.evaluate(node => {
        const input = node.querySelector('.jwt-main-input'), out = node.querySelector('.output-pane textarea');
        return { input: input.getBoundingClientRect().height, output: out.getBoundingClientRect().height, resizable: getComputedStyle(input).resize === 'vertical' && getComputedStyle(out).resize === 'vertical', overflow: document.documentElement.scrollWidth > window.innerWidth };
      });
      assert.ok(metrics.input >= 360 && metrics.output >= 360);
      assert.equal(metrics.resizable, true);
      assert.equal(metrics.overflow, false);
      result.checks.push({ window: `${width}x${height}`, ...metrics });
    }
    await panel.getByRole('button', { name: '生成', exact: true }).click();
    assert.ok((await panel.locator('.jwt-main-input').boundingBox()).height >= 360);
    assert.equal(await panel.locator('textarea').count(), 4);
    await panel.getByRole('button', { name: '解析', exact: true }).click();
    await panel.getByRole('button', { name: '解析 JWT', exact: true }).click();
    await page.waitForFunction(() => !!document.querySelector('.jwt-tool .output-pane textarea').value);
    await desktop.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1440, 960));
    fs.mkdirSync(path.join(root, 'tests/artifacts'), { recursive: true });
    await panel.screenshot({ path: path.join(root, 'tests/artifacts/jwt-updated.png') });
    result.success = true;
  } finally {
    if (desktop) {
      const exited = child.exitCode !== null ? Promise.resolve() : new Promise(resolve => child.once('exit', resolve));
      await within(desktop.evaluate(({ app }) => app.exit(0)), 5000).catch(() => {});
      try { await within(exited, 10000); }
      catch { await execFile('taskkill.exe', ['/PID', String(child.pid), '/T', '/F']); await within(exited, 10000); }
    }
    if (profile) fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
  console.log(JSON.stringify(result, null, 2));
})().catch(error => { console.error(error); process.exitCode = 1; });
