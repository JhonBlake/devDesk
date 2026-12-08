import React, { useState } from 'react';
import { Field, Select, Area, Text, Output, ErrorMessage, useRun } from './DevTools';
import { useI18n } from '../i18n.jsx';

export default function TextBatchTool({ notify }) {
  const { t, message } = useI18n();
  const [options, setOptions] = useState({
    mode: 'dedupe', text: 'alpha\nbeta\nalpha\n中文', trim: false, removeEmpty: false,
    ignoreCase: false, sortType: 'lexical', direction: 'asc', inputSeparator: '\\n', outputSeparator: ', ',
    decodeEscapes: true, quote: 'none', prefix: '', suffix: '', caseStyle: 'camel',
  });
  const op = useRun();
  const update = (key, value) => { op.clear(); setOptions(previous => ({ ...previous, [key]: value })); };
  return <div className="tool-panel">
    <div className="notice"><span>{t('文本批处理仅在本地生成文本，不执行内容。普通模式按 CRLF / LF / CR 分行并输出 LF；分隔符模式使用 literal 字面匹配，不使用正则。')}</span></div>
    <section className="pane padded" aria-label={t('文本批处理设置')}>
      <Field label="批处理模式"><Select aria-label="文本批处理模式" value={options.mode} onChange={v => update('mode', v)} options={[
        ['dedupe', '稳定去重'], ['sort', '逐行排序'], ['clean', '空白清理'], ['separator', '字面分隔符转换'], ['quote', '逐行前后缀 / 引号'], ['case', '标识符命名转换'],
      ]} /></Field>
      <div className="toolbar">
        {[['trim', '去首尾空白'], ['removeEmpty', '去空项（含纯空白）']].map(([key, label]) => <label className="check" key={key}>
          <input type="checkbox" aria-label={t('文本批处理{label}', { label: t(label) })} checked={options[key]} onChange={e => update(key, e.target.checked)} />{t(label)}
        </label>)}
        {options.mode === 'dedupe' && <label className="check"><input type="checkbox" aria-label={t('文本去重忽略大小写')} checked={options.ignoreCase} onChange={e => update('ignoreCase', e.target.checked)} />{t('忽略大小写（保留首次原文）')}</label>}
      </div>
      {options.mode === 'sort' && <>
        <div className="form-grid">
          <Field label="排序类型"><Select aria-label="文本排序类型" value={options.sortType} onChange={v => update('sortType', v)} options={[
            ['lexical', '字典 · UTF-16 码元顺序'], ['number', '严格数字 · 精确十进制比较'],
          ]} /></Field>
          <Field label="排序方向"><Select aria-label="文本排序方向" value={options.direction} onChange={v => update('direction', v)} options={[
            ['asc', '升序'], ['desc', '降序'],
          ]} /></Field>
        </div>
        <p className="hint">{t('字典排序区分大小写，不按拼音；数字排序保留原文，超出 JS 安全整数范围也不会丢精度，允许正负号、小数及最多六位指数；拒绝空项、NaN、Infinity、十六进制或表达式。相等值保持原顺序。')}</p>
      </>}
      {options.mode === 'separator' && <>
        <div className="form-grid">
          <Field label="输入分隔符 · literal"><Text aria-label="文本输入分隔符" value={options.inputSeparator} onChange={v => update('inputSeparator', v)} placeholder="不能为空" /></Field>
          <Field label="输出分隔符 · literal"><Text aria-label="文本输出分隔符" value={options.outputSeparator} onChange={v => update('outputSeparator', v)} placeholder="允许为空（直接连接）" /></Field>
        </div>
        <label className="check"><input type="checkbox" aria-label={t('文本分隔符转义解码')} checked={options.decodeEscapes} onChange={e => update('decodeEscapes', e.target.checked)} />{t('仅解码分隔符中的 {escapes}', { escapes: '\\n、\\r、\\t、\\\\' })}</label>
        <p className="hint">{t('正文中的反斜杠和转义序列不变；例如 .* 是两个字面字符。CRLF 须填 {crlf}，不会自动当作 {lf}。trim / 去空作用于拆分后的项，而不是原文行。', { crlf: '\\r\\n', lf: '\\n' })}</p>
      </>}
      {options.mode === 'quote' && <>
        <div className="form-grid three">
          <Field label="引号策略"><Select aria-label="文本逐行引号策略" value={options.quote} onChange={v => update('quote', v)} options={[
            ['none', 'none · 不包引号'], ['single', 'single · JS 单引号转义'], ['double', 'double · JSON 字符串'],
          ]} /></Field>
          <Field label="逐行前缀 · literal"><Text aria-label="文本逐行前缀" value={options.prefix} onChange={v => update('prefix', v)} /></Field>
          <Field label="逐行后缀 · literal"><Text aria-label="文本逐行后缀" value={options.suffix} onChange={v => update('suffix', v)} /></Field>
        </div>
        <p className="hint">{t('前后缀放在引号外且不解码；单引号使用 JS 字符串转义，双引号使用 JSON.stringify。不是 SQL 或 shell 转义；需要 SQL 列表请使用 SQL 工具。')}</p>
      </>}
      {options.mode === 'case' && <>
        <Field label="标识符风格"><Select aria-label="文本标识符命名风格" value={options.caseStyle} onChange={v => update('caseStyle', v)} options={[
          ['camel', 'camelCase'], ['snake', 'snake_case'], ['kebab', 'kebab-case'],
        ]} /></Field>
        <p className="hint">{t('仅处理整行标识符：Unicode 字母开头，字母 / 组合标记 / 数字，可用单个 _ 或 - 分词。句子、路径、空格、首尾或连续分隔符会报错而不是静默改写。XMLParser → xmlParser / xml_parser；缩写转小写，数字归前词。Unicode 不音译、不归一化、不猜中文词界。')}</p>
      </>}
      {options.mode === 'dedupe' && <p className="hint">{t('稳定保留首次出现的内容；忽略大小写使用 Unicode toLowerCase，不做语言相关折叠或 Unicode 归一化。')}</p>}
      {options.mode === 'clean' && <p className="hint">{t('只进行上方勾选的 trim / 去空项；未勾选时保留空白内容，仅将行分隔统一为 LF。')}</p>}
    </section>
    <div className="split-grid">
      <section className="pane padded" aria-label={t('文本批处理输入区')}>
        <Field label="原始文本"><Area aria-label="文本批处理输入" value={options.text} onChange={v => update('text', v)} rows={16} /></Field>
        <div className="toolbar">
          <button data-run className="btn primary" aria-label={t('运行文本批处理')} disabled={op.busy} onClick={() => op.run('textBatch', options)}>{t(op.busy ? '处理中…' : '处理文本')}</button>
          <button className="btn subtle" aria-label={t('清空文本批处理输入')} onClick={() => update('text', '')}>{t('清空输入')}</button>
        </div>
      </section>
      <Output notify={notify} value={op.result?.output} title="文本批处理结果" name="text-batch-result.txt">
        <Area aria-label="文本批处理输出" value={op.result?.output ?? ''} readOnly rows={16} placeholder="结果将在这里显示" />
      </Output>
    </div>
    <ErrorMessage error={op.error} />
    {op.result && <p className="hint" role="status">{t('原文 {originalLines} 行 → 结果 {resultLines} 行 · 处理项 {originalItems} → {resultItems} · 去空 {removedEmpty} 项 · 去重 {duplicatesRemoved} 项', op.result)}</p>}
    {op.result?.warnings?.map((warning, index) => <div className="warning-box" key={index}>{message(warning)}</div>)}
    <p className="hint">{t('输入限 1 MiB / 100,000 行或项，输出限 4 MiB；分隔符与前后缀各限 1,024 字节。空文本计 0 行，末尾换行额外计 1 个空行；输出行数按实际结果统计。')}</p>
  </div>;
}
