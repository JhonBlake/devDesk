const { app, BrowserWindow, Menu, ipcMain, dialog, clipboard, ClipboardItem, nativeImage, desktopCapturer, screen, session, systemPreferences, powerSaveBlocker } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { Worker } = require('node:worker_threads');
const crypto = require('node:crypto');
const { createScreenPicker, writeClipboardImage } = require('./screen-picker.cjs');
const { getRecordingFormat, validateRecordingHeader } = require('./recording-format.cjs');
const { createIdeasStorage } = require('./ideas-storage.cjs');
const { getDataDirectory, dataDirectoryError, macMenuTemplate } = require('./app-platform.cjs');
const { getScreenSources } = require('./screen-platform.cjs');
const { translate, translateMessage, LOCALES } = require('./i18n.cjs');
let uiLocale = 'zh-CN';
const nativeText = (source, values) => translate(uiLocale, source, values);

let dataDir, startupError;
try {
  dataDir = getDataDirectory({ isPackaged: app.isPackaged, executable: app.getPath('exe'), projectRoot: path.resolve(__dirname, '..') });
  fs.mkdirSync(path.join(dataDir, 'runtime'), { recursive: true });
  fs.accessSync(dataDir, fs.constants.W_OK);
  app.setPath('userData', path.join(dataDir, 'runtime'));
} catch (err) {
  startupError = dataDirectoryError(process.platform, dataDir, err);
}
if (process.platform === 'win32') app.setAppUserModelId('local.devdesk.toolkit');
const locked = app.requestSingleInstanceLock();
if (!locked) app.quit();
let mainWindow;
const screenPicker = createScreenPicker(require('electron'), () => mainWindow);
let captureSourceId = null;
let recordingRegion = null;
function validateRecordingRegion(region) {
  const display = screen.getAllDisplays().find(item => item.id === region.displayId);
  if (!display || display.scaleFactor !== region.scaleFactor ||
      ['x', 'y', 'width', 'height'].some(key => display.bounds[key] !== region.bounds[key])) {
    throw new Error('显示器布局已变化，请重新选择录屏区域');
  }
}
function invalidateRecordingRegion() {
  recordingRegion = null;
  for (const item of recordings.values()) {
    if (item.region) item.regionInvalidated = true;
  }
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('recording:region-invalidated');
}
let closeApproved = false;
let closeRequested = false;
let activeJobs = 0;
let recordingDialogOpen = false;
const recordings = new Map();
const workers = new Set();
const pageURL = pathToFileURL(path.resolve(__dirname, '../dist/index.html')).href;
const allowedActions = new Set(['hash', 'cipher', 'rsaGenerate', 'rsa', 'jwt', 'password', 'config', 'request', 'time', 'codec', 'regex', 'diff', 'cron', 'sql', 'textBatch', 'structuralDiff']);
function bind(name, handler) {
  ipcMain.handle(name, async (event, ...args) => {
    if (event.sender !== mainWindow?.webContents || event.senderFrame?.url !== pageURL) throw new Error('禁止未授权页面访问本地工具');
    return handler(...args);
  });
}
function text(value, max = 100 * 1024 * 1024) {
  if (typeof value !== 'string' || value.length > max) throw new Error('文本类型或大小不受支持');
  return value;
}
function runCore(action, payload) {
  if (!allowedActions.has(action)) throw new Error('不支持的工具操作');
  if (activeJobs >= 8) throw new Error('正在处理的任务较多，请稍后重试');
  text(JSON.stringify(payload), 110 * 1024 * 1024);
  activeJobs++;
  return new Promise((resolve, reject) => {
    const worker = new Worker(path.join(__dirname, 'core-worker.cjs'), { workerData: { action, payload }, resourceLimits: { maxOldGenerationSizeMb: 512 } });
    workers.add(worker);
    let settled = false;
    const finish = (err, result) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      workers.delete(worker);
      activeJobs--;
      worker.terminate();
      err ? reject(err) : resolve(result);
    };
    const timer = setTimeout(() => finish(new Error(action === 'regex' ? '正则运行超过 2 秒，已终止。请检查灾难性回溯。' : '处理超时，已中止，请缩小输入规模。')), action === 'regex' ? 2000 : 60000);
    worker.once('message', msg => finish(msg.error ? new Error(msg.error) : null, msg.result));
    worker.once('error', err => finish(err));
    worker.once('exit', code => { if (!settled) finish(new Error(`计算进程意外退出（${code}）`)); });
  });
}
function readNotes() {
  const file = path.join(dataDir, 'notes.json');
  if (!fs.existsSync(file)) return { entries: {} };
  try {
    const data = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (!data.entries || typeof data.entries !== 'object' || Array.isArray(data.entries)) throw new Error('内容不正确');
    return { entries: data.entries };
  } catch (_) { throw new Error('工作记录文件损坏，未覆盖原文件。请检查 data/notes.json 或 notes.backup.json。'); }
}
function validateNotes(data) {
  if (!data || typeof data.entries !== 'object' || Array.isArray(data.entries)) throw new Error('记录格式不正确');
  for (const [day, value] of Object.entries(data.entries)) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || typeof value !== 'string') throw new Error('日期或工作内容不正确');
  }
  text(JSON.stringify(data), 20 * 1024 * 1024);
}
async function sources(size = { width: 360, height: 220 }) {
  return getScreenSources(desktopCapturer, systemPreferences, { types: ['screen', 'window'], thumbnailSize: size, fetchWindowIcons: false });
}
function stopRecording(id) {
  const item = recordings.get(id);
  if (!item) throw new Error('录屏会话不存在');
  fs.closeSync(item.fd);
  recordings.delete(id);
  if (powerSaveBlocker.isStarted(item.blocker)) powerSaveBlocker.stop(item.blocker);
  if (item.bytes) {
    try { fs.renameSync(item.temporaryPath, item.path); }
    catch { throw new Error(`录屏无法移到目标位置，已保留临时视频：${item.temporaryPath}`); }
  } else fs.unlinkSync(item.temporaryPath);
  return { path: item.path, bytes: item.bytes };
}
function bindHandlers() {
  const ideasStorage = createIdeasStorage(dataDir);
  bind('ideas:load', () => ideasStorage.load());
  bind('ideas:save', data => ideasStorage.save(data));
  // Read only an image, and only when the user explicitly invokes the QR paste action.
  bind('clipboard:read-image', async () => {
    const items = await clipboard.read();
    const item = items.find(value => value.types.includes('image/png'));
    if (!item) return null;
    const blob = await item.getType('image/png');
    if (blob.size > 20 * 1024 * 1024) throw new Error('剪贴板图片超过 20 MiB');
    const buffer = Buffer.from(await blob.arrayBuffer());
    if (buffer.length < 24 || buffer.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a' || buffer.subarray(12, 16).toString() !== 'IHDR') throw new Error('剪贴板不是有效的 PNG 图片');
    const width = buffer.readUInt32BE(16), height = buffer.readUInt32BE(20);
    if (!width || !height || width * height > 16_000_000) throw new Error('剪贴板图片超过 1600 万像素范围');
    return { mime: 'image/png', base64: buffer.toString('base64') };
  });
  bind('core:run', runCore);
  bind('app:info', () => ({ version: app.getVersion(), dataDir, platform: process.platform, arch: process.arch, offline: true }));
  // The existing trusted-page guard also protects language changes. No arbitrary
  // paths, locale downloads or renderer-provided menu definitions are accepted.
  bind('app:set-locale', locale => {
    if (!LOCALES.includes(locale)) throw new Error('语言不受支持');
    uiLocale = locale;
    mainWindow.setTitle(nativeText('DevDesk · 离线开发工具箱'));
    if (process.platform === 'darwin') Menu.setApplicationMenu(Menu.buildFromTemplate(macMenuTemplate(app, nativeText)));
    return { locale };
  });
  bind('app:close-ready', () => { closeApproved = true; mainWindow.close(); });
  bind('app:close-cancel', () => { closeRequested = false; });
  bind('clipboard:write', async value => { await clipboard.writeText(text(value)); return true; });
  bind('clipboard:image', async base64 => {
    const buffer = Buffer.from(text(base64, 96 * 1024 * 1024), 'base64');
    if (buffer.length < 24 || buffer.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a' || buffer.subarray(12, 16).toString() !== 'IHDR') throw new Error('仅支持有效的 PNG 图片');
    const width = buffer.readUInt32BE(16), height = buffer.readUInt32BE(20);
    if (!width || !height || width * height > 64 * 1024 * 1024) throw new Error('图片尺寸超出支持范围');
    const image = nativeImage.createFromBuffer(buffer);
    if (image.isEmpty()) throw new Error('图片数据无法读取');
    await writeClipboardImage(clipboard, ClipboardItem, image);
    return { ok: true, width, height };
  });
  bind('capture:region', () => {
    if (recordings.size) throw new Error('请先停止录屏，再截取自定义选区');
    return screenPicker.start('region', uiLocale);
  });
  bind('recording:region', async () => {
    if (recordings.size || recordingDialogOpen) throw new Error('请先停止录屏，再选择区域');
    const selected = await screenPicker.start('recording-region', uiLocale);
    if (selected.canceled) return selected;
    validateRecordingRegion(selected);
    recordingRegion = { ...selected, regionId: crypto.randomUUID() };
    return recordingRegion;
  });
  bind('color:pick', () => screenPicker.start('color', uiLocale));
  bind('color:cancel', () => screenPicker.cancel());
  bind('notes:load', readNotes);
  bind('notes:save', data => {
    validateNotes(data);
    const file = path.join(dataDir, 'notes.json');
    const temp = path.join(dataDir, 'notes.json.tmp');
    fs.writeFileSync(temp, JSON.stringify({ entries: data.entries }, null, 2), 'utf8');
    if (fs.existsSync(file)) fs.copyFileSync(file, path.join(dataDir, 'notes.backup.json'));
    fs.renameSync(temp, file);
    return { ok: true };
  });
  bind('file:save', async opts => {
    const name = path.basename(text(opts.suggestedName || 'export.txt', 255));
    const filters = Array.isArray(opts.filters) ? opts.filters.map(filter => ({ ...filter, name: nativeText(filter.name) })) : undefined;
    const result = await dialog.showSaveDialog(mainWindow, { defaultPath: path.join(app.getPath('downloads'), name), filters });
    if (result.canceled || !result.filePath) return { canceled: true };
    const content = opts.base64 != null ? Buffer.from(text(opts.base64, 300 * 1024 * 1024), 'base64') : text(opts.text ?? '', 150 * 1024 * 1024);
    await fs.promises.writeFile(result.filePath, content);
    return { canceled: false, path: result.filePath };
  });
  bind('capture:sources', async () => (await sources()).map(s => ({ id: s.id, name: s.name, thumbnail: s.thumbnail.toDataURL(), displayId: s.display_id })));
  bind('capture:select', async id => {
    if (!(await sources({ width: 0, height: 0 })).some(s => s.id === id)) throw new Error('屏幕或窗口已关闭，请刷新列表');
    captureSourceId = id;
    return true;
  });
  bind('capture:screenshot', async ({ sourceId, hideWindow = true }) => {
    if (!sourceId) throw new Error('请先选择屏幕或窗口');
    const wasVisible = mainWindow.isVisible();
    try {
      if (hideWindow) { mainWindow.hide(); await new Promise(r => setTimeout(r, 400)); }
      const displays = screen.getAllDisplays();
      const maxWidth = Math.max(...displays.map(d => Math.ceil(d.size.width * d.scaleFactor)));
      const maxHeight = Math.max(...displays.map(d => Math.ceil(d.size.height * d.scaleFactor)));
      const list = await sources({ width: Math.min(8192, maxWidth), height: Math.min(8192, maxHeight) });
      const target = list.find(s => s.id === sourceId);
      if (!target || target.thumbnail.isEmpty()) throw new Error('无法截取目标，请确认窗口未关闭、最小化或受内容保护');
      const size = target.thumbnail.getSize();
      return { dataUrl: target.thumbnail.toDataURL(), ...size };
    } finally { if (hideWindow && wasVisible && !mainWindow.isDestroyed()) { mainWindow.show(); mainWindow.focus(); } }
  });
  bind('window:minimize', () => mainWindow.minimize());
  bind('window:restore', () => { mainWindow.restore(); mainWindow.show(); mainWindow.focus(); });
  bind('recording:start', async (options = {}) => {
    const format = options?.format ?? 'webm';
    const { extension, label } = getRecordingFormat(format);
    if (recordings.size || recordingDialogOpen) throw new Error('已有录屏正在进行或等待选择保存位置');
    const region = options.regionId == null ? null : recordingRegion;
    if (options.regionId != null && (!region || options.regionId !== region.regionId)) throw new Error('录屏区域已失效，请重新框选');
    if (region) validateRecordingRegion(region);
    recordingDialogOpen = true;
    try {
      const date = new Date().toISOString().replace(/[:.]/g, '-');
      const result = await dialog.showSaveDialog(mainWindow, { defaultPath: path.join(app.getPath('videos'), `DevDesk-${date}.${extension}`), filters: [{ name: nativeText('{format} 视频', { format: label }), extensions: [extension] }] });
      if (result.canceled || !result.filePath) return { canceled: true };
      let destination = result.filePath;
      if (!path.extname(destination)) {
        destination += `.${extension}`;
        if (fs.existsSync(destination)) {
          const overwrite = await dialog.showMessageBox(mainWindow, { type: 'warning', message: nativeText('文件已存在，是否覆盖？\n{path}', { path: destination }), buttons: [nativeText('取消'), nativeText('覆盖')], defaultId: 0, cancelId: 0 });
          if (overwrite.response !== 1) return { canceled: true };
        }
      }
      if (path.extname(destination).toLowerCase() !== `.${extension}`) throw new Error(`请使用 .${extension} 扩展名保存所选录屏格式`);
      // Revalidate after the native save dialog; never start from stale display geometry.
      if (region) {
        if (recordingRegion !== region) throw new Error('录屏区域已失效，请重新框选');
        validateRecordingRegion(region);
        if (!(await sources({ width: 0, height: 0 })).some(item => item.id === region.sourceId)) throw new Error('录屏显示器已不可用，请重新框选');
      }
      const id = crypto.randomUUID();
      // Stage in the same directory: canceled/failed startup must not truncate an
      // existing recording that the user had selected as the eventual destination.
      const temporaryPath = path.join(path.dirname(destination), `.devdesk-recording-${id}.${extension}`);
      const fd = fs.openSync(temporaryPath, 'wx');
      recordings.set(id, { fd, temporaryPath, path: destination, format, region, bytes: 0, blocker: powerSaveBlocker.start('prevent-display-sleep') });
      return { id, path: destination, format, region };
    } finally { recordingDialogOpen = false; }
  });
  bind('recording:chunk', ({ id, base64 }) => {
    const item = recordings.get(id);
    if (!item) throw new Error('录屏会话已关闭');
    const chunk = Buffer.from(text(base64, 24 * 1024 * 1024), 'base64');
    if (!chunk.length) return { ok: true };
    if (!item.bytes) validateRecordingHeader(item.format, chunk);
    let written = 0;
    while (written < chunk.length) {
      const count = fs.writeSync(item.fd, chunk, written, chunk.length - written);
      if (!count) throw new Error('录屏磁盘写入中断');
      written += count;
      item.bytes += count;
    }
    return { ok: true };
  });
  bind('recording:stop', ({ id }) => stopRecording(id));
  bind('recording:abort', ({ id }) => {
    if (recordings.has(id)) {
      stopRecording(id);
    }
    return { ok: true };
  });
}
app.on('second-instance', () => { if (mainWindow) { mainWindow.restore(); mainWindow.show(); mainWindow.focus(); } });
app.whenReady().then(() => {
  if (!locked) return;
  if (startupError) { dialog.showErrorBox(nativeText('无法写入数据目录'), translateMessage(uiLocale, startupError)); app.quit(); return; }
  session.defaultSession.webRequest.onBeforeRequest({ urls: ['http://*/*', 'https://*/*', 'ws://*/*', 'wss://*/*', 'ftp://*/*'] }, (_, callback) => callback({ cancel: true }));
  session.defaultSession.setPermissionRequestHandler((contents, permission, callback) => callback(contents === mainWindow?.webContents && ['media', 'display-capture', 'clipboard-sanitized-write'].includes(permission)));
  session.defaultSession.setPermissionCheckHandler((contents, permission) => contents === mainWindow?.webContents && ['media', 'display-capture', 'clipboard-sanitized-write'].includes(permission));
  session.defaultSession.setDisplayMediaRequestHandler(async (request, callback) => {
    try {
      if (request.frame.url !== pageURL || !captureSourceId) return callback({});
      // Consume the one-shot selection before awaiting OS capture permission.
      const requestedSourceId = captureSourceId;
      captureSourceId = null;
      const source = (await sources({ width: 0, height: 0 })).find(s => s.id === requestedSourceId);
      const recording = [...recordings.values()][0];
      if (recording?.region) {
        if (recording.regionInvalidated || source?.id !== recording.region.sourceId) return callback({});
        validateRecordingRegion(recording.region);
      }
      callback(source ? { video: source } : {});
    } catch (_) { callback({}); }
  });
  bindHandlers();
  for (const event of ['display-added', 'display-removed', 'display-metrics-changed']) screen.on(event, invalidateRecordingRegion);
  mainWindow = new BrowserWindow({
    width: 1440, height: 960, minWidth: 1060, minHeight: 700,
    title: nativeText('DevDesk · 离线开发工具箱'), backgroundColor: '#f5f6fa',
    autoHideMenuBar: true, show: false,
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), nodeIntegration: false, contextIsolation: true, sandbox: true, spellcheck: false, backgroundThrottling: false }
  });
  if (process.platform === 'darwin') Menu.setApplicationMenu(Menu.buildFromTemplate(macMenuTemplate(app, nativeText)));
  else mainWindow.setMenu(null);
  mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  mainWindow.webContents.on('will-navigate', (event, url) => { if (url !== pageURL) event.preventDefault(); });
  mainWindow.webContents.on('will-attach-webview', event => event.preventDefault());
  mainWindow.webContents.on('render-process-gone', () => {
    screenPicker.cancel();
    for (const id of recordings.keys()) { try { stopRecording(id); } catch (_) {} }
    closeApproved = true;
    closeRequested = false;
    dialog.showMessageBox(mainWindow, { type: 'error', message: nativeText('界面进程已退出，请关闭并重新打开工具。已保存的工作记录不受影响；若正在录屏，已有分片已关闭保存，但末尾可能不完整。'), buttons: [nativeText('知道了')] });
  });
  mainWindow.once('ready-to-show', () => mainWindow.show());
  mainWindow.on('close', event => {
    screenPicker.cancel();
    if (recordings.size) {
      event.preventDefault();
      dialog.showMessageBox(mainWindow, { type: 'info', message: nativeText('请先停止录屏，等待文件保存完成后再关闭。'), buttons: [nativeText('知道了')] });
      return;
    }
    if (!closeApproved && !mainWindow.webContents.isCrashed()) {
      event.preventDefault();
      if (!closeRequested) { closeRequested = true; mainWindow.webContents.send('app:before-close'); }
    }
  });
  mainWindow.loadURL(pageURL);
});
app.on('window-all-closed', () => app.quit());
app.on('before-quit', event => {
  if (!closeApproved && mainWindow && !mainWindow.isDestroyed()) {
    event.preventDefault();
    mainWindow.close();
    return;
  }
  for (const worker of workers) worker.terminate();
  for (const id of recordings.keys()) { try { stopRecording(id); } catch (_) {} }
});
