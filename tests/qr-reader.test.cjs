const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const vm = require('node:vm');
const esbuild = require('esbuild');
const QRCode = require('qrcode');
const {
  MAX_IMAGE_BYTES, MAX_IMAGE_PIXELS, TIMEOUT_MS, PREVIEW_EDGE, QrReaderError,
  checkDimensions, validateImageFile, readImageDimensions, clipboardImageBlob,
  prepareImage, validatePixels, createQrReaderSession,
} = require('../src/renderer/qr-reader.cjs');

const root = path.resolve(__dirname, '..');
const deferred = () => {
  let resolve, reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
};
const asBuffer = bytes => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
const pngHeader = (width, height) => {
  const bytes = Buffer.alloc(33);
  Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]).copy(bytes);
  bytes.writeUInt32BE(13, 8);
  bytes.write('IHDR', 12);
  bytes.writeUInt32BE(width, 16);
  bytes.writeUInt32BE(height, 20);
  return asBuffer(bytes);
};
const pngBlob = (width = 32, height = 32) => new Blob([pngHeader(width, height)], { type: 'image/png' });
const prepared = (preview = 'data:image/png;base64,preview') => ({ width: 2, height: 2, pixels: new Uint8ClampedArray(16), preview });

function makeHarness(options = {}) {
  const workers = [], changes = [], timers = new Map();
  let state = {}, timerId = 0;
  const session = createQrReaderSession({
    prepare: async () => prepared(),
    onChange(patch) { state = { ...state, ...patch }; changes.push(patch); },
    createWorker() {
      const worker = {
        terminated: 0, messages: [],
        terminate() { this.terminated++; },
        postMessage(message, transfer) { this.messages.push({ message, transfer }); },
        reply(value) { this.onmessage?.({ data: { type: 'result', id: this.messages[0].message.id, found: true, text: '结果', ...value } }); },
      };
      workers.push(worker);
      return worker;
    },
    setTimer(fn, delay) { assert.equal(delay, TIMEOUT_MS); timers.set(++timerId, fn); return timerId; },
    clearTimer(id) { timers.delete(id); },
    ...options,
  });
  return { session, workers, changes, timers, get state() { return state; } };
}

function canvasEnvironment(bitmapFactory) {
  const canvases = [], drawn = [], thumbnails = [];
  const env = {
    createImageBitmap: bitmapFactory,
    document: {
      createElement(tag) {
        assert.equal(tag, 'canvas');
        const canvas = {
          width: 0, height: 0,
          getContext() {
            return {
              fillRect() {},
              drawImage(...args) { drawn.push(args); },
              getImageData() { return { data: new Uint8ClampedArray(canvas.width * canvas.height * 4) }; },
            };
          },
          toDataURL(mime) { assert.equal(mime, 'image/png'); thumbnails.push([this.width, this.height]); return 'data:image/png;base64,preview'; },
        };
        canvases.push(canvas);
        return canvas;
      },
    },
  };
  return { env, canvases, drawn, thumbnails };
}

function htmlEnvironment() {
  const fake = canvasEnvironment(undefined);
  const images = [], created = [], revoked = [];
  fake.env.Image = class {
    constructor() { this.naturalWidth = 32; this.naturalHeight = 32; images.push(this); }
    removeAttribute(name) { assert.equal(name, 'src'); this.src = ''; }
  };
  fake.env.URL = {
    createObjectURL(blob) { created.push(blob); return `blob:local-${created.length}`; },
    revokeObjectURL(url) { revoked.push(url); },
  };
  return { ...fake, images, created, revoked };
}

async function nextMicrotasks() { for (let index = 0; index < 5; index++) await Promise.resolve(); }

const workerBundle = esbuild.buildSync({
  entryPoints: [path.join(root, 'src/renderer/qr-reader-worker.js')],
  bundle: true, write: false, format: 'iife', platform: 'browser', target: 'chrome140',
}).outputFiles[0].text;
function runWorker(request) {
  const replies = [];
  const context = vm.createContext({ self: { postMessage: result => replies.push(result) }, request, Uint8ClampedArray });
  vm.runInContext(workerBundle, context, { timeout: 5000 });
  vm.runInContext('self.onmessage({ data: request })', context, { timeout: 5000 });
  assert.equal(replies.length, 1);
  return JSON.parse(JSON.stringify(replies[0]));
}
function synthetic(text, inverted = false) {
  const qr = QRCode.create(text, { errorCorrectionLevel: 'M' });
  const margin = 4, scale = 6;
  const width = (qr.modules.size + margin * 2) * scale;
  const pixels = new Uint8ClampedArray(width * width * 4);
  for (let y = 0; y < width; y++) {
    for (let x = 0; x < width; x++) {
      const row = Math.floor(y / scale) - margin, column = Math.floor(x / scale) - margin;
      const dark = row >= 0 && column >= 0 && row < qr.modules.size && column < qr.modules.size && qr.modules.get(row, column);
      const color = Boolean(dark) !== inverted ? 0 : 255;
      const index = (y * width + x) * 4;
      pixels[index] = pixels[index + 1] = pixels[index + 2] = color;
      pixels[index + 3] = 255;
    }
  }
  return { type: 'decode', id: 1, width, height: width, pixels };
}

test('file size and pixel limits accept exact boundaries and reject invalid inputs in Chinese', () => {
  assert.equal(MAX_IMAGE_BYTES, 20 * 1024 * 1024);
  assert.equal(MAX_IMAGE_PIXELS, 16_000_000);
  for (const type of ['image/png', 'image/jpeg', 'image/webp', '']) {
    assert.doesNotThrow(() => validateImageFile({ type, size: MAX_IMAGE_BYTES }));
  }
  assert.throws(() => validateImageFile({ type: 'image/png', size: MAX_IMAGE_BYTES + 1 }), /不能超过 20 MiB/);
  assert.throws(() => validateImageFile({ type: 'image/svg+xml', size: 20 }), /仅支持本地/);
  assert.throws(() => validateImageFile({ type: 'image/gif', size: 20 }), /仅支持本地/);
  for (const size of [0, -1, NaN, Infinity, 0.5]) assert.throws(() => validateImageFile({ size }), /为空或无效/);
  assert.doesNotThrow(() => checkDimensions(4000, 4000));
  assert.throws(() => checkDimensions(4001, 4000), /1600 万像素/);
  for (const [width, height] of [[0, 1], [-1, 1], [NaN, 1], [Infinity, 1], [1.5, 1], [1, 0]]) {
    assert.throws(() => checkDimensions(width, height), /尺寸无效/);
  }
});

test('PNG dimensions are checked before decode, including MIME spoofing and oversized headers', async () => {
  const png = await QRCode.toBuffer('合成图片，不使用真实剪贴板', { width: 256 });
  assert.deepEqual(readImageDimensions(asBuffer(png), 'image/png'), { width: 256, height: 256, mime: 'image/png' });
  assert.throws(() => readImageDimensions(asBuffer(png), 'image/jpeg'), /内容与格式不符/);
  assert.throws(() => readImageDimensions(pngHeader(5000, 5000)), /1600 万像素/);
  assert.throws(() => readImageDimensions(new ArrayBuffer(10)), /内容与格式不符/);
});

test('JPEG baseline and progressive frame headers are bounded and detected', () => {
  for (const marker of [0xc0, 0xc2]) {
    const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 4, 0, 0, 0xff, marker, 0, 8, 8, 0, 80, 0, 120, 1, 0xff, 0xd9]);
    assert.deepEqual(readImageDimensions(asBuffer(jpeg)), { width: 120, height: 80, mime: 'image/jpeg' });
    assert.throws(() => readImageDimensions(asBuffer(jpeg.subarray(0, 12))), /尺寸无效/);
    jpeg.writeUInt16BE(65000, 13);
    jpeg.writeUInt16BE(65000, 15);
    assert.throws(() => readImageDimensions(asBuffer(jpeg)), /1600 万像素/);
  }
});

test('WebP extended, lossless and lossy metadata are checked without decoding', () => {
  for (const chunk of ['VP8X', 'VP8L', 'VP8 ']) {
    const length = chunk === 'VP8L' ? 5 : 10;
    const webp = Buffer.alloc(20 + length + length % 2);
    webp.write('RIFF'); webp.writeUInt32LE(webp.length - 8, 4); webp.write('WEBP', 8);
    webp.write(chunk, 12); webp.writeUInt32LE(length, 16);
    if (chunk === 'VP8X') { webp.writeUIntLE(119, 24, 3); webp.writeUIntLE(79, 27, 3); }
    if (chunk === 'VP8L') { webp[20] = 0x2f; webp.writeUInt32LE(119 | (79 << 14), 21); }
    if (chunk === 'VP8 ') { webp.set([0x9d, 0x01, 0x2a], 23); webp.writeUInt16LE(120, 26); webp.writeUInt16LE(80, 28); }
    assert.deepEqual(readImageDimensions(asBuffer(webp)), { width: 120, height: 80, mime: 'image/webp' });
    assert.throws(() => readImageDimensions(asBuffer(webp.subarray(0, webp.length - 1))), /内容不完整/);
  }
});

test('clipboard bridge accepts PNG base64 only and never needs a system clipboard API', async () => {
  const png = await QRCode.toBuffer('剪贴板契约测试');
  const blob = clipboardImageBlob({ mime: 'image/png', base64: png.toString('base64') });
  assert.equal(blob.type, 'image/png');
  assert.deepEqual(Buffer.from(await blob.arrayBuffer()), png);
  assert.throws(() => clipboardImageBlob(null), /剪贴板中没有图片/);
  for (const value of [{}, { mime: 'image/jpeg', base64: 'AAAA' }, { mime: 'image/png', base64: '' }]) {
    assert.throws(() => clipboardImageBlob(value), /格式无效/);
  }
  for (const base64 of ['%%%=', 'a===', 'abc', 'AA=A', 'data:image/png;base64,AAAA']) {
    assert.throws(() => clipboardImageBlob({ mime: 'image/png', base64 }), /编码无效/);
  }
  assert.throws(() => clipboardImageBlob({ mime: 'image/png', base64: 'A'.repeat(Math.ceil(MAX_IMAGE_BYTES / 3) * 4 + 4) }), /20 MiB/);
  // Same encoded length as the allowed boundary, but its unpadded decoded bytes exceed the limit.
  assert.throws(() => clipboardImageBlob({ mime: 'image/png', base64: 'A'.repeat(Math.ceil(MAX_IMAGE_BYTES / 3) * 4) }), /20 MiB/);
});

test('bitmap preparation checks actual dimensions, returns bounded preview and closes all resources', async () => {
  let closed = 0;
  const fake = canvasEnvironment(async () => ({ width: 1200, height: 600, close() { closed++; } }));
  const result = await prepareImage(pngBlob(1200, 600), new AbortController().signal, fake.env);
  assert.equal(result.pixels.length, 1200 * 600 * 4);
  assert.deepEqual(fake.thumbnails, [[PREVIEW_EDGE, PREVIEW_EDGE / 2]]);
  assert.equal(closed, 1);
  assert.ok(fake.canvases.every(canvas => canvas.width === 0 && canvas.height === 0));
});

test('oversized headers never invoke bitmap decoding; actual oversized decode is also rejected and closed', async () => {
  let calls = 0, closed = 0;
  const fake = canvasEnvironment(async () => { calls++; return { width: 6000, height: 6000, close() { closed++; } }; });
  await assert.rejects(prepareImage(pngBlob(6000, 6000), new AbortController().signal, fake.env), /1600 万像素/);
  assert.equal(calls, 0);
  await assert.rejects(prepareImage(pngBlob(), new AbortController().signal, fake.env), /1600 万像素/);
  assert.equal(calls, 1);
  assert.equal(closed, 1);
  assert.equal(fake.canvases.length, 0);
});

test('a bitmap completing after cancellation is closed without creating a preview', async () => {
  let closed = 0;
  const pending = deferred();
  const fake = canvasEnvironment(() => pending.promise);
  const controller = new AbortController();
  const promise = prepareImage(pngBlob(), controller.signal, fake.env);
  await nextMicrotasks();
  controller.abort();
  pending.resolve({ width: 32, height: 32, close() { closed++; } });
  await assert.rejects(promise, /识别已停止/);
  assert.equal(closed, 1);
  assert.equal(fake.canvases.length, 0);
});

test('canvas failure releases the bitmap and backing canvas', async () => {
  let closed = 0;
  const fake = canvasEnvironment(async () => ({ width: 32, height: 32, close() { closed++; } }));
  const create = fake.env.document.createElement;
  fake.env.document.createElement = tag => { const canvas = create(tag); canvas.getContext = () => null; return canvas; };
  await assert.rejects(prepareImage(pngBlob(), new AbortController().signal, fake.env), /不支持图片画布/);
  assert.equal(closed, 1);
  assert.equal(fake.canvases[0].width, 0);
});

test('HTMLImage fallback revokes its object URL after success', async () => {
  const fake = htmlEnvironment();
  fake.env.createImageBitmap = async () => { throw new Error('unsupported'); };
  const promise = prepareImage(pngBlob(), new AbortController().signal, fake.env);
  await nextMicrotasks();
  assert.equal(fake.images.length, 1);
  fake.images[0].onload();
  await promise;
  assert.deepEqual(fake.revoked, ['blob:local-1']);
  assert.equal(fake.images[0].onload, null);
  assert.equal(fake.images[0].src, '');
});

test('HTMLImage fallback revokes object URLs on decode failure and cancellation', async () => {
  for (const mode of ['error', 'abort']) {
    const fake = htmlEnvironment();
    const controller = new AbortController();
    const promise = prepareImage(pngBlob(), controller.signal, fake.env);
    await nextMicrotasks();
    if (mode === 'error') fake.images[0].onerror();
    else controller.abort();
    await assert.rejects(promise, mode === 'error' ? /无法解码/ : /识别已停止/);
    assert.deepEqual(fake.revoked, ['blob:local-1']);
    assert.equal(fake.images[0].src, '');
  }
});

test('worker identifies normal and inverted synthetic QR codes with Unicode', () => {
  for (const inverted of [false, true]) {
    assert.deepEqual(runWorker(synthetic('离线二维码识别 / hello 123', inverted)), {
      type: 'result', id: 1, found: true, text: '离线二维码识别 / hello 123',
    });
  }
});

test('worker keeps URL and executable-looking payloads as exact inert text', () => {
  for (const text of ['https://example.invalid/?x=%3Cscript%3E', 'javascript:alert("不执行")', '<script>throw new Error("不执行")</script>\n原样文本']) {
    assert.equal(runWorker(synthetic(text)).text, text);
  }
});

test('worker reports no code for a blank image', () => {
  const pixels = new Uint8ClampedArray(64 * 64 * 4).fill(255);
  assert.deepEqual(runWorker({ type: 'decode', id: 7, width: 64, height: 64, pixels }), { type: 'result', id: 7, found: false, text: '' });
});

test('worker independently rejects bad messages, dimensions and malformed RGBA arrays', () => {
  for (const request of [null, {}, { type: 'decode', id: 0 }, { type: 'other', id: 1 }]) {
    const result = runWorker(request);
    assert.equal(result.type, 'error');
    assert.match(result.error, /请求无效/);
  }
  const base = { type: 'decode', id: 5, width: 2, height: 2, pixels: new Uint8ClampedArray(16) };
  for (const patch of [{ width: 0 }, { width: 2.5 }, { width: 5000, height: 5000 }, { pixels: new Uint8ClampedArray(15) }, { pixels: new Uint8Array(16) }]) {
    const result = runWorker({ ...base, ...patch });
    assert.equal(result.id, 5);
    assert.equal(result.type, 'error');
    assert.match(result.error, /尺寸|像素/);
  }
  assert.throws(() => validatePixels(2, 2, new ArrayBuffer(16)), /像素数据无效/);
});

test('session transfers RGBA, matches generation and terminates worker on success', async () => {
  const harness = makeHarness();
  await harness.session.start(pngBlob(), '测试图');
  assert.equal(harness.state.busy, true);
  const worker = harness.workers[0];
  assert.equal(worker.messages[0].transfer[0], worker.messages[0].message.pixels.buffer);
  worker.reply({ id: 100, text: '错误代次' });
  assert.equal(harness.state.text, '');
  assert.equal(harness.state.busy, true);
  worker.reply({ text: 'https://example.invalid/' });
  assert.equal(harness.state.text, 'https://example.invalid/');
  assert.equal(harness.state.busy, false);
  assert.equal(worker.terminated, 1);
  assert.equal(worker.onmessage, null);
  assert.equal(harness.timers.size, 0);
});

test('new image terminates previous worker and ignores even already-queued old replies', async () => {
  const harness = makeHarness();
  await harness.session.start(pngBlob(), '旧图片');
  const old = harness.workers[0], queued = old.onmessage, id = old.messages[0].message.id;
  await harness.session.start(pngBlob(), '新图片');
  assert.equal(old.terminated, 1);
  queued({ data: { id, type: 'result', found: true, text: '旧结果' } });
  assert.equal(harness.state.text, '');
  harness.workers[1].reply({ text: '新结果' });
  assert.equal(harness.state.text, '新结果');
  assert.equal(harness.state.imageName, '新图片');
});

test('late clipboard read cannot replace a newer image or even begin preparing old data', async () => {
  const pending = deferred(), seen = [];
  const harness = makeHarness({ prepare: async blob => { seen.push(blob); return prepared(); } });
  const first = harness.session.start(() => pending.promise, '剪贴板');
  const latest = pngBlob();
  await harness.session.start(latest, '新图片');
  harness.workers[0].reply({ text: '新结果' });
  pending.resolve(pngBlob());
  await first;
  assert.deepEqual(seen, [latest]);
  assert.equal(harness.state.text, '新结果');
});

test('late image preparation cannot replace a new preview, worker or result', async () => {
  const pending = deferred();
  let count = 0, firstSignal;
  const harness = makeHarness({ prepare: async (blob, signal) => {
    if (++count === 1) { firstSignal = signal; return pending.promise; }
    return prepared('新预览');
  } });
  const first = harness.session.start(pngBlob());
  await harness.session.start(pngBlob());
  assert.equal(firstSignal.aborted, true);
  harness.workers[0].reply({ text: '新结果' });
  pending.resolve(prepared('旧预览'));
  await first;
  assert.equal(harness.state.preview, '新预览');
  assert.equal(harness.state.text, '新结果');
  assert.equal(harness.workers.length, 1);
});

test('late source failure cannot clear a newer successful result', async () => {
  const pending = deferred();
  const harness = makeHarness();
  const first = harness.session.start(() => pending.promise);
  await harness.session.start(pngBlob());
  harness.workers[0].reply({ text: '新结果' });
  pending.reject(new QrReaderError('旧剪贴板失败'));
  await first;
  assert.equal(harness.state.text, '新结果');
  assert.equal(harness.state.error, '');
});

test('stop, timeout and disposal terminate workers, clear timers and reject late events', async () => {
  for (const action of ['stop', 'timeout', 'dispose']) {
    let signal;
    const harness = makeHarness({ prepare: async (blob, value) => { signal = value; return prepared(); } });
    await harness.session.start(pngBlob());
    const worker = harness.workers[0], queued = worker.onmessage, id = worker.messages[0].message.id;
    if (action === 'timeout') [...harness.timers.values()][0]();
    else harness.session[action]();
    const changes = harness.changes.length;
    queued({ data: { type: 'result', id, found: true, text: '过期结果' } });
    assert.equal(harness.changes.length, changes);
    assert.equal(worker.terminated, 1);
    assert.equal(signal.aborted, true);
    assert.equal(harness.timers.size, 0);
    if (action === 'timeout') assert.match(harness.state.error, /超时（20 秒）/);
    if (action === 'stop') assert.equal(harness.state.busy, false);
  }
});

test('timeout includes clipboard wait and prevents deferred decoding', async () => {
  const pending = deferred();
  let preparedCount = 0, signal;
  const harness = makeHarness({ prepare: async () => { preparedCount++; return prepared(); } });
  const started = harness.session.start(value => { signal = value; return pending.promise; });
  [...harness.timers.values()][0]();
  assert.equal(signal.aborted, true);
  assert.match(harness.state.error, /超时/);
  pending.resolve(pngBlob());
  await started;
  assert.equal(preparedCount, 0);
  assert.equal(harness.workers.length, 0);
});

test('stopped or disposed pending image reads never create workers or late state updates', async () => {
  for (const action of ['stop', 'dispose']) {
    const pending = deferred();
    const harness = makeHarness({ prepare: () => pending.promise });
    const started = harness.session.start(pngBlob());
    harness.session[action]();
    const count = harness.changes.length;
    pending.resolve(prepared());
    await started;
    assert.equal(harness.workers.length, 0);
    assert.equal(harness.changes.length, count);
    assert.equal(harness.timers.size, 0);
  }
});

test('worker no-code, error and malformed results all terminate and provide Chinese guidance', async () => {
  for (const result of [{ found: false, text: '' }, { type: 'error', error: '故障' }, { found: true, text: 12 }]) {
    const harness = makeHarness();
    await harness.session.start(pngBlob());
    harness.workers[0].reply(result);
    assert.equal(harness.state.busy, false);
    assert.match(harness.state.error, /二维码|无效结果/);
    assert.equal(harness.workers[0].terminated, 1);
    assert.equal(harness.timers.size, 0);
  }
});

test('worker execution and message errors terminate and clear timeout', async () => {
  for (const method of ['onerror', 'onmessageerror']) {
    const harness = makeHarness();
    await harness.session.start(pngBlob());
    harness.workers[0][method]({ preventDefault() {} });
    assert.equal(harness.state.busy, false);
    assert.match(harness.state.error, /后台识别/);
    assert.equal(harness.workers[0].terminated, 1);
    assert.equal(harness.timers.size, 0);
  }
});

test('read, worker construction and postMessage failures clear request resources', async () => {
  for (const options of [
    { prepare: async () => { throw new QrReaderError('图片大小不能超过 20 MiB。'); } },
    { createWorker: () => { throw new Error('load failure'); } },
  ]) {
    const harness = makeHarness(options);
    await harness.session.start(pngBlob());
    assert.equal(harness.state.busy, false);
    assert.match(harness.state.error, /图片|后台/);
    assert.equal(harness.timers.size, 0);
  }
  let terminated = 0;
  const harness = makeHarness({ createWorker: () => ({
    terminate() { terminated++; }, postMessage() { throw new Error('clone failure'); },
  }) });
  await harness.session.start(pngBlob());
  assert.equal(terminated, 1);
  assert.equal(harness.timers.size, 0);
  assert.equal(harness.state.busy, false);
});

test('component bundles without files or a GUI and renders Chinese accessible controls and limits', () => {
  const React = require('react');
  const { renderToStaticMarkup } = require('react-dom/server');
  const bundle = esbuild.buildSync({
    entryPoints: [path.join(root, 'src/renderer/tools/QrReader.jsx')],
    bundle: true, write: false, platform: 'node', format: 'cjs', packages: 'external', jsx: 'automatic',
  }).outputFiles[0].text;
  const module = { exports: {} };
  vm.runInNewContext(bundle, { module, exports: module.exports, require, setTimeout, clearTimeout }, { timeout: 5000 });
  const html = renderToStaticMarkup(React.createElement(module.exports.default, { notify() {} }));
  for (const text of ['选择本地图片', '读取剪贴板图片', '停止识别', 'Ctrl+V', '20 MiB', '16,000,000', '支持反色', '每次仅识别一个二维码', '不会自动打开链接或执行内容', '二维码识别文本结果']) {
    assert.ok(html.includes(text), text);
  }
  assert.match(html, /tabindex="0"/);
  assert.match(html, /accept="image\/png,image\/jpeg,image\/webp/);
  assert.doesNotMatch(html, /<a\b/);
});
