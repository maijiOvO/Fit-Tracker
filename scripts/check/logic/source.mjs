/** 底稿和「上次」抄哪一场、哪几张卡 */
import assert from 'node:assert/strict';
import { t } from '../harness.mjs';
import { L } from './_env.mjs';
import { ago } from './_fixtures.mjs';

// ── 底稿抄哪一场（换馆重量 A）────────────────────────────────────────
t('底稿来源：本馆优先，本馆没练过退回最近一次；没标馆取最近；跳过只有底稿的、跳过指定那场', () => {
  const ex = (name, sets, variantId) => ({ id: `${name}${variantId ?? ''}`, name, category: 'STRENGTH', variantId, sets });
  const done = w => ({ id: 's', weight: w, reps: 10 });
  const ghost = w => ({ id: 'g', weight: w, reps: 10, ghost: true });
  const W = (id, gym, exs) => ({ id, gym, date: '', exercises: exs });
  // 新的在前
  const ws = [
    W('w_ghost', 'A', [ex('推肩', [ghost(99)])]),
    W('w_b', 'B', [ex('推肩', [done(23)])]),
    W('w_a', 'A', [ex('推肩', [done(40)])]),
    W('w_a_old', 'A', [ex('推肩', [done(35)])]),
  ];
  const id = s => s;
  // 交替成员的标签：不同名的只按名字（这几条防不同名搭配的口径被同名组的修法带偏）
  const nm = e => e.name;
  const vOf = e => e.variantId;
  assert.equal(L.findLastIn(ws, id, vOf, '推肩', null, undefined, 'A').workout.id, 'w_a', 'same gym first');
  assert.equal(L.findLastIn(ws, id, vOf, '推肩', null, undefined, 'B').workout.id, 'w_b');
  assert.equal(L.findLastIn(ws, id, vOf, '推肩', null, undefined, 'C').workout.id, 'w_b', 'never trained at C → latest anywhere');
  assert.equal(L.findLastIn(ws, id, vOf, '推肩').workout.id, 'w_b', 'no gym → latest');
  assert.equal(L.findLastIn(ws, id, vOf, '推肩', null, 'w_a', 'A').workout.id, 'w_a_old', 'skipWorkoutId');
  assert.equal(L.findLastIn(ws, id, vOf, '深蹲'), null);
  // 连带交替搭档：上一次单练了，也要找到更早那次交替做的那场（2026-11-02 用户指出）；只在组里但没搭档的、只有底稿的不算
  const alt = (name, g, sets) => ({ ...ex(name, sets), altGroup: g });
  const wa = [
    W('solo_last', 'A', [ex('举腿', [done(0)])]),
    W('alt_ghost', 'A', [alt('举腿', 'g2', [ghost(0)]), alt('卷腹', 'g2', [done(0)])]),
    W('alt_ok', 'A', [alt('卷腹', 'g1', [done(0)]), alt('举腿', 'g1', [done(0)])]),
    W('lonely', 'A', [alt('举腿', 'g0', [done(0)])]),
  ];
  assert.equal(L.findLastAltGroup(wa, id, '举腿').workout.id, 'alt_ok', 'skip the solo session and the ghost-only one');
  assert.equal(L.findLastAltGroup(wa.filter(w => w.id !== 'alt_ok'), id, '举腿'), null, 'a group with no other member does not count');
  assert.equal(L.findLastAltGroup(wa, id, '深蹲'), null);
  // 做法：'' = 标准做法，别的做法不算
  const wv = [W('v1', 'A', [ex('推肩', [done(30)], 'wide')]), W('v0', 'A', [ex('推肩', [done(20)])])];
  assert.equal(L.findLastIn(wv, id, vOf, '推肩', '', undefined, 'A').workout.id, 'v0');
  assert.equal(L.findLastIn(wv, id, vOf, '推肩', 'wide', undefined, 'A').workout.id, 'v1');
  assert.equal(L.findLastIn(wv, id, vOf, '推肩', null, undefined, 'A').workout.id, 'v1', 'null = any variant');
  // 名字按 resolveName 认（改过名的动作）
  assert.equal(L.findLastIn([W('r', 'A', [ex('旧名', [done(10)])])], n => (n === '旧名' ? '新名' : n), vOf, '新名').workout.id, 'r');
});

// ── 左右分记（§12.10：同一动作的两个做法 + 动作组合）：成员按「名字（做法）」认（审查 C103 / gap-4#2 / gap-4#3）──────────
const lrFixture = () => {
  const id = s => s;
  const vOf = e => e.variantId;
  const lbl = e => (e.variantName ? `${e.name}（${e.variantName}）` : e.name);
  const S = (w, r) => ({ id: `${w}x${r}`, weight: w, reps: r });
  const C = (cid, name, v, vn, sets, g) => ({ id: cid, name, category: 'STRENGTH', ...(v ? { variantId: v, variantName: vn } : {}), sets, ...(g ? { altGroup: g } : {}) });
  const W = (wid, days, exs) => ({ id: wid, gym: '', date: ago(days), exercises: exs });
  const curl = (cid, v, sets, g) => C(cid, '哑铃弯举', v, v === 'L' ? '左' : v === 'R' ? '右' : '中', sets, g);
  const w_lr = W('w_lr', 10, [curl('lr_l', 'L', [S(12, 10)], 'g1'), curl('lr_r', 'R', [S(14, 8)], 'g1')]);
  const w_r = W('w_r', 2, [curl('r_solo', 'R', [S(15, 8)])]);
  const w_bf = W('w_bf', 5, [C('bf_b', '卧推', 'wide', '宽握', [S(30, 10)], 'g2'), C('bf_f', '哑铃飞鸟', '', '', [S(10, 12)], 'g2')]);
  const w_bench = W('w_bench', 1, [C('bench', '卧推', '', '', [S(60, 5)])]);
  return { id, vOf, lbl, S, C, W, curl, w_lr, w_r, w_bf, w_bench };
};

t('连带交替搭档：同名成员按做法占位，「左 ⇄ 右」不塌成「右 ⇄ 右」；不同名组照旧（审查 C103）', () => {
  // 防的错：搭档只按名字认，点「右」时搭档也按名字找底稿、本场已有也按名字判，连带进来是「右 ⇄ 右」
  const { id, vOf, lbl, w_lr, w_r, w_bf, w_bench } = lrFixture();
  const ws = [w_bench, w_r, w_bf, w_lr];
  const hit = L.findLastAltGroup(ws, id, '哑铃弯举');
  const shape = ps => ps.map(p => [p.member.id, p.self, p.byVariant]);
  const R = { name: '哑铃弯举', variantId: 'R', variantName: '右' };
  const Lf = { name: '哑铃弯举', variantId: 'L', variantName: '左' };
  assert.deepEqual(shape(L.altPartners(hit, R, id, lbl)), [['lr_l', false, true], ['lr_r', true, true]]);
  assert.equal(L.findLastIn(ws, id, vOf, '哑铃弯举', 'L').ex.sets[0].weight, 12, '搭档「左」抄左自己的数');
  assert.equal(L.findLastIn(ws, id, vOf, '哑铃弯举', 'R').ex.sets[0].weight, 15, '交替之后单练过右：右抄 15');
  assert.deepEqual(shape(L.altPartners(hit, Lf, id, lbl)), [['lr_l', true, true], ['lr_r', false, true]]);
  const M = { name: '哑铃弯举', variantId: 'M', variantName: '中' };
  assert.deepEqual(L.altPartners(hit, M, id, lbl).filter(p => p.self).map(p => p.member), [hit.ex], '做法不在组里：占 altHit.ex 的位置');
  // 点母行（没指定做法）带同名组：新卡用组里第一个同名成员的做法。防的错：按上一次的做法建（上次练的是标准 / 中），
  // 落进上面那条兜底，建出「中 ⇄ 右」，左没了，结束后清单还多收一条
  assert.equal(L.altSelfVariant(hit, '哑铃弯举', id, vOf), 'L');
  const bh = L.findLastAltGroup(ws, id, '卧推');
  assert.equal(L.altSelfVariant(bh, '卧推', id, vOf), undefined, '不同名组：不指定，照旧按上一次');
  assert.deepEqual(shape(L.altPartners(bh, { name: '卧推' }, id, lbl)), [['bf_b', true, false], ['bf_f', false, false]], '不同名组：标准卧推占宽握那张，飞鸟不按做法');
});

t('计划开练：同名两行对上次的左 / 右；「卧推、深蹲、卧推」不把两段卧推并成一组；单行和不同名组同现状（审查 gap-4#3）', () => {
  // 防的错：每行都取上一场第一张同名卡、同名的几行拿到同一个组键 —— 情形 A 开出来是「左 ⇄ 左」，情形 B 两段卧推被并成动作组合、计划顺序丢了
  const { id, vOf, lbl, S, W, curl, w_lr, w_bf, w_bench } = lrFixture();
  const picks = (names, ws) => L.planRowPicks(names, ws, id, vOf, n => L.findLastIn(ws, id, vOf, n, null));
  const groupsOf = ps => ps.map(p => (p.group ? 'G' : '-')).join('');
  const lr = ['哑铃弯举', '哑铃弯举'];
  const a = picks(lr, [w_lr]);
  assert.deepEqual(a.map(p => p.variantId), ['L', 'R']);
  assert.equal(groupsOf(a), 'GG');
  assert.equal(a[0].group, a[1].group);
  const wl = W('w_l', 1, [curl('l_solo', 'L', [S(13, 10)])]);
  const a2 = picks(lr, [wl, w_lr]);
  assert.deepEqual([a2.map(p => p.variantId), groupsOf(a2)], [['L', 'R'], 'GG'], '交替之后单练过左');
  const sep = W('w_sep', 1, [curl('s_l', 'L', [S(12, 10)]), curl('s_r', 'R', [S(14, 8)])]);
  const a3 = picks(lr, [sep]);
  assert.deepEqual([a3.map(p => p.variantId), groupsOf(a3)], [['L', 'R'], '--'], '没交替做过、上一场左右两张卡');
  const a4 = picks([...lr, '哑铃弯举'], [w_lr]);
  assert.deepEqual([a4.map(p => p.variantId), groupsOf(a4)], [['L', 'R', 'R'], 'GG-'], '三行：第三行对到同一张旧卡，不进组');
  assert.equal(groupsOf(picks(['卧推', '深蹲', '卧推'], [w_bf])), '---', '情形 B');
  assert.equal(groupsOf(picks(['卧推', '哑铃飞鸟', '卧推'], [w_bf])), 'GG-', '计划里带飞鸟');
  assert.deepEqual(picks(['卧推'], [w_bench, w_bf]), [{}], '单行：不指定做法、不成组，同现状');
});

t('底稿来源：命中那场同项目的几张卡按卡序都收进来（别的做法不收）；只铺一张抄合起来的，铺几张一一对应', () => {
  // 防的错：gap-4#1 只抄第一张（并入后热身卡 40×10、60×8 顶掉正式组 80×5×3）；
  // 也防本批修法自己的回归：计划排两行开练时每行各铺出全部组、行数翻倍
  const C = (id, sets, variantId) => ({ id, name: '卧推', category: 'STRENGTH', sets, ...(variantId ? { variantId } : {}) });
  const S = (w, r) => ({ id: `${w}x${r}`, weight: w, reps: r });
  const w = { id: 'p', date: ago(2), gym: '', exercises: [
    C('a', [S(40, 10), S(60, 8)]), C('x', [S(30, 12)], '哑铃'), C('b', [S(80, 5), S(80, 5), S(80, 5)]), C('g', [{ ...S(90, 1), ghost: true }]),
  ] };
  const vOf = e => e.variantId;
  const ids = xs => xs.map(e => e.id);
  const std = L.findLastIn([w], n => n, vOf, '卧推', '');
  assert.deepEqual([std.ex.id, ids(std.exs)], ['a', ['a', 'b']], 'ghost-only card not collected');
  assert.deepEqual(ids(L.findLastIn([w], n => n, vOf, '卧推', null).exs), ['a', 'b'], 'any variant: only the hit card\'s variant');
  assert.deepEqual(ids(L.findLastIn([w], n => n, vOf, '卧推', '哑铃').exs), ['x']);
  assert.deepEqual(ids(L.sourceCards(std, 0, 1)), ['a', 'b']);
  assert.deepEqual([0, 1].map(k => ids(L.sourceCards(std, k, 2))), [['a'], ['b']]);
  const one = L.findLastIn([{ ...w, exercises: [C('a', [S(100, 5)])] }], n => n, vOf, '卧推', '');
  assert.deepEqual([0, 1].map(k => ids(L.sourceCards(one, k, 2))), [['a'], ['a']], 'last time one card: both rows copy it (as before)');
});

// ── 卡头「上次」 ──────────────────────────────
t('卡头「上次」：按底稿记下的来源卡列组；没记来源卡的旧草稿按做法取那场全部同项目卡；同一键回同一个对象', () => {
  // 防的错（gap-6#3）：按「日期 + 名字」取那场第一张同名卡 —— 哑铃做法的底稿点开写的是杠铃那张 100×8；复制为今天的第二张卡列的是第一张的组
  const S = (w, r) => ({ id: `${w}x${r}`, weight: w, reps: r });
  const prev = { id: 'p', date: ago(2), exercises: [
    { id: 'bb', name: '罗马尼亚硬拉', category: 'STRENGTH', sets: [S(100, 8), S(100, 8)] },
    { id: 'db', name: '罗马尼亚硬拉', category: 'STRENGTH', variantId: '哑铃', sets: [S(30, 12), S(30, 12)] },
  ] };
  const copy = { id: 'c', date: ago(3), exercises: [
    { id: 'm1', name: '卧推', category: 'STRENGTH', sets: [S(100, 5)] },
    { id: 'm2', name: '卧推', category: 'STRENGTH', sets: [S(60, 10)] },
  ] };
  const look = L.prefillSourceLookup([prev, copy], n => n, e => e.variantId);
  const kgs = h => h?.sets.map(s => s.weight);
  assert.deepEqual(kgs(look({ name: '罗马尼亚硬拉', variantId: '哑铃', prefillFrom: prev.date, prefillIds: ['db'] })), [30, 30]);
  assert.deepEqual(kgs(look({ name: '罗马尼亚硬拉', variantId: '哑铃', prefillFrom: prev.date })), [30, 30], 'old draft without prefillIds: by variant');
  assert.deepEqual(kgs(look({ name: '卧推', prefillFrom: copy.date, prefillIds: ['m2'] })), [60], 'second copied card sees its own source card');
  const a = { name: '卧推', prefillFrom: copy.date, prefillIds: ['m1', 'm2'] };
  assert.deepEqual(kgs(look(a)), [100, 60], 'several source cards: in card order');
  assert.equal(look(a), look({ ...a }), 'same key → same object (F4: card memo)');
  // 并入上一场后那场日期变了：按 id 还找得到
  assert.deepEqual(kgs(look({ name: '卧推', prefillFrom: ago(9), prefillIds: ['m2'] })), [60], 'merged session moved date: fall back to ids');
});

// ── 添加动作行的「上次」与点行铺的底稿同一场（审查 C1）─────────────────────
t('添加动作行：小灰字的来源场次 = 点行铺底稿的来源（不分做法取最近、带出做法；器械本馆优先）', () => {
  const ex = (id, sets, variantId) => ({ id, name: '高位下拉', category: 'STRENGTH', sets, ...(variantId ? { variantId } : {}) });
  const w = (id, d, gym, e) => ({ id, date: ago(d), gym, exercises: [e] });
  // 新的在前（WorkoutContext 的顺序）：B 馆 3 天前宽握、A 馆 10 天前宽握、A 馆 20 天前标准
  const ws = [
    w('b-wide', 3, 'B', ex('e1', [{ weight: 70, reps: 8 }], 'v_wide')),
    w('a-wide', 10, 'A', ex('e2', [{ weight: 60, reps: 10 }], 'v_wide')),
    w('a-std', 20, 'A', ex('e3', [{ weight: 50, reps: 12 }])),
  ];
  const vidOf = e => e.variantId;
  const lifts = L.buildLiftSummaries({
    workouts: ws,
    stableIdOf: e => `def|${e.variantId ?? ''}`,
    liftKey: e => `${e.name}|${e.variantId ?? ''}`,
    resolveName: n => n,
    signedLoadOf: () => false,
    getActiveMetrics: () => ['weight', 'reps'],
  });
  const byId = new Map(lifts.map(l => [l.stableId, l]));
  for (const [vid, gym] of [[undefined, 'A'], [undefined, undefined], ['v_wide', 'A'], ['', 'A']]) {
    const prefill = L.findLastIn(ws, n => n, vidOf, '高位下拉', vid ?? null, undefined, gym);
    const row = L.rowLastSession(ws, byId, n => n, vidOf, v => v === 'v_wide', { id: 'def', name: '高位下拉' }, vid, undefined, gym);
    assert.equal(row?.session.workoutId, prefill?.workout.id, `vid=${vid} gym=${gym}`);
    assert.equal(row?.variantId, prefill && (vidOf(prefill.ex) || undefined));
  }
  // 母行在 A 馆：写的是 A 馆 10 天前的宽握 60×10，不是标准做法 20 天前、也不是 B 馆 3 天前
  const r = L.rowLastSession(ws, byId, n => n, vidOf, v => v === 'v_wide', { id: 'def', name: '高位下拉' }, undefined, undefined, 'A');
  assert.deepEqual([r.session.workoutId, r.variantId, r.session.top.kg], ['a-wide', 'v_wide', 60]);
});

t('添加动作行：补记旧训练时「上次」截到那一场之前，和点行铺的底稿同一场；上一场同项目两张卡时照样找得到、top 合起来算', () => {
  // 防的错：C102 行上不收 before，补记 20 天前那场时写的是 2 天前的深蹲，点下去铺的却是 30 天前的；
  // 逐场数据合卡后 exerciseId 只是第一张，按 exerciseId 匹配会把第二张命中的那场漏掉
  const C = (id, name, sets) => ({ id, name, category: 'STRENGTH', sets });
  const S = (w, r) => ({ id: `${w}x${r}`, weight: w, reps: r });
  const ws = [
    { id: 'w2', date: ago(2), exercises: [C('d2', '深蹲', [S(120, 5)]), C('h2', '硬拉', [S(150, 3)])] },
    { id: 'w20', date: ago(20), exercises: [C('b20', '卧推', [S(50, 5)])] },
    { id: 'w30', date: ago(30), exercises: [C('d30', '深蹲', [S(60, 5)])] },
  ];
  const P = { stableIdOf: e => `${e.name}|`, liftKey: e => e.name, resolveName: n => n, signedLoadOf: () => false, getActiveMetrics: () => ['weight', 'reps'] };
  const byId = new Map(L.buildLiftSummaries({ workouts: ws, ...P }).map(l => [l.stableId, l]));
  const row = (name, before) =>
    L.rowLastSession(ws, byId, n => n, e => e.variantId, () => false, { id: name, name }, undefined, 'w20', undefined, before)?.session.workoutId ?? null;
  const prefill = (name, before) => L.findLastIn(ws, n => n, e => e.variantId, name, null, 'w20', undefined, before)?.workout.id ?? null;
  assert.deepEqual([row('深蹲', ws[1].date), row('硬拉', ws[1].date)], ['w30', null]);
  assert.deepEqual([row('深蹲', ws[1].date), row('硬拉', ws[1].date)], [prefill('深蹲', ws[1].date), prefill('硬拉', ws[1].date)]);
  assert.equal(row('深蹲'), 'w2', 'no before: latest');
  // 上一场两张卧推（热身 + 正式）
  const wm = [{ id: 'm', date: ago(3), exercises: [C('a', '卧推', [S(40, 10), S(60, 8)]), C('b', '卧推', [S(80, 5), S(80, 5)])] }];
  const byM = new Map(L.buildLiftSummaries({ workouts: wm, ...P }).map(l => [l.stableId, l]));
  const r = L.rowLastSession(wm, byM, n => n, e => e.variantId, () => false, { id: '卧推', name: '卧推' }, undefined, undefined, undefined);
  assert.deepEqual([r.session.workoutId, r.session.top], ['m', { kg: 80, reps: 5 }]);
});

// ── 底稿：给旧训练补加动作只抄那一场之前的（审查 A11）────────────────
t('底稿来源：before 之后练的不算', () => {
  const ws = [
    { id: 'new', gym: 'A', date: ago(1), exercises: [{ id: 'x', name: '推肩', sets: [{ id: 's', weight: 40, reps: 8 }] }] },
    { id: 'old', gym: 'A', date: ago(20), exercises: [{ id: 'y', name: '推肩', sets: [{ id: 's', weight: 30, reps: 8 }] }] },
  ];
  assert.equal(L.findLastIn(ws, x => x, () => undefined, '推肩', null, undefined, undefined, ago(10)).workout.id, 'old');
  assert.equal(L.findLastIn(ws, x => x, () => undefined, '推肩').workout.id, 'new');
});

// ── 底稿和「上次」看到哪天为止 ──────────────────────────────
t('底稿和「上次」看到哪天为止：旧训练、补录的场只看它之前；排计划、编辑组合、正常在练看全部（5）', () => {
  const day = '2026-11-01T10:00:00.000Z';
  const live = { id: 'a', date: day, startTime: day, exercises: [] };
  const backdated = { id: 'a', date: day, exercises: [] };
  const cut = (w, benchId) => L.historyCutoff(w, L.benchModeOf(benchId));
  assert.equal(cut(live, null), undefined);
  assert.equal(cut(backdated, null), day);
  assert.equal(cut(live, 'a'), day, '旧训练带着 startTime 也算');
  assert.equal(cut(backdated, L.PB.planBenchId(null)), undefined);
});
