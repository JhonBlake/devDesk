import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { createPortal } from 'react-dom';
import { Braces, Fingerprint, Clock3, KeyRound, ShieldCheck, Link2, Terminal, QrCode, NotebookPen, FileCode2, Palette, ScanLine, Regex, Columns2, Search, Moon, Sun, CircleHelp, X, ChevronRight, HardDrive, Command, CircleCheck, Languages } from 'lucide-react';
import JsonTool from './tools/JsonTool';
import { JwtTool, TimeTool, PasswordTool, CryptoTool, CodecTool, RequestTool, ConfigTool, RegexTool, DiffTool } from './tools/DevTools';
import { NotesTool, QrTool, ColorTool } from './tools/DesktopTools';
import CaptureTool from '../../browser/CaptureTool.jsx';
import CronTool from './tools/CronTool.jsx';
import SqlTool from './tools/SqlTool.jsx';
import StructuredDiffTool from './tools/StructuredDiffTool.jsx';
import TextBatchTool from './tools/TextBatchTool.jsx';
import { isMac, commandKey, platformLabel } from './platform.js';
import { I18nProvider, I18nContext, useI18n } from './i18n.jsx';
import { translate } from '../i18n.cjs';
import './style.css';

const tools = [
  { id: 'json', name: 'JSON 工作台', desc: '格式化、搜索与树形可视化，让大 JSON 也井然有序。', icon: Braces, group: '开发与调试', tags: 'json 格式化 可视化', component: JsonTool },
  { id: 'jwt', name: 'JWT 工具', desc: '解码 Token、验证签名，或生成自己的 JWT。', icon: Fingerprint, group: '开发与调试', tags: 'jwt token 解析 生成 签名', component: JwtTool },
  { id: 'request', name: '请求构建器', desc: '从参数到请求，一键生成 cURL 或 IDEA HTTP Client。', icon: Terminal, group: '开发与调试', tags: 'curl http 请求 idea', component: RequestTool },
  { id: 'regex', name: '正则测试', desc: '快速验证表达式，逐项查看匹配位置与捕获分组。', icon: Regex, group: '开发与调试', tags: 'regex 正则 匹配', component: RegexTool },
  { id: 'diff', name: '文本比对', desc: '并排编辑，清晰发现每一行变化。', icon: Columns2, group: '开发与调试', tags: 'diff 文本 比对 差异', component: DiffTool },
  { id: 'cron', name: 'Cron 表达式', desc: '生成与校验常用定时表达式，预览下一次执行时间。', icon: Clock3, group: '开发与调试', tags: 'cron 定时 调度 quartz spring linux', component: CronTool },
  { id: 'sql', name: 'SQL 工具', desc: '格式化、压缩、IN 列表与参数还原，只处理文本，不执行 SQL。', icon: FileCode2, group: '开发与调试', tags: 'sql 数据库 格式化 压缩 参数 in', component: SqlTool },
  { id: 'structured', name: '结构化对比', desc: '按字段路径比较 JSON、YAML 和 Properties，保留数字精度。', icon: Columns2, group: '开发与调试', tags: 'json yaml properties 结构化 diff 差异 字段', component: StructuredDiffTool },
  { id: 'textbatch', name: '文本批处理', desc: '去重、排序、清理、分隔与命名转换，一次处理多行文本。', icon: FileCode2, group: '转换与安全', tags: '文本 批处理 去重 排序 驼峰 下划线', component: TextBatchTool },
  { id: 'time', name: '时间转换', desc: '在时间戳、日期和时长之间自由转换。', icon: Clock3, group: '转换与安全', tags: '时间戳 日期 秒 毫秒 分钟 小时', component: TimeTool },
  { id: 'codec', name: '编码转换', desc: 'URL 与 Base64 编解码，完整支持 UTF-8 文本。', icon: Link2, group: '转换与安全', tags: 'url encode decode base64 编码 解码', component: CodecTool },
  { id: 'config', name: '配置转换', desc: 'YAML 与 Properties 互转，让注释跟着配置走。', icon: FileCode2, group: '转换与安全', tags: 'yaml yml yam properties 配置 注释', component: ConfigTool },
  { id: 'crypto', name: '加密与摘要', desc: '常用加密算法、摘要与 RSA 密钥，一站完成。', icon: ShieldCheck, group: '转换与安全', tags: 'md5 aes rsa sm4 sha 加密 解密 摘要', component: CryptoTool },
  { id: 'password', name: '随机密码', desc: '可定制规则，使用密码学安全随机源生成密码。', icon: KeyRound, group: '转换与安全', tags: '随机 密码 生成', component: PasswordTool },
  { id: 'qr', name: '二维码', desc: '生成带图标的二维码，或离线识别图片与剪贴板中的二维码。', icon: QrCode, group: '日常与效率', tags: 'qr 二维码 图标 扫码 识别 图片', component: QrTool },
  { id: 'color', name: '颜色助手', desc: 'HEX、RGB、HSL 转换与预览，随时拾取屏幕颜色。', icon: Palette, group: '日常与效率', tags: '颜色 拾取 hex rgb hsl', component: ColorTool },
  { id: 'capture', name: '截图与录屏', desc: '通过浏览器授权截图与录屏，使用浏览器下载导出。', icon: ScanLine, group: '日常与效率', tags: '截图 录屏 屏幕 视频', component: CaptureTool },
  { id: 'notes', name: '每日工作', desc: '随手记录灵感想法，按日整理工作，随时汇总与复制。', icon: NotebookPen, group: '日常与效率', tags: '每日 工作 日报 周报 记录 笔记 灵感 想法 快记', component: NotesTool }
];
class ToolBoundary extends React.Component {
  static contextType = I18nContext;
  state = { error: null };
  static getDerivedStateFromError(error) { return { error: error.message }; }
  render() {
    const { t, message } = this.context;
    return this.state.error ? <div className="error-box">{t('此工具遇到错误：')}{message(this.state.error)}<button className="btn" onClick={() => this.setState({ error: null })}>{t('重新加载工具')}</button></div> : this.props.children;
  }
}
function App() {
  const { t, message, locale, setLocale, storageError } = useI18n();
  const [current, setCurrent] = useState('json'), [visited, setVisited] = useState(new Set(['json'])), [search, setSearch] = useState('');
  const [theme, setTheme] = useState(() => { try { return localStorage.getItem('devdesk-dsh-theme') === 'dark' ? 'dark' : 'light'; } catch { return 'light'; } }), [toast, setToast] = useState(''), [help, setHelp] = useState(false), [info, setInfo] = useState(null);
  const toastTimer = useRef(null), searchRef = useRef(null), closingRef = useRef(false);
  const workspaceRef = useRef(null), scrollPositions = useRef(new Map());
  const [closing, setClosing] = useState(false);
  const tool = tools.find(item => item.id === current);
  // Search both language labels regardless of the selected UI language.
  const matchesSearch = item => `${item.name} ${item.tags} ${translate('en', item.name)} ${translate('en', item.desc)}`.toLowerCase().includes(search.toLowerCase());
  function notify(value) { setToast(value); clearTimeout(toastTimer.current); toastTimer.current = setTimeout(() => setToast(''), 3500); }
  function select(id) {
    if (id === current) return;
    const viewport = workspaceRef.current;
    if (viewport) scrollPositions.current.set(current, { top: viewport.scrollTop, left: viewport.scrollLeft });
    setCurrent(id);
    setVisited(prev => new Set([...prev, id]));
  }
  useLayoutEffect(() => {
    // Restore after hidden views change, before paint. Keep positions in memory only;
    // do not unmount tools (recording and unsaved inputs must survive navigation).
    const position = scrollPositions.current.get(current);
    workspaceRef.current?.scrollTo({ top: position?.top || 0, left: position?.left || 0, behavior: 'instant' });
  }, [current]);
  useEffect(() => { window.devdesk.info().then(setInfo).catch(e => notify(e.message)); return () => clearTimeout(toastTimer.current); }, []);
  useEffect(() => { document.documentElement.dataset.theme = theme; try { localStorage.setItem('devdesk-dsh-theme', theme); } catch { /* Browser storage is optional; do not prevent tool use. */ } }, [theme]);
  // DSH browsers do not offer the native close handshake; dirty warnings belong to the bridge.
  useEffect(() => window.devdesk.onBeforeClose?.(async () => {
    if (closingRef.current) return;
    closingRef.current = true;
    // Freeze editing synchronously before any store snapshots are flushed. Otherwise
    // a fast writer can finish, receive another edit while a slow writer is pending,
    // and let the aggregate close handshake discard that newer revision.
    const shell = document.querySelector('.app-shell');
    if (shell) { shell.inert = true; shell.setAttribute('aria-busy', 'true'); }
    document.activeElement?.blur?.();
    setClosing(true);
    const pending = [];
    try {
      window.dispatchEvent(new CustomEvent('devdesk:flush', { detail: { waitUntil: promise => pending.push(promise) } }));
      await Promise.all(pending);
      await window.devdesk.finishClose();
    } catch (e) {
      if (shell) { shell.inert = false; shell.removeAttribute('aria-busy'); }
      closingRef.current = false;
      setClosing(false);
      notify(`保存未完成，已取消关闭：${e.message}`);
      await window.devdesk.cancelClose();
    }
  }), []);
  useEffect(() => {
    const onKey = e => {
      if (closingRef.current) { e.preventDefault(); return; }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); searchRef.current?.focus(); }
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); document.querySelector('.tool-view:not([hidden]) [data-run]')?.click(); }
      if (e.key === 'Escape') { setHelp(false); searchRef.current?.blur(); }
    };
    window.addEventListener('keydown', onKey); return () => window.removeEventListener('keydown', onKey);
  }, []);
  return <div className="app-shell">
    {closing && createPortal(<div className="modal-backdrop" role="status" aria-live="polite"><div className="pane padded">{t('正在保存本地记录，请稍候…')}</div></div>, document.body)}
    <aside className="sidebar">
      <div className="brand"><div className="brand-mark"><Command size={24} strokeWidth={2.5} /></div><div><strong>DevDesk<span className="brand-dot">.</span></strong><small>{t('DSH 开发工作台')}</small></div></div>
      <div className="nav-search"><Search size={16} /><input ref={searchRef} placeholder={t('搜索工具')} value={search} onChange={e => setSearch(e.target.value)} aria-label={t('搜索工具')} /><kbd>{isMac ? '⌘' : '⌃'} K</kbd></div>
      <nav className="nav-list">{['开发与调试', '转换与安全', '日常与效率'].map(group => {
        const filtered = tools.filter(item => item.group === group && matchesSearch(item));
        return filtered.length ? <div className="nav-group" key={group}><div className="nav-group-title">{t(group)}</div>{filtered.map(item => <button key={item.id} data-tool={item.id} className={`nav-item ${current === item.id ? 'active' : ''}`} onClick={() => select(item.id)} title={t(item.name)}><item.icon size={18} strokeWidth={1.7} /><span>{t(item.name)}</span>{current === item.id && <span className="nav-active-dot" />}</button>)}</div> : null;
      })}{!tools.some(matchesSearch) && <p className="hint search-empty">{t('没有找到相关工具')}</p>}</nav>
      <div className="sidebar-footer"><div className="offline-light" /><div><strong>{t('不调用模型')}</strong><span>{t('插件不发外网 · 宿主可能联网')}</span></div><ShieldCheck size={19} /></div>
    </aside>
    <div className="main-shell">
      <header className="topbar"><div className="breadcrumb">{t('工作台')}<ChevronRight size={14} /><span>{t(tool.name)}</span></div><div className="toolbar compact">
        <span className="local-badge"><HardDrive size={13} />{t('DSH 宿主运行')}</span><div className="topbar-divider" />
        <label className="language-control" title="界面语言 / Interface language"><Languages size={16} /><select className="locale-select" aria-label="界面语言 / Interface language" value={locale} onChange={event => setLocale(event.target.value)}><option value="zh-CN">简体中文</option><option value="en">English</option></select></label>
        <button className="btn icon-btn subtle" title={t(theme === 'light' ? '切换深色模式' : '切换浅色模式')} aria-label={t('切换主题')} onClick={() => setTheme(theme === 'light' ? 'dark' : 'light')}>{theme === 'light' ? <Moon size={18} /> : <Sun size={18} />}</button>
        <button className="btn icon-btn subtle" title={t('使用说明')} aria-label={t('使用说明')} onClick={() => setHelp(true)}><CircleHelp size={18} /></button>
      </div></header>
      <main className="workspace-scroll" ref={workspaceRef} tabIndex={0} aria-label={t('{name}内容', { name: t(tool.name) })}><div className="workspace">
        {storageError && <div className="warning-box" role="status">{t(storageError)}</div>}
        <div className="page-heading"><div><div className="eyebrow">{t(tool.group)}<span>/</span>DSH WEB TOOLKIT</div><h1>{t(tool.name)}</h1><p>{t(tool.desc)}</p></div><div className="heading-icon"><tool.icon size={29} strokeWidth={1.5} /></div></div>
        {tools.filter(item => visited.has(item.id)).map(item => <div className="tool-view" hidden={current !== item.id} key={item.id}><ToolBoundary><item.component notify={notify} isActive={current === item.id} /></ToolBoundary></div>)}
        <footer className="workspace-footer"><span>{t('运算由浏览器或 DSH 宿主完成；记录存于宿主')}</span><span>DevDesk DSH {info?.version || '0.1.1'}<span className="footer-sep">·</span>{platformLabel}</span></footer>
      </div></main>
    </div>
    {toast && <div className="toast" role="status"><CircleCheck size={18} />{message(toast)}<button aria-label={t('关闭提示')} onClick={() => setToast('')}><X size={14} /></button></div>}
    {help && <div className="modal-backdrop" onClick={() => setHelp(false)}><div className="help-modal" role="dialog" aria-modal="true" aria-label={t('使用说明')} onClick={e => e.stopPropagation()}>
      <div className="pane-header"><strong>{t('关于 DevDesk')}</strong><button className="btn icon-btn subtle" aria-label={t('关闭说明')} onClick={() => setHelp(false)}><X size={18} /></button></div>
      <div className="help-body"><div className="help-logo"><Command size={27} /><h2>{t('DSH 中的开发工具箱。')}</h2></div>
        <p>{t('DevDesk DSH Web 插件 0.1.1，源自桌面版 1.0.9，保留 18 个工具。通过 DSH 宿主运行，浏览器提供界面与授权能力。')}</p>
        <h3>{t('数据放在哪里？')}</h3>
        <p>{t('工作记录独立保存为下方 info.dataDir 中的 notes.json；灵感条目及未添加的草稿保存为 ideas.json。上次有效版本保存在 backup 子目录，不读取或复用桌面版 data。')}</p>
        <p>{t('主题和语言偏好保存在当前浏览器的插件专用 localStorage 中。迁移记录请备份宿主中的此目录。')}</p>
        <div className="path-box">{info?.dataDir || t('正在读取…')}</div>
        <p>{t('Token、密钥、密码和其他工具输入不自动保存；关闭页面后内存输入清空。工作记录、灵感和草稿为明文，不建议记录秘密。导出文件及系统剪贴板由你自行管理。')}</p>
        <p>{t('未保存记录会尝试保留在同一标签页的 sessionStorage 中；配额有限或存储不可用时不能保证恢复，不能作为备份。关闭或刷新前，请等待工作记录显示“全部更改已保存”、灵感显示“灵感与草稿已保存”。浏览器不能等待原生退出握手。')}</p>
        <h3>{t('常用操作')}</h3><p><kbd>{commandKey} K</kbd> {t('搜索工具')}　<kbd>{commandKey} Enter</kbd> {t('执行当前转换')}</p>
        <p>{t('右上角可切换简体中文或 English，重新打开页面后保留选择。只翻译界面，不改写输入、示例、笔记或导出内容。')}</p>
        <p>{t('导出使用浏览器下载，只能确认下载已发起，不能确认文件已写入磁盘；请核对浏览器下载列表和目标文件。')}</p>
        <p>{t('屏幕共享、剪贴板与 EyeDropper 取色取决于浏览器支持、安全上下文、DSH 宿主权限和用户授权。远程 DSH 的屏幕及剪贴板能力来自浏览器客户端，不是宿主桌面。')}</p>
        <p>{t('截图与录屏使用浏览器屏幕共享选择器，不承诺原生多屏选区、隐藏窗口或自动复制能力。录屏根据浏览器探测 MP4 或 WebM 支持；切换工具不会中断录制，关闭前请先停止录屏并核对下载。')}</p>
        <p>{t('JSON 大文件在后台解析，树形视图按需展开；单文件上限 100 MB。保留大整数和小数的原始数值精度；超大文件实际可用性取决于机器内存。配置转换保留注释内容，但不承诺原始排版完全一致。')}</p>
        <div className="notice"><ShieldCheck size={17} /><span>{t('插件不调用模型，不向外网发送工具数据；DSH 宿主自身可能联网。使用远程 DSH 时，宿主执行的运算与记录存储位于远程主机，并非全部在本机完成。')}</span></div>
      </div>
    </div></div>}
  </div>;
}
createRoot(document.getElementById('root')).render(<I18nProvider><App /></I18nProvider>);
