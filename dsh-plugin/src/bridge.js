// The toolbox has no direct network transport. Only its same-origin DSH parent
// may relay the allowlisted RPC methods; tool inputs never enter the model API.
const pending = new Map();
const channel = new URLSearchParams(location.hash.slice(1)).get('channel');
const parentOrigin = location.origin;
let sequence = 0;
function rpc(method, ...args) {
  if (!channel || window.parent === window || parentOrigin === 'null') return Promise.reject(new Error('请从 DSH 的 DevDesk 插件入口打开 / Open DevDesk from DSH'));
  return new Promise((resolve, reject) => {
    const id = ++sequence;
    const timer = setTimeout(() => { pending.delete(id); reject(new Error('DSH 连接超时 / DSH connection timed out')); }, 70000);
    pending.set(id, { resolve, reject, timer });
    parent.postMessage({ type: 'devdesk:request', channel, id, method, args }, parentOrigin);
  });
}
window.addEventListener('message', event => {
  const data = event.data;
  if (event.source !== window.parent || event.origin !== parentOrigin || !data || data.channel !== channel) return;
  if (data.type === 'devdesk:flush') {
    const work = [];
    window.dispatchEvent(new CustomEvent('devdesk:flush', { detail: { waitUntil: promise => work.push(promise) } }));
    void Promise.allSettled(work);
    return;
  }
  if (data.type !== 'devdesk:response') return;
  const item = pending.get(data.id);
  if (!item) return;
  clearTimeout(item.timer); pending.delete(data.id);
  data.error ? item.reject(new Error(data.error)) : item.resolve(data.result);
});

const versions = {};
const dirty = new Map();
let recovering = 0;
let storageKey;
let locale = 'zh-CN';
let picker;
const text = (zh, en) => locale === 'en' ? en : zh;
function recoveryKey(kind) { return `${storageKey}:${kind}`; }
function announceDirty() { parent.postMessage({ type: 'devdesk:dirty', channel, dirty: dirty.size > 0 || recovering > 0 }, parentOrigin); }
function removeRecovery(kind) { try { sessionStorage.removeItem(recoveryKey(kind)); } catch { /* Host save has already succeeded. */ } }
function chooseRecovery(kind, raw, canRestore) {
  // A conflicting draft is never silently discarded or written over newer data.
  // Export remains available even for malformed JSON or a storage-version clash.
  return new Promise(resolve => {
    const dialog = document.createElement('dialog');
    const heading = document.createElement('h2');
    heading.textContent = text('发现未保存的恢复副本', 'Unsaved recovery copy found');
    const description = document.createElement('p');
    description.textContent = canRestore
      ? text('可恢复并保存，或导出副本后选择宿主版本。', 'Restore and save, or export the copy and use the host version.')
      : text('宿主记录已改变或副本格式异常。请先导出备份；不会覆盖宿主数据。', 'Host records changed or this copy is malformed. Export it first; host data will not be overwritten.');
    dialog.append(heading, description);
    const button = (label, action) => { const node = document.createElement('button'); node.textContent = label; node.style.margin = '8px'; node.onclick = action; dialog.append(node); };
    const finish = value => { dialog.close(); dialog.remove(); resolve(value); };
    button(text('导出恢复副本 JSON', 'Export recovery JSON'), () => void saveBlob(new Blob([raw], { type: 'application/json' }), `devdesk-${kind}-recovery.json`));
    if (canRestore) button(text('恢复并保存', 'Restore and save'), () => finish('restore'));
    button(text('丢弃副本，加载宿主版本', 'Discard copy and load host version'), () => {
      if (confirm(text('确定丢弃未保存副本？请先确认下载备份。', 'Discard the unsaved copy? Check your downloaded backup first.'))) finish('current');
    });
    button(text('取消，保留副本', 'Cancel and keep copy'), () => finish('cancel'));
    dialog.addEventListener('cancel', event => { event.preventDefault(); finish('cancel'); });
    document.body.append(dialog); dialog.showModal();
  });
}
function markDirty(kind, value) {
  if (!['notes', 'ideas'].includes(kind)) return;
  dirty.set(kind, value);
  // Only notes/ideas get a same-tab crash-recovery copy. Never persist ordinary
  // tool input, secrets, crypto output, request bodies, or clipboard contents.
  if (storageKey) {
    try { sessionStorage.setItem(recoveryKey(kind), JSON.stringify({ revision: versions[kind], value })); }
    catch { /* Saving to the host remains authoritative; beforeunload still warns. */ }
  }
  announceDirty();
}
async function load(kind) {
  const snapshot = await rpc(kind === 'notes' ? 'loadNotes' : 'loadIdeas');
  versions[kind] = snapshot.revision;
  let stored;
  try { stored = storageKey && sessionStorage.getItem(recoveryKey(kind)); } catch { /* Storage may be disabled by the host. */ }
  if (stored) {
    let draft;
    try { draft = JSON.parse(stored); } catch { /* Export malformed recovery rather than discard it. */ }
    recovering++; announceDirty();
    try {
      const choice = await chooseRecovery(kind, stored, draft?.revision === snapshot.revision && draft?.value != null);
      if (choice === 'cancel') throw new Error(text('恢复已取消，副本仍保留。可点击重新读取再处理。', 'Recovery canceled; the copy is retained. Reload records to handle it.'));
      if (choice === 'restore') {
        const result = await rpc(kind === 'notes' ? 'saveNotes' : 'saveIdeas', { value: draft.value, expectedRevision: snapshot.revision });
        versions[kind] = result.revision;
        removeRecovery(kind);
        return draft.value;
      }
      removeRecovery(kind);
    } finally { recovering--; announceDirty(); }
  }
  return snapshot.value;
}
async function save(kind, value) {
  const result = await rpc(kind === 'notes' ? 'saveNotes' : 'saveIdeas', { value, expectedRevision: versions[kind] });
  versions[kind] = result.revision;
  const current = dirty.get(kind);
  if (!current || JSON.stringify(current) === JSON.stringify(value)) {
    dirty.delete(kind);
    if (storageKey) removeRecovery(kind);
  } else markDirty(kind, current);
  announceDirty();
  return result;
}
function saveBlob(blob, name) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url; link.download = String(name || 'export.txt').split(/[\\/]/).pop();
  document.body.append(link); link.click(); link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
  return Promise.resolve({ canceled: false });
}
async function saveFile(options) {
  const blob = options.base64 != null
    ? new Blob([Uint8Array.from(atob(options.base64), char => char.charCodeAt(0))], { type: options.suggestedName?.endsWith('.png') ? 'image/png' : 'application/octet-stream' })
    : new Blob([options.text ?? ''], { type: 'text/plain;charset=utf-8' });
  return saveBlob(blob, options.suggestedName);
}
async function copy(value) {
  if (!navigator.clipboard?.writeText) throw new Error(text('宿主未开放剪贴板，请手动选择并复制。', 'Clipboard unavailable. Select and copy the text manually.'));
  await navigator.clipboard.writeText(value); return true;
}
async function copyImage(base64) {
  if (!navigator.clipboard?.write || !globalThis.ClipboardItem) throw new Error(text('宿主未开放图片剪贴板，请导出 PNG。', 'Image clipboard unavailable. Export PNG instead.'));
  const bytes = Uint8Array.from(atob(base64), char => char.charCodeAt(0));
  await navigator.clipboard.write([new ClipboardItem({ 'image/png': new Blob([bytes], { type: 'image/png' }) })]);
  return { ok: true };
}
async function readClipboardImage() {
  if (!navigator.clipboard?.read) throw new Error(text('宿主未开放读取剪贴板，请选择本地图片。', 'Clipboard reading unavailable. Choose a local image.'));
  const items = await navigator.clipboard.read();
  const item = items.find(value => value.types.includes('image/png'));
  if (!item) return null;
  const blob = await item.getType('image/png');
  if (blob.size > 20 * 1024 * 1024) throw new Error('PNG > 20 MiB');
  const base64 = await new Promise((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(reader.result.split(',')[1]); reader.onerror = () => reject(reader.error); reader.readAsDataURL(blob); });
  return { mime: 'image/png', base64 };
}
async function pickScreenColor() {
  if (!globalThis.EyeDropper) throw new Error(text('当前宿主不支持 EyeDropper，仍可使用颜色转换和系统调色板。', 'This host does not support EyeDropper. Color conversion and the color input remain available.'));
  picker = new AbortController();
  try { return await new EyeDropper().open({ signal: picker.signal }); }
  catch (error) { if (error.name === 'AbortError') return { canceled: true }; throw error; }
  finally { picker = undefined; }
}

async function initialize() {
  const info = await rpc('info');
  storageKey = `devdesk-dsh:recovery:${info.storageId}`;
  window.devdesk = Object.freeze({
    platform: info.platform, arch: info.arch,
    info: async () => info, run: (action, payload) => rpc('run', action, payload),
    setLocale: async value => { locale = value === 'en' ? 'en' : 'zh-CN'; },
    copy, copyImage, readClipboardImage, saveFile, saveBlob, pickScreenColor,
    cancelScreenColor: async () => picker?.abort(),
    loadNotes: () => load('notes'), saveNotes: value => save('notes', value),
    loadIdeas: () => load('ideas'), saveIdeas: value => save('ideas', value), markDirty,
    // Browser hosts cannot await Electron's close handshake. Pending saves warn
    // on navigation; manual Save and recovery drafts protect normal page usage.
    onBeforeClose: () => () => {}, finishClose: async () => {}, cancelClose: async () => {},
  });
  window.addEventListener('beforeunload', event => {
    if (dirty.size || recovering) { event.preventDefault(); event.returnValue = ''; }
  });
  window.addEventListener('pagehide', () => {
    picker?.abort();
    for (const item of pending.values()) { clearTimeout(item.timer); item.reject(new Error('Page closed')); }
    pending.clear();
  });
  await import('./devdesk/renderer/App.jsx');
}
initialize().catch(error => {
  const root = document.getElementById('root');
  root.textContent = `DevDesk DSH: ${error.message}`;
  root.setAttribute('role', 'alert');
});
