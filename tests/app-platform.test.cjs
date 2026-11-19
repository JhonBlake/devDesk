'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { EventEmitter } = require('node:events');
const { getDataDirectory, dataDirectoryError, macMenuTemplate } = require('../src/app-platform.cjs');

const mac = { platform: 'darwin', isPackaged: true, executable: '/Users/test/DevDesk/DevDesk.app/Contents/MacOS/DevDesk', projectRoot: '/project', env: {} };
test('macOS puts data beside the entire app, not inside the executable directory', () => {
  assert.equal(getDataDirectory(mac), '/Users/test/DevDesk/data');
  assert.equal(getDataDirectory({ ...mac, executable: '/Applications/DevDesk.app/Contents/MacOS/DevDesk' }), '/Applications/data');
  assert.equal(getDataDirectory({ ...mac, executable: '/Users/test/工具 箱/DevDesk.app/Contents/MacOS/DevDesk' }), '/Users/test/工具 箱/data');
  assert.equal(getDataDirectory({ ...mac, env: { PORTABLE_EXECUTABLE_DIR: '/ignore-windows-variable' } }), '/Users/test/DevDesk/data');
});
test('Mac rejects translocated and incomplete app paths without choosing temporary storage', () => {
  assert.throws(() => getDataDirectory({ ...mac, executable: '/private/var/folders/abc/AppTranslocation/xyz/d/DevDesk.app/Contents/MacOS/DevDesk' }), /临时隔离.*固定文件夹/);
  for (const executable of ['/tmp/DevDesk', '/tmp/DevDesk/Contents/MacOS/DevDesk', '/tmp/DevDesk.app/Contents/DevDesk']) {
    assert.throws(() => getDataDirectory({ ...mac, executable }), /完整的应用包/);
  }
});
test('development and test overrides stay independent of packaged paths', () => {
  assert.equal(getDataDirectory({ ...mac, isPackaged: false }), '/project/data');
  assert.equal(getDataDirectory({ ...mac, env: { DEVDESK_TEST_DATA: '/tmp/isolated-profile' } }), '/tmp/isolated-profile');
});
test('Windows portable and unpacked data paths remain unchanged', () => {
  const win = { platform: 'win32', isPackaged: true, executable: 'C:\\Temp\\unpack\\DevDesk.exe', projectRoot: 'D:\\projects\\developutils', env: {} };
  assert.equal(getDataDirectory(win), 'C:\\Temp\\unpack\\data');
  assert.equal(getDataDirectory({ ...win, env: { PORTABLE_EXECUTABLE_DIR: 'E:\\便携工具' } }), 'E:\\便携工具\\data');
  assert.equal(getDataDirectory({ ...win, isPackaged: false }), 'D:\\projects\\developutils\\data');
  assert.equal(getDataDirectory({ ...win, env: { DEVDESK_TEST_DATA: 'D:\\tests\\profile' } }), 'D:\\tests\\profile');
});
test('write failures explain moving the app and data without fallback or permission changes', () => {
  const error = new Error('EACCES');
  assert.match(dataDirectoryError('darwin', '/Volumes/DevDesk/data', error), /只读 DMG/);
  assert.match(dataDirectoryError('darwin', '/Volumes/DevDesk/data', error), /同级 data.*\n\/Volumes\/DevDesk\/data\nEACCES/);
  assert.match(dataDirectoryError('win32', 'E:\\data', error), /具有写入权限/);
});
test('Mac menu provides native editing and routes Cmd+Q through app.quit', () => {
  let quit = 0;
  const menu = macMenuTemplate({ quit: () => quit++ });
  const items = menu.flatMap(item => item.submenu);
  items.find(item => item.accelerator === 'Command+Q').click();
  assert.equal(quit, 1);
  for (const role of ['undo', 'redo', 'cut', 'copy', 'paste', 'selectAll', 'close']) assert.ok(items.some(item => item.role === role));
});

// Exercise the real main-process handlers with a fake OS. No windows, native
// clipboard, network, user data, or system preferences are touched by these tests.
async function mainHarness({ writeFailure = false } = {}) {
  const root = path.resolve(__dirname, '..'), handlers = new Map(), windows = [], errors = [], messages = [];
  let menu, quitCompleted = false, quitAttempts = 0;
  const app = Object.assign(new EventEmitter(), {
    isPackaged: true, getPath: name => name === 'exe' ? mac.executable : '/tmp',
    setPath() {}, requestSingleInstanceLock: () => true, whenReady: () => Promise.resolve(),
    getVersion: () => '1.0.6',
    quit() { quitAttempts++; const event = cancelEvent(); app.emit('before-quit', event); if (!event.prevented) quitCompleted = true; }
  });
  class Window extends EventEmitter {
    constructor(options) {
      super(); this.destroyed = false; this.options = options;
      this.webContents = Object.assign(new EventEmitter(), { setWindowOpenHandler() {}, isCrashed: () => false, send: name => messages.push(name) });
      windows.push(this);
    }
    isDestroyed() { return this.destroyed; }
    loadURL(url) { this.url = url; }
    show() {} focus() {} restore() {}
    setTitle(title) { this.title = title; }
    close() {
      const event = cancelEvent(); this.emit('close', event);
      if (!event.prevented) { this.destroyed = true; app.emit('window-all-closed'); }
    }
  }
  const electron = {
    app, BrowserWindow: Window,
    Menu: { buildFromTemplate: value => value, setApplicationMenu: value => { menu = value; } },
    ipcMain: { handle: (name, callback) => handlers.set(name, callback) },
    screen: new EventEmitter(),
    dialog: {
      showErrorBox: (...args) => errors.push(args),
      showMessageBox: async (_, options) => { messages.push(options.message); return { response: 0 }; },
      showSaveDialog: async () => ({ filePath: '/tmp/test.webm', canceled: false })
    },
    powerSaveBlocker: { start: () => 1, isStarted: () => true, stop() {} },
    session: { defaultSession: { webRequest: { onBeforeRequest() {} }, setPermissionRequestHandler() {}, setPermissionCheckHandler() {}, setDisplayMediaRequestHandler() {} } }
  };
  const fakeFS = {
    constants: fs.constants, mkdirSync() { if (writeFailure) throw new Error('read-only'); }, accessSync() {}, existsSync: () => false,
    openSync: () => 5, closeSync() {}, unlinkSync() {}
  };
  vm.runInNewContext(fs.readFileSync(path.join(root, 'src/main.cjs'), 'utf8'), {
    __dirname: path.join(root, 'src'), process: { platform: 'darwin', arch: 'arm64', env: {} },
    require(name) {
      if (name === 'electron') return electron;
      if (name === 'node:fs') return fakeFS;
      if (name === './screen-picker.cjs') return { createScreenPicker: () => ({ cancel() {} }) };
      if (name === './app-platform.cjs') return { getDataDirectory: () => '/mock/data', dataDirectoryError, macMenuTemplate };
      if (name === './ideas-storage.cjs') return { createIdeasStorage: () => ({}) };
      if (name.startsWith('./')) return require(path.join(root, 'src', name));
      return require(name);
    }, setTimeout, clearTimeout, Buffer, console
  });
  await new Promise(resolve => setImmediate(resolve));
  const invoke = (name, ...args) => handlers.get(name)({ sender: windows[0].webContents, senderFrame: { url: windows[0].url } }, ...args);
  return { app, windows, messages, errors, invoke, get menu() { return menu; }, get quitCompleted() { return quitCompleted; }, get quitAttempts() { return quitAttempts; } };
}
function cancelEvent() { return { prevented: false, preventDefault() { this.prevented = true; } }; }

test('Mac Cmd+Q waits for the existing save handshake; failure cancellation permits another attempt', async () => {
  const h = await mainHarness();
  const quit = h.menu[0].submenu.find(item => item.accelerator === 'Command+Q');
  quit.click();
  assert.equal(h.quitCompleted, false);
  assert.equal(h.windows[0].destroyed, false);
  assert.deepEqual(h.messages, ['app:before-close']);
  await h.invoke('app:close-cancel');
  quit.click();
  assert.deepEqual(h.messages, ['app:before-close', 'app:before-close']);
  assert.equal(h.quitCompleted, false);
  await h.invoke('app:close-ready');
  assert.equal(h.windows[0].destroyed, true);
  assert.equal(h.quitCompleted, true);
  assert.equal((await h.invoke('app:info')).arch, 'arm64');
});
test('Mac Cmd+Q cannot bypass an active recording', async () => {
  const h = await mainHarness();
  const recording = await h.invoke('recording:start', { format: 'webm' });
  h.menu[0].submenu.find(item => item.accelerator === 'Command+Q').click();
  assert.equal(h.quitCompleted, false);
  assert.ok(h.messages.some(message => message.includes('请先停止录屏')));
  assert.equal(h.messages.includes('app:before-close'), false);
  await h.invoke('recording:abort', { id: recording.id });
  h.app.quit();
  await h.invoke('app:close-ready');
  assert.equal(h.quitCompleted, true);
});
test('read-only startup exits instead of creating a window with the default profile', async () => {
  const h = await mainHarness({ writeFailure: true });
  assert.equal(h.windows.length, 0);
  assert.equal(h.quitCompleted, true);
  assert.equal(h.errors.length, 1);
  assert.match(h.errors[0][1], /只读 DMG/);
});
test('native language IPC validates supported locales and preserves recording close guard', async () => {
  const h = await mainHarness();
  assert.equal((await h.invoke('app:set-locale', 'en')).locale, 'en');
  assert.equal(h.windows[0].title, 'DevDesk · Offline Developer Toolkit');
  assert.equal(h.menu[1].label, 'Edit');
  await assert.rejects(h.invoke('app:set-locale', '../other'), /语言不受支持/);
  assert.equal(h.menu[1].label, 'Edit');
  const recording = await h.invoke('recording:start', { format: 'webm' });
  h.windows[0].close();
  assert.equal(h.windows[0].destroyed, false);
  assert.ok(h.messages.some(value => /stop recording/i.test(value)));
  await h.invoke('recording:abort', { id: recording.id });
  await h.invoke('app:set-locale', 'zh-CN');
  assert.equal(h.menu[1].label, '编辑');
  await h.invoke('app:close-ready');
  assert.equal(h.quitCompleted, true);
});
test('preload platform labels select Cmd and Bash without exposing Node APIs', () => {
  const { transformSync } = require('esbuild');
  const source = fs.readFileSync(path.join(__dirname, '../src/renderer/platform.js'), 'utf8');
  const compiled = transformSync(source, { format: 'cjs' }).code;
  for (const platform of ['darwin', 'win32']) {
    const module = { exports: {} };
    vm.runInNewContext(compiled, { module, exports: module.exports, window: { devdesk: { platform, arch: platform === 'darwin' ? 'arm64' : 'x64' } } });
    assert.equal(module.exports.commandKey, platform === 'darwin' ? 'Cmd' : 'Ctrl');
    assert.equal(module.exports.platformLabel, platform === 'darwin' ? 'macOS arm64' : 'Windows x64');
  }
});
