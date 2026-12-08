'use strict';

// Screen coordinates are native pixels, not CSS/DIP. Pad odd sizes inward-only:
// the extra encoder pixel is black and never samples outside the selected area.
function recordingCrop(region, videoWidth, videoHeight) {
  const { rect, screenWidth, screenHeight } = region || {};
  if (!rect || ![screenWidth, screenHeight, videoWidth, videoHeight, rect.x, rect.y, rect.width, rect.height].every(Number.isSafeInteger) ||
      screenWidth < 2 || screenHeight < 2 || rect.x < 0 || rect.y < 0 || rect.width < 2 || rect.height < 2 ||
      rect.x + rect.width > screenWidth || rect.y + rect.height > screenHeight) {
    throw new Error('录屏选区尺寸无效，请重新框选');
  }
  if (videoWidth !== screenWidth || videoHeight !== screenHeight) {
    throw new Error('屏幕视频分辨率与选区不一致，已停止录制；请重新框选或改用完整屏幕录制');
  }
  const width = rect.width + rect.width % 2, height = rect.height + rect.height % 2;
  if (width > 8192 || height > 8192 || width * height > 32 * 1024 * 1024) throw new Error('录屏选区过大，请缩小区域');
  return { ...rect, outputWidth: width, outputHeight: height };
}

async function createRegionStream(source, region, onError, shouldStop = () => false) {
  const video = document.createElement('video');
  const canvas = document.createElement('canvas');
  video.muted = true;
  video.playsInline = true;
  video.setAttribute('aria-hidden', 'true');
  Object.assign(video.style, { position: 'fixed', width: '1px', height: '1px', opacity: '0', pointerEvents: 'none', left: '0', bottom: '0' });
  let stream, timer, disposed = false, failed = false, loaded, loadError, startupTimer;
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    clearInterval(timer);
    clearTimeout(startupTimer);
    video.removeEventListener('loadeddata', loaded);
    video.removeEventListener('error', loadError);
    stream?.getTracks().forEach(track => track.stop());
    video.pause();
    video.srcObject = null;
    video.remove();
    canvas.width = canvas.height = 0;
  };
  try {
    document.body.appendChild(video);
    const ready = new Promise((resolve, reject) => {
      loaded = resolve;
      loadError = () => reject(new Error('无法读取屏幕视频画面'));
      video.addEventListener('loadeddata', loaded, { once: true });
      video.addEventListener('error', loadError, { once: true });
      startupTimer = setTimeout(() => reject(new Error('等待屏幕视频超时，请重试')), 10000);
    });
    video.srcObject = source;
    // Promise.all installs rejection handlers on both promises immediately.
    await Promise.all([ready, video.play()]);
    clearTimeout(startupTimer);
    const area = recordingCrop(region, video.videoWidth, video.videoHeight);
    if (shouldStop()) throw new Error('录屏启动已取消');
    canvas.width = area.outputWidth;
    canvas.height = area.outputHeight;
    // Chromium's opaque canvas capture can drop the rightmost columns at widths
    // such as 322px before encoding (reproduced with both H.264 and VP8/VP9).
    // Keep an alpha-capable backing store; fillRect below still makes every frame opaque.
    const context = canvas.getContext('2d', { alpha: true });
    if (!context || typeof canvas.captureStream !== 'function') throw new Error('当前环境不支持区域视频裁剪');
    stream = canvas.captureStream(0);
    const track = stream.getVideoTracks()[0];
    if (!track || typeof track.requestFrame !== 'function') throw new Error('当前环境不支持区域视频帧输出');
    const draw = () => {
      if (disposed || failed || shouldStop()) return;
      try {
        // Never silently rescale/reinterpret coordinates after a resolution change.
        recordingCrop(region, video.videoWidth, video.videoHeight);
        if (video.readyState < 2) return;
        context.fillStyle = '#000';
        context.fillRect(0, 0, canvas.width, canvas.height);
        context.drawImage(video, area.x, area.y, area.width, area.height, 0, 0, area.width, area.height);
        track.requestFrame();
      } catch (error) {
        failed = true;
        clearInterval(timer);
        onError(error);
      }
    };
    draw();
    if (failed) throw new Error('无法输出录屏选区画面');
    // Not requestAnimationFrame: hidden tools/minimized windows must keep recording.
    // Main BrowserWindow already has backgroundThrottling:false.
    timer = setInterval(draw, 1000 / 30);
    return { stream, dispose, width: canvas.width, height: canvas.height };
  } catch (error) {
    dispose();
    throw error;
  }
}

module.exports = { recordingCrop, createRegionStream };
