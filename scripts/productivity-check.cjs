'use strict';
// Explicit GUI verification with synthetic content only. Run serially with other desktop tests.
// Uses an isolated data directory, restores all clipboard formats, and closes only its own process.
const { _electron: electron } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const QRCode = require('qrcode');
const { promisify } = require('node:util');
const execFile = promisify(require('node:child_process').execFile);
const root = path.resolve(__dirname, '..');
const artifacts = path.join(root, 'tests/artifacts');
const result = { success: false, packaged: !!process.env.DEVDESK_EXECUTABLE, checks: [], rendererErrors: [], cleanup: {} };
let desktop, child, page, profile, clipboardSaved = false;
const current = () => page.locator('.tool-view:not([hidden])');
async function nav(name) { await page.locator('.nav-item').filter({ hasText: name }).click(); }
function waitExit(process, timeout = 15000) {
  if (process.exitCode !== null) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => { process.removeListener('exit', done); reject(new Error('Application failed to exit')); }, timeout);
    const done = () => { clearTimeout(timer); resolve(); };
    process.once('exit', done);
  });
}
async function launch() {
  const executablePath = process.env.DEVDESK_EXECUTABLE || require('electron');
  desktop = await electron.launch({ executablePath, args: process.env.DEVDESK_EXECUTABLE ? [] : [root], env: { ...process.env, ELECTRON_RUN_AS_NODE: undefined, DEVDESK_TEST_DATA: profile } });
  child = desktop.process();
  page = await desktop.firstWindow();
  page.on('pageerror', error => result.rendererErrors.push(error.message));
  await page.waitForSelector('.app-shell');
  page.setDefaultTimeout(20000);
}
async function restoreClipboard() {
  if (!clipboardSaved) return;
  await desktop.evaluate(async ({ clipboard }) => {
    if (globalThis.__productivityClipboard.length) await clipboard.write(globalThis.__productivityClipboard);
    else clipboard.clear();
    delete globalThis.__productivityClipboard;
  });
  clipboardSaved = false;
  result.cleanup.clipboardRestored = true;
}
(async () => {
  fs.mkdirSync(artifacts, { recursive: true });
  profile = fs.mkdtempSync(path.join(artifacts, '.productivity-profile-'));
  const oldNotes = '{\n  "entries": {"2026-11-17": "旧版笔记兼容验证"}\n}\n';
  fs.writeFileSync(path.join(profile, 'notes.json'), oldNotes);
  try {
    await launch();
    assert.equal(await page.locator('.nav-item').count(), 18);
    for (const name of ['Cron 表达式', 'SQL 工具', '结构化对比', '文本批处理', '二维码', '每日工作']) {
      await nav(name); assert.equal(await current().getByText('此工具遇到错误：', { exact: false }).count(), 0);
    }
    result.checks.push('18 tool entries; six new or extended pages mount without render errors');
    await nav('Cron 表达式');
    await current().getByLabel('计算时区', { exact: true }).selectOption('utc');
    await current().getByLabel('起始 ISO 时间', { exact: true }).fill('2026-11-18T00:00:00Z');
    await current().getByLabel('Cron 表达式', { exact: true }).fill('*/5 * * * *');
    await current().getByLabel('解释并计算下次运行时间', { exact: true }).click();
    await page.waitForFunction(() => document.querySelector('[aria-label="Cron 运行时间与解释结果"]').value.includes('2026-11-18T00:05:00.000Z'));
    await current().getByLabel('Cron 方言', { exact: true }).selectOption('quartz');
    await current().getByLabel('Cron 表达式', { exact: true }).fill('0 0 9 L * ?');
    await current().getByLabel('解释并计算下次运行时间', { exact: true }).click();
    await page.waitForFunction(() => document.querySelector('[aria-label="Cron 运行时间与解释结果"]').value.includes('2026-11-30T09:00:00.000Z'));
    await current().getByLabel('Cron 表达式', { exact: true }).fill('not a cron');
    assert.equal(await current().getByLabel('Cron 运行时间与解释结果').inputValue(), '');
    await current().getByLabel('解释并计算下次运行时间', { exact: true }).click();
    await current().getByRole('alert').waitFor();
    result.checks.push('Cron actual worker IPC, Linux next time, Quartz last day, invalid input and stale-result clearing');

    await nav('SQL 工具');
    await current().getByLabel('SQL 输入文本', { exact: true }).fill("SELECT 'where from', id FROM users WHERE id = ? -- preserve comment\nAND active = 1");
    await current().getByLabel('运行 SQL 文本处理', { exact: true }).click();
    await page.waitForFunction(() => document.querySelector('[aria-label="SQL 输出文本"]').value.includes('\nFROM'));
    assert.ok((await current().getByLabel('SQL 输出文本').inputValue()).includes("'where from'"));
    await current().getByLabel('SQL 处理模式').selectOption('parameters');
    await current().getByLabel('SQL 参数 JSON 数组').fill('[42]');
    await current().getByLabel('运行 SQL 文本处理').click();
    await page.waitForFunction(() => document.querySelector('[aria-label="SQL 输出文本"]').value.includes('id = (42)'));
    await current().getByLabel('SQL 处理模式').selectOption('in');
    await current().getByLabel('SQL 输入文本').fill("O'Reilly\n中文");
    await current().getByLabel('运行 SQL 文本处理').click();
    await page.waitForFunction(() => document.querySelector('[aria-label="SQL 输出文本"]').value === "IN('O''Reilly', '中文')");
    result.checks.push('SQL actual worker/UI formatting preserves literals and comments; JSON parameter restore and escaped IN list');

    await nav('文本批处理');
    await current().getByLabel('文本批处理输入', { exact: true }).fill('beta\nalpha\nbeta\n中文');
    await current().getByLabel('运行文本批处理').click();
    await page.waitForFunction(() => document.querySelector('[aria-label="文本批处理输出"]').value === 'beta\nalpha\n中文');
    await current().getByLabel('文本批处理模式').selectOption('sort');
    await current().getByLabel('文本排序类型').selectOption('number');
    await current().getByLabel('文本批处理输入', { exact: true }).fill('9007199254740993\n9007199254740992\n-2');
    await current().getByLabel('运行文本批处理').click();
    await page.waitForFunction(() => document.querySelector('[aria-label="文本批处理输出"]').value === '-2\n9007199254740992\n9007199254740993');
    await current().getByLabel('文本批处理模式').selectOption('case');
    await current().getByLabel('文本标识符命名风格').selectOption('snake');
    await current().getByLabel('文本批处理输入', { exact: true }).fill('XMLParser\nuserName');
    await current().getByLabel('运行文本批处理').click();
    await page.waitForFunction(() => document.querySelector('[aria-label="文本批处理输出"]').value === 'xml_parser\nuser_name');
    result.checks.push('text actual worker/UI stable deduplication, exact large integer sorting, naming conversion');

    await nav('结构化对比');
    await current().getByLabel('左侧原始文本').fill('{"id":9007199254740992,"same":{"a":1,"b":2},"old":true}');
    await current().getByLabel('右侧原始文本').fill('{"same":{"b":2,"a":1},"id":9007199254740993,"new":null}');
    await current().getByLabel('比较结构化内容').click();
    await current().getByLabel('差异统计').waitFor();
    assert.equal(await current().getByLabel('结构化变化列表').locator('article').count(), 3);
    assert.ok((await current().getByLabel('结构化变化列表').textContent()).includes('9007199254740993'));
    await current().getByLabel('筛选变化类型').selectOption('added');
    assert.equal(await current().getByLabel('结构化变化列表').locator('article').count(), 1);
    await current().getByLabel('筛选变化类型').selectOption('all');
    await current().getByLabel('左侧格式').selectOption('yaml');
    await current().getByLabel('左侧原始文本').fill('id: 9007199254740993\ntext: hello');
    await current().getByLabel('右侧原始文本').fill('{"text":"hello","id":9007199254740993}');
    await current().getByLabel('比较结构化内容').click();
    await current().getByText('无差异：两侧结构和值一致。', { exact: true }).waitFor();
    await current().getByLabel('左侧格式').selectOption('properties');
    await current().getByLabel('左侧原始文本').fill('a.b=1');
    await current().getByLabel('右侧原始文本').fill('{"a.b":1}');
    await current().getByLabel('比较结构化内容').click();
    await current().getByText('类型变化：字符串 → 数字', { exact: true }).waitFor();
    await page.screenshot({ path: path.join(artifacts, 'structured-updated.png') });
    result.checks.push('structured actual worker/UI precision, ignored object order, add/remove/change filters, YAML/JSON equality, Properties string types');

    await nav('每日工作');
    const draft = current().getByLabel('快速记录灵感', { exact: true });
    await page.waitForFunction(() => !document.querySelector('[aria-label="快速记录灵感"]').disabled);
    await draft.fill('第一条测试灵感\n只进入独立灵感区');
    await draft.press('Control+Enter');
    await current().getByText('第一条测试灵感\n只进入独立灵感区', { exact: true }).waitFor();
    await current().getByRole('button', { name: '编辑', exact: true }).click();
    await current().getByLabel('编辑灵感内容', { exact: true }).fill('编辑后的灵感内容');
    await current().getByRole('button', { name: '完成编辑', exact: true }).click();
    await draft.fill('删除测试'); await current().getByRole('button', { name: '添加灵感', exact: true }).click();
    page.once('dialog', dialog => dialog.accept());
    await current().locator('article').first().getByRole('button', { name: '删除', exact: true }).click();
    await current().getByLabel('搜索灵感', { exact: true }).fill('不存在的内容');
    await current().getByText('没有匹配的灵感。', { exact: true }).waitFor();
    await current().getByLabel('搜索灵感', { exact: true }).fill('');
    await current().getByRole('button', { name: '保存灵感', exact: true }).click();
    await current().getByText('灵感与草稿已保存', { exact: true }).waitFor();
    assert.equal(fs.readFileSync(path.join(profile, 'notes.json'), 'utf8'), oldNotes);
    assert.ok(!(await current().getByLabel('笔记汇总预览').inputValue()).includes('灵感'));
    assert.ok((await current().getByLabel('笔记汇总预览').inputValue()).includes('旧版笔记兼容验证'));
    result.checks.push('ideas add shortcut/edit/delete/search/manual save; original notes bytes unchanged; summary excludes ideas');

    await desktop.evaluate(async ({ clipboard, ClipboardItem }) => {
      globalThis.__productivityClipboard = await Promise.all((await clipboard.read()).map(async item => new ClipboardItem(Object.fromEntries(await Promise.all(item.types.map(async type => [type, await item.getType(type)]))))));
    });
    clipboardSaved = true; result.cleanup.clipboardSaved = true;
    await nav('二维码');
    const reader = current().getByLabel('二维码图片识别，可按 Ctrl+V 粘贴图片', { exact: true });
    const text = 'https://example.invalid/offline-qr?中文=灵感';
    const png = await QRCode.toBuffer(text, { width: 420, margin: 4 });
    await reader.getByLabel('选择待识别的本地二维码图片').setInputFiles({ name: 'synthetic-qr.png', mimeType: 'image/png', buffer: png });
    await page.waitForFunction(expected => document.querySelector('[aria-label="二维码识别文本结果"]').value === expected, text);
    const reversed = await QRCode.toBuffer('反色二维码测试', { width: 420, margin: 4, color: { dark: '#ffffff', light: '#000000' } });
    await reader.getByLabel('选择待识别的本地二维码图片').setInputFiles({ name: 'inverted.png', mimeType: 'image/png', buffer: reversed });
    await page.waitForFunction(() => document.querySelector('[aria-label="二维码识别文本结果"]').value === '反色二维码测试');
    await page.evaluate(base64 => window.devdesk.copyImage(base64), png.toString('base64'));
    await reader.getByRole('button', { name: '读取剪贴板图片', exact: true }).click();
    await page.waitForFunction(expected => document.querySelector('[aria-label="二维码识别文本结果"]').value === expected, text);
    await page.evaluate(base64 => window.devdesk.copyImage(base64), reversed.toString('base64'));
    await reader.focus(); await page.keyboard.press('Control+V');
    await page.waitForFunction(() => document.querySelector('[aria-label="二维码识别文本结果"]').value === '反色二维码测试');
    const blank = await page.evaluate(() => { const c = document.createElement('canvas'); c.width = 120; c.height = 120; const x = c.getContext('2d'); x.fillStyle = 'white'; x.fillRect(0, 0, 120, 120); return c.toDataURL('image/png').split(',')[1]; });
    await reader.getByLabel('选择待识别的本地二维码图片').setInputFiles({ name: 'blank.png', mimeType: 'image/png', buffer: Buffer.from(blank, 'base64') });
    await reader.getByRole('alert').filter({ hasText: '未识别到二维码' }).waitFor();
    assert.equal(await reader.getByLabel('二维码识别文本结果').inputValue(), '');
    await reader.getByLabel('选择待识别的本地二维码图片').setInputFiles({ name: 'invalid.png', mimeType: 'image/png', buffer: Buffer.from('not image') });
    await reader.getByRole('alert').filter({ hasText: '图片内容与格式不符' }).waitFor();
    await desktop.evaluate(async ({ clipboard }) => clipboard.writeText('synthetic text, no image'));
    await reader.getByRole('button', { name: '读取剪贴板图片', exact: true }).click();
    await reader.getByRole('alert').filter({ hasText: '剪贴板中没有图片' }).waitFor();
    assert.equal(await page.context().pages().length, 1);
    await restoreClipboard();
    result.checks.push('QR bundled worker decodes normal/inverted local files, actual clipboard button and native Ctrl+V; blank/corrupt/no-image errors; no links opened');

    await nav('每日工作');
    await current().getByLabel('快速记录灵感', { exact: true }).fill('退出前尚未添加的草稿');
    await nav('JSON 工作台'); await nav('每日工作');
    assert.equal(await current().getByLabel('快速记录灵感').inputValue(), '退出前尚未添加的草稿');
    await desktop.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1060, 700));
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    await page.screenshot({ path: path.join(artifacts, 'ideas-updated.png') });
    await page.evaluate(() => window.addEventListener('devdesk:flush', event => event.detail.waitUntil(Promise.reject(new Error('synthetic save rejection'))), { once: true }));
    await desktop.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close());
    await page.getByText('保存未完成，已取消关闭：synthetic save rejection', { exact: true }).waitFor();
    assert.equal(await page.locator('.app-shell').evaluate(node => node.inert), false);
    await current().getByLabel('快速记录灵感', { exact: true }).fill('关闭立即保存草稿');
    await page.evaluate(() => window.addEventListener('devdesk:flush', event => event.detail.waitUntil(new Promise(resolve => { window.__releaseCloseCheck = resolve; })), { once: true }));
    await desktop.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close());
    await page.waitForFunction(() => document.querySelector('.app-shell').inert);
    await page.keyboard.type('must-not-enter-while-saving');
    assert.equal(await current().getByLabel('快速记录灵感', { exact: true }).inputValue(), '关闭立即保存草稿');
    await page.evaluate(() => window.__releaseCloseCheck());
    await waitExit(child);
    const stored = JSON.parse(fs.readFileSync(path.join(profile, 'ideas.json'), 'utf8'));
    assert.equal(stored.draft, '关闭立即保存草稿');
    assert.deepEqual(stored.items.map(item => item.content), ['编辑后的灵感内容']);
    assert.equal(fs.readFileSync(path.join(profile, 'notes.json'), 'utf8'), oldNotes);
    await launch(); await nav('每日工作');
    await page.waitForFunction(() => document.querySelector('[aria-label="快速记录灵感"]').value === '关闭立即保存草稿');
    await current().getByText('编辑后的灵感内容', { exact: true }).waitFor();
    await desktop.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close());
    await waitExit(child);
    result.checks.push('tool-switch state, minimum-window layout, native close flush before debounce, relaunch restores both draft and items');
    assert.deepEqual(result.rendererErrors, []);
    result.success = true;
  } finally {
    if (child?.exitCode === null) {
      await restoreClipboard();
      await desktop.evaluate(({ app }) => app.exit(0)).catch(() => {});
      try { await waitExit(child, 5000); }
      catch { await execFile('taskkill.exe', ['/PID', String(child.pid), '/T', '/F']); await waitExit(child); }
    }
    result.cleanup.processExited = child?.exitCode !== null;
    if (!child || child.exitCode !== null) fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    result.cleanup.profileRemoved = !fs.existsSync(profile);
    result.checkedAt = new Date().toISOString();
    fs.writeFileSync(path.join(artifacts, 'productivity-result.json'), JSON.stringify(result, null, 2));
  }
  console.log(JSON.stringify(result, null, 2));
})().catch(error => { console.error(error); process.exitCode = 1; });
