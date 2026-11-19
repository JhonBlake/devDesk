'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { performance } = require('node:perf_hooks');
const path = require('node:path');
const { cron } = require('../src/cron.cjs');

const base = { expression: '* * * * *', dialect: 'linux', timezone: 'utc', start: '2025-01-01T00:00:00Z', count: 3 };
const run = overrides => cron({ ...base, ...overrides });
const iso = result => result.next.map(item => item.iso);
const days = result => result.next.map(item => item.iso.slice(0, 10));
const quartz = (expression, overrides = {}) => run({ dialect: 'quartz', expression, ...overrides });
const inZone = (zone, payload) => JSON.parse(execFileSync(process.execPath, ['-e', `const {cron}=require(${JSON.stringify(path.resolve(__dirname, '../src/cron.cjs'))}); process.stdout.write(JSON.stringify(cron(${JSON.stringify({ ...base, ...payload })})));`], { encoding: 'utf8', env: { ...process.env, TZ: zone }, timeout: 10000 }));

function verifyEntries(result) {
  let previous = Date.parse(result.start);
  for (const item of result.next) {
    assert.ok(item.timestamp > previous);
    assert.equal(item.iso, new Date(item.timestamp).toISOString());
    assert.match(item.weekday, /^星期[日一二三四五六]$/);
    assert.ok(result.output.includes(item.iso));
    assert.ok(result.output.includes(item.time));
    previous = item.timestamp;
  }
}

test('Linux 分钟粒度、严格晚于起点；返回可复制文本、解释和警告', () => {
  const result = run({});
  assert.deepEqual(iso(result), ['2025-01-01T00:01:00.000Z', '2025-01-01T00:02:00.000Z', '2025-01-01T00:03:00.000Z']);
  assert.equal(result.complete, true);
  assert.equal(result.fields.length, 5);
  assert.equal(result.zoneName, 'UTC');
  assert.ok(result.fields.every(f => /[\u4e00-\u9fff]/.test(f.description)));
  assert.match(result.output, /字段解释：[\s\S]*说明与警告：/);
  verifyEntries(result);
});

test('Spring 秒粒度及毫秒起点不舍入回过去', () => {
  assert.deepEqual(iso(run({ dialect: 'spring', expression: '* * * * * *', start: '2025-01-01T00:00:00.999Z' })), ['2025-01-01T00:00:01.000Z', '2025-01-01T00:00:02.000Z', '2025-01-01T00:00:03.000Z']);
  assert.equal(iso(run({ start: '2025-01-01T00:00:59.999Z' }))[0], '2025-01-01T00:01:00.000Z');
});

test('无 start 使用当前时刻；无 count 默认 10；显式 start 不修改输入且可重现', () => {
  const before = Date.now();
  const current = cron({ expression: '* * * * *', dialect: 'linux', timezone: 'utc' });
  assert.ok(Date.parse(current.start) >= before && Date.parse(current.start) <= Date.now());
  assert.equal(current.next.length, 10);
  const input = Object.freeze({ ...base });
  assert.deepEqual(cron(input), cron(input));
});

test('ISO 偏移代表绝对时间，UTC 路径不把它当作墙上时间', () => {
  assert.equal(iso(run({ start: '2025-01-01T08:00:00+08:00', count: 1 }))[0], '2025-01-01T00:01:00.000Z');
  assert.equal(iso(run({ start: '2024-12-31T19:00:00-05:00', count: 1 }))[0], '2025-01-01T00:01:00.000Z');
});

test('Linux 日周同时限制取 OR，且去重；Spring 取 AND', () => {
  assert.deepEqual(days(run({ expression: '0 0 1 * MON', start: '2025-01-30T00:00:00Z', count: 3 })), ['2025-02-01', '2025-02-03', '2025-02-10']);
  assert.deepEqual(days(run({ dialect: 'spring', expression: '0 0 0 1 * MON', count: 2 })), ['2025-09-01', '2025-12-01']);
  assert.deepEqual(days(run({ expression: '0 0 1 * MON', start: '2025-08-31T00:00:00Z', count: 2 })), ['2025-09-01', '2025-09-08']);
});

test('Linux 星号及 */n 遵循 Vixie/Cronie 日周规则，月条件仍必须满足', () => {
  assert.deepEqual(days(run({ expression: '0 0 * JAN MON', count: 2 })), ['2025-01-06', '2025-01-13']);
  assert.deepEqual(days(run({ expression: '0 0 */2 JAN MON', count: 2 })), ['2025-01-13', '2025-01-27']);
  assert.deepEqual(days(run({ expression: '0 0 1-31/2 JAN MON', count: 4 })), ['2025-01-03', '2025-01-05', '2025-01-06', '2025-01-07']);
  assert.deepEqual(days(run({ expression: '0 0 31 APR MON', count: 2 })), ['2025-04-07', '2025-04-14']);
});

test('Linux 和 Spring 中周 0/7/SUN 相同；星期枚举去重', () => {
  for (const dialect of ['linux', 'spring']) {
    const expr = day => `${dialect === 'spring' ? '0 ' : ''}0 0 * * ${day}`;
    const a = run({ dialect, expression: expr('0') });
    for (const day of ['7', 'SUN', '0,7,SUN']) assert.deepEqual(iso(run({ dialect, expression: expr(day) })), iso(a));
    assert.equal(days(a)[0], '2025-01-05');
  }
});

test('Quartz 周 1/SUN 为日，7/SAT 为六；单独 L 等同周六', () => {
  assert.equal(days(quartz('0 0 0 ? * 1'))[0], '2025-01-05');
  assert.equal(days(quartz('0 0 0 ? * 7'))[0], '2025-01-04');
  assert.deepEqual(iso(quartz('0 0 0 ? * SUN')), iso(quartz('0 0 0 ? * 1')));
  assert.deepEqual(iso(quartz('0 0 0 ? * L')), iso(quartz('0 0 0 ? * SAT')));
});

test('列表、范围、步长、数值起点步长和英文名称（大小写不敏感）', () => {
  const result = run({ dialect: 'spring', expression: '10/20 5,10-20/5 9-10 * jan,mar mon-fri', start: '2025-01-01T09:05:09Z', count: 5 });
  assert.deepEqual(iso(result), ['2025-01-01T09:05:10.000Z', '2025-01-01T09:05:30.000Z', '2025-01-01T09:05:50.000Z', '2025-01-01T09:10:10.000Z', '2025-01-01T09:10:30.000Z']);
  assert.equal(result.expression, '10/20 5,10-20/5 9-10 * JAN,MAR MON-FRI');
  assert.match(result.fields[0].description, /不是固定经过时长/);
  assert.equal(days(run({ expression: '0 0 1 JUL *' }))[0], '2025-07-01');
  assert.equal(days(run({ expression: '0 0 * * WED', count: 1 }))[0], '2025-01-08');
});

test('步长在字段边界重启，不是跨小时等间隔', () => {
  assert.deepEqual(iso(run({ expression: '*/40 * * * *', start: '2025-01-01T00:39:00Z' })), ['2025-01-01T00:40:00.000Z', '2025-01-01T01:00:00.000Z', '2025-01-01T01:40:00.000Z']);
});

test('Spring 的 ? 仅日周合法，表示不限制，允许两方均 ?', () => {
  assert.deepEqual(iso(run({ dialect: 'spring', expression: '0 0 0 ? * MON' })), iso(run({ dialect: 'spring', expression: '0 0 0 * * MON' })));
  assert.deepEqual(iso(run({ dialect: 'spring', expression: '0 0 0 ? * ?' })), iso(run({ dialect: 'spring', expression: '0 0 0 * * *' })));
});

test('Quartz 可选年份、年份列表、范围和步长', () => {
  assert.deepEqual(days(quartz('0 0 0 1 JAN ? 2026,2028-2030/2', { count: 3 })), ['2026-01-01', '2028-01-01', '2030-01-01']);
  assert.deepEqual(days(quartz('0 0 0 29 FEB ? 2024/4', { start: '2023-01-01T00:00:00Z', count: 3 })), ['2024-02-29', '2028-02-29', '2032-02-29']);
  assert.equal(quartz('0 0 0 * * ?').fields.length, 6);
  assert.equal(quartz('0 0 0 * * ? *').fields.length, 7);
});

test('闰年、世纪非闰年与八年闰日间隔', () => {
  assert.deepEqual(days(run({ expression: '0 0 29 FEB *', start: '2096-03-01T00:00:00Z', count: 2 })), ['2104-02-29', '2108-02-29']);
  assert.equal(days(quartz('0 0 0 L FEB ? 2100', { start: '2099-01-01T00:00:00Z', count: 1 }))[0], '2100-02-28');
  assert.equal(days(run({ expression: '0 0 29 FEB *', start: '2024-02-28T00:00:00Z', count: 1 }))[0], '2024-02-29');
});

test('Quartz L：实际月末，不依赖 Date 自动归一化', () => {
  assert.deepEqual(days(quartz('0 0 0 L * ?', { start: '2024-01-01T00:00:00Z', count: 4 })), ['2024-01-31', '2024-02-29', '2024-03-31', '2024-04-30']);
});

test('Quartz LW：周末月末回到当月周五，普通月末不变', () => {
  assert.deepEqual(days(quartz('0 0 0 LW * ?', { start: '2023-12-01T00:00:00Z', count: 5 })), ['2023-12-29', '2024-01-31', '2024-02-29', '2024-03-29', '2024-04-30']);
  assert.equal(days(quartz('0 0 0 LW AUG ?', { start: '2024-08-01T00:00:00Z', count: 1 }))[0], '2024-08-30');
});

for (const [expr, start, expected] of [
  ['1W', '2024-06-01', '2024-06-03'], // Saturday month start: not previous month.
  ['1W', '2024-09-01', '2024-09-02'],
  ['31W', '2024-03-01', '2024-03-29'], // Sunday month end: not next month.
  ['31W', '2024-08-01', '2024-08-30'],
  ['15W', '2024-06-01', '2024-06-14'],
  ['15W', '2024-09-01', '2024-09-16'],
  ['15W', '2024-10-01', '2024-10-15']
]) test(`Quartz ${expr} 最近工作日 ${start} → ${expected}`, () => {
  assert.equal(days(quartz(`0 0 0 ${expr} * ?`, { start: `${start}T00:00:00Z`, count: 1 }))[0], expected);
});

test('Quartz nW 不存在日期跳过，不把 31W 归一化进三月', () => {
  const result = quartz('0 0 0 31W FEB ?', { count: 1 });
  assert.deepEqual(result.next, []);
  assert.equal(result.complete, false);
  assert.match(result.fields.find(f => f.key === 'dom').description, /不存在则跳过/);
});

test('Quartz day#n：第 1/2/5 个星期，缺失的第 5 个跳过', () => {
  assert.equal(days(quartz('0 0 0 ? * SUN#1'))[0], '2025-01-05');
  assert.equal(days(quartz('0 0 0 ? * 2#2'))[0], '2025-01-13');
  assert.equal(days(quartz('0 0 0 ? * MON#5'))[0], '2025-03-31');
  assert.deepEqual(iso(quartz('0 0 0 ? * FRI#3')), iso(quartz('0 0 0 ? * 6#3')));
});

test('Quartz dayL：当月最后一个指定星期', () => {
  assert.equal(days(quartz('0 0 0 ? FEB FRIL'))[0], '2025-02-28');
  assert.equal(days(quartz('0 0 0 ? FEB 1L'))[0], '2025-02-23');
  assert.deepEqual(iso(quartz('0 0 0 ? * 7L')), iso(quartz('0 0 0 ? * SATL')));
});

test('无匹配、有限年份和部分结果明确说明，不无限搜索', () => {
  const impossible = run({ expression: '0 0 31 APR *' });
  assert.deepEqual(impossible.next, []);
  assert.equal(impossible.complete, false);
  assert.match(impossible.message, /没有匹配/);
  assert.match(impossible.output, /无结果不代表此后永不触发/);
  assert.deepEqual(quartz('0 0 0 1 JAN ? 2024').next, []);
  const partial = quartz('0 0 0 1 JAN ? 2026', { count: 10 });
  assert.equal(partial.next.length, 1);
  assert.equal(partial.complete, false);
  assert.match(partial.message, /1\/10/);
  const far = quartz('0 0 0 1 JAN ? 2199');
  assert.equal(far.next.length, 0);
  assert.equal(far.search.maxYears, 12);
  assert.equal(far.search.until, '2037-01-01T00:00:00.000Z');
});

test('截止时间与支持年份上限有界', () => {
  assert.equal(days(quartz('0 0 0 1 JAN ? 2037', { count: 1 }))[0], '2037-01-01');
  const end = run({ start: '2199-12-31T23:59:59.999Z' });
  assert.deepEqual(end.next, []);
  assert.equal(end.search.until, '2199-12-31T23:59:59.999Z');
});

for (const [label, payload] of [
  ['空对象', {}], ['空 payload', null], ['数组', []],
  ['方言', { ...base, dialect: 'unix' }], ['时区', { ...base, timezone: 'Asia/Shanghai' }],
  ['表达式类型', { ...base, expression: 1 }], ['空表达式', { ...base, expression: '   ' }],
  ['表达式总长', { ...base, expression: '*'.repeat(1025) }],
  ['单字段长', { ...base, expression: `${'0,'.repeat(130)}0 * * * *` }],
  ['列表项数', { ...base, expression: `${Array(65).fill('0').join(',')} * * * *` }],
  ...[0, 101, -1, 1.2, '10', NaN, Infinity, null].map(count => [`数量 ${count}`, { ...base, count }]),
  ...['', '2025-01-01', '2025-01-01T00:00:00', '2025-02-29T00:00:00Z', '2025-04-31T00:00:00Z', '2025-01-01T24:00:00Z', '2025-01-01T00:60:00Z', '2025-01-01T00:00:60Z', '2025-01-01T00:00:00+15:00', '2025-01-01T00:00:00+14:01', '2025-01-01T00:00:00+08:60', '1969-12-31T23:59:59Z', '2200-01-01T00:00:00Z', 0, null].map(start => [`起点 ${start}`, { ...base, start }])
]) test(`参数错误中文报错：${label}`, () => {
  assert.throws(() => cron(payload), error => /[\u4e00-\u9fff]/.test(error.message));
});

for (const [dialect, expression] of [
  ['linux', '0 0 * *'], ['linux', '0 0 0 * * *'], ['spring', '0 0 * * *'], ['spring', '0 0 0 * * * 2025'],
  ['quartz', '0 0 * * *'], ['quartz', '0 0 0 * * ? 2025 extra'], ['linux', '@daily'], ['linux', '* * * * * command'],
  ['linux', '60 * * * *'], ['linux', '* 24 * * *'], ['linux', '* * 0 * *'], ['linux', '* * 32 * *'], ['linux', '* * * 0 *'], ['linux', '* * * 13 *'], ['linux', '* * * * 8'],
  ['quartz', '0 0 0 ? * 0'], ['quartz', '0 0 0 ? * 8'], ['quartz', '0 0 0 * * ? 1969'], ['quartz', '0 0 0 * * ? 2200'],
  ['linux', '*/0 * * * *'], ['linux', '*/61 * * * *'], ['linux', '*/-1 * * * *'], ['linux', '*/1.5 * * * *'], ['linux', '*//2 * * * *'], ['linux', '/2 * * * *'],
  ['linux', '1-0 * * * *'], ['linux', '0-1-2 * * * *'], ['linux', '1, * * * *'], ['linux', '1,,2 * * * *'], ['linux', '1- * * * *'], ['linux', '* * * * FRI-MON'], ['linux', '0 0 * JANUARY *'], ['linux', '0 0 * * MONDAY'],
  ['linux', '0 0 ? * *'], ['linux', '0 0 * * ?'], ['spring', '? 0 0 * * *'], ['spring', '0 ? 0 * * *'], ['spring', '0 0 ? * * *'], ['spring', '0 0 0 * ? *'], ['quartz', '0 0 0 * * ? ?'], ['quartz', '0 0 0 ?/2 * MON'], ['quartz', '0 0 0 ?,1 * MON'],
  ['quartz', '0 0 0 * * *'], ['quartz', '0 0 0 ? * ?'], ['quartz', '0 0 0 1 * MON'],
  ['linux', '0 0 L * *'], ['spring', '0 0 0 L * *'], ['spring', '0 0 0 LW * *'], ['spring', '0 0 0 1W * *'], ['spring', '0 0 0 * * MON#2'], ['spring', '0 0 0 * * FRIL'], ['spring', '0 0 0 * * L'],
  ['quartz', 'L 0 0 * * ?'], ['quartz', '0 0 0 L-3 * ?'], ['quartz', '0 0 0 L/2 * ?'], ['quartz', '0 0 0 L,15 * ?'], ['quartz', '0 0 0 LW,1 * ?'], ['quartz', '0 0 0 15W,16 * ?'], ['quartz', '0 0 0 0W * ?'], ['quartz', '0 0 0 32W * ?'], ['quartz', '0 0 0 W * ?'], ['quartz', '0 0 0 * * MON#2'], ['quartz', '0 0 0 ? * MON#0'], ['quartz', '0 0 0 ? * MON#6'], ['quartz', '0 0 0 ? * MON#2,FRI#3'], ['quartz', '0 0 0 ? * MONL,FRIL'], ['quartz', '0 0 0 ? * 8L'], ['quartz', '0 0 0 ? * 0#1'], ['quartz', '0 0 0 ? * 1W'], ['quartz', '0 0 0 ? * LW']
]) test(`拒绝非法或不支持语法：${dialect} ${expression}`, () => {
  assert.throws(() => run({ dialect, expression }), error => /[\u4e00-\u9fff]/.test(error.message));
});

test('local 与 UTC 独立路径：UTC 不受系统时区影响，Asia/Shanghai 有 +08:00', () => {
  const local = inZone('Asia/Shanghai', { timezone: 'local', expression: '0 9 * * *', count: 1 });
  assert.equal(iso(local)[0], '2025-01-01T01:00:00.000Z');
  assert.equal(local.next[0].time, '2025-01-01 09:00:00+08:00');
  const utc = inZone('America/New_York', { timezone: 'utc', expression: '0 9 * * *', count: 1 });
  assert.equal(iso(utc)[0], '2025-01-01T09:00:00.000Z');
  verifyEntries(local);
});

test('local DST 春季跳时：不存在的 02:30 不自动挪到 03:30', () => {
  const result = inZone('America/New_York', { timezone: 'local', expression: '30 2 * * *', start: '2025-03-09T05:00:00Z', count: 2 });
  assert.deepEqual(iso(result), ['2025-03-10T06:30:00.000Z', '2025-03-11T06:30:00.000Z']);
  assert.match(result.output, /跳过不存在/);
});

test('local DST 秋季回拨：同一 01:30 两个时刻都列出且按绝对时间排序', () => {
  const result = inZone('America/New_York', { timezone: 'local', expression: '30 1 * * *', start: '2025-11-02T04:00:00Z', count: 3 });
  assert.deepEqual(iso(result), ['2025-11-02T05:30:00.000Z', '2025-11-02T06:30:00.000Z', '2025-11-03T06:30:00.000Z']);
  assert.match(result.next[0].time, /-04:00$/);
  assert.match(result.next[1].time, /-05:00$/);
  verifyEntries(result);
});

test('回拨第一轮 01:45 之后仍能找到第二轮 01:30，严格晚于起点', () => {
  const result = inZone('America/New_York', { timezone: 'local', expression: '30 1 * * *', start: '2025-11-02T05:45:00Z', count: 1 });
  assert.equal(iso(result)[0], '2025-11-02T06:30:00.000Z');
  const after = inZone('America/New_York', { timezone: 'local', expression: '30 1 * * *', start: '2025-11-02T06:30:00Z', count: 1 });
  assert.equal(iso(after)[0], '2025-11-03T06:30:00.000Z');
});

test('回拨边界密集秒表达式不遗漏、不重复、不逆序', () => {
  const result = inZone('America/New_York', { timezone: 'local', dialect: 'spring', expression: '* * * * * *', start: '2025-11-02T05:59:58.999Z', count: 3 });
  assert.deepEqual(iso(result), ['2025-11-02T05:59:59.000Z', '2025-11-02T06:00:00.000Z', '2025-11-02T06:00:01.000Z']);
  assert.match(result.next[1].time, /01:00:00-05:00/);
  verifyEntries(result);
});

test('Lord Howe 半小时回拨并非假定整小时 DST', () => {
  const result = inZone('Australia/Lord_Howe', { timezone: 'local', expression: '45 1 * * *', start: '2025-04-05T13:00:00Z', count: 2 });
  assert.deepEqual(iso(result), ['2025-04-05T14:45:00.000Z', '2025-04-05T15:15:00.000Z']);
  assert.match(result.next[0].time, /\+11:00$/);
  assert.match(result.next[1].time, /\+10:30$/);
});

test('Apia 跨日期变更：2011-12-30 整日不存在，不生成虚假日期', () => {
  const result = inZone('Pacific/Apia', { timezone: 'local', expression: '0 12 * * *', start: '2011-12-29T00:00:00Z', count: 3 });
  assert.deepEqual(result.next.map(item => item.time.slice(0, 10)), ['2011-12-29', '2011-12-31', '2012-01-01']);
  verifyEntries(result);
});

test('午夜跨日期回拨：日期倒退时仍按实际时间排序', () => {
  const result = inZone('America/St_Johns', { timezone: 'local', expression: '0,30 0,23 * * *', start: '1988-10-29T22:00:00Z', count: 7 });
  assert.deepEqual(iso(result), ['1988-10-30T00:30:00.000Z', '1988-10-30T01:00:00.000Z', '1988-10-30T01:30:00.000Z', '1988-10-30T02:30:00.000Z', '1988-10-30T03:00:00.000Z', '1988-10-30T03:30:00.000Z', '1988-10-30T04:00:00.000Z']);
  assert.equal(result.next[2].time.slice(0, 10), '1988-10-30');
  assert.equal(result.next[3].time.slice(0, 10), '1988-10-29');
  verifyEntries(result);
});

test('历史秒级本地偏移不会被 getTimezoneOffset 截断', () => {
  const result = inZone('Africa/Monrovia', { timezone: 'local', expression: '0 12 * * *', start: '1971-01-01T00:00:00Z', count: 1 });
  assert.equal(iso(result)[0], '1971-01-01T12:44:30.000Z');
  assert.match(result.next[0].time, /12:00:00-00:44:30$/);
});

test('跳时分算法与短窗口逐秒独立参考结果一致', () => {
  const start = Date.parse('2025-01-01T00:00:00Z');
  const cases = [
    ['*/17 */7 0-3 * * *', s => s % 17 === 0, m => m % 7 === 0],
    ['3,21,59 0,2,17,59 0-3 * * *', s => [3, 21, 59].includes(s), m => [0, 2, 17, 59].includes(m)],
    ['10/20 5-30/5 0-3 * * *', s => [10, 30, 50].includes(s), m => m >= 5 && m <= 30 && m % 5 === 0]
  ];
  for (const [expression, sec, min] of cases) {
    const expected = [];
    for (let t = start + 1000; t < start + 4 * 3600000 && expected.length < 40; t += 1000) {
      const d = new Date(t);
      if (sec(d.getUTCSeconds()) && min(d.getUTCMinutes())) expected.push(d.toISOString());
    }
    assert.equal(expected.length, 40, '参考窗口必须包含请求的全部结果');
    assert.deepEqual(iso(run({ dialect: 'spring', expression, count: 40 })), expected);
  }
});

test('稀疏、永不匹配及密集 100 条有界且高效，不逐秒扫年份', { timeout: 5000 }, () => {
  const t = performance.now();
  for (let i = 0; i < 20; i++) {
    assert.equal(run({ dialect: 'spring', expression: '59 59 23 31 FEB *', count: 100 }).next.length, 0);
    assert.equal(quartz('59 59 23 29 FEB ? 2036', { count: 100 }).next.length, 1);
  }
  const dense = run({ dialect: 'spring', expression: '* * * * * *', count: 100 });
  assert.equal(dense.next.length, 100);
  verifyEntries(dense);
  assert.ok(performance.now() - t < 4000, '有界年份搜索应在数秒内完成');
});
