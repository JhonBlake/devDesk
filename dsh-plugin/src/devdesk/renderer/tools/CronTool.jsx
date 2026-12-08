import React, { useState } from 'react';
import { Field, Select, Area, Text, useRun, ErrorMessage, Output } from './DevTools';
import { useI18n } from '../i18n.jsx';

// Presets only assemble text here. Parsing and next-run calculations use the worker action.
export function CronTool({ notify }) {
  const { t, message } = useI18n();
  const [dialect, setDialect] = useState('linux');
  const [timezone, setTimezone] = useState('local');
  const [expression, setExpression] = useState('*/5 * * * *');
  const [start, setStart] = useState('');
  const [count, setCount] = useState('10');
  const [preset, setPreset] = useState('minutes');
  const [interval, setInterval] = useState('5');
  const [clock, setClock] = useState('09:00');
  const [weekday, setWeekday] = useState('MON');
  const [presetError, setPresetError] = useState('');
  const op = useRun();
  const change = (setter, value) => { op.clear(); setPresetError(''); setter(value); };
  const generate = () => {
    op.clear(); setPresetError('');
    let minute, hour;
    if (preset === 'minutes') {
      if (!/^\d{1,2}$/.test(interval) || Number(interval) < 1 || Number(interval) > 59) {
        setPresetError('分钟间隔必须是 1–59 的整数。'); return;
      }
      minute = `*/${Number(interval)}`; hour = '*';
    } else {
      if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(clock)) {
        setPresetError('请输入有效的 HH:mm 时间，例如 09:30。'); return;
      }
      const [h, m] = clock.split(':');
      minute = String(Number(m)); hour = String(Number(h));
    }
    const weekly = preset === 'weekly';
    const dom = dialect === 'quartz' && weekly ? '?' : '*';
    const dow = weekly ? weekday : dialect === 'quartz' ? '?' : '*';
    setExpression(`${dialect === 'linux' ? '' : '0 '}${minute} ${hour} ${dom} * ${dow}`);
  };
  const run = () => {
    setPresetError('');
    op.run('cron', { expression, dialect, timezone, count: Number(count), ...(start.trim() ? { start: start.trim() } : {}) });
  };
  const layout = dialect === 'linux' ? '分 时 日 月 周（5 字段）' : dialect === 'spring' ? '秒 分 时 日 月 周（6 字段）' : '秒 分 时 日 月 周 [年]（6 / 7 字段）';
  return <div className="tool-panel">
    <section className="pane padded" aria-label={t('Cron 预设生成器')}>
      <h3>{t('常用预设')}</h3>
      <p className="hint">{t('仅生成以下固定预设，不解析任意自然语言。生成后可手动编辑表达式；切换方言不会自动改写已有表达式。')}</p>
      <div className="form-grid three">
        <Field label="Cron 方言"><Select aria-label="Cron 方言" value={dialect} onChange={v => change(setDialect, v)} options={[["linux", "Linux · 5 字段"], ["spring", "Spring · 6 字段"], ["quartz", "Quartz · 6 / 7 字段"]]} /></Field>
        <Field label="预设类型"><Select aria-label="预设类型" value={preset} onChange={v => change(setPreset, v)} options={[["minutes", "每 N 分钟"], ["daily", "每天 HH:mm"], ["weekly", "每周指定星期 HH:mm"]]} /></Field>
        {preset === 'minutes'
          ? <Field label="分钟间隔 · 1–59" hint="每小时从第 0 分钟重新计步，不保证跨小时等间隔。"><Text aria-label="分钟间隔" type="number" min="1" max="59" step="1" value={interval} onChange={v => change(setInterval, v)} /></Field>
          : <Field label="执行时间 · HH:mm"><Text aria-label="预设执行时间" type="time" step="60" value={clock} onChange={v => change(setClock, v)} /></Field>}
        {preset === 'weekly' && <Field label="星期"><Select aria-label="预设星期" value={weekday} onChange={v => change(setWeekday, v)} options={[["MON", "星期一"], ["TUE", "星期二"], ["WED", "星期三"], ["THU", "星期四"], ["FRI", "星期五"], ["SAT", "星期六"], ["SUN", "星期日"]]} /></Field>}
      </div>
      <div className="toolbar"><button type="button" className="btn" aria-label={t('按当前方言生成表达式')} onClick={generate}>{t('生成并填入表达式')}</button><span className="hint">{t('会覆盖下方手工输入，不会自动运行。')}</span></div>
      <ErrorMessage error={presetError} />
    </section>
    <section className="pane padded" aria-label={t('Cron 表达式与计算参数')}>
      <Field label={t('Cron 表达式 · {layout}', { layout: t(layout) })} hint="支持 *、数值、列表、升序范围、/ 步长、英文月份和星期。"><Area aria-label="Cron 表达式" value={expression} onChange={v => change(setExpression, v)} rows={2} maxLength={1024} /></Field>
      <div className="form-grid three">
        <Field label="计算时区"><Select aria-label="计算时区" value={timezone} onChange={v => change(setTimezone, v)} options={[["local", "系统本地时区（后台进程）"], ["utc", "UTC"]]} /></Field>
        <Field label="起始时间 · ISO" hint="留空使用后台当前时间；结果严格晚于起点。必须带秒和 Z / ±HH:mm。"><Text aria-label="起始 ISO 时间" value={start} onChange={v => change(setStart, v)} maxLength={40} placeholder="2026-01-01T00:00:00Z" /></Field>
        <Field label="运行时间数量 · 1–100"><Text aria-label="运行时间数量" type="number" min="1" max="100" step="1" value={count} onChange={v => change(setCount, v)} /></Field>
      </div>
      <div className="toolbar"><button type="button" data-run className="btn primary" aria-label={t('解释并计算下次运行时间')} disabled={op.busy || !expression.trim()} onClick={run}>{t(op.busy ? '计算中…' : '解释并计算运行时间')}</button></div>
    </section>
    <ErrorMessage error={op.error} />
    <div className="notice"><span>{t(dialect === 'linux' ? 'Linux：周日为 0 / 7；日与周同时限制时取 OR；以 * 开头（含 */n）的字段采用 Vixie/Cronie 星号规则。' : dialect === 'spring' ? 'Spring：周日为 0 / 7；日与周取 AND；? 仅用于日 / 周。本工具明确拒绝 Spring 的 L / W / # 特殊扩展。' : 'Quartz：周日为 1，周六为 7；日与周必须恰好一方为 ?。支持日 L / LW / nW，周 day#n / dayL / 单独 L；其他特殊组合会报错。')} {t('最多搜索未来 12 年且不超过 2199 年。不创建或执行定时任务。')}</span></div>
    {op.result && <section className="pane padded" aria-label={t('Cron 中文字段解释')}>
      <h3>{t('字段解释 · {zone}', { zone: op.result.zoneName === '系统本地时区' ? t('系统本地时区') : op.result.zoneName })}</h3>
      <div className="form-grid">{op.result.fields.map(field => <div key={field.key}><strong>{message(field.label)} · <code>{field.expression}</code></strong><p className="hint">{message(field.description)}</p></div>)}</div>
      <p role="status">{message(op.result.message)}</p>
      {op.result.warnings.map((warning, i) => <p className="warning-box" key={i}>{message(warning)}</p>)}
    </section>}
    <Output notify={notify} value={op.result?.output} title="运行时间与解释 · 可复制" name="cron-result.txt">
      <Area aria-label="Cron 运行时间与解释结果" value={op.result?.output || ''} readOnly rows={18} placeholder="计算后显示带时区的时间、ISO 时间、中文字段解释与警告" />
    </Output>
  </div>;
}

export default CronTool;
