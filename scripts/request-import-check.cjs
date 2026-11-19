'use strict';

// Run explicitly and SERIALIZE with all other desktop/screenshot/recording tests:
//   node scripts/request-import-check.cjs
// Optional: DEVDESK_EXECUTABLE=<packaged exe>. Uses the existing build; never builds.
// Optional: DEVDESK_REQUEST_IMPORT_SCREENSHOT=1 captures ONLY the synthetic tool view.
// Fixtures are TEXT, never executed, fetched, copied, exported, or opened as files.
// No clipboard access (including snapshot/restore), desktop capture, or user data access.
// A fresh profile and all artifacts live under tests/artifacts; remove only our profile.
// The real preload -> core:run -> worker parser is used, without parser/IPC mocks.
const { _electron: electron } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { promisify } = require('node:util');
const execFileAsync = promisify(require('node:child_process').execFile);

const root = path.resolve(__dirname, '..');
const artifacts = path.join(root, 'tests', 'artifacts');
const timeout = 15000;
const URL = 'https://example.invalid/import?tag=one&tag=two&encoded=a%2Fb&space=a%20b&plus=%2B';
const HEADERS = 'Content-Type: application/json\nAccept: application/json\nX-Repeated: first\nX-Repeated: second';
const BODY = JSON.stringify({ message: 'synthetic JSON', enabled: true });
const COMMON = { method: 'POST', url: URL, query: '', headers: HEADERS, body: BODY, bodyPresent: true };
const CURL = [
  `curl -X POST '${URL}'`,
  ...HEADERS.split('\n').map(header => `-H '${header}'`),
  `--data-raw '${BODY}'`
].join(' \\\n  ');

let desktop, desktopProcess, profile;
let stage = 'setup';
const result = {
  success: false,
  checkedAt: new Date().toISOString(),
  packaged: Boolean(process.env.DEVDESK_EXECUTABLE),
  checks: [],
  failures: [],
  screenshot: null,
  cleanup: { applicationExited: null, forcedTermination: false, profileRemoved: null }
};

function failure(where, error) {
  // Never emit exception messages/stacks, assertion values, request text, or host paths.
  const kind = ['AssertionError', 'TimeoutError'].includes(error?.name) ? error.name : 'Error';
  result.failures.push({ stage: where, kind });
}

async function within(promise, milliseconds) {
  let timer;
  try {
    return await Promise.race([
      promise,
      new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('Timeout')), milliseconds); })
    ]);
  } finally { clearTimeout(timer); }
}

function hasExited(child) {
  return child.exitCode !== null || child.signalCode !== null;
}

function waitForExit(child, milliseconds) {
  if (hasExited(child)) return Promise.resolve(true);
  return new Promise(resolve => {
    const finish = exited => {
      clearTimeout(timer);
      child.removeListener('exit', onExit);
      resolve(exited);
    };
    const onExit = () => finish(true);
    const timer = setTimeout(() => finish(hasExited(child)), milliseconds);
    child.once('exit', onExit);
    if (hasExited(child)) finish(true);
  });
}

async function cleanup() {
  if (desktopProcess) {
    if (!hasExited(desktopProcess)) {
      // Avoid desktop.close(): the product has an asynchronous renderer close handshake.
      await within(desktop.evaluate(({ app }) => app.exit(0)), 5000).catch(() => {});
      if (!await waitForExit(desktopProcess, 5000)) {
        result.cleanup.forcedTermination = true;
        try {
          assert.ok(Number.isInteger(desktopProcess.pid) && desktopProcess.pid > 0);
          if (process.platform === 'win32') {
            // This is the ONLY external command besides launching Electron. Never /IM.
            await execFileAsync('taskkill.exe', ['/PID', String(desktopProcess.pid), '/T', '/F'], {
              windowsHide: true, timeout: 10000
            });
          } else desktopProcess.kill('SIGKILL');
        } catch (error) {
          if (!hasExited(desktopProcess)) failure('terminate-own-process', error);
        }
      }
    }
    result.cleanup.applicationExited = await waitForExit(desktopProcess, 10000);
    if (!result.cleanup.applicationExited) failure('wait-for-own-process-exit', new Error());
  }
  if (profile && (!desktopProcess || hasExited(desktopProcess))) {
    try {
      await fs.promises.rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
      result.cleanup.profileRemoved = true;
    } catch (error) {
      result.cleanup.profileRemoved = false;
      failure('remove-own-profile', error);
    }
  }
}

function headers(text) {
  // Header names are case-insensitive; tolerate spacing/order between different names.
  // Stable sorting retains the significant order and multiplicity of repeated names.
  return text.split(/\r\n|\n|\r/).filter(line => line.trim()).map(line => {
    const colon = line.indexOf(':');
    assert.ok(colon > 0, 'Expected header pair');
    return [line.slice(0, colon).trim().toLowerCase(), line.slice(colon + 1).trim()];
  }).sort((a, b) => a[0].localeCompare(b[0]));
}

function assertRequest(actual, expected, checkPresence = false) {
  for (const key of ['method', 'url', 'query', 'body']) assert.equal(actual[key], expected[key], key);
  assert.deepEqual(headers(actual.headers), headers(expected.headers));
  if (checkPresence) assert.equal(actual.bodyPresent, expected.bodyPresent, 'bodyPresent');
}

// Used both for one atomic DOM snapshot and for a paint-level transition observer.
// Only our synthetic RequestTool form is read, never other tools or page contents.
function readFormInPage() {
  const form = document.querySelector('.tool-view:not([hidden]) [aria-label="请求表单"]');
  if (!form) throw new Error('Request form unavailable');
  const value = label => form.querySelector(`[aria-label="${label}"]`)?.value;
  return {
    method: value('请求方法'), url: value('请求地址'), query: value('Query 参数'),
    headers: value('请求头'), body: value('请求体'),
    format: value('输出格式'), shell: value('输出终端') ?? null
  };
}

async function main() {
  try {
    fs.mkdirSync(artifacts, { recursive: true });
    profile = fs.mkdtempSync(path.join(artifacts, '.request-import-profile-'));
    const env = { ...process.env, DEVDESK_TEST_DATA: profile };
    delete env.ELECTRON_RUN_AS_NODE;
    stage = 'launch-existing-build';
    desktop = await electron.launch({
      executablePath: process.env.DEVDESK_EXECUTABLE || require('electron'),
      args: process.env.DEVDESK_EXECUTABLE ? [] : [root],
      cwd: root, env, timeout: 30000
    });
    desktopProcess = desktop.process();
    stage = 'isolated-profile';
    const userData = await desktop.evaluate(({ app }) => app.getPath('userData'));
    assert.equal(path.resolve(userData), path.join(profile, 'runtime'));
    result.checks.push('isolated test profile');

    stage = 'open-request-builder';
    const page = await desktop.firstWindow({ timeout: 30000 });
    page.setDefaultTimeout(timeout);
    let pageErrors = 0, blockedRequests = 0;
    page.on('pageerror', () => { pageErrors++; });
    // Defense in depth for the renderer; the product also disallows remote requests.
    // Record only counts, never URLs or payloads. No network probing is performed.
    await page.context().route(/^https?:\/\//i, route => { blockedRequests++; return route.abort(); });
    await page.locator('.app-shell').waitFor();
    await page.locator('.nav-item').filter({ hasText: /^请求构建器$/ }).click();
    const view = page.locator('.tool-view:not([hidden])');
    const importer = view.locator('section[aria-label="导入请求"]');
    const form = view.locator('section[aria-label="请求表单"]');
    const source = importer.getByRole('textbox', { name: '待识别请求', exact: true });
    const inputFormat = importer.getByRole('combobox', { name: '导入格式', exact: true });
    const inputShell = importer.getByRole('combobox', { name: '导入终端', exact: true });
    const importButton = importer.getByRole('button', { name: '识别并填充', exact: true });
    const outputFormat = form.getByRole('combobox', { name: '输出格式', exact: true });
    const outputShell = form.getByRole('combobox', { name: '输出终端', exact: true });
    const generateButton = form.getByRole('button', { name: '生成请求', exact: true });
    const output = view.locator('.output-pane textarea[readonly]');
    const field = label => form.getByLabel(label, { exact: true });
    await source.waitFor();
    assert.equal(await output.count(), 1);
    assert.equal(await source.inputValue(), '');
    assert.equal(await importButton.isDisabled(), true);
    assert.equal(await inputFormat.inputValue(), 'auto');
    assert.equal(await inputShell.inputValue(), 'auto');

    async function snapshot() { return page.evaluate(readFormInPage); }

    async function observeImport() {
      await form.evaluate(node => {
        const read = () => {
          const value = label => node.querySelector(`[aria-label="${label}"]`)?.value;
          return {
            method: value('请求方法'), url: value('请求地址'), query: value('Query 参数'),
            headers: value('请求头'), body: value('请求体'),
            format: value('输出格式'), shell: value('输出终端') ?? null
          };
        };
        const state = { samples: [], frame: null, read };
        const tick = () => {
          const next = JSON.stringify(read());
          if (state.samples.at(-1) !== next) state.samples.push(next);
          state.frame = requestAnimationFrame(tick);
        };
        globalThis.__requestImportCheckFrames = state;
        tick();
      });
    }

    async function stopObserving() {
      return page.evaluate(() => {
        const state = globalThis.__requestImportCheckFrames;
        if (!state) return [];
        cancelAnimationFrame(state.frame);
        state.samples.push(JSON.stringify(state.read()));
        delete globalThis.__requestImportCheckFrames;
        return state.samples;
      });
    }

    async function prepareImport(text, format, shell) {
      const before = await snapshot();
      await inputFormat.selectOption(format);
      if (format !== 'http') await inputShell.selectOption(shell);
      await source.fill(text);
      assert.deepEqual(await snapshot(), before, 'Typing/selecting must not import implicitly');
      return before;
    }

    async function parseThroughIPC(text, format, shell) {
      // Do not require core.cjs/parser here: exercise the installed application's real IPC.
      return within(page.evaluate(payload => window.devdesk.run('request', payload), {
        mode: 'import', text, inputFormat: format, inputShell: shell
      }), timeout);
    }

    async function waitImportFeedback(role) {
      await importer.getByRole(role).waitFor({ state: 'visible' });
      await page.waitForFunction(() => {
        const pane = document.querySelector('.tool-view:not([hidden]) section[aria-label="导入请求"]');
        const button = pane?.querySelector('button');
        return button && !button.disabled;
      });
    }

    async function importOK(text, expected, format = 'curl', shell = 'bash', detectedFormat = format === 'auto' ? 'curl' : format) {
      const before = await prepareImport(text, format, shell);
      let samples;
      await observeImport();
      try {
        await importButton.click();
        // Scoped to the import pane, NOT global getByRole('status') (warnings/toasts coexist).
        await waitImportFeedback('status');
        assert.equal(await importer.getByRole('alert').count(), 0);
      } finally { samples = await stopObserving(); }
      const after = await snapshot();
      assertRequest(after, expected);
      assert.equal(after.format, before.format, 'Import preserves output format');
      assert.equal(after.shell, before.shell, 'Import preserves output terminal');
      const allowed = new Set([JSON.stringify(before), JSON.stringify(after)]);
      assert.ok(samples.every(sample => allowed.has(sample)), 'No partially filled form at paint boundaries');
      assert.equal(await output.inputValue(), '', 'Import clears stale generated output');
      const parsed = await parseThroughIPC(text, format, shell);
      assertRequest(parsed.request, expected, true);
      assert.equal(parsed.detectedFormat, detectedFormat);
      if (format === 'curl' && shell !== 'auto') assert.equal(parsed.detectedShell, shell);
      return parsed;
    }

    async function generate(format, shell = 'bash') {
      await outputFormat.selectOption(format);
      if (format === 'curl') await outputShell.selectOption(shell);
      await generateButton.click();
      await page.waitForFunction(() => {
        const active = document.querySelector('.tool-view:not([hidden])');
        const button = active?.querySelector('[aria-label="请求表单"] [data-run]');
        return button && !button.disabled && active.querySelector('.output-pane textarea[readonly]')?.value;
      });
      assert.equal(await view.getByRole('alert').count(), 0);
      return output.inputValue();
    }

    stage = 'auto-curl-atomic-fill';
    // A deliberately different complete form catches partial replacement and query duplication.
    await field('请求方法').selectOption('PUT');
    await field('请求地址').fill('https://example.invalid/old');
    await field('Query 参数').fill('stale=must-disappear');
    await field('请求头').fill('X-Old: must-disappear');
    await field('请求体').fill('old synthetic body');
    await outputShell.selectOption('cmd');
    await importOK(CURL, COMMON, 'auto', 'auto');
    assert.deepEqual(new globalThis.URL(await field('请求地址').inputValue()).searchParams.getAll('tag'), ['one', 'two']);
    result.checks.push('auto cURL -X POST, duplicate URL query/headers and JSON; atomic replacement; query cleared');

    stage = 'http-output-roundtrip';
    const http = await generate('http');
    assert.match(http, /^POST[ \t]+https:\/\/example\.invalid\//m);
    await field('Query 参数').fill('another-stale=1');
    await importOK(http, COMMON, 'http');
    assert.equal(await inputShell.isDisabled(), true);
    await importOK(http, COMMON, 'auto', 'auto', 'http');
    await outputFormat.selectOption('curl');
    assert.equal(await outputShell.inputValue(), 'cmd', 'Hidden output terminal survives HTTP import');
    result.checks.push('HTTP generation and re-import preserve semantics and output settings');

    stage = 'three-shell-setup';
    const shellRequest = {
      ...COMMON,
      body: JSON.stringify({
        message: 'Synthetic O\'Reilly "quoted" 中文',
        path: 'C:\\synthetic\\folder\\',
        literal: '$HOME ` & | < > ( ) ^ % !'
      })
    };
    await field('请求体').fill(shellRequest.body);
    for (const shell of ['bash', 'powershell', 'cmd']) {
      stage = `generated-${shell}-roundtrip`;
      const command = await generate('curl', shell);
      assert.match(command, /(?:^|\n)\s*curl(?:\.exe)?\s/i);
      await field('Query 参数').fill('stale-shell=1');
      await importOK(command, shellRequest, 'curl', shell);
      result.checks.push(`${shell} program output roundtrip with explicit input terminal and literal quoting`);
    }

    stage = 'explicit-empty-body';
    const empty = {
      method: 'POST', url: 'https://example.invalid/empty', query: '',
      headers: 'Content-Type: application/json', body: '', bodyPresent: true
    };
    const emptySource = `curl -X POST '${empty.url}' -H '${empty.headers}' -d ''`;
    await importOK(emptySource, empty);
    const emptyCommand = await generate('curl', 'bash');
    assert.match(emptyCommand, /(?:^|\s)(?:--data-raw|'--data-raw'|"--data-raw")\s+''(?=\s|$)/);
    await importOK(emptyCommand, empty);
    assert.match(await generate('curl', 'bash'), /(?:--data-raw|'--data-raw'|"--data-raw")\s+''(?=\s|$)/);
    result.checks.push("-d '' preserves bodyPresent across import/export/re-import and emits --data-raw ''");

    stage = 'head-output';
    const head = { method: 'HEAD', url: 'https://example.invalid/head', query: '', headers: '', body: '', bodyPresent: false };
    await importOK(`curl -I '${head.url}'`, head);
    const headCommand = await generate('curl', 'bash');
    assert.match(headCommand, /(?:^|\s)(?:--head|'--head'|"--head")(?=\s|$)/);
    assert.doesNotMatch(headCommand, /--data(?:-raw|-binary)?\b/);
    await importOK(headCommand, head);
    result.checks.push('HEAD uses --head, no request body, and roundtrips');

    stage = 'rejection-baseline';
    await importOK(emptySource, empty);
    await field('请求方法').selectOption('PATCH');
    await field('请求地址').fill('https://example.invalid/retained');
    await field('Query 参数').fill('retain=one\nretain=two');
    await field('请求头').fill('Content-Type: application/json\nX-Retained: yes');
    await outputShell.selectOption('powershell');
    const baseline = await snapshot(); // Explicit-empty bodyPresent must also survive rejection.
    const secrets = ['SYNTHETIC_AUTH_ONLY_741', 'SYNTHETIC_COOKIE_ONLY_852', 'SYNTHETIC_QUERY_ONLY_963', 'SYNTHETIC_BODY_ONLY_174', 'SYNTHETIC_FILE_ONLY_285'];
    const rejectedURL = `https://example.invalid/rejected?token=${secrets[2]}`;
    const prefix = `curl -X POST '${rejectedURL}' -H 'Authorization: Bearer ${secrets[0]}' -H 'Cookie: session=${secrets[1]}' --data-raw '{"secret":"${secrets[3]}"}'`;
    // Not created or read: if a regression tried file IO it could only target our fresh profile.
    const absentFile = path.join(profile, `${secrets[4]}.never-created`).replaceAll('\\', '/');
    const httpPrefix = `POST ${rejectedURL}\nAuthorization: Bearer ${secrets[0]}\nCookie: session=${secrets[1]}\n\n`;
    const invalid = [
      { id: 'data-file', text: `${prefix} -d '@${absentFile}'` },
      { id: 'binary-file', text: `${prefix} --data-binary '@${absentFile}'` },
      { id: 'header-file', text: `${prefix} -H '@${absentFile}'` },
      { id: 'pipeline', text: `${prefix} | devdesk_synthetic_noop` },
      { id: 'command-substitution', text: `${prefix} -H "X-Dynamic: $(devdesk_synthetic_noop)"` },
      { id: 'multiple-urls', text: `${prefix} 'https://example.invalid/second'` },
      { id: 'next-request', text: `${prefix} --next 'https://example.invalid/second'` },
      { id: 'multiple-commands', text: `${prefix}\ncurl 'https://example.invalid/second'` },
      { id: 'http-multiple-requests', format: 'http', text: `${httpPrefix}{"secret":"${secrets[3]}"}\n###\nGET https://example.invalid/second` },
      { id: 'http-file', format: 'http', text: `${httpPrefix}< ${absentFile}` },
      { id: 'http-dynamic', format: 'http', text: `${httpPrefix}{{${secrets[3]}}}` }
    ];
    for (const item of invalid) {
      stage = `reject-${item.id}`;
      await prepareImport(item.text, item.format || 'curl', 'bash');
      await importButton.click();
      const alert = importer.getByRole('alert');
      await waitImportFeedback('alert');
      assert.ok((await alert.innerText()).trim(), 'Import error is visible and nonempty');
      assert.equal(await importer.getByRole('status').count(), 0, 'No stale success feedback');
      assert.deepEqual(await snapshot(), baseline, 'Rejected imports preserve the whole form and output settings');
      assert.equal(await output.inputValue(), '');
      // The source textarea intentionally still contains the fixture. Only feedback/output
      // must be redacted; inspect all relevant nodes without a global strict status locator.
      const feedback = [
        ...await view.locator('[role="alert"], [role="status"], .warning-box').allTextContents(),
        ...await page.locator('.toast').allTextContents(),
        await output.inputValue()
      ].join('\n');
      for (const secret of secrets) assert.ok(!feedback.includes(secret), 'Feedback must not disclose synthetic secrets');
      const rejected = await within(page.evaluate(async payload => {
        try { await window.devdesk.run('request', payload); return false; }
        catch { return true; } // Do not serialize the backend exception or its input.
      }, { mode: 'import', text: item.text, inputFormat: item.format || 'curl', inputShell: 'bash' }), timeout);
      assert.equal(rejected, true, 'Real IPC parser rejects unsupported input');
      result.checks.push(`reject ${item.id}: visible sanitized error and unchanged form`);
    }

    stage = 'retained-empty-body-after-errors';
    // Changing output format clears the error, but must not change hidden bodyPresent.
    const retained = await generate('curl', 'bash');
    const retainedExpected = { ...baseline, url: `${baseline.url}?retain=one&retain=two`, query: '', bodyPresent: true };
    assertRequest((await parseThroughIPC(retained, 'curl', 'bash')).request, retainedExpected, true);
    result.checks.push('failed imports also preserve hidden explicit-empty body state');

    if (process.env.DEVDESK_REQUEST_IMPORT_SCREENSHOT === '1') {
      stage = 'synthetic-tool-only-screenshot';
      // Replace the rejection source and every form value before taking a tool-only image.
      // Never screenshot errors, the whole window, help, the desktop, or another tool.
      await importOK(CURL, COMMON, 'curl', 'bash');
      await generate('http');
      await view.screenshot({ path: path.join(artifacts, 'request-import-updated.png'), animations: 'disabled' });
      result.screenshot = 'request-import-updated.png';
    }
    stage = 'renderer-health';
    assert.equal(pageErrors, 0);
    assert.equal(blockedRequests, 0, 'Request text processing must not attempt network requests');
    result.checks.push('no renderer errors or HTTP(S) attempts; no copy/save/clipboard operations');
  } catch (error) {
    failure(stage, error);
  } finally {
    await cleanup();
  }
  result.success = result.failures.length === 0;
  result.finishedAt = new Date().toISOString();
  fs.mkdirSync(artifacts, { recursive: true });
  fs.writeFileSync(path.join(artifacts, 'request-import-result.json'), `${JSON.stringify(result, null, 2)}\n`, 'utf8');
  console.log(`[request-import-check] ${result.success ? 'PASS' : 'FAIL'}; tests/artifacts/request-import-result.json`);
  if (!result.success) process.exitCode = 1;
}

main().catch(() => {
  // Do not let the default unhandled-rejection reporter disclose fixture values or paths.
  console.error('[request-import-check] Harness failed; no request content logged');
  process.exitCode = 1;
});
