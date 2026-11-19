const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('devdesk', Object.freeze({
  platform: process.platform,
  arch: process.arch,
  run: (action, payload) => ipcRenderer.invoke('core:run', action, payload),
  info: () => ipcRenderer.invoke('app:info'),
  setLocale: locale => ipcRenderer.invoke('app:set-locale', locale),
  onBeforeClose: callback => { const listener = () => callback(); ipcRenderer.on('app:before-close', listener); return () => ipcRenderer.removeListener('app:before-close', listener); },
  finishClose: () => ipcRenderer.invoke('app:close-ready'),
  cancelClose: () => ipcRenderer.invoke('app:close-cancel'),
  copy: text => ipcRenderer.invoke('clipboard:write', text),
  copyImage: base64 => ipcRenderer.invoke('clipboard:image', base64),
  screenshotRegion: () => ipcRenderer.invoke('capture:region'),
  pickScreenColor: () => ipcRenderer.invoke('color:pick'),
  cancelScreenColor: () => ipcRenderer.invoke('color:cancel'),
  saveFile: options => ipcRenderer.invoke('file:save', options),
  loadNotes: () => ipcRenderer.invoke('notes:load'),
  saveNotes: data => ipcRenderer.invoke('notes:save', data),
  loadIdeas: () => ipcRenderer.invoke('ideas:load'),
  saveIdeas: data => ipcRenderer.invoke('ideas:save', data),
  readClipboardImage: () => ipcRenderer.invoke('clipboard:read-image'),
  sources: () => ipcRenderer.invoke('capture:sources'),
  screenshot: options => ipcRenderer.invoke('capture:screenshot', options),
  selectCaptureSource: id => ipcRenderer.invoke('capture:select', id),
  minimize: () => ipcRenderer.invoke('window:minimize'),
  restore: () => ipcRenderer.invoke('window:restore'),
  selectRecordingRegion: () => ipcRenderer.invoke('recording:region'),
  onRecordingRegionInvalidated: callback => {
    const listener = () => callback();
    ipcRenderer.on('recording:region-invalidated', listener);
    return () => ipcRenderer.removeListener('recording:region-invalidated', listener);
  },
  recordingStart: options => ipcRenderer.invoke('recording:start', options),
  recordingChunk: data => ipcRenderer.invoke('recording:chunk', data),
  recordingStop: data => ipcRenderer.invoke('recording:stop', data),
  recordingAbort: data => ipcRenderer.invoke('recording:abort', data)
}));
