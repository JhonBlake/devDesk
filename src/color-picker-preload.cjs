const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('screenPicker', Object.freeze({
  frame: () => ipcRenderer.invoke('picker:frame'),
  ready: () => ipcRenderer.invoke('picker:ready'),
  select: point => ipcRenderer.invoke('picker:select', point),
  selectRegion: rect => ipcRenderer.invoke('picker:region', rect),
  cancel: () => ipcRenderer.invoke('picker:cancel'),
  failed: () => ipcRenderer.invoke('picker:failed')
}));
