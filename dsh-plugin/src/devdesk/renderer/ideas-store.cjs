'use strict';

const { emptyIdeas, validateIdeas } = require('../ideas-data.cjs');
function createIdeasStore(bridge, delay = 600) {
  const state = { data: emptyIdeas(), loaded: false, loading: false, error: '', revision: 0, savedRevision: 0, saving: false };
  const listeners = new Set();
  let loadPromise = null;
  let savePromise = null;
  let timer = null;
  const announce = () => listeners.forEach(listener => listener());
  function load() {
    if (state.loaded) return Promise.resolve(true);
    if (loadPromise) return loadPromise;
    state.loading = true;
    state.error = '';
    announce();
    loadPromise = Promise.resolve().then(() => bridge().loadIdeas()).then(data => {
      state.data = validateIdeas(data);
      state.loaded = true;
      return true;
    }).catch(error => {
      state.error = `读取失败：${error.message}。未启用编辑和自动保存。`;
      return false;
    }).finally(() => { state.loading = false; loadPromise = null; announce(); });
    return loadPromise;
  }
  function flush() {
    clearTimeout(timer);
    if (!state.loaded) return Promise.resolve(false);
    if (savePromise) return savePromise;
    if (state.savedRevision === state.revision) return Promise.resolve(true);
    state.error = '';
    state.saving = true;
    savePromise = Promise.resolve().then(async () => {
      // Changes made while IPC is pending are written in a later snapshot by this same writer.
      while (state.savedRevision < state.revision) {
        const revision = state.revision;
        const data = state.data;
        const result = await bridge().saveIdeas(data);
        if (!result?.ok) throw new Error('桌面端未确认保存成功');
        state.savedRevision = revision;
        announce();
      }
      return true;
    }).catch(error => {
      state.error = `保存失败：${error.message}。内容仍在内存中，请重试保存，暂勿退出应用。`;
      return false;
    }).finally(() => { state.saving = false; savePromise = null; announce(); });
    announce();
    return savePromise;
  }
  return {
    state, load, flush,
    subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener); },
    change(data) {
      if (!state.loaded) return false;
      state.data = data;
      state.revision++;
      bridge().markDirty?.('ideas', data);
      clearTimeout(timer);
      timer = setTimeout(flush, delay);
      announce();
      return true;
    },
    async beforeClose() {
      const ok = await flush();
      if (!ok && state.loaded && state.revision !== state.savedRevision) throw new Error(state.error || '灵感尚未保存');
    }
  };
}
module.exports = { createIdeasStore };
