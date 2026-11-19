'use strict';
// Build a standard, unencrypted folder ZIP from the verified Windows app.
// Verify the actual extracted files and normal app-adjacent data path. GUI checks
// use only a disposable directory, do not touch the clipboard, and close only our PIDs.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { spawn, execFile } = require('node:child_process');
const { promisify } = require('node:util');
const { performance } = require('node:perf_hooks');
const { chromium } = require('playwright');
const asar = require('@electron/asar');
const exec = promisify(execFile);
const root = path.resolve(__dirname, '..');
const version = require('../package.json').version;
const source = path.join(root, `release/${version}-verified/win-unpacked`);
const portable = path.join(root, `release/${version}-verified/DevDesk-${version}-Windows-x64.exe`);
const artifacts = path.join(root, 'tests/artifacts');
const output = path.join(root, `release/final/DevDesk-${version}-Windows-x64-FastStart.zip`);
const checking = process.argv.includes('--check');
assert.ok(process.argv.slice(2).every(arg => arg === '--check'), 'Only --check is supported');
const report = { success: false, version, output, checks: [], timings: {}, cleanup: {} };
const env = { ...process.env };
for (const key of ['DEVDESK_TEST_DATA', 'ELECTRON_RUN_AS_NODE', 'PORTABLE_EXECUTABLE_DIR', 'PORTABLE_EXECUTABLE_FILE', 'PORTABLE_EXECUTABLE_APP_FILENAME']) delete env[key];
let temporary, active;
const hash = file => createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const quotePS = value => "'" + value.replace(/'/g, "''") + "'";
async function powershell(script) {
  return exec('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `$ErrorActionPreference='Stop'; ${script}`], { timeout: 180000, maxBuffer: 1024 * 1024 });
}
function inventory(directory, prefix = '') {
  const result = new Map();
  for (const entry of fs.readdirSync(path.join(directory, prefix), { withFileTypes: true })) {
    const relative = prefix ? `${prefix}/${entry.name}` : entry.name;
    assert.ok(!entry.isSymbolicLink(), `Do not package symbolic links: ${relative}`);
    if (!prefix) assert.ok(!/^(data|tests|scripts|\.env)$/i.test(entry.name), `Do not package user data: ${relative}`);
    if (entry.isDirectory()) {
      for (const [key, value] of inventory(directory, relative)) result.set(key, value);
    } else {
      assert.ok(entry.isFile(), `Unsupported entry: ${relative}`);
      result.set(relative, hash(path.join(directory, relative)));
    }
  }
  return result;
}
function compareFiles(expected, directory) {
  const actual = inventory(directory);
  assert.equal(actual.size, expected.size, 'Extracted file count must match the verified application');
  for (const [file, digest] of expected) assert.equal(actual.get(file), digest, `Extracted file changed: ${file}`);
}
function waitExit(child, timeout = 20000) {
  if (child.exitCode !== null || child.signalCode !== null) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const done = () => { clearTimeout(timer); resolve(); };
    const timer = setTimeout(() => { child.removeListener('exit', done); reject(new Error('Test application did not exit')); }, timeout);
    child.once('exit', done);
  });
}
async function launch(executable, kind) {
  assert.equal(active, undefined, 'GUI tests must be serial');
  const directory = path.dirname(executable), dataDir = path.join(directory, 'data');
  const portFile = path.join(dataDir, 'runtime/DevToolsActivePort');
  fs.rmSync(portFile, { force: true });
  let watcher, timer;
  const started = performance.now();
  const endpoint = await new Promise((resolve, reject) => {
    const check = () => {
      try {
        const [port, suffix] = fs.readFileSync(portFile, 'utf8').trim().split(/\r?\n/);
        if (/^\d+$/.test(port) && suffix?.startsWith('/devtools/browser/')) resolve(`http://127.0.0.1:${port}`);
      } catch (error) { if (!['ENOENT', 'EBUSY', 'EPERM'].includes(error.code)) reject(error); }
    };
    watcher = fs.watch(directory, { recursive: true }, check);
    watcher.on('error', reject);
    timer = setTimeout(() => reject(new Error(`${kind}: no debugging endpoint after 90 seconds`)), 90000);
    const child = spawn(executable, ['--remote-debugging-port=0'], { env, stdio: 'ignore' });
    active = { child, kind, dataDir };
    child.once('error', reject);
    child.once('exit', code => reject(new Error(`${kind}: exited before ready (${code})`)));
    check();
  }).finally(() => { watcher?.close(); clearTimeout(timer); });
  active.browser = await chromium.connectOverCDP(endpoint);
  const context = active.browser.contexts()[0];
  const page = context.pages()[0] || await context.waitForEvent('page');
  active.page = page;
  page.setDefaultTimeout(20000);
  page.on('pageerror', error => { (report.rendererErrors ||= []).push(error.message); });
  await page.waitForSelector('.workspace-scroll');
  await page.waitForFunction(() => !document.hidden && document.querySelectorAll('.nav-item').length === 18);
  (report.timings[kind] ||= []).push(Math.round(performance.now() - started));
  const info = await page.evaluate(() => window.devdesk.info());
  assert.equal(path.resolve(info.dataDir).toLowerCase(), dataDir.toLowerCase());
  assert.equal(info.version, version);
  assert.equal(info.offline, true);
  return page;
}
async function close() {
  const { child, kind, browser } = active;
  // WM_CLOSE exercises the actual save handshake, not app.exit or finishClose.
  const targets = kind === 'singleExe'
    ? `Get-CimInstance Win32_Process -Filter 'ParentProcessId=${child.pid}' | ForEach-Object { Get-Process -Id $_.ProcessId -ErrorAction SilentlyContinue }`
    : `Get-Process -Id ${child.pid} -ErrorAction Stop`;
  await powershell(`$closed=$false; ${targets} | ForEach-Object { if ($_.MainWindowHandle -ne 0) { $closed=$_.CloseMainWindow() -or $closed } }; if (-not $closed) { throw 'No test window accepted WM_CLOSE' }`);
  await waitExit(child);
  assert.equal(child.exitCode, 0);
  await browser.close().catch(() => {});
  active = undefined;
}
(async () => {
  assert.equal(process.platform, 'win32', 'This verification requires Windows');
  assert.equal(fs.existsSync(output), checking, checking ? 'ZIP release to verify is missing' : 'Refuse to overwrite an existing release');
  const manifest = JSON.parse(asar.extractFile(path.join(source, 'resources/app.asar'), 'package.json').toString());
  assert.equal(manifest.version, version);
  const expected = inventory(source);
  assert.ok(expected.has('DevDesk.exe') && expected.has('resources/app.asar') && expected.has('LICENSE.electron.txt'));
  const portableHash = fs.existsSync(portable) ? hash(portable) : null;
  temporary = fs.mkdtempSync(path.join(artifacts, '.zip-release-'));
  try {
    const zip = checking ? output : path.join(temporary, 'release.zip');
    if (!checking) {
      const staged = path.join(temporary, 'DevDesk');
      fs.cpSync(source, staged, { recursive: true });
      compareFiles(expected, staged);
      await powershell(`Add-Type -AssemblyName System.IO.Compression.FileSystem; [IO.Compression.ZipFile]::CreateFromDirectory(${quotePS(staged)}, ${quotePS(zip)}, [IO.Compression.CompressionLevel]::Optimal, $true)`);
      console.log('ZIP created: standard ZIP, top-level DevDesk folder, no data directory.');
    }
    const extracted = path.join(temporary, 'extracted');
    await powershell(`Add-Type -AssemblyName System.IO.Compression.FileSystem; [IO.Compression.ZipFile]::ExtractToDirectory(${quotePS(zip)}, ${quotePS(extracted)})`);
    assert.deepEqual(fs.readdirSync(extracted), ['DevDesk']);
    const appDir = path.join(extracted, 'DevDesk');
    compareFiles(expected, appDir);
    assert.equal(fs.existsSync(path.join(appDir, 'data')), false);
    report.fileCount = expected.size;
    report.uncompressedBytes = [...expected.keys()].reduce((total, file) => total + fs.statSync(path.join(source, file)).size, 0);
    report.checks.push('complete verified application, runtime and licenses; standard ZIP round-trip byte equality; no user data');
    console.log('Extracted application verified; checking first launch and normal data persistence.');

    const executable = path.join(appDir, 'DevDesk.exe');
    let page = await launch(executable, 'folderZip');
    assert.equal(await page.evaluate(() => typeof window.require), 'undefined');
    assert.equal(await page.evaluate(() => fetch('https://example.com').then(() => false).catch(() => true)), true);
    assert.equal((await page.evaluate(() => window.devdesk.run('hash', { text: 'abc', algorithm: 'md5', encoding: 'hex' }))).output, '900150983cd24fb0d6963f7d28e17f72');
    await page.locator('.nav-item', { hasText: '每日工作' }).click();
    const note = 'ZIP 解压即用版：关闭时保存验证';
    const idea = 'ZIP 灵感条目';
    const draft = 'ZIP 关闭前未添加的灵感草稿';
    await page.waitForFunction(() => !document.querySelector('textarea[aria-label$="的笔记"]')?.disabled && !document.querySelector('[aria-label="快速记录灵感"]')?.disabled);
    await page.locator('textarea[aria-label$="的笔记"]').fill(note);
    await page.getByLabel('快速记录灵感', { exact: true }).fill(idea);
    await page.getByRole('button', { name: '添加灵感', exact: true }).click();
    await page.getByText(idea, { exact: true }).waitFor();
    await page.getByLabel('快速记录灵感', { exact: true }).fill(draft);
    await close();
    const dataDir = path.join(appDir, 'data');
    assert.ok(Object.values(JSON.parse(fs.readFileSync(path.join(dataDir, 'notes.json'), 'utf8')).entries).includes(note));
    const ideas = JSON.parse(fs.readFileSync(path.join(dataDir, 'ideas.json'), 'utf8'));
    assert.equal(ideas.draft, draft);
    assert.deepEqual(ideas.items.map(item => item.content), [idea]);
    page = await launch(executable, 'folderZip');
    await page.locator('.nav-item', { hasText: '每日工作' }).click();
    await page.waitForFunction(expected => document.querySelector('textarea[aria-label$="的笔记"]')?.value === expected, note);
    await page.waitForFunction(expected => document.querySelector('[aria-label="快速记录灵感"]')?.value === expected, draft);
    await page.getByText(idea, { exact: true }).waitFor();
    await page.screenshot({ path: path.join(artifacts, 'zip-startup-verified.png') });
    await close();
    report.checks.push('18 tools and worker start; offline guard; native close flush; notes, ideas and draft survive relaunch beside app without path override');

    if (portableHash) {
      const comparisonDir = path.join(temporary, 'single-exe');
      fs.mkdirSync(comparisonDir);
      const comparisonExe = path.join(comparisonDir, 'DevDesk.exe');
      fs.copyFileSync(portable, comparisonExe);
      for (let i = 0; i < 2; i++) { await launch(comparisonExe, 'singleExe'); await close(); }
      assert.equal(hash(portable), portableHash, 'Original single EXE must remain unchanged');
      report.checks.push('same-machine first/repeat launch comparison; same CDP readiness condition for both formats');
    }
    report.timingNote = 'Milliseconds from process spawn to visible app with 18 tool entries, including local CDP attachment; two samples per format, not OS-cold or controlled antivirus/cache benchmarks.';
    assert.deepEqual(report.rendererErrors || [], []);
    // Only copy the already-verified archive; never zip the now-populated test data.
    if (!checking) fs.copyFileSync(zip, output, fs.constants.COPYFILE_EXCL);
    report.bytes = fs.statSync(output).size;
    report.sha256 = hash(output);
    assert.equal(report.sha256, hash(zip));
    report.success = true;
  } finally {
    if (active) {
      await active.browser?.close().catch(() => {});
      if (active.child.exitCode === null && active.child.signalCode === null) {
        await exec('taskkill.exe', ['/PID', String(active.child.pid), '/T', '/F']).catch(() => {});
        await waitExit(active.child);
      }
      active = undefined;
    }
    report.cleanup.testProcessesExited = !active;
    // Record a cleanup failure without masking a build/test error or losing timings.
    try { fs.rmSync(temporary, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); }
    catch (error) { report.cleanup.error = error.message; process.exitCode = 1; }
    report.cleanup.temporaryDirectoryRemoved = !fs.existsSync(temporary);
    if (!report.cleanup.temporaryDirectoryRemoved) report.cleanup.remainingDirectory = temporary;
    report.checkedAt = new Date().toISOString();
    fs.writeFileSync(path.join(artifacts, 'zip-release-result.json'), JSON.stringify(report, null, 2));
  }
  console.log(JSON.stringify(report, null, 2));
})().catch(error => { console.error(error); process.exitCode = 1; });
