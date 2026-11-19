const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { getWindowsMonitors } = require('./screen-geometry.cjs');
const { getScreenSources, macScreenCaptureError, decodeSinglePixelPNG } = require('./screen-platform.cjs');

function pixelAt(image, u, v, platform = process.platform) {
  if (![u, v].every(value => typeof value === 'number' && Number.isFinite(value) && value >= 0 && value < 1)) {
    throw new Error('无效的取色坐标');
  }
  const { width, height } = image.getSize();
  if (width < 1 || height < 1) throw new Error('屏幕图像为空');
  const x = Math.min(width - 1, Math.floor(u * width));
  const y = Math.min(height - 1, Math.floor(v * height));
  const pixel = image.crop({ x, y, width: 1, height: 1 });
  let rgb;
  if (platform === 'darwin') {
    rgb = decodeSinglePixelPNG(pixel.toPNG());
  } else {
    // Windows NativeImage bitmaps are BGRA. Crop before reading to avoid copying a full display.
    const bytes = pixel.toBitmap();
    if (bytes.length < 4) throw new Error('无法读取屏幕像素');
    rgb = [bytes[2], bytes[1], bytes[0]];
  }
  return { sRGBHex: `#${rgb.map(value => value.toString(16).padStart(2, '0')).join('').toUpperCase()}` };
}

function regionRect(image, point) {
  const { x1, y1, x2, y2 } = point || {};
  if (![x1, y1, x2, y2].every(value => typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 1)) throw new Error('无效的截图选区');
  const { width, height } = image.getSize();
  const left = Math.round(Math.min(x1, x2) * width), top = Math.round(Math.min(y1, y2) * height);
  const right = Math.round(Math.max(x1, x2) * width), bottom = Math.round(Math.max(y1, y2) * height);
  if (right - left < 2 || bottom - top < 2) throw new Error('选区过小，请重新拖拽');
  return { x: left, y: top, width: right - left, height: bottom - top };
}

let pendingClipboardWrite = null;
function writeClipboardImage(clipboard, ClipboardItem, image) {
  // OS clipboard writes cannot be canceled. Serialize all image writes so a
  // canceled older picker cannot overwrite a newer screenshot/annotation result.
  const write = async () => {
    await clipboard.write([new ClipboardItem({ 'image/png': new Blob([image.toPNG()], { type: 'image/png' }) })]);
    if (!await clipboard.has('image/png')) throw new Error('剪贴板写入失败，请重试');
  };
  const operation = pendingClipboardWrite ? pendingClipboardWrite.catch(() => {}).then(write) : write();
  pendingClipboardWrite = operation;
  const clear = () => { if (pendingClipboardWrite === operation) pendingClipboardWrite = null; };
  void operation.then(clear, clear);
  return operation;
}

function createScreenPicker({ BrowserWindow, desktopCapturer, systemPreferences, screen, ipcMain, globalShortcut, clipboard, ClipboardItem }, getMainWindow, readMonitors = getWindowsMonitors, platform = process.platform) {
  const pickerURL = pathToFileURL(path.resolve(__dirname, '../dist/color-picker.html')).href;
  let active = null;
  function finish(current, result, error) {
    if (active !== current) return;
    active = null;
    clearTimeout(current.timer);
    if (current.escapeRegistered) globalShortcut.unregister('Escape');
    for (const event of ['display-added', 'display-removed', 'display-metrics-changed']) screen.removeListener(event, current.displayChanged);
    for (const record of current.records.values()) {
      if (!record.window.isDestroyed()) record.window.destroy();
    }
    current.records.clear(); // Screenshots exist in memory only, never on disk.
    if (current.wasVisible && !current.main.isDestroyed()) {
      current.main.show();
      current.main.focus();
    }
    if (error) current.reject(error); else current.resolve(result);
  }
  function checkOverlayBounds(overlay, bounds) {
    if (platform !== 'darwin') return;
    // Electron documents that macOS can clamp y to the menu bar. Never compensate
    // by guessing an offset: the captured desktop and clickable overlay must align.
    const actual = overlay.getBounds();
    if (['x', 'y', 'width', 'height'].some(key => actual[key] !== bounds[key])) {
      throw new Error('macOS 屏幕选择窗口与显示器位置不一致，已取消以避免选区错位（菜单栏或 Space 限制）；请退出其他应用的全屏模式后重试');
    }
  }
  function showWhenReady(current) {
    if (active !== current || current.building || current.shown || !current.records.size || [...current.records.values()].some(item => !item.ready)) return;
    try {
      for (const item of current.records.values()) checkOverlayBounds(item.window, item.bounds);
      clearTimeout(current.timer);
      current.timer = setTimeout(() => finish(current, { canceled: true }), 120000);
      const cursorDisplay = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
      for (const item of current.records.values()) {
        item.window.showInactive();
        checkOverlayBounds(item.window, item.bounds);
      }
      const focus = [...current.records.values()].find(item => item.displayId === cursorDisplay.id) || current.records.values().next().value;
      focus.window.focus();
      for (const item of current.records.values()) checkOverlayBounds(item.window, item.bounds);
      current.shown = true;
    } catch (error) { finish(current, null, error); }
  }
  function authorized(event) {
    const record = active?.records.get(event.sender.id);
    if (!record || event.sender !== record.window.webContents || event.senderFrame !== event.sender.mainFrame || event.senderFrame.url !== pickerURL) {
      throw new Error('禁止未授权页面访问屏幕取色');
    }
    try { checkOverlayBounds(record.window, record.bounds); }
    catch (error) { finish(active, null, error); throw error; }
    return record;
  }
  ipcMain.handle('picker:frame', event => {
    const record = authorized(event);
    return { mode: active.mode, locale: active.locale, dataUrl: record.image.toDataURL(), ...record.image.getSize() };
  });
  ipcMain.handle('picker:ready', event => {
    const record = authorized(event);
    record.ready = true;
    showWhenReady(active);
  });
  ipcMain.handle('picker:select', (event, point) => {
    const record = authorized(event);
    if (active.mode !== 'color') throw new Error('当前为截图选区模式');
    if (!record.ready || active.building) throw new Error('取色画面尚未就绪');
    const result = pixelAt(record.image, point?.u, point?.v, platform);
    finish(active, { canceled: false, ...result });
  });
  ipcMain.handle('picker:region', async (event, point) => {
    const record = authorized(event), current = active;
    if (!['region', 'recording-region'].includes(current.mode) || !record.ready || current.building || current.writing) throw new Error('截图选区尚未就绪');
    const area = regionRect(record.image, point);
    if (current.mode === 'recording-region') {
      const { width, height } = record.image.getSize();
      finish(current, {
        canceled: false, sourceId: record.sourceId, displayId: record.displayId, rect: area,
        screenWidth: width, screenHeight: height, bounds: { ...record.bounds }, scaleFactor: record.scaleFactor
      });
      return;
    }
    const image = record.image.crop(area);
    const dataUrl = image.toDataURL();
    current.writing = true;
    try {
      await writeClipboardImage(clipboard, ClipboardItem, image);
      finish(current, { canceled: false, copied: true, dataUrl, width: area.width, height: area.height });
    } finally { current.writing = false; }
  });
  ipcMain.handle('picker:cancel', event => { authorized(event); finish(active, { canceled: true }); });
  ipcMain.handle('picker:failed', event => { authorized(event); finish(active, null, new Error('无法显示屏幕取色画面，请重试')); });

  async function start(mode = 'color', locale = 'zh-CN') {
    if (!['color', 'region', 'recording-region'].includes(mode)) throw new Error('无效的屏幕选择模式');
    if (!['win32', 'darwin'].includes(platform)) throw new Error('屏幕选择目前仅支持 Windows 和 macOS');
    if (active) throw new Error('屏幕选择已在进行中');
    const main = getMainWindow();
    if (!main || main.isDestroyed()) throw new Error('主窗口不可用');
    let current;
    const result = new Promise((resolve, reject) => {
      current = { mode, locale: locale === 'en' ? 'en' : 'zh-CN', main, wasVisible: main.isVisible(), records: new Map(), building: true, resolve, reject };
    });
    active = current;
    current.displayChanged = () => finish(current, { canceled: true });
    for (const event of ['display-added', 'display-removed', 'display-metrics-changed']) screen.on(event, current.displayChanged);
    current.escapeRegistered = globalShortcut.register('Escape', () => finish(current, { canceled: true }));
    current.timer = setTimeout(() => finish(current, null, new Error('屏幕取色启动超时，请重试')), 20000);
    void (async () => {
      try {
        const monitors = platform === 'win32' ? await readMonitors() : null;
        if (active !== current) return;
        main.hide();
        // Wait for Windows to repaint the other applications after hiding DevDesk.
        // macOS also needs the hidden main window removed before any capture begins.
        await new Promise(resolve => setTimeout(resolve, 400));
        if (active !== current) return;
        const displays = screen.getAllDisplays().map(display => ({ ...display, bounds: { ...display.bounds }, size: display.size && { ...display.size } }));
        if (!displays.length) throw new Error('未找到可用显示器');
        const frames = [];
        // Capture every resolution at its native size: a shared max thumbnail can upscale
        // a smaller display, changing colors through interpolation. Never show overlays yet.
        for (const display of displays) {
          let monitor;
          if (platform === 'win32') {
            const origin = display.nativeOrigin || screen.dipToScreenPoint(display.bounds);
            monitor = monitors.find(item => item.x === origin.x && item.y === origin.y);
            if (!monitor) throw new Error('显示器布局已变化，请重新开始取色');
          } else {
            const dip = display.size || display.bounds;
            if (!['x', 'y', 'width', 'height'].every(key => Number.isSafeInteger(display.bounds[key])) ||
                !['width', 'height'].every(key => dip[key] > 0 && dip[key] === display.bounds[key]) ||
                !Number.isFinite(display.scaleFactor) || display.scaleFactor <= 0) throw new Error('显示器布局无效，请重新开始取色');
            // macOS display geometry is DIP. Only accept a native thumbnail matching
            // these backing pixels; never infer scale from a resized capture.
            monitor = { width: Math.round(dip.width * display.scaleFactor), height: Math.round(dip.height * display.scaleFactor) };
          }
          if (![monitor.width, monitor.height].every(value => Number.isSafeInteger(value) && value > 0) ||
              monitor.width * monitor.height > 64 * 1024 * 1024) throw new Error('显示器原生分辨率无效或超出支持范围');
          const captures = await getScreenSources(desktopCapturer, systemPreferences, { types: ['screen'], thumbnailSize: { width: monitor.width, height: monitor.height }, fetchWindowIcons: false }, platform);
          if (active !== current) return;
          const matches = captures.filter(item => item.display_id === String(display.id));
          const source = (platform === 'win32' || matches.length === 1 ? matches[0] : null) || (displays.length === 1 && captures.length === 1 ? captures[0] : null);
          if (!source) throw new Error(platform === 'darwin' ? '无法匹配显示器画面，请确认显示器布局后重试' : '无法读取显示器画面，请确认屏幕未受内容保护');
          if (source.thumbnail.isEmpty()) {
            const error = new Error('无法读取显示器画面，请确认屏幕未受内容保护');
            throw platform === 'darwin' ? macScreenCaptureError(error) : error;
          }
          const size = source.thumbnail.getSize();
          if (size.width !== monitor.width || size.height !== monitor.height) throw new Error('无法按原生分辨率捕获屏幕，请重新开始取色');
          const bounds = platform === 'darwin' ? { ...display.bounds } : { ...display.bounds, width: Math.round(monitor.width / display.scaleFactor), height: Math.round(monitor.height / display.scaleFactor) };
          frames.push({ display, bounds, image: source.thumbnail, sourceId: source.id });
        }
        for (const { display, bounds, image, sourceId } of frames) {
          const overlay = new BrowserWindow({
            ...bounds, show: false, frame: false, thickFrame: false, hasShadow: false,
            transparent: false, backgroundColor: '#000000', resizable: false, movable: false,
            minimizable: false, maximizable: false, skipTaskbar: true, alwaysOnTop: true,
            enableLargerThanScreen: true, autoHideMenuBar: true,
            ...(platform === 'darwin' ? { type: 'panel', fullscreenable: false } : {}),
            webPreferences: { preload: path.join(__dirname, 'color-picker-preload.cjs'), nodeIntegration: false, contextIsolation: true, sandbox: true, spellcheck: false, backgroundThrottling: false }
          });
          const record = { window: overlay, image, sourceId, displayId: display.id, bounds: { ...display.bounds }, scaleFactor: display.scaleFactor, ready: false };
          current.records.set(overlay.webContents.id, record);
          overlay.setMenu(null);
          overlay.setAlwaysOnTop(true, 'screen-saver');
          if (platform === 'darwin') {
            // Stay in the current Space, including other apps' fullscreen Spaces.
            // Do not enter asynchronous native fullscreen or transform the app type.
            overlay.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true, skipTransformProcessType: true });
          }
          overlay.setBounds(bounds);
          checkOverlayBounds(overlay, bounds);
          overlay.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
          overlay.webContents.on('will-navigate', event => event.preventDefault());
          overlay.webContents.on('will-attach-webview', event => event.preventDefault());
          overlay.webContents.on('before-input-event', (event, input) => {
            if (input.key === 'Escape') { event.preventDefault(); finish(current, { canceled: true }); }
          });
          overlay.webContents.on('render-process-gone', () => finish(current, null, new Error('取色窗口意外退出，请重试')));
          overlay.on('closed', () => finish(current, { canceled: true }));
          void overlay.loadURL(pickerURL).catch(() => finish(current, null, new Error('取色页面加载失败')));
        }
        current.building = false;
        showWhenReady(current);
      } catch (error) { finish(current, null, error); }
    })();
    return result;
  }
  return { start, cancel() { if (active) finish(active, { canceled: true }); } };
}
module.exports = { createScreenPicker, pixelAt, regionRect, writeClipboardImage };
