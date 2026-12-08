import React, { useState } from 'react';
import { Field, Select, Area, Output, ErrorMessage, useRun } from './DevTools';
import { useI18n } from '../i18n.jsx';

export default function SqlTool({ notify }) {
  const { t, message } = useI18n();
  const [options, setOptions] = useState({
    mode: 'format', dialect: 'mysql', text: 'SELECT id, name FROM users WHERE active = TRUE ORDER BY id;',
    parameters: '[]', valueType: 'string', outputStyle: 'in', trim: true, removeEmpty: true, dedupe: false,
  });
  const op = useRun();
  const update = (key, value) => { op.clear(); setOptions(previous => ({ ...previous, [key]: value })); };
  const isIn = options.mode === 'in';
  return <div className="tool-panel">
    <div className="notice"><span>{t('离线 SQL 文本工具：不连接数据库、不执行 SQL。格式化仅基于词法换行缩进，不是语法校验或 AST 美化；原始注释、引号内容及参数保留。')}</span></div>
    <section className="pane padded" aria-label={t('SQL 工具设置')}>
      <div className="form-grid">
        <Field label="处理模式"><Select aria-label="SQL 处理模式" value={options.mode} onChange={v => update('mode', v)} options={[
          ['format', '格式化 · 保守换行'], ['minify', '压缩 · 保留注释与必要换行'], ['in', '按行生成 IN 列表'], ['parameters', '参数还原 · 仅调试文本'],
        ]} /></Field>
        <Field label="SQL 方言"><Select aria-label="SQL 方言" value={options.dialect} onChange={v => update('dialect', v)} options={[
          ['mysql', 'MySQL · 默认反斜杠转义'], ['postgresql', 'PostgreSQL · 标准字符串'],
        ]} /></Field>
      </div>
      <p className="hint">{t('本版仅支持 MySQL / PostgreSQL，不支持 SQLite / SQL Server。MySQL 不支持 NO_BACKSLASH_ESCAPES、ANSI_QUOTES 或客户端 DELIMITER；PostgreSQL 假设 standard_conforming_strings=on，支持 E 字符串、dollar-quote 与嵌套注释。')}</p>
      {isIn && <>
        <div className="form-grid">
          <Field label="IN 值类型"><Select aria-label="SQL IN 值类型" value={options.valueType} onChange={v => update('valueType', v)} options={[
            ['string', '字符串 · 单引号转义'], ['number', '数字 · 严格十进制验证'],
          ]} /></Field>
          <Field label="IN 输出样式"><Select aria-label="SQL IN 输出样式" value={options.outputStyle} onChange={v => update('outputStyle', v)} options={[
            ['in', 'IN(...)'], ['list', '仅逗号列表'],
          ]} /></Field>
        </div>
        <div className="toolbar">
          {[['trim', '去首尾空白'], ['removeEmpty', '去空行（含纯空白）'], ['dedupe', '稳定去重（精确文本）']].map(([key, label]) => <label className="check" key={key}>
            <input type="checkbox" aria-label={t('SQL IN {label}', { label: t(label) })} checked={options[key]} onChange={e => update(key, e.target.checked)} />{t(label)}
          </label>)}
        </div>
        <p className="hint">{t('一行一个值，CRLF / LF / CR 均可。空输入拒绝生成 IN()。数字允许正负号、小数、科学计数，保留原数字文本而不转为 JS Number；拒绝表达式和十六进制。')}</p>
      </>}
      {options.mode === 'parameters' && <Field label="参数 · JSON 数组" hint={options.dialect === 'mysql'
        ? '仅识别引号/注释之外的 ?；数量须完全匹配。拒绝 ?? 与可执行注释；不支持标识符替换。'
        : '仅识别引号/注释之外的 $1、$2；须连续覆盖数组，可重复引用。遇到 ? 运算符保守拒绝。'}>
        <Area language="json" aria-label="SQL 参数 JSON 数组" rows={4} value={options.parameters} onChange={v => update('parameters', v)} placeholder={'[42, "O\'Reilly", true, null]'} />
      </Field>}
    </section>
    <div className="split-grid">
      <section className="pane padded" aria-label={t('SQL 输入区')}>
        <Field label={isIn ? 'IN 原始值 · 每行一项' : 'SQL 原文'}>
          <Area language={isIn ? 'text' : `sql-${options.dialect}`} aria-label="SQL 输入文本" value={options.text} onChange={v => update('text', v)} rows={16} placeholder={isIn ? '第一项\n第二项' : '输入 SQL，只进行文本处理'} />
        </Field>
        <div className="toolbar">
          <button data-run className="btn primary" aria-label={t('运行 SQL 文本处理')} disabled={op.busy} onClick={() => op.run('sql', options)}>{t(op.busy ? '处理中…' : options.mode === 'parameters' ? '生成调试文本' : '处理 SQL 文本')}</button>
          <button className="btn subtle" aria-label={t('清空 SQL 输入')} onClick={() => update('text', '')}>{t('清空输入')}</button>
        </div>
      </section>
      <Output notify={notify} value={op.result?.output} title="SQL 输出 · 请人工复核" name="sql-result.txt">
        <Area language={`sql-${options.dialect}`} aria-label="SQL 输出文本" value={op.result?.output ?? ''} readOnly rows={16} placeholder="结果将在这里显示" />
      </Output>
    </div>
    <ErrorMessage error={op.error} />
    {op.result && <p className="hint" role="status">{t('原文 {originalLines} 行 → 结果 {resultLines} 行', op.result)}
      {op.result.itemCount !== undefined && t(' · {count} 个值', { count: op.result.itemCount })}
      {op.result.tokenCount !== undefined && t(' · {count} 个 token', { count: op.result.tokenCount })}
      {op.result.replacements !== undefined && t(' · 替换 {count} 处', { count: op.result.replacements })}
    </p>}
    {op.result?.warnings?.map((warning, index) => <div className="warning-box" key={index}>{message(warning)}</div>)}
    <p className="hint">{t('输入与参数 JSON 各限 1 MiB，最多 100,000 个词法 token / IN 行，输出限 4 MiB。参数仅支持 null、布尔值、有限数字、字符串；整数须在 JS 安全范围内，小数受 JS Number 精度限制。还原值加括号保护词法边界，仅供调试，不能替代实际参数绑定。')}</p>
  </div>;
}
