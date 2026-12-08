import { confirmDialog } from '../confirm.jsx';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';
import { commandKey } from '../platform.js';
import { useI18n } from '../i18n.jsx';
import { getRecordingFormat } from '../../recording-format.cjs';
import { createRegionStream } from '../region-recording.cjs';
import ScreenshotEditor from './ScreenshotEditor.jsx';
import IdeasPanel from './IdeasPanel.jsx';
import QrReader from './QrReader.jsx';
import { CalendarDays, Check, Clipboard, Download, ImagePlus, Loader2, Maximize2, Monitor, Plus, RefreshCw, Scissors, Square, Trash2, Video, X, Pipette } from 'lucide-react';

const rowStyle = { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' };
const stackStyle = { display: 'grid', gap: 16 };
const errorStyle = { color: '#dc4545', overflowWrap: 'anywhere' };
const imageStyle = { display: 'block', maxWidth: '100%', height: 'auto', margin: 'auto' };
const pngFilters = [{ name: 'PNG 图片', extensions: ['png'] }];
const txtFilters = [{ name: '文本文件', extensions: ['txt'] }];
const owns = (object, key) => Object.prototype.hasOwnProperty.call(object, key);
const messageOf = (error) => error?.message || String(error || '未知错误');
const localDay = () => {
  const date = new Date();
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
};
const validDay = (value) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split('-').map(Number);
  const date = new Date(0);
  date.setFullYear(year, month - 1, day);
  return date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day;
};
function bridge() {
  if (!window.devdesk) throw new Error('桌面接口不可用，请在 DevDesk 桌面应用中打开。');
  return window.devdesk;
}
function useFeedback(notify) {
  const ref = useRef(notify);
  ref.current = notify;
  return useCallback((message, type = 'success') => {
    if (typeof ref.current === 'function') ref.current(message, type);
  }, []);
}
function ErrorLine({ children }) {
  const { message } = useI18n();
  return children ? <div className="status-line" role="alert" style={errorStyle}>{message(children)}</div> : null;
}
async function copyText(text, feedback) {
  try {
    await bridge().copy(text);
    feedback('已复制到剪贴板');
  } catch (error) {
    feedback(`复制失败：${messageOf(error)}`, 'error');
  }
}
async function saveOutput(options, feedback, t) {
  try {
    const result = await bridge().saveFile(options);
    if (!result.canceled) feedback(t('文件已保存。'));
    return result;
  } catch (error) {
    feedback(`导出失败：${messageOf(error)}`, 'error');
    return null;
  }
}
function readDataURL(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error || new Error('读取文件失败'));
    reader.onabort = () => reject(new Error('读取已取消'));
    reader.readAsDataURL(blob);
  });
}
function loadImage(dataUrl) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('无法解码图片，请选择有效的本地图片。'));
    image.src = dataUrl;
  });
}
function makeCanvas(width, height) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('当前环境不支持画布。');
  return { canvas, context };
}

// One in-memory store and one writer survive tool switches. Never save until load succeeds.
// A revision is acknowledged only after its snapshot has reached the main process.
const notesStore = {
  entries: {}, loaded: false, loading: false, error: '', revision: 0, savedRevision: 0,
  listeners: new Set(), loadPromise: null, savePromise: null, timer: null,
};
function announceNotes() {
  notesStore.listeners.forEach((listener) => listener());
}
function loadNotes() {
  if (notesStore.loaded) return Promise.resolve();
  if (notesStore.loadPromise) return notesStore.loadPromise;
  notesStore.loading = true;
  notesStore.error = '';
  announceNotes();
  notesStore.loadPromise = Promise.resolve().then(() => bridge().loadNotes()).then((data) => {
    if (!data || !data.entries || typeof data.entries !== 'object' || Array.isArray(data.entries)) {
      throw new Error('笔记数据格式无效。为保护原文件，已停止编辑和自动保存。');
    }
    if (Object.entries(data.entries).some(([date, text]) => !validDay(date) || typeof text !== 'string')) {
      throw new Error('笔记包含无效日期或内容。为保护原文件，已停止自动保存。');
    }
    notesStore.entries = { ...data.entries };
    notesStore.loaded = true;
  }).catch((error) => {
    notesStore.error = `读取失败：${messageOf(error)}`;
  }).finally(() => {
    notesStore.loading = false;
    notesStore.loadPromise = null;
    announceNotes();
  });
  return notesStore.loadPromise;
}
function flushNotes() {
  clearTimeout(notesStore.timer);
  if (!notesStore.loaded) return Promise.resolve(false);
  if (notesStore.savePromise) return notesStore.savePromise;
  if (notesStore.savedRevision === notesStore.revision) return Promise.resolve(true);
  notesStore.error = '';
  notesStore.savePromise = Promise.resolve().then(async () => {
    while (notesStore.savedRevision < notesStore.revision) {
      const revision = notesStore.revision;
      const entries = { ...notesStore.entries };
      const result = await bridge().saveNotes({ entries });
      if (!result?.ok) throw new Error('桌面端未确认保存成功');;
      notesStore.savedRevision = revision;
      announceNotes();
    }
    return true;
  }).catch((error) => {
    notesStore.error = `保存失败：${messageOf(error)}。内容仍保留在内存中，请重试保存，暂勿退出应用。`;
    return false;
  }).finally(() => {
    notesStore.savePromise = null;
    announceNotes();
  });
  announceNotes();
  return notesStore.savePromise;
}
function changeNotes(entries) {
  if (!notesStore.loaded) return;
  notesStore.entries = entries;
  notesStore.revision += 1;
  bridge().markDirty?.('notes', { entries });
  clearTimeout(notesStore.timer);
  notesStore.timer = setTimeout(flushNotes, 600);
  announceNotes();
}

export function NotesTool({ notify, isActive = true }) {
  const { t } = useI18n();
  const feedback = useFeedback(notify);
  const [, redraw] = useState(0);
  const [today, setToday] = useState(localDay);
  const [selected, setSelected] = useState(today);
  const [newDate, setNewDate] = useState(today);
  const [from, setFrom] = useState(`${today.slice(0, 7)}-01`);
  const [to, setTo] = useState(today);
  const [markdown, setMarkdown] = useState(true);
  const [dataDir, setDataDir] = useState('');
  useEffect(() => {
    let active = true;
    const listener = () => redraw((value) => value + 1);
    notesStore.listeners.add(listener);
    void loadNotes();
    Promise.resolve().then(() => bridge().info()).then((info) => {
      if (active) setDataDir(info?.dataDir || '');
    }).catch(() => {});
    const saveOnLeave = () => { void flushNotes(); };
    const saveOnHide = () => { if (document.visibilityState === 'hidden') saveOnLeave(); };
    const saveBeforeClose = event => event.detail.waitUntil(flushNotes().then(ok => {
      if (!ok && notesStore.loaded && notesStore.revision !== notesStore.savedRevision) throw new Error(notesStore.error || '工作记录尚未保存');
    }));
    window.addEventListener('devdesk:flush', saveBeforeClose);
    window.addEventListener('blur', saveOnLeave);
    document.addEventListener('visibilitychange', saveOnHide);
    return () => {
      active = false;
      notesStore.listeners.delete(listener);
      window.removeEventListener('devdesk:flush', saveBeforeClose);
      window.removeEventListener('blur', saveOnLeave);
      document.removeEventListener('visibilitychange', saveOnHide);
      void flushNotes().then((ok) => {
        if (!ok && notesStore.loaded && notesStore.error) feedback(notesStore.error, 'error');
      });
    };
  }, [feedback]);
  useEffect(() => {
    if (!isActive) return;
    // Tools stay mounted while hidden. Recompute the local day on every entry,
    // without remounting the editor/ideas or changing the user's summary range.
    let openedDay;
    const openToday = () => {
      openedDay = localDay();
      // The shared writer owns all dated entries; changing the view must never
      // move yesterday's pending edits into today's entry or bypass close flush.
      void flushNotes();
      setToday(openedDay);
      setSelected(openedDay);
      setNewDate(openedDay);
    };
    openToday();
    const refreshOnReturn = () => {
      // Refresh after sleep, minimization or a clock/timezone change. Same-day
      // focus must preserve manual history selection and unfinished date input.
      // No midnight timer: never switch the target date while the user is typing.
      if (document.visibilityState !== 'hidden' && localDay() !== openedDay) openToday();
    };
    window.addEventListener('focus', refreshOnReturn);
    document.addEventListener('visibilitychange', refreshOnReturn);
    return () => {
      window.removeEventListener('focus', refreshOnReturn);
      document.removeEventListener('visibilitychange', refreshOnReturn);
    };
  }, [isActive]);
  const { entries, loaded, loading, error, revision, savedRevision, savePromise } = notesStore;
  const dates = [...new Set([...Object.keys(entries), today, selected])].sort().reverse();
  const rangeValid = validDay(from) && validDay(to) && from <= to;
  const summaryDates = rangeValid ? Object.keys(entries).filter((date) => date >= from && date <= to).sort() : [];
  const summary = summaryDates.map((date) => `${markdown ? '## ' : ''}${date}\n\n${entries[date]}`).join('\n\n');
  const dayText = entries[selected] || '';
  const addDay = () => {
    if (!validDay(newDate)) return feedback('请选择有效日期', 'error');
    if (!owns(notesStore.entries, newDate)) changeNotes({ ...notesStore.entries, [newDate]: '' });
    setSelected(newDate);
  };
  const deleteDay = async () => {
    if (!(await confirmDialog(t('确定删除 {date} 的笔记？此操作不可撤销。', { date: selected }), { confirmLabel: t('删除') }))) return;
    const next = { ...notesStore.entries };
    delete next[selected];
    changeNotes(next);
    setSelected(today);
    void flushNotes();
  };
  return <section className="tool-panel" style={stackStyle}>
    <div className="toolbar" style={rowStyle}>
      <CalendarDays size={18} /><strong>{t('每日笔记')}</strong><span className="badge">{t('本机独立存储 · 不调用模型')}</span>
      <span className="hint" style={{ marginLeft: 'auto' }} aria-live="polite">
        {t(loading ? '正在读取…' : !loaded ? '未加载' : error ? '保存异常' : savePromise ? '正在保存…' : revision !== savedRevision ? '有未保存更改' : '全部更改已保存')}
      </span>
      <button className="btn subtle" disabled={loading || !!savePromise} onClick={() => {
        if (!loaded) void loadNotes();
        else void flushNotes().then((ok) => { if (ok) feedback('笔记已保存'); });
      }}><RefreshCw size={15} />{t(loaded ? '立即保存' : '重新读取')}</button>
    </div>
    <ErrorLine>{error}</ErrorLine>
    <IdeasPanel notify={notify} />
    <div className="split-grid">
      <div className="pane desktop-pane" style={stackStyle}>
        <div className="pane-header" style={rowStyle}><strong>{t('按日期记录')}</strong><span className="hint">{t('{count} 天', { count: Object.keys(entries).length })}</span></div>
        <div className="toolbar" style={rowStyle}>
          <label className="field" style={{ margin: 0 }}><span className="hint">{t('添加 / 跳转日期')}</span><input className="input" aria-label={t('笔记日期')} type="date" value={newDate} onChange={(event) => setNewDate(event.target.value)} /></label>
          <button className="btn" onClick={addDay} disabled={!loaded || !validDay(newDate)}><Plus size={15} />{t('打开日期')}</button>
        </div>
        <div role="tablist" aria-label={t('每日笔记')} style={{ ...rowStyle, maxHeight: 140, overflowY: 'auto' }}>
          {dates.map((date) => <button key={date} role="tab" aria-selected={selected === date} className={`chip${date === selected ? ' active' : ''}`} style={selected === date ? { outline: '2px solid var(--accent, #5275ed)', outlineOffset: 1 } : undefined} onClick={() => { void flushNotes(); setSelected(date); }} disabled={!loaded}>{date}{date === today ? t(' · 今天') : ''}</button>)}
        </div>
        <label className="field"><span>{selected} <span className="hint">· {t('{count} 字符', { count: dayText.length })}</span></span>
          <textarea className="textarea" aria-label={t('{date} 的笔记', { date: selected })} value={dayText} disabled={!loaded} rows={13} placeholder={t('记下今天的工作进展与待办…')} style={{ minHeight: 280, resize: 'vertical' }} onChange={(event) => changeNotes({ ...notesStore.entries, [selected]: event.target.value })} onBlur={() => { void flushNotes(); }} />
        </label>
        <div className="toolbar" style={rowStyle}>
          <button className="btn" disabled={!loaded || !dayText} onClick={() => copyText(dayText, feedback)}><Clipboard size={15} />{t('复制当天')}</button>
          <button className="btn" disabled={!loaded || !owns(entries, selected)} onClick={() => saveOutput({ suggestedName: `笔记-${selected}.txt`, text: `${selected}\n\n${dayText}`, filters: txtFilters }, feedback, t)}><Download size={15} />{t('导出 TXT')}</button>
          <button className="btn subtle" style={{ marginLeft: 'auto' }} disabled={!loaded || !owns(entries, selected)} onClick={() => { void deleteDay(); }}><Trash2 size={15} />{t('删除当天')}</button>
        </div>
      </div>
      <div className="pane desktop-pane" style={stackStyle}>
        <div className="pane-header" style={rowStyle}><strong>{t('日期区间汇总')}</strong><span className="hint">{t('仅拼接工作记录，不调用模型')}</span></div>
        <div style={rowStyle}>
          <label className="field" style={{ flex: 1 }}><span>{t('开始日期')}</span><input className="input" type="date" value={from} onChange={(event) => setFrom(event.target.value)} /></label>
          <label className="field" style={{ flex: 1 }}><span>{t('结束日期')}</span><input className="input" type="date" value={to} onChange={(event) => setTo(event.target.value)} /></label>
        </div>
        {!rangeValid && <ErrorLine>请选择有效区间，开始日期不能晚于结束日期。</ErrorLine>}
        <label className="check" style={rowStyle}><input type="checkbox" checked={markdown} onChange={(event) => setMarkdown(event.target.checked)} />{t('Markdown 日期标题')} <span className="hint">{t('关闭后使用纯文本')}</span></label>
        <textarea className="textarea code" aria-label={t('笔记汇总预览')} readOnly value={summary} rows={13} style={{ minHeight: 280, resize: 'vertical' }} placeholder={t(loaded ? '此区间暂无笔记，调整日期后即可汇总。' : '正在等待宿主工作记录…')} />
        <div className="toolbar" style={rowStyle}>
          <button className="btn primary" disabled={!summary || !loaded} onClick={() => copyText(summary, feedback)}><Clipboard size={15} />{t(markdown ? '复制 Markdown' : '复制纯文本')}</button>
          <button className="btn" disabled={!summary || !loaded} onClick={() => saveOutput({ suggestedName: `笔记汇总-${from}-${to}.txt`, text: summary, filters: txtFilters }, feedback, t)}><Download size={15} />{t('导出 TXT')}</button>
          <span className="hint">{t('已选 {count} 天', { count: summaryDates.length })}</span>
        </div>
      </div>
    </div>
    <div className="hint" style={{ overflowWrap: 'anywhere' }}>{t('输入停止 600ms 后自动保存到本机数据目录，失焦或页面隐藏时尝试立即提交。关闭前，请等待工作记录显示“全部更改已保存”、灵感显示“灵感与草稿已保存”。')}{dataDir ? t('数据目录（Qoder 插件）：{path}。', { path: dataDir }) : t('工作记录保存在 Qoder 插件的独立数据目录，不复用桌面版 data。')}{t('未保存的记录会尝试保留临时恢复副本，空间有限，不能保证恢复。')}</div>
  </section>;
}

export function QrTool({ notify }) {
  const { t } = useI18n();
  const feedback = useFeedback(notify);
  const [text, setText] = useState('');
  const [size, setSize] = useState(512);
  const [dark, setDark] = useState('#172033');
  const [light, setLight] = useState('#ffffff');
  const [logo, setLogo] = useState(null);
  const [dataUrl, setDataUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [logoError, setLogoError] = useState('');
  const [logoBusy, setLogoBusy] = useState(false);
  const logoGeneration = useRef(0);
  const fileRef = useRef(null);
  useEffect(() => () => { logoGeneration.current += 1; }, []);
  useEffect(() => {
    let canceled = false;
    setDataUrl('');
    setError('');
    setBusy(!!text);
    if (!text) return () => { canceled = true; };
    const timer = setTimeout(async () => {
      try {
        const generated = await QRCode.toDataURL(text, { width: size, margin: 4, errorCorrectionLevel: logo ? 'H' : 'M', color: { dark, light } });
        let output = generated;
        if (logo) {
          const [qrImage, logoImage] = await Promise.all([loadImage(generated), loadImage(logo.dataUrl)]);
          const { canvas, context } = makeCanvas(size, size);
          context.drawImage(qrImage, 0, 0, size, size);
          // The complete white logo plate, not just the image, is at most 18% wide.
          const plate = Math.floor(size * 0.18);
          const inset = Math.ceil(plate * 0.12);
          const scale = Math.min((plate - inset * 2) / logoImage.naturalWidth, (plate - inset * 2) / logoImage.naturalHeight);
          const width = logoImage.naturalWidth * scale;
          const height = logoImage.naturalHeight * scale;
          context.fillStyle = '#ffffff';
          context.fillRect(Math.floor((size - plate) / 2), Math.floor((size - plate) / 2), plate, plate);
          context.drawImage(logoImage, (size - width) / 2, (size - height) / 2, width, height);
          output = canvas.toDataURL('image/png');
        }
        if (!canceled) setDataUrl(output);
      } catch (generationError) {
        if (!canceled) setError(`生成失败：${messageOf(generationError)}。请减少内容或检查颜色。`);
      } finally {
        if (!canceled) setBusy(false);
      }
    }, 250);
    return () => { canceled = true; clearTimeout(timer); };
  }, [text, size, dark, light, logo]);
  const selectLogo = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    const generation = ++logoGeneration.current;
    setLogoError('');
    if (!['image/png', 'image/jpeg'].includes(file.type) || file.size > 5 * 1024 * 1024) {
      setLogoError('Logo 仅支持不超过 5MB 的本地 PNG / JPG 图片。');
      setLogoBusy(false);
      return;
    }
    setLogoBusy(true);
    try {
      const url = await readDataURL(file);
      const image = await loadImage(url);
      // Keep only a small decoded thumbnail in state, rather than a large original.
      const scale = Math.min(1, 512 / Math.max(image.naturalWidth, image.naturalHeight));
      const { canvas, context } = makeCanvas(Math.max(1, Math.round(image.naturalWidth * scale)), Math.max(1, Math.round(image.naturalHeight * scale)));
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      if (generation === logoGeneration.current) setLogo({ name: file.name, dataUrl: canvas.toDataURL('image/png') });
    } catch (readError) {
      if (generation === logoGeneration.current) setLogoError(messageOf(readError));
    } finally {
      if (generation === logoGeneration.current) setLogoBusy(false);
    }
  };
  const darkColor = parseHex(dark);
  const lightColor = parseHex(light);
  const qrContrast = contrastRatio(darkColor, lightColor);
  return <section className="tool-panel" style={stackStyle}>
    <div className="toolbar" style={rowStyle}><strong>{t('二维码生成器')}</strong><span className="badge">{t('离线生成 · 无外部图片')}</span></div>
    <div className="split-grid">
      <div className="pane desktop-pane" style={stackStyle}>
        <label className="field"><span>{t('文本或链接')} <span className="hint">{t('{count} 字符', { count: text.length })}</span></span><textarea className="textarea" rows={8} value={text} onChange={(event) => setText(event.target.value)} placeholder={t('输入网址、Wi-Fi 信息或任意文本…')} /></label>
        <div style={rowStyle}>
          <label className="field" style={{ flex: 1 }}><span>{t('输出尺寸')}</span><select className="input" value={size} onChange={(event) => setSize(Number(event.target.value))}>{[256, 512, 1024].map((value) => <option key={value} value={value}>{value} × {value} px</option>)}</select></label>
          <label className="field"><span>{t('前景')}</span><input aria-label={t('二维码前景颜色')} type="color" value={dark} onChange={(event) => setDark(event.target.value)} style={{ width: 64, height: 38, cursor: 'pointer' }} /></label>
          <label className="field"><span>{t('背景')}</span><input aria-label={t('二维码背景颜色')} type="color" value={light} onChange={(event) => setLight(event.target.value)} style={{ width: 64, height: 38, cursor: 'pointer' }} /></label>
        </div>
        <div style={rowStyle}>
          <input ref={fileRef} hidden type="file" aria-label={t('选择二维码 Logo')} accept="image/png,image/jpeg,.png,.jpg,.jpeg" onChange={selectLogo} />
          <button className="btn" disabled={logoBusy} onClick={() => fileRef.current?.click()}><ImagePlus size={16} />{t(logoBusy ? '正在读取…' : logo ? '更换 Logo' : '添加本地 Logo')}</button>
          {logo && <><img src={logo.dataUrl} alt={t('所选 Logo')} style={{ width: 32, height: 32, objectFit: 'contain' }} /><span className="hint" style={{ overflowWrap: 'anywhere' }}>{logo.name}</span><button className="btn subtle" onClick={() => { logoGeneration.current += 1; setLogo(null); setLogoBusy(false); setLogoError(''); }}><X size={15} />{t('移除')}</button></>}
        </div>
        <div className="hint">{t('PNG / JPG，最大 5MB。添加 Logo 后自动使用 H 级纠错，中心白色底板不超过二维码宽度的 18%。')}</div>
        <ErrorLine>{logoError}</ErrorLine>
        {(qrContrast < 4.5 || luminance(darkColor) >= luminance(lightColor)) && <div className="hint" style={{ color: '#b97919' }}>{t('建议深色前景搭配浅色背景；当前配色可能难以识别。')}</div>}
      </div>
      <div className="pane desktop-pane" style={{ ...stackStyle, alignContent: 'start' }}>
        <div className="pane-header" style={rowStyle}><strong>{t('实时预览')}</strong><span className="badge">{t(logo ? 'H 级纠错' : 'M 级纠错')}</span></div>
        <div style={{ minHeight: 280, display: 'grid', placeItems: 'center', padding: 16, borderRadius: 12, background: 'rgba(127,127,127,.06)' }}>
          {dataUrl ? <img src={dataUrl} alt={t('生成的二维码')} style={{ ...imageStyle, width: Math.min(size, 320), imageRendering: 'pixelated' }} /> : <div className="empty-state">{busy ? <><Loader2 size={26} /><p>{t('正在生成二维码…')}</p></> : <p>{t('输入内容，即刻生成二维码')}</p>}</div>}
        </div>
        <ErrorLine>{error}</ErrorLine>
        <button className="btn primary" disabled={!dataUrl || busy || logoBusy} onClick={() => saveOutput({ suggestedName: `二维码-${size}.png`, base64: dataUrl.split(',')[1], filters: pngFilters }, feedback, t)}><Download size={16} />{t('导出 PNG')}</button>
        <div className="hint">{t('发布或打印前，请使用真实扫码设备测试，尤其是添加 Logo、长文本或自定义配色时。')}</div>
      </div>
    </div>
    <QrReader notify={notify} />
  </section>;
}

const round = (number, places = 2) => Number(number.toFixed(places));
function parseHex(value) {
  let hex = value.trim().replace(/^#/, '');
  if (!/^(?:[\da-f]{3}|[\da-f]{4}|[\da-f]{6}|[\da-f]{8})$/i.test(hex)) throw new Error('HEX 应为 #RGB、#RGBA、#RRGGBB 或 #RRGGBBAA');
  if (hex.length <= 4) hex = [...hex].map((letter) => letter + letter).join('');
  return { r: parseInt(hex.slice(0, 2), 16), g: parseInt(hex.slice(2, 4), 16), b: parseInt(hex.slice(4, 6), 16), a: hex.length === 8 ? parseInt(hex.slice(6, 8), 16) / 255 : 1 };
}
function cssNumber(token, max, percent = false) {
  const value = token.trim();
  if (!/^[+-]?(?:\d*\.\d+|\d+\.?\d*)%?$/.test(value)) throw new Error('请输入有效数值');
  if (percent && !value.endsWith('%')) throw new Error('饱和度和亮度需要 % 单位');
  const result = value.endsWith('%') ? parseFloat(value) * max / 100 : Number(value);
  if (!Number.isFinite(result) || result < 0 || result > max) throw new Error(`数值超出范围：${value}`);
  return result;
}
function cssParts(value, family) {
  const match = value.trim().match(new RegExp(`^${family}a?\\((.*)\\)$`, 'i'));
  const body = match ? match[1].trim() : value.trim();
  // Support comma notation and CSS Color 4's space/slash notation, not mixtures.
  let parts;
  if (body.includes(',')) {
    if (body.includes('/')) throw new Error('请使用逗号格式，或空格加 / 的格式');
    parts = body.split(',').map((part) => part.trim());
  } else {
    const sections = body.split('/');
    if (sections.length > 2) throw new Error('透明度格式无效');
    parts = sections[0].trim().split(/\s+/);
    if (sections.length === 2) parts.push(sections[1].trim());
    if (sections.length === 1 && parts.length !== 3) throw new Error('透明度前需要 /');
  }
  if ((parts.length !== 3 && parts.length !== 4) || parts.some((part) => !part)) throw new Error('需要 3 个颜色分量及可选透明度');
  return parts;
}
function parseRgb(value) {
  const parts = cssParts(value, 'rgb');
  return { r: cssNumber(parts[0], 255), g: cssNumber(parts[1], 255), b: cssNumber(parts[2], 255), a: parts.length === 4 ? cssNumber(parts[3], 1) : 1 };
}
function parseHsl(value) {
  const parts = cssParts(value, 'hsl');
  const match = parts[0].match(/^([+-]?(?:\d*\.\d+|\d+\.?\d*))(deg|grad|rad|turn)?$/i);
  if (!match) throw new Error('色相应为数字，可使用 deg、rad、grad 或 turn');
  const factor = { deg: 1, grad: 0.9, rad: 180 / Math.PI, turn: 360 }[match[2]?.toLowerCase() || 'deg'];
  const degrees = Number(match[1]) * factor;
  if (!Number.isFinite(degrees)) throw new Error('色相数值无效');
  const h = ((degrees % 360) + 360) % 360;
  const s = cssNumber(parts[1], 1, true);
  const l = cssNumber(parts[2], 1, true);
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs((h / 60) % 2 - 1));
  const m = l - c / 2;
  const [r, g, b] = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
  return { r: (r + m) * 255, g: (g + m) * 255, b: (b + m) * 255, a: parts.length === 4 ? cssNumber(parts[3], 1) : 1 };
}
function colorFormats(color) {
  const { r, g, b, a } = color;
  const rgb = [r, g, b].map((value) => value / 255);
  const max = Math.max(...rgb), min = Math.min(...rgb), delta = max - min;
  const lightness = (max + min) / 2;
  let hue = 0;
  if (delta) {
    if (max === rgb[0]) hue = ((rgb[1] - rgb[2]) / delta) % 6;
    else if (max === rgb[1]) hue = (rgb[2] - rgb[0]) / delta + 2;
    else hue = (rgb[0] - rgb[1]) / delta + 4;
    hue = ((hue * 60) + 360) % 360;
  }
  const saturation = delta === 0 ? 0 : delta / (1 - Math.abs(2 * lightness - 1));
  const hexPart = (value) => Math.round(value).toString(16).padStart(2, '0').toUpperCase();
  const alpha = round(a, 4);
  return {
    hex: `#${[r, g, b].map(hexPart).join('')}${a < 1 ? hexPart(a * 255) : ''}`,
    rgb: `${a < 1 ? 'rgba' : 'rgb'}(${[r, g, b].map((value) => round(value, 3)).join(', ')}${a < 1 ? `, ${alpha}` : ''})`,
    hsl: `${a < 1 ? 'hsla' : 'hsl'}(${round(hue, 3)}, ${round(saturation * 100, 3)}%, ${round(lightness * 100, 3)}%${a < 1 ? `, ${alpha}` : ''})`,
  };
}
function luminance({ r, g, b }) {
  const values = [r, g, b].map((value) => { const channel = value / 255; return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4; });
  return values[0] * 0.2126 + values[1] * 0.7152 + values[2] * 0.0722;
}
function contrastRatio(first, second) {
  const one = luminance(first), two = luminance(second);
  return (Math.max(one, two) + 0.05) / (Math.min(one, two) + 0.05);
}
const parsers = { hex: parseHex, rgb: parseRgb, hsl: parseHsl };
export function ColorTool({ notify }) {
  const { t } = useI18n();
  const feedback = useFeedback(notify);
  const [color, setColor] = useState(() => parseHex('#5275ED'));
  const [drafts, setDrafts] = useState(() => colorFormats(parseHex('#5275ED')));
  const [editing, setEditing] = useState('hex');
  const [error, setError] = useState('');
  const [picking, setPicking] = useState(false);
  const pickerActive = useRef(false);
  const pickerMounted = useRef(true);
  useEffect(() => {
    pickerMounted.current = true;
    return () => {
      pickerMounted.current = false;
      if (pickerActive.current) void bridge().cancelScreenColor().catch(() => {});
    };
  }, []);
  const formats = colorFormats(color);
  const apply = (nextColor) => { setColor(nextColor); setDrafts(colorFormats(nextColor)); setError(''); };
  const edit = (type, value) => {
    setEditing(type);
    try {
      const parsed = parsers[type](value);
      setColor(parsed);
      setDrafts({ ...colorFormats(parsed), [type]: value });
      setError('');
    } catch (parseError) {
      setDrafts((previous) => ({ ...previous, [type]: value }));
      setError(messageOf(parseError));
    }
  };
  const normalize = () => {
    try { apply(parsers[editing](drafts[editing])); } catch (parseError) { setError(messageOf(parseError)); }
  };
  const pick = async () => {
    if (pickerActive.current) return;
    pickerActive.current = true;
    setPicking(true);
    try {
      const result = await bridge().pickScreenColor();
      if (!result.canceled && pickerMounted.current) apply(parseHex(result.sRGBHex));
    } catch (pickError) {
      if (pickerMounted.current) feedback(`屏幕取色失败：${messageOf(pickError)}`, 'error');
    } finally {
      pickerActive.current = false;
      if (pickerMounted.current) setPicking(false);
    }
  };
  const opaque = { r: color.r * color.a + 255 * (1 - color.a), g: color.g * color.a + 255 * (1 - color.a), b: color.b * color.a + 255 * (1 - color.a) };
  const blackContrast = contrastRatio(opaque, { r: 0, g: 0, b: 0 });
  const whiteContrast = contrastRatio(opaque, { r: 255, g: 255, b: 255 });
  return <section className="tool-panel" style={stackStyle}>
    <div className="toolbar" style={rowStyle}><strong>{t('颜色转换与屏幕取色')}</strong><span className="badge">HEX / RGB / HSL</span></div>
    <div className="split-grid">
      <div className="pane desktop-pane" style={stackStyle}>
        <div className="pane-header" style={rowStyle}><strong>{t('编辑颜色')}</strong><button className="btn subtle" style={{ marginLeft: 'auto' }} onClick={normalize}><Check size={15} />{t('规范化输入')}</button></div>
        {['hex', 'rgb', 'hsl'].map((type) => <label className="field" key={type}><span>{type.toUpperCase()}</span><div style={{ display: 'flex', gap: 8 }}><input className="input code" style={{ minWidth: 0, flex: 1 }} spellCheck={false} value={drafts[type]} aria-invalid={editing === type && !!error} onFocus={() => setEditing(type)} onChange={(event) => edit(type, event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter') normalize(); }} /><button className="btn subtle" aria-label={t('复制 {format}', { format: type.toUpperCase() })} disabled={!!error} onClick={() => copyText(formats[type], feedback)}><Clipboard size={16} /></button></div></label>)}
        <ErrorLine>{error && `${error}。预览保留最近一次有效颜色。`}</ErrorLine>
        <div className="toolbar" style={rowStyle}>
          <label style={rowStyle}><input type="color" aria-label={t('系统颜色选择器')} value={formats.hex.slice(0, 7)} style={{ width: 48, height: 36, cursor: 'pointer' }} onChange={(event) => apply({ ...parseHex(event.target.value), a: color.a })} /><span className="hint">{t('系统调色板（仅调色）')}</span></label>
          <button className="btn primary" disabled={picking} onClick={pick}><Pipette size={16} />{t(picking ? '按 Esc 取消取色' : '屏幕取色')}</button>
        </div>
        <label className="field"><span>{t('透明度')} <span className="hint">{round(color.a * 100)}%</span></span><input aria-label={t('颜色透明度')} type="range" min="0" max="100" step="0.1" value={color.a * 100} onChange={(event) => apply({ ...color, a: Number(event.target.value) / 100 })} /></label>
        <div className="hint">{t('支持 3 / 4 / 6 / 8 位 HEX、RGB 百分比、HSL 角度与 alpha。8 位 HEX 的透明度量化为 0–255；RGB / HSL 保留小数精度。')}</div>
        <div className="hint">{t('屏幕取色使用 Qoder 内置浏览器的取色器，取决于浏览器支持和系统授权。点击选择颜色，按 Esc 取消；取色时本窗口不会自动隐藏。不可用时仍可手动输入颜色。')}</div>
      </div>
      <div className="pane desktop-pane" style={stackStyle}>
        <div className="pane-header"><strong>{t('颜色预览')}</strong></div>
        <div style={{ overflow: 'hidden', borderRadius: 14, backgroundColor: '#fff', backgroundImage: 'conic-gradient(#e6e6e6 25%, transparent 0 50%, #e6e6e6 0 75%, transparent 0)', backgroundSize: '20px 20px' }}><div aria-label={t('预览颜色 {color}', { color: formats.hex })} style={{ minHeight: 180, background: formats.rgb, display: 'grid', placeItems: 'center' }}><span className="code" style={{ background: '#ffffffea', color: '#172033', padding: '8px 16px', borderRadius: 8 }}>{formats.hex}</span></div></div>
        <div className="pane-header"><strong>{t('文字可读性')}</strong></div>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
          {[["黑色文字", '#000000', blackContrast], ["白色文字", '#ffffff', whiteContrast]].map(([label, foreground, contrast]) => <div key={label} style={{ border: '1px solid rgba(127,127,127,.2)', borderRadius: 10, overflow: 'hidden' }}><div style={{ padding: '22px 10px', textAlign: 'center', color: foreground, background: `rgb(${opaque.r}, ${opaque.g}, ${opaque.b})`, fontWeight: 700, fontSize: 20 }}>{t('Aa 字')}</div><div style={{ padding: 12 }}><strong>{t(label)}</strong><div className="code">{contrast.toFixed(2)} : 1</div><span className="hint">{t(contrast >= 7 ? 'AAA · 普通文字' : contrast >= 4.5 ? 'AA · 普通文字' : contrast >= 3 ? 'AA · 仅大号文字' : '对比度不足')}</span></div></div>)}
        </div>
        <div className="hint">{t('基于 WCAG 相对亮度。透明颜色先叠加到白色背景；实际底色不同，对比度也会变化。')}</div>
      </div>
    </div>
  </section>;
}

const MAX_RECORDING_MS = 30 * 60 * 1000;
const MAX_PENDING_BYTES = 32 * 1024 * 1024;
// An unmounted recorder may still be flushing. Do not overlap a new session with it.
let activeRecordingSession = null;
function recordingMime(format) {
  if (typeof MediaRecorder === 'undefined') return '';
  return getRecordingFormat(format).mimeTypes.find((mime) => MediaRecorder.isTypeSupported(mime)) || '';
}
function elapsedLabel(seconds) {
  return `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
}
function stopTracks(session) {
  session.cropper?.dispose();
  for (const stream of [session.stream, session.sourceStream]) {
    stream?.getTracks().forEach((track) => { try { track.stop(); } catch { /* Already ended. */ } });
  }
}

export function CaptureTool({ notify }) {
  const { t } = useI18n();
  const feedback = useFeedback(notify);
  const mounted = useRef(false);
  const sessionRef = useRef(null);
  const [sources, setSources] = useState([]);
  const [selectedId, setSelectedId] = useState('');
  const [loading, setLoading] = useState(false);
  const [shooting, setShooting] = useState(false);
  const [hideWindow, setHideWindow] = useState(true);
  const [error, setError] = useState('');
  const [picture, setPicture] = useState(null);
  const [recordingScope, setRecordingScope] = useState('source');
  const [recordingRegion, setRecordingRegion] = useState(null);
  const [selectingRegion, setSelectingRegion] = useState(false);
  const [phase, setPhase] = useState('idle');
  const [elapsed, setElapsed] = useState(0);
  const [backpressure, setBackpressure] = useState(false);
  const [lastRecording, setLastRecording] = useState(null);
  const [recordingFormat, setRecordingFormat] = useState('mp4');
  const active = phase !== 'idle';
  const captureBusy = active || selectingRegion;
  const source = sources.find((item) => item.id === selectedId);
  const setRecordingError = useCallback((session, failure) => {
    session.error = session.error || messageOf(failure);
    if (mounted.current) setError(session.error);
  }, []);

  // Every exit (button, display ended, timeout, error, or unmount) uses this same finalizer.
  const stopRecording = useCallback((session = sessionRef.current, reason = '') => {
    if (!session) return Promise.resolve();
    if (session.stopPromise) return session.stopPromise;
    session.stopping = true;
    if (reason) session.reason = reason;
    if (mounted.current) setPhase('stopping');
    session.stopPromise = (async () => {
      let finalMessage = '';
      let finalType = 'success';
      try {
        // A canceled save/permission dialog can resolve after the component unmounts.
        await session.setupPromise;
        clearInterval(session.interval);
        clearTimeout(session.limitTimer);
        if (session.started) {
          if (session.recorder.state !== 'inactive') {
            try { session.recorder.stop(); } catch (stopError) {
              setRecordingError(session, stopError);
              // Track termination makes an otherwise active recorder emit its final events.
              stopTracks(session);
            }
          }
          stopTracks(session);
          await session.stoppedPromise;
          // dataavailable is delivered before stop. The chain includes the final chunk.
          await session.chain;
          const result = await bridge().recordingStop({ id: session.id });
          if (!result?.path) throw new Error('桌面端未返回录屏保存路径');
          const record = { path: result.path, bytes: result.bytes || 0 };
          if (mounted.current) setLastRecording(record);
          if (session.error) {
            finalMessage = `录屏异常：${session.error}。已保留部分文件：${record.path}（${record.bytes} 字节，请检查可播放性）。`;
            finalType = 'error';
          } else if (!record.bytes) {
            finalMessage = `录屏未生成有效数据：${record.path}，请重新录制。`;
            finalType = 'error';
          } else {
            finalMessage = `${session.reason ? `${session.reason}，` : ''}录屏已保存：${record.path}`;
          }
        } else if (session.id) {
          stopTracks(session);
          await bridge().recordingAbort({ id: session.id });
          if (session.error) { finalMessage = `无法开始录屏：${session.error}`; finalType = 'error'; }
        } else if (session.error) {
          finalMessage = `无法开始录屏：${session.error}`;
          finalType = 'error';
        }
      } catch (finishError) {
        finalType = 'error';
        finalMessage = `录屏收尾失败：${messageOf(finishError)}。${session.path ? `未删除已有文件，请检查：${session.path}` : '请检查本地保存目录。'}`;
      } finally {
        clearInterval(session.interval);
        clearTimeout(session.limitTimer);
        stopTracks(session);
        try { await bridge().restore(); } catch (restoreError) {
          finalMessage = `${finalMessage ? `${finalMessage} ` : ''}窗口恢复失败：${messageOf(restoreError)}`;
          finalType = 'error';
        }
        if (sessionRef.current === session) sessionRef.current = null;
        if (activeRecordingSession === session) activeRecordingSession = null;
        if (mounted.current) {
          setPhase('idle');
          setBackpressure(false);
          if (finalType === 'error') setError(finalMessage);
        }
        if (finalMessage) feedback(finalMessage, finalType);
      }
    })();
    return session.stopPromise;
  }, [feedback, setRecordingError]);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      void stopRecording(sessionRef.current);
    };
  }, [stopRecording]);

  useEffect(() => bridge().onRecordingRegionInvalidated(() => {
    setRecordingRegion(null);
    const session = sessionRef.current;
    if (session?.region) {
      setRecordingError(session, new Error('显示器布局已变化，区域录屏已停止；请重新框选'));
      void stopRecording(session);
    }
  }), [stopRecording, setRecordingError]);

  const chooseRecordingRegion = async () => {
    if (active || shooting || loading || selectingRegion) return;
    setSelectingRegion(true);
    setError('');
    try {
      const region = await bridge().selectRecordingRegion();
      if (!region.canceled && mounted.current) {
        setRecordingRegion(region);
        setRecordingScope('region');
      }
    } catch (regionError) {
      if (mounted.current) setError(`选择录屏区域失败：${messageOf(regionError)}`);
    } finally { if (mounted.current) setSelectingRegion(false); }
  };
  const startRecording = () => {
    const region = recordingScope === 'region' ? recordingRegion : null;
    if (sessionRef.current || (recordingScope === 'region' ? !region : !source) || shooting || loading || selectingRegion) return;
    if (activeRecordingSession) {
      setError('上一段录屏仍在结束或写入中。请完成尚未关闭的选择对话框，并等待保存通知后再开始。');
      return;
    }
    const mimeType = recordingMime(recordingFormat);
    if (!mimeType || !navigator.mediaDevices?.getDisplayMedia) {
      setError(`当前环境不支持 ${getRecordingFormat(recordingFormat).label} 屏幕录制，请尝试其他格式。`);
      return;
    }
    const session = {
      id: null, path: '', stream: null, sourceStream: null, cropper: null, region, recorder: null, started: false, stopping: false,
      setupPromise: null, stopPromise: null, chain: Promise.resolve(), pendingBytes: 0,
      pendingChunks: 0, pausedForWrites: false, writeFailed: false, dropFurtherChunks: false, error: '', reason: '',
    };
    sessionRef.current = session;
    activeRecordingSession = session;
    setPhase('starting');
    setElapsed(0);
    setError('');
    setBackpressure(false);
    session.setupPromise = (async () => {
      try {
        // Ask where to save BEFORE asking for any display stream.
        const destination = await bridge().recordingStart({ format: recordingFormat, ...(region ? { regionId: region.regionId } : {}) });
        if (destination?.canceled) return;
        if (!destination?.id) throw new Error('未能创建录屏文件');
        session.id = destination.id;
        session.path = destination.path;
        if (session.stopping || !mounted.current) return;
        const selected = await bridge().selectCaptureSource(region ? destination.region.sourceId : source.id);
        if (selected !== true) throw new Error('录制来源已失效，请刷新来源后重试');
        if (session.stopping || !mounted.current) return;
        const videoOptions = region ? { frameRate: 30, width: { ideal: region.screenWidth }, height: { ideal: region.screenHeight } } : { frameRate: 30 };
        session.sourceStream = await navigator.mediaDevices.getDisplayMedia({ video: videoOptions, audio: false });
        // Defense in depth: this tool never keeps or records an audio track.
        session.sourceStream.getAudioTracks().forEach((track) => { track.stop(); session.sourceStream.removeTrack(track); });
        if (session.stopping || !mounted.current) return;
        const sourceTracks = session.sourceStream.getVideoTracks();
        if (!sourceTracks.length || sourceTracks.every((track) => track.readyState === 'ended')) throw new Error('未获取到可用的视频轨道');
        sourceTracks.forEach((track) => track.addEventListener('ended', () => { void stopRecording(session, '屏幕共享已结束'); }, { once: true }));
        if (region) {
          session.cropper = await createRegionStream(session.sourceStream, destination.region, (failure) => {
            setRecordingError(session, failure);
            void stopRecording(session);
          }, () => session.stopping || !mounted.current);
          session.stream = session.cropper.stream;
        } else session.stream = session.sourceStream;
        if (session.stopping || !mounted.current) return;
        const videoTracks = session.stream.getVideoTracks();
        const recorder = new MediaRecorder(session.stream, { mimeType, videoBitsPerSecond: 5_000_000 });
        session.recorder = recorder;
        session.stoppedPromise = new Promise((resolve) => { session.resolveStopped = resolve; });
        recorder.onstop = () => {
          session.resolveStopped();
          void stopRecording(session);
        };
        recorder.onerror = (event) => {
          setRecordingError(session, event.error || new Error('录制器发生错误'));
          void stopRecording(session);
        };
        recorder.ondataavailable = (event) => {
          const blob = event.data;
          if (!blob?.size || session.writeFailed || session.dropFurtherChunks) return;
          // Pause early; impose a hard bound even if the browser delays the pause event.
          if (session.pendingBytes + blob.size > MAX_PENDING_BYTES || session.pendingChunks >= 12) {
            // Still flush already accepted chunks; only reject data beyond the hard limit.
            session.dropFurtherChunks = true;
            setRecordingError(session, new Error('磁盘写入积压超过安全上限，录屏已停止；末尾数据可能不完整'));
            void stopRecording(session);
            return;
          }
          session.pendingBytes += blob.size;
          session.pendingChunks += 1;
          session.chain = session.chain.then(async () => {
            if (session.writeFailed) return;
            const dataUrl = await readDataURL(blob);
            const result = await bridge().recordingChunk({ id: session.id, base64: dataUrl.slice(dataUrl.indexOf(',') + 1) });
            if (!result?.ok) throw new Error('录屏分片写入未得到确认');
          }).catch((writeError) => {
            session.writeFailed = true;
            setRecordingError(session, new Error(`写入录屏失败：${messageOf(writeError)}`));
            void stopRecording(session);
          }).finally(() => {
            session.pendingBytes -= blob.size;
            session.pendingChunks -= 1;
            if (session.pausedForWrites && session.pendingBytes < 1024 * 1024 && session.pendingChunks <= 1 && !session.stopping && !session.writeFailed) {
              try {
                if (recorder.state === 'paused') recorder.resume();
                session.pausedForWrites = false;
                if (mounted.current) setBackpressure(false);
              } catch (resumeError) { setRecordingError(session, resumeError); void stopRecording(session); }
            }
          });
          if (!session.stopping && !session.pausedForWrites && (session.pendingBytes >= 4 * 1024 * 1024 || session.pendingChunks >= 3) && recorder.state === 'recording') {
            try {
              recorder.pause();
              session.pausedForWrites = true;
              if (mounted.current) setBackpressure(true);
            } catch (pauseError) { setRecordingError(session, pauseError); void stopRecording(session); }
          }
        };
        videoTracks.forEach((track) => track.addEventListener('ended', () => { void stopRecording(session, '屏幕共享已结束'); }, { once: true }));
        recorder.start(1000);
        session.started = true;
        session.startedAt = Date.now();
        if (mounted.current) setPhase('recording');
        session.interval = setInterval(() => {
          if (mounted.current) setElapsed(Math.floor((Date.now() - session.startedAt) / 1000));
        }, 1000);
        session.limitTimer = setTimeout(() => { void stopRecording(session, '已达到 30 分钟上限，自动停止'); }, MAX_RECORDING_MS);
      } catch (setupError) {
        if (setupError.name !== 'AbortError' && setupError.name !== 'NotAllowedError') setRecordingError(session, setupError);
        else if (!session.stopping) setRecordingError(session, new Error('屏幕共享被取消或权限未获准'));
      }
    })();
    void session.setupPromise.then(() => {
      if (!session.started || session.stopping || session.error) void stopRecording(session);
    });
  };

  const reloadSources = async () => {
    if (loading || active || shooting) return;
    setLoading(true);
    setError('');
    try {
      const items = await bridge().sources();
      if (!Array.isArray(items)) throw new Error('来源列表格式无效');
      if (!mounted.current) return;
      setSources(items);
      setSelectedId((previous) => items.some((item) => item.id === previous) ? previous : items[0]?.id || '');
      if (!items.length) setError('未发现可用的屏幕或窗口，请检查屏幕录制权限后重试。');
    } catch (sourceError) {
      if (mounted.current) setError(`读取来源失败：${messageOf(sourceError)}`);
    } finally {
      if (mounted.current) setLoading(false);
    }
  };
  const takeRegionScreenshot = async () => {
    if (active || shooting || loading) return;
    setShooting(true);
    setError('');
    try {
      const capture = await bridge().screenshotRegion();
      if (capture.canceled) return;
      const image = await loadImage(capture.dataUrl);
      if (!mounted.current) return;
      const next = { drawable: image, width: image.naturalWidth, height: image.naturalHeight };
      setPicture(next);
      feedback(`选区截图已复制到剪贴板，可直接 ${commandKey}+V 粘贴`);
    } catch (captureError) {
      if (mounted.current) setError(`选区截图失败：${messageOf(captureError)}`);
    } finally { if (mounted.current) setShooting(false); }
  };
  const takeScreenshot = async () => {
    if (!source || active || shooting || loading) return;
    setShooting(true);
    setError('');
    try {
      const capture = await bridge().screenshot({ sourceId: source.id, hideWindow });
      const image = await loadImage(capture.dataUrl);
      if (!mounted.current) return;
      const next = { drawable: image, width: image.naturalWidth, height: image.naturalHeight };
      setPicture(next);
    } catch (captureError) {
      if (mounted.current) setError(`截图失败：${messageOf(captureError)}`);
    } finally {
      if (mounted.current) setShooting(false);
    }
  };
  const minimize = async () => {
    try { await bridge().minimize(); } catch (minimizeError) { feedback(`最小化失败：${messageOf(minimizeError)}`, 'error'); }
  };

  return <section className="tool-panel" style={stackStyle}>
    <div className="toolbar" style={rowStyle}><strong>{t('截图与录屏')}</strong><span className="badge">{t('本地文件 · 不上传')}</span><span className="hint">{t('仅视频，不采集麦克风或系统声音')}</span></div>
    <div className="toolbar" style={rowStyle}>
      <button className="btn primary" disabled={loading || captureBusy || shooting} onClick={takeRegionScreenshot}><Scissors size={16} />{t('自定义选区截图')}</button>
      <button className="btn" disabled={loading || captureBusy || shooting} onClick={reloadSources}><RefreshCw size={16} />{t(loading ? '正在读取…' : sources.length ? '刷新屏幕 / 窗口' : '读取屏幕 / 窗口')}</button>
      <label className="check" style={rowStyle}><input type="checkbox" checked={hideWindow} disabled={shooting || captureBusy} onChange={(event) => setHideWindow(event.target.checked)} />{t('截图时临时隐藏本窗口')}</label>
      <button className="btn primary" disabled={!source || loading || shooting || captureBusy} onClick={takeScreenshot}><Monitor size={16} />{t(shooting ? '正在截图…' : '截取画面')}</button>
    </div>
    <ErrorLine>{error}</ErrorLine>
    <div className="pane desktop-pane" style={stackStyle}>
      <div className="pane-header" style={rowStyle}><strong>{t('捕获来源')}</strong><span className="hint">{source ? t('已选：{name}', { name: source.name }) : t('主动读取后才会获取屏幕及窗口缩略图')}</span></div>
      {sources.length ? <div role="group" aria-label={t('屏幕与窗口来源')} style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(170px, 1fr))', gap: 12, maxHeight: 285, overflowY: 'auto', padding: 3 }}>
        {sources.map((item) => <button key={item.id} className={`btn${item.id === selectedId ? ' primary' : ''}`} aria-pressed={item.id === selectedId} title={item.name} disabled={captureBusy || shooting || loading} onClick={() => setSelectedId(item.id)} style={{ display: 'flex', flexDirection: 'column', alignItems: 'stretch', gap: 8, padding: 9, overflow: 'hidden', minWidth: 0 }}>
          {item.thumbnail ? <img src={item.thumbnail} alt={t('{name} 缩略图', { name: item.name })} style={{ width: '100%', height: 100, objectFit: 'contain', borderRadius: 5, background: '#101522' }} /> : <div style={{ height: 100, display: 'grid', placeItems: 'center' }}><Monitor size={28} /></div>}
          <span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', fontSize: 12 }}>{item.id === selectedId ? t('已选 · ') : ''}{item.name}</span>
        </button>)}
      </div> : <div className="empty-state"><Monitor size={28} /><p>{t('点击「读取屏幕 / 窗口」开始')}</p><span className="hint">{t('不会在应用启动时自动读取屏幕内容。')}</span></div>}
    </div>
    <div className="pane desktop-pane" style={{ ...stackStyle, position: 'sticky', top: 0, zIndex: 2, background: 'var(--panel, var(--surface, #fff))', border: active ? '1px solid #e46666' : undefined }}>
      <div className="pane-header" style={rowStyle}><Video size={17} /><strong>{t('屏幕录制')}</strong><span className="badge">{t('{format} · 30 fps · 无音频', { format: getRecordingFormat(recordingFormat).label })}</span><span className="code" aria-live="off" style={{ marginLeft: 'auto', fontVariantNumeric: 'tabular-nums', color: active ? '#dc4545' : undefined }}>{elapsedLabel(elapsed)} / 30:00</span></div>
      <div className="toolbar" style={rowStyle}>
        <label className="field" style={{ margin: 0 }}><span>{t('录屏格式')}</span><select className="select" aria-label={t('录屏格式')} value={recordingFormat} disabled={active} onChange={event => setRecordingFormat(event.target.value)}><option value="mp4">{t('MP4（H.264，推荐）')}</option><option value="webm">WebM</option></select></label>
        <label className="field" style={{ margin: 0 }}><span>{t('录制范围')}</span><select className="select" aria-label={t('录制范围')} value={recordingScope} disabled={captureBusy} onChange={event => setRecordingScope(event.target.value)}><option value="source">{t('完整屏幕 / 窗口')}</option><option value="region">{t('屏幕固定区域')}</option></select></label>
        {recordingScope === 'region' && <button className="btn" disabled={captureBusy || loading || shooting} onClick={chooseRecordingRegion}><Scissors size={16} />{t(selectingRegion ? '正在框选…' : recordingRegion ? '重新框选录屏区域' : '框选录屏区域')}</button>}
        {!active ? <button className="btn primary" disabled={(recordingScope === 'region' ? !recordingRegion : !source) || loading || shooting || selectingRegion} onClick={startRecording}><Video size={16} />{t('选择保存位置并开始录屏')}</button> : <button className="btn primary" disabled={phase === 'stopping'} onClick={() => { void stopRecording(); }} style={{ background: '#d94c4c', borderColor: '#d94c4c', color: '#fff' }}><Square size={15} />{t(phase === 'starting' ? '取消开始' : phase === 'stopping' ? '正在写入并收尾…' : '停止并保存')}</button>}
        <button className="btn subtle" disabled={phase === 'starting' || phase === 'stopping'} onClick={minimize}><Maximize2 size={15} />{t('最小化窗口')}</button>
        <span className="status-line" role="status">{t(phase === 'starting' ? '请选择保存路径并允许屏幕共享…' : phase === 'stopping' ? '正在等待最后一个分片，请勿退出应用' : backpressure ? '磁盘写入积压，已暂时暂停采集；写入完成后自动继续' : phase === 'recording' ? '正在录制 · 可随时停止' : '就绪')}</span>
      </div>
      {recordingScope === 'region' && <div className="hint" aria-label={t('录屏区域信息')}>{recordingRegion ? t('已选 {width} × {height} px，位置 ({x}, {y})；仅录制此固定区域。', { width: recordingRegion.rect.width, height: recordingRegion.rect.height, x: recordingRegion.rect.x, y: recordingRegion.rect.y }) : t('先框选单个显示器内的区域，不会修改剪贴板。')} {t('区域不会跟随窗口移动；显示器布局变化会停止录屏。奇数宽高会在右侧或底部补 1 像素黑边以兼容编码。建议开始后最小化本窗口，避免遮挡所选区域。')}</div>}
      <div className="hint">{t('MP4 使用 H.264 编码，直接本地保存，无需转码或联网。最长 30 分钟后自动保存。最小化后可从任务栏返回停止；停止时恢复窗口。切换工具不会中断录屏；请回到此处停止并保存。写入较慢时会暂停采集，暂停期间的画面不会被录入。')}</div>
      {lastRecording && <div className="status-line" style={{ overflowWrap: 'anywhere' }}>{t('最近文件：{path}', { path: lastRecording.path })} <span className="hint">（{(lastRecording.bytes / 1024 / 1024).toFixed(2)} MB）</span><button className="btn subtle" onClick={() => copyText(lastRecording.path, feedback)}><Clipboard size={14} />{t('复制路径')}</button></div>}
    </div>
    <ScreenshotEditor capture={picture} notify={notify} />
  </section>;
}
