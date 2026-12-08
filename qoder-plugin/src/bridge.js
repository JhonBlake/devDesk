// DevDesk page inside a Qoder MCP App. The sandboxed page has no network or
// file access: calculations, records and saves are relayed by the host to this
// plugin's MCP server. Tool inputs never enter a model request.
import { MAX_EXPORT_BYTES } from './export-limit.js';

const PROTOCOL = '2026-01-26';
const VERSION = '0.1.0';
const MAX_REQUEST_CHARACTERS = 24 * 1024 * 1024;
const pending = new Map();
const hostListeners = new Set();
let sequence = 0;
let ready = false;
let closed = false;
let hostCapabilities = {};
let downloadSupported = false;
let initialResult;
let host = { theme: 'light', locale: 'zh-CN' };
let locale = 'zh-CN';
let picker;
const text = (zh, en) => locale === 'en' ? en : zh;
const send = message => window.parent.postMessage({ jsonrpc: '2.0', ...message }, '*');

function request(method, params, timeout = 70000) {
  if (closed || pending.size >= 32) return Promise.reject(new Error(text('Qoder 应用连接已关闭或繁忙，请重新打开 DevDesk。', 'The Qoder app connection is closed or busy. Reopen DevDesk.')));
  const id = `devdesk-${++sequence}`;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      pending.delete(id);
      reject(new Error(text('Qoder 连接超时，结果未确认。请重新读取记录后再操作。', 'The Qoder connection timed out; the outcome is unconfirmed. Reload the records before continuing.')));
    }, timeout);
    pending.set(id, { resolve, reject, timer });
    try { send({ id, method, params }); }
    catch (error) { clearTimeout(timer); pending.delete(id); reject(error); }
  });
}

const hostErrors = {
  MCP_APP_HOST_REQUEST_LIMIT: ['Qoder 正在处理其他请求，请稍后重试。', 'Qoder is handling other requests. Try again shortly.'],
  MCP_APP_SESSION_EXPIRED: ['Qoder 应用实例已关闭，请重新打开 DevDesk。', 'This Qoder app instance closed. Reopen DevDesk.'],
  MCP_APP_SESSION_REVOKED: ['Qoder 应用实例已关闭或授权已撤销，请重新打开 DevDesk。', 'This Qoder app instance closed or its access was revoked. Reopen DevDesk.'],
  MCP_APP_RESPONSE_TOO_LARGE: ['结果超过 Qoder 单次响应上限（约 4 MiB），请减小输入后重试。', 'The result exceeds the Qoder response limit (about 4 MiB). Reduce the input and try again.'],
  MCP_APP_SERVER_UNAVAILABLE: ['DevDesk 插件服务当前不可用，请检查插件是否已启用后重试。', 'The DevDesk plugin server is unavailable. Check that the plugin is enabled, then try again.'],
  MCP_APP_TOOL_NOT_ALLOWED: ['Qoder 未允许该操作，请重新打开 DevDesk。', 'Qoder did not allow this operation. Reopen DevDesk.'],
  MCP_APP_DOWNLOAD_TOO_LARGE: ['文件超过 Qoder 单次保存上限。', 'The file exceeds the Qoder save limit.'],
};
function hostFailure(error) {
  const raw = typeof error === 'string' ? error : error?.message || '';
  const code = Object.keys(hostErrors).find(item => raw.includes(item));
  return new Error(code ? text(...hostErrors[code]) : text(`Qoder 未完成该请求：${raw || '未知错误'}`, `Qoder did not complete the request: ${raw || 'unknown error'}`));
}

async function call(name, args) {
  if (closed) throw new Error(text('Qoder 应用实例已关闭，请重新打开 DevDesk。', 'This Qoder app instance closed. Reopen DevDesk.'));
  if (!ready) throw new Error(text('Qoder 应用尚未连接，请稍候或重新打开 DevDesk。', 'The Qoder app is not connected yet. Wait a moment or reopen DevDesk.'));
  if (JSON.stringify(args).length > MAX_REQUEST_CHARACTERS) throw new Error(text('请求超过 24 MiB 上限，请减小输入。', 'The request exceeds the 24 MiB limit. Reduce the input.'));
  const result = await request('tools/call', { name, arguments: args });
  if (result?.isError) {
    const detail = result.structuredContent;
    // Storage and worker codes keep their messages so the UI can translate them.
    throw detail?.code ? Object.assign(new Error(detail.message), { code: detail.code })
      : new Error(result.content?.[0]?.text || text('DevDesk 插件服务未完成该操作。', 'The DevDesk plugin server did not complete the operation.'));
  }
  return result.structuredContent;
}

function fileName(name) {
  return String(name || 'download').split(/[\\/]/).pop().replace(/[\u0000-\u001f\u007f<>:"|?*]/g, '_').slice(0, 200) || 'download';
}
// Qoder offers the last URI path segment as the file name in its Save As dialog.
function exportUri(name) {
  try { return `devdesk://download/${encodeURIComponent(fileName(name))}`; }
  catch { return 'devdesk://download/download'; }
}
async function download(contents) {
  if (closed) throw new Error(text('Qoder 应用实例已关闭，请重新打开 DevDesk。', 'This Qoder app instance closed. Reopen DevDesk.'));
  if (!downloadSupported) throw new Error(text('当前 Qoder 会话不支持保存文件。', 'This Qoder session cannot save files.'));
  const result = await request('ui/download-file', { contents }, 300000);
  return { canceled: result?.isError === true };
}
function binaryType(name) {
  const extension = name.split('.').pop().toLowerCase();
  return extension === 'png' ? 'image/png' : extension === 'mp4' ? 'video/mp4' : extension === 'webm' ? 'video/webm' : 'application/octet-stream';
}
function checkSize(bytes) {
  if (bytes > MAX_EXPORT_BYTES) throw new Error(text('文件超过 Qoder 单次保存上限（12 MiB），请缩短录屏、裁剪图片或减小导出内容。', 'The file exceeds the Qoder save limit (12 MiB). Record a shorter clip, crop the image, or reduce the exported content.'));
}
async function saveFile(options = {}) {
  const name = fileName(options.suggestedName);
  let resource;
  if (options.base64 != null) {
    const bytes = Math.floor(options.base64.length * 3 / 4) - (options.base64.endsWith('==') ? 2 : options.base64.endsWith('=') ? 1 : 0);
    checkSize(bytes);
    resource = { uri: exportUri(name), mimeType: binaryType(name), blob: options.base64 };
  } else {
    const content = options.text ?? '';
    checkSize(new TextEncoder().encode(content).length);
    resource = { uri: exportUri(name), mimeType: 'text/plain;charset=utf-8', text: content };
  }
  return download([{ type: 'resource', resource }]);
}
function readBase64(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',')[1]);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}
async function saveBlob(blob, name) {
  checkSize(blob.size);
  return download([{ type: 'resource', resource: { uri: exportUri(name), mimeType: binaryType(fileName(name)), blob: await readBase64(blob) } }]);
}

async function copy(value) {
  if (navigator.clipboard?.writeText) {
    try { await navigator.clipboard.writeText(value); return true; }
    catch { /* Qoder may withhold the asynchronous clipboard; try a selection copy. */ }
  }
  const area = document.createElement('textarea');
  area.value = value; area.setAttribute('readonly', '');
  area.style.position = 'fixed'; area.style.opacity = '0';
  document.body.append(area); area.select();
  let copied = false;
  try { copied = document.execCommand('copy'); }
  catch { /* Report the unavailable clipboard below. */ }
  finally { area.remove(); }
  if (!copied) throw new Error(text('Qoder 未开放剪贴板，请手动选择并复制。', 'Clipboard unavailable. Select and copy the text manually.'));
  return true;
}
async function copyImage(base64) {
  if (!navigator.clipboard?.write || !globalThis.ClipboardItem) throw new Error(text('Qoder 未开放图片剪贴板，请导出 PNG。', 'Image clipboard unavailable. Export a PNG instead.'));
  const bytes = Uint8Array.from(atob(base64), char => char.charCodeAt(0));
  await navigator.clipboard.write([new ClipboardItem({ 'image/png': new Blob([bytes], { type: 'image/png' }) })]);
  return { ok: true };
}
async function readClipboardImage() {
  if (!navigator.clipboard?.read) throw new Error(text('Qoder 未开放读取剪贴板，请选择本地图片。', 'Clipboard reading unavailable. Choose a local image.'));
  const items = await navigator.clipboard.read();
  const item = items.find(value => value.types.includes('image/png'));
  if (!item) return null;
  const blob = await item.getType('image/png');
  if (blob.size > 20 * 1024 * 1024) throw new Error('PNG > 20 MiB');
  return { mime: 'image/png', base64: await readBase64(blob) };
}
async function pickScreenColor() {
  if (!globalThis.EyeDropper) throw new Error(text('当前 Qoder 不支持 EyeDropper，仍可使用颜色转换和系统调色板。', 'This Qoder build does not support EyeDropper. Color conversion and the color input remain available.'));
  picker = new AbortController();
  try { return await new EyeDropper().open({ signal: picker.signal }); }
  catch (error) { if (error.name === 'AbortError') return { canceled: true }; throw error; }
  finally { picker = undefined; }
}

const versions = {};
const dirty = new Map();
let recovering = 0;
let storageKey;
function recoveryKey(kind) { return `${storageKey}:${kind}`; }
function removeRecovery(kind) { try { sessionStorage.removeItem(recoveryKey(kind)); } catch { /* Host save has already succeeded. */ } }
function chooseRecovery(kind, raw, canRestore) {
  // A conflicting draft is never silently discarded or written over newer data.
  return new Promise(resolve => {
    const dialog = document.createElement('dialog');
    const heading = document.createElement('h2');
    heading.textContent = text('发现未保存的恢复副本', 'Unsaved recovery copy found');
    const description = document.createElement('p');
    description.textContent = canRestore
      ? text('可恢复并保存，或保存副本文件后沿用插件服务中的版本。', 'Restore and save, or save the copy as a file and keep the plugin server version.')
      : text('记录已改变或副本格式异常。请先保存副本；不会覆盖已有记录。', 'Records changed or this copy is malformed. Save it first; existing records will not be overwritten.');
    dialog.append(heading, description);
    const button = (label, action) => { const node = document.createElement('button'); node.textContent = label; node.style.margin = '8px'; node.onclick = action; dialog.append(node); };
    const finish = value => { dialog.close(); dialog.remove(); resolve(value); };
    button(text('保存副本 JSON', 'Save copy as JSON'), () => void saveBlob(new Blob([raw], { type: 'application/json' }), `devdesk-${kind}-recovery.json`).catch(error => { description.textContent = error.message; }));
    if (canRestore) button(text('恢复并保存', 'Restore and save'), () => finish('restore'));
    button(text('丢弃副本，加载已有记录', 'Discard copy and load saved records'), () => finish('current'));
    button(text('取消，保留副本', 'Cancel and keep copy'), () => finish('cancel'));
    dialog.addEventListener('cancel', event => { event.preventDefault(); finish('cancel'); });
    document.body.append(dialog); dialog.showModal();
  });
}
function markRecovery(kind, value) {
  if (!storageKey) return;
  try { sessionStorage.setItem(recoveryKey(kind), JSON.stringify({ revision: versions[kind], value })); }
  catch { /* Saving to the plugin server remains authoritative. */ }
}
function markDirty(kind, value) {
  if (!['notes', 'ideas'].includes(kind)) return;
  dirty.set(kind, value);
  // Only notes/ideas get a same-tab crash-recovery copy. Never persist ordinary
  // tool input, secrets, crypto output, request bodies, or clipboard contents.
  markRecovery(kind, value);
}
async function load(kind) {
  const snapshot = await call(`devdesk_${kind}_load`, {});
  versions[kind] = snapshot.revision;
  let stored;
  try { stored = storageKey && sessionStorage.getItem(recoveryKey(kind)); } catch { /* Storage may be disabled by the host. */ }
  if (stored) {
    let draft;
    try { draft = JSON.parse(stored); } catch { /* Offer the malformed copy for export rather than discard it. */ }
    recovering++;
    try {
      const choice = await chooseRecovery(kind, stored, draft?.revision === snapshot.revision && draft?.value != null);
      if (choice === 'cancel') throw new Error(text('恢复已取消，副本仍保留。可点击重新读取再处理。', 'Recovery canceled; the copy is retained. Reload records to handle it.'));
      if (choice === 'restore') {
        const result = await call(`devdesk_${kind}_save`, { value: draft.value, expectedRevision: snapshot.revision });
        versions[kind] = result.revision;
        removeRecovery(kind);
        return draft.value;
      }
      removeRecovery(kind);
    } finally { recovering--; }
  }
  return snapshot.value;
}
async function save(kind, value) {
  const result = await call(`devdesk_${kind}_save`, { value, expectedRevision: versions[kind] });
  versions[kind] = result.revision;
  const current = dirty.get(kind);
  if (!current || JSON.stringify(current) === JSON.stringify(value)) {
    dirty.delete(kind);
    if (storageKey) removeRecovery(kind);
  } else markRecovery(kind, current);
  return result;
}

function applyHost(context) {
  host = {
    theme: ['light', 'dark'].includes(context.theme) ? context.theme : host.theme,
    locale: typeof context.locale === 'string' && context.locale ? context.locale : host.locale,
  };
  hostListeners.forEach(listener => listener(host));
}
function receive(event) {
  if (event.source !== window.parent || closed) return;
  const message = event.data;
  if (!message || message.jsonrpc !== '2.0' || typeof message !== 'object') return;
  if (!message.method && pending.has(message.id)) {
    const task = pending.get(message.id);
    if (!('error' in message) && !('result' in message)) return;
    pending.delete(message.id);
    clearTimeout(task.timer);
    if (message.error) task.reject(hostFailure(message.error));
    else task.resolve(message.result);
    return;
  }
  if (message.method === 'ui/notifications/tool-result') {
    const detail = message.params?.structuredContent;
    if (detail?.info) initialResult = detail.info;
  } else if (message.method === 'ui/notifications/host-context-changed') {
    applyHost(message.params ?? {});
  } else if (message.method === 'ui/notifications/tool-cancelled') {
    // Reads are retryable; the app keeps its loaded records.
  } else if (message.id !== undefined) {
    if (message.method === 'ping') send({ id: message.id, result: {} });
    else if (message.method === 'ui/resource-teardown') {
      send({ id: message.id, result: {} });
      dispose();
    } else send({ id: message.id, error: { code: -32601, message: 'Method not supported' } });
  }
}
function dispose() {
  if (closed) return;
  closed = true;
  picker?.abort();
  for (const item of pending.values()) { clearTimeout(item.timer); item.reject(new Error(text('Qoder 应用实例已关闭。', 'The Qoder app instance closed.'))); }
  pending.clear();
  window.removeEventListener('message', receive);
  window.removeEventListener('pagehide', dispose);
}

async function initialize() {
  if (window.parent === window) throw new Error(text('请从 Qoder 的 DevDesk 入口打开；直接打开页面无法连接宿主。', 'Open DevDesk from its entry in Qoder. The page cannot reach the host on its own.'));
  window.addEventListener('message', receive);
  window.addEventListener('pagehide', dispose);
  const result = await request('ui/initialize', {
    protocolVersion: PROTOCOL, appInfo: { name: 'devdesk', version: VERSION },
    appCapabilities: { availableDisplayModes: ['fullscreen'] },
  }, 20000);
  if (result?.protocolVersion !== PROTOCOL) throw new Error(text('Qoder 应用协议版本不匹配，请更新 Qoder 后重试。', 'The Qoder app protocol version does not match. Update Qoder and try again.'));
  hostCapabilities = result.hostCapabilities ?? {};
  downloadSupported = Boolean(hostCapabilities.downloadFile);
  host = { theme: 'light', locale: 'zh-CN' };
  applyHost(result.hostContext ?? {});
  locale = host.locale.toLowerCase().startsWith('zh') ? 'zh-CN' : 'en';
  send({ method: 'ui/notifications/initialized', params: {} });
  if (!hostCapabilities.serverTools) throw new Error(text('当前 Qoder 会话不支持应用工具调用（例如远程会话），无法使用 DevDesk。', 'This Qoder session does not support app tool calls (for example a remote session), so DevDesk cannot run.'));
  ready = true;
  const info = initialResult || (await call('open_devdesk', {})).info;
  storageKey = `devdesk-qoder:recovery:${info.storageId}`;
  window.devdesk = Object.freeze({
    get host() { return host; }, onHostContext: listener => { hostListeners.add(listener); return () => hostListeners.delete(listener); },
    platform: info.hostPlatform, arch: info.arch,
    info: async () => info, run: (action, payload) => call('devdesk_run', { action, payload }).then(result => result.result),
    setLocale: async value => { locale = value === 'en' ? 'en' : 'zh-CN'; },
    copy, copyImage, readClipboardImage, saveFile, saveBlob, pickScreenColor,
    cancelScreenColor: async () => picker?.abort(),
    loadNotes: () => load('notes'), saveNotes: value => save('notes', value),
    loadIdeas: () => load('ideas'), saveIdeas: value => save('ideas', value), markDirty,
    // The host releases this page without a close handshake; pending saves are
    // protected by recovery copies and the unsaved-changes warning below.
    onBeforeClose: () => () => {}, finishClose: async () => {}, cancelClose: async () => {},
  });
  window.addEventListener('beforeunload', event => {
    if (dirty.size || recovering) { event.preventDefault(); event.returnValue = ''; }
  });
  await import('./devdesk/renderer/App.jsx');
}
initialize().catch(error => {
  const root = document.getElementById('root');
  root.textContent = `DevDesk: ${error.message}`;
  root.setAttribute('role', 'alert');
});
