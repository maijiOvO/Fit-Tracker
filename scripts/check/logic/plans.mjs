/** 计划：草稿、目标值、计划 ⇄ 工作台、卡片摘要 */
import assert from 'node:assert/strict';
import { t } from '../harness.mjs';
import { L } from './_env.mjs';
import { K, LB, ago, ex1, lbCtx, lbsOf, pinInfo } from './_fixtures.mjs';

t('计划草稿：坏 JSON、旧弹窗留下的草稿（存的是计划行，不是卡）、exercises 形状不对的条目跳过，不抛；写一条不动别的，删到空就移除键', () => {
  // 防的错：草稿从 localStorage 读回来直接放上工作台 —— 一条坏的让计划打不开，旧格式的行（没有 sets）放上去训练页直接崩
  const ok = { v: 3, rev: '', title: 't', date: '2026-11-24', exercises: [{ id: 'x', name: '深蹲', category: 'STRENGTH', sets: [] }], notes: '' };
  assert.deepEqual(L.PD.parsePlanDrafts('{bad'), {});
  assert.deepEqual(L.PD.parsePlanDrafts(null), {});
  assert.deepEqual(L.PD.parsePlanDrafts('[1]'), {});
  const old = { unit: 'kg', title: 't', date: '2026-11-24', exercises: [{ id: 'x', name: '深蹲', targetSets: 3 }], notes: '' };
  const got = L.PD.parsePlanDrafts(JSON.stringify({ a: ok, b: old, c: { ...ok, exercises: 'x' }, d: { ...ok, exercises: [null] }, e: 3, f: { ...ok, exercises: [{ id: 'x', name: '深蹲' }] } }));
  assert.deepEqual(Object.keys(got), ['a']);
  localStorage.clear();
  L.PD.writePlanDraft('a', ok);
  L.PD.writePlanDraft('new', { ...ok, title: 'n' });
  L.PD.writePlanDraft('a', null);
  assert.equal(L.PD.readPlanDraft('new')?.title, 'n');
  assert.equal(L.PD.readPlanDraft('a'), undefined);
  L.PD.writePlanDraft('new', null);
  assert.equal(localStorage.getItem(L.PD.PLAN_DRAFTS_KEY), null);
});

// 防：版本里算进了状态 / updatedAt —— 计划卡上点一下「标为已跳过」、或者照计划练完标了完成，没保存的草稿就再也接不回；
//     版本里漏了内容 —— 别的设备把这份计划改了，本机的旧草稿照样接回来、保存时盖掉那边的改动
t('计划草稿的版本：只跟内容走（名字、日期、备注、各行）；状态、计划关联、updatedAt 变了不算', () => {
  const row = { id: 'r0', name: '深蹲', category: 'STRENGTH', variantId: '' };
  const p = { id: 'sw_1', date: '2026-12-08', title: '腿日', notes: '', exercises: [row], status: 'planned', updatedAt: 'a' };
  const rev = L.PB.planRev(p);
  assert.equal(L.PB.planRev({ ...p, status: 'skipped', updatedAt: 'b' }), rev);
  assert.equal(L.PB.planRev({ ...p, status: 'completed', linkedWorkoutId: 'w1', updatedAt: 'c' }), rev);
  assert.equal(L.PB.planRev(JSON.parse(JSON.stringify(p))), rev, '存取一趟不变');
  for (const over of [{ title: '腿' }, { date: '2026-12-09' }, { notes: 'x' }, { exercises: [] }, { exercises: [{ ...row, sets: [{ id: 'p0', weight: 100, reps: 5 }] }] }, { exercises: [row, { ...row, id: 'r1' }] }])
    assert.notEqual(L.PB.planRev({ ...p, ...over }), rev, JSON.stringify(over));
});

// 防两头：比组合时把旧版写的行上的 tags 也算进去，升级前存过的那份再存一次会多出一份；
//        反过来把 tags 从 planRev 里去掉，升级那一刻没保存的计划草稿（里面记着旧版算出的版本号）全接不回、直接被清掉
t('旧版写的计划行带 tags：两份组合比的时候不算它，草稿的版本号照旧算着它', () => {
  const row = { id: 'r0', name: '深蹲', category: 'STRENGTH', bodyPart: 'subLegs', variantId: '' };
  const old = { id: 'sw_old', userId: 'u', date: '', title: '腿日', exercises: [{ id: 'r0', name: '深蹲', category: 'STRENGTH', bodyPart: 'subLegs', tags: ['tagBarbell'], variantId: '' }], status: 'template' };
  const again = L.PB.newTemplate({ title: '腿日' }, [row], 'sw_new', '2026-12-25T00:00:00.000Z');
  assert.equal(L.PB.sameCombo(old, again), true);
  assert.equal(L.PB.sameCombo(old, { ...again, title: '腿' }), false);
  assert.equal(L.PB.sameCombo(old, { ...again, exercises: [{ ...row, variantId: 'v1' }] }), false);
  assert.equal(L.PB.planRev(old), '118.1n6vhbw', '旧版存进草稿的版本号：算法变了这里会红，要先想好旧草稿怎么办');
});

// 防：清过头 —— 新建到一半的草稿（不对着哪一行）被当成没主的清掉；漏清 —— 删掉的计划 / 模板留下的草稿永远占着存储
t('清计划草稿：对的那一份、当底的那份模板不在了才清；纯新建的、还在的不动', () => {
  const d = { v: 3, rev: '', title: '', date: '2026-12-05', exercises: [], notes: '' };
  localStorage.clear();
  const keys = ['new', 'tpl:new', 'sw_a', 'tpl:sw_t', 'new+sw_t', 'sw_gone', 'tpl:sw_gone2', 'new+sw_gone2'];
  for (const k of keys) L.PD.writePlanDraft(k, d);
  const left = () => keys.filter(k => L.PD.readPlanDraft(k));
  assert.equal(left().length, keys.length);
  L.PD.prunePlanDrafts(new Set(['sw_a', 'sw_t']));
  assert.deepEqual(left(), ['new', 'tpl:new', 'sw_a', 'tpl:sw_t', 'new+sw_t']);
  L.PD.prunePlanDrafts(new Set());
  assert.deepEqual(left(), ['new', 'tpl:new']);
  localStorage.clear();
});

t('计划目标值规整（上架审查 C77）：组数 / 次数取整、小于 1 当没写，组数最多 30，次数不设上限；目标重量夹到 500 kg，非正数 / 非数当没写', () => {
  const c = pe => L.LD.cleanPlanExercise(pe);
  assert.equal(c({ targetSets: 0.7 }).targetSets, 1);
  assert.equal(c({ targetSets: 2.5 }).targetSets, 3);
  assert.equal(c({ targetSets: 3000 }).targetSets, L.LD.PLAN_SETS_MAX);
  assert.ok(!('targetSets' in c({ targetSets: 0.4 })));
  assert.equal(c({ targetReps: 9.6 }).targetReps, 10);
  assert.equal(c({ targetReps: 9999 }).targetReps, 9999);
  assert.equal(c({ targetWeight: 1000 }).targetWeight, 500);
  for (const w of [-5, NaN, '12']) assert.ok(!('targetWeight' in c({ targetWeight: w })), String(w));
  assert.deepEqual(c({ name: '卧推', targetSets: 3, targetReps: 8, targetWeight: 60 }), { name: '卧推', targetSets: 3, targetReps: 8, targetWeight: 60 });
});

// 防：计划里手打的行没有部位、类型停在下拉框的默认 —— 开练时按力量记，计划卡片上也不显示部位
t('计划手打的行按名字认回库里的动作：部位 / 类型照库里的；从库里选的行、库里没有的名字原样', () => {
  const link = L.LD.linkPlanRow;
  const row = { id: 'a', name: '跑步', category: 'STRENGTH', targetSets: 3 };
  assert.deepEqual(link(row, { bodyPart: 'subLegs', category: 'CARDIO', equipment: 'tagMachine' }), { ...row, category: 'CARDIO', bodyPart: 'subLegs' });
  assert.deepEqual(link(row, { bodyPart: '', equipment: '' }), row);
  assert.equal(link(row, undefined), row);
  const picked = { ...row, bodyPart: 'subChest' };
  assert.equal(link(picked, { bodyPart: 'subLegs', category: 'CARDIO' }), picked);
});

// ── 计划 ⇄ 工作台（utils/planBench）：计划编辑页就是训练页，卡片和计划行互相转 ─────────────────
const benchCard = (id, name, sets, extra = {}) => ({ id, name, category: 'STRENGTH', sets, ...extra });
const benchSet = (id, weight, reps, extra = {}) => ({ id, weight, reps, ghost: true, ...extra });

// 防：底稿标记（ghost / prefillRef / draftAuto / touched / seq …）跟着计划进库、同步到别的设备，开练时被当成「已经取整过 / 已经动过」
t('工作台 → 计划行：组上只留值，工作台标记一个不带（递减档一样）；做法没写记成标准，动作组合 / 热身跟着卡走', () => {
  const marks = { prefillRef: { kg: 60, unit: 'kg' }, draftAuto: true, touched: { weight: true }, seq: 3, added: true, want: 61, checkWeight: true };
  const [row, warm] = L.PB.benchToPlan(
    [
      benchCard('a', '卧推', [benchSet('s0', 60, 8, { ...marks, plateUnit: 'kg', subSets: [{ id: 'x', weight: 40, reps: 6, prefillRef: { kg: 40, unit: 'kg' }, draftAuto: true, touched: { reps: true } }] }), benchSet('s1', 60, 6)], { altGroup: 'g1', bodyPart: 'subChest', tags: ['tagBarbell'], prefillFrom: '2026-11-01', prefillIds: ['z'], instanceConfig: { bodyweightMode: 'none' } }),
      benchCard('b', '绕环', [benchSet('t0', 0, 10)], { warm: true, variantId: 'v1', variantName: '左' }),
    ],
    null,
  );
  assert.deepEqual(row.sets, [
    { id: 'p0', weight: 60, reps: 8, plateUnit: 'kg', subSets: [{ id: 'p0_sub0', weight: 40, reps: 6 }] },
    { id: 'p1', weight: 60, reps: 6 },
  ]);
  assert.deepEqual([row.variantId, row.altGroup, row.bodyPart, row.instanceConfig], ['', 'g1', 'subChest', { bodyweightMode: 'none' }]);
  assert.ok(!('tags' in row), '旧卡上的 tags 不带进计划');
  assert.ok(!('prefillFrom' in row) && !('prefillIds' in row) && !('warm' in row));
  // 摘要给旧客户端和计划卡：组数 + 第一组
  assert.deepEqual([row.targetSets, row.targetReps, row.targetWeight], [2, 8, 60]);
  assert.deepEqual([warm.warm, warm.variantId, warm.variantName, warm.targetSets, warm.targetReps, 'targetWeight' in warm], [true, 'v1', '左', 1, 10, false]);
});

// 防两头：没动过的卡把排计划那天的参考值钉死（开练时不跟最新记录）；动过的卡没存下来（开练时用户的改动没了）
t('没改的卡不存逐组目标（开练跟当时的历史）；改一个数、删一组、换自重类型都存', () => {
  const base = () => benchCard('a', '卧推', [benchSet('s0', 60, 8, { prefillRef: { kg: 60, unit: 'kg' }, draftAuto: true }), benchSet('s1', 60, 8)], { instanceConfig: { bodyweightMode: 'none' } });
  // 重铺出来的那份 id 不一样、标记不一样：只比值
  const fresh = [benchCard('zz', '卧推', [benchSet('q0', 60, 8), benchSet('q1', 60, 8)], { instanceConfig: { bodyweightMode: 'none' } })];
  const save = card => L.PB.benchToPlan([card], fresh)[0];
  const same = save(base());
  assert.ok(!('sets' in same) && !('targetSets' in same) && !('targetReps' in same) && !('targetWeight' in same) && !('instanceConfig' in same), JSON.stringify(same));
  assert.equal(same.variantId, '');
  const edited = base();
  edited.sets[1] = { ...edited.sets[1], reps: 6, touched: { reps: true } };
  assert.equal(save(edited).sets.length, 2);
  assert.deepEqual(save(edited).sets.map(s => s.reps), [8, 6]);
  const shorter = base();
  shorter.sets = shorter.sets.slice(0, 1);
  assert.equal(save(shorter).targetSets, 1);
  assert.ok(save({ ...base(), instanceConfig: { bodyweightMode: 'assisted' } }).sets, '换了自重类型');
  // 旧版留下的草稿 / 计划里的组还带着「距离单位」，重铺出来的不带：不算改过
  const run = extra => [benchCard('r', '跑步机', [benchSet('s0', 0, 0, { distance: 5, ...extra })])];
  assert.ok(!('sets' in L.PB.benchToPlan(run({ distanceUnit: 'km' }), run({}))[0]), '旧字段不算改过');
  // 重铺的张数对不上（不该发生）：全部照卡上的存，不猜
  assert.ok(L.PB.benchToPlan([base(), base()], fresh).every(r => r.sets));
});

// 防：旧版客户端只认 target*，它改了组数 / 次数 / 重量后同步回来，新端还照旧的逐组目标铺，用户在手机上改的白改
t('读计划行：逐组目标的摘要和 target* 对不上（旧客户端改过）就丢掉逐组目标；对得上、形状对才留', () => {
  const c = pe => L.LD.cleanPlanExercise(pe);
  const sets = [{ id: 'p0', weight: 60, reps: 8 }, { id: 'p1', weight: 55, reps: 8 }];
  const row = { id: 'a', name: '卧推', category: 'STRENGTH', variantId: '', sets, ...L.LD.planSummary(sets) };
  assert.deepEqual(c(row), row);
  for (const patch of [{ targetSets: 3 }, { targetReps: 10 }, { targetWeight: 62.5 }, { targetWeight: undefined }]) {
    const got = c({ ...row, ...patch });
    assert.ok(!('sets' in got), JSON.stringify(patch));
    assert.equal(got.variantId, '', '做法是行上的，留着');
  }
  for (const bad of [[], 'x', [null], [{ id: 'p0', weight: '60', reps: 8 }]]) assert.ok(!('sets' in c({ ...row, sets: bad })), JSON.stringify(bad));
  // 有氧 / 辅助：摘要里没有重量，两边都没有就算对上
  const cardio = [{ id: 'p0', weight: 0, reps: 0, duration: 600 }];
  assert.deepEqual(L.LD.planSummary(cardio), { targetSets: 1 });
  assert.ok(c({ id: 'r', name: '跑步', category: 'CARDIO', sets: cardio, targetSets: 1 }).sets);
});

// 防：有逐组目标的行开练时又叠上历史底稿（行数变成上一次的），或铺成做完的组（不点组号就直接入册）
t('有逐组目标的行开练：组数就是计划的、全是待做、id 不撞；按今天的馆取整并标成计划来的；不取整（进编辑页）时原样', () => {
  const plan = [{ id: 'p0', weight: 22 * LB, reps: 9, subSets: [{ id: 'p0_sub0', weight: 16.6 * LB, reps: 6 }] }, { id: 'p1', weight: 22 * LB, reps: 8 }, { id: 'p2', weight: 0, reps: 12 }];
  const card = { ...ex1, id: 'card' };
  const raw = L.PB.planCardSets(plan, card, null, undefined, ['weight', 'reps']);
  assert.deepEqual(raw.map(s => [s.id, s.ghost, s.weight, s.reps]), [['card_p0', true, 22 * LB, 9], ['card_p1', true, 22 * LB, 8], ['card_p2', true, 0, 12]]);
  assert.equal(raw[0].subSets[0].id, 'card_p0_sub0');
  assert.ok(raw.every(s => !s.prefillRef));
  const snapped = L.PB.planCardSets(plan, card, L.makeRounder(pinInfo, 'lbs', lbCtx(10), false), 'G', ['weight', 'reps']);
  assert.equal(snapped.length, 3);
  assert.ok(snapped.every(s => s.ghost && s.prefillRef?.plan === true), '计划来的：切单位从计划的数重算，眉批写「计划 x」');
  assert.equal(new Set(snapped.map(s => s.id)).size, 3);
  assert.equal(lbsOf(snapped[0])[0] % 10, 0, '按这个馆的格子取整');
  assert.equal(snapped[0].subSets[0].prefillRef.plan, true);
});

// 防（C-01）：做法并进别的做法 / 并回默认之后，计划和组合行上还存着旧 id，被当成「已删」改按上一次铺，保存一次组合指定的做法就丢了
t('计划行的做法 id：并进别的做法的跟过去、并回默认的算标准、真删了的才不指定；旧动作名算目标上那个做法', () => {
  const known = [{ id: 'v_wide' }, { id: 'v_pause' }, { id: 'va' }, { id: 'v_gone' }, { id: 'v_std' }];
  const variantIdOf = ex => L.LI.variantIdIn(ex, { 旧卧推: 'va' }, known, { folded: ['v_std'], redirects: { v_wide: 'v_pause' } });
  const live = id => id === 'v_pause' || id === 'va';
  const of = (variantId, name = '卧推') => L.PB.planVariantOf({ name, variantId }, variantIdOf, live);
  assert.equal(of('v_wide'), 'v_pause', '并进另一个做法');
  assert.equal(of('v_std'), '', '并回默认');
  assert.equal(of('v_gone'), undefined, '真删了');
  assert.equal(of(''), '', '标准');
  assert.equal(of(undefined), undefined, '旧行没写做法：照历史推');
  assert.equal(of('', '旧卧推'), 'va', '旧动作并进来了：它的标准现在是那个做法');
});

// 防（J-04）：同名热身行占了序号，两张正式卡都抄上一场第二张卡（100×5×3 那张没了）
t('计划里同名行：热身和正式各数各的，正式第 k 行抄上一场第 k 张同项目卡', () => {
  const rows = [{ name: '卧推', warm: true }, { name: '卧推' }, { name: '深蹲' }, { name: '卧推' }];
  const slot = i => L.PB.planSlot(rows, i, n => n, () => '');
  assert.deepEqual([slot(0), slot(1), slot(3)], [{ index: 0, count: 1 }, { index: 0, count: 2 }, { index: 1, count: 2 }]);
  const hit = { ex: { id: 'a' }, exs: [{ id: 'a' }, { id: 'b' }], workout: {} };
  assert.deepEqual(L.sourceCards(hit, slot(1).index, slot(1).count).map(x => x.id), ['a']);
  // 热身 + 一行正式：正式那行抄那场合起来的全部组
  const two = L.PB.planSlot([rows[0], rows[1]], 1, n => n, () => '');
  assert.deepEqual(L.sourceCards(hit, two.index, two.count).map(x => x.id), ['a', 'b']);
});

// 防（H-05）：关掉的记录项照计划里的数铺进组、结束时看不见地入册，打开记录项后冒出来
t('逐组目标只铺开着的记录项：关了重量，母组和递减档的重量、正负号都不带；两项全关递减档也不要', () => {
  const plan = [{ id: 'p0', weight: 10, reps: 8, bodyweightMode: 'weighted', plateUnit: 'kg', duration: 30, subSets: [{ id: 'p0_sub0', weight: 5, reps: 4, bodyweightMode: 'weighted' }] }];
  const card = { ...ex1, id: 'card' };
  const [reps] = L.PB.planCardSets(plan, card, null, undefined, ['reps']);
  assert.deepEqual([reps.weight, reps.reps, reps.bodyweightMode, reps.plateUnit, reps.duration, reps.ghost], [0, 8, undefined, undefined, undefined, true]);
  assert.deepEqual([reps.subSets[0].weight, reps.subSets[0].reps, reps.subSets[0].bodyweightMode], [0, 4, undefined]);
  const [timed] = L.PB.planCardSets(plan, card, null, undefined, ['duration']);
  assert.deepEqual([timed.weight, timed.reps, timed.duration, 'subSets' in timed], [0, 0, 30, false]);
  const [all] = L.PB.planCardSets(plan, card, null, undefined, ['weight', 'reps'], true);
  assert.deepEqual([all.weight, all.bodyweightMode, all.subSets[0].weight, all.subSets[0].bodyweightMode], [10, 'weighted', 5, 'weighted']);
});

// 防：计划编辑沿用编辑旧训练的比较键（只看会入册的组）—— 刚加的没练过的动作只有一行空组，被当成没改，保存键灰着存不了
t('计划改没改：加一张只有空组的卡、改标题 / 日期 / 备注、拆动作组合、挪进热身都算改；底稿标记和 id 变了不算', () => {
  const w = (over = {}) => ({ id: 'plan:new', title: '', date: L.PB.planDateIso('2026-12-05'), notes: '', exercises: [], ...over });
  const k = L.PB.planBenchKey;
  const empty = benchCard('a', '新动作', [benchSet('s0', 0, 0)]);
  assert.notEqual(k(w({ exercises: [empty] })), k(w()));
  const two = [benchCard('a', '内收', [benchSet('s0', 40, 12)], { altGroup: 'g' }), benchCard('b', '外展', [benchSet('t0', 40, 12)], { altGroup: 'g' })];
  const base = k(w({ exercises: two }));
  assert.equal(k(w({ exercises: two.map((e, i) => ({ ...e, id: `z${i}`, sets: e.sets.map(s => ({ ...s, id: 'q', prefillRef: { kg: 40, unit: 'kg' }, draftAuto: true })) })) })), base);
  for (const over of [{ title: 'x' }, { notes: 'x' }, { date: L.PB.planDateIso('2026-12-06') }, { gym: 'B' }]) assert.notEqual(k(w({ exercises: two, ...over })), base, JSON.stringify(over));
  assert.notEqual(k(w({ exercises: two.map(({ altGroup: _g, ...e }) => e) })), base, '拆开');
  // 动作组合只比谁和谁一组：组 id 每次铺卡都换，接回的草稿带着旧 id，不能因此一直算改过
  assert.equal(k(w({ exercises: two.map(e => ({ ...e, altGroup: 'other' })) })), base, '组 id 换了、分组没变');
  const four = [...two, ...two.map(e => ({ ...e, id: e.id + '2', altGroup: 'h' }))];
  assert.notEqual(k(w({ exercises: four.map(e => ({ ...e, altGroup: 'g' })) })), k(w({ exercises: four })), '两组并成一组');
  assert.notEqual(k(w({ exercises: [{ ...two[0], warm: true }, two[1]] })), base, '挪进热身');
  // 草稿键：新建 / 已有计划往返
  const id = L.PB.planBenchId({ id: 'sw_1_a@b', status: 'planned' });
  assert.equal(L.PB.planScheduleIdOf(L.PB.planDraftKeyOf(id)), 'sw_1_a@b');
  assert.equal(L.PB.planScheduleIdOf(L.PB.planDraftKeyOf(L.PB.planBenchId(null))), null);
  assert.equal(L.PB.planDraftKeyOf('1796504910953'), null, '普通训练的 id 不是计划工作台');
  assert.equal(L.PB.planDraftKeyOf(null), null);
});

// 防：从模板排到某天，保存时把那份模板当成要改的那一份写回去（模板变成一份带日期的计划）；编辑模板认不出来，存成排在今天的计划
t('模板的草稿键：认得出是模板；新建模板、从模板排到某天都是新建，不指向存着的哪一份', () => {
  const key = (s, e) => L.PB.planDraftKeyOf(L.PB.planBenchId(s, e));
  const tpl = { id: 'sw_9_t', status: 'template' };
  assert.equal(L.PB.planIsTemplate(key(tpl)), true);
  assert.equal(L.PB.planScheduleIdOf(key(tpl)), 'sw_9_t');
  assert.equal(L.PB.planIsTemplate(key(null, { template: true })), true);
  assert.equal(L.PB.planScheduleIdOf(key(null, { template: true })), null);
  const seeded = key(null, { from: 'sw_9_t' });
  assert.equal(L.PB.planIsTemplate(seeded), false, '排出来的是计划');
  assert.equal(L.PB.planScheduleIdOf(seeded), null, '保存是新建一份，不写回模板');
  assert.notEqual(seeded, key(null), '和「安排训练」的新建草稿分槽');
  assert.equal(L.PB.planIsTemplate(key({ ...tpl, status: 'planned' })), false);
});

// 防：已完成的计划改了日期，原样保留 completed 和 linkedWorkoutId —— 新日子上显示「已完成」却没练过，原日子上那场练过的记录失去计划
t('保存计划的去向：已完成改日期＝另排一份（计划中、无关联训练）；跳过改日期回计划中；同一天照旧', () => {
  const done = { date: '2026-12-01', status: 'completed', linkedWorkoutId: 'w1' };
  assert.deepEqual(L.PB.planSaveOf(done, '2026-12-05', false), { fork: true, status: 'planned', linkedWorkoutId: undefined });
  assert.deepEqual(L.PB.planSaveOf(done, '2026-12-01', false), { fork: false, status: 'completed', linkedWorkoutId: 'w1' }, '同一天改别的：仍是那份');
  assert.deepEqual(L.PB.planSaveOf({ ...done, status: 'skipped', linkedWorkoutId: undefined }, '2026-12-05', false), { fork: false, status: 'planned', linkedWorkoutId: undefined });
  assert.deepEqual(L.PB.planSaveOf({ ...done, status: 'planned', linkedWorkoutId: undefined }, '2026-12-05', false), { fork: false, status: 'planned', linkedWorkoutId: undefined });
  assert.deepEqual(L.PB.planSaveOf(undefined, '2026-12-05', false), { fork: false, status: 'planned', linkedWorkoutId: undefined }, '新建');
  assert.deepEqual(L.PB.planSaveOf(done, '', true), { fork: false, status: 'template', linkedWorkoutId: undefined });
});

// 防：把练过的一场存成模板时带上了那天的数 —— 模板钉死在旧数上，之后每次开练都不跟最新记录
t('存为模板：练过的一场只存排了哪些动作，不带逐组目标；模板没有日期和计划关联', () => {
  const cards = [
    benchCard('a', '内收', [benchSet('s0', 40, 12)], { altGroup: 'g', variantId: 'v1', variantName: '单腿' }),
    benchCard('b', '外展', [benchSet('t0', 45, 10)], { altGroup: 'g', warm: true }),
  ];
  const rows = L.PB.benchToPlan(cards, null).map(L.PB.barePlanRow);
  assert.deepEqual(rows.map(r => [r.name, r.variantId, r.altGroup, !!r.warm]), [['内收', 'v1', 'g', false], ['外展', '', 'g', true]]);
  for (const r of rows) for (const k of ['sets', 'targetSets', 'targetReps', 'targetWeight', 'instanceConfig']) assert.equal(k in r, false, k);
  const tpl = L.PB.newTemplate({ title: ' 腿日 ', notes: '' }, rows, 'sw_1_x', '2026-12-05T10:00:00.000Z');
  assert.deepEqual([tpl.status, tpl.date, tpl.title, tpl.notes, tpl.linkedWorkoutId], ['template', '', '腿日', undefined, undefined]);
  assert.equal('gym' in tpl, false);
  assert.equal(L.PB.newTemplate({ title: '腿日', gym: 'fit4less' }, rows, 'sw_2_x', '2026-12-05T10:00:00.000Z').gym, 'fit4less', '组合记着来源的馆');
});

t('计划用哪个馆：按顺序取第一个还在的，删掉的馆不算（得重新选）', () => {
  assert.equal(L.PB.knownGym(['删掉的', undefined, 'B'], ['A', 'B']), 'B');
  assert.equal(L.PB.knownGym(['A', 'B'], ['A', 'B']), 'A');
  assert.equal(L.PB.knownGym([undefined, '删掉的'], ['A']), undefined);
});

// 防：计划编辑页按别的片子取整、或者改一格就把取整值落库——135 lb 存进计划再开练变成 130（作者真机报）
t('计划往返：lb 馆的历史铺进编辑页原样，只改次数存下来，回这个馆开练还是 135 / 225 / 245；kg 馆开练按它的片取整一次', () => {
  const lb = L.makeRounder({ kind: 'plates' }, 'lbs', lbCtx(5), false);
  const kg = L.makeRounder({ kind: 'plates' }, 'kg', { unit: 'kg', plates: [20, 15, 10, 5, 2.5], bar: 20, inc: 5 }, false);
  const hist = [135, 225, 245].map((n, i) => ({ id: `h${i}`, weight: n / K, reps: 5, plateUnit: 'lbs' }));
  const card = { id: 'c', name: '硬拉', category: 'STRENGTH', sets: [], prefillGym: 'F' };
  const fresh = { ...card, sets: L.roundPrefill(hist, card, lb, 'F') };
  const edited = { ...card, sets: fresh.sets.map((s, i) => (i ? s : { ...s, reps: 8 })) };
  const [row] = L.PB.benchToPlan([edited], [fresh]);
  const shown = (r, gym, f) => L.PB.planCardSets(row.sets, card, r, gym, ['weight', 'reps']).map(s => Math.round(s.weight * f * 100) / 100);
  assert.deepEqual(shown(lb, 'F', K), [135, 225, 245]);
  assert.deepEqual(shown(kg, 'G', 1), [60, 100, 110]);
  const ref = L.PB.planCardSets(row.sets, card, kg, 'G', ['weight', 'reps'])[0].prefillRef;
  assert.deepEqual([ref.unit, ref.plan], ['lbs', true]);
});

// ── 计划卡、组合卡的摘要 ──────────────────────────────────────────────
t('计划卡摘要：次数、重量不同写区间，配片按最重一组；辅助写文字；计时 / 有氧写时长距离；没有逐组目标的照旧', () => {
  // 防的错：H-03 只写第一组（60→80→100 写成 60）；M-09 平板、跑步机退化成「3×」「1×」
  const row = (sets, more = {}) => ({ id: 'r', name: 'x', category: 'STRENGTH', sets: sets.map((s, i) => ({ id: `p${i}`, weight: 0, reps: 0, ...s })), ...more });
  const sum = (r, unit = 'kg') => L.PB.planRowSummary(r, unit, 'cn');
  const up = sum(row([{ weight: 60, reps: 5 }, { weight: 80, reps: 5 }, { weight: 100, reps: 5 }]));
  assert.deepEqual(up, { text: '3×5 · 60→100kg', topKg: 100 });
  assert.equal(sum(row([{ weight: 60, reps: 5 }, { weight: 60, reps: 5 }, { weight: 60, reps: 3 }])).text, '3×3–5 · 60kg');
  assert.equal(sum(row([{ weight: 100 / K, reps: 5 }, { weight: 135 / K, reps: 5 }]), 'lbs').text, '2×5 · 100→135lb');
  const assisted = sum(row([{ weight: 30, reps: 8, bodyweightMode: 'assisted' }, { weight: 20, reps: 8, bodyweightMode: 'assisted' }]));
  assert.deepEqual(assisted, { text: '2×8 · 辅助 30→20 kg', topKg: 0 });
  assert.equal(sum(row([{ weight: 5, reps: 8, bodyweightMode: 'weighted' }])).text, '1×8 · 负重 5 kg');
  assert.equal(sum(row([{ weight: 10, reps: 8, bodyweightMode: 'assisted' }, { weight: 5, reps: 8, bodyweightMode: 'weighted' }])).text, '2×8 · 辅助 10 kg→负重 5 kg');
  assert.equal(sum(row([{ duration: 60 }, { duration: 60 }, { duration: 60 }])).text, '3×1:00');
  assert.equal(sum(row([{ duration: 60 }, { duration: 120 }])).text, '2×1:00–2:00');
  L.AP.writeAppPrefs({ distUnit: 'mi' }, 1);
  assert.equal(sum(row([{ duration: 1500, distance: L.distFromDisplay('distance', 2) }])).text, '25:00 · 2 mi');
  L.AP.writeAppPrefs(undefined, 0);
  assert.equal(sum({ id: 'r', name: 'x', category: 'STRENGTH' }).text, '');
  assert.equal(sum({ id: 'r', name: 'x', category: 'STRENGTH', targetSets: 3, targetReps: 10, targetWeight: 40 }).text, '3×10 · 40kg');
  assert.equal(sum(row([{}])).text, '1×');
});

t('组合卡的「最近」：只算照着练过的那天；只存过、改过没练过的没有', () => {
  // 防的错：H-06 把这一份的改动时刻写成「最近」
  const card = (name, more = {}) => ({ id: name, name, sets: [{ id: 's', weight: 20, reps: 8 }], ...more });
  const item = (key, name, names) => ({ key, entry: { members: names.map(n => ({ name: n, variantId: '' })), at: 9e12, ...(name ? { name } : {}) } });
  const done = (d, exs) => ({ id: `w${d}`, date: ago(d), finishedAt: ago(d), exercises: exs });
  const group = (g, names, more = {}) => names.map(n => card(n, { altGroup: g, ...more }));
  const items = [item('a', '推胸组', ['卧推', '飞鸟']), item('b', undefined, ['划船', '下拉']), item('c', '腿', ['深蹲', '腿弯举'])];
  const got = L.AC.comboTrainedAt(items, [
    done(9, group('g1', ['卧推', '飞鸟', '臂屈伸'], { altName: '推胸组' })),
    done(5, group('g2', ['下拉', '划船'])),
    done(3, group('g3', ['卧推'], { altName: '推胸组' })),
    done(1, [card('深蹲'), card('腿弯举')]),
  ], n => n, e => e.variantId);
  assert.deepEqual([got.get('a'), got.get('b'), got.has('c')], [Date.parse(ago(3)), Date.parse(ago(5)), false]);
});

t('计划卡配片和开练同一口径：这一台的杠重 / 单边 / 器械自重，挂不整先吸到开练会填的数；只有杠铃、挂片器械画', () => {
  // 防的错：G-01 女子杠、短杠按 20 kg 标准杠画；G-05 「最接近」向下取、开练却进一档；G-06 单边和器械自重不算
  const rounder = (kind, ctx, unit = 'kg') =>
    L.makeRounder({ kind, stack: 'machine', libKind: kind }, unit, { unit, plates: L.LB.defaultProfile(unit).plates, bar: 20, inc: 2.5, ...ctx }, false);
  const side = (kg, r) => {
    const p = L.PB.planPlates(kg, r);
    return p && [p.perSide, p.startKg === null ? null : Math.round(p.startKg * 100) / 100];
  };
  assert.deepEqual(side(60, rounder('plates', { bar: 15 })), [[20, 2.5], null]);
  assert.deepEqual(side(135 / K, rounder('plates', { bar: 25 }, 'lbs')), [[45, 10], null]);
  assert.deepEqual(side(40, rounder('loaded', { oneSide: true })), [[20, 20], null]);
  assert.deepEqual(side(75, rounder('loaded', { tare: 15 })), [[20, 10], null]);
  assert.deepEqual(side(63, rounder('plates', {})), [[20, 2.5], 65]);
  assert.equal(side(20, rounder('pair', {})), null);
  assert.equal(side(20, rounder('plates', {})), null, '只有空杠');
  assert.equal(side(60, null), null);
});
