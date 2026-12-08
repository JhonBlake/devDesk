import React, { useEffect, useRef, useState } from 'react';
import ScreenshotEditor from '../devdesk/renderer/tools/ScreenshotEditor.jsx';
import { useI18n } from '../devdesk/renderer/i18n.jsx';
import { confirmDialog } from '../devdesk/renderer/confirm.jsx';
import { MAX_EXPORT_BYTES } from '../export-limit.js';

const MAX_DURATION = 5 * 60 * 1000;
const MAX_BYTES = MAX_EXPORT_BYTES;
// Leave room for the final container/chunk. Never retain a chunk above MAX_BYTES.
// With 1 s chunks at 2.5 Mbit/s a chunk is about 0.3 MiB, so 1 MiB of headroom is ample.
const STOP_BYTES = MAX_BYTES - 1024 * 1024;
const MAX_IMAGE_BYTES = 32 * 1024 * 1024;
const MAX_IMAGE_PIXELS = 32000000;
const MIME_TYPES = [
  'video/mp4;codecs=avc1.42E01E', 'video/mp4',
  'video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm',
];
const rowStyle = { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 };
const stackStyle = { display: 'grid', gap: 16, minWidth: 0 };
const issue = code => Object.assign(new Error(code), { code });

function supportedTypes(format = 'auto') {
  if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') return [];
  return MIME_TYPES.filter(type => {
    if (format !== 'auto' && !type.startsWith(`video/${format}`)) return false;
    try { return MediaRecorder.isTypeSupported(type); } catch { return false; }
  });
}

function displayBlock() {
  if (typeof window === 'undefined' || !window.isSecureContext) return 'INSECURE';
  if (typeof navigator.mediaDevices?.getDisplayMedia !== 'function') return 'NO_DISPLAY';
  try {
    const policy = document.permissionsPolicy || document.featurePolicy;
    // Older policy implementations may not recognize display-capture at all.
    if (policy?.allowsFeature && (!policy.features || policy.features().includes('display-capture'))
      && !policy.allowsFeature('display-capture')) return 'POLICY';
  } catch { /* The actual user-initiated request remains authoritative. */ }
  return '';
}

function errorText(error) {
  switch (error?.code || error?.name) {
    case 'INSECURE': return ['当前页面不是安全上下文，无法请求屏幕共享；需要 HTTPS 或 localhost。仍可导入本地图片。', 'This page is not a secure context. Screen sharing requires HTTPS or localhost. Local image import is still available.'];
    case 'NO_DISPLAY': return ['当前环境未提供 getDisplayMedia，无法截图或录屏；仍可导入本地图片。', 'This environment does not expose getDisplayMedia. Screen capture and recording are unavailable; local image import still works.'];
    case 'POLICY': return ['宿主的 display-capture 权限策略禁止屏幕共享。插件不能自行解除限制；仍可导入本地图片。', 'The host blocks screen sharing through its display-capture permissions policy. The plugin cannot override it; local image import still works.'];
    case 'NotAllowedError': return ['共享请求被取消、拒绝，或被宿主/系统权限策略拦截。未获得屏幕画面；可重试或导入本地图片。', 'Sharing was canceled, denied, or blocked by host/system permissions. No screen image was obtained. Retry or import a local image.'];
    case 'SecurityError': return ['浏览器或宿主安全策略禁止屏幕共享；插件无法绕过，可改用本地图片。', 'Browser or host security policy blocks screen sharing. The plugin cannot bypass it; use a local image instead.'];
    case 'NotFoundError': return ['没有可共享的屏幕或窗口；可改用本地图片。', 'No shareable screen or window was found. Use a local image instead.'];
    case 'NotReadableError': return ['系统或浏览器无法读取所选共享来源，请检查系统录屏权限或换一个来源。', 'The system or browser cannot read the selected source. Check screen-recording permissions or choose another source.'];
    case 'InvalidStateError': return ['请求需要在活动页面中由用户点击触发，请返回本页重试。', 'The request must follow a user click in an active page. Return to this page and try again.'];
    case 'AbortError': return ['共享操作已中止，未生成新结果。', 'Sharing was aborted; no new result was produced.'];
    case 'NO_RECORDER': return ['当前环境没有支持 MP4 或 WebM 的 MediaRecorder，无法录屏；截图和本地图片导入不受此限制。', 'No MediaRecorder with MP4 or WebM support is available. Recording is unavailable; screenshots and local image import are unaffected.'];
    case 'NotSupportedError': return ['浏览器无法使用所选媒体格式或来源。格式检测通过不保证编码器能成功启动。', 'The browser cannot use this media format or source. A supported format probe does not guarantee the encoder can start.'];
    case 'NO_VIDEO': return ['共享来源没有活动的视频轨道。', 'The shared source has no live video track.'];
    case 'FRAME_TIMEOUT': return ['等待共享画面超时，已关闭共享；请重试或导入本地图片。', 'Timed out waiting for a shared frame. Sharing has been closed; retry or import a local image.'];
    case 'SHARING_ENDED': return ['共享已在截图完成前停止，未生成新截图。', 'Sharing ended before a screenshot was captured. No new screenshot was produced.'];
    case 'CANVAS': return ['浏览器无法创建图片画布。', 'The browser could not create an image canvas.'];
    case 'IMAGE_SIZE': return ['图片过大：文件最多 32 MiB，画面最多 3200 万像素且单边不超过 16384 像素。请先缩小图片或共享来源。', 'The image is too large: at most 32 MiB per file, 32 million pixels, and 16384 pixels per side. Reduce the image or shared source size first.'];
    case 'IMAGE_TYPE': return ['请选择有效的 PNG 或 JPG 图片，不支持其他格式。', 'Choose a valid PNG or JPG image. Other formats are not supported.'];
    case 'IMAGE_DECODE': return ['图片无法解码或读取超时，请选择有效的 PNG/JPG 文件。', 'The image could not be decoded or timed out. Choose a valid PNG/JPG file.'];
    case 'BUFFER_LIMIT': return ['录屏数据超过 12 MiB 导出上限，已停止共享并丢弃本次录制，避免提供损坏的截断视频。请缩短录制时间。', 'Recording exceeded the 12 MiB export limit. Sharing stopped and this recording was discarded rather than offering a corrupt, truncated video. Record a shorter clip.'];
    case 'STOP_TIMEOUT': return ['编码器未能及时结束，已回收本次录制资源；没有可下载的新视频。', 'The encoder did not finish in time. Recording resources were released; no new downloadable video is available.'];
    case 'EMPTY_VIDEO': return ['录屏未产生有效视频数据，没有可下载的结果。', 'Recording produced no video data. There is no downloadable result.'];
    case 'SAVE_UNAVAILABLE': return ['宿主尚未提供 window.devdesk.saveBlob，无法下载。视频仍保留在本页。', 'The host has not provided window.devdesk.saveBlob, so downloading is unavailable. The video remains on this page.'];
    case 'SAVE_UNCONFIRMED': return ['宿主未确认下载请求，视频仍标为未导出，请重试。', 'The host did not confirm the download request. The video remains unexported; please retry.'];
    default: return ['操作失败，已停止本次采集并回收资源。请检查浏览器和宿主能力后重试。', 'The operation failed. This capture was stopped and its resources released. Check browser and host capabilities, then retry.'];
  }
}

function stopTracks(stream) {
  stream?.getTracks().forEach(track => {
    try { track.stop(); } catch { /* Continue releasing the other tracks. */ }
  });
}

function clearSessionTimers(session) {
  clearTimeout(session.deadline);
  clearInterval(session.ticker);
  clearTimeout(session.stopDeadline);
}

function releaseSession(session) {
  if (!session) return;
  clearSessionTimers(session);
  session.detachEnded?.();
  session.cancelWait?.();
  if (session.recorder) {
    session.recorder.ondataavailable = null;
    session.recorder.onstop = null;
    session.recorder.onerror = null;
    try { if (session.recorder.state !== 'inactive') session.recorder.stop(); } catch { /* Still release the stream. */ }
  }
  stopTracks(session.stream);
  if (session.video) {
    session.video.pause();
    session.video.srcObject = null;
  }
  if (session.image) {
    session.image.onload = null;
    session.image.onerror = null;
    session.image.removeAttribute('src');
  }
  if (session.imageUrl) URL.revokeObjectURL(session.imageUrl);
  session.chunks = [];
}

function makeCapture(drawable, width, height) {
  if (!width || !height) throw issue('CANVAS');
  if (width * height > MAX_IMAGE_PIXELS || width > 16384 || height > 16384) throw issue('IMAGE_SIZE');
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  if (!context) throw issue('CANVAS');
  context.drawImage(drawable, 0, 0, width, height);
  // ScreenshotEditor consumes precisely this shape, not an Electron thumbnail.
  return { drawable: canvas, width, height };
}

function readFrame(session) {
  const video = document.createElement('video');
  session.video = video;
  video.muted = true;
  video.playsInline = true;
  video.srcObject = session.stream;
  return new Promise((resolve, reject) => {
    let settled = false;
    const finish = error => {
      if (settled) return;
      settled = true;
      clearTimeout(session.deadline);
      video.onloadeddata = null;
      video.oncanplay = null;
      video.onerror = null;
      session.cancelWait = null;
      session.detachEnded?.();
      session.detachEnded = null;
      if (error) reject(error); else resolve(video);
    };
    const ready = () => {
      if (video.readyState >= 2 && video.videoWidth && video.videoHeight) finish();
    };
    const ended = () => finish(issue('SHARING_ENDED'));
    const tracks = session.stream.getVideoTracks();
    tracks.forEach(track => track.addEventListener('ended', ended));
    session.detachEnded = () => tracks.forEach(track => track.removeEventListener('ended', ended));
    session.cancelWait = () => finish(issue('AbortError'));
    session.deadline = setTimeout(() => finish(issue('FRAME_TIMEOUT')), 15000);
    video.onloadeddata = ready;
    video.oncanplay = ready;
    video.onerror = () => finish(issue('NotReadableError'));
    if (tracks.some(track => track.readyState === 'ended')) { ended(); return; }
    try { Promise.resolve(video.play()).then(ready, finish); } catch (error) { finish(error); }
  });
}

function decodeImage(session, file) {
  session.imageUrl = URL.createObjectURL(file);
  session.image = new Image();
  return new Promise((resolve, reject) => {
    const finish = error => {
      clearTimeout(session.deadline);
      session.image.onload = null;
      session.image.onerror = null;
      session.cancelWait = null;
      if (error) reject(error); else resolve(session.image);
    };
    session.cancelWait = () => finish(issue('AbortError'));
    session.deadline = setTimeout(() => finish(issue('IMAGE_DECODE')), 15000);
    session.image.onload = () => finish();
    session.image.onerror = () => finish(issue('IMAGE_DECODE'));
    session.image.src = session.imageUrl;
  });
}

export default function BrowserCaptureTool({ notify }) {
  const { locale } = useI18n();
  const text = (zh, en) => locale === 'en' ? en : zh;
  const [capture, setCapture] = useState(null);
  const [phase, setPhase] = useState('idle');
  const [format, setFormat] = useState('auto');
  const [notice, setNotice] = useState(null);
  const [stats, setStats] = useState({ elapsed: 0, bytes: 0, mime: '' });
  const [result, setResult] = useState(null);
  const [saving, setSaving] = useState(false);
  const mounted = useRef(false);
  const active = useRef(null);
  const resultRef = useRef(null);
  const savingRef = useRef(false);
  const live = useRef({ text, notify });
  live.current = { text, notify };

  const feedback = (zh, en, type = 'error') => {
    if (!mounted.current) return;
    setNotice({ zh, en, type });
    try { live.current.notify?.(live.current.text(zh, en), type); } catch { /* Notification failures must not retain a live stream. */ }
  };
  const isCurrent = session => mounted.current && active.current === session;
  const endSession = session => {
    releaseSession(session);
    if (active.current === session) {
      active.current = null;
      if (mounted.current) setPhase('idle');
    }
  };
  const failSession = (session, error) => {
    const current = isCurrent(session);
    endSession(session);
    if (current) feedback(...errorText(error));
  };
  const clearResult = () => {
    if (resultRef.current?.url) URL.revokeObjectURL(resultRef.current.url);
    resultRef.current = null;
    if (mounted.current) setResult(null);
  };

  useEffect(() => {
    mounted.current = true;
    const beforeUnload = event => {
      if (active.current?.kind === 'record' || (resultRef.current && !resultRef.current.exported)) {
        event.preventDefault();
        event.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', beforeUnload);
    return () => {
      mounted.current = false;
      window.removeEventListener('beforeunload', beforeUnload);
      const session = active.current;
      active.current = null;
      releaseSession(session);
      if (resultRef.current?.url) URL.revokeObjectURL(resultRef.current.url);
      resultRef.current = null;
    };
  }, []);

  const stopRecording = (session = active.current, reason = 'user') => {
    if (!session || !isCurrent(session) || !session.recorder || session.stopping) return;
    session.stopping = true;
    session.reason = reason;
    clearSessionTimers(session);
    session.detachEnded?.();
    session.detachEnded = null;
    setPhase('stopping');
    setStats({ elapsed: Math.min(Date.now() - session.startedAt, MAX_DURATION), bytes: session.bytes, mime: session.recorder.mimeType });
    session.stopDeadline = setTimeout(() => failSession(session, issue('STOP_TIMEOUT')), 15000);
    try {
      if (session.recorder.state !== 'inactive') session.recorder.stop();
    } catch (error) { failSession(session, error); }
    finally { stopTracks(session.stream); }
  };

  const startRecorder = session => {
    let recorder;
    const types = supportedTypes(format);
    if (!types.length) throw issue('NO_RECORDER');
    // Keep audio out even if a nonstandard host returned audio despite audio:false.
    const videoOnly = new MediaStream(session.stream.getVideoTracks());
    for (const mimeType of types) {
      try {
        recorder = new MediaRecorder(videoOnly, { mimeType, videoBitsPerSecond: 2500000 });
        break;
      } catch { /* Try the next runtime-supported container/codec. */ }
    }
    if (!recorder) throw issue('NotSupportedError');
    session.recorder = recorder;
    session.chunks = [];
    session.bytes = 0;
    recorder.ondataavailable = event => {
      if (!isCurrent(session) || !event.data?.size) return;
      if (session.bytes + event.data.size > MAX_BYTES) {
        failSession(session, issue('BUFFER_LIMIT'));
        return;
      }
      session.chunks.push(event.data);
      session.bytes += event.data.size;
      setStats({ elapsed: Math.min(Date.now() - session.startedAt, MAX_DURATION), bytes: session.bytes, mime: recorder.mimeType });
      if (session.bytes >= STOP_BYTES) stopRecording(session, 'size');
      else if (Date.now() - session.startedAt >= MAX_DURATION) stopRecording(session, 'duration');
    };
    recorder.onerror = event => failSession(session, event.error || issue('NotSupportedError'));
    recorder.onstop = () => {
      if (!isCurrent(session)) return;
      let url;
      try {
        const mime = recorder.mimeType || session.chunks[0]?.type;
        if (!/^video\/(mp4|webm)(;|$)/i.test(mime || '')) throw issue('NotSupportedError');
        const blob = new Blob(session.chunks, { type: mime });
        if (!blob.size) throw issue('EMPTY_VIDEO');
        if (blob.size > MAX_BYTES) throw issue('BUFFER_LIMIT');
        const extension = /^video\/mp4/i.test(mime) ? 'mp4' : 'webm';
        url = URL.createObjectURL(blob);
        const next = { blob, url, mime, filename: `recording-${new Date().toISOString().replace(/[:.]/g, '-')}.${extension}`, exported: false };
        endSession(session);
        clearResult();
        resultRef.current = next;
        setResult(next);
        if (session.reason === 'duration') feedback('已达到 5 分钟上限并停止录制，请预览并下载。', 'Recording stopped at the 5-minute limit. Preview and download the video.', 'success');
        else if (session.reason === 'size') feedback('已达到 12 MiB 导出上限并提前停止，为最终编码数据预留空间。请预览并下载。', 'Recording stopped near the 12 MiB, reserving space for final encoder data. Preview and download the video.', 'success');
        else feedback('录屏已结束，共享已关闭。视频仅保存在本页内存中，请及时下载。', 'Recording ended and sharing is closed. The video is only in this page’s memory; download it promptly.', 'success');
      } catch (error) {
        if (url) URL.revokeObjectURL(url);
        failSession(session, error);
      }
    };
    const tracks = session.stream.getVideoTracks();
    const ended = () => stopRecording(session, 'sharing');
    tracks.forEach(track => track.addEventListener('ended', ended));
    session.detachEnded = () => tracks.forEach(track => track.removeEventListener('ended', ended));
    if (!tracks.length || tracks.some(track => track.readyState !== 'live')) throw issue('NO_VIDEO');
    session.startedAt = Date.now();
    recorder.start(1000);
    // Do not discard a previous result when the picker is canceled or startup fails.
    clearResult();
    setPhase('recording');
    setStats({ elapsed: 0, bytes: 0, mime: recorder.mimeType });
    session.deadline = setTimeout(() => stopRecording(session, 'duration'), MAX_DURATION);
    session.ticker = setInterval(() => {
      if (!isCurrent(session)) return;
      const elapsed = Date.now() - session.startedAt;
      if (elapsed >= MAX_DURATION) stopRecording(session, 'duration');
      else setStats({ elapsed, bytes: session.bytes, mime: recorder.mimeType });
    }, 500);
  };

  // Called only by the two click handlers below, never from an effect or on mount.
  const requestDisplay = async kind => {
    if (active.current || savingRef.current) return;
    const blocked = displayBlock();
    if (blocked) { feedback(...errorText(issue(blocked))); return; }
    if (kind === 'record' && !supportedTypes(format).length) { feedback(...errorText(issue('NO_RECORDER'))); return; }
    if (kind === 'record' && resultRef.current && !resultRef.current.exported
      && !(await confirmDialog(text('当前视频尚未导出。开始新录制后将丢弃它，是否继续？', 'The current video has not been exported. Starting a new recording will discard it. Continue?'), { confirmLabel: text('继续', 'Continue') }))) return;
    const session = { kind };
    active.current = session;
    setPhase(kind === 'record' ? 'request-record' : 'request-shot');
    setNotice(null);
    try {
      // No asynchronous work precedes this call: retain the click's user activation.
      const stream = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: { ideal: 30, max: 30 } }, audio: false });
      if (!isCurrent(session)) { stopTracks(stream); return; }
      session.stream = stream;
      stream.getAudioTracks().forEach(track => track.stop());
      if (!stream.getVideoTracks().some(track => track.readyState === 'live')) throw issue('NO_VIDEO');
      if (kind === 'record') startRecorder(session);
      else {
        const video = await readFrame(session);
        if (!isCurrent(session)) return;
        const next = makeCapture(video, video.videoWidth, video.videoHeight);
        // Drawing is synchronous: stop every track immediately after the one frame.
        endSession(session);
        setCapture(next);
        feedback('已截取一帧并关闭共享，可在下方裁剪和标记。', 'One frame was captured and sharing was closed. Crop and annotate it below.', 'success');
      }
    } catch (error) { failSession(session, error); }
  };

  const importImage = async event => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file || active.current || savingRef.current) return;
    const session = { kind: 'image' };
    active.current = session;
    setPhase('importing');
    setNotice(null);
    try {
      if (file.size > MAX_IMAGE_BYTES) throw issue('IMAGE_SIZE');
      const header = new Uint8Array(await file.slice(0, 8).arrayBuffer());
      if (!isCurrent(session)) return;
      const png = [137, 80, 78, 71, 13, 10, 26, 10].every((byte, index) => header[index] === byte);
      const jpeg = header[0] === 255 && header[1] === 216 && header[2] === 255;
      if (!png && !jpeg) throw issue('IMAGE_TYPE');
      const image = await decodeImage(session, file);
      if (!isCurrent(session)) return;
      const next = makeCapture(image, image.naturalWidth, image.naturalHeight);
      endSession(session);
      setCapture(next);
      feedback('图片已在本地导入，可裁剪和标记；未请求屏幕共享。', 'The image was imported locally for cropping and annotation; screen sharing was not requested.', 'success');
    } catch (error) { failSession(session, error); }
  };

  const download = async () => {
    const current = resultRef.current;
    if (!current || savingRef.current || active.current) return;
    if (typeof window.devdesk?.saveBlob !== 'function') { feedback(...errorText(issue('SAVE_UNAVAILABLE'))); return; }
    savingRef.current = true;
    setSaving(true);
    try {
      const response = await window.devdesk.saveBlob(current.blob, current.filename);
      if (!mounted.current || resultRef.current !== current) return;
      if (response?.canceled) {
        feedback('下载已取消，视频仍保留在本页。', 'Download was canceled. The video remains on this page.', 'info');
        return;
      }
      // Qoder confirms only that the save dialog completed without an error.
      if (response === false || response?.ok === false
        || !(response === true || response?.ok === true || response?.canceled === false)) throw issue('SAVE_UNCONFIRMED');
      const next = { ...current, exported: true };
      resultRef.current = next;
      setResult(next);
      feedback('视频已保存。', 'The video was saved.', 'success');
    } catch {
      if (mounted.current && resultRef.current === current) feedback('下载失败或未得到确认，视频仍保留在本页，可重试。', 'Download failed or was not confirmed. The video remains on this page; you can retry.');
    } finally {
      savingRef.current = false;
      if (mounted.current) setSaving(false);
    }
  };

  const previewFailed = current => {
    if (!mounted.current || resultRef.current !== current || !current.url) return;
    URL.revokeObjectURL(current.url);
    const next = { ...current, url: '' };
    resultRef.current = next;
    setResult(next);
    feedback('浏览器无法预览此视频，已释放预览地址。可下载原始数据用兼容播放器检查，不代表视频已验证可播放。', 'The browser cannot preview this video; its preview URL was released. Download the original data to check with a compatible player. Playback has not been verified.');
  };

  const discard = async () => {
    if (!resultRef.current || savingRef.current || active.current) return;
    if (!resultRef.current.exported && !(await confirmDialog(text('视频尚未导出，确定丢弃？此操作无法恢复。', 'The video has not been exported. Discard it permanently?'), { confirmLabel: text('丢弃', 'Discard') }))) return;
    clearResult();
    setNotice(null);
  };

  const blocked = displayBlock();
  const types = supportedTypes(format);
  const busy = phase !== 'idle' || saving;
  const mp4 = types.some(type => type.startsWith('video/mp4'));
  const elapsedSeconds = Math.floor(stats.elapsed / 1000);
  const time = `${String(Math.floor(elapsedSeconds / 60)).padStart(2, '0')}:${String(elapsedSeconds % 60).padStart(2, '0')}`;

  return <div style={stackStyle}>
    <section className="pane" style={{ ...stackStyle, padding: 16 }} aria-label={text('浏览器截图与录屏', 'Browser capture and recording')}>
      <strong>{text('浏览器截图与录屏', 'Browser capture and recording')}</strong>
      <div className="hint">{text('仅点击按钮后由浏览器询问共享屏幕或窗口；可选来源由 Qoder 内置浏览器决定。截图只取一帧，随即关闭共享。', 'Only a button click opens the browser’s screen/window sharing prompt. Available sources depend on the Qoder browser. A screenshot takes one frame and immediately closes sharing.')}</div>
      <div className="hint">{text('不提供桌面版的多屏原生选区，也不能绕过 Qoder 或系统的权限；矩形裁剪在截图后进行。本地 PNG/JPG 标记不依赖屏幕共享。', 'The desktop app’s native multi-monitor region selection is not available, and Qoder or system permissions cannot be bypassed. Rectangle cropping happens after capture. Local PNG/JPG annotation does not require screen sharing.')}</div>
      {blocked && <div role="status" className="status-line">{text(...errorText(issue(blocked)))}</div>}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 280px), 1fr))', gap: 16 }}>
        <div style={stackStyle}>
          <div style={rowStyle}>
            <button type="button" className="btn primary" disabled={busy || !!blocked} onClick={() => { void requestDisplay('shot'); }}>{text('共享并截取一帧', 'Share and capture one frame')}</button>
          </div>
          <label className="field" style={{ margin: 0, minWidth: 0 }}>
            <span>{text('或导入本地 PNG / JPG（最多 32 MiB）', 'Or import a local PNG / JPG (up to 32 MiB)')}</span>
            <input className="input" type="file" accept="image/png,image/jpeg,.png,.jpg,.jpeg" disabled={busy} onChange={event => { void importImage(event); }} style={{ width: '100%', minWidth: 0, boxSizing: 'border-box' }} />
          </label>
        </div>
        <div style={stackStyle}>
          <label className="field" style={{ margin: 0 }}>
            <span>{text('录屏容器', 'Recording container')}</span>
            <select className="input" aria-label={text('录屏容器', 'Recording container')} disabled={busy} value={format} onChange={event => setFormat(event.target.value)}>
              <option value="auto">{text('自动（优先 MP4）', 'Auto (prefer MP4)')}</option>
              <option value="mp4" disabled={!supportedTypes('mp4').length}>MP4</option>
              <option value="webm" disabled={!supportedTypes('webm').length}>WebM</option>
            </select>
            <span className="hint">{text('若 MP4 编码失败或没有生成数据，可选择 WebM 后重试。', 'If MP4 fails or produces no data, choose WebM and try again.')}</span>
          </label>
          <div style={rowStyle}>
            <button type="button" className="btn primary" disabled={busy || !!blocked || !types.length} onClick={() => { void requestDisplay('record'); }}>{text('开始无声录屏', 'Start silent recording')}</button>
            <button type="button" className="btn" disabled={phase !== 'recording'} onClick={() => stopRecording()}>{text('停止录屏', 'Stop recording')}</button>
          </div>
          <div className="hint">{types.length
            ? mp4
              ? text('运行时检测可尝试 MP4，优先选择；实际格式取决于编码器，启动仍可能失败。MP4 并非始终可用，不做格式转换。', 'Runtime probes allow trying MP4 first. The actual format depends on the encoder, and startup may still fail. MP4 is not guaranteed; no format conversion is performed.')
              : text('当前运行时仅检测到 WebM 支持，将保存 WebM；不能保证提供 MP4，不做格式转换。', 'Only WebM support was detected in this runtime. Recordings use WebM; MP4 is not guaranteed and no conversion is performed.')
            : text(...errorText(issue('NO_RECORDER')))}</div>
        </div>
      </div>
      <div className="hint">{text('不采集麦克风或系统音频。最长 5 分钟、最多保留 12 MiB；接近容量上限会提前停止。停止共享等同停止录屏。浏览器可能延迟数据分片或后台计时；超限分片会使本次录制被丢弃，不输出损坏文件。', 'No microphone or system audio is captured. Recording is limited to 5 minutes and 12 MiB of retained data, stopping early near the size limit. Ending sharing stops recording. Browsers may delay chunks or background timers; an oversized chunk discards the recording instead of producing a corrupt file.')}</div>
      {phase !== 'idle' && <div role="status" aria-live="polite" className="status-line">
        {phase === 'recording' ? text('正在录屏', 'Recording')
          : phase === 'stopping' ? text('正在完成视频编码…', 'Finalizing video…')
            : phase === 'importing' ? text('正在读取本地图片…', 'Reading local image…')
              : text('正在等待浏览器共享选择或首帧；可在浏览器弹窗中取消。', 'Waiting for browser source selection or the first frame; cancel in the browser prompt.')}
        {(phase === 'recording' || phase === 'stopping') && <span> · {time} / 05:00 · {(stats.bytes / 1024 / 1024).toFixed(1)} / 12 MiB · {stats.mime}</span>}
      </div>}
      <div className="hint">{text('视频只保存在本页内存中。关闭或重新打开页面前，请先停止录屏并保存视频，否则未保存的内容会丢失。', 'The video is kept only in this page’s memory. Before closing or reopening the page, stop the recording and save the video; unsaved content is lost.')}</div>
    </section>

    {notice && <div className="status-line" role={notice.type === 'error' ? 'alert' : 'status'} style={{ overflowWrap: 'anywhere', color: notice.type === 'error' ? '#dc4545' : undefined }}>{text(notice.zh, notice.en)}</div>}

    {capture && <>
      <div className="hint">{text('复用截图编辑器：支持裁剪、文字、箭头、矩形和椭圆圈选。复制（含选区松开时自动复制）及 PNG 导出依赖宿主的浏览器桥接与权限，不等同于 Electron 原生能力。', 'The shared screenshot editor supports cropping, text, arrows, rectangles, and ellipses. Copying (including automatic copy on selection release) and PNG export require the host’s browser bridge and permissions; these are not Electron-native capabilities.')}</div>
      <ScreenshotEditor capture={capture} notify={notify} />
    </>}

    {result && <section className="pane" style={{ ...stackStyle, padding: 16 }} aria-label={text('录屏预览与下载', 'Recording preview and download')}>
      <div style={rowStyle}>
        <strong>{text('录屏预览', 'Recording preview')}</strong>
        <span className="badge">{result.exported ? text('已发起下载', 'Download initiated') : text('尚未导出', 'Not exported')}</span>
        <span className="hint" style={{ overflowWrap: 'anywhere' }}>{result.mime} · {(result.blob.size / 1024 / 1024).toFixed(1)} MiB</span>
      </div>
      {result.url && <video key={result.url} src={result.url} controls playsInline preload="metadata" aria-label={text('已录制视频预览', 'Recorded video preview')} style={{ display: 'block', width: '100%', maxHeight: 480, background: '#151b27', borderRadius: 8 }} onError={() => previewFailed(result)} />}
      <div style={rowStyle}>
        <button type="button" className="btn primary" disabled={busy} onClick={() => { void download(); }}>{saving ? text('正在请求下载…', 'Requesting download…') : text('下载视频', 'Download video')}</button>
        <button type="button" className="btn subtle" disabled={busy} onClick={() => { void discard(); }}>{text('丢弃视频', 'Discard video')}</button>
      </div>
      {typeof window.devdesk?.saveBlob !== 'function' && <div className="hint">{text(...errorText(issue('SAVE_UNAVAILABLE')))}</div>}
    </section>}
  </div>;
}
