'use strict';

// Run explicitly, serially, on an unlocked Windows desktop:
//   node scripts/region-recording-check.cjs
// DEVDESK_EXECUTABLE optionally selects a packaged app. Build the product separately.
// Only dialogs are answered by the test. Source selection, display capture, cropper,
// canvas stream and MediaRecorder remain real. The independent background window
// uses DOM swatches, NOT a fabricated video/canvas capture stream.
// Clipboard payloads stay in main-process memory. Media/profile files live only in
// an OS temporary directory; the sole retained artifact contains safe metadata.
const { _electron: electron } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');

const root = path.resolve(__dirname, '..');
const resultPath = path.join(root, 'tests', 'artifacts', 'region-recording-result.json');
const captureLimitMs = 24000;
const phaseMs = 2900;
let desktop, desktopProcess, page, temporary, recordingsDir, geometry;
let clipboardProtected = false;
let stage = 'setup';
const sessions = new Set();
const result = { success: false, packaged: Boolean(process.env.DEVDESK_EXECUTABLE), recordings: [], checks: [], rendererErrorCount: 0 };

function within(promise, ms) {
  let timer;
  return Promise.race([promise, new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error('Test operation timed out')), ms);
  })]).finally(() => clearTimeout(timer));
}
function check(value, detail) {
  if (!value) {
    const error = new Error('Region recording acceptance failed');
    error.safeDetail = detail; // Callers supply static test descriptions, never app data.
    throw error;
  }
}
const current = () => page.locator('.tool-view:not([hidden])');
const startButton = () => current().getByRole('button', { name: '选择保存位置并开始录屏', exact: true });
const nav = name => page.locator('.nav-item', { hasText: name }).click();
const wait = (fn, arg, timeout = 15000) => page.waitForFunction(fn, arg, { polling: 50, timeout });

// Adapted from mp4-check.cjs: inspect sample descriptions, not an avc1 ftyp brand.
function mp4Boxes(bytes, start = 0, end = bytes.length) {
  const boxes = [];
  while (start < end) {
    assert.ok(end - start >= 8, 'complete MP4 box header');
    let size = bytes.readUInt32BE(start), header = 8;
    if (size === 1) {
      assert.ok(end - start >= 16, 'complete extended MP4 box');
      const large = bytes.readBigUInt64BE(start + 8);
      assert.ok(large <= BigInt(Number.MAX_SAFE_INTEGER), 'bounded MP4 box');
      size = Number(large); header = 16;
    } else if (size === 0) size = end - start;
    assert.ok(size >= header && start + size <= end, 'MP4 box fits file');
    boxes.push({ type: bytes.toString('ascii', start + 4, start + 8), payload: start + header, end: start + size });
    start += size;
  }
  return boxes;
}
function inspectMp4(bytes) {
  assert.equal(bytes.toString('ascii', 4, 8), 'ftyp');
  const children = box => mp4Boxes(bytes, box.payload, box.end);
  const required = (boxes, type) => {
    const box = boxes.find(item => item.type === type);
    assert.ok(box, 'required MP4 metadata');
    return box;
  };
  const top = mp4Boxes(bytes);
  assert.ok(top.some(box => box.type === 'mdat' && box.end > box.payload));
  let videoTracks = 0, audioTracks = 0;
  for (const track of children(required(top, 'moov')).filter(box => box.type === 'trak')) {
    const media = children(required(children(track), 'mdia'));
    const handler = required(media, 'hdlr');
    assert.ok(handler.end - handler.payload >= 12);
    const type = bytes.toString('ascii', handler.payload + 8, handler.payload + 12);
    if (type === 'soun') audioTracks++;
    if (type !== 'vide') continue;
    videoTracks++;
    const table = children(required(children(required(media, 'minf')), 'stbl'));
    const stsd = required(table, 'stsd');
    assert.ok(stsd.end - stsd.payload >= 8);
    const entries = mp4Boxes(bytes, stsd.payload + 8, stsd.end);
    assert.equal(entries.length, bytes.readUInt32BE(stsd.payload + 4));
    assert.ok(entries.length > 0);
    for (const entry of entries) {
      assert.equal(entry.type, 'avc1', 'actual H.264 video sample entry');
      assert.ok(entry.end - entry.payload >= 78);
      const config = required(mp4Boxes(bytes, entry.payload + 78, entry.end), 'avcC');
      assert.ok(config.end - config.payload >= 7);
      assert.equal(bytes[config.payload], 1);
      assert.ok((bytes[config.payload + 5] & 31) > 0, 'AVC SPS present');
    }
  }
  assert.equal(videoTracks, 1); assert.equal(audioTracks, 0);
  return { container: 'mp4', codec: 'avc1', avcConfiguration: true, videoTracks, audioTracks };
}
// Descend only through EBML metadata containers, never through encoded frames.
function ebmlElements(bytes, start = 0, end = bytes.length) {
  function vint(offset, id) {
    assert.ok(offset < end && bytes[offset] !== 0);
    let width = 1, marker = 0x80;
    while (!(bytes[offset] & marker)) { marker >>= 1; width++; }
    assert.ok(width <= (id ? 4 : 8) && offset + width <= end);
    let value = BigInt(id ? bytes[offset] : bytes[offset] & (marker - 1));
    for (let i = 1; i < width; i++) value = (value << 8n) | BigInt(bytes[offset + i]);
    return { width, value, unknown: !id && value === (1n << BigInt(7 * width)) - 1n };
  }
  const elements = [];
  while (start < end) {
    const id = vint(start, true), size = vint(start + id.width, false);
    const payload = start + id.width + size.width;
    assert.ok(size.unknown || size.value <= BigInt(end - payload));
    const stop = size.unknown ? end : payload + Number(size.value);
    elements.push({ id: Number(id.value), payload, end: stop });
    start = stop;
  }
  return elements;
}
function inspectWebm(bytes) {
  assert.equal(bytes.subarray(0, 4).toString('hex'), '1a45dfa3');
  const children = element => ebmlElements(bytes, element.payload, element.end);
  const required = (elements, id) => {
    const element = elements.find(item => item.id === id);
    assert.ok(element, 'required WebM metadata');
    return element;
  };
  const text = element => bytes.toString('utf8', element.payload, element.end);
  const top = ebmlElements(bytes);
  assert.equal(text(required(children(required(top, 0x1a45dfa3)), 0x4282)), 'webm');
  const segment = children(required(top, 0x18538067));
  assert.ok(segment.some(element => element.id === 0x1f43b675 && element.end > element.payload));
  let videoTracks = 0, audioTracks = 0, codec;
  for (const entry of children(required(segment, 0x1654ae6b)).filter(element => element.id === 0xae)) {
    const fields = children(entry), type = required(fields, 0x83);
    assert.ok(type.end - type.payload >= 1 && type.end - type.payload <= 4);
    const value = bytes.readUIntBE(type.payload, type.end - type.payload);
    if (value === 2) audioTracks++;
    if (value === 1) {
      videoTracks++;
      codec = text(required(fields, 0x86));
      assert.match(codec, /^V_(VP8|VP9|AV1)$/);
    }
  }
  assert.equal(videoTracks, 1); assert.equal(audioTracks, 0);
  return { container: 'webm', codec, videoTracks, audioTracks };
}

async function protectClipboardAndDialogs() {
  await desktop.evaluate(async ({ clipboard, ClipboardItem, BrowserWindow, dialog }) => {
    const state = { answer: { canceled: true }, dialogs: [], messageBoxes: 0, saved: null, restored: false };
    globalThis.__regionTest = state;
    state.main = BrowserWindow.getAllWindows().find(win => win.webContents.getURL().endsWith('/index.html'));
    if (!state.main) throw new Error('Main test window unavailable');
    state.materialize = async () => Promise.all((await clipboard.read()).map(async item => {
      // Electron 45 items are lazy. Resolve EVERY item/type before any UI action;
      // retain owned bytes, including raw OS formats, and the bookmark exception.
      const entries = await Promise.all(item.types.map(async type => {
        const value = await item.getType(type);
        return [type, type === 'electron application/bookmark'
          ? { bookmark: { title: value.title, url: value.url } }
          : { bytes: Buffer.from(await value.arrayBuffer()), mime: value.type }];
      }));
      return Object.fromEntries(entries);
    }));
    state.sameClipboard = async () => {
      const actual = await state.materialize();
      try {
        return actual.length === state.saved.length && actual.every((item, i) => {
          const expected = state.saved[i], types = Object.keys(item).sort();
          return JSON.stringify(types) === JSON.stringify(Object.keys(expected).sort()) && types.every(type => {
            const a = item[type], b = expected[type];
            return a.bookmark ? a.bookmark.title === b.bookmark?.title && a.bookmark.url === b.bookmark?.url
              : Boolean(b.bytes && a.bytes.equals(b.bytes));
          });
        });
      } finally {
        for (const item of actual) for (const value of Object.values(item)) value.bytes?.fill(0);
      }
    };
    state.restoreClipboard = async () => {
      if (state.saved === null) return false;
      if (state.saved.length) {
        const items = state.saved.map(item => new ClipboardItem(Object.fromEntries(Object.entries(item).map(([type, value]) =>
          [type, value.bookmark ? { ...value.bookmark } : new Blob([value.bytes], { type: value.mime })]))));
        await clipboard.write(items);
      } else await clipboard.clear();
      state.restored = await state.sameClipboard();
      if (!state.restored) throw new Error('Clipboard restoration verification failed');
      for (const item of state.saved) for (const value of Object.values(item)) value.bytes?.fill(0);
      state.saved = null;
      return true;
    };
    state.saved = await state.materialize();
    dialog.showSaveDialog = async (...args) => {
      const options = args[args.length - 1];
      state.dialogs.push({ extension: /\.[^.\\/]+$/.exec(options.defaultPath || '')?.[0], filters: (options.filters || []).flatMap(filter => filter.extensions) });
      return { ...state.answer };
    };
    dialog.showMessageBox = async () => { state.messageBoxes++; return { response: 0, checkboxChecked: false }; };
    // Only this test app's windows are affected. No display/system settings change.
    state.main.setAlwaysOnTop(true, 'screen-saver');
    state.main.show(); state.main.focus();
  });
}
async function clipboardUnchanged() {
  check(await desktop.evaluate(() => globalThis.__regionTest.sameClipboard()), 'all clipboard items and types remain unchanged');
}

async function createBackground() {
  await desktop.evaluate(async ({ BrowserWindow, screen }) => {
    const state = globalThis.__regionTest, bounds = screen.getPrimaryDisplay().bounds;
    const background = new BrowserWindow({
      ...bounds, show: false, frame: false, thickFrame: false, hasShadow: false,
      backgroundColor: '#e82020', resizable: false, movable: false, focusable: false,
      skipTaskbar: true, enableLargerThanScreen: true, autoHideMenuBar: true,
      webPreferences: { nodeIntegration: false, contextIsolation: true, sandbox: true, backgroundThrottling: false },
    });
    state.background = background;
    background.setMenu(null); background.setBounds(bounds);
    background.setAlwaysOnTop(true, 'floating'); background.setIgnoreMouseEvents(true);
    // Full-screen synthetic color blocks, like screenshot-check.cjs. Native-pixel
    // CSS coordinates avoid canvas-as-test-input and fractional-DPI resampling.
    const html = `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'"><style>
      html,body{margin:0;width:100%;height:100%;overflow:hidden;background:rgb(232,32,32)}
      div{position:absolute;pointer-events:none}#area{background:rgb(240,240,240)}
      #a{background:rgb(42,123,195)}#b{background:rgb(45,180,90)}#c{background:rgb(230,200,55)}
      </style></head><body><div id="area"><div id="a"></div><div id="b"></div><div id="c"></div><div id="d"></div></div><script>
      window.__swatches={ticks:0};
      window.__swatches.configure=({rect,screenWidth,screenHeight})=>{
        const ratio=devicePixelRatio;
        if(innerWidth*ratio<screenWidth-2||innerHeight*ratio<screenHeight-2)throw new Error('Synthetic background coverage');
        const place=(id,x,y,w,h)=>Object.assign(document.getElementById(id).style,{left:x/ratio+'px',top:y/ratio+'px',width:w/ratio+'px',height:h/ratio+'px'});
        place('area',rect.x,rect.y,rect.width,rect.height);
        const w=rect.width-24,h=rect.height-24,x=Math.floor(w/2),y=Math.floor(h/2);
        place('a',12,12,x,y);place('b',12+x,12,w-x,y);place('c',12,12+y,x,h-y);place('d',12+x,12+y,w-x,h-y);
        window.__swatches.configured=true;
      };
      setInterval(()=>{const s=window.__swatches;const n=(++s.ticks%2)?45:215;document.getElementById('d').style.background='rgb('+n+','+n+','+n+')';},450);
      </script></body></html>`;
    await background.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`);
    background.showInactive(); state.main.focus();
  });
}

async function installMediaObserver() {
  await page.evaluate(limit => {
    const media = navigator.mediaDevices, originalDisplay = media.getDisplayMedia, OriginalRecorder = window.MediaRecorder;
    const observer = { captures: [], recorders: [], expired: false, disposed: false };
    window.__regionMedia = observer;
    const stopAll = () => {
      for (const item of observer.recorders) {
        try { if (item.recorder.state !== 'inactive') item.recorder.stop(); } catch (_) { /* release both streams below */ }
        item.tracks.forEach(track => track.stop());
      }
      for (const item of observer.captures) { clearTimeout(item.timer); item.tracks?.forEach(track => track.stop()); }
    };
    media.getDisplayMedia = async function (...args) {
      const item = { audioRequested: args[0]?.audio, stream: null, tracks: [] };
      observer.captures.push(item);
      item.timer = setTimeout(() => {
        if (!item.stream || item.tracks.some(track => track.readyState === 'live') || observer.recorders.some(rec => rec.tracks.some(track => track.readyState === 'live'))) {
          observer.expired = true; observer.disposed = true; stopAll();
        }
      }, limit);
      const stream = await Reflect.apply(originalDisplay, this, args);
      item.stream = stream; item.tracks = stream.getTracks();
      item.audioTracks = stream.getAudioTracks().length; item.videoTracks = stream.getVideoTracks().length;
      const settings = stream.getVideoTracks()[0]?.getSettings() || {};
      item.settings = { width: settings.width, height: settings.height, displaySurface: settings.displaySurface };
      if (observer.disposed) { item.tracks.forEach(track => track.stop()); throw new Error('Test capture deadline ended'); }
      return stream;
    };
    window.MediaRecorder = new Proxy(OriginalRecorder, {
      construct(Target, args) {
        const recorder = Reflect.construct(Target, args), stream = args[0];
        const capture = observer.captures[observer.captures.length - 1];
        const track = stream.getVideoTracks()[0], settings = track?.getSettings() || {};
        const item = {
          recorder, stream, tracks: stream.getTracks(), starts: 0, stops: 0, errors: 0, chunks: 0, bytes: 0,
          startedAt: null, stoppedAt: null, requestedMime: args[1]?.mimeType, actualMime: recorder.mimeType,
          audioTracks: stream.getAudioTracks().length, videoTracks: stream.getVideoTracks().length,
          width: settings.width, height: settings.height,
          separateCropStream: stream !== capture?.stream,
          canvasTrack: track?.canvas instanceof HTMLCanvasElement,
          realDisplayVideo: [...document.querySelectorAll('video')].some(video => video.srcObject === capture?.stream),
        };
        observer.recorders.push(item);
        recorder.addEventListener('start', () => { item.starts++; item.startedAt = performance.now(); });
        recorder.addEventListener('stop', () => { item.stops++; item.stoppedAt = performance.now(); });
        recorder.addEventListener('error', () => { item.errors++; });
        recorder.addEventListener('dataavailable', event => { if (event.data.size) { item.chunks++; item.bytes += event.data.size; } });
        return recorder;
      },
    });
    observer.dispose = () => {
      observer.disposed = true; stopAll();
      media.getDisplayMedia = originalDisplay; window.MediaRecorder = OriginalRecorder;
    };
  }, captureLimitMs);
}
async function idle(selected = true) {
  await wait(() => {
    const view = document.querySelector('.tool-view:not([hidden])');
    return view?.querySelector('select[aria-label="录屏格式"]')?.disabled === false &&
      [...view.querySelectorAll('[role="status"]')].some(node => node.textContent === '就绪');
  });
  assert.equal(await startButton().isEnabled(), selected);
}
async function counters() {
  return page.evaluate(() => ({ captures: window.__regionMedia.captures.length, recorders: window.__regionMedia.recorders.length }));
}
async function saveDialog(canceled, filePath) {
  await desktop.evaluate((_, answer) => { globalThis.__regionTest.answer = answer; }, { canceled, filePath });
}
const dialogCount = () => desktop.evaluate(() => globalThis.__regionTest.dialogs.length);
async function noSession(format) {
  await saveDialog(true);
  const count = await dialogCount();
  const reply = await page.evaluate(value => window.devdesk.recordingStart({ format: value }), format);
  if (reply?.id) sessions.add(reply.id);
  try { check(reply?.canceled === true, 'no main-process session or save-dialog lock leaked'); }
  finally {
    if (reply?.id) { await page.evaluate(id => window.devdesk.recordingAbort({ id }), reply.id); sessions.delete(reply.id); }
  }
  assert.equal(await dialogCount(), count + 1);
}

async function openRegion() {
  const primary = await desktop.evaluate(({ screen }) => ({ ...screen.getPrimaryDisplay().bounds }));
  // Register before clicking so even simultaneous multi-monitor window events
  // cannot race enumeration. Match native bounds, not display names or pixels.
  const opened = desktop.waitForEvent('window', {
    timeout: 30000,
    predicate: async candidate => {
      const handle = await desktop.browserWindow(candidate);
      try {
        const bounds = await handle.evaluate(win => win.getBounds());
        return bounds.x === primary.x && bounds.y === primary.y;
      } finally { await handle.dispose(); }
    },
  });
  opened.catch(() => {}); // A failed click must not leave an unhandled event waiter.
  await current().getByRole('button', { name: /^(?:重新)?框选录屏区域$/ }).click();
  const overlay = await opened;
  await overlay.waitForSelector('body[data-mode="recording-region"][data-ready="true"]', { timeout: 30000 });
  await overlay.waitForFunction(() => document.visibilityState === 'visible', null, { polling: 50 });
  check(await desktop.evaluate(() => !globalThis.__regionTest.main.isVisible()), 'selection overlay hides main window');
  return overlay;
}
async function finishOverlay(action, overlay, selected) {
  // Successful IPC destroys its sender; context-loss rejection and Page.close
  // can arrive in either order. Arm the close waiter BEFORE issuing the action.
  // A rejected action cannot pass unless the overlay closes and the expected
  // UI/main state below also agrees (including the exact native rectangle).
  const closed = overlay.waitForEvent('close', { timeout: 10000 });
  closed.catch(() => {});
  await action().catch(() => {});
  await closed;
  await wait(() => ![...document.querySelectorAll('button')].some(node => node.textContent.includes('正在框选')));
  await idle(selected);
  const restored = await desktop.evaluate(({ BrowserWindow, globalShortcut }) => ({
    overlays: BrowserWindow.getAllWindows().filter(win => win.webContents.getURL().endsWith('/color-picker.html')).length,
    visible: globalThis.__regionTest.main.isVisible(), escape: globalShortcut.isRegistered('Escape'),
  }));
  assert.deepEqual(restored, { overlays: 0, visible: true, escape: false });
  await clipboardUnchanged();
}
async function selectRegion() {
  const overlay = await openRegion();
  const size = await overlay.evaluate(() => ({ screenWidth: document.querySelector('#screen').width, screenHeight: document.querySelector('#screen').height }));
  check(size.screenWidth >= 640 && size.screenHeight >= 480, 'primary screen fits safe synthetic test area');
  const rect = { x: Math.floor(size.screenWidth * 0.25), y: Math.floor(size.screenHeight * 0.25), width: 321, height: 241 };
  geometry = { ...size, rect };
  await desktop.evaluate(async (_, value) => {
    await globalThis.__regionTest.background.webContents.executeJavaScript(`window.__swatches.configure(${JSON.stringify(value)})`);
  }, geometry);
  // Authorized overlay preload IPC with normalized, exact native-pixel endpoints.
  // Reverse endpoints also exercise normalization; no forged main-process events.
  await finishOverlay(() => overlay.evaluate(({ rect: r, screenWidth: w, screenHeight: h }) => window.screenPicker.selectRegion({
    x1: (r.x + r.width) / w, y1: (r.y + r.height) / h, x2: r.x / w, y2: r.y / h,
  }), geometry), overlay, true);
  const expected = `已选 ${rect.width} × ${rect.height} px，位置 (${rect.x}, ${rect.y})`;
  check((await current().getByLabel('录屏区域信息', { exact: true }).textContent()).includes(expected), 'UI reflects main-returned native rectangle');
  assert.equal(await current().getByRole('group', { name: '屏幕与窗口来源', exact: true }).count(), 0);
}
async function cancelSelection(selected) {
  const before = await counters(), calls = await dialogCount();
  const label = await current().getByLabel('录屏区域信息', { exact: true }).textContent();
  const files = fs.readdirSync(recordingsDir);
  const overlay = await openRegion();
  await finishOverlay(() => overlay.keyboard.press('Escape'), overlay, selected);
  await page.keyboard.up('Escape');
  assert.equal(await current().getByLabel('录屏区域信息', { exact: true }).textContent(), label);
  assert.deepEqual(await counters(), before); assert.equal(await dialogCount(), calls);
  assert.deepEqual(fs.readdirSync(recordingsDir), files);
  result.checks.push(selected ? 'cancel re-selection preserves old native region, clipboard and no capture/file' : 'cancel first selection creates no region, capture or file');
}
async function cancelSave(format) {
  const before = await counters(), calls = await dialogCount();
  await saveDialog(true, path.join(recordingsDir, `canceled.${format}`));
  await startButton().click();
  await desktop.evaluate(async (_, expected) => {
    const deadline = Date.now() + 5000;
    while (globalThis.__regionTest.dialogs.length < expected) {
      if (Date.now() > deadline) throw new Error('Save dialog not requested');
      await new Promise(resolve => setTimeout(resolve, 20));
    }
  }, calls + 1);
  await idle();
  assert.deepEqual(await counters(), before);
  assert.deepEqual(fs.readdirSync(recordingsDir), []);
  await noSession(format); await clipboardUnchanged();
  result.checks.push(`${format}: canceled UI save requests no display stream and leaves no file/session`);
}

async function mainMinimized(expected) {
  await desktop.evaluate(async (_, value) => {
    const deadline = Date.now() + 5000, win = globalThis.__regionTest.main;
    while (win.isMinimized() !== value || (!value && !win.isVisible())) {
      if (Date.now() > deadline) throw new Error('Main window state timeout');
      await new Promise(resolve => setTimeout(resolve, 30));
    }
  }, expected);
}
async function samplePhase(index, name) {
  await mainMinimized(true);
  const ticks = () => desktop.evaluate(() => globalThis.__regionTest.background.webContents.executeJavaScript('window.__swatches.ticks'));
  const beforeTicks = await ticks();
  const start = await page.evaluate(i => (performance.now() - window.__regionMedia.recorders[i].startedAt) / 1000, index);
  // Explicit interval polling, not requestAnimationFrame (which can stop hidden).
  await wait(({ index, start, phaseMs }) => {
    const item = window.__regionMedia.recorders[index];
    return item?.recorder.state === 'recording' && performance.now() - item.startedAt >= start * 1000 + phaseMs;
  }, { index, start, phaseMs }, phaseMs + 5000);
  const end = await page.evaluate(i => (performance.now() - window.__regionMedia.recorders[i].startedAt) / 1000, index);
  check(await ticks() - beforeTicks >= 5, 'independent background timer advances while main is minimized');
  const live = await page.evaluate(({ index, rect }) => {
    const observer = window.__regionMedia, item = observer.recorders[index];
    const canvas = item.stream.getVideoTracks()[0]?.canvas;
    let exactBlackPadding = false, innerBoundaryWhite = false;
    if (canvas?.width === rect.width + 1 && canvas.height === rect.height + 1) {
      const context = canvas.getContext('2d');
      const right = context.getImageData(rect.width, 0, 1, rect.height + 1).data;
      const bottom = context.getImageData(0, rect.height, rect.width + 1, 1).data;
      exactBlackPadding = [right, bottom].every(bytes => bytes.every((value, offset) => offset % 4 === 3 ? value === 255 : value === 0));
      const borders = [
        context.getImageData(0, 4, 1, rect.height - 8).data,
        context.getImageData(rect.width - 1, 4, 1, rect.height - 8).data,
        context.getImageData(4, 0, rect.width - 8, 1).data,
        context.getImageData(4, rect.height - 1, rect.width - 8, 1).data,
      ];
      // Check the actual last selected pixel before H.264 subsampling can obscure
      // a one-pixel red guard leak. This supplements, never replaces, video decode.
      innerBoundaryWhite = borders.every(bytes => bytes.every((value, offset) => offset % 4 === 3 || value >= 185));
      [right, bottom, ...borders].forEach(bytes => bytes.fill(0));
    }
    return {
      sameRecorder: observer.recorders.length === index + 1 && item.starts === 1 && item.stops === 0,
      recording: item.recorder.state === 'recording',
      allLive: item.tracks.every(track => track.readyState === 'live') && observer.captures[index].tracks.every(track => track.readyState === 'live'),
      exactBlackPadding, innerBoundaryWhite,
    };
  }, { index, rect: geometry.rect });
  assert.deepEqual(live, { sameRecorder: true, recording: true, allLive: true, exactBlackPadding: true, innerBoundaryWhite: true });
  check(await desktop.evaluate(() => globalThis.__regionTest.main.isMinimized()), 'main stays minimized throughout measurement');
  return { name, start, end };
}

async function decodeFile(bytes, format, phases) {
  return page.evaluate(async ({ base64, format, rect, phases }) => {
    const data = Uint8Array.from(atob(base64), char => char.charCodeAt(0));
    const url = URL.createObjectURL(new Blob([data], { type: `video/${format}` }));
    const video = document.createElement('video'), canvas = document.createElement('canvas');
    video.muted = true; video.playsInline = true; video.preload = 'auto';
    video.setAttribute('aria-hidden', 'true');
    video.style.cssText = 'position:fixed;left:0;bottom:0;width:2px;height:2px;opacity:0;pointer-events:none';
    document.body.appendChild(video);
    let playbackTimer, frameCallback;
    function ensure(value, detail) { if (!value) throw new Error(`REGION_DECODE:${detail || 'unspecified'}`); }
    function event(name, action) {
      return new Promise((resolve, reject) => {
        const cleanup = () => { clearTimeout(timer); video.removeEventListener(name, success); video.removeEventListener('error', failure); };
        const success = () => { cleanup(); resolve(); };
        const failure = () => { cleanup(); reject(new Error('Native video decoder error')); };
        const timer = setTimeout(() => { cleanup(); reject(new Error('Native video decoder timeout')); }, 10000);
        video.addEventListener(name, success, { once: true }); video.addEventListener('error', failure, { once: true });
        try { action(); } catch (error) { cleanup(); reject(error); }
      });
    }
    try {
      await event('loadeddata', () => { video.src = url; video.load(); });
      const initialDurationFinite = Number.isFinite(video.duration);
      if (!initialDurationFinite) await event('seeked', () => { video.currentTime = 1e10; });
      const duration = video.duration;
      ensure(Number.isFinite(duration) && duration > 0, 'duration');
      ensure(video.videoWidth === rect.width + 1 && video.videoHeight === rect.height + 1, 'dimensions');
      canvas.width = video.videoWidth; canvas.height = video.videoHeight;
      const context = canvas.getContext('2d', { willReadFrequently: true });
      const summaries = [];
      for (const phase of phases) {
        ensure(phase.end - phase.start >= 2.8 && duration >= phase.end - 0.25, 'phase-duration');
        let previous, transitions = 0, samples = 0;
        const states = new Set();
        // Ignore UI/minimize animations and recorder startup offset at BOTH ends.
        // Decode many different timestamps; elapsed duration alone proves nothing.
        for (let time = phase.start + 0.65; time <= phase.end - 0.5; time += 0.18) {
          await event('seeked', () => { video.currentTime = time; });
          ensure(video.readyState >= 2 && Math.abs(video.currentTime - time) < 0.15, 'seek-position');
          context.drawImage(video, 0, 0);
          const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
          const at = (x, y) => {
            const offset = (y * canvas.width + x) * 4;
            return [pixels[offset], pixels[offset + 1], pixels[offset + 2]];
          };
          const near = (rgb, expected, tolerance = 38) => rgb.every((value, i) => Math.abs(value - expected[i]) <= tolerance);
          const w = rect.width, h = rect.height;
          const points = [
            [Math.floor(w * 0.25), Math.floor(h * 0.25), [42, 123, 195]],
            [Math.floor(w * 0.75), Math.floor(h * 0.25), [45, 180, 90]],
            [Math.floor(w * 0.25), Math.floor(h * 0.75), [230, 200, 55]],
          ];
          for (const [x, y, expected] of points) {
            for (const dx of [-3, 0, 3]) for (const dy of [-3, 0, 3]) ensure(near(at(x + dx, y + dy), expected), 'quadrant-color');
          }
          const dynamic = at(Math.floor(w * 0.75), Math.floor(h * 0.75));
          const tone = near(dynamic, [45, 45, 45]) ? 'dark' : near(dynamic, [215, 215, 215]) ? 'light' : null;
          ensure(tone !== null, 'dynamic-color'); states.add(tone);
          if (previous !== undefined && tone !== previous) transitions++;
          previous = tone;
          // A one-pixel erroneous outside sample can be desaturated by 4:2:0.
          // Scan for saturated guard leakage AND verify luminance of padded edges.
          for (let offset = 0; offset < pixels.length; offset += 4) {
            ensure(!(pixels[offset] > 155 && pixels[offset] > pixels[offset + 1] + 85 && pixels[offset] > pixels[offset + 2] + 85), 'outside-red-guard');
          }
          const luma = rgb => rgb[0] * 0.2126 + rgb[1] * 0.7152 + rgb[2] * 0.0722;
          let black = 0, bright = 0, edgeSamples = 0, paddingLuma = 0, innerLuma = 0;
          // Neutral 12px inner border isolates padding from chroma subsampling.
          // Allow encoder ringing, not a sampled red/white extra output pixel.
          for (let y = 4; y < h - 4; y += 5) {
            if (luma(at(w, y)) <= 70) black++;
            if (luma(at(w - 3, y)) >= 185) bright++;
            paddingLuma += luma(at(w, y)); innerLuma += luma(at(w - 3, y));
            edgeSamples++;
          }
          for (let x = 4; x < w - 4; x += 5) {
            if (luma(at(x, h)) <= 70) black++;
            if (luma(at(x, h - 3)) >= 185) bright++;
            paddingLuma += luma(at(x, h)); innerLuma += luma(at(x, h - 3));
            edgeSamples++;
          }
          ensure(black / edgeSamples >= 0.95 && bright / edgeSamples >= 0.95, `padding-${Math.round(100 * black / edgeSamples)}-${Math.round(100 * bright / edgeSamples)}-${Math.round(paddingLuma / edgeSamples)}-${Math.round(innerLuma / edgeSamples)}`);
          pixels.fill(0); samples++;
        }
        ensure(samples >= 8 && states.size === 2 && transitions >= 2, 'frame-transitions');
        summaries.push({ name: phase.name, sampledFrames: samples, distinctSyntheticStates: states.size, colorTransitions: transitions, quadrantsMatch: true, noRedGuard: true, decodedBlackPadding: true });
      }
      const seekTarget = Math.min(0.75, duration / 2);
      await event('seeked', () => { video.currentTime = seekTarget; });
      let presentedFrames = 0;
      ensure(typeof video.requestVideoFrameCallback === 'function');
      frameCallback = video.requestVideoFrameCallback(() => { presentedFrames++; });
      const progressed = new Promise((resolve, reject) => {
        const deadline = performance.now() + 10000;
        playbackTimer = setInterval(() => {
          if (video.error || performance.now() > deadline) { clearInterval(playbackTimer); reject(new Error('Decoded playback failed')); }
          else if (video.currentTime > seekTarget + 0.15 && presentedFrames > 0) { clearInterval(playbackTimer); resolve(); }
        }, 25);
      });
      await Promise.all([video.play(), progressed]);
      const audioTracks = video.audioTracks ? video.audioTracks.length : null;
      const audioDecodedBytes = Number(video.webkitAudioDecodedByteCount || 0);
      ensure((audioTracks === null || audioTracks === 0) && audioDecodedBytes === 0);
      return {
        width: video.videoWidth, height: video.videoHeight, duration, initialDurationFinite,
        loadeddata: true, seeked: true, playbackProgress: video.currentTime - seekTarget,
        presentedFrames, playbackAudioTracks: audioTracks, audioDecodedBytes, phases: summaries,
      };
    } finally {
      clearInterval(playbackTimer);
      if (frameCallback !== undefined) video.cancelVideoFrameCallback(frameCallback);
      video.pause(); video.removeAttribute('src'); video.load(); video.remove();
      URL.revokeObjectURL(url); data.fill(0); canvas.width = canvas.height = 0;
    }
  }, { base64: bytes.toString('base64'), format, rect: geometry.rect, phases }).catch(error => {
    const code = error.message.match(/REGION_DECODE:[a-z0-9-]+/);
    if (code) error.safeDetail = code[0];
    throw error;
  });
}

async function invalidateDisplay() {
  // Event simulation only: do NOT call display configuration/system-setting APIs.
  await desktop.evaluate(({ screen }) => { screen.emit('display-metrics-changed', {}, screen.getPrimaryDisplay(), ['bounds']); });
}
async function recordUi(format, invalidate = false) {
  const label = invalidate ? 'display-change' : format;
  const destination = path.join(recordingsDir, `region-${label}`), output = `${destination}.${format}`;
  const index = (await counters()).recorders, calls = await dialogCount();
  const phases = [];
  let bytes;
  await saveDialog(false, destination);
  stage = `${label}: real region capture startup`;
  try {
    await startButton().click();
    await current().getByRole('button', { name: '停止并保存', exact: true }).waitFor();
    await wait(i => window.__regionMedia.recorders[i]?.starts === 1, index);
    assert.equal(await current().getByLabel('录屏格式', { exact: true }).isDisabled(), true);
    assert.equal(await current().getByLabel('录制范围', { exact: true }).isDisabled(), true);
    stage = `${label}: minimized live frames`;
    await current().getByRole('button', { name: '最小化窗口', exact: true }).click();
    phases.push(await samplePhase(index, 'minimized-capture-tool'));
    if (!invalidate) {
      await page.evaluate(() => window.devdesk.restore());
      await mainMinimized(false);
      await nav('时间转换');
      check(await page.locator('select[aria-label="录制范围"]').evaluate(node => Boolean(node.closest('.tool-view')?.hidden)), 'capture tool really hidden after navigation');
      await page.evaluate(() => window.devdesk.minimize());
      stage = `${label}: other-tool minimized live frames`;
      phases.push(await samplePhase(index, 'minimized-other-tool'));
      await page.evaluate(() => window.devdesk.restore());
      await mainMinimized(false);
      await nav('截图与录屏');
      await current().getByRole('button', { name: '停止并保存', exact: true }).click();
    } else {
      stage = 'display-change: automatic stop and invalidation';
      await invalidateDisplay();
    }
    await idle(!invalidate);
    await wait(expected => document.querySelector('.tool-view:not([hidden])')?.textContent.includes(`最近文件：${expected}`), output);
    await mainMinimized(false);
    if (invalidate) {
      check((await current().getByRole('alert').textContent()).includes('显示器布局已变化'), 'layout event visibly stops recording');
      check(!(await current().getByLabel('录屏区域信息', { exact: true }).textContent()).includes('已选 '), 'layout event clears selected region');
    } else assert.equal(await current().getByRole('alert').count(), 0);
    const observed = await page.evaluate(i => {
      const observer = window.__regionMedia, rec = observer.recorders[i], capture = observer.captures[i];
      clearTimeout(capture.timer);
      return {
        recorderCount: observer.recorders.length, captureCount: observer.captures.length, expired: observer.expired,
        starts: rec.starts, stops: rec.stops, errors: rec.errors, bytes: rec.bytes, chunks: rec.chunks,
        elapsedMs: rec.stoppedAt - rec.startedAt, inactive: rec.recorder.state === 'inactive',
        requestedMime: rec.requestedMime, actualMime: rec.actualMime, audioRequested: capture.audioRequested,
        sourceAudioTracks: capture.audioTracks, sourceVideoTracks: capture.videoTracks,
        outputAudioTracks: rec.audioTracks, outputVideoTracks: rec.videoTracks,
        sourceSettings: capture.settings, width: rec.width, height: rec.height,
        sourceTracksEnded: capture.tracks.every(track => track.readyState === 'ended'),
        cropTracksEnded: rec.tracks.every(track => track.readyState === 'ended'),
        separateCropStream: rec.separateCropStream, canvasTrack: rec.canvasTrack, realDisplayVideo: rec.realDisplayVideo,
      };
    }, index);
    check(observed.captureCount === index + 1 && observed.recorderCount === index + 1, 'one real display stream and recorder per session');
    check(!observed.expired && observed.starts === 1 && observed.stops === 1 && observed.errors === 0 && observed.inactive, 'native recorder completes normally before safety deadline');
    check(observed.sourceTracksEnded && observed.cropTracksEnded, 'source and cropped output tracks both ended');
    check(observed.separateCropStream && observed.canvasTrack && observed.realDisplayVideo, 'real screen video feeds product canvas crop stream');
    assert.equal(observed.audioRequested, false);
    assert.equal(observed.sourceAudioTracks, 0); assert.equal(observed.outputAudioTracks, 0);
    assert.equal(observed.sourceVideoTracks, 1); assert.equal(observed.outputVideoTracks, 1);
    assert.equal(observed.sourceSettings.width, geometry.screenWidth); assert.equal(observed.sourceSettings.height, geometry.screenHeight);
    if (observed.sourceSettings.displaySurface) assert.equal(observed.sourceSettings.displaySurface, 'monitor');
    assert.equal(observed.width, geometry.rect.width + 1); assert.equal(observed.height, geometry.rect.height + 1);
    check(observed.elapsedMs >= phaseMs && observed.elapsedMs < captureLimitMs, 'bounded actual capture duration');
    if (format === 'mp4') {
      assert.equal(observed.requestedMime, 'video/mp4;codecs=avc1');
      assert.match(observed.actualMime, /^video\/mp4;codecs="?avc1(?:[.;,"\s]|$)/i);
    } else assert.match(observed.actualMime, /^video\/webm(?:;|$)/i);
    const dialogs = await desktop.evaluate((_, count) => globalThis.__regionTest.dialogs.slice(count), calls);
    assert.deepEqual(dialogs, [{ extension: `.${format}`, filters: [format] }]);
    assert.deepEqual(fs.readdirSync(recordingsDir), [path.basename(output)]);
    bytes = fs.readFileSync(output);
    check(bytes.length > 1000 && bytes.length === observed.bytes, 'all native media chunks including final chunk saved');
    stage = `${label}: container and codec metadata`;
    const container = format === 'mp4' ? inspectMp4(bytes) : inspectWebm(bytes);
    stage = `${label}: decode crop colors padding motion seek and playback`;
    const decoded = await decodeFile(bytes, format, phases);
    await noSession(format); await clipboardUnchanged();
    result.recordings.push({
      format, stopMode: invalidate ? 'display-metrics-changed' : 'UI stop', bytes: bytes.length,
      ...container, ...decoded, selectedWidth: geometry.rect.width, selectedHeight: geometry.rect.height,
      nativeMime: observed.actualMime, elapsedMs: observed.elapsedMs, chunks: observed.chunks,
      sourceTracksEnded: true, cropTracksEnded: true, rawPaddingExactlyBlack: true, rawInnerBoundaryWhite: true,
    });
  } finally {
    bytes?.fill(0);
    // On error, outer cleanup stops streams/closes owned handles before retrying.
    try { fs.rmSync(output, { force: true }); } catch (_) { /* retry after process exit */ }
  }
}

async function run() {
  check(process.platform === 'win32', 'Windows native region-selection environment required');
  temporary = fs.mkdtempSync(path.join(os.tmpdir(), 'devdesk-region-recording-'));
  const profile = path.join(temporary, 'profile');
  recordingsDir = path.join(temporary, 'recordings');
  fs.mkdirSync(profile); fs.mkdirSync(recordingsDir);
  const args = process.env.DEVDESK_EXECUTABLE ? [] : [root];
  if (process.env.DEVDESK_TEST_SCALE) {
    const scale = Number(process.env.DEVDESK_TEST_SCALE);
    check(Number.isFinite(scale) && scale > 0, 'positive optional test scale');
    args.push(`--force-device-scale-factor=${scale}`);
  }
  stage = 'launch isolated application';
  desktop = await electron.launch({ executablePath: process.env.DEVDESK_EXECUTABLE || require('electron'), args, timeout: 30000, env: { ...process.env, ELECTRON_RUN_AS_NODE: undefined, DEVDESK_TEST_DATA: profile } });
  desktopProcess = desktop.process();
  page = await desktop.firstWindow(); page.setDefaultTimeout(15000);
  page.on('pageerror', () => { result.rendererErrorCount++; });
  await page.waitForSelector('.app-shell');
  check(path.resolve((await page.evaluate(() => window.devdesk.info())).dataDir) === path.resolve(profile), 'isolated application data');
  check(path.resolve(await desktop.evaluate(({ app }) => app.getPath('userData'))) === path.join(profile, 'runtime'), 'isolated Chromium profile');
  stage = 'materialize all clipboard items and install safe dialogs';
  await protectClipboardAndDialogs();
  clipboardProtected = true;
  stage = 'synthetic full-screen background';
  await createBackground(); await installMediaObserver();
  await nav('截图与录屏');
  assert.equal(await current().getByLabel('录屏格式', { exact: true }).inputValue(), 'mp4');
  await current().getByLabel('录制范围', { exact: true }).selectOption('region');
  assert.equal(await startButton().isDisabled(), true);
  stage = 'cancel initial region selection';
  await cancelSelection(false);
  stage = 'select odd native rectangle without reading source list';
  await selectRegion();
  result.selectedRegion = { ...geometry.rect };
  result.checks.push('real authorized overlay selects odd native rectangle; region recording needs no source-list read');
  stage = 'cancel replacement selection';
  await cancelSelection(true);
  for (const format of ['mp4', 'webm']) {
    await current().getByLabel('录屏格式', { exact: true }).selectOption(format);
    stage = `${format}: save dialog cancellation`;
    await cancelSave(format);
    await recordUi(format);
  }
  stage = 'idle display-layout invalidation';
  const before = await counters(), calls = await dialogCount();
  await invalidateDisplay(); await idle(false);
  check(!(await current().getByLabel('录屏区域信息', { exact: true }).textContent()).includes('已选 '), 'idle display event invalidates old region');
  assert.deepEqual(await counters(), before); assert.equal(await dialogCount(), calls);
  stage = 'reselect after display event';
  await selectRegion();
  await current().getByLabel('录屏格式', { exact: true }).selectOption('mp4');
  await recordUi('mp4', true);
  stage = 'recovery after automatic stop';
  await selectRegion(); await cancelSave('mp4');
  assert.deepEqual(fs.readdirSync(recordingsDir), []);
  assert.equal(await desktop.evaluate(() => globalThis.__regionTest.messageBoxes), 0);
  assert.equal(result.rendererErrorCount, 0);
  await clipboardUnchanged();
  result.checks.push('idle and active display events invalidate selection without changing system configuration; automatic stop releases both streams and allows re-selection');
  stage = 'complete';
}

async function cleanup() {
  const failures = [];
  let mediaTracksEnded = null;
  if (page && !page.isClosed()) {
    await within(page.evaluate(() => window.devdesk.cancelScreenColor()), 4000).catch(() => failures.push('overlay cancellation'));
    await within(page.evaluate(() => {
      const observer = window.__regionMedia;
      if (!observer) return null;
      observer.dispose();
      return [...observer.captures, ...observer.recorders].every(item => item.tracks.every(track => track.readyState === 'ended'));
    }), 4000).then(ended => { mediaTracksEnded = ended; }).catch(() => failures.push('capture disposal'));
    if (mediaTracksEnded === false) failures.push('media tracks still live');
    // Product onstop finalizes its write queue and closes the real main-process fd.
    await within(wait(() => !document.querySelector('select[aria-label="录屏格式"]')?.disabled, null, 6000), 7000).catch(() => failures.push('recording finalizer'));
    for (const id of sessions) {
      await within(page.evaluate(value => window.devdesk.recordingAbort({ id: value }), id), 3000).catch(() => failures.push('IPC session cleanup'));
    }
  }
  let clipboardRestored = false, clipboardSaved = clipboardProtected;
  if (desktop && desktopProcess?.exitCode === null && desktopProcess?.signalCode === null) {
    // Restoration MUST precede window/process exit; never serialize a backup.
    await within(desktop.evaluate(async () => {
      const state = globalThis.__regionTest;
      if (!state) return { saved: false, restored: false };
      const saved = state.saved !== null;
      const restored = saved ? await state.restoreClipboard() : state.restored;
      return { saved, restored };
    }), 10000).then(value => { clipboardSaved = value.saved; clipboardRestored = value.restored; }).catch(() => failures.push('clipboard restoration'));
    await within(desktop.evaluate(() => {
      const state = globalThis.__regionTest;
      if (state?.background && !state.background.isDestroyed()) state.background.destroy();
      // Keep unplanned dialogs canceled until this owned application exits.
    }), 4000).catch(() => failures.push('synthetic window cleanup'));
    await within(desktop.close(), 7000).catch(() => {});
  }
  if (desktopProcess && desktopProcess.exitCode === null && desktopProcess.signalCode === null) {
    try {
      // Never taskkill by image name or target an existing/user application. This
      // is exclusively the process tree returned by this test's Electron launch.
      if (process.platform === 'win32') {
        await within(new Promise((resolve, reject) => {
          const killer = spawn('taskkill', ['/PID', String(desktopProcess.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true, timeout: 9000, killSignal: 'SIGKILL' });
          killer.once('error', reject);
          killer.once('exit', code => code === 0 || desktopProcess.exitCode !== null ? resolve() : reject(new Error('Owned process termination failed')));
        }), 10000);
      } else desktopProcess.kill('SIGKILL');
      await within(new Promise(resolve => {
        if (desktopProcess.exitCode !== null || desktopProcess.signalCode !== null) resolve();
        else desktopProcess.once('exit', resolve);
      }), 5000);
    } catch (_) { failures.push('owned process termination'); }
  }
  const processExited = !desktopProcess || desktopProcess.exitCode !== null || desktopProcess.signalCode !== null;
  if (!processExited) failures.push('owned process still running');
  if ((clipboardSaved || clipboardProtected) && !clipboardRestored) failures.push('clipboard not verified restored');
  if (temporary) {
    try { fs.rmSync(temporary, { recursive: true, force: true, maxRetries: 8, retryDelay: 250 }); }
    catch (_) { failures.push('temporary files removal'); }
  }
  result.cleanup = { clipboardSaved, clipboardRestored, mediaTracksEnded, processExited, temporaryRemoved: !temporary || !fs.existsSync(temporary), failures };
  return failures;
}

(async () => {
  let failed = false;
  try { await run(); }
  catch (error) {
    failed = true; result.failedStage = stage;
    // No exception stack/message, paths, DOM, source names, clipboard types/bytes,
    // screenshots, media URLs, pixel arrays, traces or Playwright diagnostics.
    result.failure = error.safeDetail || 'Assertion or runtime operation failed at the named test stage';
  } finally {
    const failures = await cleanup().catch(() => ['cleanup operation failed']);
    result.success = !failed && failures.length === 0;
    if (failures.length && !result.failedStage) result.failedStage = 'cleanup';
    if (failures.length && !result.cleanup) result.cleanup = { failures };
    result.checkedAt = new Date().toISOString();
    fs.mkdirSync(path.dirname(resultPath), { recursive: true });
    fs.writeFileSync(resultPath, JSON.stringify(result, null, 2));
  }
  if (!result.success) {
    console.error(`FAIL: region recording check; stage=${result.failedStage}; see metadata result.`);
    process.exitCode = 1;
  } else console.log('PASS: real fixed-region MP4/H.264 and WebM, decoded crop/padding/motion, cancellation and layout invalidation; clipboard restored and temporary media deleted.');
})().catch(() => { console.error('FAIL: region recording check finalization; no diagnostic payload retained.'); process.exitCode = 1; });
