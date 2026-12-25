/** 日历：热力图、本周 / 连续周数、跨夏令时、日期选择器 */
import assert from 'node:assert/strict';
import { t } from '../harness.mjs';
import { L } from './_env.mjs';

// ── 热力图按本地日期归日（heatmap-utc-day）────────────────────────────
t('热力图：多伦多昨晚 21:15 练的归在昨天（UTC 已经是今天）；只有底稿的场、还在练的那一场不算', () => {
  const tz = process.env.TZ;
  process.env.TZ = 'America/Toronto';
  try {
    // 2026-10-20 21:15 EDT = 2026-10-21 01:15Z
    const w = (id, iso, sets, extra = {}) => ({ id, date: iso, exercises: [{ name: 'x', sets }], ...extra });
    const done = [{ weight: 80, reps: 5 }, { weight: 80, reps: 5 }];
    const days = L.buildHeatmapDays(L.doneWorkoutsOf([
      w('a', '2026-10-21T01:15:00.000Z', done, { finishedAt: '2026-10-21T02:00:00.000Z' }),
      w('g', '2026-10-21T15:00:00.000Z', [{ weight: 80, reps: 5, ghost: true }], { finishedAt: '2026-10-21T16:00:00.000Z' }),
      w('cur', '2026-10-21T16:00:00.000Z', done),
    ], 'cur'));
    assert.deepEqual(days, [{ date: '2026-10-20', sets: 2, sessions: 1 }]);
  } finally {
    if (tz === undefined) delete process.env.TZ;
    else process.env.TZ = tz;
  }
});

// 防：规则 13（只热身的那场不算一次训练）只落在频次目标 —— 活跃度里这天着色、连续周数涨、点了跳到一张只有热身的卡
t('热力图：只做了热身的日子不画；同一天正式 + 只热身，场数 1、组数含两场的热身', () => {
  const w = (id, iso, ex) => ({ id, date: iso, finishedAt: iso, exercises: ex });
  const set = { weight: 20, reps: 10 };
  const warmOnly = [{ name: '卧推', warm: true, sets: [set, set] }];
  const workAndWarm = [{ name: '卧推', warm: true, sets: [set, set, set] }, { name: '卧推', sets: [set, set] }];
  const days = L.buildHeatmapDays([
    w('a', '2026-10-20T12:00:00', warmOnly),
    w('b', '2026-10-21T08:00:00', warmOnly),
    w('c', '2026-10-21T18:00:00', workAndWarm),
  ]);
  assert.deepEqual(days, [{ date: '2026-10-21', sets: 7, sessions: 1 }]);
});

// 防：点格子跳到时间线那天，那天在第 60 场之后（时间线先只挂 60 场）→ 卡没挂上、滚不到
t('时间线定位：要展开到包含那天最老一场的位置；那天没训练得 0；不要求输入有序', () => {
  const dates = Array.from({ length: 100 }, (_, i) => new Date(2026, 5, 1, 12 + 0, 0).getTime() - i * 86_400_000).map(ms => new Date(ms).toISOString());
  const day = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  assert.equal(L.timelineLimitFor(dates, day(new Date(dates[69]))), 70, '第 70 场那天要展开到 70');
  assert.equal(L.timelineLimitFor([...dates].reverse(), day(new Date(dates[0]))), 1, '输入倒序也一样');
  assert.equal(L.timelineLimitFor(dates, '2020-01-01'), 0);
  // 同一天两场：展开到更老的那场
  assert.equal(L.timelineLimitFor([dates[0], new Date(new Date(dates[0]).getTime() - 3600_000).toISOString(), dates[1]], day(new Date(dates[0]))), 2);
});

// ── 日期 / 时刻（上架审查 C23–C27 / C78 / C95）──────────────────────────
const withTZ = (tz, fn) => {
  const was = process.env.TZ;
  process.env.TZ = tz;
  try {
    fn();
  } finally {
    if (was === undefined) delete process.env.TZ;
    else process.env.TZ = was;
  }
};

t('日期选择器的确定值：同一分钟原样确定不算改；选到未来夹到现在；夹完和初值同一分钟也不算改（C26 / C25）', () => {
  const initial = new Date(2026, 10, 24, 10, 3, 27, 384);
  const at = (mo, d, h, mi, s = 0) => new Date(2026, mo, d, h, mi, s);
  assert.equal(L.resolvePickedDate(initial, at(10, 24, 10, 3), at(10, 24, 12, 0)), null, '原样确定');
  assert.equal(L.resolvePickedDate(initial, at(10, 24, 18, 0), at(10, 24, 10, 3, 50)), null, '夹到 now 后与初值同一分钟');
  const now = at(10, 24, 10, 30, 12);
  assert.equal(L.resolvePickedDate(initial, at(10, 24, 18, 0), now)?.getTime(), now.getTime(), '今天晚些时候 → now');
  assert.equal(L.resolvePickedDate(initial, at(11, 15, 9, 0), now)?.getTime(), now.getTime(), '下个月 → now');
  assert.equal(L.resolvePickedDate(initial, at(10, 20, 8, 0), now)?.getTime(), at(10, 20, 8, 0).getTime(), '过去的原样');
});

t('本周场数：零点拨夏令时那天，周一零点到一点练的那场也算；24 小时制两种语言一样', () => {
  const set = { id: 's', weight: 60, reps: 5 };
  const at = d => ({ date: d.toISOString(), exercises: [{ id: 'e', name: '卧推', category: 'STRENGTH', sets: [set] }] });
  // 圣地亚哥 2026-09-06（周日）零点拨到 01:00；开罗 2026-04-24（周五）同理
  for (const [tz, mon, now] of [['America/Santiago', [2026, 7, 31], [2026, 8, 6]], ['Africa/Cairo', [2026, 3, 20], [2026, 3, 24]], ['Asia/Shanghai', [2026, 7, 31], [2026, 8, 6]]])
    withTZ(tz, () => {
      const ws = [at(new Date(...mon, 0, 30)), at(new Date(mon[0], mon[1], mon[2] - 1, 23, 30))];
      assert.equal(L.G.workoutsThisWeek(ws, new Date(...now, 12)), 1, tz);
    });
  assert.equal(L.clockText(new Date(2026, 11, 7, 18, 9)), '18:09');
  assert.equal(L.clockText(new Date(2026, 11, 7, 0, 5)), '00:05', '零点不写成 24:05');
  assert.equal(L.dateTimeText(new Date(2026, 11, 7, 18, 9), true), '2026年12月7日 18:09');
  assert.equal(L.dateTimeText(new Date(2026, 11, 7, 18, 9), false), 'Dec 7, 2026, 18:09');
  assert.equal(L.dateTimeText('坏的', false), 'Invalid Date, NaN:NaN', '读不出的日期不抛');
});

t('连续周数：这周没练不断，隔一周就断', () => {
  const day = date => ({ date, sets: 3, sessions: 1 });
  assert.equal(L.weekStreak([day('2026-11-02'), day('2026-11-15'), day('2026-11-16')], '2026-11-24'), 3);
  assert.equal(L.weekStreak([day('2026-11-02'), day('2026-11-16')], '2026-11-24'), 1);
  assert.equal(L.weekStreak([day('2026-11-08')], '2026-11-24'), 0);
});

t('热力图网格按日期键：午夜拨夏令时的时区里今天那格在、一行不缺；上海照旧 98 格从 08-24 起（C24）', () => {
  const nextKey = k => { const [y, m, d] = k.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d + 1)).toISOString().slice(0, 10); };
  for (const [tz, today] of [['America/Santiago', '2026-11-24'], ['Africa/Cairo', '2026-04-27']]) {
    withTZ(tz, () => {
      const cells = L.heatmapCells([], today);
      const past = cells.filter(c => !c.future);
      assert.equal(past[past.length - 1].date, today, `${tz} 最后一个非未来格是今天`);
      assert.equal(cells.filter(c => c.isToday).length, 1, `${tz} 恰好一个今天`);
      assert.equal(cells.length % 7, 0, `${tz} 整行`);
      for (let i = 1; i < cells.length; i++) assert.equal(cells[i].date, nextKey(cells[i - 1].date), `${tz} 第 ${i} 格连续`);
    });
  }
  withTZ('Asia/Shanghai', () => {
    const cells = L.heatmapCells([{ date: '2026-11-20', sets: 10, sessions: 1 }], '2026-11-24');
    assert.equal(cells.length, 98);
    assert.equal(cells[0].date, '2026-08-24');
    assert.equal(cells.find(c => c.date === '2026-11-20').level, 2);
  });
});

t('热力图周刻度：一周归七天里占多数的那个月，跨年那周不另起一行；「每周开始于」周日时整周跟着挪', () => {
  const day = date => ({ date, sets: 10, sessions: 1 });
  withTZ('Asia/Shanghai', () => {
    // 防的错：按一周第一天归月（11/30–12/6 会落到 11 月那行）、跨年那一周多出一行只有一格的「1 月」
    const rows = L.heatmapWeekRows([day('2026-11-30'), day('2026-12-02'), day('2026-12-31'), day('2027-01-02')], '2027-01-02', new Set(['2026-12-02']));
    assert.deepEqual(rows.map(r => r.key), ['2026-12']);
    const [dec] = rows;
    assert.deepEqual(dec.cells.map(c => c.start), ['2026-11-30', '2026-12-07', '2026-12-14', '2026-12-21', '2026-12-28']);
    assert.deepEqual({ ...dec.cells[0] }, { start: '2026-11-30', end: '2026-12-06', days: 2, sets: 20, prDays: 1, level: 2, lastDay: '2026-12-02', current: false });
    assert.equal(dec.cells[4].current, true, '今天（1/2）落在 12/28 那一周');
    assert.equal(dec.cells[4].lastDay, '2027-01-02');
    // 行尾按日历月：12/2、12/31 两天；11/30 和 1/2 不是 12 月的
    assert.equal(dec.days, 2);
  });
  withTZ('Asia/Shanghai', () => {
    L.AP.writeAppPrefs({ weekStart: 'sun' }, 1);
    try {
      const rows = L.heatmapWeekRows([day('2026-11-03'), day('2026-11-29'), day('2026-12-05')], '2026-12-18', new Set());
      const dec = rows.find(r => r.key === '2026-12');
      assert.equal(dec.cells[0].start, '2026-11-29', '周日开头：11/29–12/5 是 12 月的第一周');
      assert.equal(dec.cells[0].days, 2);
      assert.equal(rows.find(r => r.key === '2026-11').cells.at(-1).end, '2026-11-28');
    } finally {
      L.AP.writeAppPrefs(undefined, 0);
    }
  });
});

t('热力图周刻度：最多往回 12 个月、没练过也有本月一行；今天以后的不算；午夜拨夏令时的时区里周周相接', () => {
  const day = (date, sets = 10) => ({ date, sets, sessions: 1 });
  withTZ('Asia/Shanghai', () => {
    assert.deepEqual(L.heatmapWeekRows([], '2026-12-18', new Set()).map(r => r.key), ['2026-12']);
    const rows = L.heatmapWeekRows([day('2024-03-05'), day('2026-12-19')], '2026-12-18', new Set());
    assert.equal(rows.length, 12);
    assert.equal(rows[0].key, '2026-01');
    // 防的错：补录到明天的那场让本周先亮起来（日刻度不画未来格）
    assert.equal(rows.at(-1).cells.at(-1).days, 0);
    // 分档：一周 1 / 2 / 3 / 4 天以上
    const lv = n => L.heatmapWeekRows(['14', '15', '16', '17', '18'].slice(0, n).map(d => day(`2026-12-${d}`)), '2026-12-18', new Set()).at(-1).cells.at(-1).level;
    assert.deepEqual([0, 1, 2, 3, 4, 5].map(lv), [0, 1, 2, 3, 4, 4]);
  });
  const nextKey = k => { const [y, m, d] = k.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d + 1)).toISOString().slice(0, 10); };
  for (const [tz, today] of [['America/Santiago', '2026-11-24'], ['Africa/Cairo', '2026-04-27']]) {
    withTZ(tz, () => {
      const cells = L.heatmapWeekRows([day('2025-01-01')], today, new Set()).flatMap(r => r.cells);
      for (let i = 1; i < cells.length; i++) assert.equal(cells[i].start, nextKey(cells[i - 1].end), `${tz} 第 ${i} 周接着上一周`);
      assert.equal(cells.at(-1).current, true, `${tz} 最后一格是本周`);
    });
  }
});

t('热力图月刻度：从第一次训练那年排到今年，没到的月份留空；月末取对（闰年 2 月）；一个月 1–4 / 5–8 / 9–12 / 13 天以上分四档', () => {
  const day = date => ({ date, sets: 5, sessions: 1 });
  const dec = n => Array.from({ length: n }, (_, i) => day(`2026-12-${String(i + 1).padStart(2, '0')}`));
  withTZ('Asia/Shanghai', () => {
    const rows = L.heatmapMonthRows([day('2024-02-29'), day('2024-03-01'), ...dec(5)], '2026-12-18', new Set(['2026-12-03']));
    assert.deepEqual(rows.map(r => r.key), ['2024', '2025', '2026']);
    assert.deepEqual({ ...rows[0].cells[1] }, { start: '2024-02-01', end: '2024-02-29', days: 1, sets: 5, prDays: 0, level: 1, lastDay: '2024-02-29', current: false });
    assert.equal(rows[0].days, 2);
    assert.equal(rows[1].days, 0);
    assert.deepEqual({ ...rows[2].cells[11] }, { start: '2026-12-01', end: '2026-12-31', days: 5, sets: 25, prDays: 1, level: 2, lastDay: '2026-12-05', current: true });
    const mid = L.heatmapMonthRows([], '2026-06-15', new Set())[0].cells;
    assert.deepEqual(mid.map(c => c === null), [false, false, false, false, false, false, true, true, true, true, true, true]);
    const lv = n => L.heatmapMonthRows(dec(n), '2026-12-18', new Set())[0].cells[11].level;
    assert.deepEqual([0, 1, 4, 5, 8, 9, 12, 13, 18].map(lv), [0, 1, 1, 2, 2, 3, 3, 4, 4]);
  });
});

// 防的是：方向写反，或者在最粗 / 最细那档再捏一下走出档位表（档位变成 undefined，热力图整块画不出来）
t('热力图捏合换档：捏合往粗走一档、张开往细走一档，到头不动', () => {
  assert.deepEqual(['day', 'week', 'month'].map(s => L.heatScaleStep(s, 'in')), ['week', 'month', 'month']);
  assert.deepEqual(['day', 'week', 'month'].map(s => L.heatScaleStep(s, 'out')), ['day', 'day', 'week']);
});

t('到下一个本地零点：圣地亚哥那天的零点不存在也是 30 分钟；上海 23:59:30 是 30 秒（C78 的定时器）', () => {
  withTZ('America/Santiago', () => assert.equal(L.msToNextLocalMidnight(new Date(2026, 8, 5, 23, 30)), 30 * 60_000));
  withTZ('Asia/Shanghai', () => assert.equal(L.msToNextLocalMidnight(new Date(2026, 10, 24, 23, 59, 30)), 30_000));
});

t('分钟吸格：0..59 往上 / 往下都落在 5 分钟的格子上；3↓0、0↓55、58↑0（C27）', () => {
  for (let m = 0; m < 60; m++) for (const dir of [1, -1]) {
    const r = L.stepMinute(m, dir);
    assert.ok(r >= 0 && r < 60 && r % 5 === 0, `${m} ${dir} → ${r}`);
  }
  assert.equal(L.stepMinute(3, -1), 0);
  assert.equal(L.stepMinute(0, -1), 55);
  assert.equal(L.stepMinute(58, 1), 0);
  assert.equal(L.stepMinute(55, 1), 0);
});
