/** 体重和身体指标：基线、变化、区间读数、均线、预计到达、单位与改名 */
import assert from 'node:assert/strict';
import { t } from '../harness.mjs';
import { L } from './_env.mjs';
import { LB, NOW, ago, viewOf } from './_fixtures.mjs';

// ── 体重 30 天基线（Dashboard 的「-4.4 lbs · 30天」）────────────────────
t('体重基线：取截止点之前最近的一次，不是最早那条；顺序打乱也一样', () => {
  const w = (d, kg) => ({ date: ago(d), weight: kg });
  const s = L.weightBaseline([w(90, 90), w(1, 80), w(35, 82), w(20, 81)], NOW);
  assert.equal(s.latest.weight, 80);
  assert.equal(s.baseline.weight, 82, '35 天前那次（82）才是 30 天前那一刻最近的一次，不是 90 天前的 90');
});
t('体重基线：都在 30 天内退到最早一条；正好 30 天算在截止点之前；只有一条时基线就是它自己', () => {
  const w = (d, kg) => ({ date: ago(d), weight: kg });
  assert.equal(L.weightBaseline([w(3, 79), w(10, 81), w(29, 83)], NOW).baseline.weight, 83);
  assert.equal(L.weightBaseline([w(1, 79), w(30, 84), w(31, 85)], NOW).baseline.weight, 84);
  const one = L.weightBaseline([w(5, 70)], NOW);
  assert.equal(one.baseline, one.latest);
  assert.equal(L.weightBaseline([], NOW), null);
});

// ── 日期不记到将来 ──────────────────────────────
t('身体记录不能记到将来：晚于今天的按今天，今天和以前的原样', () => {
  const now = new Date(2026, 10, 20, 9);
  assert.deepEqual(['2026-11-21', '2026-11-20', '2026-11-02'].map(d => L.ML.notAfterToday(d, now)), ['2026-11-20', '2026-11-20', '2026-11-02']);
});

// ── 体重变化那一行（审查 A22）──────────────────────────────────────
t('体重变化：最新一次超过 30 天不显示；基线就是最新那条不显示；跨度按实际天数（30 天以上也是）；先取整再定号', () => {
  const w = (d, kg) => ({ date: ago(d), weight: kg });
  assert.equal(L.weightDelta([w(40, 80), w(70, 82)], 'kg', NOW), null);
  assert.equal(L.weightDelta([w(3, 80)], 'kg', NOW), null);
  const d = L.weightDelta([w(2, 80), w(14, 81)], 'kg', NOW);
  assert.equal(d.delta, -1);
  assert.equal(d.days, 12);
  assert.equal(L.weightDelta([w(1, 80), w(40, 82)], 'lbs', NOW).delta, -4.4);
  assert.equal(L.weightDelta([w(1, 80.02), w(10, 80)], 'kg', NOW).delta, 0);
  // 防 C86：30 天前的基线离得再远也被夹成「· 30天」，398 天的变化写成 30 天
  assert.equal(L.weightDelta([w(400, 80), w(2, 75)], 'kg', NOW).days, 398);
  assert.equal(L.weightDelta([w(33, 80), w(2, 79)], 'kg', NOW).days, 31);
});

// ── 身体指标：日期、卡面、名字、单位 ──────────────────────────────
t('身体指标改日期：同一天原样返回（不动钟点、不改写原串）；换一天落在那天、钟点照旧', () => {
  const base = new Date(2026, 10, 16, 0, 49, 9, 434).toISOString();
  assert.equal(L.ML.moveToLocalDay(base, '2026-11-16'), base);
  const moved = new Date(L.ML.moveToLocalDay(base, '2026-06-11'));
  assert.deepEqual(
    [moved.getFullYear(), moved.getMonth(), moved.getDate(), moved.getHours(), moved.getMinutes(), moved.getSeconds()],
    [2026, 5, 11, 0, 49, 9],
  );
});

t('身体指标卡面：按记录日期取最新，后补记的旧日期不顶上来；变化量对上一条；单位不同 / 只有一条不出', () => {
  const m = (id, name, value, unit, date) => ({ id, userId: 'u', name, value, unit, date });
  // 39 先录、37 是后来补记到 6 月的（id 更大）：卡面仍是 39
  const out = L.ML.latestByMetric([
    m('3', '臂围', 39, 'cm', '2026-11-16T05:49:09.434Z'),
    m('9', '臂围', 37, 'cm', '2026-06-11T10:31:50.495Z'),
    m('1', '身高', 184, 'cm', '2026-05-22T07:40:19.466Z'),
    m('4', '腰围', 31.5, 'in', '2026-07-01T00:00:00.000Z'),
    m('5', '腰围', 80.3, 'cm', '2026-08-01T00:00:00.000Z'),
    m('6', '体脂', 15.2, '%', '2026-08-01T00:00:00.000Z'),
    m('7', '体脂', 14.9, '%', '2026-09-01T00:00:00.000Z'),
  ]);
  assert.deepEqual(out.map(x => [x.name, x.value, x.delta]), [
    ['身高', 184, null],
    ['臂围', 39, 2],
    ['腰围', 80.3, null],
    ['体脂', 14.9, -0.3],
  ]);
});

// 防 C76：图表把 cm 和 in 的点画在同一根线上（38、15.2、39 连成锯齿），和卡面的 delta 规则不一致
t('身体指标图表：按日期排，只留和最新一条同单位的点；全部同单位时全留', () => {
  const m = (id, value, unit, date) => ({ id, userId: 'u', name: '臂围', value, unit, date });
  const mixed = [m('a', 38, 'cm', '2026-06-01T00:00:00Z'), m('b', 15.2, 'in', '2026-08-01T00:00:00Z'), m('c', 39, 'cm', '2026-07-01T00:00:00Z')];
  const s1 = L.BS.metricPoints(mixed, '臂围');
  assert.equal(s1.unit, 'in');
  assert.deepEqual(s1.points.map(p => p.v), [15.2]);
  const s2 = L.BS.metricPoints([...mixed, m('d', 15.4, 'in', '2026-09-01T00:00:00Z')], '臂围');
  assert.deepEqual(s2.points.map(p => p.v), [15.2, 15.4]);
  const same = [m('a', 38, 'cm', '2026-06-01T00:00:00Z'), m('c', 39, 'cm', '2026-07-01T00:00:00Z'), m('b', 37, 'cm', '2026-05-01T00:00:00Z')];
  assert.deepEqual(L.BS.metricPoints(same, '臂围').points.map(p => p.v), [37, 38, 39]);
});

// 防 C79：输入 waist 另起一项、和已有的 Waist 分成两张卡；整项改名没有入口
t('身体指标名字：只差大小写 / 空白的并到已有那项；整项改名只动那一项的行、id 不变；改成同名不写库', () => {
  const m = (id, name) => ({ id, userId: 'u', name, value: 1, unit: 'cm', date: '2026-06-01T00:00:00Z' });
  const ms = [m('1', 'Waist'), m('2', '腰围'), m('3', 'waist'), m('4', 'waist'), m('5', '臂围')];
  assert.equal(L.ML.canonicalMetricName(ms, ' WAIST '), 'Waist');
  assert.equal(L.ML.canonicalMetricName(ms, '臂围 '), '臂围');
  assert.equal(L.ML.canonicalMetricName(ms, '小腿'), '小腿');
  const now = '2026-11-24T00:00:00.000Z';
  const rename = (from, to) => L.ML.metricRename(ms, [], from, to, now).rows;
  const out = rename('waist', 'WAIST');
  assert.deepEqual(out.map(r => [r.id, r.name, r.updatedAt]), [['3', 'Waist', now], ['4', 'Waist', now]]);
  assert.deepEqual(rename('腰围', '腰围 '), []);
  assert.deepEqual(rename('腰围', '   '), [], '空名字不写');
});

// 防 I-07：卡面把 cm / CM 都写成 CM，曲线、变化量、目标却当成两种单位，一条大小写不同整段历史就从图上消失
t('身体指标单位：比较不分大小写和首尾空白（变化量、曲线、目标三处同一口径），存下来的字符串不动', () => {
  const m = (id, value, unit, day) => ({ id, userId: 'u', name: '腰围', value, unit, date: `2026-06-0${day}T00:00:00Z` });
  const ms = [m('a', 86, 'cm', 1), m('b', 85, ' cm', 2), m('c', 84, 'CM', 3)];
  const [glance] = L.ML.latestByMetric(ms);
  assert.deepEqual([glance.delta, glance.unit], [-1, 'CM']);
  assert.deepEqual(L.BS.metricPoints(ms, '腰围').points.map(p => p.v), [86, 85, 84]);
  const goal = { id: 'g', userId: 'u', type: 'measure', title: '腰围', measure: { name: '腰围', unit: 'cm' }, targetValue: 84, unit: 'cm', startDate: '2026-06-01T12:00:00Z' };
  assert.deepEqual([viewOf(goal, { measurements: ms }).current, viewOf(goal, { measurements: ms }).done], [84, true]);
  // 表单里点回同一项（现在最新一条写的是 CM）不算换了绑定，起点不重算
  const saved = L.G.buildGoal({ ...L.G.draftOf(goal), measure: { name: '腰围', unit: 'CM' } }, goal, { id: 'x', userId: 'u', now: '2026-07-01T00:00:00Z' });
  assert.equal(saved.startDate, goal.startDate);
});

// ---- 身体数据：区间读数、均线、一次记几项（src/utils/bodySeries.ts）----
const bp = (day, v, id = `p${day}`) => ({ id, ts: new Date(2026, 0, 1, 8).getTime() + day * 86400000, v });

// 防：区间变化拿窗口外的旧记录当起点（3 个月的变化里混进半年前的数）；只有一条时写成「变化 0」
t('身体数据区间读数：变化＝窗口里末条 − 首条，窗口外的不算；只有一条不出变化；没有记录＝ null', () => {
  const pts = [bp(0, 90), bp(100, 82), bp(110, 81.26), bp(120, 80.5)];
  const s = L.BS.windowStats(pts, bp(95, 0).ts, Infinity);
  assert.deepEqual([s.change, s.days, s.min, s.max], [-1.5, 20, 80.5, 82]);
  assert.equal(L.BS.windowStats(pts, bp(115, 0).ts, Infinity).change, null);
  assert.equal(L.BS.windowStats(pts, bp(200, 0).ts, Infinity), null);
});

// 防：每周变化用「末 − 首」算，最后一天的波动就把一个月的速度带偏；点太少、隔太短时也照给
t('身体数据每周变化：按整段的斜率算，不被最后一条带偏；不足 3 条或隔不到 14 天不给', () => {
  // 每天 −0.1，最后一条突然 +1：斜率仍接近 −0.7 / 周，末 − 首会算成 −0.4
  const pts = Array.from({ length: 29 }, (_, d) => bp(d, 80 - d * 0.1));
  pts[28] = bp(28, 80 - 2.8 + 1);
  const w = L.BS.windowStats(pts, 0, Infinity).perWeek;
  assert.ok(w <= -0.5 && w >= -0.7, `每周 ${w}`);
  assert.equal(L.BS.windowStats([bp(0, 80), bp(20, 79)], 0, Infinity).perWeek, null, '只有两条');
  assert.equal(L.BS.windowStats([bp(0, 80), bp(5, 79.5), bp(10, 79)], 0, Infinity).perWeek, null, '隔 10 天');
  assert.equal(L.BS.windowStats([bp(0, 80), bp(7, 79.5), bp(14, 79)], 0, Infinity).perWeek, -0.5);
});

// 防：一周称一次的人也画均线（和原线重合，白占一根线）；均线把 7 天以前的也平均进去
t('身体数据 7 天均线：每点＝往前 7 天内各次的平均；画出来的那段称得不密（不足 8 条、多数点 7 天内凑不齐 3 次）不画', () => {
  const daily = Array.from({ length: 10 }, (_, d) => bp(d, d % 2 ? 81 : 80));
  const m = L.BS.trailingMean(daily, 0, Infinity);
  assert.equal(m.length, 10);
  assert.equal(m[0], 80);
  assert.equal(m[1], 80.5);
  // 第 9 天的窗口是第 2–9 天（8 条：4 条 80、4 条 81），第 0、1 天已经出窗
  assert.equal(m[9], 80.5);
  assert.equal(L.BS.trailingMean(daily.slice(0, 7), 0, Infinity), null, '不足 8 条');
  assert.equal(L.BS.trailingMean(Array.from({ length: 10 }, (_, i) => bp(i * 8, 80 + i)), 0, Infinity), null, '8 天一称');
  assert.equal(L.BS.trailingMean(Array.from({ length: 10 }, (_, i) => bp(i * 4, 80 + i)), 0, Infinity), null, '4 天一称：7 天内只有两次');
  assert.ok(L.BS.trailingMean(Array.from({ length: 12 }, (_, i) => bp(i * 2, 80 + i)), 0, Infinity), '隔天称：画');
  // 以前一个月称一次、最近 10 天天天称：只看最近这段有均线（第一个点的平均带上窗口之前的那条不算数），看全部没有
  const mixed = [...Array.from({ length: 12 }, (_, i) => bp(i * 30, 85)), ...Array.from({ length: 10 }, (_, i) => bp(400 + i, 80))];
  assert.equal(L.BS.trailingMean(mixed, 0, Infinity), null);
  const recent = L.BS.trailingMean(mixed, bp(400, 0).ts, Infinity);
  assert.deepEqual([recent.length, recent[21]], [22, 80]);
});

// 防：图拖回到去年那一段，上面的「变化 / 最低 / 最高」还把今年的记录算进去；均线画不画还看着窗口右边之外的点
t('身体数据读数跟着窗口两头走：窗口右边之外的记录不进变化、高低和每周；均线密不密只看窗口里这一段', () => {
  const pts = [bp(0, 90), bp(10, 88), bp(20, 86), bp(30, 84), bp(100, 60)];
  const s = L.BS.windowStats(pts, bp(5, 0).ts, bp(35, 0).ts);
  assert.deepEqual([s.change, s.days, s.min, s.max, s.perWeek], [-4, 20, 84, 88, -1.4]);
  assert.equal(L.BS.windowStats(pts, bp(40, 0).ts, bp(90, 0).ts), null, '拖到中间那段空档');
  // 前 10 天天天称、之后一个月称一次：只看前 10 天有均线，窗口拖到后面稀的那段没有
  const mixed = [...Array.from({ length: 10 }, (_, i) => bp(i, 80)), ...Array.from({ length: 12 }, (_, i) => bp(40 + i * 30, 85))];
  assert.ok(L.BS.trailingMean(mixed, 0, bp(9, 1).ts), '只看密的那段');
  assert.equal(L.BS.trailingMean(mixed, 0, Infinity), null, '看全部');
  assert.equal(L.BS.trailingMean(mixed, bp(30, 0).ts, Infinity), null, '只看稀的那段');
});

// 防：窗口外的点进了图（只能靠裁切挡住，裁切会把贴着右边缘的线尾读数切掉一半）；线在窗口里凭空开始；补点被当成一次记录来点读
t('趋势图窗口里的那一串：点全在窗口里，线出窗口的地方在边上补一个插值点；补点不算记录；有均线时补点只带均线；最后一条压在右边上时它就是线尾', () => {
  const pts = [bp(0, 80), bp(10, 82), bp(20, 81), bp(30, 85)];
  const at = d => bp(d, 0).ts;
  const s = L.BS.windowSeries(pts, null, at(5), at(25));
  assert.deepEqual(s.data.map(d => [d.ts, d.val, d.edge]), [[at(5), 81, true], [at(10), 82, undefined], [at(20), 81, undefined], [at(25), 83, true]]);
  assert.deepEqual([s.shown.map(d => d.val), s.lastIndex], [[82, 81], 2]);
  // 窗口落在两条记录之间：没有记录，线照样穿过去
  const gap = L.BS.windowSeries(pts, null, at(12), at(18));
  assert.deepEqual([gap.data.map(d => Math.round(d.val * 10) / 10), gap.shown.length, gap.lastIndex], [[81.8, 81.2], 0, -1]);
  // 最后一条正好在窗口右边上：右边不补点，线尾读数挂在这一条上
  const tail = L.BS.windowSeries(pts, null, at(25), at(30));
  assert.deepEqual([tail.data.map(d => d.val), tail.lastIndex, tail.data[1].edge], [[83, 85], 1, undefined]);
  assert.deepEqual(L.BS.windowSeries(pts, null, at(40), at(50)).data, [], '最后一条之后：没有线');
  const m = L.BS.windowSeries(pts, [80, 81, 81, 82], at(5), at(25));
  assert.deepEqual(m.data.map(d => [d.val, d.avg]), [[undefined, 80.5], [82, 81], [81, 81], [undefined, 81.5]]);
  assert.ok(s.data.every(d => d.ts >= at(5) && d.ts <= at(25)), '有点落在窗口外');
});

// 防：预计日期拿半年前的速度估（或跟着图上的窗口跳）；方向反了还硬算出一个日期；两条记录、两个月没称也敢估；速度慢到一年开外还写出某年某月某日
t('体重目标预计哪天到：只按最近 4 周的斜率从最新一条往后推；方向反了或没在动＝到不了；记录不够、最近没称、已经到了、一年开外都不说', () => {
  const now = bp(60, 0).ts;
  // 前 30 天每天 −0.5，最近 28 天每天 −0.1：只按后面这段。最新一条是第 60 天的 81.2
  const pts = [...Array.from({ length: 30 }, (_, d) => bp(d, 100 - d * 0.5)), ...Array.from({ length: 29 }, (_, d) => bp(32 + d, 84 - d * 0.1))];
  const eta = L.BS.goalEta(pts, 79.2, now);
  assert.equal(eta.kind, 'eta');
  assert.equal(Math.round((eta.ts - bp(60, 0).ts) / 86400000), 20, '还差 2、每天 0.1 → 20 天后');
  assert.deepEqual(L.BS.goalEta(pts, 90, now), { kind: 'away' }, '在减，目标却在上面');
  assert.deepEqual(L.BS.goalEta(Array.from({ length: 29 }, (_, d) => bp(32 + d, 80)), 79, now), { kind: 'away' }, '没在动');
  assert.equal(L.BS.goalEta(pts.slice(-2), 79.2, now), null, '只有两条');
  assert.equal(L.BS.goalEta(pts.slice(-10), 79.2, now), null, '隔不到 14 天');
  assert.equal(L.BS.goalEta(pts, 79.2, bp(120, 0).ts), null, '最近 4 周没称');
  assert.equal(L.BS.goalEta(pts, 81.2, now), null, '已经到了');
  // 一年以内才给日期：再远的，多半是把称重的日常起伏当成了走向（每周不到 0.1 推出一年半后的某一天）
  assert.equal(L.BS.goalEta(pts, 51.2, now).kind, 'eta', '还差 30、每天 0.1 → 300 天');
  assert.equal(L.BS.goalEta(pts, 31.2, now), null, '还差 50 → 500 天，一年开外');
});

// ---- 趋势图的时间窗口（src/utils/chartWindow.ts）----
const CW_DAY = 86400000;
const CW_NOW = new Date(2026, 11, 16, 12).getTime();

// 防：拖到头之后窗口被挤窄（越拖越放大）；捏到底缩成一条缝或放大到没有记录的年份；手指按着的那一天从指下滑走
t('时间窗口摆放：按住的时刻跟着手指走；出界整段推回、宽度不变；宽度夹在最窄宽度（身体一周、动作一个月）和全部之间', () => {
  const bounds = { start: CW_NOW - 400 * CW_DAY, end: CW_NOW, minSpan: L.CW.SPAN_WEEK };
  const w = L.CW.placeWindow(30 * CW_DAY, CW_NOW - 100 * CW_DAY, 0.5, bounds);
  assert.deepEqual([w.start, w.end], [CW_NOW - 115 * CW_DAY, CW_NOW - 85 * CW_DAY]);
  // 往右拖过了今天：停在今天，还是 30 天宽
  const right = L.CW.placeWindow(30 * CW_DAY, CW_NOW - 5 * CW_DAY, 0.1, bounds);
  assert.deepEqual([right.start, right.end], [CW_NOW - 30 * CW_DAY, CW_NOW]);
  const left = L.CW.placeWindow(30 * CW_DAY, bounds.start + CW_DAY, 0.9, bounds);
  assert.deepEqual([left.start, left.end], [bounds.start, bounds.start + 30 * CW_DAY]);
  // 捏到底：一周；张到头：全部
  const tight = L.CW.placeWindow(CW_DAY, CW_NOW - 100 * CW_DAY, 0.5, bounds);
  assert.equal(tight.end - tight.start, 7 * CW_DAY);
  assert.equal(tight.start + 3.5 * CW_DAY, CW_NOW - 100 * CW_DAY, '缩到底时按住的时刻还在指下');
  const lift = L.CW.placeWindow(CW_DAY, CW_NOW - 100 * CW_DAY, 0.5, { ...bounds, minSpan: L.CW.SPAN_MONTH });
  assert.equal(lift.end - lift.start, 30 * CW_DAY, '动作图缩到底是一个月');
  assert.deepEqual(L.CW.placeWindow(9999 * CW_DAY, CW_NOW - 100 * CW_DAY, 0.5, bounds), { start: bounds.start, end: bounds.end });
});

// 防：刚记了两条的人点「1 年」，图上是一整年的空白加右下角两个点；只记了一条时窗口宽度是 0（除零）
t('时间窗口档位：比记录还长的档位只到最早那条之前一点；记录不足一周也有一周宽；档位都截止到现在', () => {
  const b = L.CW.windowBounds(CW_NOW - 50 * CW_DAY, CW_NOW, L.CW.SPAN_WEEK);
  const whole = { start: CW_NOW - 52 * CW_DAY, end: CW_NOW };
  assert.deepEqual(L.CW.presetWindow('1y', b), whole);
  assert.deepEqual(L.CW.presetWindow('all', b), whole);
  assert.deepEqual(L.CW.presetWindow('1m', b), { start: CW_NOW - 30 * CW_DAY, end: CW_NOW });
  assert.deepEqual(L.CW.presetWindow('1w', b), { start: CW_NOW - 7 * CW_DAY, end: CW_NOW });
  const fresh = L.CW.windowBounds(CW_NOW - 3600000, CW_NOW, L.CW.SPAN_WEEK);
  assert.equal(fresh.end - fresh.start, 7 * CW_DAY);
  assert.deepEqual(L.CW.presetWindow('3m', fresh), { start: fresh.start, end: fresh.end });
  const liftFresh = L.CW.windowBounds(CW_NOW - 3600000, CW_NOW, L.CW.SPAN_MONTH);
  assert.equal(liftFresh.end - liftFresh.start, 30 * CW_DAY, '只练过一场的动作也有一个月宽');
});

// 防：刻度按窗口等分（拖动时刻度不动、字在换）；窗口一宽刻度挤成一排；跨年看不出是哪一年
t('时间轴刻度：落在日历上、拖动不换位置；一周到十年都是 2–6 个且都在窗口里；月刻度一月带年份', () => {
  const mid = t0 => new Date(t0).getHours() === 0 && new Date(t0).getMinutes() === 0;
  for (const days of [7, 10, 30, 60, 91, 183, 365, 800, 2000, 3650]) {
    const win = { start: CW_NOW - days * CW_DAY, end: CW_NOW };
    const { ticks } = L.CW.calendarTicks(win, true);
    assert.ok(ticks.length >= 2 && ticks.length <= 6, `${days} 天：${ticks.length} 个刻度`);
    assert.ok(ticks.every(x => x >= win.start && x <= win.end && mid(x)), `${days} 天：刻度出界或不在零点`);
  }
  // 往回拖 3 天：两个窗口都看得到的那几天，刻度是同一批
  const a = L.CW.calendarTicks({ start: CW_NOW - 30 * CW_DAY, end: CW_NOW }, true).ticks;
  const b = L.CW.calendarTicks({ start: CW_NOW - 33 * CW_DAY, end: CW_NOW - 3 * CW_DAY }, true).ticks;
  const shared = a.filter(x => x <= CW_NOW - 3 * CW_DAY);
  assert.ok(shared.length >= 2 && shared.every(x => b.includes(x)), '拖动后刻度换了位置');
  assert.ok(a.every(x => new Date(x).getDay() === 1), '按周的刻度落在周一');
  const year = L.CW.calendarTicks({ start: new Date(2025, 9, 1).getTime(), end: new Date(2026, 3, 1).getTime() }, true);
  assert.deepEqual(year.ticks.map(year.format), ['11月', '26年1月', '3月']);
  const week = L.CW.calendarTicks({ start: new Date(2026, 11, 9, 12).getTime(), end: CW_NOW }, false);
  assert.deepEqual(week.ticks.map(week.format), ['Dec 10', 'Dec 12', 'Dec 14', 'Dec 16']);
});

t('身体数据列表：每条比更早那条的变化按 id 取，最早一条没有；带号写法负号用 −、取整后是 0 就写 0', () => {
  const d = L.BS.stepDeltas([bp(0, 80, 'a'), bp(1, 80.3, 'b'), bp(2, 79.9, 'c')]);
  assert.deepEqual([d.get('a'), d.get('b'), d.get('c')], [undefined, 0.3, -0.4]);
  assert.deepEqual([L.BS.signed1(1.24), L.BS.signed1(-0.5), L.BS.signed1(-0.04)], ['+1.2', '−0.5', '0']);
});

// 防：体重点按 kg 画进 lb 的图；指标把换过单位之前的点也带上
t('身体数据的点：体重按顶栏单位换算、从早到晚；指标只留和最新一条同单位的', () => {
  const w = L.BS.weightPoints([
    { id: '2', userId: 'u', weight: 81, date: '2026-03-02T00:00:00.000Z' },
    { id: '1', userId: 'u', weight: 80, date: '2026-03-01T00:00:00.000Z' },
  ], 'lbs');
  assert.deepEqual(w.map(p => p.id), ['1', '2']);
  assert.ok(Math.abs(w[0].v - 176.37) < 0.01);
  const m = (id, value, unit, date) => ({ id, userId: 'u', name: '腰围', value, unit, date });
  const s = L.BS.metricPoints([m('1', 31.5, 'in', '2026-03-01T00:00:00.000Z'), m('2', 80, 'cm', '2026-04-01T00:00:00.000Z'), m('3', 79, 'CM', '2026-05-01T00:00:00.000Z')], '腰围');
  assert.deepEqual([s.unit, s.points.map(p => p.v)], ['CM', [80, 79]]);
});

// 防：详情里的目标线认错目标（别的指标、别的单位）；体重目标值按 kg 存，这里不换算
t('身体数据的目标线：体重取体重目标，指标按名字（不分大小写）和单位认；几个都对得上取最近建的', () => {
  const g = (id, type, targetValue, createdAt, measure) => ({ id, userId: 'u', type, title: '', targetValue, unit: 'kg', startDate: createdAt, createdAt, updatedAt: createdAt, measure });
  const goals = [
    g('1', 'weight', 80, '2026-01-01T00:00:00.000Z'),
    g('2', 'weight', 78, '2026-02-01T00:00:00.000Z'),
    g('3', 'measure', 85, '2026-01-01T00:00:00.000Z', { name: 'Waist', unit: 'cm' }),
    g('4', 'measure', 33, '2026-03-01T00:00:00.000Z', { name: 'waist', unit: 'in' }),
  ];
  assert.equal(L.BS.seriesTarget(goals, 'weight'), 78);
  assert.equal(L.BS.seriesTarget(goals, { name: 'waist', unit: 'CM' }), 85);
  assert.equal(L.BS.seriesTarget(goals, { name: '臂围', unit: 'cm' }), null);
});

// 防 N-02：在指标里另建一项「体重」，和首页的体重分成两份；切了语言同一项又被当成没建过
t('常见指标：建过的（两种语言的名字都算）不再给；长度单位跟顶栏；「体重」不是指标', () => {
  const cn = L.BS.presetChoices(['Waist', '体脂 '], true, 'kg');
  assert.ok(!cn.some(p => p.name === '腰围' || p.name === '体脂'));
  assert.deepEqual(cn[0], { name: '胸围', unit: 'cm' });
  const en = L.BS.presetChoices([], false, 'lbs');
  assert.deepEqual([en[0], en[1]], [{ name: 'Body fat', unit: '%' }, { name: 'Waist', unit: 'in' }]);
  assert.deepEqual(['体重', ' Weight ', 'Bodyweight', '腰围'].map(L.ML.isWeightName), [true, true, true, false]);
});

// 防：一次记几项时 id 相撞只存下一条；补记的日期各条不一致；lb 用户的体重按 kg 存进去
t('一次记几项：各条同一个日期、id 互不相同；体重夹到范围后存 kg；没填体重就不出体重那条；将来的日期按今天', () => {
  const now = new Date(2026, 11, 11, 9, 30, 0, 0);
  const b = L.BS.buildBodyBatch(
    { ymd: '2026-12-01', weight: 180, unit: 'lbs', values: [{ name: '腰围', unit: ' cm ', value: 80 }, { name: '体脂', unit: '%', value: 15 }] },
    now,
    'u',
  );
  assert.ok(Math.abs(b.weight.weight - 180 * LB) < 1e-3);
  const day = new Date(b.weight.date);
  assert.deepEqual([day.getMonth(), day.getDate(), day.getHours(), day.getMinutes()], [11, 1, 9, 30]);
  assert.deepEqual(b.rows.map(r => [r.name, r.value, r.unit, r.date === b.weight.date]), [['腰围', 80, 'cm', true], ['体脂', 15, '%', true]]);
  assert.equal(new Set([b.weight.id, ...b.rows.map(r => r.id)]).size, 3);
  const none = L.BS.buildBodyBatch({ ymd: '2027-01-01', weight: null, unit: 'kg', values: [{ name: '腰围', unit: 'cm', value: 80 }] }, now, 'u');
  assert.equal(none.weight, null);
  assert.equal(none.rows[0].date, now.toISOString());
  assert.ok(Math.abs(L.BS.buildBodyBatch({ ymd: '2026-12-11', weight: 5, unit: 'kg', values: [] }, now, 'u').weight.weight - 20) < 1e-9, '5 kg 夹到 20');
});

// 防：弹窗里切单位看一眼再存，154 lb 被磨成 69.9 kg（回头显示 154.1 lb）；或者认回过头，手改过的数被旧值盖掉
t('填体重时切单位：数没再改就认回切之前的精确值，改过就按新填的算', () => {
  const kg = L.BS.bodyWeightKg(154, 'lbs');
  assert.ok(Math.abs(kg - 154 * LB) < 1e-3);
  // 切到 kg 显示成 69.9，原样存：还是 154 lb 那个数
  assert.equal(L.BS.bodyWeightKg(69.9, 'kg', kg), kg);
  // 切回 lb 显示成 154，也认回
  assert.equal(L.BS.bodyWeightKg(154, 'lbs', kg), kg);
  // 在 kg 下改成了 70：按 70 存
  assert.equal(L.BS.bodyWeightKg(70, 'kg', kg), 70);
  assert.ok(Math.abs(L.BS.bodyWeightKg(155, 'lbs', kg) - 155 * LB) < 1e-3);
  // 一次记几项的那张表走同一条路
  const now = new Date(2026, 11, 16, 9, 0, 0, 0);
  assert.equal(L.BS.buildBodyBatch({ ymd: '2026-12-16', weight: 69.9, unit: 'kg', anchorKg: kg, values: [] }, now, 'u').weight.weight, kg);
  assert.equal(L.BS.buildBodyBatch({ ymd: '2026-12-16', weight: 69.9, unit: 'kg', values: [] }, now, 'u').weight.weight, 69.9);
});

// ── 身体指标改名不撞体重 ──────────────────────────────
// 防：身体指标改名绕过新建时的拦截，造出第二份体重
t('身体指标改名：不能改成体重（中英、大小写、空格都认）；早先就叫体重的能改走', () => {
  const ms = [{ id: '1', name: '腰围', unit: 'cm', value: 80, date: ago(1) }, { id: '2', name: '体重', unit: 'kg', value: 70, date: ago(1) }];
  const to = (from, name) => L.ML.metricRename(ms, [], from, name, ago(0));
  for (const n of ['体重', ' 体重 ', 'Weight', 'body weight']) assert.deepEqual([to('腰围', n).rows, to('腰围', n).refused], [[], true], n);
  assert.equal(to('体重', '晨重').rows.length, 1);
});
