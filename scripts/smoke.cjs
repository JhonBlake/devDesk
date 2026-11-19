const { _electron: electron } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const artifacts = path.join(root, 'tests', 'artifacts');
fs.mkdirSync(artifacts, { recursive: true });
const dataDir = path.join(artifacts, 'profile');
const execPath = process.env.DEVDESK_EXECUTABLE || require('electron');
(async () => {
  let desktop, originalClipboard;
  try {
    const args = process.env.DEVDESK_EXECUTABLE ? [] : [root];
    if (process.env.DEVDESK_LOW_MEMORY === '1') args.push('--disable-gpu', '--js-flags=--max-old-space-size=256');
    desktop = await electron.launch({ executablePath: execPath, args, env: { ...process.env, ELECTRON_RUN_AS_NODE: undefined, DEVDESK_TEST_DATA: dataDir } });
    await desktop.evaluate(async ({ clipboard, ClipboardItem }) => { globalThis.__smokeClipboard = await Promise.all((await clipboard.read()).map(async item => new ClipboardItem(Object.fromEntries(await Promise.all(item.types.map(async type => [type, await item.getType(type)])))))); });
    originalClipboard = true;
    const page = await desktop.firstWindow();
    await page.waitForSelector('.app-shell');
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    const run = (action, payload) => page.evaluate(({ action, payload }) => window.devdesk.run(action, payload), { action, payload });
    assert.equal((await page.evaluate(() => window.devdesk.info())).offline, true);
    assert.equal(await page.evaluate(() => typeof window.require), 'undefined');
    assert.equal(await page.evaluate(() => fetch('https://example.com').then(() => false).catch(() => true)), true);
    assert.equal((await run('hash', { text: 'abc', algorithm: 'md5', encoding: 'hex' })).output, '900150983cd24fb0d6963f7d28e17f72');
    const aes = { algorithm: 'aes-256-gcm', key: '01234567890123456789012345678901', iv: '012345678901', keyEncoding: 'utf8', inputEncoding: 'base64', outputEncoding: 'base64' };
    const encrypted = await run('cipher', { ...aes, mode: 'encrypt', text: '离线加密测试' });
    assert.equal((await run('cipher', { ...aes, mode: 'decrypt', text: encrypted.output, tag: encrypted.tag })).output, '离线加密测试');
    const sm4 = { algorithm: 'sm4-cbc', key: '0123456789abcdef', iv: '0123456789abcdef', keyEncoding: 'utf8', inputEncoding: 'base64', outputEncoding: 'base64' };
    const sm4Encrypted = await run('cipher', { ...sm4, mode: 'encrypt', text: '国密 SM4' });
    assert.equal((await run('cipher', { ...sm4, mode: 'decrypt', text: sm4Encrypted.output })).output, '国密 SM4');
    const token = await run('jwt', { mode: 'sign', algorithm: 'HS256', payload: '{"sub":"test"}', header: '{}', key: 'test-key-only-not-production' });
    assert.equal((await run('jwt', { mode: 'verify', algorithm: 'HS256', token: token.output, key: 'test-key-only-not-production' })).valid, true);
    const generated = await run('password', { length: 20, count: 4, upper: true, lower: true, digits: true, symbols: true, excludeSimilar: true });
    assert.equal(generated.passwords.length, 4);
    assert.ok(generated.passwords.every(p => p.length === 20));
    const yaml = '# comment\nserver:\n  port: 8080 # port\n';
    const properties = await run('config', { mode: 'yaml-to-properties', text: yaml });
    assert.ok(properties.output.includes('comment'));
    const yamlAgain = await run('config', { mode: 'properties-to-yaml', text: properties.output });
    assert.ok(yamlAgain.output.includes('8080'));
    assert.ok((await run('request', { method: 'POST', url: 'https://example.com/test', headers: 'Content-Type: application/json', query: 'q=中文', body: '{"ok":true}', format: 'http' })).output.includes('POST '));
    assert.ok((await run('time', { mode: 'timestamp', value: '0', unit: 'seconds', timezone: 'utc' })).output.includes('1970-01-01'));
    const encoded = await run('codec', { mode: 'base64-encode', text: '中文 UTF-8' });
    assert.equal((await run('codec', { mode: 'base64-decode', text: encoded.output })).output, '中文 UTF-8');
    assert.equal((await run('regex', { pattern: '\\d+', flags: 'g', text: 'a12 b34' })).total, 2);
    assert.ok((await run('diff', { before: 'a\nb\n', after: 'a\nc\n', ignoreWhitespace: false })).added > 0);
    let timedOut = false;
    try { await run('regex', { pattern: '(a+)+$', flags: '', text: 'a'.repeat(80) + '!' }); } catch (e) { timedOut = e.message.includes('2 秒'); }
    assert.ok(timedOut, 'catastrophic regex must time out');
    await page.evaluate(() => window.devdesk.saveNotes({ entries: { '2026-11-17': '离线工作记录测试' } }));
    assert.equal((await page.evaluate(() => window.devdesk.loadNotes())).entries['2026-11-17'], '离线工作记录测试');
    await page.evaluate(() => window.devdesk.copy('DevDesk 剪贴板验证'));
    assert.equal(await desktop.evaluate(({ clipboard }) => clipboard.readText()), 'DevDesk 剪贴板验证');
    const names = ['JSON 工作台','JWT 工具','请求构建器','正则测试','文本比对','Cron 表达式','SQL 工具','结构化对比','文本批处理','时间转换','编码转换','配置转换','加密与摘要','随机密码','二维码','颜色助手','截图与录屏','每日工作'];
    for (const name of names) {
      await page.locator('.nav-item', { hasText: name }).click();
      await page.waitForFunction(() => !!document.querySelector('.tool-view:not([hidden])'));
      assert.equal(await page.locator('.tool-view:not([hidden])').getByText('此工具遇到错误：', { exact: false }).count(), 0, name);
      console.log('PAGE OK', name);
    }
    await page.locator('.nav-item', { hasText: 'JSON 工作台' }).click();
    await page.screenshot({ path: path.join(artifacts, 'json-light.png'), fullPage: true });
    await page.getByRole('button', { name: '切换主题', exact: true }).click();
    await page.screenshot({ path: path.join(artifacts, 'json-dark.png'), fullPage: true });
    await page.getByRole('button', { name: '切换主题', exact: true }).click();
    await page.locator('.nav-item', { hasText: '加密与摘要' }).click();
    await page.screenshot({ path: path.join(artifacts, 'crypto.png'), fullPage: true });
    const sources = await page.evaluate(() => window.devdesk.sources());
    assert.ok(sources.length > 0, 'desktop sources');
    const screenSource = sources.find(s => s.id.startsWith('screen:')) || sources[0];
    const shot = await page.evaluate(id => window.devdesk.screenshot({ sourceId: id, hideWindow: true }), screenSource.id);
    assert.ok(shot.dataUrl.startsWith('data:image/png;base64,'));
    assert.ok(shot.width > 100 && shot.height > 100);
    await desktop.evaluate(({ dialog }, output) => { dialog.showSaveDialog = async () => ({ canceled: false, filePath: output }); }, path.join(artifacts, 'recording-smoke.webm'));
    const recorded = await page.evaluate(async id => {
      const recording = await window.devdesk.recordingStart();
      await window.devdesk.selectCaptureSource(id);
      let stream;
      try {
        stream = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: 10 }, audio: false });
        const chunks = [];
        const recorder = new MediaRecorder(stream, { mimeType: 'video/webm;codecs=vp8' });
        recorder.ondataavailable = e => { if (e.data.size) chunks.push(e.data); };
        const finished = new Promise(resolve => recorder.onstop = resolve);
        recorder.start(250);
        await new Promise(resolve => setTimeout(resolve, 1500));
        recorder.stop(); await finished;
        stream.getTracks().forEach(t => t.stop());
        for (const chunk of chunks) {
          const bytes = new Uint8Array(await chunk.arrayBuffer());
          let binary = ''; for (let i = 0; i < bytes.length; i += 8192) binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
          await window.devdesk.recordingChunk({ id: recording.id, base64: btoa(binary) });
        }
        return await window.devdesk.recordingStop({ id: recording.id });
      } catch (e) { stream?.getTracks().forEach(t => t.stop()); await window.devdesk.recordingAbort({ id: recording.id }); throw e; }
    }, screenSource.id);
    assert.ok(recorded.bytes > 1000, 'recording data written');
    assert.equal(fs.readFileSync(recorded.path).subarray(0, 4).toString('hex'), '1a45dfa3', 'WebM EBML header');
    fs.unlinkSync(recorded.path); // Do not retain a test recording of the user's desktop.
    assert.deepEqual(errors, [], 'no renderer exceptions');
    console.log('PASS: 18 tools, crypto, offline guard, notes, screenshot and recording.');
    fs.writeFileSync(path.join(artifacts, 'smoke-result.json'), JSON.stringify({ success: true, checkedAt: new Date().toISOString(), tools: names.length, screenshot: { width: shot.width, height: shot.height }, recordingBytes: recorded.bytes, rendererErrors: errors }, null, 2));
  } finally {
    if (desktop && originalClipboard) await desktop.evaluate(async ({ clipboard }) => { if (globalThis.__smokeClipboard.length) await clipboard.write(globalThis.__smokeClipboard); else clipboard.clear(); delete globalThis.__smokeClipboard; }).catch(() => {});
    await desktop?.close();
    const recordingPath = path.join(artifacts, 'recording-smoke.webm');
    if (fs.existsSync(recordingPath)) fs.unlinkSync(recordingPath);
  }
})().catch(e => { console.error(e); process.exitCode = 1; });
