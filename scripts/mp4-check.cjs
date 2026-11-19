'use strict';

// Run explicitly and serially: this briefly records the real desktop. No screenshots,
// traces, videos, source names, or media bytes are retained in tests/artifacts.
const { _electron: electron } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');

const root = path.resolve(__dirname, '..');
const artifacts = path.join(root, 'tests', 'artifacts');
const resultPath = path.join(artifacts, 'mp4-result.json');
const captureMs = 2400;
const captureLimitMs = 12000;
let desktop, desktopProcess, page, temporary, recordingsDir;
let stage = 'setup';
const sessions = new Set();
const result = { success: false, packaged: Boolean(process.env.DEVDESK_EXECUTABLE), recordings: [], checks: [], rendererErrorCount: 0 };

function within(promise, ms, label) {
  let timer;
  return Promise.race([promise, new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${label} timed out`)), ms);
  })]).finally(() => clearTimeout(timer));
}

// Inspect actual sample descriptions, not a substring such as the 'avc1' ftyp brand.
function mp4Boxes(bytes, start = 0, end = bytes.length) {
  const boxes = [];
  while (start < end) {
    assert.ok(end - start >= 8, 'complete MP4 box header');
    let size = bytes.readUInt32BE(start), header = 8;
    if (size === 1) {
      assert.ok(end - start >= 16, 'complete extended MP4 box header');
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
  assert.equal(bytes.toString('ascii', 4, 8), 'ftyp', 'MP4 ftyp signature');
  const children = box => mp4Boxes(bytes, box.payload, box.end);
  const required = (boxes, type) => {
    const box = boxes.find(item => item.type === type);
    assert.ok(box, `MP4 contains ${type}`);
    return box;
  };
  const top = mp4Boxes(bytes);
  assert.ok(top.some(box => box.type === 'mdat' && box.end > box.payload), 'MP4 has media data');
  const tracks = children(required(top, 'moov')).filter(box => box.type === 'trak');
  let videoTracks = 0, audioTracks = 0;
  for (const track of tracks) {
    const media = children(required(children(track), 'mdia'));
    const handler = required(media, 'hdlr');
    assert.ok(handler.end - handler.payload >= 12, 'MP4 handler is complete');
    const type = bytes.toString('ascii', handler.payload + 8, handler.payload + 12);
    if (type === 'soun') audioTracks++;
    if (type !== 'vide') continue;
    videoTracks++;
    const table = children(required(children(required(media, 'minf')), 'stbl'));
    const stsd = required(table, 'stsd');
    assert.ok(stsd.end - stsd.payload >= 8, 'MP4 sample descriptions are complete');
    const entries = mp4Boxes(bytes, stsd.payload + 8, stsd.end);
    assert.equal(entries.length, bytes.readUInt32BE(stsd.payload + 4));
    assert.ok(entries.length > 0, 'MP4 video sample description exists');
    for (const entry of entries) {
      assert.equal(entry.type, 'avc1', 'MP4 sample entry is H.264, not VP9 renamed to MP4');
      assert.ok(entry.end - entry.payload >= 78, 'complete AVC visual sample entry');
      const config = required(mp4Boxes(bytes, entry.payload + 78, entry.end), 'avcC');
      assert.ok(config.end - config.payload >= 7, 'AVC decoder configuration is present');
      assert.equal(bytes[config.payload], 1, 'AVC configuration version');
      assert.ok((bytes[config.payload + 5] & 31) > 0, 'AVC sequence parameter set exists');
    }
  }
  assert.equal(videoTracks, 1, 'one MP4 video track');
  assert.equal(audioTracks, 0, 'MP4 contains no audio track');
  return { container: 'mp4', codec: 'avc1', avcConfiguration: true, videoTracks, audioTracks };
}

// Only descend into EBML metadata containers; never treat encoded frames as tags.
function ebmlElements(bytes, start = 0, end = bytes.length) {
  function vint(offset, id) {
    assert.ok(offset < end && bytes[offset] !== 0, 'valid EBML variable integer');
    let width = 1, marker = 0x80;
    while (!(bytes[offset] & marker)) { marker >>= 1; width++; }
    assert.ok(width <= (id ? 4 : 8) && offset + width <= end, 'complete EBML integer');
    let value = BigInt(id ? bytes[offset] : bytes[offset] & (marker - 1));
    for (let i = 1; i < width; i++) value = (value << 8n) | BigInt(bytes[offset + i]);
    return { width, value, unknown: !id && value === (1n << BigInt(7 * width)) - 1n };
  }
  const elements = [];
  while (start < end) {
    const id = vint(start, true);
    const size = vint(start + id.width, false);
    const payload = start + id.width + size.width;
    assert.ok(size.unknown || size.value <= BigInt(end - payload), 'EBML element fits file');
    const stop = size.unknown ? end : payload + Number(size.value);
    elements.push({ id: Number(id.value), payload, end: stop });
    start = stop;
  }
  return elements;
}

function inspectWebm(bytes) {
  assert.equal(bytes.subarray(0, 4).toString('hex'), '1a45dfa3', 'WebM EBML signature');
  const children = element => ebmlElements(bytes, element.payload, element.end);
  const required = (elements, id) => {
    const element = elements.find(item => item.id === id);
    assert.ok(element, `WebM metadata ${id.toString(16)} exists`);
    return element;
  };
  const text = element => bytes.toString('utf8', element.payload, element.end);
  const top = ebmlElements(bytes);
  assert.equal(text(required(children(required(top, 0x1a45dfa3)), 0x4282)), 'webm');
  const segment = children(required(top, 0x18538067));
  assert.ok(segment.some(element => element.id === 0x1f43b675 && element.end > element.payload), 'WebM has a media cluster');
  const entries = children(required(segment, 0x1654ae6b)).filter(element => element.id === 0xae);
  let videoTracks = 0, audioTracks = 0, codec;
  for (const entry of entries) {
    const fields = children(entry);
    const type = required(fields, 0x83);
    assert.ok(type.end - type.payload >= 1 && type.end - type.payload <= 4, 'bounded WebM track type');
    const value = bytes.readUIntBE(type.payload, type.end - type.payload);
    if (value === 2) audioTracks++;
    if (value === 1) {
      videoTracks++;
      codec = text(required(fields, 0x86));
      assert.match(codec, /^V_(VP8|VP9|AV1)$/, 'native WebM video codec');
    }
  }
  assert.equal(videoTracks, 1, 'one WebM video track');
  assert.equal(audioTracks, 0, 'WebM contains no audio track');
  return { container: 'webm', codec, videoTracks, audioTracks };
}

async function installMediaObserver() {
  await page.evaluate(limit => {
    const media = navigator.mediaDevices;
    const originalDisplay = media.getDisplayMedia;
    const OriginalRecorder = window.MediaRecorder;
    const observer = { captures: [], recorders: [], disposed: false, expired: false };
    window.__mp4Check = observer;
    // These are transparent observers: the application still calls the native APIs
    // with its original arguments, original screen stream and native recorder.
    media.getDisplayMedia = async function (...args) {
      const item = { audioRequested: args[0]?.audio, stream: null, timer: null };
      observer.captures.push(item);
      const stream = await Reflect.apply(originalDisplay, this, args);
      item.stream = stream;
      item.tracks = stream.getTracks();
      item.audioTracks = stream.getAudioTracks().length;
      item.videoTracks = stream.getVideoTracks().length;
      const settings = stream.getVideoTracks()[0]?.getSettings() || {};
      item.settings = { width: settings.width, height: settings.height, displaySurface: settings.displaySurface };
      if (observer.disposed) {
        item.tracks.forEach(track => track.stop());
        throw new Error('Test ended before display capture became ready');
      }
      item.timer = setTimeout(() => {
        if (!item.tracks.some(track => track.readyState === 'live')) return;
        observer.expired = true;
        for (const rec of observer.recorders) {
          if (rec.stream === stream && rec.recorder.state !== 'inactive') {
            try { rec.recorder.stop(); } catch (_) { /* tracks are always stopped below */ }
          }
        }
        item.tracks.forEach(track => track.stop());
      }, limit);
      return stream;
    };
    window.MediaRecorder = new Proxy(OriginalRecorder, {
      construct(Target, args) {
        const recorder = Reflect.construct(Target, args);
        const item = {
          recorder, stream: args[0], requestedMime: args[1]?.mimeType, actualMime: recorder.mimeType,
          audioTracks: args[0].getAudioTracks().length, chunks: 0, bytes: 0, starts: 0, stops: 0,
          startedAt: null, stoppedAt: null, errors: 0,
        };
        observer.recorders.push(item);
        recorder.addEventListener('start', () => { item.starts++; item.startedAt = performance.now(); });
        recorder.addEventListener('stop', () => { item.stops++; item.stoppedAt = performance.now(); });
        recorder.addEventListener('error', () => { item.errors++; });
        recorder.addEventListener('dataavailable', event => {
          if (event.data.size) { item.chunks++; item.bytes += event.data.size; }
        });
        return recorder;
      },
    });
    observer.dispose = () => {
      observer.disposed = true;
      for (const item of observer.recorders) {
        if (item.recorder.state !== 'inactive') {
          try { item.recorder.stop(); } catch (_) { /* still release every track */ }
        }
      }
      for (const item of observer.captures) {
        clearTimeout(item.timer);
        item.tracks?.forEach(track => track.stop());
      }
      media.getDisplayMedia = originalDisplay;
      window.MediaRecorder = OriginalRecorder;
    };
  }, captureLimitMs);
}

const current = () => page.locator('.tool-view:not([hidden])');
const startButton = () => current().getByRole('button', { name: '选择保存位置并开始录屏', exact: true });
const nav = name => page.locator('.nav-item', { hasText: name }).click();

async function idle() {
  await startButton().waitFor();
  await page.waitForFunction(() => {
    const view = document.querySelector('.tool-view:not([hidden])');
    return view?.querySelector('select[aria-label="录屏格式"]')?.disabled === false &&
      [...view.querySelectorAll('[role="status"]')].some(node => node.textContent === '就绪');
  });
  assert.equal(await startButton().isEnabled(), true, 'recording UI is ready again');
}

async function saveDialog(canceled, filePath) {
  await desktop.evaluate((_, answer) => { globalThis.__mp4Dialog.answer = answer; }, { canceled, filePath });
}

async function dialogCalls() {
  return desktop.evaluate(() => globalThis.__mp4Dialog.calls);
}

async function directStart(format) {
  const reply = await page.evaluate(value => window.devdesk.recordingStart({ format: value }), format);
  if (reply?.id) sessions.add(reply.id);
  return reply;
}

async function abortSession(id) {
  await page.evaluate(value => window.devdesk.recordingAbort({ id: value }), id);
  sessions.delete(id);
}

async function assertNoSession(format) {
  // A new start must reach the canceled dialog, not fail with 'already recording'.
  // This checks the real main-process session/dialog locks without private IPC hooks.
  await saveDialog(true);
  const count = (await dialogCalls()).length;
  const reply = await directStart(format);
  try { assert.equal(reply.canceled, true, 'no main-process session or dialog lock leaked'); }
  finally { if (reply.id) await abortSession(reply.id); }
  assert.equal((await dialogCalls()).length, count + 1);
}

async function canceledUi(format) {
  await saveDialog(true, path.join(recordingsDir, `canceled.${format}`));
  const before = await page.evaluate(() => ({ captures: window.__mp4Check.captures.length, recorders: window.__mp4Check.recorders.length }));
  const count = (await dialogCalls()).length;
  await startButton().click();
  await desktop.evaluate(async (_, expected) => {
    // Dialog stub runs in the main process, independently of the UI update.
    const deadline = Date.now() + 5000;
    while (globalThis.__mp4Dialog.calls.length < expected) {
      if (Date.now() > deadline) throw new Error('UI did not request a save dialog');
      await new Promise(resolve => setTimeout(resolve, 20));
    }
  }, count + 1);
  await idle();
  assert.deepEqual(await page.evaluate(() => ({ captures: window.__mp4Check.captures.length, recorders: window.__mp4Check.recorders.length })), before, 'canceling save never requests desktop media');
  assert.deepEqual(fs.readdirSync(recordingsDir), [], 'cancel leaves no recording file');
  await assertNoSession(format);
  result.checks.push(`${format}: UI save cancellation leaves no capture, file or session`);
}

async function decodeFile(bytes, format) {
  return page.evaluate(async ({ base64, format }) => {
    const binary = atob(base64);
    const data = Uint8Array.from(binary, char => char.charCodeAt(0));
    const url = URL.createObjectURL(new Blob([data], { type: `video/${format}` }));
    const video = document.createElement('video');
    video.muted = true; video.preload = 'auto'; video.playsInline = true;
    // Keep playback on the active page, but never draw or export desktop pixels.
    video.style.cssText = 'position:fixed;left:0;bottom:0;width:160px;height:90px;pointer-events:none;z-index:2147483647';
    video.setAttribute('aria-hidden', 'true');
    document.body.appendChild(video);
    function event(name, action) {
      return new Promise((resolve, reject) => {
        const cleanup = () => { clearTimeout(timer); video.removeEventListener(name, success); video.removeEventListener('error', failure); };
        const success = () => { cleanup(); resolve(); };
        const failure = () => { cleanup(); reject(new Error(`Video decode error ${video.error?.code || 0}`)); };
        const timer = setTimeout(() => { cleanup(); reject(new Error(`Video ${name} timeout`)); }, 10000);
        video.addEventListener(name, success, { once: true });
        video.addEventListener('error', failure, { once: true });
        try { action(); } catch (error) { cleanup(); reject(error); }
      });
    }
    let frameCallback, playbackTimer;
    try {
      await event('loadeddata', () => { video.src = url; video.load(); });
      const initialDurationFinite = Number.isFinite(video.duration);
      // Streaming WebM may omit Duration. Let Chromium discover the real end by
      // seeking; do not patch the file or replace duration with elapsed wall time.
      if (!Number.isFinite(video.duration)) await event('seeked', () => { video.currentTime = 1e10; });
      if (!Number.isFinite(video.duration) || video.duration <= 0) throw new Error('Decoded duration must be finite and positive');
      const duration = video.duration;
      if (!(video.videoWidth > 0 && video.videoHeight > 0)) throw new Error('Decoded dimensions must be positive');
      const seekTarget = Math.min(0.75, duration / 2);
      await event('seeked', () => { video.currentTime = seekTarget; });
      if (video.readyState < 2 || Math.abs(video.currentTime - seekTarget) > 0.2) throw new Error('Seek did not decode the target frame');
      let presentedFrames = 0;
      if (typeof video.requestVideoFrameCallback === 'function') {
        frameCallback = video.requestVideoFrameCallback(() => { presentedFrames++; });
      }
      const progressed = new Promise((resolve, reject) => {
        const deadline = performance.now() + 10000;
        const target = seekTarget + Math.min(0.15, (duration - seekTarget) / 2);
        playbackTimer = setInterval(() => {
          if (video.error || performance.now() > deadline) { clearInterval(playbackTimer); reject(new Error('Video playback did not decode/progress')); }
          else if (video.currentTime >= target && (frameCallback === undefined || presentedFrames > 0)) { clearInterval(playbackTimer); resolve(); }
        }, 25);
      });
      await Promise.all([video.play(), progressed]);
      const audioTracks = video.audioTracks ? video.audioTracks.length : null;
      const audioDecodedBytes = Number(video.webkitAudioDecodedByteCount || 0);
      if ((audioTracks !== null && audioTracks !== 0) || audioDecodedBytes !== 0) throw new Error('Playback unexpectedly contains audio');
      return {
        width: video.videoWidth, height: video.videoHeight, duration, initialDurationFinite,
        loadeddata: true, seeked: true, playbackProgress: video.currentTime - seekTarget,
        presentedFrames, decodedFrames: video.getVideoPlaybackQuality?.().totalVideoFrames ?? null,
        playbackAudioTracks: audioTracks, audioDecodedBytes,
      };
    } finally {
      clearInterval(playbackTimer);
      if (frameCallback !== undefined) video.cancelVideoFrameCallback(frameCallback);
      video.pause(); video.removeAttribute('src'); video.load(); video.remove(); URL.revokeObjectURL(url);
      data.fill(0);
    }
  }, { base64: bytes.toString('base64'), format });
}

async function recordUi(format) {
  // Extensionless destination also exercises IPC extension selection, not only UI text.
  const destination = path.join(recordingsDir, `ui-${format}`);
  const output = `${destination}.${format}`;
  await saveDialog(false, destination);
  const index = await page.evaluate(() => window.__mp4Check.recorders.length);
  const calls = (await dialogCalls()).length;
  let bytes;
  try {
    await startButton().click();
    await current().getByRole('button', { name: '停止并保存', exact: true }).waitFor();
    await page.waitForFunction(i => window.__mp4Check.recorders[i]?.startedAt !== null && window.__mp4Check.recorders[i]?.starts === 1, index);
    assert.equal(await current().getByLabel('录屏格式', { exact: true }).isDisabled(), true);
    await nav('时间转换');
    await page.waitForFunction(({ index, captureMs }) => {
      const item = window.__mp4Check.recorders[index];
      return item?.recorder.state === 'recording' && performance.now() - item.startedAt >= captureMs;
    }, { index, captureMs });
    const away = await page.evaluate(i => {
      const observer = window.__mp4Check, item = observer.recorders[i];
      return { count: observer.recorders.length, state: item.recorder.state, stops: item.stops, live: item.stream.getVideoTracks().every(track => track.readyState === 'live') };
    }, index);
    assert.deepEqual(away, { count: index + 1, state: 'recording', stops: 0, live: true }, 'same native recorder survives leaving the capture page');
    await nav('截图与录屏');
    await current().getByRole('button', { name: '停止并保存', exact: true }).click();
    await idle();
    await page.waitForFunction(expected => document.querySelector('.tool-view:not([hidden])')?.textContent.includes(`最近文件：${expected}`), output);
    assert.equal(await current().getByRole('alert').count(), 0, 'no capture/write error in UI');
    const observed = await page.evaluate(i => {
      const observer = window.__mp4Check, rec = observer.recorders[i], capture = observer.captures[i];
      return {
        recorderCount: observer.recorders.length, captureCount: observer.captures.length,
        expired: observer.expired, requestedMime: rec.requestedMime, actualMime: rec.recorder.mimeType,
        starts: rec.starts, stops: rec.stops, errors: rec.errors, chunks: rec.chunks, bytes: rec.bytes,
        elapsedMs: rec.stoppedAt - rec.startedAt, state: rec.recorder.state,
        audioRequested: capture.audioRequested, capturedAudioTracks: capture.audioTracks,
        recordedAudioTracks: rec.audioTracks, videoTracks: capture.videoTracks, settings: capture.settings,
        tracksEnded: capture.tracks.every(track => track.readyState === 'ended'),
      };
    }, index);
    assert.equal(observed.recorderCount, index + 1, 'no recorder recreation across navigation');
    assert.equal(observed.captureCount, index + 1, 'exactly one real getDisplayMedia call per recording');
    assert.equal(observed.expired, false, 'short-capture safety deadline did not fire');
    assert.equal(observed.starts, 1); assert.equal(observed.stops, 1); assert.equal(observed.errors, 0);
    assert.equal(observed.state, 'inactive'); assert.equal(observed.tracksEnded, true);
    assert.ok(observed.elapsedMs >= captureMs && observed.elapsedMs < captureLimitMs, 'recorded real desktop for at least two seconds, briefly');
    assert.equal(observed.audioRequested, false); assert.equal(observed.capturedAudioTracks, 0);
    assert.equal(observed.recordedAudioTracks, 0); assert.equal(observed.videoTracks, 1);
    if (observed.settings.displaySurface) assert.equal(observed.settings.displaySurface, 'monitor', 'screen source, not a window');
    if (format === 'mp4') {
      assert.equal(observed.requestedMime, 'video/mp4;codecs=avc1');
      assert.match(observed.actualMime, /^video\/mp4;codecs="?avc1(?:[.;,"\s]|$)/i);
    } else assert.match(observed.actualMime, /^video\/webm(?:;|$)/i);
    const dialog = (await dialogCalls()).slice(calls);
    assert.equal(dialog.length, 1, 'UI requested exactly one save dialog');
    assert.equal(dialog[0].extension, `.${format}`);
    assert.deepEqual(dialog[0].filters, [format]);
    assert.deepEqual(fs.readdirSync(recordingsDir), [path.basename(output)], 'only the expected recording file exists');
    bytes = fs.readFileSync(output);
    assert.ok(bytes.length > 1000, 'nonempty real recording');
    assert.equal(bytes.length, observed.bytes, 'all native chunks were written, including final chunk');
    const container = format === 'mp4' ? inspectMp4(bytes) : inspectWebm(bytes);
    const decoded = await decodeFile(bytes, format);
    if (observed.settings.width) assert.equal(decoded.width, observed.settings.width);
    if (observed.settings.height) assert.equal(decoded.height, observed.settings.height);
    assert.ok(decoded.duration > 0 && Number.isFinite(decoded.duration));
    await assertNoSession(format);
    result.recordings.push({ format, bytes: bytes.length, ...container, ...decoded, nativeMime: observed.actualMime, elapsedMs: observed.elapsedMs, chunks: observed.chunks, tracksEnded: true, navigationUninterrupted: true });
    result.checks.push(`${format}: native screen capture, tab continuity, correct extension/container, silent decode/seek/playback`);
  } finally {
    bytes?.fill(0);
    // On a recording failure the outer finally first stops capture/closes handles.
    // A successfully closed recording can be removed immediately, before the next test.
    try { fs.rmSync(output, { force: true }); } catch (_) { /* outer finally retries after process exit */ }
  }
}

async function rejectionChecks() {
  stage = 'invalid formats';
  await saveDialog(true);
  const count = (await dialogCalls()).length;
  for (const format of ['avi', '', '__proto__', 42]) {
    await assert.rejects(() => directStart(format), /不支持的录屏格式/);
  }
  assert.equal((await dialogCalls()).length, count, 'invalid formats rejected before opening a dialog');
  assert.deepEqual(fs.readdirSync(recordingsDir), []);
  result.checks.push('invalid formats rejected by preload IPC before dialog/file creation');

  for (const format of ['mp4', 'webm']) {
    stage = `${format} extension rejection`;
    const other = format === 'mp4' ? 'webm' : 'mp4';
    const wrong = path.join(recordingsDir, `wrong-${format}.${other}`);
    await saveDialog(false, wrong);
    await assert.rejects(() => directStart(format), /扩展名/);
    assert.equal(fs.existsSync(wrong), false, 'extension mismatch creates no file');
    await assertNoSession(format);

    stage = `${format} first-chunk rejection`;
    const output = path.join(recordingsDir, `wrong-header.${format}`);
    await saveDialog(false, output);
    const session = await directStart(format);
    assert.ok(session.id, 'header test has a real IPC session');
    try {
      // These 12-byte signatures are test metadata, not desktop frames. Each is
      // recognized as the opposite format by the main process's header validator.
      const wrongHeader = format === 'mp4' ? Buffer.from('1a45dfa30000000000000000', 'hex') : Buffer.from('0000000c6674797069736f6d', 'hex');
      await assert.rejects(() => page.evaluate(payload => window.devdesk.recordingChunk(payload), { id: session.id, base64: wrongHeader.toString('base64') }), /数据与所选格式不一致/);
      assert.equal(fs.existsSync(output), false, 'unstarted recording never creates or truncates the destination');
      const staged = fs.readdirSync(recordingsDir).filter(name => name.startsWith('.devdesk-recording-'));
      assert.equal(staged.length, 1);
      assert.equal(fs.statSync(path.join(recordingsDir, staged[0])).size, 0, 'foreign first chunk was not written');
    } finally { await abortSession(session.id); }
    assert.equal(fs.existsSync(output), false, 'aborted empty session file removed');
    await assertNoSession(format);
    result.checks.push(`${format}: wrong extension and opposite-format first chunk rejected without retained file/session`);
    stage = `${format} preserve existing file on empty abort`;
    const existing = path.join(recordingsDir, `existing.${format}`);
    const original = Buffer.from('synthetic existing recording must survive canceled startup');
    fs.writeFileSync(existing, original);
    await saveDialog(false, existing);
    const empty = await directStart(format);
    assert.deepEqual(fs.readFileSync(existing), original, 'choosing destination does not truncate existing file');
    await abortSession(empty.id);
    assert.deepEqual(fs.readFileSync(existing), original, 'empty abort preserves existing file');
    fs.rmSync(existing);
    assert.equal(fs.readdirSync(recordingsDir).length, 0, 'staging file removed after empty abort');
    result.checks.push(`${format}: canceled startup preserves the existing destination`);
  }
}

async function run() {
  fs.mkdirSync(artifacts, { recursive: true });
  temporary = fs.mkdtempSync(path.join(os.tmpdir(), 'devdesk-mp4-check-'));
  const profile = path.join(temporary, 'profile');
  recordingsDir = path.join(temporary, 'recordings');
  fs.mkdirSync(profile); fs.mkdirSync(recordingsDir);
  const args = process.env.DEVDESK_EXECUTABLE ? [] : [root];
  if (process.env.DEVDESK_TEST_SCALE) {
    const scale = Number(process.env.DEVDESK_TEST_SCALE);
    assert.ok(Number.isFinite(scale) && scale > 0, 'DEVDESK_TEST_SCALE must be positive');
    args.push(`--force-device-scale-factor=${scale}`);
  }
  if (process.env.DEVDESK_LOW_MEMORY === '1') args.push('--disable-gpu', '--js-flags=--max-old-space-size=256');
  stage = 'launch';
  desktop = await electron.launch({ executablePath: process.env.DEVDESK_EXECUTABLE || require('electron'), args, timeout: 30000, env: { ...process.env, ELECTRON_RUN_AS_NODE: undefined, DEVDESK_TEST_DATA: profile } });
  desktopProcess = desktop.process();
  // Install before any test UI action. Unplanned dialogs cancel rather than reaching
  // the user's desktop; message boxes are also trapped so failures cannot block cleanup.
  await desktop.evaluate(({ dialog }) => {
    const state = { answer: { canceled: true }, calls: [], messageBoxes: 0 };
    globalThis.__mp4Dialog = state;
    dialog.showSaveDialog = async (...args) => {
      const options = args[args.length - 1];
      state.calls.push({ extension: /\.[^.\\/]+$/.exec(options.defaultPath || '')?.[0], filters: (options.filters || []).flatMap(filter => filter.extensions) });
      return { ...state.answer };
    };
    dialog.showMessageBox = async () => { state.messageBoxes++; return { response: 0, checkboxChecked: false }; };
  });
  page = await desktop.firstWindow();
  page.setDefaultTimeout(15000);
  page.on('pageerror', () => { result.rendererErrorCount++; });
  await page.waitForSelector('.app-shell');
  assert.equal(path.resolve((await page.evaluate(() => window.devdesk.info())).dataDir), path.resolve(profile), 'isolated app data directory');
  assert.equal(path.resolve(await desktop.evaluate(({ app }) => app.getPath('userData'))), path.join(profile, 'runtime'), 'isolated Chromium profile');
  await installMediaObserver();
  stage = 'select screen through UI';
  await nav('截图与录屏');
  assert.equal(await current().getByLabel('录屏格式', { exact: true }).inputValue(), 'mp4', 'MP4 is the untouched UI default');
  await current().getByRole('button', { name: '读取屏幕 / 窗口', exact: true }).click();
  const group = current().getByRole('group', { name: '屏幕与窗口来源', exact: true });
  await group.waitFor();
  // UI buttons expose names rather than source IDs. Match a unique screen name to
  // the real capturer's ID metadata; never silently fall back to a window source.
  const screens = await desktop.evaluate(async ({ desktopCapturer }) => (await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: 0, height: 0 } })).map(source => ({ id: source.id, name: source.name })));
  const titles = await group.getByRole('button').evaluateAll(buttons => buttons.map(button => button.title));
  const screen = screens.find(source => source.id.startsWith('screen:') && titles.filter(title => title === source.name).length === 1);
  assert.ok(screen, 'a uniquely identifiable screen source is available in the UI');
  const sourceButton = group.getByRole('button').nth(titles.indexOf(screen.name));
  await sourceButton.click();
  assert.equal(await sourceButton.getAttribute('aria-pressed'), 'true');
  result.checks.push('untouched MP4 default; real screen selected via source UI');
  for (const format of ['mp4', 'webm']) {
    if (format === 'webm') await current().getByLabel('录屏格式', { exact: true }).selectOption('webm');
    assert.equal(await current().getByLabel('录屏格式', { exact: true }).inputValue(), format);
    stage = `${format} cancel save`;
    await canceledUi(format);
    stage = `${format} real UI recording and decoding`;
    await recordUi(format);
  }
  await rejectionChecks();
  assert.deepEqual(fs.readdirSync(recordingsDir), [], 'no retained desktop recordings');
  assert.equal(await desktop.evaluate(() => globalThis.__mp4Dialog.messageBoxes), 0, 'no unexpected native dialogs');
  assert.equal(result.rendererErrorCount, 0, 'no renderer exceptions');
  stage = 'complete';
}

async function cleanup() {
  const failures = [];
  if (page && !page.isClosed()) {
    await within(page.evaluate(() => window.__mp4Check?.dispose()), 3000, 'stop native capture').catch(() => failures.push('capture cleanup'));
    for (const id of sessions) await within(abortSession(id), 3000, 'abort IPC session').catch(() => failures.push('session cleanup'));
    // Recorder stop events finish the UI's write queue; do not close its fd early.
    await within(page.waitForFunction(() => !document.querySelector('select[aria-label="录屏格式"]')?.disabled, null, { timeout: 5000 }), 6000, 'finish recording').catch(() => {});
  }
  if (desktop && desktopProcess?.exitCode === null && desktopProcess?.signalCode === null) {
    await within(desktop.close(), 7000, 'close Electron').catch(() => {});
  }
  if (desktopProcess && desktopProcess.exitCode === null && desktopProcess.signalCode === null) {
    // Kill only this launch's PID/tree, never by executable name or other app PIDs.
    try {
      if (process.platform === 'win32') {
        await within(new Promise((resolve, reject) => {
          const killer = spawn('taskkill', ['/PID', String(desktopProcess.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true, timeout: 9000, killSignal: 'SIGKILL' });
          killer.once('error', reject);
          killer.once('exit', code => code === 0 || desktopProcess.exitCode !== null ? resolve() : reject(new Error('taskkill failed')));
        }), 10000, 'terminate owned Electron tree');
      } else desktopProcess.kill('SIGKILL');
      await within(new Promise(resolve => {
        if (desktopProcess.exitCode !== null || desktopProcess.signalCode !== null) resolve();
        else desktopProcess.once('exit', resolve);
      }), 5000, 'Electron exit');
    } catch (_) { failures.push('process cleanup'); }
  }
  const processExited = !desktopProcess || desktopProcess.exitCode !== null || desktopProcess.signalCode !== null;
  if (!processExited) failures.push('owned process still running');
  if (temporary) {
    try { fs.rmSync(temporary, { recursive: true, force: true, maxRetries: 8, retryDelay: 250 }); }
    catch (_) { failures.push('temporary directory cleanup'); }
  }
  result.cleanup = { processExited, temporaryRemoved: !temporary || !fs.existsSync(temporary), failures };
  return failures;
}

(async () => {
  let failure;
  try { await run(); }
  catch (error) { failure = error; result.failedStage = stage; result.errorName = error.name; }
  finally {
    const failures = await cleanup();
    result.success = !failure && failures.length === 0;
    result.checkedAt = new Date().toISOString();
    // Metadata only, on failure too. In particular, do not serialize source objects,
    // media buffers, DOM, video URLs, or exception dumps into this artifact.
    fs.mkdirSync(artifacts, { recursive: true });
    fs.writeFileSync(resultPath, JSON.stringify(result, null, 2));
  }
  if (failure) throw failure;
  assert.equal(result.success, true, 'test resources must be cleaned up');
  console.log('PASS: MP4/H.264 and WebM real UI recording, decoding, cancellation and format validation. Desktop media deleted.');
})().catch(error => { console.error(`MP4 check failed (${result.failedStage || stage}):`, error); process.exitCode = 1; });
