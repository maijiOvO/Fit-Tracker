/** 目标：迁移、现算、达成、排序、自动名 */
import assert from 'node:assert/strict';
import { t } from '../harness.mjs';
import { L } from './_env.mjs';
import { ago, goalLift, goalOf, viewOf } from './_fixtures.mjs';

// 防 I-09：目标的自动名按建时的语言存死 —— 英文界面里「体重」被当成自己起的名字、换类别时标题不跟着换
t('目标自动名：旧目标里任一语言的自动名读成「没起过名」，显示按当前语言；自己起的名、力量目标的名字不动', () => {
  const goal = (type, title) => ({ id: 'g', userId: 'u', type, title, targetValue: 70, unit: type === 'weight' ? 'kg' : type === 'frequency' ? 'times/week' : 'kg', startDate: ago(5), createdAt: ago(5), updatedAt: ago(5) });
  assert.equal(L.G.migrateGoal(goal('weight', '体重')).title, '');
  assert.equal(L.G.migrateGoal(goal('weight', 'Body weight')).title, '');
  assert.equal(L.G.migrateGoal(goal('frequency', '每周训练')).title, '');
  assert.equal(L.G.migrateGoal(goal('weight', '减到 70')).title, '减到 70');
  assert.equal(L.G.migrateGoal(goal('weight', '每周训练')).title, '每周训练', '别的类别的自动名不算');
  assert.equal(L.G.migrateGoal(goal('strength', '体重')).title, '体重', '力量目标的名字是动作名，不碰');
  const auto = L.G.migrateGoal(goal('weight', '体重'));
  assert.equal(L.G.goalTitleOf(auto, 'en'), 'Body weight');
  assert.equal(L.G.goalTitleOf(auto, 'cn'), '体重');
  assert.equal(L.G.goalTitleOf(goal('weight', '减到 70'), 'en'), '减到 70');
  assert.equal(L.G.goalTitleOf(goal('measure', ''), 'en'), '', '身体指标没有语言相关的自动名');
  assert.equal(L.G.isLangAutoTitle('weight', 'Body weight'), true);
  assert.equal(L.G.isLangAutoTitle('weight', ''), false);
});

// ── 目标：迁移、现算、达成、排序（2026-12-07 改造）──────────────────────────
// 防：旧形状的目标读进来算错单位；旧版设备把新形状的行写回来之后再换算一次，目标值静默变小
t('目标迁移：lbs 的目标值换成 kg 并改标记，再迁一次不动；旧字段剥掉、绑定搬到 lift；已是新形状的原样返回同一个对象', () => {
  const old = {
    id: 'g', userId: 'u', type: 'strength', category: 'strength', title: '', label: ' 卧推 225 ', targetValue: 225, currentValue: 0, unit: 'lbs',
    startDate: ago(30), dataSource: 'auto', autoUpdateRule: { sourceType: 'workouts', calculation: 'max', exerciseName: 'S|' }, createdAt: ago(30), updatedAt: ago(3),
  };
  const a = L.G.migrateGoal(old);
  assert.equal(a.unit, 'kg');
  assert.ok(Math.abs(a.targetValue * 2.20462 - 225) < 1e-9);
  assert.equal(a.title, '卧推 225');
  assert.equal(a.lift, 'S|');
  assert.equal(a.metric, 'weight');
  assert.equal(a.updatedAt, ago(3), '迁移不抬 updatedAt：否则会盖掉另一台的编辑');
  for (const k of ['label', 'category', 'dataSource', 'currentValue', 'autoUpdateRule']) assert.ok(!(k in a), k);
  assert.equal(L.G.migrateGoal(a), a, '幂等，且返回同一个对象（同步的「没变」快路径靠它）');
  // 旧版设备编辑后回写：新字段都在，又带回了旧字段；unit 仍是 kg → 不再换算
  const back = L.G.migrateGoal({ ...a, category: 'strength', dataSource: 'auto', label: a.title, currentValue: 0 });
  assert.equal(back.targetValue, a.targetValue);
  assert.ok(!('category' in back));
});
// 防两头：旧版写的空位子一直跟着快照和备份走；清过头，把用户在旧版里填的备注、点的「暂停」、更早的自用版记下的进度一起删了（没有别处存着，删了找不回）
t('目标迁移：旧版一律写上的空位子摘掉；里面有值的、用户填过的备注和「活跃 / 暂停」原样留着', () => {
  // v1.0.1–v2.3.0 App.handleAddGoal 写的就是这个形状
  const old = {
    id: 'g', userId: 'u', type: 'frequency', category: 'frequency', title: '一周三练', description: '', targetValue: 3, currentValue: 0, unit: 'times/week',
    startDate: ago(30), targetDate: undefined, dataSource: 'manual', autoUpdateRule: undefined, progressHistory: [], isActive: true,
    createdAt: ago(30), updatedAt: ago(3), completedAt: undefined, label: '一周三练', deadline: undefined,
  };
  const a = L.G.migrateGoal(old);
  assert.deepEqual(Object.keys(a).sort(), ['createdAt', 'description', 'id', 'isActive', 'startDate', 'targetValue', 'title', 'type', 'unit', 'updatedAt', 'userId']);
  assert.equal(L.G.migrateGoal(a), a);
  const kept = { description: '膝盖好了再加', isActive: false, progressHistory: [{ date: ago(9), value: 2 }], targetDate: ago(-30), completedAt: ago(1), deadline: ago(-30) };
  const b = L.G.migrateGoal({ ...old, ...kept });
  for (const [k, v] of Object.entries(kept)) assert.deepEqual(b[k], v, k);
  assert.equal(L.G.migrateGoal(b), b);
});
t('目标迁移：体重目标留下的 times/week 落成 kg；频次写 times/week；比次数的力量目标不换算；残留旧类型不动类型；坏的目标值置 0；没有 startDate 取 createdAt', () => {
  const base = { id: 'g', userId: 'u', title: 'x', targetValue: 75, createdAt: ago(9), updatedAt: ago(2) };
  assert.equal(L.G.migrateGoal({ ...base, type: 'weight', unit: 'times/week', startDate: ago(9) }).unit, 'kg');
  assert.equal(L.G.migrateGoal({ ...base, type: 'frequency', unit: 'kg', startDate: ago(9) }).unit, 'times/week');
  const reps = L.G.migrateGoal({ ...base, type: 'strength', lift: 'P|', metric: 'reps', unit: 'lbs', targetValue: 15, startDate: ago(9) });
  assert.equal(reps.targetValue, 15);
  assert.equal(reps.unit, 'reps');
  const m = L.G.migrateGoal({ ...base, type: 'measure', measure: { name: '腰围', unit: 'cm' }, unit: 'kg', startDate: ago(9) });
  assert.equal(m.unit, 'cm');
  assert.equal(L.G.migrateGoal({ ...base, type: 'custom', unit: 'km', startDate: ago(9) }).type, 'custom');
  assert.equal(L.G.migrateGoal({ ...base, type: 'weight', unit: 'kg', targetValue: NaN, startDate: ago(9) }).targetValue, 0);
  assert.equal(L.G.migrateGoal({ ...base, type: 'weight', unit: 'kg' }).startDate, ago(9));
});
// 防：编辑一个没动过的目标，按显示单位取整后的数存回去，目标值一点点漂
t('目标值换算：100 lb 存成 kg 再显示回来还是 100；没改过的显示值存回原来的 kg', () => {
  const kg = L.G.targetFromShown(100, 'lbs');
  assert.equal(L.LDS.trimNum(kg * 2.20462, 2), '100');
  assert.equal(L.G.targetFromShown(135.03, 'lbs', 61.25), 61.25, '61.25 kg 在 lb 下显示 135.03，原样保存不漂');
  assert.ok(Math.abs(L.G.targetFromShown(140, 'lbs', 61.25) * 2.20462 - 140) < 1e-9);
  assert.equal(L.G.targetFromShown(45.36, 'kg', kg), kg);
  assert.equal(L.G.targetFromShown(50, 'kg', kg), 50);
});
t('目标进度：体重 80 → 75 刚建是 0、到 77.5 是一半、过了封顶；增重同理；起点不明、起点就是目标不画', () => {
  assert.equal(L.G.goalProgress(80, 80, 75), 0);
  assert.equal(L.G.goalProgress(77.5, 80, 75), 0.5);
  assert.equal(L.G.goalProgress(74, 80, 75), 1);
  assert.equal(L.G.goalProgress(82, 80, 75), 0, '反方向不出负数');
  assert.equal(L.G.goalProgress(110, 100, 120), 0.5);
  assert.equal(L.G.goalProgress(-15, -30, 0), 0.5, '辅助 −30 → 自重');
  assert.equal(L.G.goalProgress(80, null, 75), null);
  assert.equal(L.G.goalProgress(75, 75, 75), null);
});
// 防：力量目标的条和旁边的「102 / 120」对不上（从起点算刚建是空的）；往下走的、数轴过 0 的改成从 0 算后一建就满 / 除以 0
t('进度条从哪算起：力量从 0，带号的重量、体重、身体指标从起点', () => {
  assert.equal(L.G.progressBase({ type: 'strength', metric: 'weight' }, 102, false), 0);
  assert.equal(L.G.progressBase({ type: 'strength', metric: 'reps' }, 8, true), 0);
  assert.equal(L.G.progressBase({ type: 'strength', metric: 'weight' }, -30, true), -30);
  assert.equal(L.G.progressBase({ type: 'weight' }, 85.7, false), 85.7);
  assert.equal(L.G.progressBase({ type: 'measure' }, null, false), null);
  assert.equal(L.G.goalProgress(102, L.G.progressBase({ type: 'strength', metric: 'weight' }, 102, false), 120), 0.85);
});

// 同一个 225 lb 手记、旧版导入两种换算差 1e-4 kg：旧判据 1e-6 把练到的目标判成没到
t('目标达成：重量差在换算误差里（不到 1 克）算到了，差 0.01 kg 不算', () => {
  const at = v => viewOf({ id: 'g', type: 'weight', title: 'x', targetValue: 225 / 2.20462, unit: 'kg', startDate: ago(10) }, { weightEntries: [{ id: 'a', date: ago(20), weight: 90 }, { id: 'b', date: ago(1), weight: v }] }).done;
  assert.equal(at(225 * 0.45359237), true);
  assert.equal(at(225 / 2.20462 - 0.01), false);
});

// 目标表单的「现在」原来取这一项最新一条、单位不同就空着，目标卡取同单位的最新一条
t('目标表单的「现在」和目标卡一致：最近一条换了单位时，取绑着的那个单位的最新一条', () => {
  const m = (id, d, value, unit, name = '腰围') => ({ id, name, value, unit, date: ago(d) });
  const measurements = [m('b', 5, 80, 'CM'), m('a', 9, 82, 'cm'), m('c', 1, 31, 'in')];
  const measure = { name: '腰围', unit: 'cm' };
  const card = viewOf({ id: 'g', type: 'measure', title: 'x', targetValue: 75, unit: 'cm', startDate: ago(10), measure }, { measurements });
  assert.equal(card.current, 80);
  assert.equal(L.G.latestMeasure(measurements, measure), 80);
  assert.equal(L.G.latestMeasure(measurements, { name: '臀围', unit: 'cm' }), undefined);
});

t('力量目标：最重一组 / 估算 1RM / 最多次数各取各的；起点是建目标那一刻之前的最好', () => {
  const lifts = [goalLift([[20, 80, 5], [5, 90, 3], [2, 85, 8]])];
  const w = viewOf(goalOf({}), { lifts });
  assert.equal(w.current, 90);
  assert.equal(w.start, 80);
  assert.equal(w.gym, undefined, '跨馆比的动作不写馆名');
  const e = viewOf(goalOf({ metric: 'e1rm' }), { lifts });
  assert.equal(e.current, 85 * (1 + 8 / 30));
  assert.equal(e.start, 80 * (1 + 5 / 30));
  const r = viewOf(goalOf({ metric: 'reps', targetValue: 10, unit: 'reps' }), { lifts });
  assert.equal(r.current, 8);
  assert.equal(r.start, 5);
});
// 防：建目标后换了馆，新馆在建目标之前没练过 → 起点成 0，进度条一下跳到大半
t('力量目标：分馆的器械看最近那个馆并报馆名；新馆在建目标前没练过，起点取这个馆之后最早的一场', () => {
  const lifts = [goalLift([[30, 60, 8, 'A'], [20, 70, 8, 'A'], [6, 40, 8, 'B'], [1, 45, 8, 'B']], { machine: true })];
  const v = viewOf(goalOf({ targetValue: 50 }), { lifts });
  assert.equal(v.gym, 'B');
  assert.equal(v.current, 45);
  assert.equal(v.start, 40);
  assert.equal(L.G.goalProgress(v.current, v.start, 50), 0.5);
});
t('力量目标：带号的动作按带号的数轴（辅助 −30 → −15）；找不到动作 / 没绑动作 / 残留旧类型报 missing', () => {
  const lifts = [goalLift([[20, -30, 8], [3, -15, 8]], { signed: true })];
  const v = viewOf(goalOf({ targetValue: 0 }), { lifts });
  assert.equal(v.current, -15);
  assert.equal(v.start, -30);
  assert.equal(viewOf(goalOf({ lift: 'Q|' }), { lifts }).missing, true);
  assert.equal(viewOf(goalOf({ lift: undefined }), { lifts }).missing, true);
  assert.equal(viewOf(goalOf({ type: 'custom' }), { lifts }).missing, true);
});
t('可选的力量指标：负重动作 重量 + 估算 1RM + 次数；从没加过负重的自重动作次数排第一；带号的不给估算 1RM', () => {
  assert.deepEqual(L.G.goalMetricsFor(goalLift([[2, 80, 5]]), ['weight', 'reps']), ['weight', 'e1rm', 'reps']);
  assert.equal(L.G.goalMetricsFor(goalLift([[2, 0, 12]], { signed: true, loaded: false }), ['weight', 'reps'])[0], 'reps');
  assert.deepEqual(L.G.goalMetricsFor(goalLift([[2, -20, 8]], { signed: true }), ['weight', 'reps']), ['weight', 'reps']);
  assert.deepEqual(L.G.goalMetricsFor(goalLift([[2, 80, 5]], { rule: { tracksWeight: false, cardio: [] } }), ['duration', 'distance']), []);
});
// 防：达成算在最近那个馆上 → 换个馆练一次，已达成的目标又回到进行中
t('达成：建目标之后第一次到目标值的那场；之后掉下来仍算；换了馆也不取消；建目标之前就到过的不算', () => {
  const day = d => new Date(ago(d)).getTime();
  const a = viewOf(goalOf({ targetValue: 90 }), { lifts: [goalLift([[20, 80, 5], [6, 90, 3], [2, 85, 8]])] });
  assert.equal(a.achievedAt, day(6));
  assert.equal(a.done, true);
  const b = viewOf(goalOf({ targetValue: 70 }), { lifts: [goalLift([[8, 70, 8, 'A'], [1, 40, 8, 'B']], { machine: true })] });
  assert.equal(b.achievedAt, day(8));
  assert.equal(b.current, 40, '卡上的数仍是最近那个馆的');
  const c = viewOf(goalOf({ targetValue: 80 }), { lifts: [goalLift([[20, 80, 5], [2, 75, 5]])] });
  assert.equal(c.achievedAt, null);
  assert.equal(c.done, false);
});
t('体重目标：当前值是日期最新的一次（kg）；起点取建目标之前最近的一次，之前没有取之后最早的；减重越过目标那条记达成，反弹仍算', () => {
  const e = (d, kg) => ({ id: String(d), userId: 'u', date: ago(d), weight: kg });
  const g = goalOf({ type: 'weight', targetValue: 75, lift: undefined, metric: undefined });
  const a = viewOf(g, { weightEntries: [e(1, 78), e(20, 80), e(40, 85)] });
  assert.equal(a.current, 78);
  assert.equal(a.start, 80);
  assert.equal(a.achievedAt, null);
  assert.equal(viewOf({ ...g, startDate: ago(60) }, { weightEntries: [e(1, 78), e(40, 85)] }).start, 85);
  const b = viewOf(g, { weightEntries: [e(20, 80), e(6, 74.8), e(1, 76)] });
  assert.equal(b.achievedAt, new Date(ago(6)).getTime());
  assert.equal(b.current, 76);
  const none = viewOf(g, {});
  assert.equal(none.current, null);
  assert.equal(none.missing, undefined, '没记过体重不是「要重设」');
});
// 防：cm 和 in 的记录混在一起比；只差大小写的同一项认不出来
t('身体指标目标：只和同名（不分大小写）同单位的记录比', () => {
  const m = (d, name, value, unit) => ({ id: name + d, userId: 'u', name, value, unit, date: ago(d) });
  const g = goalOf({ type: 'measure', targetValue: 80, unit: 'cm', lift: undefined, metric: undefined, measure: { name: '腰围', unit: 'cm' } });
  const rows = [m(20, '腰围', 86, 'cm'), m(4, '腰围', 82, 'cm'), m(1, '腰围', 32, 'in'), m(2, '臂围', 36, 'cm')];
  const v = viewOf(g, { measurements: rows });
  assert.equal(v.current, 82);
  assert.equal(v.start, 86);
  assert.equal(viewOf({ ...g, measure: { name: 'Waist', unit: 'cm' } }, { measurements: [m(3, 'waist', 84, 'cm')] }).current, 84);
  assert.equal(viewOf(g, { measurements: [m(20, '腰围', 86, 'cm'), m(3, '腰围', 79.5, 'cm')] }).achievedAt, new Date(ago(3)).getTime());
});
// 防：只做了热身卡的那场也算一次训练
t('频次目标：本周（周一起）练了几场，上周日那场不算；只有热身卡、只有底稿的那场不算；够数是本周达成，不记达成日期', () => {
  // NOW 是 2026-10-21（周三）
  const work = { id: 'e', name: 'x', sets: [{ id: 's', weight: 60, reps: 5 }] };
  const w = (d, exercises = [work]) => ({ id: d, date: d, exercises });
  const ws = [
    w('2026-10-18T10:00:00'),
    w('2026-10-19T08:00:00'),
    w('2026-10-20T08:00:00', [{ ...work, warm: true }]),
    w('2026-10-20T19:00:00', [{ ...work, sets: [{ id: 's', ghost: true }] }]),
    w('2026-10-21T08:00:00'),
    w('2026-10-21T18:00:00'),
  ];
  const now = new Date('2026-10-21T20:00:00');
  assert.equal(L.G.workoutsThisWeek(ws, now), 3);
  const v = viewOf(goalOf({ type: 'frequency', targetValue: 3, unit: 'times/week', lift: undefined, metric: undefined }), { workouts: ws, now });
  assert.equal(v.current, 3);
  assert.equal(v.done, true);
  assert.equal(v.achievedAt, null);
});
t('目标排序：进行中的按手动顺序，不在顺序表里的按创建先后排在后面；达成过的沉到后面、新达成的在前；频次够数不沉', () => {
  const g = (id, d) => ({ id, createdAt: ago(d) });
  const at = { c: 5, d: 9 };
  const r = L.G.orderGoals([g('a', 9), g('b', 8), g('c', 7), g('d', 6), g('e', 5), g('f', 4)], ['e', 'gone', 'a'], x => at[x.id] ?? null);
  assert.deepEqual(r.active.map(x => x.id), ['e', 'a', 'b', 'f']);
  assert.deepEqual(r.achieved.map(x => x.id), ['d', 'c']);
});
// 防：编辑里换了绑的动作 / 指标 / 类型，起点还按旧日期去算新动作的成绩；没绑动作、空名字、0 目标存得进去
t('目标成形：单位标记跟类型走，无关的绑定清掉；换了绑定重设起点，只改名字和目标值不动；存得下的条件', () => {
  const fresh = { id: 'n', userId: 'u', now: ago(0) };
  const d = over => ({ type: 'strength', title: ' 卧推 ', target: 100, lift: 'S|', metric: 'weight', ...over });
  const a = L.G.buildGoal(d({}), null, fresh);
  assert.deepEqual([a.id, a.title, a.unit, a.startDate, a.lift, a.metric], ['n', '卧推', 'kg', ago(0), 'S|', 'weight']);
  const prev = { ...a, id: 'p', startDate: ago(30), createdAt: ago(30) };
  const b = L.G.buildGoal(d({ target: 110, title: '卧推 110' }), prev, fresh);
  assert.deepEqual([b.id, b.startDate, b.createdAt, b.updatedAt, b.targetValue], ['p', ago(30), ago(30), ago(0), 110]);
  assert.equal(L.G.buildGoal(d({ metric: 'reps', target: 12 }), prev, fresh).startDate, ago(0));
  assert.equal(L.G.buildGoal(d({ metric: 'reps', target: 12 }), prev, fresh).unit, 'reps');
  assert.equal(L.G.buildGoal(d({ lift: 'T|' }), prev, fresh).startDate, ago(0));
  const f = L.G.buildGoal(d({ type: 'frequency', target: 4 }), prev, fresh);
  assert.deepEqual([f.unit, f.lift, f.metric, f.startDate], ['times/week', undefined, undefined, ago(0)]);
  const m = L.G.buildGoal(d({ type: 'measure', target: 80, measure: { name: '腰围', unit: 'cm' } }), null, fresh);
  assert.deepEqual([m.unit, m.measure.name, m.lift], ['cm', '腰围', undefined]);
  for (const bad of [d({ title: '  ' }), d({ target: 0 }), d({ target: null }), d({ target: -5 }), d({ lift: undefined }), d({ type: 'measure' }), d({ type: 'custom' })]) {
    assert.equal(L.G.canSaveGoal(bad, false), false, JSON.stringify(bad));
  }
  assert.equal(L.G.canSaveGoal(d({}), false), true);
  assert.equal(L.G.canSaveGoal(d({ target: 0 }), true), true, '带号的动作比重量：0 ＝ 自重，负数 ＝ 辅助');
  assert.equal(L.G.canSaveGoal(d({ type: 'weight', lift: undefined }), false), true);
});
// 防：给库里有、还没练过的动作定的目标被当成「绑的动作找不到了」；没成绩时可比的项和练过之后对不上
t('没练过的动作也能定目标：库里有就不算 missing、当前值空着，练了第一场起点就是那一场；可比的项按记录项和带不带号定', () => {
  const v = viewOf(goalOf({ lift: 'N|' }), { inLibrary: k => k === 'N|' });
  assert.deepEqual([v.missing, v.current, v.start, v.done, v.achievedAt], [undefined, null, null, false, null]);
  assert.equal(viewOf(goalOf({ lift: 'Q|' }), { inLibrary: k => k === 'N|' }).missing, true);
  const after = viewOf(goalOf({}), { lifts: [goalLift([[3, 60, 5], [1, 70, 5]])], inLibrary: () => true });
  assert.deepEqual([after.start, after.current], [60, 70]);
  assert.deepEqual(L.G.goalMetricsForUnlogged(['weight', 'reps'], false), ['weight', 'reps']);
  assert.deepEqual(L.G.goalMetricsForUnlogged(['weight', 'reps'], true), ['reps', 'weight']);
  assert.deepEqual(L.G.goalMetricsForUnlogged(['reps', 'rpe'], false), ['reps']);
  assert.deepEqual(L.G.goalMetricsForUnlogged(['duration', 'distance'], false), []);
});
// 防：点母行绑成了默认做法，而这个动作一直练的是别的做法 → 目标卡永远「还没有记录」
t('选动作 → 稳定键：做法行绑那个做法；母行绑最近练的那个做法，没练过绑默认；别的动作的记录不串过来', () => {
  const lifts = [{ stableId: 'S|a', lastTs: 5 }, { stableId: 'S|', lastTs: 3 }, { stableId: 'SX|b', lastTs: 99 }];
  assert.equal(L.G.liftKeyForPick('S', undefined, lifts), 'S|a');
  assert.equal(L.G.liftKeyForPick('S', '', lifts), 'S|');
  assert.equal(L.G.liftKeyForPick('S', 'c', lifts), 'S|c');
  assert.equal(L.G.liftKeyForPick('T', undefined, lifts), 'T|');
});
// 防：选了动作自动带出名字，再换类别 / 换动作名字还是旧的（体重目标叫「卧推」）；手动起的名字被自动名盖掉
t('目标的自动名字：力量＝动作、身体指标＝那一项、体重和每周场数各有叫法；名字没动过才跟着换', () => {
  assert.equal(L.G.autoGoalTitle({ type: 'weight' }, undefined, 'cn'), '体重');
  assert.equal(L.G.autoGoalTitle({ type: 'frequency' }, '卧推', 'cn'), '每周训练');
  assert.equal(L.G.autoGoalTitle({ type: 'strength' }, '卧推', 'cn'), '卧推');
  assert.equal(L.G.autoGoalTitle({ type: 'strength' }, undefined, 'cn'), '');
  assert.equal(L.G.autoGoalTitle({ type: 'measure', measure: { name: '腰围', unit: 'cm' } }, undefined, 'cn'), '腰围');
  assert.equal(L.G.autoGoalTitle({ type: 'measure' }, undefined, 'cn'), '');
  assert.equal(L.G.followTitle('卧推', '卧推', '体重'), '体重');
  assert.equal(L.G.followTitle('  ', '卧推', '体重'), '体重');
  assert.equal(L.G.followTitle('冲 100', '卧推', '体重'), '冲 100');
});

// 防 I-04 / I-11：改名、并入只改记录不改目标，卡上变成「还没有记录」、已达成也没了；并入拆不回却不问
t('身体指标整项改名：绑这一项的目标同一步改指过去（自动名跟着换、起点不动）；撞上已有指标报出并入的两边条数', () => {
  const m = (id, name, value, day) => ({ id, userId: 'u', name, value, unit: 'cm', date: `2026-06-0${day}T00:00:00Z` });
  const goal = (id, name, title) => ({ id, userId: 'u', type: 'measure', title, measure: { name, unit: 'cm' }, targetValue: 84, unit: 'cm', startDate: '2026-06-01T12:00:00Z', updatedAt: '2026-06-01T12:00:00Z' });
  const ms = [m('1', '腰围', 86, 1), m('2', '腰围', 84, 2), m('3', '臂围', 39, 1)];
  const goals = [goal('g1', '腰围', '腰围'), goal('g2', '腰围', '夏天前'), goal('g3', '臂围', '臂围'), { id: 'g4', type: 'weight', title: '腰围', targetValue: 70 }];
  const now = '2026-12-08T00:00:00.000Z';

  const renamed = L.ML.metricRename(ms, goals, '腰围', '腰', now);
  assert.deepEqual(renamed.goals.map(g => [g.id, g.measure.name, g.title, g.startDate, g.updatedAt]), [
    ['g1', '腰', '腰', '2026-06-01T12:00:00Z', now],
    ['g2', '腰', '夏天前', '2026-06-01T12:00:00Z', now],
  ]);
  assert.equal(renamed.merge, null);
  const after = ms.map(x => renamed.rows.find(r => r.id === x.id) ?? x);
  assert.deepEqual([viewOf(renamed.goals[0], { measurements: after }).current, viewOf(renamed.goals[0], { measurements: after }).done], [84, true]);

  const merged = L.ML.metricRename(ms, goals, '腰围', ' 臂围', now);
  assert.deepEqual(merged.merge, { into: '臂围', fromCount: 2, intoCount: 1 });
  assert.deepEqual(merged.goals.map(g => g.measure.name), ['臂围', '臂围']);

  // 历史数据里「Waist」「waist」是两项：改一项不把绑另一项的目标带走
  const two = [m('1', 'Waist', 86, 1), m('2', 'waist', 84, 2)];
  assert.deepEqual(L.ML.metricRename(two, [goal('a', 'Waist', 'x'), goal('b', 'waist', 'y')], 'waist', 'Hip', now).goals.map(g => g.id), ['b']);
});

// 防 I-04：指标整项删掉后目标卡写「还没有记录」，让人以为再记一条就好
t('身体指标目标：那一项一条记录都没有了报 missing；有记录只是单位对不上的仍是「还没有记录」', () => {
  const goal = { id: 'g', userId: 'u', type: 'measure', title: '腰围', measure: { name: '腰围', unit: 'cm' }, targetValue: 84, unit: 'cm', startDate: '2026-06-01T12:00:00Z' };
  assert.equal(viewOf(goal, { measurements: [] }).missing, true);
  const inch = viewOf(goal, { measurements: [{ id: '1', name: '腰围', value: 33, unit: 'in', date: '2026-06-02T00:00:00Z' }] });
  assert.deepEqual([inch.missing, inch.current], [undefined, null]);
});

t('力量目标比的那一项这个动作不记：报它只记什么，不当成「还没有记录」', () => {
  // 防的错：M-03 平板支撑绑了次数目标、开练只记时长，卡上一直写「还没有记录」
  const only = { metricsOf: () => ['duration'] };
  const g = goalOf({ metric: 'reps', targetValue: 10, unit: 'reps' });
  assert.deepEqual(viewOf(g, { inLibrary: () => true, ...only }).only, ['duration'], '没练过');
  const timed = goalLift([[3, 0, 0]]);
  timed.best = {};
  assert.deepEqual(viewOf(g, { lifts: [timed], ...only }).only, ['duration'], '练过，只记了时长');
  assert.equal(viewOf(g, { inLibrary: () => true }).only, undefined, '记次数的没练过就是没记录');
  assert.deepEqual(viewOf(goalOf({ metric: 'e1rm' }), { inLibrary: () => true, metricsOf: () => ['weight'] }).only, ['weight'], '估算 1RM 要重量和次数都记');
  const old = viewOf(g, { lifts: [goalLift([[3, 40, 8]])], ...only });
  assert.equal(old.current, 8, '以前记过次数的照常显示');
  assert.equal(old.only, undefined);
});
