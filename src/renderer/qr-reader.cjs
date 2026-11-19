const MAX_IMAGE_BYTES = 20 * 1024 * 1024;
const MAX_IMAGE_PIXELS = 16_000_000;
const TIMEOUT_MS = 20_000;
const PREVIEW_EDGE = 512;
const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp'];

class QrReaderError extends Error {}
const fail = message => { throw new QrReaderError(message); };

function checkDimensions(width, height) {
  if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width <= 0 || height <= 0) {
    fail('图片尺寸无效，请选择有效的 PNG / JPEG / WebP 图片。');
  }
  if (width > MAX_IMAGE_PIXELS / height) {
    fail('图片解码尺寸不能超过 1600 万像素（宽 × 高 ≤ 16,000,000），请先缩小图片。');
  }
}

function validateImageFile(file) {
  if (!file || !Number.isSafeInteger(file.size) || file.size <= 0) fail('图片为空或无效，请重新选择图片。');
  if (file.size > MAX_IMAGE_BYTES) fail('图片大小不能超过 20 MiB，请先压缩图片。');
  if (file.type && !IMAGE_TYPES.includes(file.type)) fail('仅支持本地 PNG / JPEG / WebP 图片。');
}

// Read container dimensions before invoking a browser decoder, to reject oversized compressed images.
function readImageDimensions(buffer, expectedMime = '') {
  const bytes = new Uint8Array(buffer);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const ascii = (at, text) => [...text].every((character, index) => bytes[at + index] === character.charCodeAt(0));
  let width, height, mime;
  if (bytes.length >= 33 && bytes[0] === 137 && ascii(1, 'PNG\r\n\x1a\n') && ascii(12, 'IHDR') && view.getUint32(8) === 13) {
    mime = 'image/png';
    width = view.getUint32(16);
    height = view.getUint32(20);
  } else if (bytes.length >= 4 && bytes[0] === 255 && bytes[1] === 216) {
    mime = 'image/jpeg';
    let offset = 2;
    const frames = new Set([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf]);
    while (offset < bytes.length) {
      if (bytes[offset++] !== 255) break;
      while (bytes[offset] === 255) offset++;
      const marker = bytes[offset++];
      if (marker === 0xda || marker === 0xd9) break;
      if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;
      if (offset + 2 > bytes.length) break;
      const length = view.getUint16(offset);
      if (length < 2 || offset + length > bytes.length) break;
      if (frames.has(marker) && length >= 8) {
        height = view.getUint16(offset + 3);
        width = view.getUint16(offset + 5);
        break;
      }
      offset += length;
    }
  } else if (bytes.length >= 20 && ascii(0, 'RIFF') && ascii(8, 'WEBP')) {
    mime = 'image/webp';
    const end = view.getUint32(4, true) + 8;
    if (end > bytes.length) fail('WebP 图片内容不完整，请重新选择图片。');
    const uint24 = at => bytes[at] | (bytes[at + 1] << 8) | (bytes[at + 2] << 16);
    for (let offset = 12; offset + 8 <= end;) {
      const length = view.getUint32(offset + 4, true);
      const data = offset + 8;
      if (data + length > end) break;
      if (ascii(offset, 'VP8X') && length >= 10) {
        width = uint24(data + 4) + 1;
        height = uint24(data + 7) + 1;
        break;
      }
      if (ascii(offset, 'VP8L') && length >= 5 && bytes[data] === 0x2f) {
        const packed = view.getUint32(data + 1, true);
        width = (packed & 0x3fff) + 1;
        height = ((packed >>> 14) & 0x3fff) + 1;
        break;
      }
      if (ascii(offset, 'VP8 ') && length >= 10 && ascii(data + 3, '\x9d\x01\x2a')) {
        width = view.getUint16(data + 6, true) & 0x3fff;
        height = view.getUint16(data + 8, true) & 0x3fff;
        break;
      }
      offset = data + length + (length % 2);
    }
  }
  if (!mime || (expectedMime && expectedMime !== mime)) fail('图片内容与格式不符，仅支持有效的 PNG / JPEG / WebP 图片。');
  checkDimensions(width, height);
  return { width, height, mime };
}

function clipboardImageBlob(value) {
  if (value == null) fail('剪贴板中没有图片，请复制图片后重试，或选择本地图片。');
  if (value.mime !== 'image/png' || typeof value.base64 !== 'string' || !value.base64.length) {
    fail('剪贴板图片格式无效，请重新复制图片。');
  }
  const text = value.base64;
  if (text.length > Math.ceil(MAX_IMAGE_BYTES / 3) * 4) fail('剪贴板图片大小不能超过 20 MiB。');
  if (text.length % 4 || !/^[A-Za-z0-9+/]+={0,2}$/.test(text)) {
    fail('剪贴板图片编码无效，请重新复制图片。');
  }
  const size = text.length / 4 * 3 - (text.endsWith('==') ? 2 : text.endsWith('=') ? 1 : 0);
  if (size > MAX_IMAGE_BYTES) fail('剪贴板图片大小不能超过 20 MiB。');
  let decoded;
  try { decoded = atob(text); } catch { fail('剪贴板图片编码无效，请重新复制图片。'); }
  const bytes = new Uint8Array(size);
  for (let index = 0; index < size; index++) bytes[index] = decoded.charCodeAt(index);
  return new Blob([bytes], { type: 'image/png' });
}

function checkActive(signal) {
  if (signal.aborted) fail('识别已停止。');
}

function loadHtmlImage(blob, signal, env) {
  return new Promise((resolve, reject) => {
    const image = new env.Image();
    const url = env.URL.createObjectURL(blob);
    let released = false;
    const release = () => {
      if (released) return;
      released = true;
      image.onload = null;
      image.onerror = null;
      signal.removeEventListener('abort', abort);
      image.removeAttribute('src');
      env.URL.revokeObjectURL(url);
    };
    const abort = () => { release(); reject(new QrReaderError('识别已停止。')); };
    image.onload = () => resolve({ image, release });
    image.onerror = () => { release(); reject(new QrReaderError('无法解码图片，请选择有效且清晰完整的图片。')); };
    signal.addEventListener('abort', abort, { once: true });
    if (signal.aborted) abort();
    else {
      try { image.src = url; }
      catch { release(); reject(new QrReaderError('无法读取图片，请重新选择图片。')); }
    }
  });
}

async function prepareImage(blob, signal, env = globalThis) {
  validateImageFile(blob);
  checkActive(signal);
  const buffer = await blob.arrayBuffer();
  checkActive(signal);
  readImageDimensions(buffer, blob.type);
  let image, release;
  const canvases = [];
  try {
    if (typeof env.createImageBitmap === 'function') {
      try {
        image = await env.createImageBitmap(blob);
        release = () => image.close();
      } catch {
        checkActive(signal);
        // Some supported browser image formats still require HTMLImageElement decoding.
      }
    }
    checkActive(signal);
    if (!image) ({ image, release } = await loadHtmlImage(blob, signal, env));
    checkActive(signal);
    const width = image.naturalWidth ?? image.width;
    const height = image.naturalHeight ?? image.height;
    checkDimensions(width, height);
    const canvas = env.document.createElement('canvas');
    canvases.push(canvas);
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d', { willReadFrequently: true });
    if (!context) fail('当前环境不支持图片画布，请重启桌面应用后重试。');
    context.fillStyle = '#ffffff';
    context.fillRect(0, 0, width, height);
    context.drawImage(image, 0, 0, width, height);
    const pixels = context.getImageData(0, 0, width, height).data;
    const thumbnail = env.document.createElement('canvas');
    canvases.push(thumbnail);
    const scale = Math.min(1, PREVIEW_EDGE / Math.max(width, height));
    thumbnail.width = Math.max(1, Math.round(width * scale));
    thumbnail.height = Math.max(1, Math.round(height * scale));
    const previewContext = thumbnail.getContext('2d');
    if (!previewContext) fail('无法创建图片预览，请重试。');
    previewContext.drawImage(canvas, 0, 0, thumbnail.width, thumbnail.height);
    return { width, height, pixels, preview: thumbnail.toDataURL('image/png') };
  } finally {
    if (release) release();
    for (const canvas of canvases) { canvas.width = 0; canvas.height = 0; }
  }
}

function validatePixels(width, height, pixels) {
  checkDimensions(width, height);
  if (!(pixels instanceof Uint8ClampedArray) || pixels.length !== width * height * 4) {
    fail('图片像素数据无效，请重新选择图片。');
  }
}

// A session owns the generation, timeout, abort signal and worker for every input source.
function createQrReaderSession({ createWorker, onChange, prepare = prepareImage, setTimer = setTimeout, clearTimer = clearTimeout }) {
  let generation = 0;
  let active = null;
  let disposed = false;
  const isCurrent = request => !disposed && active === request && request.id === generation;
  function release(request) {
    if (!request) return;
    clearTimer(request.timer);
    request.controller.abort();
    if (request.worker) {
      request.worker.onmessage = null;
      request.worker.onerror = null;
      request.worker.onmessageerror = null;
      request.worker.terminate();
      request.worker = null;
    }
  }
  function finish(request, patch) {
    if (!isCurrent(request)) return;
    active = null;
    release(request);
    onChange({ busy: false, ...patch });
  }
  async function start(source, name = '图片') {
    if (disposed) return;
    generation++;
    release(active);
    const request = { id: generation, controller: new AbortController(), worker: null, timer: null };
    active = request;
    onChange({ busy: true, error: '', text: '', preview: '', imageName: name, status: '正在读取图片…' });
    request.timer = setTimer(() => finish(request, {
      error: '读取或识别超时（20 秒），已停止后台任务。请缩小图片并保留清晰完整的二维码后重试。', status: '识别超时。',
    }), TIMEOUT_MS);
    try {
      const blob = typeof source === 'function' ? await source(request.controller.signal) : source;
      if (!isCurrent(request)) return;
      const prepared = await prepare(blob, request.controller.signal);
      if (!isCurrent(request)) return;
      validatePixels(prepared.width, prepared.height, prepared.pixels);
      onChange({ preview: prepared.preview, status: `正在后台识别（${prepared.width} × ${prepared.height} 像素）…` });
      const worker = createWorker();
      request.worker = worker;
      worker.onmessage = event => {
        if (!isCurrent(request) || event.data?.id !== request.id) return;
        const result = event.data;
        if (result.type === 'error') {
          finish(request, { error: '二维码识别失败，请使用清晰完整的图片重试。', status: '识别失败。' });
        } else if (result.type !== 'result' || typeof result.found !== 'boolean' || (result.found && typeof result.text !== 'string')) {
          finish(request, { error: '后台识别返回了无效结果，请重新选择图片。', status: '识别失败。' });
        } else if (result.found) {
          finish(request, { text: result.text, error: '', status: '已识别 1 个二维码。结果仅作为文本显示。' });
        } else {
          finish(request, { error: '未识别到二维码，请使用清晰、完整且留有边缘空白的图片；多个码请分别裁剪后识别。', status: '未找到二维码。' });
        }
      };
      worker.onerror = event => {
        event.preventDefault?.();
        finish(request, { error: '后台识别失败，请确认二维码识别组件已正确构建，或换一张清晰完整的图片。', status: '识别失败。' });
      };
      worker.onmessageerror = () => finish(request, { error: '无法读取后台识别结果，请重新选择图片。', status: '识别失败。' });
      worker.postMessage({ type: 'decode', id: request.id, width: prepared.width, height: prepared.height, pixels: prepared.pixels }, [prepared.pixels.buffer]);
    } catch (error) {
      finish(request, {
        error: error instanceof QrReaderError ? error.message : '读取或识别失败，请选择有效且清晰完整的 PNG / JPEG / WebP 图片，并确认后台识别组件已构建。',
        status: '识别失败。',
      });
    }
  }
  return {
    start,
    stop() {
      generation++;
      release(active);
      active = null;
      if (!disposed) onChange({ busy: false, error: '', text: '', status: '已停止识别。' });
    },
    dispose() {
      disposed = true;
      generation++;
      release(active);
      active = null;
    },
  };
}

module.exports = {
  MAX_IMAGE_BYTES, MAX_IMAGE_PIXELS, TIMEOUT_MS, PREVIEW_EDGE, QrReaderError,
  checkDimensions, validateImageFile, readImageDimensions, clipboardImageBlob,
  prepareImage, validatePixels, createQrReaderSession,
};
