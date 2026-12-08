// Captures 16:9 showcase screenshots of the built page for the marketplace listing.
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { startHarness } from '../tests/host-harness.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.join(root, 'publish', 'screenshots');
await fs.mkdir(out, { recursive: true });
const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'devdesk-shots-'));
const harness = await startHarness({ dataDir });
let browser;
try {
  browser = await chromium.launch({ channel: 'msedge', headless: true });
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  await context.exposeFunction('hostCall', (method, params) => harness.hostCall(method, params));
  const page = await context.newPage();

  const samples = {
    json: '{"order":{"id":"20261208001","status":"paid","amount":129.9,"items":[{"sku":"KB-87","name":"机械键盘","qty":1,"price":99.9},{"sku":"MS-02","name":"无线鼠标","qty":1,"price":30}]},"customer":{"name":"张三","level":"gold","email":"zhangsan@example.com"},"paidAt":"2026-12-08T09:30:00+08:00"}',
    sql: "select u.id, u.name, count(o.id) as orders from users u left join orders o on o.user_id = u.id where u.created_at >= '2026-01-01' group by u.id, u.name order by orders desc limit 20;",
    jwt: `${Buffer.from('{"alg":"HS256","typ":"JWT"}').toString('base64url')}.${Buffer.from('{"sub":"888","name":"zhangsan","role":"admin","iat":1765156000,"exp":1767748000}').toString('base64url')}.${Buffer.from('demo-signature-not-valid').toString('base64url')}`,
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

  for (const [name, tool, query, fill, reveal] of [
    ['01-json-zh', 'json', '', async frame => {
      const input = frame.getByRole('textbox', { name: 'JSON 源码', exact: true });
      await input.fill(samples.json);
      await frame.getByRole('button', { name: '格式化', exact: true }).click();
      await frame.waitForFunction(() => document.querySelector('[aria-label="JSON 源码"]').value.includes('\n'));
    }],
    ['02-json-dark', 'json', '?theme=dark', async frame => {
      const input = frame.getByRole('textbox', { name: 'JSON 源码', exact: true });
      await input.fill(samples.json);
      await frame.getByRole('button', { name: '格式化', exact: true }).click();
      await frame.waitForFunction(() => document.querySelector('[aria-label="JSON 源码"]').value.includes('\n'));
    }],
    ['03-json-en', 'json', '?locale=en-US', async frame => {
      await frame.getByRole('textbox', { name: 'JSON source', exact: true }).fill(samples.json);
      await frame.getByRole('button', { name: 'Format', exact: true }).click();
      await frame.waitForFunction(() => document.querySelector('textarea').value.includes('\n'));
    }],
    ['04-sql-zh', 'sql', '', async frame => {
      await frame.locator('.tool-view:not([hidden]) textarea').first().fill(samples.sql);
      await frame.locator('.tool-view:not([hidden]) button[data-run]').click();
      await frame.waitForTimeout(1500);
    }],
    ['05-cron-zh', 'cron', '', async frame => {
      await frame.getByLabel('Cron 表达式', { exact: true }).fill(samples.cron);
      await frame.locator('.tool-view:not([hidden]) button[data-run]').click();
      await frame.locator('[aria-label="Cron 运行时间与解释结果"]').filter({ hasText: /\S/ }).waitFor();
    }, '[aria-label="Cron 运行时间与解释结果"]'],
    ['06-jwt-zh', 'jwt', '', async frame => {
      await frame.locator('.tool-view:not([hidden]) textarea').first().fill(samples.jwt);
      await frame.locator('.tool-view:not([hidden]) button[data-run]').click();
      await frame.waitForFunction(() => [...document.querySelectorAll('.tool-view:not([hidden]) textarea')].some(area => area.readOnly && area.value.trim()));
    }],
    ['07-diff-zh', 'diff', '', async frame => {
      const areas = frame.locator('.tool-view:not([hidden]) textarea');
      await areas.nth(0).fill('server:\n  port: 8080\nlogging:\n  level: info\nfeatures:\n  export: true');
      await areas.nth(1).fill('server:\n  port: 8443\n  tls: true\nlogging:\n  level: debug\nfeatures:\n  export: true\n  import: false');
      await frame.locator('.tool-view:not([hidden]) button[data-run]').click();
      await frame.locator('.tool-view:not([hidden]) .diff-add').first().waitFor();
    }, '.diff-output'],
    ['08-notes-zh', 'notes', '', async frame => {
      const today = await frame.evaluate(() => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; });
      await frame.getByRole('textbox', { name: `${today} 的笔记`, exact: true }).fill(samples.notes);
      await frame.waitForTimeout(2500);
    }],
  ]) {
    try {
      await page.goto(`${harness.url}${query}`);
      const frame = page.frameLocator('#app');
      await frame.locator('.nav-item').first().waitFor();
      const child = page.frames().find(item => item.url().endsWith('/app.html'));
      await child.locator(`[data-tool="${tool}"]`).click();
      await child.waitForFunction(() => document.fonts.status === 'loaded');
      if (fill) await fill(child);
      // Let status toasts disappear and frame the page from the top.
      await page.waitForTimeout(5000);
      await child.evaluate(() => {
        document.querySelectorAll('*').forEach(element => { if (element.scrollTop) element.scrollTop = 0; });
        if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
      });
      await page.waitForTimeout(800);
      if (reveal) {
        await child.evaluate(selector => document.querySelector(`.tool-view:not([hidden]) ${selector}`)?.scrollIntoView({ block: 'center' }), reveal);
        await page.waitForTimeout(300);
      }
      await page.screenshot({ path: path.join(out, `${name}.png`) });
      console.log(`captured ${name}`);
    } catch (error) {
      console.log(`FAILED ${name}: ${error.message.split('\n')[0]}`);
    }
  }
} finally {
  await browser?.close();
  await harness.close();
  await fs.rm(dataDir, { recursive: true, force: true });
}
