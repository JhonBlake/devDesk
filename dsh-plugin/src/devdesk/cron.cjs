'use strict';

// No I/O or dependencies. Invoke cron(payload) in the existing main-process worker.
// Supplying start makes the result reproducible; an omitted start uses the current instant.
const DAY = 86400000;
const HOUR = 3600000;
const MAX_OFFSET = 26 * HOUR;
const MIN_YEAR = 1970;
const MAX_YEAR = 2199;
const SEARCH_YEARS = 12;
const MONTHS = 'JAN FEB MAR APR MAY JUN JUL AUG SEP OCT NOV DEC'.split(' ');
const WEEKDAYS = 'SUN MON TUE WED THU FRI SAT'.split(' ');
const WEEK_ZH = ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六'];
const pad = n => String(n).padStart(2, '0');
const fail = message => { throw new Error(message); };
const daysInMonth = (year, month) => new Date(Date.UTC(year, month, 0)).getUTCDate();
const weekday = (year, month, day) => new Date(Date.UTC(year, month - 1, day)).getUTCDay();

function parseStart(value) {
  if (value === undefined) return Date.now();
  if (typeof value !== 'string' || value.length > 40) fail('起始时间必须是带 Z 或时区偏移的 ISO 日期时间字符串。');
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,3}))?(Z|[+-]\d{2}:\d{2})$/.exec(value);
  if (!m) fail('起始时间格式无效，请使用 ISO 格式，例如 2026-01-01T00:00:00Z；必须包含秒和时区。');
  const [, y, mo, d, h, mi, s, , zone] = m;
  if (+mo < 1 || +mo > 12 || +d < 1 || +d > daysInMonth(+y, +mo) || +h > 23 || +mi > 59 || +s > 59) fail('起始时间包含不存在的日期或时间。');
  if (zone !== 'Z' && (+zone.slice(1, 3) > 14 || +zone.slice(4) > 59 || (+zone.slice(1, 3) === 14 && +zone.slice(4) !== 0))) fail('起始时间的时区偏移必须在 ±14:00 以内。');
  const time = Date.parse(value);
  if (!Number.isFinite(time)) fail('起始时间无效。');
  return time;
}

function numberToken(token, spec) {
  const names = spec.key === 'month' ? MONTHS : spec.key === 'dow' ? WEEKDAYS : [];
  const named = names.indexOf(token);
  const n = named >= 0 ? named + (spec.key === 'month' || spec.quartz ? 1 : 0) : /^\d{1,4}$/.test(token) ? Number(token) : NaN;
  if (!Number.isInteger(n) || n < spec.min || n > spec.max) fail(`${spec.label}字段「${token}」无效，允许 ${spec.min}–${spec.max}${names.length ? ' 或英文三字母名称' : ''}；不支持的 L/W/# 组合、宏、环绕范围会被拒绝。`);
  return n;
}

function parseField(raw, spec, dialect) {
  const base = { ...spec, expression: raw, star: raw.startsWith('*'), unspecified: raw === '?' };
  if (raw === '?') {
    if (dialect === 'linux' || !['dom', 'dow'].includes(spec.key)) fail('「?」仅允许在 Spring / Quartz 的日或星期字段单独使用。');
    return { ...base, any: true, description: '不指定（不限制此字段）' };
  }
  if (raw.includes('?')) fail('「?」必须单独占据日或星期字段，不能用于列表、范围或步长。');
  if (dialect === 'spring' && ['dom', 'dow'].includes(spec.key) && /[LW#]/.test(raw.replace(/SUN|MON|TUE|WED|THU|FRI|SAT/g, ''))) fail('本工具不支持 Spring 的 L、W、# 特殊语义，请使用普通日/星期字段；不要直接套用 Quartz 规则。');
  if (dialect === 'quartz' && spec.key === 'dom') {
    if (raw === 'L') return { ...base, special: 'last', description: '每月最后一天（L）' };
    if (raw === 'LW') return { ...base, special: 'lastWeekday', description: '每月最后一个周一至周五（LW；不考虑法定节假日）' };
    const m = /^(\d{1,2})W$/.exec(raw);
    if (m) {
      const day = numberToken(m[1], spec);
      return { ...base, special: 'nearestWeekday', day, description: `当月 ${day} 日最近的周一至周五（不跨月；该日期不存在则跳过；不考虑法定节假日）` };
    }
  }
  if (dialect === 'quartz' && spec.key === 'dow') {
    if (raw === 'L') return { ...base, values: [6], description: '每周星期六（Quartz 星期字段单独 L 等同 7）' };
    const m = /^(\d{1,2}|[A-Z]{3})(?:#([1-5])|(L))$/.exec(raw);
    if (m) {
      const day = numberToken(m[1], spec) - 1;
      return { ...base, special: m[3] ? 'lastDow' : 'nthDow', day, nth: m[2] ? +m[2] : undefined, description: m[3] ? `每月最后一个${WEEK_ZH[day]}` : `每月第 ${m[2]} 个${WEEK_ZH[day]}（不存在则跳过）` };
    }
  }
  const pieces = raw.split(',');
  if (pieces.length > 64) fail(`${spec.label}字段列表最多允许 64 项。`);
  const set = new Set();
  for (const piece of pieces) {
    const parts = piece.split('/');
    if (parts.length > 2 || !parts[0]) fail(`${spec.label}字段语法无效；步长格式为 */n、起点/n 或 起点-终点/n。`);
    let step = 1;
    if (parts.length === 2) {
      if (!/^\d{1,4}$/.test(parts[1])) fail(`${spec.label}字段步长必须是正整数。`);
      step = +parts[1];
      if (step < 1 || step > spec.max - spec.min + 1) fail(`${spec.label}字段步长必须在 1–${spec.max - spec.min + 1} 之间。`);
    }
    let low, high;
    if (parts[0] === '*') { low = spec.min; high = spec.max; }
    else {
      const range = parts[0].split('-');
      if (range.length > 2 || range.some(v => !v)) fail(`${spec.label}字段范围无效；不支持 L-n 等扩展。`);
      low = numberToken(range[0], spec);
      high = range.length === 2 ? numberToken(range[1], spec) : parts.length === 2 ? spec.max : low;
      if (low > high) fail(`${spec.label}字段范围必须从小到大，不支持跨边界环绕范围。`);
    }
    for (let n = low; n <= high; n += step) set.add(spec.key === 'dow' ? (spec.quartz ? n - 1 : n % 7) : n);
  }
  const values = [...set].sort((a, b) => a - b);
  const display = spec.key === 'dow' ? values.map(n => WEEK_ZH[n]).join('、') : values.join('、');
  return { ...base, values, description: raw === '*' ? `任意${spec.label}${spec.key === 'dow' ? '（星期日到星期六）' : ''}` : `允许：${display}${raw.includes('/') ? '；步长在本字段范围内重新计数，不是固定经过时长' : ''}` };
}

function dayMatches(field, year, month, day) {
  if (field.any) return true;
  const last = daysInMonth(year, month);
  const dow = weekday(year, month, day);
  switch (field.special) {
    case 'last': return day === last;
    case 'lastWeekday': {
      const w = weekday(year, month, last);
      return day === last - (w === 6 ? 1 : w === 0 ? 2 : 0);
    }
    case 'nearestWeekday': {
      if (field.day > last) return false;
      const w = weekday(year, month, field.day);
      const target = field.day + (w === 6 ? (field.day === 1 ? 2 : -1) : w === 0 ? (field.day === last ? -2 : 1) : 0);
      return day === target;
    }
    case 'lastDow': return dow === field.day && day + 7 > last;
    case 'nthDow': return dow === field.day && Math.floor((day - 1) / 7) + 1 === field.nth;
    default: return field.values.includes(field.key === 'dom' ? day : dow);
  }
}

// Binary-search field values: no second-by-second or minute-by-minute timeline scan.
function lowerBound(values, n) {
  let lo = 0, hi = values.length;
  while (lo < hi) { const mid = (lo + hi) >>> 1; if (values[mid] < n) lo = mid + 1; else hi = mid; }
  return lo;
}
function nextSecond(minimum, hours, minutes, seconds) {
  const min = Math.max(0, Math.ceil(minimum));
  if (min >= 86400) return null;
  const h0 = Math.floor(min / 3600), m0 = Math.floor(min % 3600 / 60), s0 = min % 60;
  for (let h = lowerBound(hours, h0); h < hours.length; h++) {
    const hour = hours[h];
    for (let m = lowerBound(minutes, hour === h0 ? m0 : 0); m < minutes.length; m++) {
      const minute = minutes[m];
      const s = lowerBound(seconds, hour === h0 && minute === m0 ? s0 : 0);
      if (s < seconds.length) return hour * 3600 + minute * 60 + seconds[s];
    }
  }
  return null;
}

// Difference between wall-clock and UTC milliseconds. Unlike getTimezoneOffset(),
// this preserves historical second-resolution offsets (e.g. Monrovia before 1972).
function localOffset(time) {
  const d = new Date(time);
  return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate(), d.getHours(), d.getMinutes(), d.getSeconds(), d.getMilliseconds()) - time;
}
function localSegments(wallDay) {
  const from = wallDay - MAX_OFFSET, until = wallDay + DAY + MAX_OFFSET;
  const segments = [];
  let start = from, cursor = from, offset = localOffset(from);
  // Modern system timezone data (1970 onward): probe each hour, locate a change
  // by bisection. No host Date setter is used to normalize nonexistent wall times.
  while (cursor < until) {
    const end = Math.min(cursor + HOUR, until);
    const newOffset = localOffset(end);
    if (newOffset !== offset) {
      let lo = cursor, hi = end;
      while (hi - lo > 1) {
        const mid = Math.floor((lo + hi) / 2);
        if (localOffset(mid) === offset) lo = mid; else hi = mid;
      }
      segments.push({ start, end: hi, offset });
      start = hi;
      offset = newOffset;
    }
    cursor = end;
  }
  segments.push({ start, end: until, offset });
  return segments;
}

function nextTimes(fields, dialect, timezone, start, until, count) {
  const f = Object.fromEntries(fields.map(field => [field.key, field]));
  const startDay = new Date(start - (timezone === 'local' ? MAX_OFFSET : 0));
  const endDay = new Date(until + (timezone === 'local' ? MAX_OFFSET : 0));
  let times = [];
  // Enumerate only allowed years/months, then at most 31 calendar dates per month.
  for (const year of f.year.values) {
    if (year < startDay.getUTCFullYear() || year > endDay.getUTCFullYear()) continue;
    for (const month of f.month.values) {
      const last = daysInMonth(year, month);
      for (let day = 1; day <= last; day++) {
        const wallDay = Date.UTC(year, month - 1, day);
        const earliest = wallDay - (timezone === 'local' ? MAX_OFFSET : 0);
        const latest = wallDay + DAY + (timezone === 'local' ? MAX_OFFSET : 0);
        if (latest <= start) continue;
        if (earliest > until || (times.length === count && earliest > times[count - 1])) return times;
        const dom = dayMatches(f.dom, year, month, day), dow = dayMatches(f.dow, year, month, day);
        const matches = dialect === 'linux' && !f.dom.star && !f.dow.star ? dom || dow : dom && dow;
        if (!matches) continue;
        const segments = timezone === 'utc' ? [{ start: wallDay, end: wallDay + DAY, offset: 0 }] : localSegments(wallDay);
        const daily = [];
        for (const segment of segments) {
          const low = Math.max(start + 1, segment.start, wallDay - segment.offset);
          const high = Math.min(until + 1, segment.end, wallDay + DAY - segment.offset);
          let minimum = (low + segment.offset - wallDay) / 1000;
          while (daily.length < count && low < high) {
            const second = nextSecond(minimum, f.hour.values, f.minute.values, f.second.values);
            if (second === null) break;
            const time = wallDay + second * 1000 - segment.offset;
            if (time >= high) break;
            daily.push(time);
            minimum = second + 1;
          }
          if (daily.length === count) break;
        }
        // Sorting across adjacent wall dates also handles midnight rollbacks.
        if (daily.length) times = [...new Set([...times, ...daily])].sort((a, b) => a - b).slice(0, count);
      }
    }
  }
  return times;
}

function formatTime(time, timezone) {
  const d = new Date(time);
  const get = part => d[`${timezone === 'utc' ? 'getUTC' : 'get'}${part}`]();
  const offset = timezone === 'utc' ? 0 : localOffset(time) / 1000;
  const abs = Math.abs(offset);
  const suffix = offset === 0 ? 'Z' : `${offset < 0 ? '-' : '+'}${pad(Math.floor(abs / 3600))}:${pad(Math.floor(abs % 3600 / 60))}${abs % 60 ? `:${pad(abs % 60)}` : ''}`;
  return { iso: d.toISOString(), timestamp: time, time: `${get('FullYear')}-${pad(get('Month') + 1)}-${pad(get('Date'))} ${pad(get('Hours'))}:${pad(get('Minutes'))}:${pad(get('Seconds'))}${suffix}`, weekday: WEEK_ZH[get('Day')] };
}

function cron(p) {
  if (!p || typeof p !== 'object' || Array.isArray(p)) fail('Cron 参数必须是对象。');
  const { dialect, timezone } = p;
  if (!['linux', 'spring', 'quartz'].includes(dialect)) fail('Cron 方言只能是 linux、spring 或 quartz。');
  if (!['local', 'utc'].includes(timezone)) fail('时区只能是 local 或 utc。');
  if (typeof p.expression !== 'string' || !p.expression.trim() || p.expression.length > 1024) fail('Cron 表达式必须是非空文本，且不超过 1024 字符。');
  const count = p.count === undefined ? 10 : p.count;
  if (!Number.isInteger(count) || count < 1 || count > 100) fail('结果数量必须是 1–100 的整数。');
  const start = parseStart(p.start);
  if (start < Date.UTC(MIN_YEAR, 0, 1) || start >= Date.UTC(MAX_YEAR + 1, 0, 1)) fail(`起始时间必须在 ${MIN_YEAR}–${MAX_YEAR} 年（UTC）内。`);
  const raw = p.expression.trim().toUpperCase().split(/\s+/);
  if (dialect === 'linux' ? raw.length !== 5 : dialect === 'spring' ? raw.length !== 6 : ![6, 7].includes(raw.length)) fail(`${dialect === 'linux' ? 'Linux 要求 5 字段：分 时 日 月 周' : dialect === 'spring' ? 'Spring 要求 6 字段：秒 分 时 日 月 周' : 'Quartz 要求 6 或 7 字段：秒 分 时 日 月 周 [年]'}；不接受命令或宏。`);
  if (raw.some(v => v.length > 256)) fail('单个 Cron 字段不能超过 256 字符。');
  const normalized = raw.join(' ');
  const suppliedYear = raw.length === 7;
  if (dialect === 'linux') raw.unshift('0');
  if (raw.length === 6) raw.push('*');
  const specs = [
    ['second', '秒', 0, 59], ['minute', '分钟', 0, 59], ['hour', '小时', 0, 23],
    ['dom', '日', 1, 31], ['month', '月', 1, 12], ['dow', '星期', dialect === 'quartz' ? 1 : 0, 7], ['year', '年', MIN_YEAR, MAX_YEAR]
  ];
  const fields = specs.map(([key, label, min, max], i) => parseField(raw[i], { key, label, min, max, quartz: dialect === 'quartz' }, dialect));
  if (dialect === 'quartz' && Number(fields[3].unspecified) + Number(fields[5].unspecified) !== 1) fail('Quartz 的日与星期字段必须恰好有一方为「?」，另一方不能为「?」。');
  const d = new Date(start);
  const until = Math.min(Date.UTC(d.getUTCFullYear() + SEARCH_YEARS, d.getUTCMonth(), d.getUTCDate(), d.getUTCHours(), d.getUTCMinutes(), d.getUTCSeconds(), d.getUTCMilliseconds()), Date.UTC(MAX_YEAR + 1, 0, 1) - 1);
  const warnings = [
    dialect === 'linux' ? 'Linux：星期 0/7 均为星期日。日与星期均非星号开头时取 OR；任一以 * 开头（含 */n）时取 AND（Vixie/Cronie 规则）。秒固定为 0。' : dialect === 'spring' ? 'Spring：星期 0/7 均为星期日；日与星期取 AND。? 等同不限制。本工具不支持 Spring 的 L、W、# 特殊语义。' : 'Quartz：星期 1=星期日、7=星期六；日与星期恰好一方为 ?。年份支持 1970–2199。特殊语法仅支持日 L、LW、nW，周 day#n、dayL、单独 L；不支持特殊项列表或 L-n 等扩展。',
    '步长只在所属字段内循环，不表示固定经过的时间间隔。仅解析表达式，不创建或执行定时任务。',
    timezone === 'local' ? '本地时区取运行进程的系统时区及其时区数据库：夏令时跳过不存在的墙上时间；回拨重复时间按实际时间先后分别列出（不同调度器可能只触发一次）。' : 'UTC 路径不受系统本地时区及夏令时影响。',
    `最多搜索未来 ${SEARCH_YEARS} 年，且不超过 ${MAX_YEAR} 年，截止 ${new Date(until).toISOString()}；无结果不代表此后永不触发。`
  ];
  const next = nextTimes(fields, dialect, timezone, start, until, count).map(t => formatTime(t, timezone));
  const complete = next.length === count;
  const message = complete ? `已找到 ${next.length} 条严格晚于起始时间的运行时间。` : next.length ? `搜索窗口内仅找到 ${next.length}/${count} 条运行时间；已到搜索上限。` : '搜索窗口内没有匹配的运行时间：可能是不存在的日期、已过期的年份或超出搜索上限。';
  if (!complete) warnings.push(message);
  const explained = fields.filter(f => (f.key !== 'second' || dialect !== 'linux') && (f.key !== 'year' || suppliedYear)).map(({ key, label, expression, description }) => ({ key, label, expression, description }));
  const zoneName = timezone === 'utc' ? 'UTC' : Intl.DateTimeFormat().resolvedOptions().timeZone || '系统本地时区';
  const output = [
    `Cron：${normalized}`, `方言：${dialect}；时区：${zoneName}`, `起始时间（不包含）：${new Date(start).toISOString()}`,
    '', '字段解释：', ...explained.map(f => `${f.label} [${f.expression}]：${f.description}`), '', message,
    ...next.map((item, i) => `${i + 1}. ${item.time} ${item.weekday} | ISO：${item.iso}`), '', '说明与警告：', ...warnings.map(w => `- ${w}`)
  ].join('\n');
  return { expression: normalized, dialect, timezone, zoneName, start: new Date(start).toISOString(), count, fields: explained, warnings, next, complete, message, search: { until: new Date(until).toISOString(), maxYears: SEARCH_YEARS }, output };
}

module.exports = { cron };
