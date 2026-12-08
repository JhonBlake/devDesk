import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Braces, Check, ChevronDown, ChevronRight, Copy, Download, FileJson, FolderOpen, ListTree, Search, X } from 'lucide-react';
import CodeArea from '../components/CodeArea.jsx';
import { useI18n } from '../i18n.jsx';

const EDIT_LIMIT = 2 * 1024 * 1024;
const MAX_INPUT = 100 * 1024 * 1024;
const ROW_HEIGHT = 28;
const VIEW_HEIGHT = 500;
const EXAMPLE = JSON.stringify({
  项目: 'DevDesk',
  描述: '本地解析，不上传任何数据',
  已启用: true,
  工具: ['JSON 格式化', '大文件树视图', '全局搜索'],
  配置: { 主题: '跟随系统', 缩进: 2, '路径/示例~': '特殊字符也能准确定位' },
  版本: 1,
  备注: null,
}, null, 2);
const TYPE_NAMES = { object: '对象', array: '数组', string: '字符串', number: '数字', boolean: '布尔值', null: '空值' };
const EMPTY_VIEW = { start: 0, total: 0, rows: [] };
const styles = {
  icon: { width: 15, height: 15, flexShrink: 0 },
  muted: { color: 'var(--text-muted, #8794a9)' },
  panel: { display: 'flex', flexDirection: 'column', gap: 14, minWidth: 0 },
  toolbar: { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
  button: { display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 6 },
  box: { border: '1px solid var(--border, #334155)', borderRadius: 10, overflow: 'hidden', minWidth: 0 },
  header: { padding: '12px 14px', display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  quietButton: { display: 'inline-flex', alignItems: 'center', justifyContent: 'center', background: 'transparent', color: 'inherit', border: 0, cursor: 'pointer', padding: 3 },
};
const sizeLabel = bytes => bytes < 1024 ? `${bytes} B` : bytes < 1024 * 1024 ? `${(bytes / 1024).toFixed(1)} KiB` : `${(bytes / 1024 / 1024).toFixed(2)} MiB`;
const canceled = () => Object.assign(new Error('操作已取消'), { code: 'CANCELED' });
const textSize = text => new Blob([text]).size;

export default function JsonTool({ notify }) {
  const { t, message, locale } = useI18n();
  const [text, setText] = useState(EXAMPLE);
  const [mode, setMode] = useState('code');
  const [indent, setIndent] = useState(2);
  const [meta, setMeta] = useState(null);
  const [fileInfo, setFileInfo] = useState({ name: '示例.json', bytes: textSize(EXAMPLE), generated: true });
  const [large, setLarge] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState('正在启动本地解析器…');
  const [ready, setReady] = useState(false);
  const [restart, setRestart] = useState(0);
  const [error, setError] = useState(null);
  const [view, setView] = useState(EMPTY_VIEW);
  const [treeVersion, setTreeVersion] = useState(0);
  const [scrollTop, setScrollTop] = useState(0);
  const [selection, setSelection] = useState(null);
  const [query, setQuery] = useState('');
  const [searchState, setSearchState] = useState({ results: [], loading: false, scanned: 0, hasMore: false });
  const workerRef = useRef(null);
  const pendingRef = useRef(new Map());
  const requestId = useRef(0);
  const revisionRef = useRef(0);
  const parsedRevision = useRef(-1);
  const textRef = useRef(EXAMPLE);
  const largeRef = useRef(false);
  const busyRef = useRef(false);
  const operationRef = useRef(0);
  const viewportRef = useRef(null);
  const pendingScrollRef = useRef(null);
  const fileRef = useRef(null);
  const searchEpoch = useRef(0);
  const notifyRef = useRef(notify);
  notifyRef.current = notify;
  const messageRef = useRef(message);
  messageRef.current = message;

  const toast = useCallback(raw => notifyRef.current?.(messageRef.current(raw)), []);
  const request = useCallback((type, payload = {}, revision = revisionRef.current) => {
    if (!workerRef.current) return Promise.reject(new Error('本地解析器不可用，请重新打开此工具。'));
    const id = ++requestId.current;
    return new Promise((resolve, reject) => {
      pendingRef.current.set(id, { resolve, reject, revision });
      try { workerRef.current.postMessage({ ...payload, type, id, revision }); }
      catch (cause) { pendingRef.current.delete(id); reject(cause); }
    });
  }, []);

  const applyMeta = useCallback((result, revision) => {
    if (revision !== revisionRef.current) throw canceled();
    parsedRevision.current = revision;
    setMeta(result.meta);
    setDirty(false);
    setError(null);
    setTreeVersion(value => value + 1);
  }, []);

  const perform = useCallback(async (label, action) => {
    if (busyRef.current || !workerRef.current) return;
    busyRef.current = true;
    const operation = ++operationRef.current;
    setBusy(label);
    setError(null);
    try { await action(); }
    catch (cause) {
      if (cause.code !== 'CANCELED' && operation === operationRef.current) {
        setError({ message: cause.message || '操作失败，请重试。', line: cause.line, column: cause.column });
      }
    } finally {
      if (operation === operationRef.current) {
        busyRef.current = false;
        setBusy('');
      }
    }
  }, []);

  useEffect(() => {
    let worker;
    const revision = ++revisionRef.current;
    try {
      worker = new Worker(new URL('./json-worker.js', window.location.href));
      workerRef.current = worker;
      worker.onmessage = ({ data }) => {
        const pending = pendingRef.current.get(data.id);
        if (!pending) return;
        pendingRef.current.delete(data.id);
        if (pending.revision !== revisionRef.current || data.revision !== pending.revision) pending.reject(canceled());
        else if (data.ok) pending.resolve(data.result);
        else pending.reject(Object.assign(new Error(data.error?.message || 'JSON 处理失败。'), data.error));
      };
      const workerFailed = event => {
        event.preventDefault?.();
        const cause = new Error('本地 JSON 解析器启动失败或内存不足。请重新打开工具，或使用较小的文件。');
        for (const pending of pendingRef.current.values()) pending.reject(cause);
        pendingRef.current.clear();
        worker.terminate();
        workerRef.current = null;
        busyRef.current = false;
        operationRef.current++;
        setBusy('');
        setReady(false);
        setMeta(null);
        setView(EMPTY_VIEW);
        setSelection(null);
        setSearchState({ results: [], loading: false, scanned: 0, hasMore: false });
        setError({ message: cause.message });
      };
      worker.onerror = workerFailed;
      worker.onmessageerror = workerFailed;
      setReady(true);
      perform('正在解析示例…', async () => {
        const result = await request('parse', { text: textRef.current }, revision);
        applyMeta(result, revision);
      });
    } catch (cause) {
      setReady(false);
      setBusy('');
      setError({ message: `无法启动离线 JSON 解析器：${cause.message}` });
    }
    return () => {
      revisionRef.current++;
      operationRef.current++;
      busyRef.current = false;
      worker?.terminate();
      if (workerRef.current === worker) workerRef.current = null;
      for (const pending of pendingRef.current.values()) pending.reject(canceled());
      pendingRef.current.clear();
    };
  }, [applyMeta, perform, request, restart]);

  const clearDocument = () => {
    const revision = ++revisionRef.current;
    parsedRevision.current = -1;
    searchEpoch.current++;
    for (const pending of pendingRef.current.values()) pending.reject(canceled());
    pendingRef.current.clear();
    workerRef.current?.postMessage({ type: 'invalidate', id: 0, revision });
    setMeta(null);
    setView(EMPTY_VIEW);
    setSelection(null);
    setSearchState({ results: [], loading: false, scanned: 0, hasMore: false });
    pendingScrollRef.current = null;
    setScrollTop(0);
    if (viewportRef.current) viewportRef.current.scrollTop = 0;
    setDirty(true);
    setError(null);
    return revision;
  };

  const ensureParsed = async () => {
    const revision = revisionRef.current;
    if (parsedRevision.current === revision) return revision;
    if (largeRef.current) throw new Error('大文件未成功解析，请重新选择文件。');
    const result = await request('parse', { text: textRef.current }, revision);
    applyMeta(result, revision);
    return revision;
  };

  const acceptText = (value, name, bytes, revision, generated = false) => {
    const workerOnly = bytes > EDIT_LIMIT;
    largeRef.current = workerOnly;
    textRef.current = workerOnly ? '' : value;
    setText(textRef.current);
    setLarge(workerOnly);
    setFileInfo({ name, bytes, generated });
    if (workerOnly) setMode('tree');
    return request('parse', { text: value }, revision).then(result => applyMeta(result, revision));
  };

  const openFile = event => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file || busyRef.current) return;
    if (file.size > MAX_INPUT) {
      setError({ message: `文件大小为 ${sizeLabel(file.size)}，超过 100 MiB 上限。当前内容未被替换。` });
      return;
    }
    perform('正在读取并解析文件…', async () => {
      const revision = clearDocument();
      // Release the old editor immediately; a failed read must not expose the previous document.
      textRef.current = '';
      setText('');
      largeRef.current = file.size > EDIT_LIMIT;
      setLarge(largeRef.current);
      setFileInfo({ name: file.name, bytes: file.size, generated: false });
      const value = await file.text();
      if (revision !== revisionRef.current) throw canceled();
      await acceptText(value, file.name, Math.max(file.size, textSize(value)), revision);
    });
  };

  const editText = value => {
    if (busyRef.current) return;
    const bytes = textSize(value);
    if (bytes > MAX_INPUT) {
      setError({ message: '文本超过 100 MiB 上限，当前内容未被替换。' });
      return;
    }
    const revision = clearDocument();
    if (bytes > EDIT_LIMIT) {
      perform('正在后台解析大文本…', () => acceptText(value, '粘贴的 JSON', bytes, revision, true));
    } else {
      textRef.current = value;
      largeRef.current = false;
      setText(value);
      setLarge(false);
      setFileInfo({ name: '编辑中的 JSON', bytes, generated: true });
    }
  };

  const parseAndView = () => perform('正在解析 JSON…', async () => {
    await ensureParsed();
    setMode('tree');
  });

  const format = nextIndent => perform(nextIndent ? '正在格式化…' : '正在压缩…', async () => {
    const revision = await ensureParsed();
    const result = await request('format', { indent: nextIndent }, revision);
    applyMeta(result, revision);
    largeRef.current = result.large;
    textRef.current = result.text ?? '';
    setLarge(result.large);
    setText(textRef.current);
    setIndent(nextIndent);
    if (result.large) toast('已在后台完成处理；为保护性能，不将大文本放入编辑器。可直接保存。');
    else toast(nextIndent ? 'JSON 已格式化' : 'JSON 已压缩');
  });

  const copyText = async value => {
    if (window.devdesk?.copy) await window.devdesk.copy(value);
    else if (navigator.clipboard?.writeText) await navigator.clipboard.writeText(value);
    else throw new Error('当前环境不支持剪贴板，请选中文本手动复制。');
  };

  const copy = (target = 'document') => perform('正在准备复制…', async () => {
    const revision = await ensureParsed();
    const result = await request('output', { target, nodeId: selection?.id, indent }, revision);
    if (revision !== revisionRef.current) throw canceled();
    await copyText(result.text);
    toast(target === 'path' ? 'JSON Pointer 已复制' : '已复制到剪贴板');
  });

  const save = () => perform('正在准备保存…', async () => {
    if (!window.devdesk?.saveFile) throw new Error('文件保存接口不可用，请在 DevDesk 桌面应用中打开。');
    const revision = await ensureParsed();
    const result = await request('output', { target: 'document', indent }, revision);
    if (revision !== revisionRef.current) throw canceled();
    const saved = await window.devdesk.saveFile({ suggestedName: 'formatted.json', text: result.text,
      filters: [{ name: t('JSON 文件'), extensions: ['json'] }] });
    if (!saved?.canceled) toast(locale === 'en' ? 'Download initiated; check the browser downloads list.' : '已发起下载，请检查浏览器下载列表。');
  });

  const viewStart = Math.max(0, Math.floor(scrollTop / ROW_HEIGHT) - 6);
  useEffect(() => {
    if (mode !== 'tree' || !meta || dirty || !ready) return undefined;
    let active = true;
    request('view', { start: viewStart, count: 36 }).then(result => {
      if (!active) return;
      setView(result);
    }).catch(cause => {
      if (active && cause.code !== 'CANCELED') setError({ message: cause.message });
    });
    return () => { active = false; };
  }, [mode, meta, dirty, ready, viewStart, treeVersion, request]);

  useLayoutEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport) return;
    const maximum = Math.max(0, view.total * ROW_HEIGHT - VIEW_HEIGHT);
    const top = Math.min(maximum, pendingScrollRef.current ?? scrollTop);
    pendingScrollRef.current = null;
    viewport.scrollTop = top;
    if (top !== scrollTop) setScrollTop(top);
    // Apply after the spacer heights change, including when returning from code mode.
  }, [view, mode]);

  useEffect(() => {
    const epoch = ++searchEpoch.current;
    setSearchState({ results: [], loading: false, scanned: 0, hasMore: false });
    if (!meta || dirty || !ready) return undefined;
    workerRef.current?.postMessage({ type: 'cancelSearch', id: 0, revision: revisionRef.current });
    if (!query.trim()) return undefined;
    setSearchState({ results: [], loading: true, scanned: 0, hasMore: false });
    const timer = setTimeout(() => {
      request('search', { query, limit: 100 }).then(result => {
        if (epoch === searchEpoch.current) setSearchState({ ...result, loading: false });
      }).catch(cause => {
        if (epoch !== searchEpoch.current) return;
        setSearchState({ results: [], loading: false, scanned: 0, hasMore: false });
        if (cause.code !== 'CANCELED') setError({ message: cause.message });
      });
    }, 250);
    return () => { clearTimeout(timer); searchEpoch.current++; };
  }, [query, meta, dirty, ready, request]);

  const mutateTree = (type, payload = {}) => perform('正在更新树视图…', async () => {
    await request(type, payload);
    setTreeVersion(value => value + 1);
  });

  const selectNode = nodeId => perform('正在读取节点…', async () => {
    setSelection(await request('inspect', { nodeId }));
  });

  const reveal = nodeId => perform('正在定位搜索结果…', async () => {
    const result = await request('reveal', { nodeId });
    setSelection(result.selection);
    setMode('tree');
    const top = result.index * ROW_HEIGHT;
    pendingScrollRef.current = top;
    setScrollTop(top);
    setTreeVersion(value => value + 1);
    if (result.limited) toast('目标超过 64 层，已定位到最深可展开的祖先；右侧仍显示目标值及完整路径复制入口。');
  });

  const resetExample = () => perform('正在载入示例…', async () => {
    const revision = clearDocument();
    setQuery('');
    await acceptText(EXAMPLE, '示例.json', textSize(EXAMPLE), revision, true);
    setMode('code');
  });

  const disabled = Boolean(busy) || !ready;
  const treeReady = Boolean(meta) && !dirty;
  const displayedBytes = meta?.bytes ?? fileInfo.bytes;
  const displayName = fileInfo.generated ? t(fileInfo.name) : fileInfo.name;
  const number = value => value.toLocaleString(locale === 'en' ? 'en-US' : 'zh-CN');
  // Container summaries are worker-generated counts; primitive previews and all keys are user data.
  const summaryPreview = row => row.type === 'object' || row.type === 'array' ? message(row.preview) : row.preview;

  return (
    <section className="tool-panel" style={styles.panel} aria-label={t('JSON 工具')}>
      {!ready && !busy && <button className="btn" onClick={() => {
        textRef.current = EXAMPLE; largeRef.current = false;
        setText(EXAMPLE); setLarge(false); setMode('code');
        setFileInfo({ name: '示例.json', bytes: textSize(EXAMPLE), generated: true });
        setBusy('正在重启解析器…'); setError(null); setRestart(value => value + 1);
      }}>{t('重新启动 JSON 解析器')}</button>}
      <div className="toolbar" style={styles.toolbar}>
        <div role="group" aria-label={t('显示模式')} style={{ display: 'flex', gap: 4 }}>
          <button type="button" className={`btn ${mode === 'code' ? 'primary' : 'subtle'}`} style={styles.button}
            aria-pressed={mode === 'code'} onClick={() => setMode('code')}><FileJson style={styles.icon} />{t('代码')}</button>
          <button type="button" className={`btn ${mode === 'tree' ? 'primary' : 'subtle'}`} style={styles.button}
            aria-pressed={mode === 'tree'} onClick={() => { setMode('tree'); if (!treeReady && !largeRef.current && !disabled) parseAndView(); }}>
            <ListTree style={styles.icon} />{t('树视图')}</button>
        </div>
        <span style={{ flex: 1 }} />
        <input ref={fileRef} type="file" accept=".json,.txt,application/json,text/plain" onChange={openFile} hidden aria-label={t('选择 JSON 文件')} />
        <button type="button" className="btn" style={styles.button} disabled={disabled} onClick={() => fileRef.current?.click()}>
          <FolderOpen style={styles.icon} />{t('打开文件')}</button>
        <button type="button" className="btn subtle" disabled={disabled} onClick={resetExample}>{t('载入示例')}</button>
      </div>

      <div className="toolbar" style={styles.toolbar}>
        <button data-run type="button" className="btn primary" disabled={disabled} onClick={() => format(indent || 2)}>{t('格式化')}</button>
        <button type="button" className="btn" disabled={disabled} onClick={() => format(0)}>{t('压缩')}</button>
        <label className="field" style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: 7, margin: 0 }}>
          <span className="hint">{t('输出缩进')}</span>
          <select className="input" aria-label={t('输出缩进')} value={indent} disabled={disabled} style={{ width: 'auto', minWidth: 90 }} onChange={event => setIndent(Number(event.target.value))}>
            <option value={2}>{t('2 空格')}</option><option value={4}>{t('4 空格')}</option><option value={0}>{t('无（压缩）')}</option>
          </select>
        </label>
        <button type="button" className="btn subtle" disabled={disabled || (large && !treeReady)} onClick={parseAndView}>{t('解析并查看')}</button>
        <span style={{ flex: 1 }} />
        <button type="button" className="btn" style={styles.button} disabled={disabled} onClick={() => copy()}><Copy style={styles.icon} />{t('复制 JSON')}</button>
        <button type="button" className="btn" style={styles.button} disabled={disabled} onClick={save}><Download style={styles.icon} />{t('保存 JSON')}</button>
      </div>

      <div className="status-line" aria-live="polite" style={{ ...styles.toolbar, fontSize: 12 }}>
        <span title={displayName} style={{ maxWidth: 220, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{displayName}</span>
        <span className="badge">{sizeLabel(displayedBytes)}</span>
        {meta && <><span className="badge">{t(TYPE_NAMES[meta.type])}</span>
          <span>{t('{count} 个直接子项 · {nodes} 个节点 · 深度 {depth}', { count: number(meta.count), nodes: number(meta.nodes), depth: number(meta.maxDepth) })}</span></>}
        <span style={{ flex: 1 }} />
        {busy ? <span role="status">{message(busy)}</span> : dirty ? <span style={{ color: '#d89a35' }}>{t('内容已更改，等待解析')}</span> : meta ?
          <span style={{ display: 'inline-flex', gap: 4, alignItems: 'center', color: 'var(--success, #34b98b)' }}><Check size={14} />{t('JSON 有效')}</span> : <span>{t('尚未解析')}</span>}
      </div>

      {error && <div role="alert" style={{ padding: '12px 14px', border: '1px solid #b95d62', borderRadius: 8, background: 'rgba(185, 93, 98, .08)', overflowWrap: 'anywhere', fontSize: 13 }}>
        {message(error.message)}
      </div>}

      {mode === 'code' ? (
        <div className="pane" style={styles.box}>
          <div className="pane-header" style={styles.header}>
            <strong>{t('JSON 源码')}</strong><span className="hint" style={styles.muted}>{t('修改后重新解析 · 支持 UTF-8 JSON')}</span>
          </div>
          {large ? <div className="empty-state" style={{ padding: '65px 24px', minHeight: 320, textAlign: 'center' }}>
            <FileJson size={34} style={{ marginBottom: 14, opacity: 0.7 }} />
            <h3>{t('大文件已保留在后台')}</h3>
            <p className="hint">{t('超过 2 MiB 的内容不会进入文本框，避免页面卡顿。')}</p>
            <p className="hint">{t('可在树视图检索与复制节点；格式化、压缩和保存仍在后台执行。')}</p>
            <button type="button" className="btn primary" onClick={() => setMode('tree')}>{t('打开树视图')}</button>
          </div> : <CodeArea language="json" className="textarea code" aria-label={t('JSON 源码')} spellCheck={false} autoCapitalize="off" autoCorrect="off"
            value={text} readOnly={disabled} onChange={event => editText(event.target.value)}
            onPaste={event => {
              const pasted = event.clipboardData.getData('text');
              if (textSize(pasted) > EDIT_LIMIT) {
                event.preventDefault();
                if (!disabled) {
                  const editor = event.currentTarget;
                  editText(text.slice(0, editor.selectionStart) + pasted + text.slice(editor.selectionEnd));
                }
              }
            }}
            style={{ display: 'block', width: '100%', boxSizing: 'border-box', minHeight: VIEW_HEIGHT, padding: 16, resize: 'vertical', border: 0, borderRadius: 0, lineHeight: 1.65, tabSize: 2 }} />}
        </div>
      ) : (
        <>
          <div className="toolbar" style={styles.toolbar}>
            <Search size={17} style={styles.muted} />
            <input className="input" type="search" aria-label={t('全局搜索键和值')} placeholder={t('全局搜索键和值（忽略大小写，不限当前展开范围）')}
              value={query} maxLength={1024} disabled={!treeReady || !ready} onChange={event => setQuery(event.target.value)} style={{ flex: '1 1 280px', minWidth: 0 }} />
            {query && <button type="button" className="btn subtle" aria-label={t('清空搜索')} onClick={() => setQuery('')}><X size={15} /></button>}
            <button type="button" className="btn subtle" disabled={disabled || !treeReady} onClick={() => mutateTree('collapse')}>{t('全部折叠')}</button>
          </div>

          {query.trim() && treeReady && <div className="pane" style={styles.box}>
            <div className="pane-header" style={styles.header}>
              <strong style={{ fontSize: 13 }}>{searchState.loading ? t('正在全局检索…') : t('搜索结果 · {count}', { count: `${searchState.results.length}${searchState.hasMore ? '+' : ''}` })}</strong>
              <span className="hint" style={styles.muted}>{t(searchState.hasMore ? '仅显示前 100 项，请细化搜索词' : '点击结果，展开祖先并定位节点')}</span>
            </div>
            <div style={{ maxHeight: 200, overflowY: 'auto' }} aria-live="polite">
              {!searchState.loading && !searchState.results.length && <p className="hint" style={{ padding: '0 14px 12px', ...styles.muted }}>{t('没有匹配的键或值。')}</p>}
              {searchState.results.map(result => <button type="button" key={result.id} disabled={disabled} onClick={() => reveal(result.id)}
                style={{ display: 'block', width: '100%', padding: '8px 14px', textAlign: 'left', border: 0, borderTop: '1px solid var(--border, #334155)', background: 'transparent', color: 'inherit', cursor: 'pointer' }}>
                <div className="code" style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', fontSize: 12 }}>{result.pointer || t('（根节点）')}{result.pathTruncated ? '…' : ''}</div>
                <div className="hint" style={{ ...styles.muted, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{summaryPreview(result)}</div>
              </button>)}
            </div>
          </div>}

          {!treeReady ? <div className="empty-state" style={{ ...styles.box, padding: 48, textAlign: 'center', minHeight: 280 }}>
            <ListTree size={32} />
            <h3>{t(busy ? '正在后台处理 JSON' : '先解析，再探索')}</h3>
            <p className="hint">{t(large ? '解析成功后即可浏览大文件。若有错误，请修正源文件并重新打开。' : '树视图和搜索只使用最新、已验证的内容，不显示过期结果。')}</p>
            {!large && <button type="button" className="btn primary" disabled={disabled} onClick={parseAndView}>{t('解析 JSON')}</button>}
          </div> : <div className="split-grid" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 340px), 1fr))', gap: 14, minWidth: 0 }}>
            <div className="pane" style={styles.box}>
              <div className="pane-header" style={styles.header}><strong>{t('结构浏览')}</strong><span className="hint" style={styles.muted}>{t('{count} 行 · 每组 100 项', { count: number(view.total) })}</span></div>
              <div ref={viewportRef} aria-label={t('JSON 树视图')} aria-busy={Boolean(busy)} tabIndex={0}
                onScroll={event => setScrollTop(event.currentTarget.scrollTop)}
                style={{ height: VIEW_HEIGHT, overflow: 'auto', position: 'relative', overflowAnchor: 'none' }}>
                <div style={{ height: view.start * ROW_HEIGHT }} aria-hidden="true" />
                {view.rows.map(row => row.kind === 'page' ? (
                  <div key={`page-${row.id}`} style={{ height: ROW_HEIGHT, boxSizing: 'border-box', display: 'flex', alignItems: 'center', gap: 7, paddingLeft: Math.min(row.depth, 12) * 14 + 8, fontSize: 11, whiteSpace: 'nowrap' }}>
                    <button type="button" disabled={disabled || row.page === 0} style={styles.quietButton} aria-label={t('上一组子节点')}
                      onClick={() => mutateTree('page', { nodeId: row.id, page: row.page - 1 })}>{t('上一组')}</button>
                    <span style={styles.muted}>{row.start + 1}–{row.end} / {number(row.count)}</span>
                    <button type="button" disabled={disabled || row.end >= row.count} style={styles.quietButton} aria-label={t('下一组子节点')}
                      onClick={() => mutateTree('page', { nodeId: row.id, page: row.page + 1 })}>{t('下一组')}</button>
                  </div>
                ) : (
                  <div key={row.id} className="code" style={{ height: ROW_HEIGHT, boxSizing: 'border-box', display: 'flex', alignItems: 'center', paddingLeft: Math.min(row.depth, 12) * 14 + 8, paddingRight: 8, fontSize: 12,
                    background: selection?.id === row.id ? 'rgba(93, 138, 240, .16)' : 'transparent', boxShadow: selection?.id === row.id ? 'inset 2px 0 #648cf5' : 'none' }}>
                    {row.expandable ? <button type="button" disabled={disabled} style={{ ...styles.quietButton, width: 23, height: 24, flexShrink: 0 }}
                      aria-label={t(row.expanded ? '折叠 {label}' : '展开 {label}', { label: row.label })} aria-expanded={row.expanded} onClick={() => mutateTree('toggle', { nodeId: row.id })}>
                      {row.expanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                    </button> : <span style={{ width: 23, flexShrink: 0, textAlign: 'center', ...styles.muted }} title={row.depthLimited ? t('已达到 64 层展开上限，仍可查看和复制') : undefined}>{row.depthLimited ? '…' : '·'}</span>}
                    <button type="button" disabled={disabled} onClick={() => selectNode(row.id)} aria-pressed={selection?.id === row.id}
                      style={{ ...styles.quietButton, display: 'block', textAlign: 'left', flex: 1, minWidth: 0, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', font: 'inherit' }}>
                      <span>{row.label}</span><span style={styles.muted}> : </span><span style={{ color: row.type === 'string' ? 'var(--success, #34b98b)' : row.type === 'number' ? '#c695eb' : 'var(--text-muted, #8794a9)' }}>{summaryPreview(row)}</span>
                    </button>
                    {row.depth > 12 && <span style={{ ...styles.muted, paddingLeft: 6, fontSize: 10 }}>L{row.depth}</span>}
                  </div>
                ))}
                <div style={{ height: Math.max(0, view.total - view.start - view.rows.length) * ROW_HEIGHT }} aria-hidden="true" />
              </div>
              <div className="hint" style={{ padding: '9px 14px', ...styles.muted }}>{t('仅渲染可见行 · 最多展开 64 层 · 点击值查看详情')}</div>
            </div>

            <div className="pane" style={styles.box}>
              <div className="pane-header" style={styles.header}><strong>{t('节点检查器')}</strong>{selection && <span className="badge">{t(TYPE_NAMES[selection.type])}</span>}</div>
              {selection ? <div style={{ padding: '0 14px 14px', display: 'flex', flexDirection: 'column', gap: 12 }}>
                <div className="field" style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
                  <span style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                    <span className="hint">{t('JSON Pointer（RFC 6901）')}</span>
                    <button type="button" className="btn subtle" style={styles.button} disabled={disabled} onClick={() => copy('path')}><Copy size={13} />{t('复制路径')}</button>
                  </span>
                  <textarea className="textarea code" aria-label={t('选中节点的 JSON Pointer')} readOnly value={selection.pointer} rows={3}
                    placeholder={t('根节点的 JSON Pointer 是空字符串')} style={{ width: '100%', boxSizing: 'border-box', resize: 'vertical', fontSize: 12, overflowWrap: 'anywhere' }} />
                </div>
                {selection.pathTruncated && <span className="hint" style={styles.muted}>{t('超长路径仅显示前 8192 字符；“复制路径”可获取完整、正确转义的路径。')}</span>}
                <div className="hint" style={styles.muted}>{t('深度 {depth}', { depth: number(selection.depth) })}{selection.stringLength !== null ? t(' · {count} 个 UTF-16 码元', { count: number(selection.stringLength) }) : t(' · {count} 个直接子项', { count: number(selection.count) })}</div>
                <div style={styles.toolbar}>
                  <strong style={{ fontSize: 13 }}>{t('值预览')}</strong><span style={{ flex: 1 }} />
                  {selection.type === 'string' && <button type="button" className="btn subtle" disabled={disabled} onClick={() => copy('raw')}>{t('复制原始文本')}</button>}
                  <button type="button" className="btn subtle" disabled={disabled} onClick={() => copy('value')}>{t('复制值（JSON）')}</button>
                </div>
                <textarea className="textarea code" aria-label={t('选中节点的值预览')} readOnly value={selection.preview} spellCheck={false}
                  style={{ width: '100%', boxSizing: 'border-box', height: 280, resize: 'vertical', fontSize: 12, lineHeight: 1.6 }} />
                {selection.truncated && <span className="hint" style={styles.muted}>{t('预览已截断（最多 8 KiB），复制值可获取完整内容。')}</span>}
              </div> : <div className="empty-state" style={{ padding: '90px 24px', textAlign: 'center' }}>
                <Braces size={30} style={{ opacity: 0.5 }} /><h3>{t('选择一个节点')}</h3><p className="hint" style={styles.muted}>{t('查看可选择的值、准确路径，或复制完整子树。')}</p>
              </div>}
            </div>
          </div>}
        </>
      )}
      <div className="hint" style={{ ...styles.muted, fontSize: 12 }}>{t('最大输入 100 MiB · 超过 2 MiB 自动使用安全树视图 · 搜索最多返回 100 项 · 保存/复制使用所选输出缩进')}</div>
    </section>
  );
}
