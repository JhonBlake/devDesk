import { confirmDialog } from '../confirm.jsx';
import React, { useEffect, useRef, useState } from 'react';
import { Lightbulb, Plus, Clipboard, Download, Pencil, Trash2, RefreshCw, Search } from 'lucide-react';
import { createIdeasStore } from '../ideas-store.cjs';
import { MAX_CONTENT, MAX_ITEMS } from '../../ideas-data.cjs';
import { commandKey } from '../platform.js';
import { useI18n } from '../i18n.jsx';

const store = createIdeasStore(() => window.devdesk);
const row = { display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' };
// Keep exported timestamps stable; only the on-screen date follows the UI locale.
const stamp = (value, locale = 'zh-CN') => new Date(value).toLocaleString(locale, { hour12: false });
export default function IdeasPanel({ notify }) {
  const { t, message, locale } = useI18n();
  const [, redraw] = useState(0);
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(0);
  const [editing, setEditing] = useState(null);
  const input = useRef(null);
  const notifyRef = useRef(notify);
  notifyRef.current = notify;
  const feedback = text => notifyRef.current?.(text);
  useEffect(() => {
    const unsubscribe = store.subscribe(() => redraw(n => n + 1));
    void store.load();
    const flush = () => { void store.flush(); };
    const onHide = () => { if (document.visibilityState === 'hidden') flush(); };
    const beforeClose = event => event.detail.waitUntil(store.beforeClose());
    window.addEventListener('devdesk:flush', beforeClose);
    window.addEventListener('blur', flush);
    document.addEventListener('visibilitychange', onHide);
    return () => {
      unsubscribe();
      window.removeEventListener('devdesk:flush', beforeClose);
      window.removeEventListener('blur', flush);
      document.removeEventListener('visibilitychange', onHide);
      void store.flush();
    };
  }, []);
  const { data, loaded, loading, error, saving, revision, savedRevision } = store.state;
  const matches = data.items.filter(item => item.content.toLocaleLowerCase().includes(search.toLocaleLowerCase()));
  const pageCount = Math.max(1, Math.ceil(matches.length / 20));
  const currentPage = Math.min(page, pageCount - 1);
  const visible = matches.slice(currentPage * 20, (currentPage + 1) * 20);
  const add = () => {
    const value = store.state.data;
    if (!store.state.loaded || !value.draft.trim()) return;
    if (value.items.length >= MAX_ITEMS) return feedback(`最多保存 ${MAX_ITEMS} 条灵感，请先导出并清理。`);
    const now = new Date().toISOString();
    store.change({ ...value, draft: '', items: [{ id: crypto.randomUUID(), content: value.draft.trim(), createdAt: now, updatedAt: now }, ...value.items] });
    setSearch(''); setPage(0); setEditing(null);
    void store.flush();
    input.current?.focus();
  };
  const update = (id, content) => {
    const value = store.state.data;
    store.change({ ...value, items: value.items.map(item => item.id === id ? { ...item, content, updatedAt: new Date(Math.max(Date.now(), Date.parse(item.createdAt))).toISOString() } : item) });
  };
  const remove = async id => {
    if (!(await confirmDialog(t('确定删除这条灵感？此操作不可撤销。'), { confirmLabel: t('删除') }))) return;
    const value = store.state.data;
    store.change({ ...value, items: value.items.filter(item => item.id !== id) });
    if (editing === id) setEditing(null);
    void store.flush();
  };
  const copy = async content => {
    try { await window.devdesk.copy(content); feedback('灵感已复制'); }
    catch (err) { feedback(`复制失败：${err.message}`); }
  };
  const exportIdeas = async () => {
    const content = matches.map(item => `${stamp(item.createdAt)}\n${item.content}`).join('\n\n---\n\n');
    try {
      const result = await window.devdesk.saveFile({ suggestedName: '灵感想法.txt', text: content, filters: [{ name: '文本文件', extensions: ['txt'] }] });
      if (!result.canceled) feedback(locale === 'en' ? 'File saved.' : '文件已保存。');
    } catch (err) { feedback(`导出失败：${err.message}`); }
  };
  return <section className="pane desktop-pane" aria-label={t('灵感快记')} style={{ display: 'grid', gap: 12 }}>
    <div className="pane-header" style={row}>
      <Lightbulb size={19} /><strong>{t('灵感快记')}</strong><span className="badge">{t('独立记录 · 不进入工作汇总')}</span>
      <span className="hint" aria-live="polite" style={{ marginLeft: 'auto' }}>{t(loading ? '正在读取…' : !loaded ? '未加载' : error ? '保存异常' : saving ? '正在保存…' : revision === savedRevision ? '灵感与草稿已保存' : '有未保存更改')}</span>
      <button className="btn subtle" disabled={loading || saving} onClick={() => { void (loaded ? store.flush() : store.load()).then(ok => { if (ok) feedback('灵感数据已就绪'); }); }}><RefreshCw size={15} />{t(loaded ? '保存灵感' : '重新读取灵感')}</button>
    </div>
    {error && <div className="status-line error" role="alert">{message(error)}</div>}
    <textarea ref={input} className="textarea" aria-label={t('快速记录灵感')} rows={3} style={{ minHeight: 92, resize: 'vertical' }} maxLength={MAX_CONTENT} disabled={!loaded} value={data.draft} placeholder={t('随手记一个想法… {key}+Enter 快速添加，未添加的草稿也会自动保存。', { key: commandKey })} onChange={event => store.change({ ...store.state.data, draft: event.target.value })} onBlur={() => { void store.flush(); }} onKeyDown={event => { if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') { event.preventDefault(); event.stopPropagation(); add(); } }} />
    <div style={row}>
      <button className="btn primary" disabled={!loaded || !data.draft.trim() || data.items.length >= MAX_ITEMS} onClick={add}><Plus size={16} />{t('添加灵感')}</button>
      <span className="hint">{t('{key}+Enter · {length}/{max} 字符 · 共 {count} 条', { key: commandKey, length: data.draft.length, max: MAX_CONTENT, count: data.items.length })}</span>
      <label style={{ ...row, marginLeft: 'auto' }}><Search size={15} /><input className="input" style={{ width: 220 }} aria-label={t('搜索灵感')} placeholder={t('搜索灵感内容')} value={search} onChange={event => { setSearch(event.target.value); setPage(0); }} /></label>
      <button className="btn" disabled={!loaded || !matches.length} onClick={exportIdeas}><Download size={15} />{t(search ? '导出筛选结果' : '导出全部灵感')}</button>
    </div>
    {visible.length ? visible.map(item => <article key={item.id} className="pane" aria-label={t('灵感 {id}', { id: item.id })} style={{ padding: 12, display: 'grid', gap: 8 }}>
      <div style={row}><time className="hint" dateTime={item.createdAt}>{stamp(item.createdAt, locale)}</time>{item.updatedAt !== item.createdAt && <span className="hint">{t('· 已编辑')}</span>}
        <button className="btn subtle" style={{ marginLeft: 'auto' }} onClick={() => { setEditing(editing === item.id ? null : item.id); void store.flush(); }}><Pencil size={14} />{t(editing === item.id ? '完成编辑' : '编辑')}</button>
        <button className="btn subtle" onClick={() => copy(item.content)}><Clipboard size={14} />{t('复制')}</button>
        <button className="btn subtle" onClick={() => { void remove(item.id); }}><Trash2 size={14} />{t('删除')}</button>
      </div>
      {editing === item.id ? <textarea className="textarea" aria-label={t('编辑灵感内容')} rows={4} maxLength={MAX_CONTENT} value={item.content} onChange={event => update(item.id, event.target.value)} onBlur={() => { void store.flush(); }} /> : <div style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', maxHeight: 220, overflowY: 'auto' }}>{item.content || <span className="hint">{t('空白灵感，可编辑补充内容')}</span>}</div>}
    </article>) : <div className="hint">{t(search ? '没有匹配的灵感。' : '还没有灵感，先随手记一条。')}</div>}
    {pageCount > 1 && <div style={row}><button className="btn" disabled={!currentPage} onClick={() => setPage(currentPage - 1)}>{t('上一页')}</button><span className="hint">{t('{page}/{pages} 页 · {count} 条', { page: currentPage + 1, pages: pageCount, count: matches.length })}</span><button className="btn" disabled={currentPage + 1 >= pageCount} onClick={() => setPage(currentPage + 1)}>{t('下一页')}</button></div>}
    <p className="hint" style={{ margin: 0 }}>{locale === 'en' ? 'Ideas and drafts save to the Qoder plugin data folder 600 ms after each edit; the previous file is kept under backup/. This does not share the desktop data folder. Wait for “Ideas and draft saved” before closing; the recovery copy is best-effort only.' : '灵感和草稿编辑后 600ms 保存到 Qoder 插件数据目录，上次文件保留在 backup/ 中，不共用桌面版数据目录。关闭前请等待“灵感与草稿已保存”；恢复副本不保证可用。'}</p>
  </section>;
}
