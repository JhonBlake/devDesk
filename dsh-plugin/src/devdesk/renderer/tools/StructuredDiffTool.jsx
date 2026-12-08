import React, { useEffect, useMemo, useState } from 'react';
import { Field, Select, Area, Text, Output, useRun, ErrorMessage } from './DevTools';
import { useI18n } from '../i18n.jsx';

const FORMATS = [['json', 'JSON'], ['yaml', 'YAML 1.2'], ['properties', 'Java Properties']];
const KINDS = [['all', '全部变化'], ['added', '新增'], ['removed', '删除'], ['changed', '修改']];
const LABELS = { added: '新增', removed: '删除', changed: '修改' };
const TYPES = { object: '对象', array: '数组', string: '字符串', number: '数字', boolean: '布尔值', null: '空值 null' };
const PAGE_SIZE = 100;
const INPUT_BYTES = 5 * 1024 * 1024;
const noop = () => {};

function ValuePreview({ label, value }) {
  const { t } = useI18n();
  // The worker appends this marker only when truncated; never translate the value itself.
  const marker = '…[预览截断]';
  const hasMarker = value.truncated && value.text.endsWith(marker);
  return <div className="stack">
    <span className="hint">{t(label)} · {TYPES[value.type] ? t(TYPES[value.type]) : value.type}{value.truncated ? t(' · 预览已截断') : ''}</span>
    <pre>{hasMarker ? value.text.slice(0, -marker.length) : value.text}{hasMarker && t('…[预览截断]')}</pre>
  </div>;
}

export default function StructuredDiffTool({ notify = noop }) {
  const { t, message } = useI18n();
  const [left, setLeft] = useState(''), [right, setRight] = useState('');
  const [leftFormat, setLeftFormat] = useState('json'), [rightFormat, setRightFormat] = useState('json');
  const [kind, setKind] = useState('all'), [query, setQuery] = useState(''), [page, setPage] = useState(0);
  const [inputError, setInputError] = useState('');
  const op = useRun();
  // useRun.clear invalidates in-flight generations as well as visible results.
  useEffect(() => () => op.clear(), []);
  const changeInput = (setter, value) => {
    op.clear(); setInputError(''); setPage(0); setter(value);
  };
  const compare = () => {
    op.clear(); setInputError(''); setPage(0);
    if ([left, right].some(text => text.length > INPUT_BYTES || new Blob([text]).size > INPUT_BYTES)) {
      setInputError('每侧原始文本不能超过 5 MiB（UTF-8）。');
      return;
    }
    op.run('structuralDiff', { left, right, leftFormat, rightFormat });
  };
  const result = op.result;
  const filtered = useMemo(() => (result?.changes || []).filter(change =>
    (kind === 'all' || change.kind === kind) && change.path.includes(query)), [result, kind, query]);
  const pages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const currentPage = Math.min(page, pages - 1);
  const visible = filtered.slice(currentPage * PAGE_SIZE, (currentPage + 1) * PAGE_SIZE);

  return <div className="tool-panel">
    <div className="notice"><span>{t('离线、仅内存处理，不自动保存输入。对象忽略键序；数组按索引比较，不检测移动。每侧最多 5 MiB。')}</span></div>
    <div className="split-grid">
      <section className="pane padded" aria-label={t('左侧原始输入')}>
        <Field label="左侧格式"><Select aria-label="左侧格式" value={leftFormat} onChange={v => changeInput(setLeftFormat, v)} options={FORMATS} /></Field>
        <Field label="左侧原始文本"><Area language={leftFormat} aria-label="左侧原始文本" value={left} onChange={v => changeInput(setLeft, v)} rows={13} placeholder="粘贴原始 JSON / YAML / Properties" /></Field>
      </section>
      <section className="pane padded" aria-label={t('右侧原始输入')}>
        <Field label="右侧格式"><Select aria-label="右侧格式" value={rightFormat} onChange={v => changeInput(setRightFormat, v)} options={FORMATS} /></Field>
        <Field label="右侧原始文本"><Area language={rightFormat} aria-label="右侧原始文本" value={right} onChange={v => changeInput(setRight, v)} rows={13} placeholder="粘贴待对比 JSON / YAML / Properties" /></Field>
      </section>
    </div>
    <div className="toolbar">
      <button type="button" data-run className="btn primary" aria-label={t('比较结构化内容')} disabled={op.busy} onClick={compare}>{t(op.busy ? '对比中…' : '比较结构化内容')}</button>
      <span className="hint">{t('Properties 值始终是字符串：a=1 与 JSON 数字 1 不等；点是键的一部分。')}</span>
    </div>
    <p className="hint">{t('路径使用 JSON Pointer：~ 转义为 ~0，/ 转义为 ~1；空路径表示根。数字保留精度并按数值比较。YAML 仅接受字符串键，不执行 << 合并。')}</p>
    <ErrorMessage error={inputError || op.error} />
    {result && <>
      <div className="stat-grid" role="status" aria-label={t('差异统计')}>
        <div className="stat-card"><span>{t(result.counts.complete ? '全部差异' : '已保留差异（非完整统计）')}</span><strong>{result.counts.total}{result.counts.complete ? '' : '+'}</strong></div>
        {KINDS.slice(1).map(([value, label]) => <div className="stat-card" key={value}><span>{t(label)}</span><strong>{result.counts[value]}</strong></div>)}
      </div>
      {result.warnings.map((warning, index) => <div className="warning-box" role="note" key={index}>{message(warning)}</div>)}
      <div className="form-grid">
        <Field label="变化类型"><Select aria-label="筛选变化类型" value={kind} onChange={v => { setKind(v); setPage(0); }} options={KINDS} /></Field>
        <Field label="按 JSON Pointer 路径过滤" hint="区分大小写，按字面子串匹配；过滤不影响导出。"><Text aria-label="按路径过滤" value={query} onChange={v => { setQuery(v); setPage(0); }} placeholder="例如 /server/port 或 /a~1b" /></Field>
      </div>
    </>}
    <Output notify={notify} value={result?.output} title="结构化差异 · 导出所有已保留变化" name="structural-diff.txt">
      <div className="match-list" aria-label={t('结构化变化列表')} aria-busy={op.busy}>
        {!result ? <div className="empty-state">{t('输入两侧文本，点击对比')}</div> : !result.counts.total ?
          <div className="success-box" role="status">{t('无差异：两侧结构和值一致。')}</div> : !filtered.length ?
            <div className="empty-state" role="status">{t('没有符合当前过滤条件的变化。')}</div> : <>
              {visible.map((change, index) => {
                const path = JSON.stringify(change.path);
                return <article className="match-item" key={`${currentPage}-${index}`} aria-label={t('{kind}变化', { kind: t(LABELS[change.kind]) })}>
                  <div className="match-meta"><span className={`badge ${change.kind === 'added' ? 'green' : change.kind === 'removed' ? 'red' : ''}`}>{t(LABELS[change.kind])}</span><code>{path.length > 512 ? path.slice(0, 512) : path}{change.path === '' && t('（根）')}{path.length > 512 && t('…[路径预览截断；完整路径见导出]')}</code></div>
                  {change.before && change.after && change.before.type !== change.after.type && <div className="warning-box">{t('类型变化：{before} → {after}', { before: t(TYPES[change.before.type]), after: t(TYPES[change.after.type]) })}</div>}
                  <div className="split-grid">
                    {change.before && <ValuePreview label="之前" value={change.before} />}
                    {change.after && <ValuePreview label="之后" value={change.after} />}
                  </div>
                </article>;
              })}
              <nav className="toolbar" aria-label={t('差异分页')}>
                <button type="button" className="btn" aria-label={t('上一页差异')} disabled={currentPage === 0} onClick={() => setPage(currentPage - 1)}>{t('上一页')}</button>
                <span className="hint" role="status">{t('第 {page} / {pages} 页 · 筛选后 {count} 条 · 每页最多 {pageSize} 条', { page: currentPage + 1, pages, count: filtered.length, pageSize: PAGE_SIZE })}</span>
                <button type="button" className="btn" aria-label={t('下一页差异')} disabled={currentPage + 1 >= pages} onClick={() => setPage(currentPage + 1)}>{t('下一页')}</button>
              </nav>
            </>}
      </div>
    </Output>
  </div>;
}
