import { createQrWorker } from '../../../workers.js';
import React, { useEffect, useRef, useState } from 'react';
import { Clipboard, ImagePlus, Square } from 'lucide-react';
import { Output } from './DevTools.jsx';
import { clipboardImageBlob, createQrReaderSession, QrReaderError } from '../qr-reader.cjs';
import { commandKey } from '../platform.js';
import { useI18n } from '../i18n.jsx';

const rowStyle = { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' };
const stackStyle = { display: 'grid', gap: 16 };

export default function QrReader({ notify }) {
  const { t, message } = useI18n();
  // Translate generated source labels, never a user's actual filename.
  const sourceLabel = useRef('');
  const fileRef = useRef(null);
  const sessionRef = useRef(null);
  const [state, setState] = useState({ busy: false, error: '', text: '', preview: '', imageName: '', status: '请选择或粘贴二维码图片。' });
  useEffect(() => {
    const session = createQrReaderSession({
      createWorker: createQrWorker,
      onChange: patch => setState(previous => ({ ...previous, ...patch })),
    });
    sessionRef.current = session;
    return () => {
      session.dispose();
      sessionRef.current = null;
    };
  }, []);

  const selectFile = event => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (file) {
      sourceLabel.current = file.name ? '' : '本地图片';
      void sessionRef.current?.start(file, file.name || '本地图片');
    }
  };
  const pasteImage = event => {
    // Only handle native file pastes while focus is inside this component. Never read clipboard text.
    const files = Array.from(event.clipboardData?.files || []);
    if (!files.length) return;
    const image = files.find(file => !file.type || file.type.startsWith('image/')) || files[0];
    event.preventDefault();
    sourceLabel.current = '粘贴的图片';
    void sessionRef.current?.start(image, '粘贴的图片');
  };
  const readClipboard = () => {
    // Electron's asynchronous clipboard bridge is invoked only by this explicit user action.
    sourceLabel.current = '剪贴板图片';
    void sessionRef.current?.start(async signal => {
      if (typeof window.devdesk?.readClipboardImage !== 'function') {
        throw new QrReaderError(`当前环境不支持读取剪贴板图片，请聚焦此区域后按 ${commandKey}+V，或选择本地图片。`);
      }
      let value;
      try { value = await window.devdesk.readClipboardImage(); }
      catch { throw new QrReaderError(`读取剪贴板图片失败，请重试、按 ${commandKey}+V 粘贴，或选择本地图片。`); }
      if (signal.aborted) return null;
      return clipboardImageBlob(value);
    }, '剪贴板图片');
  };

  return <section className="tool-panel" style={stackStyle} tabIndex={0} aria-label={t('二维码图片识别，可按 {key}+V 粘贴图片', { key: commandKey })} onPaste={pasteImage}>
    <div className="toolbar" style={rowStyle}>
      <strong>{t('二维码识别')}</strong><span className="badge">{t('本地离线 · 单码识别 · 支持反色')}</span>
    </div>
    <p className="hint" style={{ margin: 0 }}>{t('支持 PNG / JPEG / WebP，单张不超过 20 MiB，解码尺寸不超过 1600 万像素（宽 × 高 ≤ 16,000,000）。每次仅识别一个二维码，多码图片请分别裁剪。')}</p>
    <div className="split-grid">
      <div className="pane desktop-pane" style={stackStyle}>
        <div className="pane-header"><strong>{t('读取二维码图片')}</strong></div>
        <div className="toolbar" style={rowStyle}>
          <input ref={fileRef} hidden type="file" aria-label={t('选择待识别的本地二维码图片')} accept="image/png,image/jpeg,image/webp,.png,.jpg,.jpeg,.webp" onChange={selectFile} />
          <button type="button" className="btn primary" onClick={() => fileRef.current?.click()}><ImagePlus size={16} />{t('选择本地图片')}</button>
          <button type="button" className="btn" onClick={readClipboard}><Clipboard size={16} />{t('读取剪贴板图片')}</button>
          <button type="button" className="btn subtle" disabled={!state.busy} onClick={() => sessionRef.current?.stop()}><Square size={15} />{t('停止识别')}</button>
        </div>
        <div className="hint">{t('点击此区域或将焦点移入后按 {key}+V 粘贴图片；选择新图会停止上一次识别。不会自动读取剪贴板。', { key: commandKey })}</div>
        {state.preview ? <figure style={{ margin: 0, minWidth: 0 }}>
          <img src={state.preview} alt={t('待识别二维码图片的有界预览')} style={{ display: 'block', width: '100%', maxWidth: 512, maxHeight: 280, objectFit: 'contain', margin: 'auto' }} />
          <figcaption className="hint" style={{ marginTop: 8, overflowWrap: 'anywhere' }}>{sourceLabel.current ? t(sourceLabel.current) : state.imageName}</figcaption>
        </figure> : <div className="hint" style={{ minHeight: 140, display: 'grid', placeItems: 'center' }}>{t('图片预览将在这里显示')}</div>}
        <div className="status-line" role="status" aria-live="polite">{message(state.status)}</div>
      </div>
      <Output value={state.text} notify={typeof notify === 'function' ? notify : () => {}} title={t('识别结果（仅文本）')} name="二维码识别结果.txt">
        <textarea className="textarea code" aria-label={t('二维码识别文本结果')} readOnly spellCheck={false} rows={10} value={state.text} placeholder={t('识别出的文本将在这里显示')} style={{ minHeight: 220, resize: 'vertical' }} />
      </Output>
    </div>
    {state.error && <div className="error-box" role="alert">{message(state.error)}</div>}
    <div className="hint">{t('识别内容仅作为文本显示，可手动复制或导出；不会自动打开链接或执行内容。识别失败时请使用清晰、完整且留有边缘空白的二维码图片。')}</div>
  </section>;
}
