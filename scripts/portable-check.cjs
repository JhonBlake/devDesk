const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { createHash } = require('node:crypto');

const root = path.resolve(__dirname, '..');
const artifact = process.env.DEVDESK_PORTABLE_EXECUTABLE || path.join(root, 'release', 'final', `DevDesk-${require('../package.json').version}-Windows-x64.exe`);
const artifacts = path.join(root, 'tests', 'artifacts');
fs.mkdirSync(artifacts, { recursive: true });
const fixture = fs.mkdtempSync(path.join(artifacts, 'portable-check-'));
const executable = path.join(fixture, 'DevDesk.exe');
fs.copyFileSync(artifact, executable);
const dataDir = path.join(fixture, 'data');
const activeFile = path.join(dataDir, 'runtime', 'DevToolsActivePort');
const env = { ...process.env };
for (const key of ['DEVDESK_TEST_DATA', 'ELECTRON_RUN_AS_NODE', 'PORTABLE_EXECUTABLE_DIR', 'PORTABLE_EXECUTABLE_FILE']) delete env[key];
let child, browser, exited;

async function launch() {
  fs.rmSync(activeFile, { force: true });
  let watcher, timer;
  const endpointReady = new Promise((resolve, reject) => {
    const check = () => {
      try {
        const [port, endpoint] = fs.readFileSync(activeFile, 'utf8').trim().split(/\r?\n/);
        if (/^\d+$/.test(port) && endpoint?.startsWith('/devtools/browser/')) {
          resolve(`http://127.0.0.1:${port}`);
        }
      } catch (error) { if (!['ENOENT', 'EBUSY', 'EPERM'].includes(error.code)) reject(error); }
    };
    watcher = fs.watch(fixture, { recursive: true }, check);
    watcher.on('error', reject);
    timer = setTimeout(() => reject(new Error('Portable launcher did not expose its test debugging endpoint within 120 seconds')), 120000);
    const args = ['--remote-debugging-port=0'];
    if (process.env.DEVDESK_LOW_MEMORY === '1') args.push('--disable-gpu', '--js-flags=--max-old-space-size=256');
    child = spawn(executable, args, { env, stdio: 'ignore' });
    child.once('error', reject);
    child.once('exit', code => reject(new Error(`Portable launcher exited before connection: ${code}`)));
    exited = new Promise(resolveExit => child.once('exit', code => resolveExit(code)));
    check();
  });
  let endpoint;
  try { endpoint = await endpointReady; } finally { watcher?.close(); clearTimeout(timer); }
  browser = await chromium.connectOverCDP(endpoint);
  const context = browser.contexts()[0];
  const page = context.pages()[0] || await context.waitForEvent('page');
  await page.waitForSelector('.app-shell');
  const info = await page.evaluate(() => window.devdesk.info());
  assert.equal(path.resolve(info.dataDir).toLowerCase(), dataDir.toLowerCase(), 'data must be beside the portable EXE, not the temporary extracted app');
  assert.equal(info.offline, true);
  return page;
}

async function close() {
  // Send the same native WM_CLOSE request as clicking the title-bar X.
  // Test the user's native close path rather than a renderer JavaScript close.
  await new Promise((resolve, reject) => {
    const script = `$ErrorActionPreference='Stop'; $closed=$false; Get-CimInstance Win32_Process -Filter 'ParentProcessId=${child.pid}' | ForEach-Object { $p=Get-Process -Id $_.ProcessId -ErrorAction SilentlyContinue; if ($p -and $p.MainWindowHandle -ne 0) { $closed=$p.CloseMainWindow() -or $closed } }; if (-not $closed) { throw 'No portable child window accepted WM_CLOSE' }`;
    const closer = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { stdio: ['ignore', 'pipe', 'pipe'] });
    let output = '';
    closer.stdout.on('data', chunk => { output += chunk; });
    closer.stderr.on('data', chunk => { output += chunk; });
    closer.once('error', reject);
    closer.once('exit', code => code === 0 ? resolve() : reject(new Error(output || `Native close command failed: ${code}`)));
  });
  let timer;
  try {
    const code = await Promise.race([exited, new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('Portable launcher failed to exit cleanly')), 30000); })]);
    assert.equal(code, 0, 'portable launcher exit code');
  } finally { clearTimeout(timer); }
  await browser?.close().catch(() => {});
  browser = null;
  child = null;
}

(async () => {
  try {
    let page = await launch();
    assert.equal(await page.evaluate(() => typeof window.require), 'undefined');
    assert.equal(await page.evaluate(() => fetch('https://example.com').then(() => false).catch(() => true)), true);
    assert.equal((await page.evaluate(() => window.devdesk.run('hash', { text: 'abc', algorithm: 'md5', encoding: 'hex' }))).output, '900150983cd24fb0d6963f7d28e17f72');
    await page.locator('.nav-item', { hasText: '颜色助手' }).click();
    const pickerPage = page.context().waitForEvent('page');
    await page.getByRole('button', { name: '屏幕取色（应用外）', exact: true }).click();
    const overlay = await pickerPage;
    await overlay.waitForSelector('body[data-ready="true"]');
    await overlay.keyboard.press('Escape').catch(error => { if (!overlay.isClosed()) throw error; });
    await page.keyboard.up('Escape');
    await page.getByRole('button', { name: '屏幕取色（应用外）', exact: true }).waitFor();
    await page.locator('.nav-item', { hasText: '每日工作' }).click();
    const notes = page.locator('textarea[aria-label$="的笔记"]');
    await notes.waitFor({ state: 'visible' });
    await page.waitForFunction(() => !document.querySelector('textarea[aria-label$="的笔记"]').disabled);
    const text = `Portable close-save verification ${Date.now()}`;
    await notes.fill('Initial portable persistence check');
    await page.getByRole('button', { name: '立即保存', exact: true }).click();
    await page.getByText('全部更改已保存', { exact: true }).waitFor();
    assert.ok(fs.existsSync(path.join(dataDir, 'notes.json')), 'manual save must write notes beside EXE');
    await notes.fill(text);
    assert.equal(await notes.inputValue(), text);
    const ideaDraft = page.getByLabel('快速记录灵感', { exact: true });
    await page.waitForFunction(() => !document.querySelector('[aria-label="快速记录灵感"]').disabled);
    await ideaDraft.fill('Portable 灵感条目');
    await page.getByRole('button', { name: '添加灵感', exact: true }).click();
    await page.getByText('Portable 灵感条目', { exact: true }).waitFor();
    await ideaDraft.fill('Portable 关闭前草稿');
    assert.equal((await page.evaluate(() => window.devdesk.run('cron', { expression: '*/5 * * * *', dialect: 'linux', timezone: 'utc', start: '2026-11-18T00:00:00Z', count: 1 }))).next[0].iso, '2026-11-18T00:05:00.000Z');
    console.log('Before close:', await page.locator('[aria-live="polite"]').allTextContents());
    await close();
    const stored = JSON.parse(fs.readFileSync(path.join(dataDir, 'notes.json'), 'utf8'));
    assert.ok(Object.values(stored.entries).includes(text), 'closing must flush latest note');
    const ideas = JSON.parse(fs.readFileSync(path.join(dataDir, 'ideas.json'), 'utf8'));
    assert.equal(ideas.draft, 'Portable 关闭前草稿');
    assert.deepEqual(ideas.items.map(item => item.content), ['Portable 灵感条目']);
    page = await launch();
    await page.locator('.nav-item', { hasText: '每日工作' }).click();
    await page.waitForFunction(expected => document.querySelector('textarea[aria-label$="的笔记"]')?.value === expected, text);
    await page.waitForFunction(() => document.querySelector('[aria-label="快速记录灵感"]')?.value === 'Portable 关闭前草稿');
    await page.getByText('Portable 灵感条目', { exact: true }).waitFor();
    await close();
    const result = {
      success: true,
      checkedAt: new Date().toISOString(),
      artifact,
      bytes: fs.statSync(artifact).size,
      sha256: createHash('sha256').update(fs.readFileSync(artifact)).digest('hex'),
      checks: ['portable extraction and launch', 'ASAR worker dependency loading', 'native-resolution color picker overlay and cancellation', 'offline network guard', 'data beside portable EXE without test path override', 'close flush', 'note persisted across relaunch', 'independent idea item and draft persisted beside EXE across relaunch', 'new Cron ASAR worker loading', 'clean process exit']
    };
    fs.writeFileSync(path.join(artifacts, 'portable-result.json'), JSON.stringify(result, null, 2));
    console.log(JSON.stringify(result, null, 2));
  } finally {
    if (child?.exitCode === null) {
      await browser?.close().catch(() => {});
      await new Promise(resolve => {
        const killer = spawn('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
        killer.once('exit', resolve); killer.once('error', resolve);
      });
      if (child.exitCode === null) {
        let timer;
        await Promise.race([exited, new Promise(resolve => { timer = setTimeout(resolve, 5000); })]);
        clearTimeout(timer);
      }
    }
    if (!child || child.exitCode !== null) fs.rmSync(fixture, { recursive: true, force: true, maxRetries: 3, retryDelay: 200 });
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
