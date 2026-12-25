/** 历史与纪录：PR 判定（刊末页 / 训练中 / 历史同一份口径）、逐场纪录、按动作汇总、热身卡不算 */
import assert from 'node:assert/strict';
import { t } from '../harness.mjs';
import { L } from './_env.mjs';
import { DAY, K, NOW, ago } from './_fixtures.mjs';

// ── PR 印章换单位（pr-stamp-kg-labeled-lbs）──────────────────────────
t('印章换单位：lbs 下重量 / 容量换算，次数、距离、速度、时长不换；kg 下原样返回', () => {
  // 防的错（后三种）：C85 有氧的牌按重量乘 2.2，5 km 写成 11
  const stamps = [
    { kind: 'weight', exercise: '卧推', prev: 185 / K, next: 200 / K, delta: 15 / K, unitLabel: '' },
    { kind: 'volume', exercise: '卧推', prev: 1000, next: 1200, delta: 200, unitLabel: '' },
    { kind: 'reps', exercise: '引体', prev: 8, next: 10, delta: 2, unitLabel: '' },
    { kind: 'distance', exercise: '跑步机', prev: 5, next: 5.5, delta: 0.5, unitLabel: '' },
    { kind: 'speed', exercise: '跑步机', prev: 10, next: 11, delta: 1, unitLabel: '' },
    { kind: 'duration', exercise: '平板支撑', prev: 60, next: 90, delta: 30, unitLabel: '' },
  ];
  assert.equal(L.stampsInUnit(stamps, 'kg'), stamps);
  const lb = L.stampsInUnit(stamps, 'lbs');
  assert.deepEqual([lb[0].prev, lb[0].next, lb[0].delta].map(v => Math.round(v * 10) / 10), [185, 200, 15]);
  assert.equal(Math.round(lb[1].next), Math.round(1200 * K));
  assert.deepEqual(lb[2], stamps[2], 'reps are not a weight');
  assert.deepEqual(lb.slice(3), stamps.slice(3), 'cardio stays in km / km/h / s');
});

// ── 刊末页「比上次」 ──────────────────────────────
t('刊末页「比上次」：每个动作这场与上一场的最好一组（最重，同重比次数，递减档也算）；底稿、全零、没上一场的不列', () => {
  // 防的错：拿第一组或最后一组比（热身 / 递减把对比带偏），把底稿行当成做过，带正负的动作按绝对值比（辅助 20 比辅助 10「重」）
  const S = (w, r, extra = {}) => ({ id: `${w}x${r}`, weight: w, reps: r, ...extra });
  const bench = { id: 'b', name: '卧推', category: 'STRENGTH', sets: [S(60, 10), S(80, 8), S(80, 6), S(90, 1, { ghost: true })] };
  const pull = { id: 'p', name: '引体', category: 'STRENGTH', sets: [S(10, 8, { bodyweightMode: 'assisted' }), S(5, 6, { bodyweightMode: 'assisted' })] };
  const fresh = { id: 'f', name: '新动作', category: 'STRENGTH', sets: [S(20, 10)] };
  const empty = { id: 'e', name: '空', category: 'STRENGTH', sets: [S(0, 0)] };
  const last = {
    卧推: { id: 'lb', name: '卧推', category: 'STRENGTH', sets: [S(80, 7), S(70, 10, { subSets: [{ id: 's', weight: 82.5, reps: 2 }] })] },
    引体: { id: 'lp', name: '引体', category: 'STRENGTH', sets: [S(10, 8, { bodyweightMode: 'assisted' })] },
    空: { id: 'le', name: '空', category: 'STRENGTH', sets: [S(50, 5)] },
  };
  const findLast = e => (last[e.name] ? { ex: last[e.name], workout: { id: 'w0', date: '', exercises: [] } } : null);
  const got = L.vsLastSession([bench, pull, fresh, empty], {
    keyOf: e => e.name, findLast, ruleOf: e => L.R.prRuleFor(['weight', 'reps'], e.name === '引体', false, []), gym: undefined,
  });
  assert.deepEqual(got, [
    { key: '卧推', now: { kg: 80, reps: 8 }, last: { kg: 82.5, reps: 2 } },
    { key: '引体', now: { kg: -5, reps: 6 }, last: { kg: -10, reps: 8 } },
  ]);
});

t('刊末页「比上次」：一个项目一行，同场同项目的几张卡合起来比；标签带做法；器械退回别的馆比时带出馆名', () => {
  // 防的错：gap-4#1 / gap-6#5 只拿第一张卡比（并入后的热身卡 60×8 当成上次、退阶卡单列一行去比上次的正式组）；
  // gap-6#6 器械本馆没练过退回 A馆 比，却不写是哪个馆
  const S = (w, r) => ({ id: `${w}x${r}`, weight: w, reps: r });
  const C = (id, name, sets, variantId) => ({ id, name, category: 'STRENGTH', sets, ...(variantId ? { variantId } : {}) });
  const W = (id, d, gym, exs) => ({ id, date: ago(d), gym, exercises: exs });
  const vOf = e => e.variantId;
  const keyOf = e => (e.variantId ? `${e.name}（${e.variantId}）` : e.name);
  const run = (ws, now, extra = {}) => L.vsLastSession(now, {
    keyOf, ruleOf: () => L.R.prRuleFor(['weight', 'reps'], false, false, []), gym: '',
    findLast: e => L.findLastIn(ws, n => n, vOf, e.name, vOf(e) ?? '', 'now', extra.prefer?.(e)), ...extra,
  }).map(r => [r.key, `${r.now.kg}x${r.now.reps}`, `${r.last.kg}x${r.last.reps}`, r.lastGym ?? null]);
  // a：上一场并入后有两张卧推（热身卡 + 正式卡）
  const merged = W('p', 2, '', [C('a', '卧推', [S(40, 10), S(60, 8)]), C('b', '卧推', [S(80, 5), S(80, 5), S(80, 5)])]);
  assert.deepEqual(run([merged], [C('n', '卧推', [S(80, 5)])]), [['卧推', '80x5', '80x5', null]]);
  // b：两场都是正式 + 退阶（同做法）
  const prev = W('p2', 3, '', [C('a2', '卧推', [S(100, 5)]), C('b2', '卧推', [S(60, 10)])]);
  assert.deepEqual(run([prev], [C('n1', '卧推', [S(100, 5)]), C('n2', '卧推', [S(60, 10)])]), [['卧推', '100x5', '100x5', null]]);
  // c：标准、哑铃各一张 → 两行，标签带做法
  const p3 = W('p3', 3, '', [C('x', '罗马尼亚硬拉', [S(100, 8)]), C('y', '罗马尼亚硬拉', [S(30, 12)], '哑铃')]);
  assert.deepEqual(run([p3], [C('m', '罗马尼亚硬拉', [S(90, 8)]), C('k', '罗马尼亚硬拉', [S(25, 12)], '哑铃')]), [
    ['罗马尼亚硬拉', '90x8', '100x8', null],
    ['罗马尼亚硬拉（哑铃）', '25x12', '30x12', null],
  ]);
  // d：器械上一场只在 A馆、今天在 B馆 → 写 A馆；杠铃不写；同馆的器械也不写
  const a = W('a', 5, 'A馆', [C('x', '腿举', [S(200, 10)]), C('z', '卧推', [S(100, 5)])]);
  const machine = { ruleOf: e => L.R.prRuleFor(['weight', 'reps'], false, e.name === '腿举', []), prefer: e => (e.name === '腿举' ? 'B馆' : undefined) };
  assert.deepEqual(run([a], [C('y', '腿举', [S(100, 10)]), C('q', '卧推', [S(100, 5)])], { ...machine, gym: 'B馆' }), [
    ['腿举', '100x10', '200x10', 'A馆'],
    ['卧推', '100x5', '100x5', null],
  ]);
  assert.deepEqual(run([a], [C('y', '腿举', [S(100, 10)])], { ...machine, gym: 'A馆', prefer: () => 'A馆' }), [['腿举', '100x10', '200x10', null]]);
});

// ── PR 判定（2026-10-22 重做，utils/prRecords：刊末页 / 训练中 PB 标 / 历史纪录点同一份）─────────
{
  const exOf = (name, sets, extra = {}) => ({ id: `e_${name}_${Math.random()}`, name, category: 'STRENGTH', sets, ...extra });
  const st = (weight, reps, extra = {}) => ({ id: `s${Math.random()}`, weight, reps, ...extra });
  const W = (id, date, gym, exs) => ({ id, userId: 'u', date, title: '', gym, exercises: exs });
  const id = x => x;
  const base = {
    resolveName: id,
    getActiveMetrics: () => ['weight', 'reps'],
    unitLabel: 'kg',
    keyOf: e => e.name,
    isSigned: e => L.LD.usesSignedLoad(e, false),
    gymScoped: () => false,
  };
  const pr = (history, session, opts = {}) => L.detectPRs({ ...base, history, session, ...opts });

  t('PR：旧卡标过辅助、现在不带正负的动作，结束页和历史页按同一套比法判纪录', () => {
    // 防的错：结束页只看本场的卡，报「估算 1RM」；历史页看全部场次，标的是「次数」
    const signedLoadOf = e => L.LD.usesSignedLoad(e, false);
    const h = [
      W('a', ago(14), 'A', [exOf('引体', [st(30, 8)], { instanceConfig: { bodyweightMode: 'assisted' } })]),
      W('b', ago(7), 'A', [exOf('引体', [st(50, 8)])]),
    ];
    const now = W('n', ago(0), 'A', [exOf('引体', [st(50, 10)])]);
    const lift = L.buildLiftSummaries({ workouts: [...h, now], stableIdOf: e => e.name, liftKey: e => e.name, resolveName: id, signedLoadOf, getActiveMetrics: base.getActiveMetrics })[0];
    assert.deepEqual(lift.sessions.at(-1).records, ['reps']);
    assert.equal(pr(h, now, { isSigned: signedLoadOf }).stamps[0]?.kind, 'reps');
    // 热身卡上的旧标记不参与
    const warm = [{ ...h[0], exercises: [{ ...h[0].exercises[0], warm: true }] }, h[1]];
    assert.equal(pr(warm, now, { isSigned: signedLoadOf }).stamps[0]?.kind, 'e1rm');
  });

  t('PR：硬拉 260 → 262.5 就算（不再要 1%）；最大重量优先于其他几种', () => {
    const h = [W('h', ago(7), 'A', [exOf('硬拉', [st(260, 1)])])];
    const r = pr(h, W('n', ago(0), 'A', [exOf('硬拉', [st(262.5, 1)])]));
    assert.equal(r.stamps.length, 1);
    assert.equal(r.stamps[0].kind, 'weight');
    assert.equal(r.stamps[0].next, 262.5);
    // 只多 0.005 kg（换算噪声）不算
    assert.equal(pr(h, W('n', ago(0), 'A', [exOf('硬拉', [st(260.005, 1)])])).stamps.length, 0);
  });

  t('PR：估算 1RM —— 105×1 之后做 100×5 是 1RM 纪录；反过来 100×5 之后 105×1 是最大重量', () => {
    const a = pr([W('h', ago(7), '', [exOf('卧推', [st(105, 1)])])], W('n', ago(0), '', [exOf('卧推', [st(100, 5)])]));
    assert.equal(a.stamps[0].kind, 'e1rm');
    assert.equal(Math.round(a.stamps[0].next * 10) / 10, 116.7);
    const b = pr([W('h', ago(7), '', [exOf('卧推', [st(100, 5)])])], W('n', ago(0), '', [exOf('卧推', [st(105, 1)])]));
    assert.equal(b.stamps[0].kind, 'weight');
    // 11 次以上不估 1RM
    assert.equal(L.R.e1rmOf(100, 11), null);
    assert.equal(L.R.e1rmOf(100, 1), 100);
  });

  t('PR：次数纪录 —— 同样重量做得更多；被历史上更重更多的组盖住就不算', () => {
    const h = [W('h', ago(7), '', [exOf('深蹲', [st(100, 5), st(80, 12)])])];
    // 80 × 14：最大重量没破、14 次不估 1RM，次数纪录比单组容量硬
    const r = pr(h, W('n', ago(0), '', [exOf('深蹲', [st(80, 14)])]));
    assert.equal(r.stamps[0].kind, 'reps');
    assert.equal(r.stamps[0].prev, 12);
    assert.equal(r.stamps[0].next, 14);
    assert.equal(r.stamps[0].atKg, 80);
    // 90 × 5：被 100 × 5 盖住，什么都不算
    assert.equal(pr(h, W('n', ago(0), '', [exOf('深蹲', [st(90, 5)])])).stamps.length, 0);
  });

  t('PR：自重引体（没有重量这一项）8 → 12 次就是纪录；带正负的按 0 kg 记也一样', () => {
    const bw = { getActiveMetrics: () => ['reps'] };
    const r = pr([W('h', ago(7), '', [exOf('引体', [st(0, 8)])])], W('n', ago(0), '', [exOf('引体', [st(0, 12)])]), bw);
    assert.equal(r.stamps[0].kind, 'reps');
    assert.equal(r.stamps[0].unitLabel, '');
    const signed = { isSigned: () => true };
    const r2 = pr(
      [W('h', ago(7), '', [exOf('引体', [st(0, 8, { bodyweightMode: 'normal' })])])],
      W('n', ago(0), '', [exOf('引体', [st(0, 12, { bodyweightMode: 'normal' })])]),
      signed,
    );
    assert.equal(r2.stamps[0].kind, 'reps');
    assert.equal(r2.stamps[0].atKg, 0);
  });

  t('PR：辅助引体 −30×8 → −30×12 是次数纪录；少用辅助（−20×8）也算；别的馆的辅助量不拿来比', () => {
    const signed = { isSigned: () => true };
    const h = [W('h', ago(7), 'A', [exOf('辅助引体', [st(30, 8, { bodyweightMode: 'assisted' })])])];
    const r = pr(h, W('n', ago(0), 'A', [exOf('辅助引体', [st(30, 12, { bodyweightMode: 'assisted' })])]), signed);
    assert.equal(r.stamps[0].kind, 'reps');
    assert.equal(r.stamps[0].atKg, -30);
    assert.equal(pr(h, W('n', ago(0), 'A', [exOf('辅助引体', [st(20, 8, { bodyweightMode: 'assisted' })])]), signed).stamps[0].kind, 'reps');
    // B 馆第一次练辅助：A 馆的辅助量不能比 → 等于没有历史
    assert.equal(pr(h, W('n', ago(0), 'B', [exOf('辅助引体', [st(30, 12, { bodyweightMode: 'assisted' })])]), signed).stamps.length, 0);
    // 第一次挂上负重（之前只有辅助）就是最大重量纪录
    const w = pr(h, W('n', ago(0), 'A', [exOf('辅助引体', [st(5, 5, { bodyweightMode: 'weighted' })])]), signed);
    assert.equal(w.stamps[0].kind, 'weight');
  });

  t('PR：器械只在同一个馆里比 —— A 馆 80，B 馆 50 → 60 在 B 馆算纪录；历史纪录点同一口径', () => {
    const machine = { gymScoped: () => true };
    const ws = [
      W('a1', ago(30), 'A', [exOf('腿举', [st(80, 10)])]),
      W('b1', ago(20), 'B', [exOf('腿举', [st(50, 10)])]),
    ];
    // B 馆第一次：没有 B 馆的历史，不算
    assert.equal(pr([ws[0]], ws[1], machine).stamps.length, 0);
    const b2 = W('b2', ago(10), 'B', [exOf('腿举', [st(60, 10)])]);
    const r = pr(ws, b2, machine);
    assert.equal(r.stamps[0].kind, 'weight');
    assert.equal(r.stamps[0].prev, 50);
    // 历史里（Dashboard / 详情 / 特别关注）同一口径：b2 那一场有纪录点，b1 没有
    const lifts = L.buildLiftSummaries({
      workouts: [...ws, b2],
      stableIdOf: e => e.name,
      liftKey: e => e.name,
      resolveName: id,
      signedLoadOf: () => false,
      getActiveMetrics: () => ['weight', 'reps'],
      gymScoped: () => true,
    });
    const pts = L.trendPoints(lifts[0].sessions, 'weight');
    assert.deepEqual(pts.map(p => [p.gym, p.pr]), [['A', false], ['B', false], ['B', true]]);
  });

  // 防 gap-2#5：改器材后不带正负了，组上还记着辅助号 —— 辅助 40 被当成 40 kg 比，出假 PB、1RM 和趋势反着走
  t('PR：不带正负的动作里，组上记着辅助的按 0 kg 比；负重照算', () => {
    const asst = kg => st(kg, 8, { bodyweightMode: 'assisted' });
    const ws = [
      W('h1', ago(30), '', [exOf('引体', [asst(40)])]),
      W('h2', ago(20), '', [exOf('引体', [asst(35)])]),
      W('h3', ago(10), '', [exOf('引体', [asst(30)])]),
    ];
    const today = W('n', ago(0), '', [exOf('引体', [asst(45)])]);
    assert.deepEqual(pr(ws, today, { isSigned: () => false }).stamps, []);
    const lifts = L.buildLiftSummaries({
      workouts: [...ws, today],
      stableIdOf: e => e.name,
      liftKey: e => e.name,
      resolveName: id,
      signedLoadOf: () => false,
      getActiveMetrics: () => ['weight', 'reps'],
    });
    assert.equal(lifts[0].best.weight.value, 0);
    assert.equal(lifts[0].best.e1rm, null);
    assert.deepEqual(lifts[0].sessions.map(s => s.records), [[], [], [], []]);
    // 负重的组照样按它的重量比：负重 5×5 之后负重 10×5 是重量纪录 5 → 10
    const wt = kg => st(kg, 5, { bodyweightMode: 'weighted' });
    const withWt = [...ws, W('h4', ago(5), '', [exOf('引体', [wt(5)])])];
    const hit = pr(withWt, W('n2', ago(0), '', [exOf('引体', [wt(10)])]), { isSigned: () => false }).stamps[0];
    assert.deepEqual([hit?.kind, hit?.prev, hit?.next], ['weight', 5, 10]);
  });

  // 审查 G4：判定按馆，展示也得按馆 —— 否则 B 馆破的纪录点落在 A 馆 200 的纪录线下面
  t('按馆比的器械：A 馆 200、B 馆 120 → 130 —— B 馆视图的最好是 130、阶梯线不含 A 馆；列表取最近的馆；牌上带馆', () => {
    const ws = [
      W('a1', ago(40), 'A', [exOf('腿举', [st(200, 8)])]),
      W('u1', ago(30), '', [exOf('腿举', [st(90, 8)])]),
      W('b1', ago(20), 'B', [exOf('腿举', [st(120, 8)])]),
      W('b2', ago(10), 'B', [exOf('腿举', [st(130, 8)])]),
    ];
    const summaries = gymScoped => L.buildLiftSummaries({
      workouts: ws,
      stableIdOf: e => e.name,
      liftKey: e => e.name,
      resolveName: id,
      signedLoadOf: () => false,
      getActiveMetrics: () => ['weight', 'reps'],
      gymScoped,
    })[0];
    const lift = summaries(() => true);
    // 最近练的馆在前；没标馆的旧训练也是一项，否则这些场次从视图里消失
    assert.deepEqual(L.gymChoices(lift), ['B', '', 'A']);
    const b = L.inGym(lift, 'B');
    assert.equal(b.best.weight.value, 130);
    assert.deepEqual(b.sessions.map(s => s.workoutId), ['b1', 'b2']);
    assert.deepEqual(L.trendPoints(b.sessions, 'weight').map(p => p.best), [120, 130]);
    assert.equal(L.inGym(lift, '').best.weight.value, 90);
    assert.equal(L.latestGymView(lift).best.weight.value, 130);
    // 跨馆比的动作不分馆
    const free = summaries(() => false);
    assert.deepEqual(L.gymChoices(free), []);
    assert.equal(L.latestGymView(free).best.weight.value, 200);
    const machine = { gymScoped: () => true };
    assert.equal(pr(ws.slice(0, 3), ws[3], machine).stamps[0].gym, 'B');
    assert.equal(pr(ws.slice(0, 3), ws[3]).stamps.length, 0, '跨馆比：130 没过 200');
  });

  // 审查 Gm0：逐场「最好一组」和纪录判定同一份组（递减 / 递增档也算）
  t('逐场最好一组含递增档；次数图只在全场最多次数真涨了才标 PR', () => {
    const build = workouts => L.buildLiftSummaries({
      workouts,
      stableIdOf: e => e.name,
      liftKey: e => e.name,
      resolveName: id,
      signedLoadOf: () => false,
      getActiveMetrics: () => ['weight', 'reps'],
    })[0];
    const up = build([
      W('h', ago(9), '', [exOf('卧推', [st(100, 5)])]),
      W('n', ago(0), '', [exOf('卧推', [st(100, 5, { subSets: [{ id: 'x', weight: 105, reps: 2 }] })])]),
    ]);
    const n = up.sessions[1];
    assert.deepEqual(n.records.includes('weight'), true);
    assert.equal(n.top.kg, 105, '破纪录的是递增档，逐场行写的也得是它');
    assert.equal(up.best.weight.value, 105);
    // 历史 40×15、80×8，本场 80×9：是次数纪录，但全场最多次数（15）没涨 —— 次数图上不标
    const reps = build([
      W('h', ago(9), '', [exOf('深蹲', [st(40, 15), st(80, 8)])]),
      W('n', ago(0), '', [exOf('深蹲', [st(80, 9)])]),
    ]);
    assert.equal(reps.sessions[1].records.includes('reps'), true);
    assert.deepEqual(L.trendPoints(reps.sessions, 'reps').map(p => p.pr), [false, false]);
  });

  t('PR：自由重量跨馆比 —— A 馆 100，B 馆 95 不算、102.5 算；没历史不算；最多 2 枚牌', () => {
    const h = [W('a', ago(9), 'A', [exOf('卧推', [st(100, 5)])])];
    assert.equal(pr(h, W('n', ago(0), 'B', [exOf('卧推', [st(95, 5)])])).stamps.length, 0);
    assert.equal(pr(h, W('n', ago(0), 'B', [exOf('卧推', [st(102.5, 5)])])).stamps[0].kind, 'weight');
    assert.equal(pr([], W('n', ago(0), 'B', [exOf('卧推', [st(102.5, 5)])])).stamps.length, 0);
    const many = ['甲', '乙', '丙'];
    const hh = [W('h', ago(9), '', many.map(n => exOf(n, [st(50, 5)])))];
    const r = pr(hh, W('n', ago(0), '', many.map(n => exOf(n, [st(55, 5)]))));
    assert.equal(r.stamps.length, 1);
    assert.equal(r.extraCount, 2);
  });

  t('PR：底稿行不算；训练中的 PB 标指向破纪录的那一组（同一个 findRecords）', () => {
    const h = [W('h', ago(9), '', [exOf('卧推', [st(100, 5), st(120, 1, { ghost: true })])])];
    const rule = L.R.prRuleFor(['weight', 'reps'], false, false, []);
    const hist = L.R.prSetsOf(h[0].exercises[0], '', false);
    assert.equal(hist.length, 1, 'ghost row is not a fact');
    const cur = exOf('卧推', [st(95, 5), st(102.5, 3), st(105, 1, { ghost: true })]);
    const top = L.R.findRecords(rule, hist, L.R.prSetsOf(cur, '', false), '')[0];
    assert.equal(top.kind, 'weight');
    assert.equal(top.at, 1);
  });

  // 同一场里同一项目有几张卡（计划排两行、并入上一场、复制为今天）：按场合起来，不按卡（审查 C84 / gap-4#1）
  const C = (id, name, sets, extra = {}) => ({ id, name, category: 'STRENGTH', sets, ...extra });
  const multi = () => {
    const h = W('h', ago(9), '', [C('h1', '卧推', [st(100, 5)])]);
    const w1 = W('w1', ago(1), '', [C('a', '卧推', [st(105, 3)]), C('b', '卧推', [st(102.5, 5)]), C('c', '卧推', [st(20, 10)], { variantId: '哑铃' })]);
    return { h, w1 };
  };
  const buildMulti = workouts => L.buildLiftSummaries({
    workouts,
    stableIdOf: e => `${e.name}|${e.variantId ?? ''}`,
    liftKey: e => (e.variantId ? `${e.name}（${e.variantId}）` : e.name),
    resolveName: id,
    signedLoadOf: () => false,
    getActiveMetrics: () => ['weight', 'reps'],
  });

  t('按动作历史：同场同项目两张卡合成一场（场数、纪录点、PR 标按场）；别的做法不并进来；首场就排两行没有纪录', () => {
    // 防的错：C84 / gap-4#1 按卡算场 —— 「N 场」多算、同一天两个点、同场两行都标 PR、首场第二张卡拿第一张当历史「破纪录」
    const { h, w1 } = multi();
    const lifts = buildMulti([w1, h]);
    const bench = lifts.find(l => l.key === '卧推');
    assert.deepEqual(bench.sessions.map(s => [s.workoutId, s.exerciseIds, s.records[0] ?? null]), [['h', ['h1'], null], ['w1', ['a', 'b'], 'weight']]);
    assert.equal(bench.sessions[1].sets.length, 2);
    assert.deepEqual(bench.sessions[1].top, { kg: 105, reps: 3 });
    assert.deepEqual(L.trendPoints(bench.sessions, 'weight').map(p => p.pr), [false, true]);
    assert.deepEqual(lifts.find(l => l.key === '卧推（哑铃）').sessions.map(s => s.exerciseIds), [['c']]);
    const w0 = W('w0', ago(1), '', [C('a', '卧推', [st(100, 5), st(100, 5)]), C('b', '卧推', [st(105, 3)])]);
    const first = buildMulti([w0])[0];
    assert.equal(first.sessions.length, 1);
    assert.deepEqual(first.sessions[0].records, []);
    assert.equal(L.trendPoints(first.sessions, 'weight').some(p => p.pr), false);
  });

  t('刊末页：同一项目两张卡只出一枚牌，和按动作历史那场的纪录同一种', () => {
    // 防的错：C84 刊末页同一动作出两枚牌（105 一枚、102.5×5 的 1RM 又一枚）
    const { h, w1 } = multi();
    const r = pr([h], w1, { keyOf: e => (e.variantId ? `${e.name}（${e.variantId}）` : e.name) });
    assert.deepEqual(r.stamps.map(s => [s.exercise, s.kind, s.prev, s.next]), [['卧推', 'weight', 100, 105]]);
    assert.equal(r.extraCount, 0);
    assert.equal(r.stamps[0].kind, buildMulti([w1, h]).find(l => l.key === '卧推').sessions[1].records[0]);
  });

  t('训练中 PB 标：同一项目几张卡合起来只标一行（纪录在别的卡上就不标这张；并列标卡序在前的）', () => {
    // 防的错：C84 训练中两张卡各自和历史比，两张都亮 PB
    const pool = { rule: L.R.prRuleFor(['weight', 'reps'], false, false, []), history: [{ kg: 100, reps: 5, gym: '' }], gym: '' };
    const strip = c => L.R.prSetsOf(c, '', false).map(({ at: _a, ...x }) => x);
    const at = (own, before, after) => L.R.recordAtAmong(pool.rule, pool.history, L.R.prSetsOf(own, '', false), { before: before.flatMap(strip), after: after.flatMap(strip) }, '');
    const A = C('a', '卧推', [st(105, 3)]);
    const B = C('b', '卧推', [st(102.5, 5)]);
    assert.deepEqual([at(A, [], [B]), at(B, [A], [])], [0, -1]);
    const B2 = C('b', '卧推', [st(60, 10), st(107.5, 1)]);
    assert.deepEqual([at(A, [], [B2]), at(B2, [A], [])], [-1, 1]);
    const B3 = C('b', '卧推', [st(105, 3)]);
    assert.deepEqual([at(A, [], [B3]), at(B3, [A], [])], [0, -1]);
    assert.equal(L.R.recordAtAmong(pool.rule, pool.history, L.R.prSetsOf(B, '', false), undefined, ''), 0, 'no peers: as before');
  });

  t('PR：记次数的动作里次数为 0 的组不算举起来了（120×0 不落牌、不当「最重」、不压住之后的 105×5）；不记次数的负重平板照按重量比', () => {
    // 防的错：C81 有数就入册的 120×0 被判成最大重量纪录，列表 / 目标的「最重」写 120，之后真正的 105×5 反而不算；
    // 修过头：一律要求次数 > 0，「重量 + 时长」的负重平板（次数本来就是 0）从此不出纪录
    const h = [W('h', ago(9), '', [exOf('卧推', [st(100, 5)])])];
    const zero = W('z', ago(5), '', [exOf('卧推', [st(120, 0)])]);
    assert.equal(pr(h, zero).stamps.length, 0);
    const lift = L.buildLiftSummaries({
      workouts: [...h, zero], stableIdOf: e => e.name, liftKey: e => e.name, resolveName: id, signedLoadOf: () => false, getActiveMetrics: () => ['weight', 'reps'],
    })[0];
    assert.equal(lift.best.weight.value, 100);
    assert.equal(lift.sessions[1].top, null);
    const r = pr([...h, zero], W('n', ago(0), '', [exOf('卧推', [st(105, 5)])]));
    assert.deepEqual([r.stamps[0]?.kind, r.stamps[0]?.prev], ['weight', 100]);
    const plank = { getActiveMetrics: () => ['weight', 'duration'] };
    const p = pr([W('h', ago(9), '', [exOf('负重平板', [st(30, 0, { duration: 60 })])])], W('n', ago(0), '', [exOf('负重平板', [st(35, 0, { duration: 60 })])]), plank);
    assert.equal(p.stamps[0]?.kind, 'weight');
  });

  t('刊末页「比上次」：记次数的动作不拿次数为 0 的组当这场最好的一组', () => {
    // 防的错：C81 在「比上次」里重现 —— 本场 [120×0, 100×6] 写成「120×0 比上次 100×5」
    const last = exOf('卧推', [st(100, 5)]);
    const got = L.vsLastSession([exOf('卧推', [st(120, 0), st(100, 6)])], {
      keyOf: e => e.name, findLast: () => ({ ex: last, workout: { id: 'w0', date: '', exercises: [] } }),
      ruleOf: () => L.R.prRuleFor(['weight', 'reps'], false, false, []), gym: '',
    });
    assert.deepEqual(got[0].now, { kg: 100, reps: 6 });
  });

  t('PR：kg、lb 各打一位小数，跨单位手打同一个重量不算纪录；单边加一片 0.25 lb 小片照算', () => {
    // 防的错：C83 容差 0.01 kg 比一位小数的换算差小 —— 换个单位把上次的重量原样打一遍，就落最大重量 / 单组容量的牌；
    // 修过头：容差放到挡掉真实的最小加重
    const rule = L.R.prRuleFor(['weight', 'reps'], false, false, []);
    const P = (kg, reps) => ({ kg, reps, gym: '' });
    const kinds = (h, c) => L.R.findRecords(rule, h, c, '').map(x => x.kind);
    assert.deepEqual(kinds([P(100, 5)], [P(220.5 / K, 5)]), []);
    assert.deepEqual(kinds([P(225 / K, 10)], [P(102.06, 10)]), []);
    assert.deepEqual(kinds([P(225 / K, 5)], [P(102.1, 5)]), []);
    assert.deepEqual(kinds([P(102.0, 5)], [P(225 / K, 5)]), []);
    assert.equal(kinds([P(260, 1)], [P(262.5, 1)])[0], 'weight');
    assert.equal(kinds([P(10, 10)], [P(10 + 0.25 / K, 10)])[0], 'weight');
  });

  const sumOf = (workouts, metrics) =>
    L.buildLiftSummaries({ workouts, stableIdOf: e => e.name, liftKey: e => e.name, resolveName: id, signedLoadOf: () => false, getActiveMetrics: () => metrics })[0];

  t('PR：平板支撑（只记时长）60 → 90 秒落「最长」牌、历史点同一结论；以前没记过时长不算', () => {
    // 防的错：C85 只记时长的动作刊末页永远不落牌、训练中不标 PB，历史图上却标着 PR
    const plank = { getActiveMetrics: () => ['duration'] };
    const h = [W('h', ago(9), '', [exOf('平板支撑', [st(0, 0, { duration: 60 })])])];
    const n = W('n', ago(0), '', [exOf('平板支撑', [st(0, 0, { duration: 90 })])]);
    const r = pr(h, n, plank);
    assert.deepEqual([r.stamps[0]?.kind, r.stamps[0]?.prev, r.stamps[0]?.next, r.stamps[0]?.unitLabel], ['duration', 60, 90, '']);
    assert.deepEqual(L.trendPoints(sumOf([...h, n], ['duration']).sessions, 'duration').map(p => p.pr), [false, true]);
    assert.equal(pr([W('h', ago(9), '', [exOf('平板支撑', [st(0, 0, { duration: 0 })])])], n, plank).stamps.length, 0);
  });

  t('自建记录项按方向比：越小越好取最小、纪录线往下走；只记录不比的没有最好、不标纪录', () => {
    // 防的错：自建项一律按越大越好 —— 配速、心率这类数变大了反倒标 PR、「最佳」卡写着最差的一次
    const M = ['custom_配速'];
    L.AP.writeAppPrefs({ metricDefs: { custom_配速: { dir: 'down' } } }, 1);
    const run = (wid, d, ...vs) => W(wid, ago(d), '', [exOf('跑步', vs.map(v => st(0, 0, { custom_配速: v })), { category: 'CARDIO' })]);
    const lift = sumOf([run('a', 30, 6, 5.8), run('b', 20, 5.5), run('c', 10, 5.9)], M);
    const k = 'custom_配速';
    assert.deepEqual(lift.sessions.map(s => L.sessionMetric(s, k, 'down')), [5.8, 5.5, 5.9], '一场里取最小的那组');
    assert.deepEqual(lift.sessions.map(s => L.sessionMetric(s, k, 'up')), [6, 5.5, 5.9]);
    const down = L.trendPoints(lift.sessions, k, 'down');
    assert.deepEqual(down.map(p => [p.best, p.pr]), [[5.8, false], [5.5, true], [5.5, false]]);
    assert.deepEqual(L.trendPoints(lift.sessions, k, 'up').map(p => [p.best, p.pr]), [[6, false], [6, false], [6, false]]);
    assert.deepEqual(L.trendPoints(lift.sessions, k, 'none').map(p => p.pr), [false, false, false]);
    assert.equal(L.metricBest(lift.sessions, k, 'down').v, 5.5);
    assert.equal(L.metricBest(lift.sessions, k, 'up').v, 6);
    assert.equal(L.metricBest(lift.sessions, k, 'none'), null);
    assert.deepEqual([L.hasBest(lift, k, 'down'), L.hasBest(lift, k, 'none')], [true, false]);
    L.AP.writeAppPrefs(undefined, 0);
  });

  const withDef = (dir, fn) => {
    L.AP.writeAppPrefs({ metricDefs: { custom_用时: { dir, unit: '秒' } } }, 1);
    try {
      fn();
    } finally {
      L.AP.writeAppPrefs(undefined, 0);
    }
  };
  const timed = (wid, d, ...vs) => W(wid, ago(d), '', [exOf('腿屈伸', vs.map(v => st(0, 0, { custom_用时: v })))]);
  const UT = { getActiveMetrics: () => ['custom_用时'] };

  t('PR：只开自建项的动作按方向判 —— 越小越好 30 → 26 → 22 后两场落牌、32 不落；只记录不比的不判；记 0 算有值、没记不算', () => {
    // 防的错：J-03 详情按方向标 PR，组行 / 刊末页 / 热力图都不认；越小越好的项把「没记」当 0 就永远是纪录
    withDef('down', () => {
      const a = timed('a', 30, 30), b = timed('b', 20, 26), c = timed('c', 10, 22);
      const hit = pr([a], b, UT).stamps[0];
      assert.deepEqual([hit?.kind, hit?.prev, hit?.next, hit?.unitLabel], ['custom_用时', 30, 26, '']);
      assert.equal(pr([a, b], c, UT).stamps[0]?.kind, 'custom_用时');
      assert.equal(pr([a, b], timed('c', 10, 32), UT).stamps.length, 0);
      assert.deepEqual(sumOf([a, b, c], ['custom_用时']).sessions.map(s => s.records), [[], ['custom_用时'], ['custom_用时']]);
      assert.equal(pr([a], timed('z', 5, 0), UT).stamps[0]?.next, 0, '记了 0');
      assert.equal(pr([a], W('n', ago(5), '', [exOf('腿屈伸', [st(0, 8)])]), UT).stamps.length, 0, '没记这一项');
      assert.equal(L.stampsInUnit([hit], 'lbs')[0].next, 26, '不是重量，不换算');
      assert.equal(L.R.recordAtAmong(L.R.prRuleFor(['custom_用时'], false, false, []), L.R.prSetsOf(a.exercises[0], '', false), L.R.prSetsOf(b.exercises[0], '', false), undefined, ''), 0, '训练中组行');
      const vs = L.vsLastSession(c.exercises, {
        keyOf: e => e.name, findLast: () => ({ ex: b.exercises[0], workout: b }),
        ruleOf: () => L.R.prRuleFor(['custom_用时'], false, false, []), gym: '',
      });
      assert.equal(vs.length, 1, '刊末页「比上次」列得出来');
      assert.equal(L.LDS.metricsTail(vs[0].now, ['custom_用时'], 'kg', 'cn'), '用时 22 秒');
      assert.equal(L.LDS.recordLabel('custom_用时', 'cn'), '用时');
    });
    withDef('up', () => {
      assert.equal(pr([timed('a', 30, 30)], timed('b', 20, 32), UT).stamps[0]?.kind, 'custom_用时');
      assert.equal(pr([timed('a', 30, 30)], timed('b', 20, 26), UT).stamps.length, 0);
    });
    withDef('none', () => {
      assert.equal(pr([timed('a', 30, 30)], timed('b', 20, 26), UT).stamps.length, 0);
      assert.equal(pr([timed('a', 30, 30)], timed('b', 20, 36), UT).stamps.length, 0);
    });
  });

  t('特别关注：自建项按方向出最好成绩；只记录不比的写最近一次、不报破纪录', () => {
    // 防的错：J-01 越小越好的项把最差的一次当「最好成绩」，还报「刚破纪录」
    const ws = [timed('a', 30, 30), timed('b', 20, 26), timed('c', 10, 32)];
    withDef('down', () => {
      const f = L.featuredStats(sumOf(ws, ['custom_用时']), 'custom_用时');
      assert.deepEqual([f.best, f.first, f.prCount], [26, 30, 1]);
    });
    withDef('none', () => {
      const f = L.featuredStats(sumOf(ws, ['custom_用时']), 'custom_用时');
      assert.deepEqual([f.best, f.first, f.prCount, f.lastPrTs], [32, 32, 0, null]);
    });
  });

  t('PR：距离、速度按显示精度比 —— mi 下原样重打的换算零头不算纪录，km 下 5.0 → 5.1 仍算', () => {
    // 防的错：M-01 mi 显示下把 3.11 原样打一遍，库里的 km 从 5 变 5.00506，落「3.11 → 3.11 最远 mi」的牌
    const M = ['duration', 'distance'];
    const run = (km, d) => W(`r${d}`, ago(d), '', [exOf('跑步机', [st(0, 0, { distance: km, duration: 1800 })], { category: 'CARDIO' })]);
    const kinds = (a, b) => pr([run(a, 9)], run(b, 0), { getActiveMetrics: () => M }).stamps.map(s => s.kind);
    L.AP.writeAppPrefs({ distUnit: 'mi' }, 1);
    try {
      const back = L.distFromDisplay('distance', 3.11);
      assert.ok(back > 5.005);
      assert.deepEqual(kinds(5, back), []);
      assert.deepEqual(kinds(5, L.distFromDisplay('distance', 3.12)), ['distance']);
    } finally {
      L.AP.writeAppPrefs(undefined, 0);
    }
    assert.deepEqual(kinds(5, 5.1), ['distance']);
  });

  t('特别关注：并回 / 并入之后两个键指到同一个动作，只剩一张卡', () => {
    // 防的错：J-05 同一个动作两张一模一样的卡，白占一个名额
    const lifts = [{ stableId: 'sq|', ids: ['sq|'] }, { stableId: 'bp|', ids: ['bp|'] }];
    const canon = k => (k === 'sq|v_pause' ? 'sq|' : k);
    assert.deepEqual(L.featuredIds(lifts, canon, ['sq|', 'bp|', 'sq|v_pause']), ['sq|', 'bp|']);
  });

  t('PR：跑步机定 5 km 越跑越快落「最快」、定 30 分钟跑更远落「最远」；跑慢了、跑短了不算，时长变长不再标纪录', () => {
    // 防的错：gap-5#4 有氧只按「越大越好」比 —— 定距离越跑越快永远不算进步，跑慢了（时长变长）反倒在历史图上标 PR；
    // 详情图默认看时长 / 距离，进步看不出来
    const M = ['duration', 'distance'];
    const cardio = { getActiveMetrics: () => M };
    const run = (wid, d, km, min) => W(wid, ago(d), '', [exOf('跑步机', [st(0, 0, { distance: km, duration: min * 60 })], { category: 'CARDIO' })]);
    const ws = [run('a', 40, 5, 30), run('b', 30, 5, 28), run('c', 20, 5, 26), run('d', 10, 5, 32)];
    assert.equal(pr(ws.slice(0, 2), ws[2], cardio).stamps[0]?.kind, 'speed');
    assert.equal(pr(ws.slice(0, 3), ws[3], cardio).stamps.length, 0);
    const lift = sumOf(ws, M);
    assert.deepEqual(L.chartMetricsFor(lift, M), ['speed', 'duration', 'distance']);
    assert.deepEqual(L.chartMetricsFor(lift, ['duration', 'distance', 'speed']), ['speed', 'duration', 'distance'], '记了速度也排第一');
    assert.deepEqual(L.trendPoints(lift.sessions, 'speed').map(p => p.pr), [false, true, true, false]);
    assert.deepEqual(L.trendPoints(lift.sessions, 'duration').map(p => p.pr), [false, false, false, false]);
    assert.equal(L.featuredStats(lift, 'speed').prCount, 2);
    assert.deepEqual([L.hasBest(lift, 'duration'), L.hasBest(lift, 'speed'), L.hasBest(sumOf(ws, ['duration']), 'duration')], [false, true, true]);
    assert.equal(pr([run('a', 9, 5, 30)], run('n', 0, 5.5, 30), cardio).stamps[0]?.kind, 'distance');
    assert.equal(pr([run('a', 9, 5, 30)], run('n', 0, 3, 20), cardio).stamps.length, 0);
    assert.equal(pr([run('a', 9, 0, 30)], run('n', 0, 5, 30), cardio).stamps.length, 0, '以前没记距离');
  });

  t('PR：椭圆机（有氧默认记时长 + 距离）从没填过距离：按时长比，图、纪录卡、特别关注照常有；填过距离才改看均速', () => {
    // 防的错：D5 审查 —— 只看记录项配置就派生均速、把时长踢出纪录，只记时长的有氧（椭圆机、划船机）
    // 详情图空白、纪录卡一张没有、列表大数「—」、特别关注卡被滤掉，从此不会有任何纪录
    const M = ['duration', 'distance'];
    const ell = (wid, d, min, km = 0) => W(wid, ago(d), '', [exOf('椭圆机', [st(0, 0, { duration: min * 60, distance: km })], { category: 'CARDIO' })]);
    const ws = [ell('a', 30, 20), ell('b', 20, 25), ell('c', 10, 30)];
    const lift = sumOf(ws, M);
    assert.deepEqual(L.chartMetricsFor(lift, M), ['duration', 'distance']);
    assert.equal(L.hasBest(lift, 'duration'), true);
    assert.deepEqual(L.trendPoints(lift.sessions, 'duration').map(p => p.pr), [false, true, true]);
    assert.equal(L.featuredStats(lift, 'duration')?.prCount, 2);
    assert.equal(pr(ws.slice(0, 2), ws[2], { getActiveMetrics: () => M }).stamps[0]?.kind, 'duration');
    const sets = ws.flatMap(w => w.exercises.flatMap(e => L.R.prSetsOf(e, '', false)));
    assert.deepEqual(L.R.prRuleFor(M, false, false, sets).cardio, ['duration']);
    // 有一场填了距离：按记了距离的动作看（均速排第一，时长不再算纪录）
    const withKm = [...ws, ell('d', 5, 30, 4)];
    assert.equal(L.chartMetricsFor(sumOf(withKm, M), M)[0], 'speed');
    assert.equal(L.hasBest(sumOf(withKm, M), 'duration'), false);
  });

  t('刊末页「比上次」：有氧按距离挑这场最好的一组，带上时长、距离，写成「30:00 5 km」', () => {
    // 防的错：C85 跑步机的组重量、次数都是 0，「比上次」挑不出组，整行不列
    const M = ['duration', 'distance'];
    const last = exOf('跑步机', [st(0, 0, { distance: 5, duration: 1800 })]);
    const got = L.vsLastSession([exOf('跑步机', [st(0, 0, { distance: 3, duration: 1200 }), st(0, 0, { distance: 5, duration: 1680 })])], {
      keyOf: e => e.name, findLast: () => ({ ex: last, workout: { id: 'w0', date: '', exercises: [] } }),
      ruleOf: () => L.R.prRuleFor(M, false, false, L.R.prSetsOf(last, '', false)), gym: '',
    });
    assert.deepEqual(got[0].now, { kg: 0, reps: 0, duration: 1680, distance: 5, speed: (5 * 3600) / 1680 });
    assert.equal(L.LDS.metricsTail(got[0].last, M, 'kg', 'cn'), '30:00 5 km');
  });
}

// ── 逐场纪录改累计式、汇总全 App 共用一份（审查 C36 / scale-perf#2）────────────
{
  // 神谕：改累计式之前那份朴素的 findRecords，原样冻结在这里（每场把此前全部组从头扫一遍）
  const TOL = 0.1;
  const maxBy = (xs, f) => xs.reduce((b, x) => (b === undefined || f(x) > f(b) ? x : b), undefined);
  const oracle = (rule, history, current, gym) => {
    const g = gym ?? '';
    const past = history.filter(s => (rule.machine || (rule.signed && s.kg < 0) ? s.gym === g : true));
    const now = current.filter(s => s.reps > 0 || s.kg !== 0 || s.sec > 0 || s.km > 0 || s.kmh > 0);
    if (!past.length || !now.length) return [];
    const hits = [];
    // 距离、速度按写出来的两位小数比（默认公里）
    const cv = (s, k) => (k === 'duration' ? s.sec : L.roundShown(k, k === 'distance' ? s.km : s.kmh));
    const tolC = { distance: 0.005, speed: 0.005, duration: 0.5 };
    for (const k of rule.cardio) {
      const prev = Math.max(0, ...past.map(s => cv(s, k)));
      const best = maxBy(now, s => cv(s, k));
      if (prev > 0 && cv(best, k) > prev + tolC[k]) hits.push({ kind: k, prev, next: cv(best, k), at: best.at });
    }
    const sorted = () => hits.sort((a, b) => L.R.recordRank(a.kind) - L.R.recordRank(b.kind));
    if (!rule.tracksWeight) {
      if (rule.tracksReps) {
        const prev = Math.max(...past.map(s => s.reps));
        const best = maxBy(now, s => s.reps);
        if (best.reps > prev) hits.push({ kind: 'reps', prev, next: best.reps, at: best.at });
      }
      return sorted();
    }
    const loadOf = s => (rule.signed ? Math.max(0, s.kg) : s.kg);
    const lifted = s => s.reps > 0 || !(rule.signed || rule.tracksReps);
    const pastW = past.filter(lifted);
    const nowW = now.filter(s => lifted(s) && s.kg > 0);
    if (pastW.length && nowW.length) {
      const prev = Math.max(...pastW.map(loadOf));
      const best = maxBy(nowW, loadOf);
      if (loadOf(best) > prev + TOL && (prev > 0 || rule.signed)) hits.push({ kind: 'weight', prev, next: loadOf(best), at: best.at });
    }
    if (!rule.signed) {
      const pastE = past.map(s => L.R.e1rmOf(s.kg, s.reps)).filter(v => v != null);
      const nowE = now.map(s => ({ s, v: L.R.e1rmOf(s.kg, s.reps) })).filter(x => x.v != null);
      if (pastE.length && nowE.length) {
        const prev = Math.max(...pastE);
        const best = maxBy(nowE, x => x.v);
        if (best.v > prev + TOL * (1 + best.s.reps / 30)) hits.push({ kind: 'e1rm', prev, next: best.v, at: best.s.at });
      }
    }
    const fresh = now.filter(c => c.reps > 0 && !past.some(p => p.kg >= c.kg - TOL && p.reps >= c.reps));
    if (fresh.length) {
      const c = fresh.reduce((b, x) => (x.kg > b.kg + TOL || (Math.abs(x.kg - b.kg) <= TOL && x.reps > b.reps) ? x : b));
      const prev = Math.max(0, ...past.filter(p => p.kg >= c.kg - TOL).map(p => p.reps));
      hits.push({ kind: 'reps', prev, next: c.reps, atKg: c.kg, at: c.at });
    }
    if (!rule.signed) {
      const vol = s => Math.max(0, s.kg) * s.reps;
      const prev = Math.max(...past.map(vol));
      const best = maxBy(now, vol);
      if (prev > 0 && vol(best) > prev + TOL * best.reps) hits.push({ kind: 'volume', prev, next: vol(best), at: best.at });
    }
    return sorted();
  };

  // 固定种子的随机数据：自由重量 / 器械（按馆）/ 带号（辅助负、负重正、0）/ 只记次数 / 不记次数，
  // 底稿行、递减递增档、0 次的组、TOL 附近的浮点噪声、跨单位手打（102.06 / 102.1）、同一天两场、输入乱序
  let seed = 23;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
  const pick = xs => xs[Math.floor(rnd() * xs.length)];
  const N_LIFT = 24;
  const metricsOf = i => (i % 6 === 0 ? ['reps'] : i % 6 === 1 ? ['weight', 'duration'] : i % 6 === 3 ? ['duration', 'distance'] : ['weight', 'reps']);
  const signedLift = i => i % 4 === 1 || i % 6 === 0;
  const machineLift = i => i % 3 === 2;
  const name = i => `动作${i}`;
  const idx = nm => Number(nm.slice(2));
  // 重量随场次慢慢往上走（纪录才会一直有人破）；三成照抄这个动作最近用过的重量再加一点噪声，专挑容差边上
  const recent = new Map();
  const kgOf = (i, progress) => {
    const used = recent.get(i) ?? [];
    if (used.length && rnd() < 0.35) return pick(used) + pick([0, 0.04, 0.099, 0.1, 0.101, -0.04]);
    let kg = Math.round((20 + 80 * progress + pick([-10, -5, 0, 0, 2.5, 5])) / 2.5) * 2.5;
    if (rnd() < 0.15) kg = Math.round(kg * K) / 10 / K * 10; // 按 lb 打的一位小数（102.06 一类）
    recent.set(i, [kg, ...used].slice(0, 6));
    return kg;
  };
  const mode = () => pick(['assisted', 'weighted', 'normal', undefined]);
  const set = (i, j, progress) => {
    const s = { id: `s${j}`, weight: kgOf(i, progress), reps: pick([0, 1, 3, 5, 5, 6, 8, 10, 12]), ...(signedLift(i) ? { bodyweightMode: mode() } : {}) };
    // 时长、距离（有氧 / 计时的纪录）：随机打，带容差边上的值；不记这些项的动作照样带着，判定不该看
    s.duration = pick([0, 600, 900, 900.4, 1200, 1500, 1800]) + Math.floor(rnd() * 600);
    s.distance = Math.round(rnd() * 1000) / 100 + pick([0, 0, 0.004, 0.006]);
    if (rnd() < 0.08) s.ghost = true;
    if (rnd() < 0.15) s.subSets = [{ weight: Math.max(0, s.weight + pick([-20, -10, 5])), reps: pick([0, 4, 8]), ...(signedLift(i) ? { bodyweightMode: mode() } : {}) }];
    return s;
  };
  const randomWorkouts = count => {
    const ws = [];
    for (let k = 0; k < count; k++) {
      const day = Math.floor(k * 0.8); // 每 5 场里约有一天练两场
      const exs = [];
      const n = 2 + Math.floor(rnd() * 4);
      for (let e = 0; e < n; e++) {
        const i = Math.floor(rnd() * N_LIFT);
        const sets = Array.from({ length: 1 + Math.floor(rnd() * 5) }, (_, j) => set(i, j, k / count));
        exs.push({ id: `w${k}e${e}`, name: name(i), category: 'STRENGTH', sets });
      }
      ws.push({ id: `w${k}`, date: new Date(NOW - (2000 - day) * DAY).toISOString(), gym: pick(['A', 'B', '', undefined]), exercises: exs });
    }
    // 打乱：WorkoutContext 是新的在前，导入 / 合并进来的不保证顺序
    for (let k = ws.length - 1; k > 0; k--) {
      const j = Math.floor(rnd() * (k + 1));
      [ws[k], ws[j]] = [ws[j], ws[k]];
    }
    return ws;
  };
  const params = {
    stableIdOf: e => e.name,
    liftKey: e => e.name,
    resolveName: nm => nm,
    signedLoadOf: e => signedLift(idx(e.name)),
    getActiveMetrics: nm => metricsOf(idx(nm)),
    gymScoped: e => machineLift(idx(e.name)),
  };

  t('逐场纪录：累计判定和逐场重判一模一样', () => {
    // 防的错：C36 把逐场重扫改成累计摘要时把口径改错（前沿查询漏了容差、辅助组进了全局分区、并列时先到先得变成后到）——
    // 历史纪录点、特别关注「刚破纪录」、热力图、刊末页 PB 牌会一起错
    const lifts = L.buildLiftSummaries({ workouts: randomWorkouts(600), ...params });
    const kinds = new Map();
    let sessions = 0;
    for (const lift of lifts) {
      const rule = L.R.prRuleFor(metricsOf(idx(lift.baseName)), lift.signed, lift.machine,
        lift.sessions.flatMap(s => s.cards.flatMap(c => L.R.prSetsOf(c, s.gym, lift.signed))));
      const hist = [];
      for (const s of lift.sessions) {
        const cur = s.cards.flatMap(c => L.R.prSetsOf(c, s.gym, lift.signed));
        const want = oracle(rule, hist, cur, s.gym);
        assert.deepEqual(s.records, want.map(h => h.kind), `${lift.key} ${s.workoutId}`);
        // prDetect / ExerciseCard 走的 findRecords：整份 RecordHit（prev / next / at / atKg）一样，换个馆判也一样
        for (const g of [s.gym, 'A', 'B', '']) assert.deepEqual(L.R.findRecords(rule, hist, cur, g), oracle(rule, hist, cur, g), `${lift.key} ${s.workoutId} @${g}`);
        for (const h of want) kinds.set(h.kind, (kinds.get(h.kind) ?? 0) + 1);
        hist.push(...cur);
        sessions++;
      }
    }
    assert.ok(sessions > 1500, `sessions ${sessions}`);
    // 数据得真把四种纪录都造出来，否则比对的是一堆空数组
    for (const k of ['weight', 'e1rm', 'reps', 'volume', 'distance', 'speed', 'duration']) assert.ok((kinds.get(k) ?? 0) > 5, `${k}: ${kinds.get(k)}`);
  });

  t('单个动作 8000 场的汇总耗时随场次线性涨', () => {
    // 防的错：C36 的根因退回来 —— 每场把此前全部组从头扫，单个动作 O(场次²)，2000 场切一次页要一秒。
    // 两边差 16 倍：累计式的比值在 16 上下，从头扫的过百，上限 40 离两头都远。
    // 500 场那边一次采样连跑 16 遍、两边交替取样，机器忙时受的干扰才对等
    const one = count =>
      Array.from({ length: count }, (_, k) => ({
        id: `p${k}`,
        date: new Date(NOW - (count - k) * DAY).toISOString(),
        exercises: [{ id: `p${k}e`, name: '动作2', category: 'STRENGTH', sets: Array.from({ length: 6 }, (_, j) => ({ id: `s${j}`, weight: 40 + Math.floor(rnd() * 120) / 2, reps: 1 + Math.floor(rnd() * 12) })) }],
      }));
    const p = { ...params, gymScoped: () => false };
    const time = (ws, reps) => {
      const t0 = performance.now();
      for (let k = 0; k < reps; k++) L.buildLiftSummaries({ workouts: ws, ...p });
      return (performance.now() - t0) / reps;
    };
    const few = one(500);
    const many = one(8000);
    time(few, 16); // 预热
    let tFew = Infinity;
    let tMany = Infinity;
    for (let r = 0; r < 5; r++) {
      tFew = Math.min(tFew, time(few, 16));
      tMany = Math.min(tMany, time(many, 1));
    }
    const ratio = tMany / tFew;
    assert.ok(ratio < 40, `t8000 / t500 = ${ratio.toFixed(1)}`);
  });

  t('做完的训练：进行中那场开 / 关、换了新数组但内容没变，都返回同一个数组（汇总不重算）', () => {
    // 防的错：C36 加第一个动作、冷启动接回进行中那场时 inProgress 翻转，过滤结果没变却换了新数组，全部历史整份重判
    const done = id => ({ id, date: ago(3), exercises: [{ id: `${id}e`, name: '卧推', sets: [{ id: 's', weight: 60, reps: 5 }] }] });
    const a = done('a'), b = done('b'), c = done('c');
    const fresh = { id: '新场id', date: ago(0), exercises: [{ id: 'x', name: '卧推', sets: [{ id: 's', weight: 60, reps: 5, ghost: true }] }] };
    const all = [fresh, a, b, c];
    const first = L.doneWorkoutsOf(all, undefined);
    assert.deepEqual(first.map(w => w.id), ['a', 'b', 'c']);
    assert.equal(L.doneWorkoutsOf(all, '新场id'), first);
    assert.equal(L.doneWorkoutsOf([...all], '新场id'), first);
    // 进行中那场有做完的组：在 all 里时要排除，不排除就是另一个结果
    const live = { ...fresh, exercises: [{ ...fresh.exercises[0], sets: [{ id: 's', weight: 60, reps: 5 }] }] };
    assert.equal(L.doneWorkoutsOf([live, a, b, c], live.id), first);
    assert.deepEqual(L.doneWorkoutsOf([live, a, b, c], undefined).map(w => w.id), ['新场id', 'a', 'b', 'c']);
    const b2 = { ...b };
    const changed = L.doneWorkoutsOf([fresh, a, b2, c], undefined);
    assert.notEqual(changed, first);
    assert.equal(changed[1], b2);
  });

  t('按动作汇总：只换星标 / 备注不重算，换了汇总真正用到的（liftKey、动作覆盖层）才重算', () => {
    // 防的错：scale-perf#2 拿整个 prefs 当缓存键，点星、存备注、特别关注每一下都把全部历史整份重判
    const ws = L.doneWorkoutsOf(randomWorkouts(20), undefined);
    const def = { id: 'd', name: { cn: '动作2', en: 'Lift 2' }, category: 'STRENGTH', resistance: 'stack', equipment: 'machine' };
    const prefs = {
      findExerciseDef: nm => (nm === '动作2' ? def : undefined),
      variantIdOf: () => undefined,
      liftKey: e => e.name,
      stableIdOf: e => e.name,
      resolveName: nm => nm,
      signedLoadOf: () => false,
      getActiveMetrics: () => ['weight', 'reps'],
      attrsOf: d => ({ equipment: d.equipment, resistance: d.resistance }),
      exerciseOverrides: {},
      starredExercises: {},
      exerciseNotes: {},
    };
    const out = L.liftSummariesFor(ws, prefs);
    assert.equal(out.find(l => l.key === '动作2').machine, true, 'gymScoped built from the library lookup');
    assert.equal(L.liftSummariesFor(ws, { ...prefs, starredExercises: { 动作2: 1 }, exerciseNotes: { 动作2: 'x' } }), out);
    assert.notEqual(L.liftSummariesFor(ws, { ...prefs, liftKey: e => e.name }), out);
    const again = L.liftSummariesFor(ws, prefs);
    assert.notEqual(L.liftSummariesFor(ws, { ...prefs, exerciseOverrides: {} }), again);
    // 防的错：有氧的记录项读首选项、getActiveMetrics 身份不变 —— 改了有氧记哪几项，比哪几种有氧纪录（prRuleFor）却还是旧的（审查 C85）
    const cached = L.liftSummariesFor(ws, prefs);
    assert.equal(L.liftSummariesFor(ws, prefs), cached);
    L.AP.writeAppPrefs({ cardioMetrics: ['duration'] }, 1);
    try {
      assert.notEqual(L.liftSummariesFor(ws, prefs), cached);
    } finally {
      L.AP.writeAppPrefs(undefined, 0);
    }
  });
}

// ── 热身区的卡（types.Exercise.warm）────────────────────────────────
t('热身卡：不进纪录和逐场数据、不算容量；底稿热身只抄热身、正式只抄正式', () => {
  const C = (id, name, sets, warm) => ({ id, name, category: 'STRENGTH', sets: sets.map(([weight, reps], i) => ({ id: `${id}${i}`, weight, reps })), ...(warm ? { warm: true } : {}) });
  const W = (id, date, exs) => ({ id, date, exercises: exs });
  const vOf = e => e.variantId;
  // 新的在前。w2：卧推热身 40、正式 80；w1：只有正式 75；w0：只当热身做过的绕环
  const ws = [
    W('w2', '2026-11-20T10:00:00Z', [C('h', '卧推', [[40, 10], [50, 5]], true), C('f', '卧推', [[80, 5]])]),
    W('w1', '2026-11-10T10:00:00Z', [C('f1', '卧推', [[75, 5]])]),
    W('w0', '2026-11-01T10:00:00Z', [C('r', '绕环', [[0, 20]], true), C('h0', '卧推', [[90, 1]], true)]),
  ];
  assert.deepEqual(L.R.prSetsOf(ws[0].exercises[0], '', false), [], '热身卡的组不参与任何纪录比较');
  assert.equal(L.R.prSetsOf(ws[0].exercises[1], '', false).length, 1);
  const lifts = L.buildLiftSummaries({
    workouts: ws,
    stableIdOf: e => e.name,
    liftKey: e => e.name,
    resolveName: n => n,
    signedLoadOf: () => false,
    getActiveMetrics: () => ['weight', 'reps'],
  });
  assert.deepEqual(lifts.map(l => l.key), ['卧推'], '只当热身做过的动作不出现在纪录里');
  const bench = lifts[0];
  assert.deepEqual(bench.sessions.map(s => s.workoutId), ['w1', 'w2'], 'w0 那场卧推只有热身卡：不算一场');
  assert.equal(bench.best.weight.value, 80, '热身区里的 90 不是最佳');
  assert.deepEqual(bench.sessions[1].exerciseIds, ['f']);
  // 结束训练的 PB 牌：热身卡里比历史重的不触发
  const pr = L.detectPRs({ resolveName: n => n, keyOf: e => e.name, isSigned: () => false, gymScoped: () => false, getActiveMetrics: () => ['weight', 'reps'], unitLabel: 'kg', history: [ws[1]], session: W('now', '2026-11-25T10:00:00Z', [C('x', '卧推', [[100, 1]], true)]) });
  assert.equal(pr.stamps.length, 0);
  // 底稿
  const last = (warm, skip) => L.findLastIn(ws, n => n, vOf, '卧推', '', skip, undefined, undefined, warm);
  assert.deepEqual(last(true).exs.map(e => e.id), ['h'], '热身卡抄上一次的热身卡');
  assert.deepEqual(last(false).exs.map(e => e.id), ['f'], '正式卡不把热身的 40 / 50 合进底稿');
  assert.deepEqual(last(true, 'w2').exs.map(e => e.id), ['h0'], 'w1 没做热身：跳过它找更早的热身');
  assert.equal(L.findLastIn(ws, n => n, vOf, '绕环', ''), null, '只当热身做过的，加到正式区没有底稿');
  assert.equal(L.findLastIn(ws.slice(1, 2), n => n, vOf, '卧推', '', undefined, undefined, undefined, true), null, '没当热身做过：不借正式组的重量');
});
