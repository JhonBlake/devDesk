// Captures 16:9 showcase screenshots of the built page inside the test host.
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { chromium } from 'playwright';
import { startFixture } from '../tests/host-fixture.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.join(root, 'assets', 'screenshots');
await fs.mkdir(out, { recursive: true });

// Same shell/slot adapter as tests/browser-check.mjs; host HTTP and bundles are real.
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
  window.showDevDesk=()=>{if(window.mainComponent) app.render(React.createElement(window.mainComponent));};
  window.showDevDesk();
};
// Capture the main registration separately, as real DSH slots do.
const originalMapSet=registrations.set.bind(registrations);
registrations.set=(key,value)=>{if(!window.mainComponent)window.mainComponent=value;return originalMapSet(key,value)};
`, resolveDir: root }, bundle: true, write: false, platform: 'browser', format: 'iife', define: { 'process.env.NODE_ENV': '"production"' } })).outputFiles[0].text;

const samples = {
  json: '{"order":{"id":"20261208001","status":"paid","amount":129.9,"items":[{"sku":"KB-87","name":"机械键盘","qty":1,"price":99.9},{"sku":"MS-02","name":"无线鼠标","qty":1,"price":30}]},"customer":{"name":"张三","level":"gold","email":"zhangsan@example.com"},"paidAt":"2026-12-08T09:30:00+08:00"}',
  sql: "select u.id, u.name, count(o.id) as orders from users u left join orders o on o.user_id = u.id where u.created_at >= '2026-01-01' group by u.id, u.name order by orders desc limit 20;",
  cron: '0 9 * * 1-5',
  notes: [
    '## 今日工作',
    '- 完成订单导出接口联调，修复金额精度问题',
    '- 补充对账单单元测试，覆盖率提升到 82%',
    '- 评审采购流程重构方案，确认分两期上线',
    '',
    '## 明日计划',
    '- 发布 1.0.9 版本，观察线上日志',
    '',
    '## 备注',
    '- 导出任务高峰期需要限流，阈值待确认',
  ].join('\n'),
};

const fixture = await startFixture();
let browser;
try {
  browser = await chromium.launch({ channel: 'msedge', headless: true });
  const context = await browser.newContext({ viewport: { width: 1280, height: 752 } });
  const page = await context.newPage();
  // Diagnostic output only; the UI checks live in tests/browser-check.mjs.
  const problems = [];
  page.on('pageerror', error => problems.push(error.message));
  page.on('console', message => { if (message.type() === 'error') problems.push(message.text()); });

  for (const [name, tool, fill, reveal, block] of [
    ['01-json-zh', 'json', async frame => {
      await frame.getByRole('textbox', { name: 'JSON 源码', exact: true }).fill(samples.json);
      await frame.getByRole('button', { name: '格式化', exact: true }).click();
      await frame.waitForFunction(() => document.querySelector('[aria-label="JSON 源码"]').value.includes('\n'));
    }],
    ['02-sql-zh', 'sql', async frame => {
      await frame.locator('.tool-view:not([hidden]) textarea').first().fill(samples.sql);
      await frame.locator('.tool-view:not([hidden]) button[data-run]').click();
      await frame.waitForTimeout(1500);
    }],
    ['03-cron-zh', 'cron', async frame => {
      await frame.locator('.tool-view:not([hidden]) textarea').first().fill(samples.cron);
      await frame.locator('.tool-view:not([hidden]) button[data-run]').click();
      await frame.waitForFunction(() => [...document.querySelectorAll('.tool-view:not([hidden]) textarea')].some(area => area.readOnly && area.value.trim()));
    }, '[aria-label="Cron 运行时间与解释结果"]', 'center'],
    ['04-diff-zh', 'diff', async frame => {
      const areas = frame.locator('.tool-view:not([hidden]) textarea');
      await areas.nth(0).fill('server:\n  port: 8080\nlogging:\n  level: info\nfeatures:\n  export: true');
      await areas.nth(1).fill('server:\n  port: 8443\n  tls: true\nlogging:\n  level: debug\nfeatures:\n  export: true\n  import: false');
      await frame.locator('.tool-view:not([hidden]) button[data-run]').click();
      await frame.locator('.tool-view:not([hidden]) .diff-output').first().waitFor();
    }, '.diff-add', 'end'],
    ['05-notes-zh', 'notes', async frame => {
      const today = await frame.evaluate(() => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; });
      await frame.getByRole('textbox', { name: `${today} 的笔记`, exact: true }).fill(samples.notes);
      await frame.waitForTimeout(2500);
    }, 'textarea[aria-label$=" 的笔记"]', 'end'],
  ]) {
    try {
      await page.goto(fixture.loginUrl);
      await page.addScriptTag({ content: harness });
      await page.addScriptTag({ content: await fs.readFile(path.join(root, 'lib/client.js'), 'utf8') });
      await page.evaluate(() => window.startDevDesk());
      await page.waitForFunction(() => window.mainComponent, null, { timeout: 15000 });
      await page.evaluate(() => window.showDevDesk());
      await page.frameLocator('iframe').locator('.nav-item').first().waitFor();
      const frame = page.frames().find(item => item.url().includes('/api/devdesk/page'));
      await frame.locator(`[data-tool="${tool}"]`).click();
      await frame.waitForFunction(() => document.fonts.status === 'loaded');
      await fill(frame);
      // Let status toasts disappear and frame the page from the top.
      await page.waitForTimeout(5000);
      await frame.evaluate(() => {
        document.querySelectorAll('*').forEach(element => { if (element.scrollTop) element.scrollTop = 0; });
        if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
      });
      await page.waitForTimeout(800);
      await page.mouse.move(640, 360);
      if (reveal) {
        await frame.evaluate(([selector, block]) => document.querySelector(`.tool-view:not([hidden]) ${selector}`)?.scrollIntoView({ block }), [reveal, block]);
        await page.waitForTimeout(300);
      }
      await page.screenshot({ path: path.join(out, `${name}.png`), clip: { x: 0, y: 32, width: 1280, height: 720 } });
      console.log(`captured ${name}`);
    } catch (error) {
      console.log(`FAILED ${name}: ${error.message.split('\n')[0]}`);
      problems.slice(0, 5).forEach(problem => console.log(`  ${problem.slice(0, 300)}`));
      problems.length = 0;
    }
  }
} finally {
  await browser?.close();
  await fixture.stop();
}
