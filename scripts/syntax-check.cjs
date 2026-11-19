'use strict';
// Run serially with desktop tests. Only synthetic text, an isolated profile and
// our own Electron PID are used. Restore all clipboard formats after copy checks.
const { _electron: electron } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { promisify } = require('node:util');
const exec = promisify(require('node:child_process').execFile);
const root = path.resolve(__dirname, '..');
const artifacts = path.join(root, 'tests/artifacts');
const report = { success: false, packaged: !!process.env.DEVDESK_EXECUTABLE, checks: [], errors: [], cleanup: {} };
let desktop, child, page, profile, clipboardSaved = false;
const current = () => page.locator('.tool-view:not([hidden])');
const nav = name => page.locator('.nav-item').filter({ hasText: name }).click();
const editorOf = area => area.locator('xpath=../..');
async function mirrorMatches(area) {
  assert.equal(await area.evaluate(node => node.closest('.code-editor').querySelector('.syntax-mirror').textContent), (await area.inputValue()) + '\n');
  assert.equal(await editorOf(area).getAttribute('data-highlighted'), 'true');
}
async function hitCharacter(area, marker) {
  // A click on a colored character must place the real native caret at the
  // same text offset, including after wrapping, scrolling and resizing.
  const point = await area.evaluate((node, marker) => {
    const pre = node.closest('.code-editor').querySelector('.syntax-mirror');
    const clip = node.closest('.code-editor').querySelector('.syntax-viewport').getBoundingClientRect();
    const at = pre.textContent.indexOf(marker);
    if (at < 0) throw new Error('Missing synthetic marker');
    const target = at + 2;
    const walker = document.createTreeWalker(pre, NodeFilter.SHOW_TEXT);
    let offset = 0, text;
    while ((text = walker.nextNode())) {
      if (offset + text.length > target) {
        const range = document.createRange();
        range.setStart(text, target - offset); range.setEnd(text, target - offset + 1);
        const b = range.getBoundingClientRect();
        return { x: b.x + b.width * 0.25, y: b.y + b.height / 2, target, visible: b.y >= clip.y && b.bottom <= clip.bottom && b.x >= clip.x && b.right <= clip.right };
      }
      offset += text.length;
    }
    throw new Error('Missing character range');
  }, marker);
  assert.ok(point.visible, `Marker must be visible: ${marker}`);
  await page.mouse.click(point.x, point.y);
  const caret = await area.evaluate(node => node.selectionStart);
  assert.ok(Math.abs(caret - point.target) <= 1, `Native caret ${caret} must align with colored offset ${point.target}`);
}
function waitExit(timeout = 15000) {
  if (child.exitCode !== null || child.signalCode !== null) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const done = () => { clearTimeout(timer); resolve(); };
    const timer = setTimeout(() => { child.removeListener('exit', done); reject(new Error('Test process failed to exit')); }, timeout);
    child.once('exit', done);
  });
}
async function restoreClipboard() {
  if (!clipboardSaved) return;
  await desktop.evaluate(async ({ clipboard }) => {
    if (globalThis.__syntaxClipboard.length) await clipboard.write(globalThis.__syntaxClipboard); else clipboard.clear();
    delete globalThis.__syntaxClipboard;
  });
  clipboardSaved = false; report.cleanup.clipboardRestored = true;
}
(async () => {
  fs.mkdirSync(artifacts, { recursive: true });
  profile = fs.mkdtempSync(path.join(artifacts, '.syntax-profile-'));
  try {
    desktop = await electron.launch({ executablePath: process.env.DEVDESK_EXECUTABLE || require('electron'), args: process.env.DEVDESK_EXECUTABLE ? [] : [root], env: { ...process.env, ELECTRON_RUN_AS_NODE: undefined, DEVDESK_TEST_DATA: profile } });
    child = desktop.process(); page = await desktop.firstWindow(); page.setDefaultTimeout(20000);
    page.on('pageerror', error => report.errors.push(error.message));
    await page.waitForSelector('.workspace-scroll');
    await desktop.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1400, 960));
    const json = current().getByLabel('JSON 源码', { exact: true });
    await page.waitForFunction(() => !document.querySelector('[aria-label="JSON 源码"]').readOnly);
    const sample = '{\n  "marker": "中文与<script>alert(1)</script>",\n  "integer": 900719925474099312345,\n  "enabled": true,\n  "empty": null\n}';
    await json.fill(sample); await mirrorMatches(json);
    assert.ok(await current().locator('.syntax-key').count() >= 4);
    assert.ok(await current().locator('.syntax-number').count() >= 1);
    assert.ok(await current().locator('.syntax-keyword').count() >= 2);
    assert.equal(await current().locator('.syntax-mirror script').count(), 0);
    await hitCharacter(json, 'marker');
    await json.press('Control+End'); await page.keyboard.type(' ');
    assert.equal(await json.inputValue(), sample + ' ');
    await json.press('Control+Z'); assert.equal(await json.inputValue(), sample);
    await editorOf(json).getByRole('button', { name: '关闭高亮', exact: true }).click();
    assert.equal(await editorOf(json).getAttribute('data-highlighted'), 'false');
    assert.equal(await json.inputValue(), sample);
    await editorOf(json).getByRole('button', { name: '开启高亮', exact: true }).click(); await mirrorMatches(json);
    await json.dispatchEvent('compositionstart', { data: '中' });
    assert.equal(await editorOf(json).getAttribute('data-highlighted'), 'false');
    await json.dispatchEvent('compositionend', { data: '中' }); await mirrorMatches(json);
    report.checks.push('JSON keys, numbers, strings and literals; XSS text stays text; native editing/undo, toggle and composition fallback');

    const wrapped = '{\n' + Array.from({ length: 60 }, (_, i) => `  "marker${String(i).padStart(3, '0')}": "${'中文 tab\\t / long string '.repeat(12)}"`).join(',\n') + '\n}';
    await json.fill(wrapped); await json.press('Control+End');
    await page.waitForFunction(() => document.querySelector('[aria-label="JSON 源码"]').scrollTop > 0);
    await mirrorMatches(json);
    await hitCharacter(json, 'marker059');
    await desktop.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1060, 700));
    await json.press('Control+End');
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    await hitCharacter(json, 'marker059');
    assert.equal(await json.evaluate(node => {
      const pre = node.closest('.code-editor').querySelector('.syntax-mirror');
      const transform = new DOMMatrix(getComputedStyle(pre).transform);
      return Math.abs(transform.m42 + node.scrollTop) < 1 && parseFloat(pre.style.width) === node.clientWidth;
    }), true);
    await json.evaluate(node => { node.style.height = '640px'; });
    await json.press('Control+Home');
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    await hitCharacter(json, 'marker000');
    report.checks.push('native caret aligns with colored text after wrapping, scrolling, minimum-window and textarea resizing');

    await json.fill('a'.repeat(100001));
    assert.equal(await editorOf(json).getAttribute('data-highlighted'), 'false');
    assert.equal((await json.inputValue()).length, 100001);
    assert.notEqual(await json.evaluate(node => getComputedStyle(node).webkitTextFillColor), 'rgba(0, 0, 0, 0)');
    await json.fill(sample); await mirrorMatches(json);
    await page.emulateMedia({ forcedColors: 'active' });
    assert.equal(await editorOf(json).locator('.syntax-viewport').evaluate(node => getComputedStyle(node).display), 'none');
    assert.notEqual(await json.evaluate(node => getComputedStyle(node).webkitTextFillColor), 'rgba(0, 0, 0, 0)');
    await page.emulateMedia({ forcedColors: 'none' });
    report.checks.push('large input remains intact and readable in plain mode; high contrast restores native text');

    await nav('SQL 工具');
    const sql = current().getByLabel('SQL 输入文本', { exact: true });
    const sqlText = "SELECT id, 'from where 中文' AS name FROM users -- keep comment\nWHERE active = TRUE AND id = 9007199254740993;";
    await sql.fill(sqlText); await mirrorMatches(sql);
    await current().getByLabel('运行 SQL 文本处理', { exact: true }).click();
    const sqlOut = current().getByLabel('SQL 输出文本', { exact: true });
    await page.waitForFunction(() => document.querySelector('[aria-label="SQL 输出文本"]').value.includes('\nFROM'));
    await mirrorMatches(sqlOut);
    await desktop.evaluate(async ({ clipboard, ClipboardItem }) => {
      globalThis.__syntaxClipboard = await Promise.all((await clipboard.read()).map(async item => new ClipboardItem(Object.fromEntries(await Promise.all(item.types.map(async type => [type, await item.getType(type)]))))));
    });
    clipboardSaved = true;
    const expected = await sqlOut.inputValue();
    await current().getByRole('button', { name: '复制', exact: true }).click();
    assert.equal(await desktop.evaluate(async ({ clipboard }) => clipboard.readText()), expected);
    await restoreClipboard();
    await sql.evaluate(node => { window.__syntaxSqlNode = node; });
    await sql.press('Control+End'); await page.keyboard.type(' ');
    await current().getByLabel('SQL 处理模式').selectOption('in');
    await current().getByLabel('SQL 处理模式').selectOption('format');
    assert.equal(await sql.evaluate(node => node === window.__syntaxSqlNode), true);
    await sql.press('Control+Z'); assert.equal(await sql.inputValue(), sqlText);
    await current().getByLabel('SQL 方言').selectOption('postgresql');
    assert.equal(await editorOf(sql).getAttribute('data-language'), 'sql-postgresql');
    await current().getByLabel('SQL 处理模式').selectOption('parameters');
    await current().getByLabel('SQL 参数 JSON 数组').fill('[42, true, null]');
    await mirrorMatches(current().getByLabel('SQL 参数 JSON 数组'));
    report.checks.push('SQL input/output and JSON parameters highlight; dialect changes update colors; actual copy contains only source text');

    await nav('配置转换');
    const config = current().getByLabel('配置源文件', { exact: true });
    await mirrorMatches(config);
    await current().getByRole('button', { name: '开始转换', exact: true }).click();
    await page.waitForFunction(() => document.querySelector('.tool-view:not([hidden]) .output-pane textarea').value.includes('server.port'));
    await mirrorMatches(current().locator('.output-pane textarea'));
    await current().getByRole('button', { name: '反向转换', exact: true }).click();
    assert.equal(await editorOf(config).getAttribute('data-language'), 'properties');
    await mirrorMatches(config);
    report.checks.push('YAML and Properties input/output highlighting follows conversion direction without changing comments');

    await nav('请求构建器');
    const body = current().getByLabel('请求体', { exact: true });
    await body.fill(''); await body.focus(); await page.keyboard.type('{"name":"DevDesk"}');
    assert.equal(await body.inputValue(), '{"name":"DevDesk"}');
    assert.equal(await body.evaluate(node => document.activeElement === node), true);
    await mirrorMatches(body);
    await mirrorMatches(current().getByLabel('请求头', { exact: true }));
    await current().getByLabel('请求方法').selectOption('POST');
    await current().getByRole('button', { name: '生成请求', exact: true }).click();
    await page.waitForFunction(() => document.querySelector('.tool-view:not([hidden]) .output-pane textarea').value.includes('curl'));
    await mirrorMatches(current().locator('.output-pane textarea'));
    await current().getByLabel('输出格式').selectOption('http');
    await current().getByRole('button', { name: '生成请求', exact: true }).click();
    await page.waitForFunction(() => document.querySelector('.tool-view:not([hidden]) .output-pane textarea').value.includes('POST'));
    await mirrorMatches(current().locator('.output-pane textarea'));
    report.checks.push('request JSON body detection preserves focus; headers, cURL and HTTP outputs highlight without sending requests');

    await nav('结构化对比');
    const left = current().getByLabel('左侧原始文本', { exact: true });
    await left.fill('{"n":1}'); await mirrorMatches(left);
    await current().getByLabel('左侧格式', { exact: true }).selectOption('yaml');
    await left.fill('n: 1\n# 注释'); await mirrorMatches(left);
    assert.equal(await editorOf(left).getAttribute('data-language'), 'yaml');
    await nav('JWT 工具'); await current().getByRole('button', { name: '生成', exact: true }).click();
    await mirrorMatches(current().locator('textarea').nth(0)); await mirrorMatches(current().locator('textarea').nth(1));
    assert.ok((await current().locator('textarea').first().boundingBox()).height >= 360);
    report.checks.push('structured inputs follow selected language; JWT JSON payload/header keep expanded editor height');

    await desktop.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1400, 960));
    await nav('JSON 工作台'); await json.fill(sample);
    await json.evaluate(node => { node.style.height = '500px'; node.scrollTop = 0; });
    await page.locator('.workspace-scroll').evaluate(node => { node.scrollTop = 0; });
    const colors = [];
    for (const theme of ['light', 'dark']) {
      await page.evaluate(theme => { document.documentElement.dataset.theme = theme; }, theme);
      colors.push(await current().locator('.syntax-key').first().evaluate(node => getComputedStyle(node).color));
      const selection = await json.evaluate(node => {
        const style = getComputedStyle(node, '::selection');
        return { foreground: style.webkitTextFillColor, background: style.backgroundColor };
      });
      assert.deepEqual(selection, theme === 'dark' ? { foreground: 'rgb(255, 255, 255)', background: 'rgb(69, 77, 120)' } : { foreground: 'rgb(50, 38, 110)', background: 'rgb(217, 212, 255)' });
      await page.screenshot({ path: path.join(artifacts, `syntax-${report.packaged ? 'packaged-' : ''}${theme}.png`) });
    }
    assert.notEqual(colors[0], colors[1]);
    for (const name of await page.locator('.nav-item').allTextContents()) {
      await nav(name.trim());
      assert.equal(await current().getByText('此工具遇到错误：', { exact: false }).count(), 0);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    }
    assert.deepEqual(report.errors, []);
    await desktop.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close()); await waitExit();
    report.success = true;
    report.checks.push('light/dark syntax palettes, all 18 tools mount, no document horizontal overflow, clean native close');
  } finally {
    if (child?.exitCode === null) {
      await restoreClipboard();
      await desktop.evaluate(({ app }) => app.exit(0)).catch(() => {});
      try { await waitExit(5000); } catch { await exec('taskkill.exe', ['/PID', String(child.pid), '/T', '/F']); await waitExit(); }
    }
    report.cleanup.processExited = !!child && child.exitCode !== null;
    if (report.cleanup.processExited) {
      try { fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); }
      catch (error) { report.cleanup.error = error.message; process.exitCode = 1; }
    }
    report.cleanup.profileRemoved = !fs.existsSync(profile);
    report.checkedAt = new Date().toISOString();
    fs.writeFileSync(path.join(artifacts, `syntax-${report.packaged ? 'packaged-' : ''}result.json`), JSON.stringify(report, null, 2));
  }
  console.log(JSON.stringify(report, null, 2));
})().catch(error => { console.error(error); process.exitCode = 1; });
