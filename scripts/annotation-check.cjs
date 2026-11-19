'use strict';

// Run serially: node scripts/annotation-check.cjs (uses the existing build).
// Optional: DEVDESK_EXECUTABLE=<win-unpacked executable>. Never builds or records
// the desktop. Do not use the clipboard concurrently. Original ClipboardItems
// stay in Electron memory only; only synthetic PNGs ever leave that memory.
// Persistent outputs: tests/artifacts/annotation-{updated.png,result.json}.
const { _electron: electron } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { deflateSync } = require('node:zlib');
const { webcrypto } = require('node:crypto');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const { setTimeout: delay } = require('node:timers/promises');

const root = path.resolve(__dirname, '..');
const artifacts = path.join(root, 'tests', 'artifacts');
const timeout = 15000;
const started = Date.now();
// Reserve 40 seconds of the 120-second budget for restoration and PID cleanup.
const testDeadline = started + 80000;
const execFileAsync = promisify(execFile);
const width = 1800, height = 600;
let desktop, desktopProcess, profile, exportDir, clipboardSaved = false;
let stage = 'setup';
const result = {
  checks: [],
  metadata: {
    success: false, checkedAt: new Date(started).toISOString(),
    packaged: Boolean(process.env.DEVDESK_EXECUTABLE), syntheticOnly: true,
    timeoutMs: timeout, maxDurationMs: 120000, width, height,
    screenshot: null, exports: 0, failures: []
  },
  cleanup: {
    clipboardRestored: null, applicationExited: null,
    forcedTermination: false, temporaryDirectoryRemoved: null
  }
};

function failure(where, error) {
  // No stacks, ClipboardItem types/data, renderer dumps, or host paths in reports.
  // Snapshot/restore errors can originate in a user's clipboard provider.
  const privateClipboard = ['snapshot-clipboard', 'restore-clipboard'].includes(where);
  const name = /^[A-Za-z]+Error$/.test(error?.name || '') ? error.name : 'Error';
  let message = privateClipboard ? `Clipboard operation failed (${name})` : String(error?.message || 'Unknown error');
  message = message.split(/[\r\n]/, 1)[0]
    .replace(/data:[^\s]+/gi, '[image data]')
    .replace(/(?:[A-Za-z]:[\\/]|\\\\)[^\r\n"'<>]+/g, '[path]')
    .replace(/\/(?:Users|home|tmp|var|mnt)\/[^\r\n"'<>]+/g, '[path]')
    .slice(0, 400);
  result.metadata.failures.push({ stage: where, error: { name, message } });
  console.error(`[annotation-check] ${where}: ${message}`);
}

async function within(promise, milliseconds, label) {
  let timer;
  try {
    return await Promise.race([
      promise,
      new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(label)), milliseconds); })
    ]);
  } finally { clearTimeout(timer); }
}

async function op(task) {
  const remaining = testDeadline - Date.now();
  if (remaining <= 0) throw new Error('Test budget exhausted; reserving time for cleanup');
  return within(task(), Math.min(timeout, remaining), `Operation timed out at ${stage}`);
}
const mainEval = (fn, arg) => op(() => desktop.evaluate(fn, arg));

async function eventually(predicate, message) {
  const end = Math.min(testDeadline, Date.now() + timeout);
  do {
    if (await predicate()) return;
    if (Date.now() >= end) break;
    // Poll only our synthetic pixels/file, never an external process.
    await op(() => delay(40));
  } while (Date.now() < end);
  throw new Error(message);
}
const equalPixels = (a, b) => a.width === b.width && a.height === b.height && a.hash === b.hash;
const check = (name, metadata = {}) => result.checks.push({ name, ...metadata });

// Tiny self-contained PNG encoder: no external assets, screen capture, image
// packages, or fixture files. Hash raw RGBA, not encoder-dependent PNG bytes.
async function fixture(w, h, variant) {
  const rgba = Buffer.alloc(w * h * 4);
  const scanlines = Buffer.alloc(h * (w * 4 + 1));
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      rgba[i] = (variant ? 214 : 230) + (x % 64 < 32 ? 8 : 0);
      rgba[i + 1] = (variant ? 227 : 235) + (y % 64 < 32 ? 8 : 0);
      rgba[i + 2] = variant ? 218 : 246;
      rgba[i + 3] = 255;
    }
    rgba.copy(scanlines, y * (w * 4 + 1) + 1, y * w * 4, (y + 1) * w * 4);
  }
  function chunk(type, data) {
    const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
    let crc = 0xffffffff;
    for (const byte of body) {
      crc ^= byte;
      for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
    }
    const size = Buffer.alloc(4), checksum = Buffer.alloc(4);
    size.writeUInt32BE(data.length);
    checksum.writeUInt32BE((crc ^ 0xffffffff) >>> 0);
    return Buffer.concat([size, body, checksum]);
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(w, 0); header.writeUInt32BE(h, 4);
  header[8] = 8; header[9] = 6; // 8-bit RGBA, no interlacing or color profile.
  const png = Buffer.concat([
    Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', header),
    chunk('IDAT', deflateSync(scanlines)), chunk('IEND', Buffer.alloc(0))
  ]);
  return {
    png: png.toString('base64'), width: w, height: h,
    hash: Buffer.from(await webcrypto.subtle.digest('SHA-256', rgba)).toString('hex')
  };
}

function hasExited(child) { return child.exitCode !== null || child.signalCode !== null; }
function waitForExit(child, milliseconds) {
  if (hasExited(child)) return Promise.resolve(true);
  return new Promise(resolve => {
    const finish = exited => { clearTimeout(timer); child.removeListener('exit', onExit); resolve(exited); };
    const onExit = () => finish(true);
    const timer = setTimeout(() => finish(hasExited(child)), milliseconds);
    child.once('exit', onExit);
    if (hasExited(child)) finish(true);
  });
}

async function cleanup() {
  if (desktop && clipboardSaved) {
    try {
      await within(desktop.evaluate(async ({ clipboard, ipcMain }) => {
        // Stop new UI writes before restoration, including a timed-out click.
        ipcMain.removeHandler('clipboard:image');
        const state = globalThis.__annotationCheck;
        state.closing = true;
        // Drain writes already inside the real async API before restoring. Late
        // UI events cannot overwrite the restored clipboard after a timeout.
        await Promise.allSettled([...state.pendingWrites]);
        const saved = globalThis.__annotationCheckClipboard;
        if (!Array.isArray(saved)) throw new Error('Clipboard snapshot unavailable');
        if (saved.length) await state.realClipboardWrite(saved);
        else await clipboard.clear();
        delete globalThis.__annotationCheckClipboard;
      }), timeout, 'Clipboard restoration timed out');
      result.cleanup.clipboardRestored = true;
    } catch (error) {
      result.cleanup.clipboardRestored = false;
      failure('restore-clipboard', error);
    }
  }
  if (desktopProcess) {
    if (!hasExited(desktopProcess)) {
      // Bypass the product's close-confirmation handshake. Never desktop.close().
      await within(desktop.evaluate(({ app }) => app.exit(0)), 3000, 'app.exit timed out').catch(() => {});
      if (!await waitForExit(desktopProcess, 2000)) {
        result.cleanup.forcedTermination = true;
        try {
          assert.ok(Number.isInteger(desktopProcess.pid) && desktopProcess.pid > 0, 'Own launch PID required');
          if (process.platform === 'win32') {
            await execFileAsync('taskkill.exe', ['/PID', String(desktopProcess.pid), '/T', '/F'], {
              windowsHide: true, timeout: 5000
            });
          } else desktopProcess.kill('SIGKILL');
        } catch (error) {
          if (!hasExited(desktopProcess)) failure('terminate-own-process', error);
        }
      }
    }
    result.cleanup.applicationExited = await waitForExit(desktopProcess, 3000);
    if (!result.cleanup.applicationExited) failure('wait-for-own-process-exit', new Error('Own Electron process still running'));
  }
  if (profile) {
    try {
      // Only this mkdtemp-owned directory; never existing profiles or artifacts.
      await within(fs.promises.rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 150 }),
        5000, 'Temporary directory removal timed out');
      result.cleanup.temporaryDirectoryRemoved = true;
    } catch (error) {
      result.cleanup.temporaryDirectoryRemoved = false;
      failure('remove-temporary-directory', error);
    }
  }
}

async function run() {
  profile = fs.mkdtempSync(path.join(os.tmpdir(), 'devdesk-annotation-check-'));
  exportDir = path.join(profile, 'exports');
  fs.mkdirSync(exportDir);
  fs.mkdirSync(artifacts, { recursive: true });
  const frames = [await fixture(width, height, 0), await fixture(width, height, 1)];
  const sentinel = await fixture(3, 2, 1);
  const env = { ...process.env, DEVDESK_TEST_DATA: profile };
  delete env.ELECTRON_RUN_AS_NODE;
  stage = 'launch';
  // Launch itself owns/cleans a process if its connection fails before returning.
  desktop = await electron.launch({
    executablePath: process.env.DEVDESK_EXECUTABLE || require('electron'),
    args: process.env.DEVDESK_EXECUTABLE ? [] : [root], cwd: root, env, timeout
  });
  desktopProcess = desktop.process();
  stage = 'isolated-profile';
  assert.equal(path.resolve(await mainEval(({ app }) => app.getPath('userData'))),
    path.join(profile, 'runtime'), 'Must use the isolated DEVDESK_TEST_DATA profile');

  stage = 'mock-synthetic-sources';
  await mainEval(({ desktopCapturer, nativeImage, dialog, session, clipboard }, data) => {
    const images = data.frames.map(base64 => nativeImage.createFromBuffer(Buffer.from(base64, 'base64')));
    if (images.some(image => image.isEmpty())) throw new Error('Synthetic PNG could not be decoded');
    const state = globalThis.__annotationCheck = {
      images, frame: 0, sourceReads: 0, exports: 0, nextExport: null,
      sentinel: Buffer.from(data.sentinel, 'base64'), closing: false,
      pendingWrites: new Set(), realClipboardWrite: clipboard.write.bind(clipboard)
    };
    // Pass-through lifecycle guard, NOT a clipboard mock: every write goes to
    // Electron's real OS clipboard. Keep only in-flight promises for cleanup.
    clipboard.write = (...args) => {
      if (state.closing) return Promise.reject(new Error('Annotation check is shutting down'));
      const pending = Promise.resolve().then(() => state.realClipboardWrite(...args));
      state.pendingWrites.add(pending);
      return pending.finally(() => state.pendingWrites.delete(pending));
    };
    // Keep production capture:sources, capture:select and capture:screenshot
    // handlers intact. This replacement NEVER calls the original capturer.
    desktopCapturer.getSources = async () => {
      state.sourceReads++;
      return [{ id: 'screen:devdesk-annotation-synthetic:0', name: '合成标记测试图',
        display_id: 'devdesk-annotation-synthetic', thumbnail: images[state.frame], appIcon: nativeImage.createEmpty() }];
    };
    // Fail closed if the test ever accidentally requests a recording stream.
    session.defaultSession.setDisplayMediaRequestHandler((_request, callback) => callback({}));
    dialog.showSaveDialog = async (_window, options) => {
      if (!state.nextExport || !/^截图-\d+\.png$/.test(options.defaultPath.split(/[\\/]/).at(-1)) ||
          JSON.stringify(options.filters) !== JSON.stringify([{ name: 'PNG 图片', extensions: ['png'] }])) {
        throw new Error('Unexpected synthetic export dialog');
      }
      const filePath = state.nextExport;
      state.nextExport = null;
      state.exports++;
      return { canceled: false, filePath };
    };
    state.pngInfo = async png => {
      if (png.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a') throw new Error('Expected a real PNG');
      const image = nativeImage.createFromBuffer(png);
      if (image.isEmpty()) throw new Error('PNG decode failed');
      const size = image.getSize();
      if (size.width * size.height > data.maxPixels) throw new Error('Unexpected PNG dimensions');
      // Windows NativeImage returns BGRA. Opaque fixtures avoid premultiplication
      // ambiguity; compare canonical RGBA to canvas.getImageData, not PNG encoding.
      const bgra = image.toBitmap(), rgba = Buffer.alloc(bgra.length);
      if (bgra.length !== size.width * size.height * 4) throw new Error('Unexpected bitmap stride');
      for (let i = 0; i < bgra.length; i += 4) {
        rgba[i] = bgra[i + 2]; rgba[i + 1] = bgra[i + 1]; rgba[i + 2] = bgra[i]; rgba[i + 3] = bgra[i + 3];
        if (rgba[i + 3] !== 255) throw new Error('Synthetic output must remain opaque');
      }
      return { ...size, hash: Buffer.from(await crypto.subtle.digest('SHA-256', rgba)).toString('hex') };
    };
  }, { frames: frames.map(frame => frame.png), sentinel: sentinel.png, maxPixels: width * height });

  stage = 'snapshot-clipboard';
  await mainEval(async ({ clipboard, ClipboardItem }) => {
    // Electron 45: materialize EVERY getType before any synthetic write. Never
    // serialize the original items or reduce them to text/image representations.
    globalThis.__annotationCheckClipboard = await Promise.all((await clipboard.read()).map(async item =>
      new ClipboardItem(Object.fromEntries(await Promise.all(item.types.map(async type =>
        [type, await item.getType(type)]
      ))))
    ));
  });
  clipboardSaved = true;
  const seedClipboard = () => mainEval(async ({ clipboard, ClipboardItem }) => {
    await clipboard.write([new ClipboardItem({
      'image/png': new Blob([globalThis.__annotationCheck.sentinel], { type: 'image/png' })
    })]);
  });
  // From here on all clipboard reads are synthetic, even if a UI copy fails.
  await seedClipboard();
  const clipboardInfo = () => mainEval(async ({ clipboard }) => {
    const item = (await clipboard.read()).find(value => value.types.includes('image/png'));
    if (!item) throw new Error('Clipboard has no PNG image');
    return globalThis.__annotationCheck.pngInfo(Buffer.from(await (await item.getType('image/png')).arrayBuffer()));
  });
  assert.ok(equalPixels(await clipboardInfo(), sentinel), 'NativeImage RGBA normalization matches the synthetic fixture');
  check('isolated profile; all ClipboardItem types materialized; synthetic-only source and clipboard seed');

  stage = 'open-capture-ui';
  const page = await op(() => desktop.firstWindow({ timeout }));
  page.setDefaultTimeout(timeout);
  page.setDefaultNavigationTimeout(timeout);
  await op(() => page.setViewportSize({ width: 1440, height: 1200 }));
  let pageErrors = 0;
  page.on('pageerror', () => { pageErrors++; });
  await op(() => page.locator('.app-shell').waitFor());
  await op(() => page.locator('.nav-item').filter({ hasText: '截图与录屏' }).click());
  const view = page.locator('.tool-view:not([hidden])');
  const editor = view.locator('.screenshot-editor');
  const canvas = editor.locator('canvas[aria-label^="截图画布"]');
  const tools = editor.getByRole('group', { name: '截图标记工具', exact: true });
  const button = name => editor.getByRole('button', { name, exact: true });
  const click = name => op(() => button(name).click());
  const canvasEval = (fn, arg) => op(() => canvas.evaluate(fn, arg));
  async function choose(name) {
    await op(() => tools.getByRole('button', { name, exact: true }).click());
    assert.equal(await op(() => tools.getByRole('button', { name, exact: true }).getAttribute('aria-pressed')), 'true');
  }
  async function settings(color, lineWidth, fontSize) {
    // Change the real color input through DOM input/change events; don't open an
    // OS color dialog and don't touch React state or production rendering helpers.
    await op(() => editor.getByLabel('标记颜色', { exact: true }).evaluate((node, value) => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(node, value);
      node.dispatchEvent(new Event('input', { bubbles: true }));
      node.dispatchEvent(new Event('change', { bubbles: true }));
    }, color));
    await op(() => editor.getByLabel('标记线宽', { exact: true }).selectOption(String(lineWidth)));
    await op(() => editor.getByLabel('标记字号', { exact: true }).selectOption(String(fontSize)));
  }
  async function count(expected) {
    await op(() => page.waitForFunction(n => {
      const node = document.querySelector('.tool-view:not([hidden]) .screenshot-editor .pane-header');
      return node?.textContent.includes(`标记 ${n} /`);
    }, expected));
  }
  const idle = () => op(() => page.waitForFunction(() =>
    document.querySelector('.tool-view:not([hidden]) .screenshot-editor canvas')?.getAttribute('aria-busy') === 'false'));

  // Pixel snapshots/reference rasters live only in the synthetic renderer. The
  // independent oracle uses native Canvas APIs, never product annotation code.
  await op(() => page.evaluate(() => {
    const state = globalThis.__annotationPixels = { saved: new Map() };
    state.info = async pixels => ({
      width: pixels.width, height: pixels.height,
      hash: Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', pixels.data)),
        byte => byte.toString(16).padStart(2, '0')).join('')
    });
  }));
  async function snapshot(name) {
    return canvasEval(async (node, key) => {
      // React layout effects complete before the next animation frame.
      await new Promise(resolve => requestAnimationFrame(resolve));
      const pixels = node.getContext('2d').getImageData(0, 0, node.width, node.height);
      if (key) globalThis.__annotationPixels.saved.set(key, pixels);
      return globalThis.__annotationPixels.info(pixels);
    }, name || null);
  }
  async function expectPixels(expected) {
    await eventually(async () => equalPixels(await snapshot(), expected), 'Canvas RGBA pixels do not match the expected image');
  }
  async function reference(previous, mark) {
    return op(() => page.evaluate(async ({ previous, mark: a }) => {
      const state = globalThis.__annotationPixels, prior = state.saved.get(previous);
      if (!prior) throw new Error('Synthetic reference snapshot unavailable');
      const scratch = document.createElement('canvas');
      scratch.width = prior.width; scratch.height = prior.height;
      const c = scratch.getContext('2d', { willReadFrequently: true });
      c.putImageData(prior, 0, 0);
      c.strokeStyle = a.color; c.fillStyle = a.color;
      c.lineWidth = a.lineWidth; c.lineJoin = 'round'; c.lineCap = 'round';
      if (a.type === 'rectangle') c.strokeRect(a.x, a.y, a.width, a.height);
      else if (a.type === 'ellipse') {
        c.beginPath(); c.ellipse(a.x + a.width / 2, a.y + a.height / 2, a.width / 2, a.height / 2, 0, 0, Math.PI * 2); c.stroke();
      } else if (a.type === 'arrow') {
        // All test arrows are long: the expected arrowhead is four line widths.
        const angle = Math.atan2(a.y2 - a.y1, a.x2 - a.x1), arm = a.lineWidth * 4;
        c.beginPath(); c.moveTo(a.x1, a.y1); c.lineTo(a.x2, a.y2);
        c.moveTo(a.x2 - arm * Math.cos(angle - Math.PI / 6), a.y2 - arm * Math.sin(angle - Math.PI / 6));
        c.lineTo(a.x2, a.y2);
        c.lineTo(a.x2 - arm * Math.cos(angle + Math.PI / 6), a.y2 - arm * Math.sin(angle + Math.PI / 6)); c.stroke();
      } else {
        c.font = `${a.fontSize}px sans-serif`; c.textBaseline = 'top'; c.textAlign = 'left'; c.direction = 'ltr';
        a.text.split('\n').forEach((line, index) => c.fillText(line, a.x, a.y + index * a.fontSize * 1.25));
      }
      const referencePixels = c.getImageData(0, 0, scratch.width, scratch.height);
      state.saved.set('debug-reference', referencePixels);
      return state.info(referencePixels);
    }, { previous, mark }));
  }
  async function difference(before, after, area) {
    return op(() => page.evaluate(({ before, after, area }) => {
      const a = globalThis.__annotationPixels.saved.get(before), b = globalThis.__annotationPixels.saved.get(after);
      let changed = 0, maxChannelDelta = 0, left = a.width, top = a.height, right = -1, bottom = -1;
      const region = area || { x: 0, y: 0, width: a.width, height: a.height };
      for (let y = region.y; y < region.y + region.height; y++) {
        for (let x = region.x; x < region.x + region.width; x++) {
          const i = (y * a.width + x) * 4;
          if (a.data[i] !== b.data[i] || a.data[i + 1] !== b.data[i + 1] || a.data[i + 2] !== b.data[i + 2] || a.data[i + 3] !== b.data[i + 3]) {
            maxChannelDelta = Math.max(maxChannelDelta, ...[0, 1, 2, 3].map(channel => Math.abs(a.data[i + channel] - b.data[i + channel])));
            changed++; left = Math.min(left, x); right = Math.max(right, x); top = Math.min(top, y); bottom = Math.max(bottom, y);
          }
        }
      }
      return { changed, maxChannelDelta, left, top, right, bottom };
    }, { before, after, area }));
  }
  async function areaPixels(name, area) {
    return op(() => page.evaluate(async ({ name, area }) => {
      const state = globalThis.__annotationPixels, source = state.saved.get(name);
      const scratch = document.createElement('canvas'); scratch.width = source.width; scratch.height = source.height;
      const c = scratch.getContext('2d', { willReadFrequently: true }); c.putImageData(source, 0, 0);
      return state.info(c.getImageData(area.x, area.y, area.width, area.height));
    }, { name, area }));
  }
  async function positions(start, end = start) {
    await canvasEval(node => node.scrollIntoView({ block: 'center', inline: 'nearest' }));
    return canvasEval((node, points) => {
      const r = node.getBoundingClientRect();
      return points.map(p => {
        const x = r.left + p.x * r.width / node.width, y = r.top + p.y * r.height / node.height;
        if (document.elementFromPoint(x, y) !== node) throw new Error('Synthetic canvas pointer target is obscured');
        return { x, y };
      });
    }, [start, end]);
  }
  async function beginDrag(start, end) {
    const [a, b] = await positions(start, end);
    await op(() => page.mouse.move(a.x, a.y));
    await op(() => page.mouse.down());
    if (end) await op(() => page.mouse.move(b.x, b.y, { steps: 6 }));
  }
  async function drag(start, end) { await beginDrag(start, end); await op(() => page.mouse.up()); }
  async function place(point) {
    const [p] = await positions(point);
    await op(() => page.mouse.click(p.x, p.y));
  }
  async function activate(name, keyboard) {
    if (!keyboard) return click(name);
    // A physical pointer is still held over the canvas. Keyboard activation of
    // the actual button avoids pointerup committing the draft before copying.
    await op(() => button(name).focus());
    await op(() => page.keyboard.press('Enter'));
  }
  async function copied(expected) {
    try {
      await eventually(async () => equalPixels(await clipboardInfo(), expected), 'Real clipboard PNG pixels differ from the committed preview');
    } catch (error) {
      console.log('Synthetic clipboard mismatch:', JSON.stringify({ stage, expected, actual: await clipboardInfo(), editor: await editor.locator('.pane-header').textContent() }));
      throw error;
    }
    await idle();
    assert.equal(await op(() => editor.getByRole('alert').count()), 0, 'Copy must not report an error');
  }
  async function copy(expected, name = '复制截图', keyboard = false) {
    await seedClipboard(); // Make a stale clipboard impossible to pass.
    await activate(name, keyboard);
    await copied(expected);
  }
  async function exportPNG(expected, name = '导出 PNG', keyboard = false) {
    const destination = path.join(exportDir, `synthetic-${result.metadata.exports + 1}.png`);
    await mainEval((_electron, destination) => { globalThis.__annotationCheck.nextExport = destination; }, destination);
    await activate(name, keyboard);
    let bytes;
    await eventually(async () => {
      try { bytes = await op(() => fs.promises.readFile(destination)); return bytes.length > 0; }
      catch (error) { if (error.code !== 'ENOENT') throw error; return false; }
    }, 'Synthetic PNG export was not written');
    await idle(); // The real file:save handler must finish, not just the dialog.
    bytes = await op(() => fs.promises.readFile(destination));
    const actual = await mainEval((_electron, base64) =>
      globalThis.__annotationCheck.pngInfo(Buffer.from(base64, 'base64')), bytes.toString('base64'));
    assert.ok(equalPixels(actual, expected), 'Exported PNG RGBA pixels equal the committed preview');
    assert.equal(await op(() => editor.getByRole('alert').count()), 0, 'Export must not report an error');
    result.metadata.exports++;
  }
  async function capture(frame) {
    await mainEval((_electron, frame) => { globalThis.__annotationCheck.frame = frame; }, frame);
    await op(() => view.getByRole('button', { name: '截取画面', exact: true }).click());
    await op(() => canvas.waitFor());
    await expectPixels(frames[frame]);
    await count(0);
  }

  stage = 'read-synthetic-source-and-capture';
  await op(() => view.getByRole('button', { name: '读取屏幕 / 窗口', exact: true }).click());
  const sourceGroup = view.getByRole('group', { name: '屏幕与窗口来源', exact: true });
  await op(() => sourceGroup.waitFor());
  assert.equal(await op(() => sourceGroup.getByRole('button').count()), 1, 'Only the synthetic source is listed');
  await op(() => sourceGroup.getByRole('button', { name: /合成标记测试图/ }).click());
  await op(() => view.getByRole('checkbox', { name: '截图时临时隐藏本窗口', exact: true }).uncheck());
  await capture(0);
  const base = await snapshot('base');
  const cssWidth = await canvasEval(node => node.getBoundingClientRect().width);
  assert.ok(cssWidth > width * 0.3 && cssWidth < width * 0.85, 'Exercise real CSS-to-original-pixel scaling, not a 1:1 canvas');
  assert.equal(await op(() => button('撤销标记').isDisabled()), true);
  assert.equal(await op(() => button('重做标记').isDisabled()), true);
  check('real source-selection/capture UI uses only a synthetic NativeImage', { cssScale: Number((cssWidth / width).toFixed(4)) });

  const rectangle = { type: 'rectangle', x: 100, y: 80, width: 500, height: 180, color: '#d62839', lineWidth: 8 };
  const ellipse = { type: 'ellipse', x: 760, y: 80, width: 370, height: 190, color: '#09834f', lineWidth: 12 };
  const arrow = { type: 'arrow', x1: 650, y1: 465, x2: 130, y2: 360, color: '#2456df', lineWidth: 16 };
  const text = { type: 'text', x: 1220, y: 90, text: '中文标记\n第二行', color: '#8526bd', lineWidth: 8, fontSize: 48 };
  const marks = [
    ['矩形', rectangle, 'base', 'rectangle', { x: 600, y: 260 }, { x: 100, y: 80 }],
    ['椭圆', ellipse, 'rectangle', 'ellipse', { x: 1130, y: 270 }, { x: 760, y: 80 }],
    ['箭头', arrow, 'ellipse', 'arrow', { x: 650, y: 465 }, { x: 130, y: 360 }]
  ];
  let markCount = 0;
  const historyRasters = [base];
  for (const [label, mark, before, after, start, end] of marks) {
    stage = `draw-${mark.type}-reverse`;
    await choose(label); await settings(mark.color, mark.lineWidth, 28);
    const expected = await reference(before, mark);
    await drag(start, end); await count(++markCount);
    if (!equalPixels(await snapshot(), expected)) {
      await snapshot('debug-mark');
      console.log('Synthetic geometry mismatch:', JSON.stringify({ stage, delta: await difference(before, 'debug-mark'), mismatch: await difference('debug-reference', 'debug-mark'), color: await editor.getByLabel('标记颜色', { exact: true }).inputValue(), sample: await canvasEval(node => [...node.getContext('2d').getImageData(300,80,1,1).data]) }));
    }
    await expectPixels(expected);
    historyRasters.push(await snapshot(after));
    const delta = await difference(before, after);
    assert.ok(delta.changed > 1000, 'Every shape must change actual source pixels');
    check(`${mark.type}: reverse drag, exact color/width/geometry in original pixels`, { changedPixels: delta.changed });
  }
  // Explicitly measure a straight edge: 8 image pixels, NOT 8 CSS pixels.
  const edge = await canvasEval(node => {
    const c = node.getContext('2d');
    const matches = [];
    for (let y = 70; y < 90; y++) {
      const p = c.getImageData(300, y, 1, 1).data;
      if (p[0] === 214 && p[1] === 40 && p[2] === 57 && p[3] === 255) matches.push(y);
    }
    return matches;
  });
  assert.deepEqual(edge, [76, 77, 78, 79, 80, 81, 82, 83], 'Rectangle color and 8px stroke are exact in source pixels');
  const arrowScene = await snapshot('arrow');

  stage = 'empty-text-does-not-commit';
  await choose('文字'); await settings(text.color, text.lineWidth, 24);
  const textInput = editor.getByLabel('标记文字', { exact: true });
  for (const blank of ['', '  \n  ']) {
    await op(() => textInput.fill(blank)); await place(text); await count(3); await expectPixels(arrowScene);
    assert.equal(await op(() => button('重做标记').isDisabled()), true);
  }
  check('empty and whitespace-only text change no pixels or history');

  stage = 'chinese-multiline-font-mapping';
  await op(() => textInput.fill(text.text));
  await place(text); await count(4);
  await expectPixels(await reference('arrow', { ...text, fontSize: 24 }));
  await snapshot('small-text');
  const smallText = await difference('arrow', 'small-text');
  await click('撤销标记'); await count(3); await expectPixels(arrowScene);
  await settings(text.color, text.lineWidth, text.fontSize);
  await place(text); await count(4); await expectPixels(await reference('arrow', text));
  const scene = await snapshot('scene');
  const largeText = await difference('arrow', 'scene');
  assert.ok(largeText.changed > smallText.changed * 2, '48px text must be visibly larger than 24px text');
  assert.ok(largeText.right - largeText.left > (smallText.right - smallText.left) * 1.7, 'Font size maps to source-pixel glyph width');
  for (const y of [90, 150]) {
    const line = await difference('arrow', 'scene', { x: 1220, y, width: 260, height: 60 });
    assert.ok(line.changed > 100, 'Each Chinese text line must render actual pixels');
  }
  assert.equal(await op(() => button('重做标记').isDisabled()), true, 'A new text edit invalidates redo');
  check('Chinese multiline text: each line rasterizes; 24/48px font and color match independent canvas reference', { changedPixels: largeText.changed });

  stage = 'undo-redo-and-clear-undo';
  historyRasters.push(scene);
  for (let index = 3; index >= 0; index--) {
    await click('撤销标记'); await count(index); await expectPixels(historyRasters[index]);
  }
  assert.equal(await op(() => button('撤销标记').isDisabled()), true);
  for (let index = 1; index <= 4; index++) {
    await click('重做标记'); await count(index); await expectPixels(historyRasters[index]);
  }
  assert.equal(await op(() => button('重做标记').isDisabled()), true);
  await click('清空标记'); await count(0); await expectPixels(base);
  await click('撤销标记'); await count(4); await expectPixels(scene);
  await click('重做标记'); await count(0); await expectPixels(base);
  await click('撤销标记'); await count(4); await expectPixels(scene);
  check('undo/redo and clear/undo/redo restore exact full-frame RGBA hashes');

  stage = 'synthetic-ui-screenshot';
  // Before ANY export: no temporary/user paths in status lines or toasts. Only
  // this synthetic editor, never page.screenshot/fullPage or the desktop.
  await choose('矩形');
  await op(() => editor.screenshot({ path: path.join(artifacts, 'annotation-updated.png'), animations: 'disabled', timeout }));
  result.metadata.screenshot = 'annotation-updated.png';

  stage = 'full-image-copy-and-export';
  await copy(scene); await exportPNG(scene);
  check('real image/png clipboard and real PNG export equal the unmasked preview');

  for (const label of ['矩形', '椭圆', '箭头', '文字', '裁剪选区模式']) {
    stage = `cancel-draft-${label}`;
    await choose(label);
    if (label === '文字') await op(() => textInput.fill('取消草稿\n不应落字'));
    await beginDrag({ x: 1330, y: 380 }, label === '文字' ? undefined : { x: 1640, y: 510 });
    const draft = await snapshot();
    assert.notEqual(draft.hash, scene.hash, 'An in-progress draft must actually appear on canvas');
    await count(4);
    if (label === '矩形' || label === '裁剪选区模式') {
      await copy(scene, '复制截图', true);
      await exportPNG(scene, '导出 PNG', true);
      assert.ok(equalPixels(await snapshot(), draft), 'Draft stays visible during keyboard copy/export');
      check(`${label}: copy/export omit the visible uncommitted draft or selection mask`);
    }
    await op(() => page.keyboard.press('Escape'));
    await op(() => page.mouse.up());
    await count(4); await expectPixels(scene);
    assert.equal(await op(() => button('裁剪选区').isDisabled()), true);
    check(`${label}: Escape cancels a visible draft; later pointerup commits nothing`);
  }
  // A drag is not a click-to-place text operation.
  stage = 'text-drag-does-not-place';
  await choose('文字'); await op(() => textInput.fill('拖动不放置'));
  await drag({ x: 1300, y: 360 }, { x: 1630, y: 490 });
  await count(4); await expectPixels(scene);
  await click('撤销标记'); await count(3); await expectPixels(arrowScene);
  await click('重做标记'); await count(4); await expectPixels(scene);
  check('text drag does not place text; canceled drafts add no undo entries');

  const area = { x: 180, y: 110, width: 1320, height: 370 };
  const selected = await areaPixels('scene', area);
  async function selectArea() {
    await choose('裁剪选区模式'); await seedClipboard();
    await drag({ x: area.x + area.width, y: area.y + area.height }, { x: area.x, y: area.y });
    await copied(selected);
    assert.equal(await op(() => button('裁剪选区').isEnabled()), true);
  }
  stage = 'tool-switch-clears-selection';
  await selectArea();
  assert.notEqual((await snapshot()).hash, scene.hash, 'Committed selection overlay is visible');
  await choose('箭头'); await expectPixels(scene);
  assert.equal(await op(() => button('裁剪选区').isDisabled()), true);
  assert.equal(await op(() => button('复制截图').count()), 1);
  await copy(scene);
  check('tool switch removes selection/mask and returns copy to the full scene');

  stage = 'selection-copy-export-and-crop';
  await selectArea();
  const masked = await snapshot();
  await copy(selected, '复制选区'); await exportPNG(selected, '导出选区 PNG');
  assert.ok(equalPixels(await snapshot(), masked), 'Copy/export leave selection decorations visible only in preview');
  await click('裁剪选区'); await count(0); await expectPixels(selected);
  assert.equal(await op(() => button('撤销标记').isDisabled()), true);
  assert.equal(await op(() => button('重做标记').isDisabled()), true);
  await copy(selected); await exportPNG(selected);
  check('reverse selection auto/manual copy and export equal exact preview subpixels without border/mask', { width: selected.width, height: selected.height });
  check('crop flattens clipped shapes/text, resets history, and copies/exports identical pixels');

  stage = 'restore-after-crop-and-new-mark';
  await choose('矩形'); await drag({ x: 100, y: 70 }, { x: 350, y: 200 }); await count(1);
  assert.notEqual((await snapshot()).hash, selected.hash, 'Post-crop mark changes the flattened bitmap preview');
  await click('恢复原图'); await count(0); await expectPixels(base);
  assert.equal(await op(() => button('撤销标记').isDisabled()), true);
  assert.equal(await op(() => button('重做标记').isDisabled()), true);
  await copy(base);
  check('restore original removes crop, flattened and subsequent marks, and all history');

  stage = 'same-size-new-capture-resets-session';
  await choose('矩形'); await drag({ x: 100, y: 80 }, { x: 600, y: 260 }); await count(1);
  await choose('文字'); await settings('#d62839', 24, 96);
  await op(() => textInput.fill('旧标记\n重置')); await place({ x: 1220, y: 100 }); await count(2);
  await click('撤销标记'); await count(1);
  assert.equal(await op(() => button('重做标记').isEnabled()), true);
  await choose('裁剪选区模式');
  await drag({ x: 1500, y: 480 }, { x: 180, y: 110 }); await idle();
  assert.equal(await op(() => button('复制选区').count()), 1);
  await capture(1); // Same dimensions, different synthetic capture identity/pixels.
  assert.notEqual(frames[0].hash, frames[1].hash);
  for (const name of ['撤销标记', '重做标记', '清空标记', '裁剪选区']) {
    assert.equal(await op(() => button(name).isDisabled()), true, 'New capture must reset history and selection');
  }
  assert.equal(await op(() => tools.getByRole('button', { name: '裁剪选区模式', exact: true }).getAttribute('aria-pressed')), 'true');
  assert.equal(await op(() => editor.getByLabel('标记颜色', { exact: true }).inputValue()), '#ef4444');
  assert.equal(await op(() => editor.getByLabel('标记线宽', { exact: true }).inputValue()), '3');
  assert.equal(await op(() => editor.getByLabel('标记字号', { exact: true }).inputValue()), '28');
  await choose('文字'); assert.equal(await op(() => textInput.inputValue()), '');
  await copy(frames[1]);
  check('same-size new capture resets pixels, marks, undo/redo, selection, tool, color, width, font and text');

  stage = 'final-integrity';
  const mainState = await mainEval(() => ({ sourceReads: globalThis.__annotationCheck.sourceReads, exports: globalThis.__annotationCheck.exports }));
  assert.ok(mainState.sourceReads >= 3, 'Source UI and both captures used the synthetic capturer');
  assert.equal(mainState.exports, result.metadata.exports);
  assert.equal(pageErrors, 0, 'No renderer page errors');
  assert.equal(await op(() => view.getByRole('alert').count()), 0, 'No remaining UI errors');
  check('no renderer errors; all save dialogs and source reads stayed synthetic', mainState);
}

async function main() {
  try { await run(); }
  catch (error) { failure(stage, error); }
  finally { await cleanup(); }
  result.metadata.success = result.metadata.failures.length === 0;
  result.metadata.finishedAt = new Date().toISOString();
  result.metadata.durationMs = Date.now() - started;
  fs.mkdirSync(artifacts, { recursive: true });
  fs.writeFileSync(path.join(artifacts, 'annotation-result.json'), `${JSON.stringify(result, null, 2)}\n`, 'utf8');
  console.log(`[annotation-check] ${result.metadata.success ? 'PASS' : 'FAIL'}; tests/artifacts/annotation-result.json`);
  // app.exit / exact-PID termination has already completed. Do not leave a
  // disconnected Playwright transport or timed-out action keeping Node alive.
  process.exit(result.metadata.success ? 0 : 1);
}

main().catch(error => {
  failure('harness', error);
  process.exitCode = 1;
});
