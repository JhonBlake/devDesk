'use strict';
// Synthetic notes and a renderer-only clock: never change the system clock,
// user's data, or clipboard. Close only the Electron process launched here.
const { _electron: electron } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { promisify } = require('node:util');
const exec = promisify(require('node:child_process').execFile);
const root = path.resolve(__dirname, '..');
const artifacts = path.join(root, 'tests/artifacts');
const report = { success: false, packaged: !!process.env.DEVDESK_EXECUTABLE, checks: [], errors: [], cleanup: {} };
let desktop, child, page, profile;
const nav = id => page.locator(`[data-tool="${id}"]`).click();
const current = () => page.locator('.tool-view:not([hidden])');
const dayEditor = () => current().locator('textarea[aria-label$="的笔记"]');
async function waitDay(date) {
  await page.waitForFunction(expected => {
    const view = document.querySelector('.tool-view:not([hidden])');
    const selected = view?.querySelector('[role="tab"][aria-selected="true"]');
    const input = view?.querySelector('input[aria-label="笔记日期"]');
    return selected?.textContent.startsWith(expected) && input?.value === expected;
  }, date);
}
async function clock(iso) { await page.clock.setFixedTime(new Date(iso)); }
async function focus() { await page.evaluate(() => window.dispatchEvent(new Event('focus'))); }
async function waitExit(timeout = 15000) {
  if (child.exitCode !== null || child.signalCode !== null) return;
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => { child.removeListener('exit', done); reject(new Error('Test app did not exit')); }, timeout);
    function done() { clearTimeout(timer); resolve(); }
    child.once('exit', done);
  });
}
(async () => {
  fs.mkdirSync(artifacts, { recursive: true });
  profile = fs.mkdtempSync(path.join(artifacts, '.notes-date-profile-'));
  const originalHistory = '历史笔记：日期回归测试';
  const updatedHistory = '历史笔记修改后立即切换工具，必须保留在原日期';
  const todayText = '今日笔记：不能被历史笔记覆盖';
  const draft = '日期切换不能清空的灵感草稿';
  fs.writeFileSync(path.join(profile, 'notes.json'), JSON.stringify({ entries: {
    '2026-11-19': originalHistory, '2026-11-20': todayText
  } }));
  try {
    desktop = await electron.launch({ executablePath: process.env.DEVDESK_EXECUTABLE || require('electron'), args: process.env.DEVDESK_EXECUTABLE ? [] : [root], env: { ...process.env, ELECTRON_RUN_AS_NODE: undefined, DEVDESK_TEST_DATA: profile } });
    child = desktop.process();
    page = await desktop.firstWindow();
    page.setDefaultTimeout(10000);
    page.on('pageerror', error => report.errors.push(error.message));
    await page.waitForSelector('.nav-item');
    assert.equal(path.resolve((await page.evaluate(() => window.devdesk.info())).dataDir), path.resolve(profile));
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Emulation.setTimezoneOverride', { timezoneId: 'Asia/Shanghai' });
    await clock('2026-11-20T00:05:00+08:00');
    await nav('notes');
    await waitDay('2026-11-20');
    await page.waitForFunction(value => document.querySelector('textarea[aria-label="2026-11-20 的笔记"]')?.value === value, todayText);
    assert.equal(await page.evaluate(() => new Date().toISOString().slice(0, 10)), '2026-11-19');
    report.checks.push('initial date uses the local day, not the UTC day');

    await current().getByRole('tab', { name: '2026-11-19', exact: true }).click();
    await dayEditor().fill(updatedHistory);
    await current().getByLabel('快速记录灵感', { exact: true }).fill(draft);
    await current().getByLabel('开始日期', { exact: true }).fill('2026-10-01');
    await current().getByLabel('结束日期', { exact: true }).fill('2026-10-31');
    await dayEditor().evaluate(node => { globalThis.__notesDateEditor = node; });
    await nav('json');
    await nav('notes');
    await waitDay('2026-11-20');
    assert.equal(await dayEditor().inputValue(), todayText);
    assert.equal(await dayEditor().evaluate(node => node === globalThis.__notesDateEditor), true);
    assert.equal(await current().getByLabel('快速记录灵感', { exact: true }).inputValue(), draft);
    assert.equal(await current().getByLabel('开始日期', { exact: true }).inputValue(), '2026-10-01');
    assert.equal(await current().getByLabel('结束日期', { exact: true }).inputValue(), '2026-10-31');
    report.checks.push('reopening selects today without remounting, losing the idea draft or changing the chosen summary range');

    await current().getByRole('tab', { name: '2026-11-19', exact: true }).click();
    assert.equal(await dayEditor().inputValue(), updatedHistory);
    await current().getByLabel('笔记日期', { exact: true }).fill('2026-11-18');
    await focus();
    assert.equal(await dayEditor().getAttribute('aria-label'), '2026-11-19 的笔记');
    assert.equal(await current().getByLabel('笔记日期', { exact: true }).inputValue(), '2026-11-18');
    await page.locator('.locale-select').selectOption('en');
    await page.locator('.locale-select').selectOption('zh-CN');
    assert.equal(await dayEditor().getAttribute('aria-label'), '2026-11-19 的笔记');
    assert.equal(await dayEditor().inputValue(), updatedHistory);
    report.checks.push('same-day focus and language changes preserve manual historical selection and date input');

    await nav('json');
    await clock('2026-12-01T00:03:00+08:00');
    await focus();
    assert.equal(await page.locator('textarea[aria-label="2026-11-19 的笔记"]').count(), 1, 'hidden notes should not reset on window focus');
    await nav('notes');
    await waitDay('2026-12-01');
    assert.equal(await dayEditor().inputValue(), '');
    assert.equal(await current().getByRole('tab', { name: '2026-12-01 · 今天', exact: true }).count(), 1);
    report.checks.push('a cached hidden page reopens on the new local day after a month boundary');

    await dayEditor().fill('跨天前未等待自动保存的内容');
    await clock('2027-01-01T00:02:00+08:00');
    await focus();
    await waitDay('2027-01-01');
    assert.equal(await dayEditor().inputValue(), '');
    await current().getByRole('tab', { name: '2026-12-01', exact: true }).click();
    assert.equal(await dayEditor().inputValue(), '跨天前未等待自动保存的内容');
    report.checks.push('resuming the active page across a year boundary opens today and preserves the previous day edits');

    await page.evaluate(() => Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' }));
    await clock('2027-01-02T00:02:00+08:00');
    await focus();
    assert.equal(await dayEditor().getAttribute('aria-label'), '2026-12-01 的笔记');
    await page.evaluate(() => {
      Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' });
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await waitDay('2027-01-02');
    await page.evaluate(() => { delete document.visibilityState; });
    assert.equal(await current().getByLabel('开始日期', { exact: true }).inputValue(), '2026-10-01');
    assert.equal(await current().getByLabel('结束日期', { exact: true }).inputValue(), '2026-10-31');
    report.checks.push('visibility restoration refreshes the date; hidden focus does not change it; manual summary dates remain intact');

    await cdp.send('Emulation.setTimezoneOverride', { timezoneId: 'America/Los_Angeles' });
    await clock('2027-01-02T01:00:00Z');
    await focus();
    await waitDay('2027-01-01');
    assert.equal(await page.evaluate(() => new Date().toISOString().slice(0, 10)), '2027-01-02');
    report.checks.push('local calendar dates also work west of UTC and when the local day moves backward');

    await desktop.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close());
    await waitExit();
    const saved = JSON.parse(fs.readFileSync(path.join(profile, 'notes.json'), 'utf8'));
    assert.deepEqual(saved.entries, {
      '2026-11-19': updatedHistory, '2026-11-20': todayText,
      '2026-12-01': '跨天前未等待自动保存的内容'
    });
    assert.equal(JSON.parse(fs.readFileSync(path.join(profile, 'ideas.json'), 'utf8')).draft, draft);
    assert.deepEqual(report.errors, []);
    report.checks.push('native close persists edits under their original dates and does not create empty daily entries');
    report.success = true;
  } catch (error) {
    report.errors.push(error.stack || error.message);
    throw error;
  } finally {
    if (child && child.exitCode === null && child.signalCode === null) {
      await desktop.evaluate(({ app }) => app.exit(0)).catch(() => {});
      try { await waitExit(5000); } catch {
        if (process.platform !== 'win32') throw new Error('Test process did not exit');
        await exec('taskkill.exe', ['/PID', String(child.pid), '/T', '/F']);
        await waitExit();
      }
    }
    report.cleanup.processExited = !!child && (child.exitCode !== null || child.signalCode !== null);
    if (report.cleanup.processExited) {
      try { fs.rmSync(profile, { recursive: true, force: true }); }
      catch (error) { report.cleanup.error = error.message; process.exitCode = 1; }
    }
    report.cleanup.profileRemoved = !fs.existsSync(profile);
    report.checkedAt = new Date().toISOString();
    fs.writeFileSync(path.join(artifacts, `notes-date-${report.packaged ? 'packaged-' : ''}result.json`), JSON.stringify(report, null, 2));
  }
  console.log(JSON.stringify(report, null, 2));
})().catch(error => { console.error(error); process.exitCode = 1; });
