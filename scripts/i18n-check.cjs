'use strict';
// Serial desktop verification, synthetic data only. Never alter the user's data
// directory or leave an Electron process or modified clipboard behind.
const { _electron: electron } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { promisify } = require('node:util');
const exec = promisify(require('node:child_process').execFile);
const root = path.resolve(__dirname, '..'), artifacts = path.join(root, 'tests/artifacts');
const { translate } = require('../src/i18n.cjs');
const report = { success: false, packaged: !!process.env.DEVDESK_EXECUTABLE, checks: [], errors: [], untranslated: [], cleanup: {} };
let desktop, child, page, profile, clipboardSaved = false;
const current = () => page.locator('.tool-view:not([hidden])');
const nav = id => page.locator(`[data-tool="${id}"]`).click();
const switchLanguage = async locale => {
  await page.locator('.locale-select').selectOption(locale);
  await page.waitForFunction(expected => document.documentElement.lang === expected, locale);
  await page.waitForFunction(() => document.querySelector('.locale-select').value === localStorage.getItem('devdesk-locale'));
};
async function waitExit(timeout = 15000) {
  if (child.exitCode !== null || child.signalCode !== null) return;
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => { child.removeListener('exit', done); reject(new Error('Test app did not exit')); }, timeout);
    function done() { clearTimeout(timer); resolve(); }
    child.once('exit', done);
  });
}
async function launch() {
  desktop = await electron.launch({ executablePath: process.env.DEVDESK_EXECUTABLE || require('electron'), args: process.env.DEVDESK_EXECUTABLE ? [] : [root], env: { ...process.env, ELECTRON_RUN_AS_NODE: undefined, DEVDESK_TEST_DATA: profile } });
  child = desktop.process(); page = await desktop.firstWindow(); page.setDefaultTimeout(15000);
  page.on('pageerror', error => report.errors.push(error.message));
  await page.waitForSelector('.locale-select');
}
async function normalClose() {
  await desktop.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close());
  await waitExit();
}
async function restoreClipboard() {
  if (!clipboardSaved) return;
  await desktop.evaluate(async ({ clipboard }) => {
    if (globalThis.__i18nClipboard.length) await clipboard.write(globalThis.__i18nClipboard); else clipboard.clear();
    delete globalThis.__i18nClipboard;
  });
  clipboardSaved = false; report.cleanup.clipboardRestored = true;
}
async function scanEnglish(id) {
  const untranslated = await current().evaluate(root => {
    const found = [], walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    let node;
    while ((node = walker.nextNode())) {
      const parent = node.parentElement;
      // These surfaces show user text, exact results, paths or example data.
      if (!parent || parent.closest('textarea,pre,code,.path-box,.diff-output,.qr-decoded-value') || !parent.checkVisibility()) continue;
      const text = node.textContent.trim();
      if (/[\u3400-\u9fff]/.test(text)) found.push(text.slice(0, 300));
    }
    return [...new Set(found)];
  });
  if (untranslated.length) report.untranslated.push({ tool: id, strings: untranslated });
}
(async () => {
  fs.mkdirSync(artifacts, { recursive: true });
  profile = fs.mkdtempSync(path.join(artifacts, '.i18n-profile-'));
  const day = new Date(), date = `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, '0')}-${String(day.getDate()).padStart(2, '0')}`;
  const notes = { entries: { [date]: '中文笔记：复制 / 搜索工具 / <script>不会执行</script>' } };
  fs.writeFileSync(path.join(profile, 'notes.json'), JSON.stringify(notes));
  const originalNotes = fs.readFileSync(path.join(profile, 'notes.json'));
  try {
    await launch();
    assert.equal(await page.locator('html').getAttribute('lang'), 'zh-CN');
    assert.equal(await page.locator('.nav-item').count(), 18);
    await page.waitForFunction(() => !document.querySelector('[aria-label="JSON 源码"]').readOnly);
    const json = current().locator('textarea').first();
    const sample = '{\n  "中文键": "复制 搜索工具 <script>hello</script>",\n  "big": 900719925474099312345\n}';
    await json.fill(sample); await json.press('Control+End'); await page.keyboard.type(' ');
    await json.evaluate(node => { globalThis.__i18nJsonNode = node; node.setSelectionRange(4, 8); });
    const workers = page.workers();
    assert.ok(workers.some(worker => worker.url().endsWith('/json-worker.js')));
    await switchLanguage('en');
    assert.equal(page.workers().length, workers.length);
    assert.ok(page.workers().every((worker, index) => worker === workers[index]));
    assert.equal(await page.locator('h1').innerText(), 'JSON Workbench');
    assert.ok((await desktop.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].getTitle())).includes('Offline Developer Toolkit'));
    const englishJson = current().locator('textarea').first();
    assert.equal(await englishJson.evaluate(node => node === globalThis.__i18nJsonNode), true);
    assert.equal(await englishJson.inputValue(), sample + ' ');
    assert.deepEqual(await englishJson.evaluate(node => [node.selectionStart, node.selectionEnd]), [4, 8]);
    await englishJson.press('Control+Z'); assert.equal(await englishJson.inputValue(), sample);
    await switchLanguage('zh-CN');
    assert.equal(await current().locator('textarea').first().inputValue(), sample);
    report.checks.push('default Chinese; English/Chinese switching keeps the native JSON node, exact text, selection and undo');

    const ids = await page.locator('.nav-item').evaluateAll(nodes => nodes.map(node => node.dataset.tool));
    for (const id of ids) await nav(id);
    await current().getByRole('button', { name: '立即保存', exact: true }).first().waitFor();
    await page.evaluate(() => {
      globalThis.__i18nInputs = [...document.querySelectorAll('.tool-view input,.tool-view textarea,.tool-view select')].map(node => ({ node, value: node.value, checked: node.checked }));
    });
    await switchLanguage('en');
    assert.equal(await page.evaluate(() => globalThis.__i18nInputs.every(({ node, value, checked }) => node.isConnected && node.value === value && node.checked === checked)), true);
    assert.deepEqual(fs.readFileSync(path.join(profile, 'notes.json')), originalNotes);
    report.checks.push('all 18 tools keep inputs/options/DOM identity; language-only changes do not rewrite notes');

    for (const id of ids) { await nav(id); await scanEnglish(id); }
    // Both Chinese and English tool names remain searchable in either UI language.
    const search = page.locator('.nav-search input');
    await search.fill('颜色'); assert.equal(await page.locator('.nav-item').count(), 1);
    await search.fill('Password'); assert.equal(await page.locator('[data-tool="password"]').count(), 1);
    await search.fill('');
    await page.getByRole('button', { name: 'Help', exact: true }).click();
    assert.equal(await page.locator('.help-modal').isVisible(), true);
    assert.doesNotMatch(await page.locator('.help-body').innerText(), /[\u3400-\u9fff]/);
    await page.getByRole('button', { name: 'Close help', exact: true }).click();
    report.checks.push('18 English pages, help and bilingual tool search');

    await nav('sql');
    const sqlInput = current().getByLabel(translate('en', 'SQL 输入文本'), { exact: true });
    const sqlText = "select id,name from users where name='中文 复制' and id=900719925474099312345;";
    await sqlInput.fill(sqlText);
    await current().locator('[data-run]').click();
    const sqlOutput = current().locator('.output-pane textarea').first();
    await page.waitForFunction(() => /\nFROM/i.test(document.querySelector('.tool-view:not([hidden]) .output-pane textarea')?.value || ''));
    const sqlResult = await sqlOutput.inputValue();
    await desktop.evaluate(async ({ clipboard, ClipboardItem }) => {
      globalThis.__i18nClipboard = await Promise.all((await clipboard.read()).map(async item => new ClipboardItem(Object.fromEntries(await Promise.all(item.types.map(async type => [type, await item.getType(type)]))))));
    }); clipboardSaved = true;
    await current().locator('.output-pane').getByRole('button', { name: 'Copy', exact: true }).first().click();
    assert.equal(await desktop.evaluate(({ clipboard }) => clipboard.readText()), sqlResult);
    await switchLanguage('zh-CN');
    assert.equal(await current().locator('.output-pane textarea').first().inputValue(), sqlResult);
    await switchLanguage('en');
    assert.equal(await current().locator('.output-pane textarea').first().inputValue(), sqlResult);
    await restoreClipboard();
    report.checks.push('SQL worker formatting and real Copy keep exact SQL through language switches');

    await nav('request');
    const body = current().getByLabel('Request body', { exact: true });
    await body.fill('{"中文":"复制"}');
    await body.evaluate(node => { globalThis.__i18nBody = node; });
    await switchLanguage('zh-CN');
    assert.equal(await current().getByLabel('请求体', { exact: true }).evaluate(node => node === globalThis.__i18nBody), true);
    await switchLanguage('en');
    assert.equal(await current().getByLabel('Request body', { exact: true }).inputValue(), '{"中文":"复制"}');
    const imported = current().getByLabel('Request to import', { exact: true });
    await imported.fill('curl');
    await current().getByRole('button', { name: 'Detect and fill', exact: true }).click();
    await current().locator('[role="alert"]').waitFor();
    assert.doesNotMatch(await current().locator('[role="alert"]').innerText(), /[\u3400-\u9fff]/);
    report.checks.push('request body does not remount or change; import failures are localized without executing commands');

    await nav('cron');
    await current().locator('[data-run]').click();
    await current().locator('.success-box,.output-pane textarea').last().waitFor();
    await page.waitForFunction(() => document.querySelector('.tool-view:not([hidden]) .output-pane textarea')?.value);
    await scanEnglish('cron-result');
    await nav('structured');
    await current().getByLabel(translate('en', '左侧原始文本'), { exact: true }).fill('{"中文":1}');
    await current().getByLabel(translate('en', '右侧原始文本'), { exact: true }).fill('{"中文":2,"新增":"原文"}');
    await current().locator('[data-run]').click();
    await current().locator('article').first().waitFor();
    await scanEnglish('structured-result');

    for (const [id, label, values] of [
      ['sql', 'SQL 处理模式', ['minify', 'in', 'parameters', 'format']],
      ['textbatch', '文本批处理模式', ['sort', 'clean', 'separator', 'quote', 'case', 'dedupe']],
      ['cron', '预设类型', ['daily', 'weekly', 'minutes']],
      ['cron', 'Cron 方言', ['spring', 'quartz', 'linux']],
      ['request', '输出格式', ['http', 'curl']],
    ]) {
      await nav(id);
      for (const value of values) {
        await current().getByLabel(translate('en', label), { exact: true }).selectOption(value);
        await scanEnglish(`${id}-${value}`);
      }
    }
    await nav('jwt');
    for (const name of ['Generate', 'Verify', 'Decode']) {
      await current().locator('.segmented').getByRole('button', { name, exact: true }).click();
      await scanEnglish(`jwt-${name}`);
    }
    report.checks.push('SQL, text batch, Cron, request and JWT submodes have English controls and explanations');

    await desktop.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1060, 700));
    for (const id of ids) {
      await nav(id);
      const layout = await page.evaluate(() => {
        const workspace = document.querySelector('.workspace-scroll');
        workspace.scrollTop = workspace.scrollHeight;
        return { document: document.documentElement.scrollWidth <= innerWidth, workspace: workspace.scrollWidth <= workspace.clientWidth + 1 };
      });
      assert.ok(layout.document && layout.workspace, `English minimum-window overflow: ${id}`);
    }
    await nav('json');
    await desktop.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1400, 960));
    await page.evaluate(() => document.querySelector('.workspace-scroll').scrollTo(0, 0));
    for (const theme of ['light', 'dark']) {
      await page.evaluate(theme => document.documentElement.dataset.theme = theme, theme);
      await page.screenshot({ path: path.join(artifacts, `i18n-${report.packaged ? 'packaged-' : ''}${theme}.png`) });
    }
    // Exercise the bundled overlay with a synthetic frame and an explicitly
    // mocked bridge. No real desktop capture, selection or clipboard operation.
    await desktop.context().addInitScript(() => {
      if (!location.pathname.endsWith('/color-picker.html')) return;
      const parameters = new URL(location.href).searchParams;
      const image = document.createElement('canvas'); image.width = 64; image.height = 64;
      const context = image.getContext('2d'); context.fillStyle = '#0f2646'; context.fillRect(0, 0, 64, 64);
      window.screenPicker = {
        frame: async () => ({ mode: parameters.get('test-mode'), locale: parameters.get('test-locale'), width: 64, height: 64, dataUrl: image.toDataURL('image/png') }),
        ready: async () => { window.__pickerReady = true; },
        failed: async () => { window.__pickerFailed = true; },
        cancel: async () => {}, select: async () => {}, selectRegion: async () => {},
      };
    });
    for (const mode of ['color', 'region', 'recording-region']) for (const locale of ['zh-CN', 'en']) {
      const url = new URL('./color-picker.html', page.url());
      url.searchParams.set('test-mode', mode); url.searchParams.set('test-locale', locale);
      const newPage = desktop.waitForEvent('window');
      await desktop.evaluate(async ({ BrowserWindow }, url) => {
        globalThis.__i18nPickerWindow = new BrowserWindow({ show: false, width: 640, height: 480, webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false } });
        await globalThis.__i18nPickerWindow.loadURL(url);
      }, url.href);
      const overlay = await newPage;
      await overlay.waitForFunction(() => window.__pickerReady === true);
      assert.equal(await overlay.locator('html').getAttribute('lang'), locale);
      const instructions = await overlay.locator('#instruction').innerText();
      assert.equal(/[\u3400-\u9fff]/.test(instructions), locale === 'zh-CN');
      assert.deepEqual(await overlay.locator('#screen').evaluate(node => Array.from(node.getContext('2d').getImageData(0, 0, 1, 1).data)), [15, 38, 70, 255]);
      await desktop.evaluate(() => { globalThis.__i18nPickerWindow.destroy(); delete globalThis.__i18nPickerWindow; });
    }
    report.checks.push('bundled color/screenshot/recording overlays localize both languages using synthetic frames; source pixels unchanged');
    assert.deepEqual(report.untranslated, []);
    assert.deepEqual(report.errors, []);
    report.checks.push('English dynamic results, 18 tools at 1060x700 without horizontal overflow, light/dark screenshots');
    await normalClose();
    await launch();
    await page.waitForFunction(() => document.documentElement.lang === 'en');
    assert.equal(await page.locator('.locale-select').inputValue(), 'en');
    await nav('notes');
    await page.waitForFunction(value => [...document.querySelectorAll('.tool-view:not([hidden]) textarea')].some(node => node.value === value), notes.entries[date]);
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(profile, 'notes.json'))), notes);
    await page.evaluate(() => localStorage.setItem('devdesk-locale', '../unsupported'));
    await normalClose();
    await launch();
    await page.waitForFunction(() => document.documentElement.lang === 'zh-CN');
    assert.equal(await page.locator('.locale-select').inputValue(), 'zh-CN');
    await normalClose();
    report.checks.push('English preference survives a native close and relaunch; original Chinese notes remain intact; invalid stored language falls back to Chinese');
    report.success = true;
  } catch (error) {
    report.errors.push(error.stack || error.message); throw error;
  } finally {
    if (child?.exitCode === null) {
      await restoreClipboard().catch(error => { report.cleanup.clipboardError = error.message; });
      await desktop.evaluate(({ app }) => app.exit(0)).catch(() => {});
      try { await waitExit(5000); } catch { await exec('taskkill.exe', ['/PID', String(child.pid), '/T', '/F']); await waitExit(); }
    }
    report.cleanup.processExited = !!child && child.exitCode !== null;
    if (report.cleanup.processExited) {
      try { fs.rmSync(profile, { recursive: true, force: true }); }
      catch (error) { report.cleanup.error = error.message; process.exitCode = 1; }
    }
    report.cleanup.profileRemoved = !fs.existsSync(profile);
    report.checkedAt = new Date().toISOString();
    fs.writeFileSync(path.join(artifacts, `i18n-${report.packaged ? 'packaged-' : ''}result.json`), JSON.stringify(report, null, 2));
  }
  console.log(JSON.stringify(report, null, 2));
})().catch(error => { console.error(error); process.exitCode = 1; });
