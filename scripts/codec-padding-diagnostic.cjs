'use strict';

// Standalone diagnostic: no product entrypoint, desktop capture, or saved video.
// Run: node scripts/codec-padding-diagnostic.cjs
// Optional: --software-canvas, --software-decode, --alpha-canvas, --auto-frames,
// --focus (322x242 only), --verbose (per-case full JSON). No files hold media.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

async function rendererDiagnostic({ softwareCanvas, manualFrames, opaqueCanvas, focus }) {
  const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
  const round = value => Math.round(value * 1000) / 1000;
  const event = (target, name, timeout = 10000) => new Promise((resolve, reject) => {
    const cleanup = () => {
      clearTimeout(timer);
      target.removeEventListener(name, success);
      target.removeEventListener('error', fail);
    };
    const success = () => { cleanup(); resolve(); };
    const fail = () => { cleanup(); reject(new Error(`${name}: media error ${target.error?.code}`)); };
    const timer = setTimeout(() => { cleanup(); reject(new Error(`${name}: timeout`)); }, timeout);
    target.addEventListener(name, success, { once: true });
    target.addEventListener('error', fail, { once: true });
  });
  // Core means exclude the perpendicular border/corners; full means include them.
  // Both arrays run from the fourth-last position toward the outside edge.
  function edges(ctx, width, height) {
    const { data } = ctx.getImageData(0, 0, width, height);
    const luma = (x, y) => {
      const i = (y * width + x) * 4;
      return (data[i] + data[i + 1] + data[i + 2]) / 3;
    };
    const line = (vertical, fixed, trim) => {
      const length = vertical ? height : width;
      let sum = 0;
      for (let n = trim; n < length - trim; n++) sum += vertical ? luma(fixed, n) : luma(n, fixed);
      return round(sum / (length - 2 * trim));
    };
    const result = { right4: [], bottom4: [], right4Full: [], bottom4Full: [] };
    for (let n = 4; n > 0; n--) {
      result.right4.push(line(true, width - n, 4));
      result.bottom4.push(line(false, height - n, 4));
      result.right4Full.push(line(true, width - n, 0));
      result.bottom4Full.push(line(false, height - n, 0));
    }
    result.inner = luma(width - 8, height - 8);
    return result;
  }
  const types = [
    'video/mp4;codecs=avc1',
    'video/mp4;codecs=avc1.42001E',
    'video/webm;codecs=vp9',
    'video/webm;codecs=vp8'
  ];
  const results = [];
  for (const mimeType of types) {
    if (!MediaRecorder.isTypeSupported(mimeType)) {
      const result = { mimeType, supported: false };
      results.push(result);
      console.log('CODEC_PADDING_CASE ' + JSON.stringify(result));
      continue;
    }
    for (const [width, height] of (focus ? [[322, 242]] : [[322, 242], [324, 244], [320, 240]])) {
      for (const padding of [1, 2]) {
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d', { alpha: !opaqueCanvas, ...(softwareCanvas ? { willReadFrequently: true } : {}) });
        ctx.imageSmoothingEnabled = false;
        let drawnFrames = 0;
        let track;
        const draw = () => {
          ctx.fillStyle = 'black';
          ctx.fillRect(0, 0, width, height);
          ctx.fillStyle = 'rgb(240,240,240)';
          ctx.fillRect(0, 0, width - padding, height - padding);
          // Changing interior marker ensures new frames without altering sampled edges.
          ctx.fillStyle = drawnFrames % 2 ? 'rgb(80,80,80)' : 'rgb(160,160,160)';
          ctx.fillRect(32 + (drawnFrames % 8) * 8, 32, 8, 8);
          drawnFrames++;
          if (manualFrames) track?.requestFrame();
        };
        draw();
        const stream = canvas.captureStream(manualFrames ? 0 : 15);
        track = stream.getVideoTracks()[0];
        const result = {
          mimeType, supported: true, width, height, padding,
          sourceSmoothing: ctx.imageSmoothingEnabled,
          sourceContext: ctx.getContextAttributes(),
          raw: softwareCanvas ? edges(ctx, width, height) : 'Deferred until recording stops to avoid readback effects',
          track: stream.getVideoTracks()[0].getSettings(),
          samples: []
        };
        let recorder;
        let timer;
        let video;
        let url;
        try {
          const chunks = [];
          recorder = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 5000000 });
          const stopped = new Promise((resolve, reject) => {
            recorder.ondataavailable = e => { if (e.data.size) chunks.push(e.data); };
            recorder.onstop = resolve;
            recorder.onerror = e => reject(e.error || new Error('MediaRecorder failed'));
          });
          recorder.start(200);
          draw();
          timer = setInterval(draw, 1000 / (manualFrames ? 30 : 15));
          await wait(1100);
          clearInterval(timer);
          recorder.stop();
          await stopped;
          stream.getTracks().forEach(track => track.stop());
          const blob = new Blob(chunks, { type: recorder.mimeType });
          result.actualMime = recorder.mimeType;
          result.videoBitsPerSecond = recorder.videoBitsPerSecond;
          result.bytes = blob.size;
          result.drawnFrames = drawnFrames;
          result.rawAfterRecording = edges(ctx, width, height);
          const header = new Uint8Array(await blob.slice(0, 32).arrayBuffer());
          result.headerHex = Array.from(header, x => x.toString(16).padStart(2, '0')).join('');
          video = document.createElement('video');
          video.muted = true;
          video.playsInline = true;
          video.preload = 'auto';
          document.body.appendChild(video);
          url = URL.createObjectURL(blob);
          const loaded = event(video, 'loadeddata');
          video.src = url;
          await loaded;
          result.decoded = {
            videoWidth: video.videoWidth,
            videoHeight: video.videoHeight,
            duration: Number.isFinite(video.duration) ? video.duration : String(video.duration),
            readyState: video.readyState
          };
          const decoded = document.createElement('canvas');
          decoded.width = video.videoWidth;
          decoded.height = video.videoHeight;
          const decodedCtx = decoded.getContext('2d', { willReadFrequently: true });
          for (const time of [0.15, 0.5, 0.85]) {
            const seeked = event(video, 'seeked');
            video.currentTime = time;
            await seeked;
            const sample = { requestedTime: time, actualTime: video.currentTime, smoothing: {} };
            for (const smoothing of [true, false]) {
              decodedCtx.imageSmoothingEnabled = smoothing;
              decodedCtx.clearRect(0, 0, decoded.width, decoded.height);
              // Native dimensions: no CSS/canvas scale and no source cropping.
              decodedCtx.drawImage(video, 0, 0);
              sample.smoothing[String(smoothing)] = edges(decodedCtx, decoded.width, decoded.height);
            }
            result.samples.push(sample);
          }
          result.playbackQuality = video.getVideoPlaybackQuality().toJSON?.() || {
            totalVideoFrames: video.getVideoPlaybackQuality().totalVideoFrames,
            droppedVideoFrames: video.getVideoPlaybackQuality().droppedVideoFrames
          };
        } catch (error) {
          result.error = error.stack || String(error);
        } finally {
          clearInterval(timer);
          if (recorder?.state === 'recording') recorder.stop();
          stream.getTracks().forEach(track => track.stop());
          if (video) { video.removeAttribute('src'); video.load(); video.remove(); }
          if (url) URL.revokeObjectURL(url);
        }
        results.push(result);
        console.log('CODEC_PADDING_CASE ' + JSON.stringify(result));
      }
    }
  }
  return results;
}

async function electronMain() {
  const { app, BrowserWindow, session } = require('electron');
  const profile = process.env.DEVDESK_TEST_DATA;
  if (!profile || !path.basename(profile).startsWith('devdesk-codec-padding-')) {
    throw new Error('Run using Node launcher to obtain an isolated profile');
  }
  for (const name of ['userData', 'sessionData', 'crashDumps', 'logs']) {
    const dir = path.join(profile, name);
    fs.mkdirSync(dir, { recursive: true });
    app.setPath(name, dir);
  }
  app.commandLine.appendSwitch('disable-background-timer-throttling');
  app.commandLine.appendSwitch('disable-renderer-backgrounding');
  app.commandLine.appendSwitch('disable-backgrounding-occluded-windows');
  app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
  if (process.argv.includes('--software-decode')) app.commandLine.appendSwitch('disable-accelerated-video-decode');
  let win;
  let code = 1;
  const watchdog = setTimeout(() => app.exit(2), 180000);
  try {
    await app.whenReady();
    session.defaultSession.setPermissionRequestHandler((_wc, _permission, callback) => callback(false));
    session.defaultSession.setPermissionCheckHandler(() => false);
    session.defaultSession.webRequest.onBeforeRequest((details, callback) => {
      callback({ cancel: !/^(data:|blob:|about:)/.test(details.url) });
    });
    win = new BrowserWindow({
      show: false, width: 640, height: 480, skipTaskbar: true,
      webPreferences: { nodeIntegration: false, contextIsolation: true, sandbox: true, backgroundThrottling: false }
    });
    win.webContents.on('console-message', event => {
      if (event.message?.startsWith('CODEC_PADDING_CASE ') && process.argv.includes('--verbose')) console.log(event.message);
    });
    await win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent('<!doctype html><html><body></body></html>'));
    console.log('CODEC_PADDING_METADATA ' + JSON.stringify({
      pid: process.pid, versions: process.versions, profile,
      hidden: !win.isVisible(), softwareDecode: process.argv.includes('--software-decode'),
      gpuFeatureStatus: app.getGPUFeatureStatus(),
      renderer: await win.webContents.executeJavaScript('({ userAgent: navigator.userAgent, devicePixelRatio, visibilityState: document.visibilityState })')
    }));
    const options = {
      softwareCanvas: process.argv.includes('--software-canvas'),
      manualFrames: !process.argv.includes('--auto-frames'),
      opaqueCanvas: !process.argv.includes('--alpha-canvas'),
      focus: process.argv.includes('--focus')
    };
    const results = await win.webContents.executeJavaScript(`(${rendererDiagnostic.toString()})(${JSON.stringify(options)})`);
    console.log('CODEC_PADDING_GPU_FINAL ' + JSON.stringify({ options, status: app.getGPUFeatureStatus(), info: await app.getGPUInfo('basic') }));
    const errors = results.filter(result => result.error);
    console.log('CODEC_PADDING_SUMMARY ' + JSON.stringify(results.map(result => ({
      requestedMime: result.mimeType, mime: result.actualMime || result.mimeType,
      size: `${result.width}x${result.height}`, padding: result.padding,
      decoded: result.decoded, bytes: result.bytes, drawnFrames: result.drawnFrames,
      sourceContext: result.sourceContext, raw: result.rawAfterRecording,
      right4Full: result.samples?.[1]?.smoothing.false.right4Full,
      bottom4Full: result.samples?.[1]?.smoothing.false.bottom4Full,
      right4: result.samples?.map(sample => sample.smoothing.false.right4),
      bottom4: result.samples?.map(sample => sample.smoothing.false.bottom4),
      smoothingIdentical: result.samples?.every(sample => JSON.stringify(sample.smoothing.true) === JSON.stringify(sample.smoothing.false)),
      error: result.error
    }))));
    code = errors.length ? 1 : 0;
  } finally {
    clearTimeout(watchdog);
    if (win && !win.isDestroyed()) win.destroy();
    app.exit(code);
  }
}

function launch() {
  const { spawn, spawnSync } = require('node:child_process');
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'devdesk-codec-padding-'));
  const env = { ...process.env, DEVDESK_TEST_DATA: profile };
  delete env.ELECTRON_RUN_AS_NODE;
  let cleaned = false;
  const cleanup = () => {
    if (cleaned) return;
    cleaned = true;
    fs.rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
    console.log('CODEC_PADDING_CLEANUP ' + JSON.stringify({ profile, removed: !fs.existsSync(profile) }));
  };
  const child = spawn(require('electron'), [__filename, ...process.argv.slice(2)], { env, stdio: 'inherit', windowsHide: true });
  console.log('CODEC_PADDING_LAUNCH ' + JSON.stringify({ pid: child.pid, profile }));
  const killOwnChild = () => {
    if (!child.pid || child.exitCode !== null) return;
    if (process.platform === 'win32') spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'inherit' });
    else child.kill('SIGTERM');
  };
  const watchdog = setTimeout(killOwnChild, 200000);
  process.once('SIGINT', killOwnChild);
  process.once('SIGTERM', killOwnChild);
  child.once('error', error => {
    clearTimeout(watchdog);
    console.error(error);
    cleanup();
    process.exitCode = 1;
  });
  child.once('exit', code => {
    clearTimeout(watchdog);
    cleanup();
    process.exitCode = code ?? 1;
  });
}

if (process.versions.electron) {
  electronMain().catch(error => { console.error(error); require('electron').app.exit(1); });
} else {
  launch();
}
