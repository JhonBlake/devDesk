import React, { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { tokenize } from '../syntax.cjs';
import { useI18n } from '../i18n.jsx';

const NAMES = { text: '文本', json: 'JSON', yaml: 'YAML', properties: 'Properties', sql: 'SQL', 'sql-mysql': 'MySQL', 'sql-postgresql': 'PostgreSQL', http: 'HTTP', shell: 'cURL' };

// Keep the native textarea as the only editable/selectable surface. The mirror is
// decorative text (never HTML); input, undo, paste, selection and IME remain native.
export default function CodeArea({ language, value = '', className = 'textarea code', onScroll, onCompositionStart, onCompositionEnd, ...props }) {
  const { t, locale } = useI18n();
  const input = useRef(null), viewport = useRef(null), mirror = useRef(null);
  const [enabled, setEnabled] = useState(true), [composing, setComposing] = useState(false);
  const tokens = useMemo(() => {
    if (!enabled || composing) return null;
    // Textareas display CRLF/CR as LF. Normalize only the decorative copy, never
    // the source value that the caller uses for copying, saving or computation.
    const source = String(value);
    return tokenize(source.length <= 100000 ? source.replace(/\r\n?/g, '\n') : source, language);
  }, [value, language, enabled, composing]);
  const highlighted = enabled && !composing && tokens !== null;
  const syncScroll = () => {
    if (mirror.current && input.current) {
      mirror.current.style.transform = `translate(${-input.current.scrollLeft}px, ${-input.current.scrollTop}px)`;
    }
  };
  const syncGeometry = () => {
    const editor = input.current, clip = viewport.current, pre = mirror.current;
    if (!editor || !clip || !pre) return;
    const style = getComputedStyle(editor);
    // clientWidth excludes the native scrollbar; using the outer width would
    // wrap the mirror at different columns, especially after resizing a pane.
    Object.assign(clip.style, { top: `${editor.offsetTop + editor.clientTop}px`, left: `${editor.offsetLeft + editor.clientLeft}px`, width: `${editor.clientWidth}px`, height: `${editor.clientHeight}px` });
    for (const key of ['fontFamily', 'fontSize', 'fontWeight', 'fontStyle', 'lineHeight', 'letterSpacing', 'wordSpacing', 'tabSize', 'paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft', 'textAlign', 'textIndent']) pre.style[key] = style[key];
    pre.style.width = `${editor.clientWidth}px`;
    pre.style.whiteSpace = editor.wrap === 'off' ? 'pre' : 'pre-wrap';
    pre.style.overflowWrap = editor.wrap === 'off' ? 'normal' : 'break-word';
    syncScroll();
  };
  useLayoutEffect(() => {
    const observer = new ResizeObserver(syncGeometry);
    observer.observe(input.current);
    syncGeometry();
    return () => observer.disconnect();
  }, []);
  useLayoutEffect(syncGeometry, [value, language, highlighted, className, props.style, props.wrap, locale]);

  return <div className="code-editor" data-language={language} data-highlighted={highlighted ? 'true' : 'false'}>
    <div className="code-input-shell">
      <div ref={viewport} className="syntax-viewport" aria-hidden="true">
        <pre ref={mirror} className="syntax-mirror">{highlighted && tokens.map((token, index) => token.type === 'plain' ? token.text : <span className={`syntax-${token.type}`} key={index}>{token.text}</span>)}{highlighted && '\n'}</pre>
      </div>
      <textarea {...props} ref={input} className={className} value={value} spellCheck={false} autoCapitalize="off" autoCorrect="off"
        onScroll={event => { syncScroll(); onScroll?.(event); }}
        onCompositionStart={event => { setComposing(true); onCompositionStart?.(event); }}
        onCompositionEnd={event => { setComposing(false); onCompositionEnd?.(event); }} />
    </div>
    <div className="syntax-caption">
      <span>{t(NAMES[language] || '代码')} · {t(composing ? '正在输入' : !enabled || language === 'text' ? '纯文本' : tokens === null ? '较大文本 · 暂停高亮以保持流畅' : '语法高亮')}</span>
      <button type="button" aria-pressed={enabled} onMouseDown={event => event.preventDefault()} onClick={event => { event.preventDefault(); setEnabled(previous => !previous); }}>{t(enabled ? '关闭高亮' : '开启高亮')}</button>
    </div>
  </div>;
}
