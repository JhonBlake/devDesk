const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { createScreenPicker, pixelAt, regionRect, writeClipboardImage } = require('../src/screen-picker.cjs');

const croppedPNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aV1sAAAAASUVORK5CYII=', 'base64');

class ClipboardItem {
  constructor(items) { this.items = items; }
}

function clipboardMock() {
  return {
    value: null,
    async write(items) { this.value = items; },
    async has(type) { return this.value?.some(item => Object.hasOwn(item.items, type)) ?? false; }
  };
}

async function assertClipboardPNG(clipboard) {
  assert.ok(Array.isArray(clipboard.value));
  assert.equal(clipboard.value.length, 1);
  const item = clipboard.value[0];
  assert.ok(item instanceof ClipboardItem);
  assert.deepEqual(Object.keys(item.items), ['image/png']);
  const blob = item.items['image/png'];
  assert.ok(blob instanceof Blob);
  assert.equal(blob.type, 'image/png');
  assert.deepEqual(Buffer.from(await blob.arrayBuffer()), croppedPNG);
}

function image(width, height, bytes = [0xc3, 0x7b, 0x2a, 255]) {
  const crops = [];
  return {
    crops,
    getSize: () => ({ width, height }),
    crop(rect) { crops.push(rect); return { toBitmap: () => Buffer.from(bytes), toPNG: () => Buffer.from(croppedPNG), toDataURL: () => 'data:image/png;base64,cropped', isEmpty: () => false, getSize: () => ({ width: rect.width, height: rect.height }) }; }
  };
}

test('Windows screen pixel converts BGRA into an exact uppercase RGB hex', () => {
  const shot = image(2560, 1440);
  assert.deepEqual(pixelAt(shot, 0.5, 0.5, 'win32'), { sRGBHex: '#2A7BC3' });
  assert.deepEqual(shot.crops, [{ x: 1280, y: 720, width: 1, height: 1 }]);
});

test('screen coordinates map independently of display scale and desktop origin', () => {
  for (const [width, height] of [[1920, 1080], [2560, 1440], [3840, 2160], [1080, 1920]]) {
    const shot = image(width, height);
    pixelAt(shot, 0.25, 0.75, 'win32');
    assert.deepEqual(shot.crops[0], { x: Math.floor(width / 4), y: Math.floor(height * 0.75), width: 1, height: 1 });
  }
});

test('first and final pixels remain inside the screenshot', () => {
  const shot = image(3840, 2160, [255, 0, 0, 255]);
  assert.equal(pixelAt(shot, 0, 0, 'win32').sRGBHex, '#0000FF');
  pixelAt(shot, 1 - Number.EPSILON, 1 - Number.EPSILON, 'win32');
  assert.deepEqual(shot.crops, [{ x: 0, y: 0, width: 1, height: 1 }, { x: 3839, y: 2159, width: 1, height: 1 }]);
});

test('picker rejects malformed, out of range, and nonnumeric points', () => {
  for (const value of [NaN, Infinity, -1, 1, 2, '0.5', null, undefined, {}, []]) {
    assert.throws(() => pixelAt(image(10, 10), value, 0.5, 'win32'), /无效的取色坐标/);
    assert.throws(() => pixelAt(image(10, 10), 0.5, value, 'win32'), /无效的取色坐标/);
  }
});

test('empty image and invalid pixel data are rejected', () => {
  assert.throws(() => pixelAt(image(0, 0), 0.5, 0.5, 'win32'), /图像为空/);
  assert.throws(() => pixelAt(image(10, 10, []), 0.5, 0.5, 'win32'), /无法读取屏幕像素/);
});

test('clipboard writes a PNG Blob through ClipboardItem and verifies its MIME type', async () => {
  const clipboard = clipboardMock();
  const checkedTypes = [];
  const has = clipboard.has;
  clipboard.has = async function (type) {
    checkedTypes.push(type);
    await assertClipboardPNG(this);
    return has.call(this, type);
  };
  await writeClipboardImage(clipboard, ClipboardItem, { toPNG: () => Buffer.from(croppedPNG) });
  await assertClipboardPNG(clipboard);
  assert.deepEqual(checkedTypes, ['image/png']);
});

test('clipboard write rejection propagates without checking formats', async () => {
  const failure = new Error('Clipboard busy');
  let checked = false;
  const clipboard = {
    async write() { throw failure; },
    async has() { checked = true; return true; }
  };
  await assert.rejects(writeClipboardImage(clipboard, ClipboardItem, { toPNG: () => Buffer.from(croppedPNG) }), error => error === failure);
  assert.equal(checked, false);
});

test('clipboard rejects a missing PNG format after writing', async () => {
  const clipboard = clipboardMock();
  clipboard.has = async () => false;
  await assert.rejects(writeClipboardImage(clipboard, ClipboardItem, { toPNG: () => Buffer.from(croppedPNG) }), /剪贴板写入失败/);
  await assertClipboardPNG(clipboard);
});

test('clipboard format-check rejection propagates', async () => {
  const clipboard = clipboardMock();
  const failure = new Error('Clipboard unavailable');
  clipboard.has = async () => { throw failure; };
  await assert.rejects(writeClipboardImage(clipboard, ClipboardItem, { toPNG: () => Buffer.from(croppedPNG) }), error => error === failure);
});

function harness({ captureError = false, secondScaleFactor = 1.5, singleDisplay = false, onLoad, platform = 'win32', permission = 'granted', boundsTransform, onCapture } = {}) {
  const clipboard = clipboardMock();
  const handlers = new Map(), windows = [], shortcuts = new Map();
  const displays = [
    { id: 1, nativeOrigin: { x: 0, y: 0 }, bounds: { x: 0, y: 0, width: 1920, height: 1080 }, size: { width: 1920, height: 1080 }, scaleFactor: 1 },
    { id: 2, nativeOrigin: { x: -1440 * secondScaleFactor, y: -200 * secondScaleFactor }, bounds: { x: -1440, y: -200, width: 1440, height: 2560 }, size: { width: 1440, height: 2560 }, scaleFactor: secondScaleFactor }
  ];
  if (singleDisplay) displays.splice(1);
  class Window extends EventEmitter {
    constructor(options) {
      super(); this.options = options; this.visible = false; this.destroyed = false;
      this.webContents = new EventEmitter();
      Object.assign(this.webContents, { id: windows.length + 10, mainFrame: {}, setWindowOpenHandler() {} });
      windows.push(this);
    }
    setMenu() {} setAlwaysOnTop(...args) { this.alwaysOnTop = args; }
    setBounds(bounds) { this.bounds = boundsTransform ? boundsTransform({ ...bounds }, 'set') : { ...bounds }; }
    getBounds() { return { ...this.bounds }; }
    setVisibleOnAllWorkspaces(...args) { this.workspaces = args; }
    setFullScreen() { assert.fail('picker must not enter asynchronous native fullscreen'); }
    async loadURL(url) { this.webContents.mainFrame.url = url; onLoad?.(this); }
    showInactive() { this.visible = true; if (boundsTransform) this.bounds = boundsTransform(this.bounds, 'show'); }
    focus() { this.focused = true; }
    isDestroyed() { return this.destroyed; }
    destroy() { this.destroyed = true; this.emit('closed'); }
  }
  const screen = Object.assign(new EventEmitter(), {
    getAllDisplays: () => displays,
    getDisplayNearestPoint: () => displays[1] || displays[0],
    getCursorScreenPoint: () => ({ x: -100, y: 100 })
  });
  const main = { visible: true, isVisible() { return this.visible; }, isDestroyed: () => false, hide() { this.visible = false; }, show() { this.visible = true; }, focus() { this.focused = true; } };
  const captures = displays.map(display => {
    const thumbnail = image(display.size.width * display.scaleFactor, display.size.height * display.scaleFactor);
    thumbnail.isEmpty = () => false;
    thumbnail.toDataURL = () => 'data:image/png;base64,fixture';
    return { id: `screen:${display.id * 10}:0`, display_id: String(display.id), thumbnail };
  });
  let capturedOptions, monitorReads = 0;
  const captureOptions = [], permissionChecks = [];
  screen.dipToScreenPoint = bounds => {
    assert.equal(platform, 'win32', 'macOS must not use Windows coordinate conversion');
    const display = displays.find(item => item.bounds.x === bounds.x && item.bounds.y === bounds.y);
    return { x: bounds.x * display.scaleFactor, y: bounds.y * display.scaleFactor };
  };
  const picker = createScreenPicker({
    BrowserWindow: Window, screen, clipboard, ClipboardItem,
    ipcMain: { handle: (name, handler) => handlers.set(name, handler) },
    globalShortcut: { register(key, callback) { shortcuts.set(key, callback); return true; }, unregister(key) { shortcuts.delete(key); } },
    systemPreferences: {
      getMediaAccessStatus(type) { assert.equal(platform, 'darwin'); permissionChecks.push(type); return permission; },
      askForMediaAccess() { assert.fail('must not request unsupported screen access'); }
    },
    desktopCapturer: { async getSources(options) {
      capturedOptions = options; captureOptions.push(options);
      assert.ok(windows.every(win => win.destroyed || !win.visible), 'capture all frames before showing any overlay');
      if (captureError) throw new Error('Capture failed');
      if (onCapture) await onCapture(options);
      return captures;
    } }
  }, () => main, async () => {
    monitorReads++;
    assert.equal(platform, 'win32', 'macOS must not invoke the PowerShell monitor helper');
    return displays.map(display => ({ x: display.bounds.x * display.scaleFactor, y: display.bounds.y * display.scaleFactor, width: display.size.width * display.scaleFactor, height: display.size.height * display.scaleFactor }));
  }, platform);
  const event = win => ({ sender: win.webContents, senderFrame: win.webContents.mainFrame });
  const invoke = (name, win, argument) => handlers.get(name)(event(win), argument);
  const waitCapture = () => new Promise(resolve => setTimeout(resolve, 450));
  return { picker, windows, main, screen, shortcuts, captures, displays, clipboard, invoke, handlers, waitCapture, captureOptions, permissionChecks,
    get monitorReads() { return monitorReads; }, get capturedOptions() { return capturedOptions; } };
}

test('multi-display overlays honor negative origins and mixed scale; selecting cleans all resources', async () => {
  const h = harness();
  const pending = h.picker.start();
  try {
    await Promise.resolve();
    assert.equal(h.main.visible, false);
    await h.waitCapture();
    assert.equal(h.windows.length, 2);
    assert.deepEqual(h.windows[1].bounds, h.displays[1].bounds);
    assert.deepEqual(h.capturedOptions.thumbnailSize, { width: 2160, height: 3840 });
    h.invoke('picker:ready', h.windows[0]);
    assert.ok(h.windows.every(win => !win.visible), 'wait until every display is ready');
    h.invoke('picker:ready', h.windows[1]);
    assert.ok(h.windows.every(win => win.visible));
    assert.equal(h.windows[1].focused, true);
    h.invoke('picker:select', h.windows[1], { u: 0.25, v: 0.75 });
    assert.deepEqual(await pending, { canceled: false, sRGBHex: '#2A7BC3' });
    assert.deepEqual(h.captures[1].thumbnail.crops[0], { x: 540, y: 2880, width: 1, height: 1 });
    assert.equal(h.main.visible, true);
    assert.ok(h.windows.every(win => win.destroyed));
    assert.equal(h.shortcuts.size, 0);
    assert.equal(h.screen.listenerCount('display-removed'), 0);
  } finally { h.picker.cancel(); await pending; }
});

test('picker IPC rejects untrusted pages, subframes and stale overlay senders', async () => {
  const h = harness();
  const pending = h.picker.start();
  try {
    await h.waitCapture();
    const handler = h.handlers.get('picker:frame');
    assert.throws(() => handler({ sender: { id: 999 }, senderFrame: {} }), /禁止未授权/);
    const win = h.windows[0];
    assert.throws(() => handler({ sender: win.webContents, senderFrame: { url: win.webContents.mainFrame.url } }), /禁止未授权/);
    const url = win.webContents.mainFrame.url;
    win.webContents.mainFrame.url = 'https://example.com/';
    assert.throws(() => h.invoke('picker:frame', win), /禁止未授权/);
    win.webContents.mainFrame.url = url;
    h.picker.cancel();
    assert.deepEqual(await pending, { canceled: true });
    assert.throws(() => h.invoke('picker:frame', win), /禁止未授权/);
  } finally { h.picker.cancel(); await pending; }
});

test('display changes, duplicate starts and cancellation during capture do not leave windows hidden', async () => {
  const h = harness();
  const pending = h.picker.start();
  await assert.rejects(h.picker.start(), /已在进行中/);
  h.screen.emit('display-metrics-changed');
  assert.deepEqual(await pending, { canceled: true });
  await h.waitCapture();
  assert.equal(h.windows.length, 0);
  assert.equal(h.main.visible, true);
  assert.equal(h.shortcuts.size, 0);
});

test('region maps reverse drags and screen edges to native pixels', () => {
  assert.deepEqual(regionRect(image(2560, 1440), { x1: 0.5, y1: 0.75, x2: 0.25, y2: 0.25 }), { x: 640, y: 360, width: 640, height: 720 });
  assert.deepEqual(regionRect(image(2560, 1440), { x1: 0, y1: 0, x2: 1, y2: 1 }), { x: 0, y: 0, width: 2560, height: 1440 });
  for (const value of [undefined, { x1: -1, y1: 0, x2: 1, y2: 1 }, { x1: 0, y1: 0, x2: NaN, y2: 1 }]) assert.throws(() => regionRect(image(100, 100), value), /无效/);
  assert.throws(() => regionRect(image(100, 100), { x1: 0, y1: 0, x2: 0.01, y2: 0.5 }), /过小/);
});

test('region completion copies cropped pixels and returns PNG without overlay decorations', async () => {
  const h = harness(); const pending = h.picker.start('region', 'en');
  try {
    await h.waitCapture();
    assert.equal(h.invoke('picker:frame', h.windows[1]).mode, 'region');
    assert.equal(h.invoke('picker:frame', h.windows[1]).locale, 'en');
    for (const win of h.windows) h.invoke('picker:ready', win);
    assert.throws(() => h.invoke('picker:select', h.windows[1], { u: 0.5, v: 0.5 }), /截图选区模式/);
    await h.invoke('picker:region', h.windows[1], { x1: 0.5, y1: 0.75, x2: 0.25, y2: 0.25 });
    assert.deepEqual(await pending, { canceled: false, copied: true, dataUrl: 'data:image/png;base64,cropped', width: 540, height: 1920 });
    assert.deepEqual(h.captures[1].thumbnail.crops, [{ x: 540, y: 960, width: 540, height: 1920 }]);
    await assertClipboardPNG(h.clipboard);
    assert.equal(h.main.visible, true);
    assert.equal(h.shortcuts.size, 0);
    assert.ok(h.windows.every(win => win.destroyed));
  } finally { h.picker.cancel(); await pending; }
});

test('region completion waits for both clipboard write and format verification', { timeout: 10000 }, async () => {
  const h = harness(); const pending = h.picker.start('region');
  const writeGate = Promise.withResolvers(), hasGate = Promise.withResolvers(), hasStarted = Promise.withResolvers();
  const write = h.clipboard.write;
  const checkedTypes = [];
  let finished = false, submitted = false, submission;
  void pending.then(() => { finished = true; }, () => { finished = true; });
  h.clipboard.write = async function (items) {
    await writeGate.promise;
    await write.call(this, items);
  };
  h.clipboard.has = async type => {
    checkedTypes.push(type);
    hasStarted.resolve();
    return hasGate.promise;
  };
  try {
    await h.waitCapture();
    for (const win of h.windows) h.invoke('picker:ready', win);
    submission = h.invoke('picker:region', h.windows[0], { x1: 0, y1: 0, x2: 0.5, y2: 0.5 });
    void submission.then(() => { submitted = true; }, () => { submitted = true; });
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(finished, false);
    assert.equal(submitted, false);
    assert.equal(h.clipboard.value, null);
    assert.deepEqual(checkedTypes, [], 'do not verify formats before write resolves');
    assert.equal(h.main.visible, false);
    assert.ok(h.windows.every(win => win.visible && !win.destroyed));
    assert.equal(h.shortcuts.size, 1);

    writeGate.resolve();
    await hasStarted.promise;
    await new Promise(resolve => setImmediate(resolve));
    await assertClipboardPNG(h.clipboard);
    assert.deepEqual(checkedTypes, ['image/png']);
    assert.equal(finished, false, 'do not finish before has resolves');
    assert.equal(submitted, false);
    assert.equal(h.main.visible, false);
    assert.ok(h.windows.every(win => win.visible && !win.destroyed));
    assert.equal(h.screen.listenerCount('display-removed'), 1);

    hasGate.resolve(true);
    await submission;
    assert.equal((await pending).copied, true);
    assert.equal(h.main.visible, true);
    assert.ok(h.windows.every(win => win.destroyed));
    assert.equal(h.shortcuts.size, 0);
    assert.equal(h.screen.listenerCount('display-removed'), 0);
  } finally {
    writeGate.resolve(); hasGate.resolve(true);
    h.picker.cancel();
    await submission; await pending;
  }
});

for (const failure of ['write rejection', 'missing PNG', 'format-check rejection']) {
  test(`clipboard ${failure} keeps selection windows available for retry`, async () => {
    const h = harness(); const pending = h.picker.start('region');
    try {
      await h.waitCapture();
      for (const win of h.windows) h.invoke('picker:ready', win);
      const { write, has } = h.clipboard;
      if (failure === 'write rejection') h.clipboard.write = async () => { throw new Error('Clipboard busy'); };
      else if (failure === 'missing PNG') h.clipboard.has = async () => false;
      else h.clipboard.has = async () => { throw new Error('Clipboard busy'); };
      await assert.rejects(h.invoke('picker:region', h.windows[0], { x1: 0, y1: 0, x2: 0.5, y2: 0.5 }), /busy|剪贴板写入失败/);
      assert.ok(h.windows.every(win => win.visible && !win.destroyed));
      assert.equal(h.main.visible, false);
      assert.equal(h.shortcuts.size, 1);
      assert.equal(h.screen.listenerCount('display-removed'), 1);
      h.clipboard.write = write;
      h.clipboard.has = has;
      await h.invoke('picker:region', h.windows[0], { x1: 0, y1: 0, x2: 0.5, y2: 0.5 });
      assert.equal((await pending).copied, true);
      await assertClipboardPNG(h.clipboard);
      assert.ok(h.windows.every(win => win.destroyed));
      assert.equal(h.main.visible, true);
      assert.equal(h.shortcuts.size, 0);
    } finally { h.picker.cancel(); await pending; }
  });
}

test('duplicate region submissions are rejected while clipboard writing is in progress', { timeout: 10000 }, async () => {
  const h = harness(); const pending = h.picker.start('region');
  const gate = Promise.withResolvers();
  const write = h.clipboard.write;
  let writes = 0, submission;
  h.clipboard.write = async function (items) {
    writes++;
    await gate.promise;
    await write.call(this, items);
  };
  try {
    await h.waitCapture();
    for (const win of h.windows) h.invoke('picker:ready', win);
    const region = { x1: 0, y1: 0, x2: 0.5, y2: 0.5 };
    submission = h.invoke('picker:region', h.windows[0], region);
    for (const win of h.windows) await assert.rejects(h.invoke('picker:region', win, region), /尚未就绪/);
    assert.equal(writes, 1);
    assert.equal(h.captures[0].thumbnail.crops.length, 1);
    assert.equal(h.captures[1].thumbnail.crops.length, 0);
    assert.ok(h.windows.every(win => win.visible && !win.destroyed));
    gate.resolve();
    await submission;
    assert.equal((await pending).copied, true);
    await assertClipboardPNG(h.clipboard);
  } finally {
    gate.resolve(); h.picker.cancel();
    await submission; await pending;
  }
});

for (const platform of ['win32', 'darwin']) test(`${platform}: an old asynchronous write cannot finish a new session or clear its writing guard`, { timeout: 10000 }, async () => {
  const h = harness({ platform }); const oldPending = h.picker.start('region');
  const oldGate = Promise.withResolvers(), newGate = Promise.withResolvers();
  const write = h.clipboard.write;
  let writes = 0, oldSubmission, newSubmission, newPending, newFinished = false;
  h.clipboard.write = async function (items) {
    const gate = writes++ === 0 ? oldGate : newGate;
    await gate.promise;
    await write.call(this, items);
  };
  try {
    await h.waitCapture();
    const oldWindows = [...h.windows];
    for (const win of oldWindows) h.invoke('picker:ready', win);
    const region = { x1: 0, y1: 0, x2: 0.5, y2: 0.5 };
    oldSubmission = h.invoke('picker:region', oldWindows[0], region);
    h.picker.cancel();
    assert.deepEqual(await oldPending, { canceled: true });
    assert.ok(oldWindows.every(win => win.destroyed));

    newPending = h.picker.start('region');
    void newPending.then(() => { newFinished = true; }, () => { newFinished = true; });
    await h.waitCapture();
    const newWindows = h.windows.slice(oldWindows.length);
    assert.equal(newWindows.length, 2);
    for (const win of newWindows) h.invoke('picker:ready', win);
    newSubmission = h.invoke('picker:region', newWindows[0], region);
    assert.equal(writes, 1, 'new write must wait behind the canceled in-flight write');

    oldGate.resolve();
    await oldSubmission;
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(newFinished, false);
    assert.equal(h.main.visible, false);
    assert.ok(newWindows.every(win => win.visible && !win.destroyed));
    assert.equal(h.shortcuts.size, 1);
    assert.equal(h.screen.listenerCount('display-removed'), 1);
    assert.equal(h.invoke('picker:frame', newWindows[0]).mode, 'region');
    await assert.rejects(h.invoke('picker:region', oldWindows[0], region), /禁止未授权/);
    await assert.rejects(h.invoke('picker:region', newWindows[1], region), /尚未就绪/);
    assert.equal(writes, 2, 'old finally must not reset the new session writing guard');

    newGate.resolve();
    await newSubmission;
    assert.equal((await newPending).copied, true);
    await assertClipboardPNG(h.clipboard);
    assert.equal(h.main.visible, true);
    assert.ok(h.windows.every(win => win.destroyed));
    assert.equal(h.shortcuts.size, 0);
    assert.equal(h.screen.listenerCount('display-removed'), 0);
  } finally {
    oldGate.resolve(); newGate.resolve(); h.picker.cancel();
    await oldSubmission; await newSubmission; await oldPending; await newPending;
  }
});

test('image clipboard writes complete in request order even when the newer write is faster', async () => {
  const gate = Promise.withResolvers(), order = [];
  class Item { constructor(data) { this.data = data; } }
  const clipboard = {
    async write(items) {
      const value = await items[0].data['image/png'].text();
      if (value === 'old') await gate.promise;
      order.push(value);
    },
    async has() { return true; }
  };
  const old = writeClipboardImage(clipboard, Item, { toPNG: () => Buffer.from('old') });
  const newer = writeClipboardImage(clipboard, Item, { toPNG: () => Buffer.from('new') });
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(order, [], 'new image must not bypass in-flight OS write');
  gate.resolve();
  await Promise.all([old, newer]);
  assert.deepEqual(order, ['old', 'new']);
});

test('region cancellation keeps clipboard unchanged; color session cannot submit a screenshot', async () => {
  const h = harness(); const old = { marker: 'unchanged' }; h.clipboard.value = old;
  let pending = h.picker.start('region'); h.picker.cancel();
  assert.deepEqual(await pending, { canceled: true }); assert.equal(h.clipboard.value, old);
  pending = h.picker.start();
  try {
    await h.waitCapture();
    for (const win of h.windows) h.invoke('picker:ready', win);
    await assert.rejects(h.invoke('picker:region', h.windows[0], { x1: 0, y1: 0, x2: 1, y2: 1 }), /尚未就绪/);
    assert.equal(h.clipboard.value, old);
  } finally { h.picker.cancel(); await pending; }
});

test('capture failures restore the main window and release Escape', async () => {
  const h = harness({ captureError: true });
  await assert.rejects(h.picker.start(), /Capture failed/);
  assert.equal(h.main.visible, true);
  assert.equal(h.shortcuts.size, 0);
  assert.equal(h.screen.listenerCount('display-added'), 0);
});

function forbidRecordingIO(h) {
  const calls = [];
  const forbid = name => () => { calls.push(name); throw new Error(`Unexpected ${name}`); };
  for (const method of ['read', 'readText', 'readImage', 'write', 'writeText', 'writeImage', 'has']) {
    h.clipboard[method] = forbid(`clipboard.${method}`);
  }
  for (const capture of h.captures) {
    for (const method of ['crop', 'toDataURL', 'toPNG']) capture.thumbnail[method] = forbid(`image.${method}`);
  }
  return () => {
    assert.deepEqual(calls, [], 'recording selection must not crop, encode or access the clipboard');
    for (const capture of h.captures) assert.deepEqual(capture.thumbnail.crops, []);
  };
}

function assertPickerCleaned(h) {
  assert.equal(h.main.visible, true);
  assert.ok(h.windows.every(win => win.destroyed));
  assert.equal(h.shortcuts.size, 0);
  for (const event of ['display-added', 'display-removed', 'display-metrics-changed']) {
    assert.equal(h.screen.listenerCount(event), 0);
  }
}

for (const [platform, scaleFactor] of [['win32', 1.25], ['win32', 1.5], ['darwin', 2]]) {
  test(`${platform}: recording region returns the captured source and native reverse rectangle at ${scaleFactor * 100}%`, async () => {
    const h = harness({ secondScaleFactor: scaleFactor, platform });
    const display = h.displays[1], source = h.captures[1];
    // Layout validation needs the original DIP bounds, not the rounded overlay bounds.
    if (platform === 'win32') display.bounds.width = 1439;
    const bounds = { ...display.bounds };
    source.id = 'screen:923:17';
    h.captures.reverse(); // Source order is not display order.
    const oldClipboard = h.clipboard.value = { marker: 'unchanged' };
    const pending = h.picker.start('recording-region');
    try {
      await h.waitCapture();
      assert.equal(h.windows.length, 2);
      const win = h.windows[1];
      const screenWidth = 1440 * scaleFactor, screenHeight = 2560 * scaleFactor;
      assert.deepEqual(h.invoke('picker:frame', win), {
        mode: 'recording-region', locale: 'zh-CN', dataUrl: 'data:image/png;base64,fixture', width: screenWidth, height: screenHeight
      });
      const assertNoIO = forbidRecordingIO(h);
      for (const item of h.windows) h.invoke('picker:ready', item);
      // Mutating Electron objects later must not mutate the stored layout/source snapshot.
      display.bounds.x = 500;
      display.scaleFactor = 2;
      source.id = 'screen:changed:0';
      await h.invoke('picker:region', win, {
        x1: 0.75, y1: 0.75, x2: 0.25, y2: 0.25,
        sourceId: 'screen:client:0', displayId: 1, bounds: {}, scaleFactor: 3, screenWidth: 1, screenHeight: 1
      });
      assert.deepEqual(await pending, {
        canceled: false, sourceId: 'screen:923:17', displayId: 2,
        rect: { x: screenWidth / 4, y: screenHeight / 4, width: screenWidth / 2, height: screenHeight / 2 },
        screenWidth, screenHeight, bounds, scaleFactor
      });
      assertNoIO();
      assert.equal(h.clipboard.value, oldClipboard);
      assertPickerCleaned(h);
    } finally { h.picker.cancel(); await pending; }
  });
}

for (const platform of ['win32', 'darwin']) test(`${platform}: recording region uses the actual source ID with the single-display fallback`, async () => {
  const h = harness({ singleDisplay: true, platform });
  h.captures[0].display_id = '';
  h.captures[0].id = 'screen:88:7';
  const assertNoIO = forbidRecordingIO(h);
  const pending = h.picker.start('recording-region');
  try {
    await h.waitCapture();
    h.invoke('picker:ready', h.windows[0]);
    await h.invoke('picker:region', h.windows[0], { x1: 0, y1: 0, x2: 1, y2: 1 });
    assert.deepEqual(await pending, {
      canceled: false, sourceId: 'screen:88:7', displayId: 1,
      rect: { x: 0, y: 0, width: 1920, height: 1080 }, screenWidth: 1920, screenHeight: 1080,
      bounds: { x: 0, y: 0, width: 1920, height: 1080 }, scaleFactor: 1
    });
    assertNoIO();
    assertPickerCleaned(h);
  } finally { h.picker.cancel(); await pending; }
});

test('recording region enforces authorization, mode, building, ready and native minimum size', async () => {
  const buildingAttempts = [];
  const point = { x1: 0, y1: 0, x2: 1, y2: 1 };
  const h = harness({ onLoad(win) {
    if (h.windows.length !== 1) return;
    h.invoke('picker:ready', win);
    buildingAttempts.push(h.invoke('picker:region', win, point).catch(error => error));
  } });
  const assertNoIO = forbidRecordingIO(h);
  const pending = h.picker.start('recording-region');
  try {
    await h.waitCapture();
    assert.equal(buildingAttempts.length, 1);
    assert.match((await buildingAttempts[0]).message, /尚未就绪/);
    assert.ok(h.windows.every(win => !win.visible));
    const [win, unready] = h.windows;
    await assert.rejects(h.invoke('picker:region', unready, point), /尚未就绪/);
    const handler = h.handlers.get('picker:region');
    for (const event of [
      { sender: { id: 999 }, senderFrame: {} },
      { sender: { id: win.webContents.id }, senderFrame: win.webContents.mainFrame },
      { sender: win.webContents, senderFrame: { url: win.webContents.mainFrame.url } }
    ]) await assert.rejects(handler(event, point), /禁止未授权/);
    const url = win.webContents.mainFrame.url;
    win.webContents.mainFrame.url = 'file:///untrusted.html';
    await assert.rejects(h.invoke('picker:region', win, point), /禁止未授权/);
    win.webContents.mainFrame.url = url;
    for (const item of h.windows) h.invoke('picker:ready', item);
    assert.ok(h.windows.every(item => item.visible));
    assert.throws(() => h.invoke('picker:select', win, { u: 0.5, v: 0.5 }), /选区模式/);
    for (const invalid of [undefined, { ...point, x1: -0.1 }, { ...point, x2: 1.1 }, { ...point, y1: NaN }, { ...point, y2: '1' }]) {
      await assert.rejects(h.invoke('picker:region', win, invalid), /无效/);
    }
    await assert.rejects(h.invoke('picker:region', win, { ...point, x2: 1 / 1920 }), /过小/);
    await assert.rejects(h.invoke('picker:region', win, { ...point, y2: 1 / 1080 }), /过小/);
    await assert.rejects(h.picker.start('region'), /已在进行中/);
    await h.invoke('picker:region', win, { x1: 0, y1: 0, x2: 2 / 1920, y2: 2 / 1080 });
    assert.deepEqual((await pending).rect, { x: 0, y: 0, width: 2, height: 2 });
    await assert.rejects(h.invoke('picker:region', win, point), /禁止未授权/);
    assertNoIO();
    assertPickerCleaned(h);
  } finally { h.picker.cancel(); await pending; }
});

for (const platform of ['win32', 'darwin']) for (const cancellation of ['API', 'IPC', 'global Escape', 'overlay Escape', 'display-added', 'display-removed', 'display-metrics-changed']) {
  test(`${platform}: recording region ${cancellation} cancels without image or clipboard IO`, async () => {
    const h = harness({ platform });
    const oldClipboard = h.clipboard.value = { marker: 'unchanged' };
    const assertNoIO = forbidRecordingIO(h);
    const pending = h.picker.start('recording-region');
    try {
      await h.waitCapture();
      for (const win of h.windows) h.invoke('picker:ready', win);
      if (cancellation === 'API') h.picker.cancel();
      else if (cancellation === 'IPC') h.invoke('picker:cancel', h.windows[0]);
      else if (cancellation === 'global Escape') h.shortcuts.get('Escape')();
      else if (cancellation === 'overlay Escape') {
        let prevented = false;
        h.windows[0].webContents.emit('before-input-event', { preventDefault() { prevented = true; } }, { key: 'Escape' });
        assert.equal(prevented, true);
      } else h.screen.emit(cancellation);
      assert.deepEqual(await pending, { canceled: true });
      await assert.rejects(h.invoke('picker:region', h.windows[0], { x1: 0, y1: 0, x2: 1, y2: 1 }), /禁止未授权/);
      assert.equal(h.clipboard.value, oldClipboard);
      assertNoIO();
      assertPickerCleaned(h);
    } finally { h.picker.cancel(); await pending; }
  });
}

for (const platform of ['win32', 'darwin']) test(`${platform}: recording cancellation during capture creates no overlays or clipboard writes`, async () => {
  for (const cancellation of ['cancel', 'display-metrics-changed']) {
    const h = harness({ platform });
    const assertNoIO = forbidRecordingIO(h);
    const pending = h.picker.start('recording-region');
    try {
      await Promise.resolve();
      assert.equal(h.main.visible, false);
      if (cancellation === 'cancel') h.picker.cancel();
      else h.screen.emit(cancellation);
      assert.deepEqual(await pending, { canceled: true });
      await h.waitCapture();
      assert.equal(h.windows.length, 0);
      assertNoIO();
      assertPickerCleaned(h);
    } finally { h.picker.cancel(); await pending; }
  }
});

test('picker still rejects unsupported modes before starting a capture', async () => {
  const h = harness();
  for (const mode of ['recording', 'screen', '', null, {}]) {
    await assert.rejects(h.picker.start(mode), /无效的屏幕选择模式/);
  }
  assert.equal(h.windows.length, 0);
  assert.equal(h.capturedOptions, undefined);
  assertPickerCleaned(h);
});

const macPixelPNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGPQqj7cAAAEJAHpoLdjBAAAAABJRU5ErkJggg==', 'base64');
function macPixelImage(width, height) {
  const shot = image(width, height);
  const crop = shot.crop;
  shot.crop = rect => ({ ...crop(rect), toPNG: () => macPixelPNG, toBitmap() { assert.fail('macOS must read PNG, not assume NativeBitmap byte order'); } });
  return shot;
}
test('macOS pixelAt crops one native pixel and decodes PNG RGB without premultiplied bitmap guesses', () => {
  const shot = macPixelImage(2880, 1800);
  assert.deepEqual(pixelAt(shot, 0.25, 0.75, 'darwin'), { sRGBHex: '#2A7BC3' });
  assert.deepEqual(shot.crops, [{ x: 720, y: 1350, width: 1, height: 1 }]);
});

test('macOS Retina overlays retain negative DIP origins and wait for every native frame without Windows helpers', async () => {
  const h = harness({ platform: 'darwin', secondScaleFactor: 2, permission: 'not-determined' });
  for (const display of h.displays) delete display.nativeOrigin;
  h.captures[1].thumbnail = Object.assign(macPixelImage(2880, 5120), { isEmpty: () => false });
  h.captures.reverse();
  const pending = h.picker.start();
  try {
    await h.waitCapture();
    assert.equal(h.windows.length, 2);
    assert.equal(h.monitorReads, 0);
    assert.deepEqual(h.permissionChecks, ['screen', 'screen']);
    assert.deepEqual(h.captureOptions.map(item => item.thumbnailSize), [{ width: 1920, height: 1080 }, { width: 2880, height: 5120 }]);
    for (const [index, win] of h.windows.entries()) {
      assert.deepEqual(win.bounds, h.displays[index].bounds);
      assert.equal(win.options.show, false);
      assert.equal(win.options.type, 'panel');
      assert.equal(win.options.fullscreenable, false);
      assert.equal(win.options.fullscreen, undefined);
      assert.deepEqual(win.alwaysOnTop, [true, 'screen-saver']);
      assert.deepEqual(win.workspaces, [true, { visibleOnFullScreen: true, skipTransformProcessType: true }]);
    }
    h.invoke('picker:ready', h.windows[0]);
    assert.ok(h.windows.every(win => !win.visible));
    h.invoke('picker:ready', h.windows[1]);
    assert.ok(h.windows.every(win => win.visible));
    assert.equal(h.windows[1].focused, true);
    h.invoke('picker:select', h.windows[1], { u: 0.25, v: 0.75 });
    assert.deepEqual(await pending, { canceled: false, sRGBHex: '#2A7BC3' });
    assert.deepEqual(h.captures[0].thumbnail.crops, [{ x: 720, y: 3840, width: 1, height: 1 }]);
    assertPickerCleaned(h);
  } finally { h.picker.cancel(); await pending; }
});

test('macOS supports bounds-only DIP geometry and ready IPC arriving during overlay construction', async () => {
  const h = harness({ platform: 'darwin', onLoad(win) {
    assert.equal(h.captureOptions.length, 2, 'all captures must precede overlay creation');
    assert.ok(h.windows.every(item => !item.visible));
    h.invoke('picker:ready', win);
  } });
  for (const display of h.displays) delete display.size;
  const pending = h.picker.start('recording-region');
  try {
    await h.waitCapture();
    assert.ok(h.windows.every(win => win.visible));
    assert.deepEqual(h.windows[1].bounds, h.displays[1].bounds);
    h.picker.cancel();
    assert.deepEqual(await pending, { canceled: true });
    assertPickerCleaned(h);
  } finally { h.picker.cancel(); await pending; }
});

for (const mismatch of ['empty IDs', 'wrong IDs', 'numeric IDs', 'duplicate IDs', 'single source for multiple displays', 'multiple sources for single display']) {
  test(`macOS rejects ambiguous source mapping: ${mismatch}`, async () => {
    const h = harness({ platform: 'darwin', singleDisplay: mismatch === 'multiple sources for single display' });
    for (const source of h.captures) source.display_id = mismatch === 'numeric IDs' ? Number(source.display_id) : mismatch === 'wrong IDs' ? '999' : '';
    if (mismatch === 'duplicate IDs') for (const source of h.captures) source.display_id = '1';
    if (mismatch === 'single source for multiple displays') h.captures.splice(1);
    if (mismatch === 'multiple sources for single display') h.captures.push({ ...h.captures[0] });
    await assert.rejects(h.picker.start(), /匹配显示器/);
    assert.equal(h.windows.length, 0);
    assertPickerCleaned(h);
  });
}
for (const failure of ['native size mismatch', 'empty thumbnail', 'denied', 'restricted', 'empty sources', 'capture error']) {
  test(`macOS ${failure} rejects with cleanup rather than rescaling or leaving the main window hidden`, async () => {
    const h = harness({ platform: 'darwin', permission: failure, captureError: failure === 'capture error' });
    if (failure === 'native size mismatch') h.captures[1].thumbnail.getSize = () => ({ width: 1440, height: 2560 });
    if (failure === 'empty thumbnail') h.captures[0].thumbnail.isEmpty = () => true;
    if (failure === 'empty sources') h.captures.splice(0);
    await assert.rejects(h.picker.start(), error => {
      if (failure === 'native size mismatch') assert.match(error.message, /原生分辨率/);
      else assert.match(error.message, /系统设置.*隐私与安全.*屏幕录制.*DevDesk.*完全退出/);
      if (failure === 'capture error') assert.match(error.message, /Capture failed/);
      return true;
    });
    if (['denied', 'restricted'].includes(failure)) assert.equal(h.captureOptions.length, 0);
    assert.equal(h.monitorReads, 0);
    assert.equal(h.windows.length, 0);
    assertPickerCleaned(h);
  });
}

for (const phase of ['set', 'show', 'select']) {
  test(`macOS rejects actual bounds clamping during ${phase} to prevent menu-bar pixel offsets`, async () => {
    const h = harness({ platform: 'darwin', boundsTransform(bounds, moment) {
      return moment === phase ? { ...bounds, y: bounds.y + 25 } : bounds;
    } });
    const pending = h.picker.start();
    const rejected = assert.rejects(pending, /位置不一致.*菜单栏或 Space/);
    try {
      if (phase !== 'set') {
        await h.waitCapture();
        for (const win of h.windows) h.invoke('picker:ready', win);
        if (phase === 'select') {
          h.windows[0].bounds.y += 25;
          assert.throws(() => h.invoke('picker:select', h.windows[0], { u: 0, v: 0 }), /位置不一致/);
        }
      }
      await rejected;
      assertPickerCleaned(h);
      assert.ok(h.captures.every(source => source.thumbnail.crops.length === 0));
    } finally { h.picker.cancel(); await rejected; }
  });
}

test('macOS rejects invalid or oversized backing geometry before requesting a capture', async () => {
  for (const change of [
    display => { display.scaleFactor = NaN; },
    display => { display.scaleFactor = 0; },
    display => { display.bounds.x = Infinity; },
    display => { display.size.width++; },
    display => { display.size.width = display.bounds.width = 5000; display.size.height = display.bounds.height = 5000; display.scaleFactor = 2; }
  ]) {
    const h = harness({ platform: 'darwin', singleDisplay: true });
    change(h.displays[0]);
    await assert.rejects(h.picker.start(), /布局无效|超出支持范围/);
    assert.equal(h.captureOptions.length, 0);
    assertPickerCleaned(h);
  }
});

test('macOS cancellation while the native permission/capture promise is pending ignores late results', async () => {
  for (const rejectCapture of [false, true]) {
    const started = Promise.withResolvers(), gate = Promise.withResolvers();
    const h = harness({ platform: 'darwin', permission: 'not-determined', onCapture() { started.resolve(); return gate.promise; } });
    const assertNoIO = forbidRecordingIO(h);
    const pending = h.picker.start('recording-region');
    try {
      await started.promise;
      assert.equal(h.main.visible, false);
      h.picker.cancel();
      assert.deepEqual(await pending, { canceled: true });
      if (rejectCapture) gate.reject(new Error('permission dismissed after cancellation'));
      else gate.resolve();
      await new Promise(resolve => setImmediate(resolve));
      assert.equal(h.windows.length, 0);
      assertNoIO();
      assertPickerCleaned(h);
    } finally { gate.resolve(); h.picker.cancel(); await pending; }
  }
});

test('Windows still uses monitor-native geometry when DIP dimensions round physical pixels', async () => {
  const h = harness({ secondScaleFactor: 1.5 });
  h.displays[1].size = { width: 2560 / 1.5, height: 1440 / 1.5 };
  h.displays[1].bounds.width = 1707;
  h.displays[1].bounds.height = 960;
  delete h.displays[1].nativeOrigin;
  h.captures[1].thumbnail.getSize = () => ({ width: 2560, height: 1440 });
  const pending = h.picker.start();
  try {
    await h.waitCapture();
    assert.equal(h.monitorReads, 1);
    assert.deepEqual(h.capturedOptions.thumbnailSize, { width: 2560, height: 1440 });
    assert.deepEqual(h.permissionChecks, []);
    assert.ok(h.windows.every(win => win.workspaces === undefined && win.options.type === undefined));
    h.picker.cancel();
    assert.deepEqual(await pending, { canceled: true });
    assertPickerCleaned(h);
  } finally { h.picker.cancel(); await pending; }
});
