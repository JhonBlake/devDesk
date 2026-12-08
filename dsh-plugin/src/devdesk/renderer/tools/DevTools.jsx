import React, { useEffect, useRef, useState } from 'react';
import { isMac } from '../platform.js';
import { useI18n } from '../i18n.jsx';
import CodeArea from '../components/CodeArea.jsx';
import { Copy, ArrowRightLeft, Play, RefreshCw, Download, KeyRound, ShieldCheck, Clock3, Plus, Trash2 } from 'lucide-react';

export function Field({ label, children, hint, title, 'aria-label': ariaLabel }) {
  const { t } = useI18n();
  return <label className="field" title={t(title)} aria-label={t(ariaLabel)}><span className="field-label">{t(label)}</span>{children}{hint && <small className="hint">{t(hint)}</small>}</label>;
}
export function Select({ value, onChange, options, ...rest }) {
  const { t } = useI18n();
  return <select className="input" value={value} onChange={e => onChange(e.target.value)} {...rest} title={t(rest.title)} aria-label={t(rest['aria-label'])}>{options.map(o => <option key={Array.isArray(o) ? o[0] : o} value={Array.isArray(o) ? o[0] : o}>{t(Array.isArray(o) ? o[1] : o)}</option>)}</select>;
}
export function Text({ value, onChange, ...props }) {
  const { t } = useI18n();
  return <input className="input" value={value} onChange={e => onChange(e.target.value)} {...props} placeholder={t(props.placeholder)} title={t(props.title)} aria-label={t(props['aria-label'])} />;
}
export function Area({ value, onChange, language, ...props }) {
  const { t } = useI18n();
  const Editor = language ? CodeArea : 'textarea';
  return <Editor className="textarea code" value={value} onChange={onChange ? e => onChange(e.target.value) : undefined} spellCheck={false} {...(language ? { language } : {})} {...props} placeholder={t(props.placeholder)} title={t(props.title)} aria-label={t(props['aria-label'])} />;
}
export function useRun() {
  const [result, setResult] = useState(null), [error, setError] = useState(''), [busy, setBusy] = useState(false);
  const generation = useRef(0);
  const run = async (action, payload) => {
    const request = ++generation.current;
    setBusy(true); setError(''); setResult(null);
    try { const r = await window.devdesk.run(action, payload); if (generation.current === request) { setResult(r); return r; } }
    catch (e) { if (generation.current === request) setError(e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '')); }
    finally { if (generation.current === request) setBusy(false); }
  };
  return { result, setResult, error, busy, run, clear: () => { generation.current++; setBusy(false); setResult(null); setError(''); } };
}
function RunButton({ busy, children = '开始转换', onClick, title, 'aria-label': ariaLabel }) {
  const { t } = useI18n();
  return <button data-run className="btn primary" disabled={busy} onClick={onClick} title={t(title)} aria-label={t(ariaLabel)}>{busy ? <RefreshCw size={16} className="spin" /> : <Play size={15} />}{busy ? t('处理中…') : t(children)}</button>;
}
export function ErrorMessage({ error }) {
  const { message } = useI18n();
  return error ? <div className="error-box" role="alert">{message(error)}</div> : null;
}
export function Output({ value, notify, title = '处理结果', name = 'result.txt', extra, children, language }) {
  const { t } = useI18n();
  const v = value == null ? '' : typeof value === 'string' ? value : JSON.stringify(value, null, 2);
  return <section className="pane output-pane"><div className="pane-header"><span>{t(title)}</span><div className="toolbar compact">{extra}<button className="btn subtle small" disabled={!v} onClick={() => window.devdesk.copy(v).then(() => notify('已复制到剪贴板')).catch(e => notify(e.message))}><Copy size={14} />{t('复制')}</button><button title={t('导出文件')} aria-label={t('导出结果')} className="btn icon-btn subtle" disabled={!v} onClick={() => window.devdesk.saveFile({ suggestedName: name, text: v }).catch(e => notify(e.message))}><Download size={15} /></button></div></div>{children || <Area value={v} language={language} aria-label={t(title)} readOnly placeholder={t('结果将在这里显示')} />}</section>;
}
const pretty = value => JSON.stringify(value, null, 2);

export function JwtTool({ notify }) {
  const { t, message } = useI18n();
  const [mode, setMode] = useState('decode'), [algorithm, setAlgorithm] = useState('HS256'), [token, setToken] = useState(''), [key, setKey] = useState('');
  const [payload, setPayload] = useState(pretty({ sub: '1234567890', name: 'DevDesk', iat: Math.floor(Date.now() / 1000) }));
  const [header, setHeader] = useState('{\n  "typ": "JWT"\n}');
  const op = useRun();
  return <div className="tool-panel jwt-tool"><div className="toolbar"><div className="segmented">{[['decode', '解析'], ['verify', '验签'], ['sign', '生成']].map(([v, l]) => <button className={mode === v ? 'selected' : ''} key={v} onClick={() => { setMode(v); op.clear(); }}>{t(l)}</button>)}</div><span className="hint">{t('仅在内存中处理，不保存 Token 或密钥')}</span></div>
    <div className="split-grid"><div className="pane padded"><Field label={mode === 'sign' ? 'Payload · JSON' : 'JWT Token'}><Area aria-label={mode === 'sign' ? 'Payload · JSON' : 'JWT Token'} language={mode === 'sign' ? 'json' : undefined} value={mode === 'sign' ? payload : token} onChange={mode === 'sign' ? setPayload : setToken} className="textarea code jwt-main-input" rows={18} placeholder="粘贴 eyJ… 格式的 JWT" /></Field>{mode === 'sign' && <Field label="自定义 Header · JSON"><Area aria-label="自定义 Header · JSON" language="json" value={header} onChange={setHeader} rows={3} /></Field>}{mode !== 'decode' && <><Field label="签名算法"><Select value={algorithm} onChange={setAlgorithm} options={['HS256', 'HS384', 'HS512', 'RS256', 'ES256']} /></Field><Field label={algorithm.startsWith('HS') ? '共享密钥 · UTF-8' : mode === 'sign' ? '私钥 · PEM' : '公钥 · PEM'}><Area value={key} onChange={setKey} rows={4} placeholder={algorithm.startsWith('HS') ? '输入你的密钥' : '-----BEGIN … KEY-----'} /></Field></>}<RunButton busy={op.busy} onClick={() => op.run('jwt', { mode, algorithm, token: token.trim(), payload, header, key })}>{mode === 'sign' ? '生成 JWT' : mode === 'verify' ? '验证签名与有效期' : '解析 JWT'}</RunButton></div>
    <Output language={mode === 'sign' ? undefined : 'json'} notify={notify} title={mode === 'sign' ? '生成的 Token' : '解码内容'} value={op.result?.output ?? (op.result ? pretty(op.result) : '')} name={mode === 'sign' ? 'token.txt' : 'jwt.json'} /></div><ErrorMessage error={op.error} />
    {op.result && mode === 'verify' && <div className={op.result.valid ? 'success-box' : 'error-box'}>{t(op.result.valid ? '签名与有效期校验通过：{message}' : '校验未通过：{message}', { message: message(op.result.message) })}</div>}
    <div className="notice"><ShieldCheck size={17} /><span>{t('解析不等于验签。JWT 内容只是 Base64URL 编码，不是加密；不要在载荷中存放密码等秘密。验签时会检查 exp / nbf（如有）。')}</span></div></div>;
}

export function TimeTool({ notify }) {
  const { t } = useI18n();
  const [mode, setMode] = useState('timestamp'), [value, setValue] = useState(String(Date.now())), [unit, setUnit] = useState('milliseconds'), [timezone, setTimezone] = useState('local');
  const op = useRun();
  return <div className="tool-panel"><div className="stat-grid"><div className="stat-card"><span>{t('当前 Unix 秒')}</span><strong>{Math.floor(Date.now() / 1000)}</strong><small>{t('自 1970-01-01 UTC 起')}</small></div><div className="stat-card"><span>{t('标准日期格式')}</span><strong className="small-mono">yyyy-MM-dd HH:mm:ss</strong><small>{t('明确区分本地时区与 UTC')}</small></div></div><section className="pane padded"><div className="form-grid three"><Field label="转换类型"><Select value={mode} onChange={v => { setMode(v); op.clear(); if (v === 'date') setValue(localDateTime()); else if (v === 'timestamp') setValue(String(Date.now())); else setValue('3600000'); }} options={[["timestamp", "时间戳 → 日期时间"], ["date", "日期时间 → 时间戳"], ["duration", "时长 → 秒 / 分 / 小时 / 天"]]} /></Field><Field label="时间单位"><Select value={unit} onChange={setUnit} options={mode === 'duration' ? [['milliseconds', '毫秒 ms'], ['seconds', '秒 s']] : [['milliseconds', '毫秒 ms'], ['seconds', '秒 s'], ['auto', '自动识别（仅时间戳）']]} /></Field><Field label="时区"><Select value={timezone} onChange={setTimezone} options={[["local", t('系统本地 · {timezone}', { timezone: Intl.DateTimeFormat().resolvedOptions().timeZone })], ["utc", "UTC"]]} /></Field></div><Field label={mode === 'date' ? '日期时间（yyyy-MM-dd HH:mm:ss）' : mode === 'duration' ? '时长数值' : '时间戳'}><Text value={value} onChange={setValue} /></Field><div className="toolbar"><RunButton busy={op.busy} onClick={() => op.run('time', { mode, value, unit, timezone })} /><button className="btn" onClick={() => setValue(mode === 'date' ? localDateTime(timezone === 'utc') : String(unit === 'seconds' ? Math.floor(Date.now() / 1000) : Date.now()))}><Clock3 size={16} />{t('填入当前时间')}</button></div></section><ErrorMessage error={op.error} /><Output notify={notify} value={op.result?.output ?? (op.result ? pretty(op.result) : '')} /></div>;
}
function localDateTime(utc = false) { const d = new Date(); const g = s => d[`${utc ? 'getUTC' : 'get'}${s}`](); const p = n => String(n).padStart(2, '0'); return `${g('FullYear')}-${p(g('Month') + 1)}-${p(g('Date'))} ${p(g('Hours'))}:${p(g('Minutes'))}:${p(g('Seconds'))}`; }

export function PasswordTool({ notify }) {
  const { t } = useI18n();
  const [opts, setOpts] = useState({ length: 20, count: 5, upper: true, lower: true, digits: true, symbols: true, excludeSimilar: true });
  const op = useRun(); const update = (k, v) => setOpts(o => ({ ...o, [k]: v }));
  return <div className="tool-panel"><div className="split-grid"><section className="pane padded"><h3>{t('生成规则')}</h3><div className="form-grid"><Field label="密码长度 · 4–256"><Text type="number" min="4" max="256" value={opts.length} onChange={v => update('length', Number(v))} /></Field><Field label="生成数量 · 1–100"><Text type="number" min="1" max="100" value={opts.count} onChange={v => update('count', Number(v))} /></Field></div><input aria-label={t('密码长度滑块')} className="range" type="range" min="4" max="80" value={Math.min(80, opts.length)} onChange={e => update('length', Number(e.target.value))} /><div className="option-list">{[['upper', '大写字母', 'A–Z'], ['lower', '小写字母', 'a–z'], ['digits', '数字字符', '0–9'], ['symbols', '特殊符号', '! @ # $ …'], ['excludeSimilar', '排除易混淆字符', '0 O o 1 I l |']].map(([k, l, tip]) => <label className="check option-row" key={k}><input type="checkbox" checked={opts[k]} onChange={e => update(k, e.target.checked)} /><span>{t(l)}</span><small>{tip}</small></label>)}</div><RunButton busy={op.busy} onClick={() => op.run('password', opts)}>生成随机密码</RunButton></section><Output notify={notify} title="生成结果 · 一行一条" value={op.result?.output} name="passwords.txt" /></div><ErrorMessage error={op.error} /><div className="notice"><KeyRound size={17} /><span>{t('使用系统密码学安全随机源，确保包含所选字符类型。密码不自动落盘；复制后请注意剪贴板历史。随机密码和加密摘要是不同概念。')}</span></div></div>;
}

export function CryptoTool({ notify }) {
  const { t } = useI18n();
  const [type, setType] = useState('hash'), [mode, setMode] = useState('encrypt'), [algorithm, setAlgorithm] = useState('sha256');
  const [input, setInput] = useState(''), [key, setKey] = useState(''), [iv, setIv] = useState(''), [tag, setTag] = useState(''), [encoding, setEncoding] = useState('hex'), [keyEncoding, setKeyEncoding] = useState('utf8'), [bits, setBits] = useState('2048');
  const op = useRun();
  const changeType = nextType => { setType(nextType); setAlgorithm(nextType === 'hash' ? 'sha256' : nextType === 'cipher' ? 'aes-256-gcm' : 'rsa'); setEncoding(nextType === 'hash' ? 'hex' : 'base64'); op.clear(); };
  const randomHex = size => { const array = crypto.getRandomValues(new Uint8Array(size)); return [...array].map(v => v.toString(16).padStart(2, '0')).join(''); };
  const generateParams = () => { setKeyEncoding('hex'); setKey(randomHex(algorithm.startsWith('aes-256') ? 32 : 16)); setIv(randomHex(algorithm.endsWith('gcm') ? 12 : 16)); };
  const run = () => op.run(type === 'hash' ? 'hash' : type === 'cipher' ? 'cipher' : 'rsa', type === 'hash' ? { text: input, algorithm, encoding: encoding === 'hex' ? 'hex' : 'base64' } : type === 'cipher' ? { mode, algorithm, text: input, key, iv, tag, keyEncoding, inputEncoding: encoding, outputEncoding: encoding } : { mode, text: input, key });
  return <div className="tool-panel"><div className="toolbar"><div className="segmented">{[['hash', 'MD5 / SHA 摘要'], ['cipher', 'AES / SM4'], ['rsa', 'RSA']].map(([v, l]) => <button key={v} className={type === v ? 'selected' : ''} onClick={() => changeType(v)}>{t(l)}</button>)}</div>{type !== 'hash' && <Select value={mode} onChange={setMode} options={[["encrypt", "加密"], ["decrypt", "解密"]]} />}</div><div className="split-grid"><section className="pane padded"><div className="form-grid"><Field label="算法">{type === 'rsa' ? <div className="input static">RSA-OAEP · SHA-256</div> : <Select value={algorithm} onChange={setAlgorithm} options={type === 'hash' ? [['md5', 'MD5（仅兼容旧系统）'], ['sha1', 'SHA-1（仅兼容旧系统）'], ['sha256', 'SHA-256'], ['sha512', 'SHA-512']] : ['aes-256-gcm', 'aes-256-cbc', 'aes-128-cbc', 'sm4-cbc']} />}</Field><Field label={type === 'hash' ? '摘要编码' : '密文编码'}><Select value={type === 'rsa' ? 'base64' : encoding} onChange={setEncoding} disabled={type === 'rsa'} options={['base64', 'hex']} /></Field></div><Field label={mode === 'decrypt' && type !== 'hash' ? '密文' : '原始文本 · UTF-8'}><Area value={input} onChange={setInput} rows={7} placeholder="输入需要处理的文本" /></Field>{type !== 'hash' && <><Field label={type === 'rsa' ? mode === 'encrypt' ? 'RSA 公钥 · PEM' : 'RSA 私钥 · PEM' : '密钥 KEY'}><Area value={key} onChange={setKey} rows={type === 'rsa' ? 5 : 2} /></Field>{type === 'cipher' && <><div className="form-grid"><Field label="KEY / IV 输入编码"><Select value={keyEncoding} onChange={setKeyEncoding} options={['utf8', 'hex', 'base64']} /></Field><Field label={algorithm.endsWith('gcm') ? 'IV · 12 字节' : 'IV · 16 字节'}><Text value={iv} onChange={setIv} /></Field></div>{algorithm.endsWith('gcm') && mode === 'decrypt' && <Field label="GCM 认证标签 · Base64"><Text value={tag} onChange={setTag} /></Field>}<button className="btn subtle small" onClick={generateParams}><RefreshCw size={14} />{t('生成随机 KEY / IV（Hex）')}</button></>}</>}<div className="toolbar space-top"><RunButton busy={op.busy} onClick={run}>{type === 'hash' ? '计算摘要' : mode === 'encrypt' ? '执行加密' : '执行解密'}</RunButton>{type === 'rsa' && <><Select value={bits} onChange={setBits} options={['2048', '3072', '4096']} /><button className="btn" disabled={op.busy} onClick={async () => { await op.run('rsaGenerate', { bits: Number(bits) }); }}>{t('生成密钥对')}</button></>}</div></section><div className="stack"><Output notify={notify} value={op.result?.output || (op.result?.publicKey ? `${op.result.publicKey}\n${op.result.privateKey}` : '')} title="输出结果" name={op.result?.publicKey ? 'rsa-keys.pem' : 'crypto-result.txt'} />{op.result?.tag && <Output notify={notify} title="GCM 认证标签 · 解密必需" value={op.result.tag} />}{op.result?.publicKey && <div className="toolbar"><button className="btn" onClick={() => { setKey(op.result.publicKey); setMode('encrypt'); }}>{t('填入公钥')}</button><button className="btn" onClick={() => { setKey(op.result.privateKey); setMode('decrypt'); }}>{t('填入私钥')}</button></div>}</div></div><ErrorMessage error={op.error} /><div className="notice"><ShieldCheck size={17} /><span>{t(type === 'hash' ? '摘要不可解密。MD5 / SHA-1 不适合安全校验或存储密码；新用途建议 SHA-256。Base64 在「编码转换」中。' : type === 'cipher' ? '优先使用 AES-GCM；每次加密应使用新的 IV。CBC 使用 PKCS#7 填充，不提供完整性校验。KEY 为原始字节，不会自动从口令派生；请妥善保存 KEY、IV 与 GCM 标签。' : 'RSA 使用 OAEP-SHA256；2048 位密钥最多加密 190 字节原文，大段内容应使用 AES。私钥不会自动保存。')}</span></div></div>;
}

export function CodecTool({ notify }) {
  const { t } = useI18n();
  const [type, setType] = useState('url'), [mode, setMode] = useState('encode'), [input, setInput] = useState(''); const op = useRun();
  return <div className="tool-panel"><div className="toolbar"><div className="segmented">{['url', 'base64'].map(codecType => <button key={codecType} className={codecType === type ? 'selected' : ''} onClick={() => { setType(codecType); op.clear(); }}>{codecType === 'url' ? 'URL Encode / Decode' : 'Base64 · UTF-8'}</button>)}</div><Select value={mode} onChange={setMode} options={[["encode", "编码 Encode"], ["decode", "解码 Decode"]]} /><RunButton busy={op.busy} onClick={() => op.run('codec', { mode: `${type}-${mode}`, text: input })} /><button className="btn" disabled={!op.result} onClick={() => { setInput(op.result.output); setMode(mode === 'encode' ? 'decode' : 'encode'); op.clear(); }}><ArrowRightLeft size={16} />{t('交换')}</button></div><div className="split-grid"><section className="pane"><div className="pane-header">{t('输入文本')}</div><Area value={input} onChange={setInput} rows={18} placeholder="粘贴文本，支持中文与 Unicode" /></section><Output notify={notify} value={op.result?.output} /></div><ErrorMessage error={op.error} /><p className="hint">{t(type === 'url' ? 'URL 按组件编码（encodeURIComponent），适合参数值，不会把 + 视为空格。' : 'Base64 是编码而非加密，可被直接还原。此处处理 UTF-8 文本，不用于任意二进制文件。')}</p></div>;
}

export function RequestTool({ notify }) {
  const { t, message } = useI18n();
  const [request, setRequest] = useState({ method: 'GET', url: 'https://api.example.com/users', query: 'page=1\nsize=20', headers: 'Accept: application/json', body: '', bodyPresent: false });
  const [format, setFormat] = useState('curl'), [shell, setShell] = useState(isMac ? 'bash' : 'powershell');
  const [text, setText] = useState(''), [inputFormat, setInputFormat] = useState('auto'), [inputShell, setInputShell] = useState('auto');
  const op = useRun(), importOp = useRun(), importGeneration = useRef(0);
  useEffect(() => () => { importGeneration.current++; }, []);
  const clear = () => { importGeneration.current++; importOp.clear(); op.clear(); };
  const change = (setter, value) => { clear(); setter(value); };
  const updateRequest = (field, value) => {
    clear();
    setRequest(previous => ({ ...previous, [field]: value, ...(field === 'body' ? { bodyPresent: value.length > 0 } : {}) }));
  };
  const importRequest = async () => {
    const generation = ++importGeneration.current;
    op.clear();
    const result = await importOp.run('request', { mode: 'import', text, inputFormat, inputShell });
    if (!result || generation !== importGeneration.current) return;
    const parsed = result.request;
    // Keep the original URL query intact; never populate it twice or re-encode it here.
    setRequest({ method: parsed.method, url: parsed.url, query: '', headers: parsed.headers, body: parsed.body, bodyPresent: parsed.bodyPresent });
    op.clear();
  };
  const methods = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'];
  if (!methods.includes(request.method)) methods.push(request.method);
  const detectedFormat = { curl: 'cURL', http: 'IDEA HTTP Client' }[importOp.result?.detectedFormat];
  const detectedShell = { bash: 'Bash', powershell: 'PowerShell', cmd: 'CMD' }[importOp.result?.detectedShell];
  return <div className="tool-panel">
    <div className="notice"><ShieldCheck size={17} /><span>{t('仅解析和生成请求文本，不执行命令、不发送网络请求。源文本和凭据仅在内存中处理，不自动保存。')}</span></div>
    <section className="pane padded" aria-label={t('导入请求')}>
      <h3>{t('导入 cURL / IDEA HTTP Client')}</h3>
      <Field label="待识别请求" hint="粘贴后点击「识别并填充」才会解析；成功后覆盖下方请求表单，不改变输出格式或终端。">
        <Area language={inputFormat === 'http' || (inputFormat === 'auto' && /^\s*[A-Z]+\s+\S+/.test(text.slice(0, 512))) ? 'http' : 'shell'} aria-label="待识别请求" value={text} onChange={v => change(setText, v)} rows={6} placeholder={'curl https://api.example.com/users\n\n或粘贴 IDEA HTTP Client 请求文本'} />
      </Field>
      <div className="form-grid">
        <Field label="导入格式"><Select aria-label="导入格式" value={inputFormat} onChange={v => change(setInputFormat, v)} options={[["auto", "自动识别"], ["curl", "cURL"], ["http", "HTTP Client"]]} /></Field>
        <Field label="cURL 终端"><Select aria-label="导入终端" value={inputShell} onChange={v => change(setInputShell, v)} disabled={inputFormat === 'http'} options={[["auto", "自动识别"], ["bash", "Bash"], ["powershell", "PowerShell"], ["cmd", "CMD"]]} /></Field>
      </div>
      <button className="btn primary" disabled={importOp.busy || !text.trim()} onClick={importRequest}>{importOp.busy ? <RefreshCw size={16} className="spin" /> : <ArrowRightLeft size={15} />}{t('识别并填充')}</button>
      <ErrorMessage error={importOp.error ? t('识别失败：{error}。原表单未修改。', { error: message(importOp.error) }) : ''} />
      {importOp.result && <div role="status" className="success-box">{t('已识别为 {format}{shell}，并填充表单。URL 内的 Query 保持原样，Query 参数栏已清空。', { format: detectedFormat || t('请求文本'), shell: detectedShell ? ` · ${detectedShell}` : '' })}</div>}
      {importOp.result?.warnings?.map((warning, index) => <div key={index} className="warning-box">{message(warning)}</div>)}
    </section>
    <section className="pane padded" aria-label={t('请求表单')}>
      <div className="request-address">
        <Select aria-label="请求方法" value={request.method} onChange={v => updateRequest('method', v)} disabled={importOp.busy} options={methods} />
        <Text aria-label="请求地址" value={request.url} onChange={v => updateRequest('url', v)} disabled={importOp.busy} placeholder="https://api.example.com" />
      </div>
      <div className="form-grid">
        <Field label="Query 参数 · 每行 key=value"><Area language="properties" aria-label="Query 参数" value={request.query} onChange={v => updateRequest('query', v)} disabled={importOp.busy} rows={5} placeholder={'name=张三\nactive=true'} /></Field>
        <Field label="Headers · 每行 Name: Value"><Area language="http" aria-label="请求头" value={request.headers} onChange={v => updateRequest('headers', v)} disabled={importOp.busy} rows={5} placeholder="Content-Type: application/json" /></Field>
      </div>
      <Field label="Request Body · 按原样写入" hint={request.bodyPresent && !request.body ? '已保留导入请求中的显式空请求体。' : undefined}><Area language={/^\s*[\[{]/.test(request.body.slice(0, 512)) ? 'json' : 'text'} aria-label="请求体" value={request.body} onChange={v => updateRequest('body', v)} disabled={importOp.busy} rows={5} placeholder={'{\n  "name": "DevDesk"\n}'} /></Field>
      <div className="form-grid">
        <Field label="输出格式"><Select aria-label="输出格式" value={format} onChange={v => change(setFormat, v)} disabled={importOp.busy} options={[["curl", "cURL 请求"], ["http", "IDEA HTTP Client (.http)"]]} /></Field>
        {format === 'curl' && <Field label="输出终端"><Select aria-label="输出终端" value={shell} onChange={v => change(setShell, v)} disabled={importOp.busy} options={[["powershell", "PowerShell 7.3+"], ["cmd", "Windows CMD"], ["bash", "Bash / Git Bash"]]} /></Field>}
      </div>
      <RunButton busy={op.busy || importOp.busy} onClick={() => op.run('request', { ...request, format, shell })}>生成请求</RunButton>
    </section>
    <ErrorMessage error={op.error ? t('生成失败：{error}', { error: message(op.error) }) : ''} />
    <Output language={format === 'http' ? 'http' : 'shell'} notify={notify} value={op.result?.output} title="可复制的请求" name={format === 'http' ? 'request.http' : 'request.txt'} />
    <p className="hint">{t('Windows PowerShell 5.1 的原生命令参数传递存在差异，复杂 JSON 请求体建议选用 IDEA HTTP Client 或 PowerShell 7.3+。转换不会自动设置 Content-Type，请按需添加。')}</p>
  </div>;
}

export function ConfigTool({ notify }) {
  const { t, message } = useI18n();
  const [mode, setMode] = useState('yaml-to-properties'), [input, setInput] = useState('# 应用配置\n\nserver:\n  port: 8080 # HTTP 端口\napp:\n  name: DevDesk\n  # 测试\n  enabled: true\n  tags:\n    - offline\n    - portable\n');
  const [preserveMetadata, setPreserveMetadata] = useState(false); const op = useRun();
  return <div className="tool-panel"><div className="toolbar">
    <Select aria-label="配置转换方向" value={mode} onChange={v => { setMode(v); op.clear(); }} options={[["yaml-to-properties", "YAML → Properties"], ["properties-to-yaml", "Properties → YAML"]]} />
    {mode === 'yaml-to-properties' && <label className="check"><input type="checkbox" checked={preserveMetadata} onChange={e => { setPreserveMetadata(e.target.checked); op.clear(); }} />{t('保留还原信息')}</label>}
    <RunButton busy={op.busy} onClick={() => op.run('config', { mode, text: input, preserveMetadata })} />
    <button className="btn" disabled={!op.result?.output} onClick={() => { setInput(op.result.output); setMode(mode === 'yaml-to-properties' ? 'properties-to-yaml' : 'yaml-to-properties'); op.clear(); }}><ArrowRightLeft size={16} />{t('反向转换')}</button>
    <label className="btn"><Plus size={16} />{t('打开文件')}<input hidden type="file" accept=".yaml,.yml,.properties,.txt" onChange={async e => { const f = e.target.files[0]; if (!f) return; if (f.size > 10 * 1024 * 1024) return notify('配置文件不能超过 10 MB'); op.clear(); setInput(await f.text()); setMode(f.name.endsWith('.properties') ? 'properties-to-yaml' : 'yaml-to-properties'); op.clear(); e.target.value = ''; }} /></label>
  </div><div className="split-grid"><section className="pane"><div className="pane-header">{t('{format} 源文件', { format: mode === 'yaml-to-properties' ? 'YAML' : 'Properties' })}</div><Area language={mode === 'yaml-to-properties' ? 'yaml' : 'properties'} aria-label="配置源文件" value={input} onChange={v => { setInput(v); op.clear(); }} rows={20} /></section><Output language={mode === 'yaml-to-properties' ? 'properties' : 'yaml'} notify={notify} value={op.result?.output} name={mode === 'yaml-to-properties' ? 'application.properties' : 'application.yaml'} /></div><ErrorMessage error={op.error} />{op.result?.warnings?.map((w, i) => <div key={i} className="warning-box">{message(w)}</div>)}<div className="notice"><span>{t('默认无辅助标记，保留业务注释，顶部标题注释独立成段；普通 Properties 值按字符串处理。开启「保留还原信息」可保留类型、空集合和原始注释位置。')}</span></div></div>;
}

export function RegexTool({ notify }) {
  const { t } = useI18n();
  const [pattern, setPattern] = useState('[\\w.+-]+@[\\w.-]+\\.[a-zA-Z]{2,}'), [flags, setFlags] = useState('g'), [input, setInput] = useState('联系我们：hello@example.com\n开发团队：dev@devdesk.local'); const op = useRun();
  return <div className="tool-panel"><section className="pane padded"><div className="form-grid regex-form"><Field label="正则表达式 · JavaScript"><Text value={pattern} onChange={setPattern} placeholder="不需要包裹 / /" /></Field><Field label="Flags"><Text value={flags} onChange={setFlags} placeholder="gim" /></Field></div><div className="toolbar">{[['g', '全局'], ['i', '忽略大小写'], ['m', '多行'], ['s', '点匹配换行'], ['u', 'Unicode']].map(([f, l]) => <label className="check" key={f}><input type="checkbox" checked={flags.includes(f)} onChange={e => setFlags(v => e.target.checked ? v + f : v.replaceAll(f, ''))} />{f} · {t(l)}</label>)}<RunButton busy={op.busy} onClick={() => op.run('regex', { pattern, flags, text: input })}>测试匹配</RunButton></div></section><div className="split-grid"><section className="pane"><div className="pane-header">{t('测试文本')}</div><Area value={input} onChange={setInput} rows={16} /></section><Output notify={notify} title={op.result ? t('匹配结果 · {count} 条', { count: `${op.result.total}${op.result.truncated ? '+' : ''}` }) : t('匹配结果')} value={op.result ? pretty(op.result.matches) : ''}><div className="match-list">{op.result ? op.result.matches.length ? op.result.matches.map((m, i) => <div className="match-item" key={i}><div className="match-meta"><span className="badge">#{i + 1}</span><span>{t('位置 {index} · 长度 {length}', { index: m.index, length: m.value.length })}</span></div><code>{m.value || t('（空字符串）')}</code>{m.groups?.length > 0 && <pre>{pretty(m.namedGroups ? { captures: m.groups, named: m.namedGroups } : m.groups)}</pre>}</div>) : <div className="empty-state">{t('没有找到匹配内容')}</div> : <div className="empty-state">{t('输入表达式并运行测试')}</div>}</div></Output></div><ErrorMessage error={op.error} /><p className="hint">{t('使用 JavaScript 正则语法。后台隔离执行，超过 2 秒自动终止；最多展示 2,000 条匹配。位置为从 0 开始的 UTF-16 索引。')}</p></div>;
}

export function DiffTool({ notify }) {
  const { t } = useI18n();
  const [before, setBefore] = useState('const app = {\n  name: "DevDesk",\n  version: "0.9.0"\n};'), [after, setAfter] = useState('const app = {\n  name: "DevDesk",\n  version: "1.0.0",\n  offline: true\n};'), [ignoreWhitespace, setIgnore] = useState(false); const op = useRun();
  async function load(event, setter) { const f = event.target.files[0]; if (!f) return; if (f.size > 5 * 1024 * 1024) return notify('文本比对单个文件限制 5 MB'); setter(await f.text()); event.target.value = ''; }
  return <div className="tool-panel"><div className="toolbar"><RunButton busy={op.busy} onClick={() => { if (before.length + after.length > 10 * 1024 * 1024) return notify('比对文本总大小限制 10 MB'); op.run('diff', { before, after, ignoreWhitespace }); }}>比较文本</RunButton><label className="check"><input type="checkbox" checked={ignoreWhitespace} onChange={e => setIgnore(e.target.checked)} />{t('忽略行首尾空白')}</label><button className="btn subtle" onClick={() => { setBefore(after); setAfter(before); op.clear(); }}><ArrowRightLeft size={16} />{t('交换左右')}</button></div><div className="split-grid"><section className="pane"><div className="pane-header">{t('原始文本')}<label className="btn subtle small">{t('打开文件')}<input type="file" hidden onChange={e => load(e, setBefore)} /></label></div><Area value={before} onChange={setBefore} rows={12} /></section><section className="pane"><div className="pane-header">{t('修改后文本')}<label className="btn subtle small">{t('打开文件')}<input type="file" hidden onChange={e => load(e, setAfter)} /></label></div><Area value={after} onChange={setAfter} rows={12} /></section></div><ErrorMessage error={op.error} />{op.result && <section className="pane"><div className="pane-header"><span>{t('逐行差异')}</span><div className="toolbar compact"><span className="badge green">{t('+ {count} 行', { count: op.result.added })}</span><span className="badge red">{t('− {count} 行', { count: op.result.removed })}</span></div></div><div className="diff-output code">{op.result.added === 0 && op.result.removed === 0 && <div className="success-box">{t(ignoreWhitespace ? '两段文本一致（已忽略行首尾空白）' : '两段文本一致')}</div>}{op.result.parts.map((part, i) => <pre key={i} className={part.added ? 'diff-add' : part.removed ? 'diff-remove' : 'diff-same'}><span className="diff-sign">{part.added ? '+' : part.removed ? '−' : ' '}</span>{part.value}</pre>)}</div></section>}</div>;
}
