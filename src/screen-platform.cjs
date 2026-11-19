const { inflateSync } = require('node:zlib');

const macPermissionHelp = '请打开“系统设置 → 隐私与安全 → 屏幕录制 / 屏幕与系统音频录制”，允许 DevDesk 录制屏幕，然后完全退出 DevDesk 并重新打开（可使用 Cmd+Q 退出）。';

function macScreenCaptureError(error) {
  const hasCause = arguments.length > 0;
  return new Error(`macOS 无法捕获屏幕。${macPermissionHelp}${hasCause ? ` 原始错误：${error?.message || String(error)}` : ''}`, hasCause ? { cause: error } : undefined);
}

async function getScreenSources(desktopCapturer, systemPreferences, options, platform = process.platform) {
  // Preserve Windows capture results and the original error object verbatim.
  if (platform !== 'darwin') return desktopCapturer.getSources(options);
  let status;
  try {
    status = systemPreferences.getMediaAccessStatus('screen');
  } catch (error) { throw macScreenCaptureError(error); }
  if (status === 'denied' || status === 'restricted') throw macScreenCaptureError();
  // not-determined must reach getSources so macOS can present its own consent UI.
  // askForMediaAccess only supports microphone/camera; never change system permissions.
  let sources;
  try {
    sources = await desktopCapturer.getSources(options);
  } catch (error) { throw macScreenCaptureError(error); }
  if (!sources.length) throw macScreenCaptureError(new Error('未获取到屏幕或窗口画面'));
  return sources;
}

function decodeSinglePixelPNG(png) {
  // Only decode Electron's crop({ width: 1, height: 1 }).toPNG(), not arbitrary
  // images. Bound compressed input and inflation independently to avoid large allocations.
  const invalid = () => new Error('无法读取屏幕像素：无效或不支持的单像素 PNG');
  if (!Buffer.isBuffer(png) || png.length > 1024 * 1024 || png.length < 45 ||
      !png.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) throw invalid();
  let offset = 8, channels, bytesPerSample, ended = false;
  const data = [];
  while (offset < png.length) {
    if (offset + 12 > png.length) throw invalid();
    const length = png.readUInt32BE(offset);
    const type = png.toString('ascii', offset + 4, offset + 8);
    const end = offset + 12 + length;
    if (end > png.length || (!channels && type !== 'IHDR')) throw invalid();
    const chunk = png.subarray(offset + 8, end - 4);
    if (type === 'IHDR') {
      if (channels || length !== 13 || chunk.readUInt32BE(0) !== 1 || chunk.readUInt32BE(4) !== 1 ||
          ![8, 16].includes(chunk[8]) || chunk[10] !== 0 || chunk[11] !== 0 || chunk[12] !== 0) throw invalid();
      // PNG specifies channel order, unlike the platform-specific NativeImage bitmap.
      channels = { 0: 1, 2: 3, 4: 2, 6: 4 }[chunk[9]];
      if (!channels) throw invalid(); // Palette and packed/sub-byte pixels are not supported.
      bytesPerSample = chunk[8] / 8;
    } else if (type === 'IDAT') {
      data.push(chunk);
    } else if (type === 'IEND') {
      if (length !== 0 || end !== png.length) throw invalid();
      ended = true;
    } else if (type !== 'PLTE' && !(png[offset + 4] & 32)) {
      throw invalid(); // Unknown critical chunks cannot be interpreted safely.
    }
    offset = end;
  }
  if (!ended || !data.length) throw invalid();
  let row;
  try { row = inflateSync(Buffer.concat(data), { maxOutputLength: 1 + channels * bytesPerSample }); }
  catch (_) { throw invalid(); }
  if (row.length !== 1 + channels * bytesPerSample || row[0] > 4) throw invalid();
  // Filters 0..4 all predict zero for the first (and only) pixel: left, up and
  // upper-left are zero for every channel. PNG is unassociated RGB; ignore alpha.
  // For 16-bit samples take the most significant byte, matching 8-bit RGB output.
  const sample = channel => row[1 + channel * bytesPerSample];
  return channels < 3 ? [sample(0), sample(0), sample(0)] : [sample(0), sample(1), sample(2)];
}

module.exports = { getScreenSources, macScreenCaptureError, decodeSinglePixelPNG };
