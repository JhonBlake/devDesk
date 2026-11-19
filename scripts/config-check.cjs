'use strict';

// Run explicitly: node scripts/config-check.cjs
// Optional: DEVDESK_EXECUTABLE=<packaged exe>. Uses the existing build; never builds.
// Only synthetic fixtures are used. Do not use the clipboard concurrently with this test.
// All runtime data/exports live in a fresh OS temp directory. The only persistent
// outputs are tests/artifacts/config-result.json and config-updated.png.
const { _electron: electron } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const { setTimeout: delay } = require('node:timers/promises');
const YAML = require('yaml');

const root = path.resolve(__dirname, '..');
const artifacts = path.join(root, 'tests', 'artifacts');
const execFileAsync = promisify(execFile);
const timeout = 15000;
const YAML_MODE = 'yaml-to-properties';
const PROPERTIES_MODE = 'properties-to-yaml';
const DEFAULT_YAML = '# 应用配置\n\nserver:\n  port: 8080 # HTTP 端口\napp:\n  name: DevDesk\n  # 测试\n  enabled: true\n  tags:\n    - offline\n    - portable\n';
const PROPERTIES = '# 应用配置\n\n# HTTP 端口\nserver.port=8080\napp.name=DevDesk\n# 测试\napp.enabled=true\napp.tags[0]=offline\napp.tags[1]=portable\n';
const EXPECTED_YAML = '# 应用配置\n\nserver:\n  # HTTP 端口\n  port: "8080"\napp:\n  name: DevDesk\n  # 测试\n  enabled: "true"\n  tags:\n    - offline\n    - portable\n';
const STRING_VALUES = { server: { port: '8080' }, app: { name: 'DevDesk', enabled: 'true', tags: ['offline', 'portable'] } };

let desktop, desktopProcess, profile, clipboardSaved = false;
let stage = 'setup';
const result = {
  success: false,
  checkedAt: new Date().toISOString(),
  packaged: Boolean(process.env.DEVDESK_EXECUTABLE),
  checks: [],
  exports: [],
  screenshot: null,
  failures: [],
  cleanup: { clipboardRestored: null, applicationExited: null, forcedTermination: false, temporaryDirectoryRemoved: null }
};

function failure(where, error) {
  // Never serialize clipboard contents, renderer text, paths from the host, or stacks.
  result.failures.push({ stage: where, error: error?.name || 'Error' });
  console.error(`[config-check] Failed: ${where} (${error?.name || 'Error'})`);
}

async function within(promise, milliseconds, label) {
  let timer;
  try {
    return await Promise.race([
      promise,
      new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(label)), milliseconds); })
    ]);
  } finally {
    clearTimeout(timer);
  }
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
  // Restore every materialized ClipboardItem before asking Electron to exit.
  // A snapshot/restore failure is fatal, not silently ignored or replaced by text.
  if (desktop && clipboardSaved) {
    try {
      await within(desktop.evaluate(async ({ clipboard }) => {
        const items = globalThis.__configCheckClipboard;
        if (!Array.isArray(items)) throw new Error('Clipboard snapshot unavailable');
        if (items.length) await clipboard.write(items);
        else await clipboard.clear();
        delete globalThis.__configCheckClipboard;
      }), timeout, 'Clipboard restoration timed out');
      result.cleanup.clipboardRestored = true;
    } catch (error) {
      result.cleanup.clipboardRestored = false;
      failure('restore-clipboard', error);
    }
  }

  if (desktopProcess) {
    if (!hasExited(desktopProcess)) {
      // app.exit bypasses the renderer close handshake, even before .app-shell loads.
      // Do not use desktop.close(): it can hang waiting for that handshake.
      await within(desktop.evaluate(({ app }) => app.exit(0)), 5000, 'app.exit timed out').catch(() => {});
      if (!await waitForExit(desktopProcess, 5000)) {
        result.cleanup.forcedTermination = true;
        try {
          assert.ok(Number.isInteger(desktopProcess.pid) && desktopProcess.pid > 0);
          if (process.platform === 'win32') {
            // Only the process returned by this launch and its children; never /IM.
            await execFileAsync('taskkill.exe', ['/PID', String(desktopProcess.pid), '/T', '/F'], {
              windowsHide: true, timeout: 10000
            });
          } else {
            desktopProcess.kill('SIGKILL');
          }
        } catch (error) {
          if (!hasExited(desktopProcess)) failure('terminate-own-process', error);
        }
      }
    }
    result.cleanup.applicationExited = await waitForExit(desktopProcess, 10000);
    if (!result.cleanup.applicationExited) failure('wait-for-own-process-exit', new Error('Process still running'));
  }

  if (profile) {
    try {
      // Never remove a pre-existing profile or any artifact directory.
      await fs.promises.rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
      result.cleanup.temporaryDirectoryRemoved = true;
    } catch (error) {
      result.cleanup.temporaryDirectoryRemoved = false;
      failure('remove-temporary-directory', error);
    }
  }
}

async function main() {
  try {
    profile = fs.mkdtempSync(path.join(os.tmpdir(), 'devdesk-config-check-'));
    const exportDir = path.join(profile, 'exports');
    fs.mkdirSync(exportDir);
    fs.mkdirSync(artifacts, { recursive: true });
    const env = { ...process.env, DEVDESK_TEST_DATA: profile };
    delete env.ELECTRON_RUN_AS_NODE;

    stage = 'launch';
    desktop = await electron.launch({
      executablePath: process.env.DEVDESK_EXECUTABLE || require('electron'),
      args: process.env.DEVDESK_EXECUTABLE ? [] : [root],
      cwd: root,
      env,
      timeout: 30000
    });
    desktopProcess = desktop.process();
    stage = 'isolated-profile';
    const userData = await desktop.evaluate(({ app }) => app.getPath('userData'));
    assert.equal(path.resolve(userData), path.join(profile, 'runtime'), 'Must use the isolated test profile');

    stage = 'snapshot-clipboard';
    await desktop.evaluate(async ({ clipboard, ClipboardItem }) => {
      // Electron 45 async API. Resolve ALL getType calls now: lazy items can become
      // invalid after copying. The real clipboard remains in main-process memory only.
      globalThis.__configCheckClipboard = await Promise.all((await clipboard.read()).map(async item =>
        new ClipboardItem(Object.fromEntries(await Promise.all(item.types.map(async type =>
          [type, await item.getType(type)]
        ))))
      ));
    });
    clipboardSaved = true;

    stage = 'mock-save-dialog';
    await desktop.evaluate(({ dialog }, destinations) => {
      globalThis.__configCheckExport = { target: null, calls: [] };
      dialog.showSaveDialog = async (_window, options) => {
        const state = globalThis.__configCheckExport;
        if (!Object.hasOwn(destinations, state.target)) {
          throw new Error('Unexpected export destination');
        }
        state.calls.push(options.defaultPath.split(/[\\/]/).at(-1));
        return { canceled: false, filePath: destinations[state.target] };
      };
    }, {
      'application.yaml': path.join(exportDir, 'application.yaml'),
      'application.properties': path.join(exportDir, 'application.properties')
    });

    stage = 'open-config-ui';
    const page = await desktop.firstWindow({ timeout: 30000 });
    page.setDefaultTimeout(timeout);
    let pageErrors = 0;
    page.on('pageerror', () => { pageErrors++; });
    await page.locator('.app-shell').waitFor();
    await page.locator('.nav-item').filter({ hasText: '配置转换' }).click();
    const view = page.locator('.tool-view:not([hidden])');
    const source = view.getByRole('textbox', { name: '配置源文件', exact: true });
    const direction = view.getByRole('combobox', { name: '配置转换方向', exact: true });
    const metadata = view.getByRole('checkbox', { name: '保留还原信息', exact: true });
    const output = view.locator('.output-pane textarea[readonly]');
    const runButton = view.getByRole('button', { name: '开始转换', exact: true });
    const reverseButton = view.getByRole('button', { name: '反向转换', exact: true });
    const copyButton = view.getByRole('button', { name: '复制', exact: true });
    const exportButton = view.getByRole('button', { name: '导出结果', exact: true });
    await source.waitFor();

    async function cleared() {
      await page.waitForFunction(() => {
        const active = document.querySelector('.tool-view:not([hidden])');
        const out = active?.querySelector('.output-pane textarea[readonly]');
        return out?.value === '' && !active.querySelector('[data-run]')?.disabled;
      });
      assert.equal(await output.inputValue(), '');
      assert.equal(await copyButton.isDisabled(), true, 'Stale output must not be copied');
      assert.equal(await exportButton.isDisabled(), true, 'Stale output must not be exported');
      assert.equal(await reverseButton.isDisabled(), true);
    }

    async function convert() {
      await runButton.click();
      await page.waitForFunction(() => {
        const active = document.querySelector('.tool-view:not([hidden])');
        return !active?.querySelector('[data-run]')?.disabled &&
          (active?.querySelector('.output-pane textarea[readonly]')?.value || active?.querySelector('[role="alert"]'));
      });
      assert.equal(await view.locator('[role="alert"]').count(), 0, 'Conversion must succeed');
      assert.equal(await copyButton.isEnabled(), true);
      assert.equal(await exportButton.isEnabled(), true);
      assert.equal(await reverseButton.isEnabled(), true);
      return output.inputValue();
    }

    async function reverse(text, mode) {
      await reverseButton.click();
      assert.equal(await source.inputValue(), text, 'Reverse puts the previous output in the source');
      assert.equal(await direction.inputValue(), mode);
      await cleared(); // Reverse is NOT a conversion; callers must click Start again.
      if (mode === PROPERTIES_MODE) assert.equal(await metadata.count(), 0);
      else assert.equal(await metadata.isVisible(), true);
    }

    function cleanProperties(text) {
      assert.doesNotMatch(text, /@devdesk/);
      assert.ok(text.startsWith('# 应用配置\n\n'), 'Title retains its separate paragraph');
      assert.deepEqual(text.split('\n').filter(line => line.startsWith('#')), ['# 应用配置', '# HTTP 端口', '# 测试']);
      for (const line of PROPERTIES.split('\n').filter(line => line && !line.startsWith('#'))) {
        assert.ok(text.split('\n').includes(line), `Missing synthetic property: ${line}`);
      }
    }

    async function copyAndExport(name, expected) {
      assert.equal(await output.inputValue(), expected);
      await copyButton.click();
      await page.getByRole('status').filter({ hasText: '已复制到剪贴板' }).waitFor();
      // Text copy must be checked as text, not via image APIs or PNG clipboard data.
      const copied = await desktop.evaluate(async ({ clipboard }) => await clipboard.readText());
      assert.equal(copied, expected, 'Clipboard text equals the UI result');
      await page.getByRole('button', { name: '关闭提示', exact: true }).click();
      await desktop.evaluate((_electron, target) => { globalThis.__configCheckExport.target = target; }, name);
      await exportButton.click();
      const destination = path.join(exportDir, name);
      const deadline = Date.now() + timeout;
      let exported;
      // The dialog resolves before main finishes its asynchronous write; poll only our file.
      do {
        try { exported = await fs.promises.readFile(destination, 'utf8'); }
        catch (error) { if (error.code !== 'ENOENT') throw error; }
        if (exported === expected) break;
        await delay(50);
      } while (Date.now() < deadline);
      assert.equal(exported, expected, 'Exported UTF-8 text equals the UI result');
      const suggested = await desktop.evaluate(() => globalThis.__configCheckExport.calls.at(-1));
      assert.equal(suggested, name);
      result.exports.push({ name, bytes: Buffer.byteLength(exported, 'utf8'), matchesUI: true });
    }

    stage = 'initial-state';
    assert.equal(await output.count(), 1);
    assert.equal(await output.evaluate(node => node.readOnly), true);
    assert.equal(await direction.inputValue(), YAML_MODE);
    assert.equal(await source.inputValue(), DEFAULT_YAML);
    assert.equal(await metadata.isVisible(), true);
    assert.equal(await metadata.isChecked(), false);
    await cleared();
    result.checks.push('default direction, unchecked metadata and read-only empty output');

    stage = 'default-yaml';
    const clean = await convert();
    cleanProperties(clean);
    result.checks.push('default YAML keeps business comments without @devdesk markers');

    stage = 'input-invalidates-output';
    await source.fill(`${DEFAULT_YAML}# synthetic edit\n`);
    await cleared();
    await source.fill(DEFAULT_YAML);
    cleanProperties(await convert());
    result.checks.push('input change clears output and disables copy/export/reverse');

    stage = 'metadata-roundtrip';
    await metadata.check();
    await cleared();
    const preserved = await convert();
    assert.match(preserved, /^# @devdesk-properties v1\n/);
    assert.match(preserved, /^# @devdesk \{/m);
    await reverse(preserved, PROPERTIES_MODE);
    const restored = await convert();
    assert.deepEqual(YAML.parse(restored), YAML.parse(DEFAULT_YAML));
    assert.equal(typeof YAML.parse(restored).server.port, 'number');
    assert.equal(typeof YAML.parse(restored).app.enabled, 'boolean');
    assert.match(restored, /^  port: 8080 # HTTP 端口$/m);
    assert.match(restored, /^  enabled: true$/m);
    for (const comment of ['# 应用配置', '# HTTP 端口', '# 测试']) {
      assert.equal(restored.split(comment).length - 1, 1, 'Each original comment is restored once');
    }
    result.checks.push('metadata checkbox enables typed roundtrip and restores inline comments');
    result.checks.push('reverse changes source/direction only; metadata checkbox hidden for Properties input');

    stage = 'mode-and-checkbox-invalidations';
    await direction.selectOption(YAML_MODE);
    await cleared();
    assert.equal(await metadata.isChecked(), true);
    // Changing the direction preserves the source; replace the previous Properties
    // input explicitly before testing a YAML conversion in the new direction.
    await source.fill(DEFAULT_YAML);
    await cleared();
    assert.match(await convert(), /@devdesk/);
    await metadata.uncheck();
    await cleared();
    cleanProperties(await convert());
    result.checks.push('direction changes and both checkbox transitions clear stale results');

    stage = 'exact-properties-to-yaml';
    await direction.selectOption(PROPERTIES_MODE);
    await cleared();
    assert.equal(await metadata.count(), 0);
    await source.fill(PROPERTIES);
    const yaml = await convert();
    // Deliberately no trim, whitespace normalization or newline normalization.
    assert.equal(yaml, EXPECTED_YAML);
    assert.deepEqual(YAML.parse(yaml), STRING_VALUES);
    assert.doesNotMatch(yaml, /@devdesk/);
    result.checks.push('exact supplied Properties -> YAML including quotes, title blank line and comment order');

    stage = 'copy-and-export-yaml';
    await copyAndExport('application.yaml', yaml);
    stage = 'synthetic-ui-screenshot';
    // Capture only this tool, never the desktop, help dialog, or unrelated tool content.
    await view.screenshot({ path: path.join(artifacts, 'config-updated.png'), animations: 'disabled' });
    result.screenshot = 'config-updated.png';

    stage = 'exact-properties-roundtrip';
    await reverse(yaml, YAML_MODE);
    assert.equal(await metadata.isChecked(), false);
    const properties = await convert();
    assert.equal(properties, PROPERTIES);
    result.checks.push('exact reverse Properties preserves title blank line and comment order');
    stage = 'copy-and-export-properties';
    await copyAndExport('application.properties', properties);
    assert.deepEqual(await desktop.evaluate(() => globalThis.__configCheckExport.calls), ['application.yaml', 'application.properties']);
    result.checks.push('async clipboard.readText and mocked exports equal UI in both directions');

    stage = 'ordinary-properties-remain-strings';
    await direction.selectOption(PROPERTIES_MODE);
    await cleared();
    await source.fill('leading=00123\nflag=false\nnil=null\nratio=1.25\nempty=\n');
    assert.deepEqual(YAML.parse(await convert()), { leading: '00123', flag: 'false', nil: 'null', ratio: '1.25', empty: '' });
    result.checks.push('ordinary numeric, boolean, null-like and empty Properties values stay strings');
    assert.equal(pageErrors, 0, 'No renderer page errors');
    result.checks.push('no renderer page errors');
  } catch (error) {
    failure(stage, error);
  } finally {
    await cleanup();
  }

  result.success = result.failures.length === 0;
  result.finishedAt = new Date().toISOString();
  fs.mkdirSync(artifacts, { recursive: true });
  fs.writeFileSync(path.join(artifacts, 'config-result.json'), `${JSON.stringify(result, null, 2)}\n`, 'utf8');
  console.log(`[config-check] ${result.success ? 'PASS' : 'FAIL'}; tests/artifacts/config-result.json`);
  if (!result.success) process.exitCode = 1;
}

main().catch(error => {
  failure('harness', error);
  process.exitCode = 1;
});
