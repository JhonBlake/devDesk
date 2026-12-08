import React, { useCallback, useEffect, useId, useLayoutEffect, useReducer, useRef, useState } from 'react';
import { Clipboard, Download, RefreshCw, Scissors, X } from 'lucide-react';
import { commandKey } from '../platform.js';
import { useI18n } from '../i18n.jsx';
import {
  LIMITS, imagePoint, selectionRect, isValidSelection, textError, createAnnotation,
  drawAnnotation, outputArea, renderScene, createHistory, annotationReducer,
} from '../screenshot-annotations.cjs';

const rowStyle = { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' };
const stackStyle = { display: 'grid', gap: 16 };
const tools = [['crop', '裁剪选区模式'], ['text', '文字'], ['rectangle', '矩形'], ['ellipse', '椭圆'], ['arrow', '箭头']];
const messageOf = (error) => error?.message || String(error || '未知错误');
const pngFilters = [{ name: 'PNG 图片', extensions: ['png'] }];
function bridge() {
  if (!window.devdesk) throw new Error('桌面接口不可用，请在 DevDesk 桌面应用中打开。');
  return window.devdesk;
}

// Use the same CPU-backed raster path in preview and export: GPU readback can
// otherwise change antialiasing at curved corners between successive edits.
function makeOutput(picture, annotations, area) {
  const region = outputArea(picture, area);
  const canvas = document.createElement('canvas');
  canvas.width = picture.width;
  canvas.height = picture.height;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) throw new Error('当前环境不支持画布');
  // Rasterize in the exact full-image coordinate space used by the preview.
  // Translating vectors onto a smaller surface can change clipped antialiasing.
  renderScene(context, picture, annotations);
  if (region.x === 0 && region.y === 0 && region.width === picture.width && region.height === picture.height) return canvas;
  const pixels = context.getImageData(region.x, region.y, region.width, region.height);
  canvas.width = region.width;
  canvas.height = region.height;
  context.putImageData(pixels, 0, 0);
  return canvas;
}

function drawSelection(context, area, picture, scale) {
  const { x, y, width, height } = area;
  context.save();
  context.fillStyle = 'rgba(0,0,0,.42)';
  context.fillRect(0, 0, picture.width, y);
  context.fillRect(0, y + height, picture.width, picture.height - y - height);
  context.fillRect(0, y, x, height);
  context.fillRect(x + width, y, picture.width - x - width, height);
  context.strokeStyle = '#ffffff';
  context.lineWidth = 3 * scale;
  context.strokeRect(x, y, width, height);
  context.strokeStyle = '#5275ed';
  context.lineWidth = 1.5 * scale;
  context.setLineDash([6 * scale, 4 * scale]);
  context.strokeRect(x, y, width, height);
  context.restore();
}

// Key the entire editing session by capture identity, not dimensions. A new capture
// synchronously discards cropped bitmaps, drafts, tool settings, and vector history.
export function ScreenshotEditor({ capture, notify }) {
  const [session, setSession] = useState(() => ({ capture, key: 0 }));
  if (session.capture !== capture) setSession({ capture, key: session.key + 1 });
  return <ScreenshotSession key={session.key} capture={capture} notify={notify} />;
}

function ScreenshotSession({ capture, notify }) {
  const { t, message, locale } = useI18n();
  const [picture, setPicture] = useState(capture);
  const [history, dispatch] = useReducer(annotationReducer, undefined, createHistory);
  const [tool, setTool] = useState('crop');
  const [color, setColor] = useState('#ef4444');
  const [lineWidth, setLineWidth] = useState(3);
  const [fontSize, setFontSize] = useState(28);
  const [text, setText] = useState('');
  const [selection, setSelection] = useState(null);
  const [draft, setDraft] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');
  const canvasRef = useRef(null);
  const gestureRef = useRef(null);
  const busyRef = useRef(false);
  const mounted = useRef(false);
  const notifyRef = useRef(notify);
  notifyRef.current = notify;
  const hintId = useId();
  const selectedArea = isValidSelection(selection) ? selection : null;

  const releaseGesture = useCallback(() => {
    const gesture = gestureRef.current;
    gestureRef.current = null; // release may synchronously trigger lostpointercapture
    const canvas = canvasRef.current;
    if (gesture && canvas?.hasPointerCapture(gesture.pointerId)) {
      try { canvas.releasePointerCapture(gesture.pointerId); } catch { /* Already canceled by the browser. */ }
    }
  }, []);
  const cancelGesture = useCallback(() => {
    releaseGesture();
    setDraft(null);
  }, [releaseGesture]);
  const clearSelection = useCallback(() => {
    cancelGesture();
    setSelection(null);
  }, [cancelGesture]);

  useEffect(() => {
    mounted.current = true;
    const onHidden = () => { if (document.hidden) cancelGesture(); };
    const onEscape = event => { if (event.key === 'Escape' && gestureRef.current) { event.preventDefault(); clearSelection(); } };
    window.addEventListener('keydown', onEscape);
    window.addEventListener('blur', cancelGesture);
    document.addEventListener('visibilitychange', onHidden);
    return () => {
      mounted.current = false;
      releaseGesture();
      window.removeEventListener('keydown', onEscape);
      window.removeEventListener('blur', cancelGesture);
      document.removeEventListener('visibilitychange', onHidden);
    };
  }, [cancelGesture, clearSelection, releaseGesture]);

  useLayoutEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !picture) return;
    try {
      if (canvas.width !== picture.width) canvas.width = picture.width;
      if (canvas.height !== picture.height) canvas.height = picture.height;
      const context = canvas.getContext('2d', { willReadFrequently: true });
      if (!context) throw new Error('当前环境不支持画布');
      renderScene(context, picture, history.present);
      // Preview-only overlays never enter makeOutput or the committed history.
      if (draft?.annotation) drawAnnotation(context, draft.annotation);
      const area = draft?.area || selectedArea;
      if (area?.width && area?.height) {
        drawSelection(context, area, picture, picture.width / (canvas.getBoundingClientRect().width || picture.width));
      }
    } catch (renderError) { setError(`预览失败：${messageOf(renderError)}`); }
  }, [picture, history.present, draft, selection]);

  const feedback = (message, type = 'success') => {
    if (!mounted.current) return;
    if (type === 'error') setError(message);
    else { setError(''); setStatus(message); }
    if (typeof notifyRef.current === 'function') notifyRef.current(message, type);
  };

  const copyScreenshot = async (area = selectedArea) => {
    if (!picture || busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setError('');
    try {
      const png = makeOutput(picture, history.present, area).toDataURL('image/png').split(',')[1];
      const result = await bridge().copyImage(png);
      if (!result?.ok) throw new Error('剪贴板未确认图片写入');
      feedback(`${area ? '选区' : '截图'}已复制到剪贴板，可直接 ${commandKey}+V 粘贴`);
    } catch (copyError) { feedback(`复制截图失败：${messageOf(copyError)}`, 'error'); }
    finally { busyRef.current = false; if (mounted.current) setBusy(false); }
  };

  const exportScreenshot = async () => {
    if (!picture || busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setError('');
    try {
      const png = makeOutput(picture, history.present, selectedArea).toDataURL('image/png').split(',')[1];
      const result = await bridge().saveFile({ suggestedName: `截图-${Date.now()}.png`, base64: png, filters: pngFilters });
      if (!result) throw new Error('文件保存未得到确认');
      if (!result.canceled) feedback(locale === 'en' ? 'Download initiated; check the browser downloads list.' : '已发起下载，请检查浏览器下载列表。');
    } catch (exportError) { feedback(`导出失败：${messageOf(exportError)}`, 'error'); }
    finally { busyRef.current = false; if (mounted.current) setBusy(false); }
  };

  const crop = () => {
    if (!picture || !selectedArea || busyRef.current) return;
    try {
      const canvas = makeOutput(picture, history.present, selectedArea);
      clearSelection();
      setPicture({ drawable: canvas, width: canvas.width, height: canvas.height });
      dispatch({ type: 'reset' });
      feedback('已裁剪：标记已合并到图片，标记撤销/重做历史已重置；「恢复原图」可去掉裁剪及全部标记。');
    } catch (cropError) { feedback(`裁剪失败：${messageOf(cropError)}`, 'error'); }
  };

  const restoreOriginal = () => {
    clearSelection();
    setPicture(capture);
    dispatch({ type: 'reset' });
    setTool('crop');
    setText('');
    feedback('已恢复原图，裁剪、全部标记及标记撤销/重做历史已清除');
  };

  const canvasPoint = (event) => imagePoint(
    { x: event.clientX, y: event.clientY }, canvasRef.current.getBoundingClientRect(), picture,
  );
  const updateGesture = (event) => {
    const gesture = gestureRef.current;
    if (!gesture || gesture.pointerId !== event.pointerId) return null;
    const end = canvasPoint(event);
    if (!end) return null;
    gesture.end = end;
    if (Math.hypot(event.clientX - gesture.clientX, event.clientY - gesture.clientY) > 4) gesture.moved = true;
    const next = gesture.tool === 'crop'
      ? { area: selectionRect(gesture.start, end) }
      : { annotation: gesture.tool === 'text' && gesture.moved ? null : createAnnotation(gesture.tool, gesture.start, end, gesture.style, gesture.text) };
    setDraft(next);
    return next;
  };

  const startGesture = (event) => {
    if (!picture || busyRef.current || gestureRef.current || event.button !== 0 || !event.isPrimary) return;
    event.preventDefault();
    event.currentTarget.focus({ preventScroll: true });
    clearSelection();
    setError('');
    setStatus('');
    if (tool !== 'crop' && history.present.length >= LIMITS.annotations) {
      setError(`最多 ${LIMITS.annotations} 个标记，请先撤销或清空标记`);
      return;
    }
    if (tool === 'text' && textError(text)) { setError(textError(text)); return; }
    const start = canvasPoint(event);
    if (!start) return;
    try { event.currentTarget.setPointerCapture(event.pointerId); }
    catch { setError('无法开始拖动，请重试'); return; }
    gestureRef.current = { pointerId: event.pointerId, start, end: start, tool, style: { color, lineWidth, fontSize }, text, clientX: event.clientX, clientY: event.clientY, moved: false };
    updateGesture(event);
  };

  const endGesture = (event) => {
    const gesture = gestureRef.current;
    if (!gesture || gesture.pointerId !== event.pointerId) return;
    const next = updateGesture(event);
    releaseGesture();
    setDraft(null);
    if (gesture.tool === 'crop') {
      if (isValidSelection(next?.area)) {
        setSelection(next.area);
        void copyScreenshot(next.area);
      }
    } else if (next?.annotation) {
      dispatch({ type: 'add', annotation: next.annotation });
    }
  };
  const cancelPointer = (event) => {
    if (gestureRef.current?.pointerId === event.pointerId) cancelGesture();
  };
  const changeTool = (nextTool) => { clearSelection(); setTool(nextTool); setError(''); setStatus(''); };
  const changeHistory = (type) => { cancelGesture(); dispatch({ type }); setError(''); setStatus(''); };
  const hint = tool === 'crop'
    ? '在画面上拖拽选择矩形区域，松开即自动复制到剪贴板；按 Esc 清除选区。'
    : tool === 'text'
      ? '先输入文字（Enter 换行），再点击画面放置；点击处为文字左上角。空文字不落字，拖动不放置文字。'
      : '在画面上按住拖动预览标记，松开完成；支持反向拖动，过小形状不会添加。';

  return <div className="pane desktop-pane screenshot-editor" style={stackStyle} onKeyDownCapture={(event) => {
    if (event.key === 'Escape') { event.preventDefault(); clearSelection(); }
  }}>
    <div className="pane-header" style={rowStyle}>
      <strong>{t('截图预览与裁剪')}</strong>
      {picture && <span className="badge">{picture.width} × {picture.height} px</span>}
      {selectedArea && <span className="hint">{t('选区 {width} × {height} px', { width: selectedArea.width, height: selectedArea.height })}</span>}
      {picture && <span className="hint">{t('标记 {count} / {max}', { count: history.present.length, max: LIMITS.annotations })}</span>}
    </div>
    {picture ? <>
      <div className="toolbar" role="group" aria-label={t('截图标记工具')} style={rowStyle}>
        {tools.map(([value, label]) => <button key={value} className={`btn${tool === value ? ' primary' : ''}`} aria-pressed={tool === value} disabled={busy} onClick={() => changeTool(value)}>{t(label)}</button>)}
        <label style={rowStyle}>{t('颜色')}<input type="color" aria-label={t('标记颜色')} value={color} disabled={busy} onChange={(event) => { cancelGesture(); setColor(event.target.value); }} /></label>
        <label style={rowStyle}>{t('线宽')}<select className="select" aria-label={t('标记线宽')} value={lineWidth} disabled={busy} onChange={(event) => { cancelGesture(); setLineWidth(Number(event.target.value)); }}>
          {[1, 2, 3, 4, 6, 8, 12, 16, 24].map((value) => <option key={value} value={value}>{value} px</option>)}
        </select></label>
        <label style={rowStyle}>{t('字号')}<select className="select" aria-label={t('标记字号')} value={fontSize} disabled={busy} onChange={(event) => { cancelGesture(); setFontSize(Number(event.target.value)); }}>
          {[8, 12, 16, 20, 24, 28, 32, 48, 64, 96, 144].map((value) => <option key={value} value={value}>{value} px</option>)}
        </select></label>
      </div>
      {tool === 'text' && <label className="field" style={{ margin: 0 }}>
        <span>{t('标记文字（最多 {length} 字符 / {lines} 行，输入后点击画面放置）', { length: LIMITS.textLength, lines: LIMITS.textLines })}</span>
        <textarea className="textarea" aria-label={t('标记文字')} rows={3} maxLength={LIMITS.textLength} disabled={busy} value={text} placeholder={t('在此输入文字，支持换行；然后点击画面放置')} onChange={(event) => { cancelGesture(); setText(event.target.value); setError(''); }} style={{ width: '100%', resize: 'vertical', minHeight: 70, maxHeight: 240 }} />
      </label>}
      <div className="hint" id={hintId}>{t(hint)} {t('Esc / 失去拖动捕获会取消草稿。切换工具会清除裁剪框。复制和导出不包含选区边框或未完成的草稿。')}</div>
      <div style={{ maxHeight: 520, overflow: 'auto', borderRadius: 8, background: '#151b27' }}>
        <canvas ref={canvasRef} tabIndex={0} aria-label={t('截图画布，拖拽选择裁剪区域，按 Escape 清除选区')} aria-describedby={hintId} aria-busy={busy} style={{ display: 'block', width: '100%', height: 'auto', cursor: busy ? 'wait' : 'crosshair', touchAction: 'none' }}
          onPointerDown={startGesture} onPointerMove={updateGesture} onPointerUp={endGesture} onPointerCancel={cancelPointer} onLostPointerCapture={cancelPointer} />
      </div>
      <div className="toolbar" style={rowStyle}>
        <button className="btn" disabled={busy || !history.past.length} onClick={() => changeHistory('undo')}>{t('撤销标记')}</button>
        <button className="btn" disabled={busy || !history.future.length} onClick={() => changeHistory('redo')}>{t('重做标记')}</button>
        <button className="btn subtle" disabled={busy || !history.present.length} onClick={() => changeHistory('clear')}>{t('清空标记')}</button>
        <span className="hint">{t('最近 {count} 步标记操作可撤销，清空标记也可撤销。', { count: LIMITS.history })}</span>
      </div>
      <div className="toolbar" style={rowStyle}>
        <button className="btn primary" disabled={busy} onClick={() => { void copyScreenshot(); }}><Clipboard size={16} />{t(selectedArea ? '复制选区' : '复制截图')}</button>
        <button className="btn" disabled={busy} onClick={() => { void exportScreenshot(); }}><Download size={16} />{t(selectedArea ? '导出选区 PNG' : '导出 PNG')}</button>
        <button className="btn" disabled={busy || !selectedArea} onClick={crop} title={t('裁剪会将标记合并到图片，并重置标记撤销/重做历史')}><Scissors size={16} />{t('裁剪选区')}</button>
        <button className="btn subtle" disabled={busy || (!selection && !draft)} onClick={clearSelection}><X size={15} />{t('清除选区')}</button>
        <button className="btn subtle" disabled={busy} onClick={restoreOriginal}><RefreshCw size={15} />{t('恢复原图')}</button>
      </div>
      <div className="hint">{t('线宽、字号及标记位置均使用原图像素。裁剪会合并已有标记并重置标记撤销历史；「恢复原图」会去掉裁剪及全部标记。文字超出图片部分不会导出。')}</div>
    </> : <div className="empty-state"><Scissors size={28} /><p>{t('选择来源后截取画面')}</p><span className="hint">{t('支持文字、矩形、椭圆、箭头标记，原始分辨率导出与矩形裁剪。')}</span></div>}
    {error && <div className="status-line" role="alert" style={{ color: '#dc4545', overflowWrap: 'anywhere' }}>{message(error)}</div>}
    {status && <div className="status-line" role="status" style={{ overflowWrap: 'anywhere' }}>{message(status)}</div>}
  </div>;
}

export default ScreenshotEditor;
