import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { chromium } from 'playwright';
import QRCode from 'qrcode';
import { startFixture } from './host-fixture.mjs';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
// The shell/slot renderer is a test adapter, not a claim to run the full DSH app.
// Host HTTP, authentication, routes and the plugin bundles are the real ones.
const harness = (await build({ absWorkingDir: root, stdin: { contents: `
import * as React from 'react';
import {createRoot} from 'react-dom/client';
const registrations = new Map();
const effects = [];
let rpcId=0;
window.__ModuleLoader__={load(module){
  window.pluginModule=module.factory(name=>{if(name==='react') return React; throw Error(name)});
}};
window.startDevDesk=()=>{
  document.body.style.margin='0';
  document.body.innerHTML='<div id="shell" style="position:fixed;inset:32px 0 0"></div>';
  window.pluginModule.apply({
    effect(fn){effects.push(fn())},
    slots:{inject(key,fn){effects.push(fn())},register(options,Component){registrations.set(options.key||options.id,Component);return ()=>{}}},
    connection:{rpc:{async call(channel,method,payload,signal){
      const id=String(++rpcId);
      const response=await fetch('.'+channel+'/'+method,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({type:'client-request',rpcId:id,method,payload}),signal});
      if(!response.ok)throw Error('HTTP '+response.status);
      const envelope=await response.json();
      if(envelope.rpcId!==id)throw Error('Mismatched RPC id');
      return envelope.result;
    }}}
  });
  const app=createRoot(document.getElementById('shell'));
  // The sidebar icon and main panel share id; only the keyed main is retained below.
  window.showDevDesk=()=>app.render(React.createElement(window.mainComponent));
  window.hideDevDesk=()=>app.render(React.createElement('div',null,'Other DSH panel'));
  window.stopDevDesk=()=>{app.unmount();effects.reverse().forEach(fn=>fn?.())};
  window.showDevDesk();
};
// Capture the main registration separately, as real DSH slots do.
const originalMapSet=registrations.set.bind(registrations);
registrations.set=(key,value)=>{if(!window.mainComponent)window.mainComponent=value;return originalMapSet(key,value)};
`, resolveDir: root }, bundle: true, write: false, platform: 'browser', format: 'iife', define: { 'process.env.NODE_ENV': '"production"' } })).outputFiles[0].text;
const fixture = await startFixture();
const browser = await chromium.launch({ channel: 'msedge', headless: true });
const context = await browser.newContext({ viewport: { width: 1460, height: 1000 }, acceptDownloads: true });
const page = await context.newPage();
const errors = [], externalRequests = [], checks = [];
page.on('pageerror', error => errors.push(error.message));
page.on('dialog', dialog => dialog.accept());
page.on('request', request => { if (!request.url().startsWith(fixture.url) && /^https?:/.test(request.url())) externalRequests.push(request.url()); });
async function mount() {
  await page.goto(fixture.loginUrl);
  await page.addScriptTag({ content: harness });
  await page.addScriptTag({ content: await fs.readFile(path.join(root, 'lib/client.js'), 'utf8') });
  await page.evaluate(() => window.startDevDesk());
  await page.frameLocator('iframe').locator('.nav-item').first().waitFor();
  return page.frames().find(frame => frame.url().includes('/api/devdesk/page'));
}
try {
  let frame = await mount();
  const nav = frame.locator('.nav-item');
  assert.equal(await nav.count(), 18);
  for (const id of await nav.evaluateAll(nodes => nodes.map(node => node.dataset.tool))) {
    await frame.locator(`[data-tool="${id}"]`).click();
    assert.equal(await frame.locator('.tool-view:not([hidden])').count(), 1);
    assert.equal(await frame.locator('.tool-view:not([hidden]) .error-box').count(), 0);
  }
  checks.push('18 navigation tools render');
  await frame.locator('[data-tool="json"]').click();
  const json = frame.getByRole('textbox', { name: 'JSON 源码', exact: true });
  await json.fill('{"n":90071992547409931234,"a":[1,2]}');
  await frame.getByRole('button', { name: '格式化', exact: true }).click();
  await frame.waitForFunction(() => document.querySelector('[aria-label="JSON 源码"]').value.includes('\n'));
  assert.match(await json.inputValue(), /90071992547409931234/);
  checks.push('JSON worker and lossless numbers');
  const unique = await frame.evaluate(() => window.instanceMarker = crypto.randomUUID());
  await page.evaluate(() => window.hideDevDesk());
  await page.waitForFunction(() => document.querySelector('iframe').style.display === 'none');
  await page.evaluate(() => window.showDevDesk());
  await page.waitForFunction(() => document.querySelector('iframe').style.display === 'block');
  assert.equal(await frame.evaluate(() => window.instanceMarker), unique);
  assert.match(await json.inputValue(), /90071992547409931234/);
  checks.push('DSH panel switches retain iframe and input');
  const blocked = await frame.evaluate(async () => { try { await fetch('https://example.com/devdesk-no-network'); return false; } catch { return true; } });
  assert.equal(blocked, true);
  await assert.rejects(frame.evaluate(() => window.devdesk.run('exec', {})), /未知工具操作/);
  checks.push('CSP blocks external network; unsupported actions rejected');
  await frame.locator('[data-tool="notes"]').click();
  const today = await frame.evaluate(() => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`; });
  const note = frame.getByRole('textbox', { name: `${today} 的笔记`, exact: true });
  await note.fill('synthetic plugin note');
  await frame.getByRole('textbox', { name: '快速记录灵感', exact: true }).fill('synthetic unsent idea');
  await frame.getByRole('button', { name: '立即保存', exact: true }).click();
  await frame.getByRole('button', { name: '保存灵感', exact: true }).click();
  await frame.getByText('全部更改已保存', { exact: true }).waitFor();
  await frame.getByText('灵感与草稿已保存', { exact: true }).waitFor();
  await frame.getByLabel('笔记日期', { exact: true }).fill('2026-01-02');
  await frame.getByRole('button', { name: '打开日期', exact: true }).click();
  await frame.locator('[data-tool="json"]').click();
  await frame.locator('[data-tool="notes"]').click();
  assert.equal(await note.inputValue(), 'synthetic plugin note');
  await frame.getByRole('button', { name: '立即保存', exact: true }).click();
  checks.push('notes, idea drafts, manual save and today on re-entry');
  await frame.getByLabel('界面语言 / Interface language').selectOption('en');
  await frame.getByRole('heading', { name: 'Daily Notes', exact: true }).waitFor();
  assert.equal(await frame.getByRole('textbox', { name: 'Quickly capture an idea', exact: true }).inputValue(), 'synthetic unsent idea');
  await frame.getByLabel('界面语言 / Interface language').selectOption('zh-CN');
  checks.push('language switching preserves data');
  frame = await mount();
  await frame.locator('[data-tool="notes"]').click();
  await frame.waitForFunction(today => {
    const note = document.querySelector(`[aria-label="${today} 的笔记"]`);
    const idea = document.querySelector('[aria-label="快速记录灵感"]');
    return note && !note.disabled && idea && !idea.disabled;
  }, today);
  assert.equal(await frame.getByRole('textbox', { name: `${today} 的笔记`, exact: true }).inputValue(), 'synthetic plugin note');
  assert.equal(await frame.getByRole('textbox', { name: '快速记录灵感', exact: true }).inputValue(), 'synthetic unsent idea');
  checks.push('reload restores host-backed notes and idea drafts');
  await frame.evaluate(async today => {
    const current = await window.devdesk.loadNotes();
    window.devdesk.markDirty('notes', { entries: { ...current.entries, [today]: 'synthetic recovered note' } });
  }, today);
  frame = await mount();
  await frame.locator('[data-tool="notes"]').click();
  await frame.getByRole('button', { name: '恢复并保存', exact: true }).click();
  await frame.waitForFunction(today => document.querySelector(`[aria-label="${today} 的笔记"]`)?.value === 'synthetic recovered note', today);
  checks.push('same-tab recovery is explicit and saved');
  await frame.evaluate(async () => {
    const info = await window.devdesk.info();
    sessionStorage.setItem(`devdesk-dsh:recovery:${info.storageId}:notes`, JSON.stringify({ revision: 'stale-synthetic-version', value: { entries: { '2026-01-01': 'stale local draft' } } }));
  });
  frame = await mount();
  await frame.locator('[data-tool="notes"]').click();
  await frame.getByRole('button', { name: '导出恢复副本 JSON', exact: true }).waitFor();
  assert.equal(await frame.getByRole('button', { name: '恢复并保存', exact: true }).count(), 0);
  const recoveryDownload = page.waitForEvent('download');
  await frame.getByRole('button', { name: '导出恢复副本 JSON', exact: true }).click();
  assert.match((await recoveryDownload).suggestedFilename(), /recovery\.json$/);
  await frame.getByRole('button', { name: '丢弃副本，加载宿主版本', exact: true }).click();
  await frame.waitForFunction(today => document.querySelector(`[aria-label="${today} 的笔记"]`)?.value === 'synthetic recovered note', today);
  checks.push('conflicting recovery can export but cannot overwrite host records');
  await frame.locator('[data-tool="qr"]').click();
  const qr = await QRCode.toBuffer('devdesk-dsh-synthetic-qr', { width: 256 });
  await frame.locator('input[aria-label="选择待识别的本地二维码图片"]').setInputFiles({ name: 'synthetic-qr.png', mimeType: 'image/png', buffer: qr });
  await frame.waitForFunction(() => document.querySelector('[aria-label="二维码识别文本结果"]')?.value === 'devdesk-dsh-synthetic-qr');
  checks.push('offline QR worker decodes synthetic PNG');
  await frame.locator('[data-tool="capture"]').click();
  await frame.locator('.tool-view:not([hidden]) input[type="file"]').setInputFiles({ name: 'synthetic.png', mimeType: 'image/png', buffer: qr });
  await frame.getByRole('button', { name: '导出 PNG', exact: true }).waitFor();
  const downloadPromise = page.waitForEvent('download');
  await frame.getByRole('button', { name: '导出 PNG', exact: true }).click();
  const download = await downloadPromise;
  assert.match(download.suggestedFilename(), /\.png$/);
  checks.push('local screenshot editor and browser PNG download');
  await frame.evaluate(() => {
    window.syntheticStreams = [];
    window.recordedBytes = 0;
    const NativeRecorder = window.MediaRecorder;
    window.MediaRecorder = class extends NativeRecorder {
      constructor(...args) { super(...args); this.addEventListener('dataavailable', event => { window.recordedBytes += event.data.size; }); }
    };
    navigator.mediaDevices.getDisplayMedia = async () => {
      const canvas = document.createElement('canvas'); canvas.width = 320; canvas.height = 180;
      const ctx = canvas.getContext('2d'); ctx.fillStyle = '#4466aa'; ctx.fillRect(0,0,320,180);
      const stream = canvas.captureStream(10); window.syntheticStreams.push(stream);
      window.syntheticFrames = 0;
      const draw = () => {
        if (stream.getVideoTracks()[0].readyState !== 'live') return;
        window.syntheticFrames++;
        ctx.fillStyle = window.syntheticFrames % 2 ? '#4466aa' : '#335599'; ctx.fillRect(0,0,320,180);
        requestAnimationFrame(draw);
      };
      requestAnimationFrame(draw); return stream;
    };
  });
  await frame.getByLabel('录屏容器', { exact: true }).selectOption('webm');
  await frame.getByRole('button', { name: '开始无声录屏', exact: true }).click();
  await frame.getByRole('button', { name: '停止录屏', exact: true }).waitFor({ state: 'visible' });
  await frame.waitForFunction(() => [...document.querySelectorAll('button')].some(b => b.textContent === '停止录屏' && !b.disabled));
  await frame.waitForFunction(() => window.recordedBytes > 0);
  await frame.getByRole('button', { name: '停止录屏', exact: true }).click();
  await frame.getByRole('button', { name: '下载视频', exact: true }).waitFor();
  await frame.waitForFunction(() => document.querySelector('video[aria-label="已录制视频预览"]')?.videoWidth === 320);
  assert.equal(await frame.evaluate(() => window.syntheticStreams.every(stream => stream.getTracks().every(track => track.readyState === 'ended'))), true);
  const videoDownload = page.waitForEvent('download');
  await frame.getByRole('button', { name: '下载视频', exact: true }).click();
  assert.match((await videoDownload).suggestedFilename(), /\.(mp4|webm)$/);
  checks.push('synthetic-stream recording, supported container, stopped tracks and download');
  await frame.locator('[data-tool="notes"]').click();
  await fs.mkdir(path.join(root, 'artifacts'), { recursive: true });
  await page.screenshot({ path: path.join(root, 'artifacts/dsh-plugin-zh.png') });
  assert.deepEqual(errors, []);
  assert.deepEqual(externalRequests, []);
  const report = { ok: true, checks, browser: await browser.version(), limitations: ['Minimal synthetic DSH shell; actual official Host/Connection packages', 'No real screen or clipboard capture', 'Full user DSH Desktop installation not performed'] };
  await fs.writeFile(path.join(root, 'artifacts/browser-result.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
} catch (error) {
  const frame = page.frames().find(item => item.url().includes('/api/devdesk/page'));
  console.error(JSON.stringify({ checks, errors, visibleTool: await frame?.locator('.tool-view:not([hidden])').innerText().catch(() => ''), error: error.message }, null, 2));
  throw error;
} finally { await context.close(); await browser.close(); await fixture.stop(); }
