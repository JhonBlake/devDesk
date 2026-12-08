// Runs the built plugin page in a real Chromium (Edge) inside a host stand-in.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import QRCode from 'qrcode';
import { startHarness } from './host-harness.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const artifacts = path.join(root, 'artifacts');
await fs.mkdir(artifacts, { recursive: true });
const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'devdesk-browser-'));
const harness = await startHarness({ dataDir });
const checks = [];
let browser;
try {
  browser = await chromium.launch({ channel: 'msedge', headless: true });
  const context = await browser.newContext({ viewport: { width: 1460, height: 1000 }, acceptDownloads: true });
  await context.exposeFunction('hostCall', (method, params) => harness.hostCall(method, params));
  const downloads = [];
  await context.exposeFunction('recordDownload', file => { downloads.push(file); });
  const page = await context.newPage();
  const errors = [], consoleErrors = [], externalRequests = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => { if (message.type() === 'error') consoleErrors.push(message.text()); });
  page.on('request', request => { if (!request.url().startsWith(harness.url) && /^https?:/.test(request.url())) externalRequests.push(request.url()); });
  const app = async query => {
    await page.goto(`${harness.url}${query || ''}`);
    await page.frameLocator('#app').locator('.nav-item').first().waitFor();
    return page.frames().find(frame => frame.url().endsWith('/app.html'));
  };
  let frame = await app();
  const today = await frame.evaluate(() => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; });
  const view = () => frame.locator('.tool-view:not([hidden])');

  const nav = frame.locator('.nav-item');
  assert.equal(await nav.count(), 18);
  for (const id of await nav.evaluateAll(nodes => nodes.map(node => node.dataset.tool))) {
    await frame.locator(`[data-tool="${id}"]`).click();
    assert.equal(await view().count(), 1);
    assert.equal(await view().locator('.error-box').count(), 0, `${id} shows an error`);
  }
  assert.match(await frame.title(), /DevDesk/);
  assert.match(await frame.locator('.workspace-footer').innerText(), /DevDesk for Qoder 0\.1\.0/);
  await frame.locator('.topbar .icon-btn').last().click();
  await frame.locator('.help-modal').waitFor();
  assert.match(await frame.locator('.help-body .path-box').innerText(), /[\\/]devdesk$/);
  assert.equal(await frame.locator('.help-modal a[href], .help-modal button[autofocus]').count(), 0);
  await frame.locator('.help-modal .icon-btn').click();
  await frame.locator('.help-modal').waitFor({ state: 'detached' });
  checks.push('18 tools render inside the sandbox under the Qoder content security policy');

  assert.equal(await frame.evaluate(() => document.documentElement.dataset.theme), 'light');
  await page.evaluate(() => window.setHostContext({ theme: 'dark' }));
  await frame.waitForFunction(() => document.documentElement.dataset.theme === 'dark');
  await frame.getByRole('button', { name: '切换主题' }).click();
  await frame.waitForFunction(() => document.documentElement.dataset.theme === 'light');
  await page.evaluate(() => window.setHostContext({ theme: 'dark' }));
  await page.waitForTimeout(300);
  assert.equal(await frame.evaluate(() => document.documentElement.dataset.theme), 'light');
  frame = await app();
  assert.equal(await frame.evaluate(() => document.documentElement.dataset.theme), 'light');
  await frame.evaluate(() => localStorage.removeItem('devdesk-qoder-theme'));
  frame = await app('?theme=dark');
  assert.equal(await frame.evaluate(() => document.documentElement.dataset.theme), 'dark');
  frame = await app();
  await frame.evaluate(() => localStorage.removeItem('devdesk-qoder-theme'));
  checks.push('theme follows the host until the user chooses one; the choice persists');

  await frame.locator('[data-tool="json"]').click();
  const json = frame.getByRole('textbox', { name: 'JSON 源码', exact: true });
  await json.fill('{"n":90071992547409931234,"a":[1,2]}');
  await frame.getByRole('button', { name: '格式化', exact: true }).click();
  await frame.waitForFunction(() => document.querySelector('[aria-label="JSON 源码"]').value.includes('\n'));
  assert.match(await json.inputValue(), /90071992547409931234/);
  checks.push('inline Blob worker formats JSON with lossless large integers');

  const blocked = await frame.evaluate(async () => { try { await fetch('https://example.com/devdesk-no-network'); return false; } catch { return true; } });
  assert.equal(blocked, true);
  await assert.rejects(frame.evaluate(() => window.devdesk.run('exec', {})), /未知工具操作/);
  const hash = await frame.evaluate(async () => (await window.devdesk.run('hash', { text: 'abc' })).output);
  assert.equal(hash, 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  checks.push('network is blocked by policy; calculations reach the plugin server');

  await frame.locator('[data-tool="notes"]').click();
  const note = frame.getByRole('textbox', { name: `${today} 的笔记`, exact: true });
  await note.fill('synthetic plugin note');
  await frame.getByRole('textbox', { name: '快速记录灵感', exact: true }).fill('synthetic unsaved idea');
  await frame.getByRole('button', { name: '立即保存', exact: true }).click();
  await frame.getByRole('button', { name: '保存灵感', exact: true }).click();
  await frame.getByText('全部更改已保存', { exact: true }).waitFor();
  await frame.getByRole('button', { name: '添加灵感', exact: true }).click();
  await frame.getByRole('button', { name: '删除', exact: true }).first().waitFor();
  await frame.getByText('灵感与草稿已保存', { exact: true }).waitFor();
  const stored = JSON.parse(await fs.readFile(path.join(dataDir, 'devdesk', 'notes.json'), 'utf8'));
  assert.equal(stored.entries[today], 'synthetic plugin note');
  // The idea autosaves 600 ms after the change, after the status text has already been read.
  const deadline = Date.now() + 10000;
  while (Date.now() < deadline && !JSON.parse(await fs.readFile(path.join(dataDir, 'devdesk', 'ideas.json'), 'utf8')).items.some(item => item.content === 'synthetic unsaved idea')) {
    await new Promise(resolve => setTimeout(resolve, 200));
  }
  assert.ok(JSON.parse(await fs.readFile(path.join(dataDir, 'devdesk', 'ideas.json'), 'utf8')).items.some(item => item.content === 'synthetic unsaved idea'));

  await frame.getByRole('button', { name: '删除', exact: true }).first().click();
  const dialog = frame.locator('.confirm-modal');
  await dialog.waitFor();
  assert.equal(await dialog.getByRole('button', { name: '删除', exact: true }).count(), 1);
  await dialog.getByRole('button', { name: '取消', exact: true }).click();
  await dialog.waitFor({ state: 'detached' });
  assert.equal(await frame.getByRole('button', { name: '删除', exact: true }).count(), 1);
  await frame.getByRole('button', { name: '删除', exact: true }).first().click();
  await dialog.getByRole('button', { name: '删除', exact: true }).click();
  await dialog.waitFor({ state: 'detached' });
  await frame.getByRole('button', { name: '立即保存', exact: true }).click();
  await frame.getByText('灵感与草稿已保存', { exact: true }).waitFor();
  assert.equal(await frame.getByRole('button', { name: '删除', exact: true }).count(), 0);
  checks.push('work notes and ideas save through the host; deletion asks inside the page');

  await frame.getByLabel('界面语言 / Interface language').selectOption('en');
  await frame.getByRole('heading', { name: 'Daily Notes', exact: true }).waitFor();
  frame = await app('?locale=en-US');
  await frame.getByRole('heading', { name: 'JSON Workbench', exact: true }).waitFor();
  await frame.getByLabel('界面语言 / Interface language').selectOption('zh-CN');
  await frame.getByRole('heading', { name: 'JSON 工作台', exact: true }).waitFor();
  frame = await app();
  checks.push('interface language follows the host or the stored choice');

  frame = await app();
  await frame.locator('[data-tool="notes"]').click();
  await frame.waitForFunction(day => { const input = document.querySelector(`[aria-label="${day} 的笔记"]`); return input && !input.disabled; }, today);
  assert.equal(await frame.getByRole('textbox', { name: `${today} 的笔记`, exact: true }).inputValue(), 'synthetic plugin note');
  checks.push('reopening the page restores records from the plugin data folder');

  await frame.evaluate(async day => {
    const current = await window.devdesk.loadNotes();
    window.devdesk.markDirty('notes', { entries: { ...current.entries, [day]: 'synthetic recovered note' } });
  }, today);
  frame = await app();
  await frame.locator('[data-tool="notes"]').click();
  await frame.getByRole('button', { name: '恢复并保存', exact: true }).click();
  await frame.waitForFunction(day => document.querySelector(`[aria-label="${day} 的笔记"]`)?.value === 'synthetic recovered note', today);
  checks.push('an unsaved recovery copy is offered and restored explicitly');

  await frame.locator('[data-tool="qr"]').click();
  const qr = await QRCode.toBuffer('devdesk-qoder-synthetic-qr', { width: 256 });
  await frame.locator('input[aria-label="选择待识别的本地二维码图片"]').setInputFiles({ name: 'synthetic-qr.png', mimeType: 'image/png', buffer: qr });
  await frame.waitForFunction(() => document.querySelector('[aria-label="二维码识别文本结果"]')?.value === 'devdesk-qoder-synthetic-qr');
  checks.push('inline QR worker decodes a synthetic PNG');

  await frame.locator('[data-tool="capture"]').click();
  await view().locator('input[type="file"]').setInputFiles({ name: 'synthetic.png', mimeType: 'image/png', buffer: qr });
  await frame.getByRole('button', { name: '导出 PNG', exact: true }).waitFor();
  const png = page.waitForEvent('download');
  await frame.getByRole('button', { name: '导出 PNG', exact: true }).click();
  await view().getByText('截图已保存。', { exact: true }).waitFor();
  const pngFile = path.join(artifacts, 'export.png');
  await (await png).saveAs(pngFile);
  assert.equal((await fs.readFile(pngFile)).subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
  await fs.rm(pngFile);
  checks.push('screenshot editor exports a PNG through the host save dialog');

  await frame.evaluate(() => {
    window.recordedBytes = 0;
    const NativeRecorder = window.MediaRecorder;
    window.MediaRecorder = class extends NativeRecorder {
      constructor(...args) { super(...args); this.addEventListener('dataavailable', event => { window.recordedBytes += event.data.size; }); }
    };
    navigator.mediaDevices.getDisplayMedia = async () => {
      const canvas = document.createElement('canvas'); canvas.width = 320; canvas.height = 180;
      const ctx = canvas.getContext('2d'); ctx.fillStyle = '#4466aa'; ctx.fillRect(0, 0, 320, 180);
      const stream = canvas.captureStream(10);
      window.syntheticStreams = [stream];
      window.syntheticFrames = 0;
      const draw = () => {
        if (stream.getVideoTracks()[0].readyState !== 'live') return;
        window.syntheticFrames++;
        ctx.fillStyle = window.syntheticFrames % 2 ? '#4466aa' : '#335599'; ctx.fillRect(0, 0, 320, 180);
        requestAnimationFrame(draw);
      };
      requestAnimationFrame(draw);
      return stream;
    };
  });
  await frame.getByLabel('录屏容器', { exact: true }).selectOption('webm');
  await frame.getByRole('button', { name: '开始无声录屏', exact: true }).click();
  await frame.waitForFunction(() => [...document.querySelectorAll('button')].some(button => button.textContent === '停止录屏' && !button.disabled));
  await frame.waitForFunction(() => window.recordedBytes > 0);
  await frame.getByRole('button', { name: '停止录屏', exact: true }).click();
  await frame.getByRole('button', { name: '下载视频', exact: true }).waitFor();
  await frame.waitForFunction(() => document.querySelector('video[aria-label="已录制视频预览"]')?.videoWidth === 320);
  assert.equal(await frame.evaluate(() => window.syntheticStreams.every(stream => stream.getVideoTracks().every(track => track.readyState === 'ended'))), true);
  const video = page.waitForEvent('download');
  await frame.getByRole('button', { name: '下载视频', exact: true }).click();
  await view().getByText('视频已保存。', { exact: true }).waitFor();
  const videoFile = path.join(artifacts, 'export.webm');
  await (await video).saveAs(videoFile);
  const videoBytes = await fs.readFile(videoFile);
  assert.ok(videoBytes.length > 0);
  assert.equal(videoBytes.subarray(0, 4).toString('hex'), '1a45dfa3');
  await fs.rm(videoFile);
  await frame.getByRole('button', { name: '丢弃视频', exact: true }).click();
  assert.equal(await frame.locator('.confirm-modal').count(), 0, 'an exported video is discarded without asking');
  await frame.locator('.confirm-modal').waitFor({ state: 'detached' });
  checks.push('recording with a synthetic stream is saved through the host save dialog');

  assert.equal(downloads.length, 2);
  assert.ok(downloads.every(file => file.size > 0));
  await frame.locator('[data-tool="notes"]').click();
  await page.screenshot({ path: path.join(artifacts, 'qoder-plugin-zh.png') });
  await frame.getByLabel('界面语言 / Interface language').selectOption('en');
  await page.screenshot({ path: path.join(artifacts, 'qoder-plugin-en.png') });
  await frame.locator('.topbar .icon-btn').last().click();
  await frame.locator('.help-modal').waitFor();
  await page.screenshot({ path: path.join(artifacts, 'qoder-plugin-help.png') });

  assert.deepEqual(errors, []);
  assert.deepEqual(externalRequests, []);
  assert.equal(harness.stderr(), '');
  const report = {
    ok: true, checks, browser: await browser.version(), pageBytes: harness.pageBytes, downloads: downloads.map(file => `${file.name} (${file.size} bytes)`),
    // Expected: the harness favicon, and the two CSP refusals of the deliberate network probe.
    unexpectedConsoleErrors: consoleErrors.filter(text => !/404 \(Not Found\)|Content Security Policy/.test(text)), limitations: [
      'Host is a test stand-in for the MCP App container, not the installed Qoder app',
      'Screen sharing uses a synthetic stream; the real picker, clipboard and EyeDropper are not exercised',
      'File saving is verified through the stand-in host download handler, not the Qoder Save As dialog',
    ],
  };
  await fs.writeFile(path.join(artifacts, 'browser-result.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
} finally {
  await browser?.close();
  await harness.close();
  await fs.rm(dataDir, { recursive: true, force: true });
}
