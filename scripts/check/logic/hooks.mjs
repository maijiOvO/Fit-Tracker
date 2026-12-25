/**
 * 训练页 hook 的底稿口径（useWorkoutMutations / useGymSwitch 当普通函数跑）：加动作、换做法、换馆、拖过热身线、复制为今天、整组加入。
 * 别的主题测的是各个纯函数；「调用处漏传一个条件」（同馆、热身、只看那天之前）只有真的走一遍 hook 才看得见，出过四次。
 */
import assert from 'node:assert/strict';
import { bundle, t } from '../harness.mjs';
import { L } from './_env.mjs';
import { ago } from './_fixtures.mjs';

const anyExport = expr => `module.exports = Object.create(new Proxy({}, { get: (_, k) => (k === '__esModule' ? true : ${expr}) }));`;
const HOOK_STUBS = {
  ctx: anyExport("() => { const v = globalThis.__hookRig.ctx[String(k)]; if (!v) throw new Error('context used: ' + String(k)); return v; }"),
  // 每次「渲染」从头数格子；effect 不跑
  react: anyExport("k === 'useState' || k === 'useRef' ? v => globalThis.__hookRig[k](v) : k === 'useMemo' ? f => f() : k === 'useCallback' ? f => f : () => {}"),
};
const HK = await bundle(
  ["export { useWorkoutMutations } from './src/hooks/useWorkoutMutations.ts';", "export { useGymSwitch } from './src/hooks/useGymSwitch.ts';"],
  {
    plugins: [{
      name: 'stub-hooks',
      setup(b) {
        b.onResolve({ filter: /contexts\// }, () => ({ path: 'ctx', namespace: 'hook-stub' }));
        b.onResolve({ filter: /^react$/ }, () => ({ path: 'react', namespace: 'hook-stub' }));
        b.onLoad({ filter: /.*/, namespace: 'hook-stub' }, a => ({ contents: HOOK_STUBS[a.path], loader: 'js' }));
      },
    }],
  },
);

/** 动作库：推胸机 / 划船机 / 夹胸机是插销（按馆），卧推是杠铃（不按馆）。历史里的做法 gone 是删掉了的 */
const HOOK_DEFS = [
  { id: 'press', name: { cn: '推胸机', en: 'Press' }, variants: [{ id: 'narrow', name: '窄握' }, { id: 'left', name: '左' }, { id: 'right', name: '右' }] },
  { id: 'row', name: { cn: '划船机', en: 'Row' } },
  { id: 'fly', name: { cn: '夹胸机', en: 'Fly' } },
  { id: 'bench', name: { cn: '卧推', en: 'Bench' }, barbell: true },
  { id: 'roll', name: { cn: '泡沫轴', en: 'Roll' }, category: 'FREE' },
  { id: 'yoga', name: { cn: '瑜伽', en: 'Yoga' }, category: 'FREE' },
].map(d => ({ category: 'STRENGTH', bodyPart: 'subChest', tags: [], variants: [], ...d }));
/** 工作台上是 bench、历史是 workouts（新的在前）的一套 hook。editing＝编辑旧训练；editingId 可以换成编辑组合的那种 id */
function hookRig({ workouts, bench, editing = false, editingId = bench.id }) {
  const slots = [];
  let at = 0;
  const rig = {
    bench,
    toasts: [],
    seeds: [],
    useState: init => {
      const i = at++;
      slots[i] ??= { v: typeof init === 'function' ? init() : init };
      return [slots[i].v, v => (slots[i].v = typeof v === 'function' ? v(slots[i].v) : v)];
    },
    useRef: init => (slots[at++] ??= { current: init }),
  };
  const defOf = name => HOOK_DEFS.find(d => d.name.cn === name);
  const setCurrentWorkout = v => (rig.bench = typeof v === 'function' ? v(rig.bench) : v);
  rig.ctx = {
    useExercisePrefs: {
      findExerciseDef: defOf, variantsOf: name => defOf(name)?.variants ?? [], resolveName: s => s, exerciseOverrides: {}, exerciseMetricConfigs: {},
      variantIdOf: e => e.variantId || undefined,
      liftKey: e => (e.variantId ? `${e.name}（${e.variantName ?? e.variantId}）` : e.name),
      getActiveMetrics: () => ['weight', 'reps'], signedLoadOf: () => false, mergeAliasOf: () => undefined, isDeletedName: () => false,
      seedMetricsIfUnset: (name, metrics) => rig.seeds.push([name, metrics]), barOf: () => undefined,
      attrsOf: d => (d.barbell ? { equipment: 'tagBarbell', resistance: 'plates' } : { equipment: 'tagMachine', resistance: 'stack' }),
    },
    useUserSettingsContext: { unit: 'kg', lang: L.Language.CN, appPrefs: { gyms: {}, gymOverrides: {}, gymKinds: {}, gymTares: {}, gymRigs: {}, gymRigPick: {}, gymAddons: {}, gymAddonPick: {} } },
    useUiOverlay: { toast: m => rig.toasts.push(m), confirm: async () => true, confirmDelete: async () => true },
    useScheduleContext: { schedules: [] },
    useWorkoutContext: {
      workouts, get currentWorkout() { return rig.bench; }, setCurrentWorkout, whenHydrated: async () => {}, getLiveWorkbench: () => null,
      createNewWorkout: () => ({ id: 'copy', date: ago(0), startTime: ago(0), exercises: [] }), setDraftWorkoutId() {}, replaceWorkbench: setCurrentWorkout,
    },
  };
  /** 重新「渲染」一次再取 hook */
  const render = use => {
    globalThis.__hookRig = rig;
    at = 0;
    return use();
  };
  const mutations = () => render(() => HK.useWorkoutMutations({ setActiveTab() {}, getPreviousTab: () => 'dashboard', whenBooted: async () => {} }));
  if (editing) mutations().setEditingWorkoutId(editingId);
  return {
    get bench() { return rig.bench; },
    toasts: rig.toasts,
    seeds: rig.seeds,
    mutations,
    add: (name, opts) => mutations().addExerciseToWorkout(defOf(name), opts),
    copy: async (id, gym) => (await mutations().handleCopyWorkoutToToday(id)).make(gym),
    gymTo: gym => render(HK.useGymSwitch).switchGym(rig.bench, editing ? 'edit' : 'live', gym),
  };
}
const hCard = (id, name, kgs, extra = {}) => ({ id, name, category: 'STRENGTH', sets: kgs.map((kg, i) => ({ id: `${id}_${i}`, weight: kg, reps: 10, plateUnit: 'kg' })), ...extra });
const hPast = (id, days, gym, exercises) => ({ id, date: ago(days), startTime: ago(days), finishedAt: ago(days), gym, exercises });
const hBench = (exercises, extra = {}) => ({ id: 'now', date: ago(0), startTime: ago(0), gym: 'A', exercises, ...extra });
const kgsOf = e => e.sets.map(s => s.weight);
const srcOf = e => [e.prefillFrom, e.prefillGym, e.prefillIds];
/** 没动过的底稿卡：按 kgs 铺、出处写 from 那一场 */
const hDraft = (id, name, kgs, from, extra = {}) => {
  const c = hCard(id, name, kgs, { ...(from ? { prefillFrom: from.date, prefillGym: from.gym, prefillIds: ['old'] } : {}), ...extra });
  return { ...c, sets: c.sets.map(s => ({ ...s, ghost: true, draftAuto: true, prefillRef: { kg: s.weight, unit: 'kg' } })) };
};

await t('复制为今天 · 做法已删的卡回到标准：标准上一次有几张卡就都抄；来源排了两张的一一对应，不各铺全部组', async () => {
  // 防的错：只抄标准上一次的第一张卡，并过场 / 排了两行的那几组丢了
  const std = hPast('std', 5, 'A', [hCard('p1', '推胸机', [40, 45]), hCard('p2', '推胸机', [50])]);
  const gone = (id, kg) => hCard(id, '推胸机', [kg], { variantId: 'gone', variantName: '旧' });
  const one = hPast('one', 2, 'A', [gone('g1', 80)]);
  const two = hPast('two', 1, 'A', [gone('g2', 80), gone('g3', 85)]);
  const rig = hookRig({ workouts: [two, one, std], bench: hBench([]) });
  const [solo] = (await rig.copy('one', 'A')).exercises;
  assert.deepEqual([kgsOf(solo), srcOf(solo)], [[40, 45, 50], [std.date, 'A', ['p1', 'p2']]]);
  const pair = (await rig.copy('two', 'A')).exercises;
  assert.deepEqual(pair.map(kgsOf), [[40, 45], [50]]);
  assert.deepEqual(pair.map(e => e.prefillIds), [['p1'], ['p2']]);
});

await t('底稿 · 各入口故意不同的地方：复制抄点的那场、换馆来源没变只取整、换做法留住做过的行、拖过热身线不借别区的数', async () => {
  // 防的错：把几处铺底稿合成一份时，把这些有意的差别一起抹平
  const newer = hPast('newer', 1, 'A', [hCard('n1', '推胸机', [70])]);
  const older = hPast('older', 9, 'A', [hCard('o1', '推胸机', [40, 45]), hCard('o2', '推胸机', [50])]);
  const inB = hPast('inB', 4, 'B', [hCard('b1', '推胸机', [60]), hCard('b2', '推胸机', [65]), hCard('b3', '卧推', [90])]);
  // 复制：照点的那一场、一张对一张，不是最近一次，也不合并
  const copied = (await hookRig({ workouts: [newer, inB, older], bench: hBench([]) }).copy('older', 'A')).exercises;
  assert.deepEqual(copied.map(e => [kgsOf(e), ...srcOf(e)]), [[[40, 45], older.date, 'A', ['o1']], [[50], older.date, 'A', ['o2']]]);
  // 复制：做法删了、标准也没练过，留着复制来的数，标「确认一下重量」
  const lone = hPast('lone', 2, 'A', [hCard('l1', '推胸机', [80], { variantId: 'gone' })]);
  const [kept] = (await hookRig({ workouts: [lone], bench: hBench([]) }).copy('lone', 'A')).exercises;
  assert.deepEqual([kgsOf(kept), kept.sets[0].checkWeight, kept.variantId, kept.prefillFrom], [[80], true, undefined, lone.date]);

  // 换馆：器械按新馆重挑、两张一一对应；真重量的不重挑；来源没变的只重新取整
  const swap = hookRig({
    workouts: [newer, inB, older],
    bench: hBench([hDraft('d1', '推胸机', [70], newer), hDraft('d2', '推胸机', [70], newer), hDraft('d3', '卧推', [100], newer)]),
  }).gymTo('B').exercises;
  assert.deepEqual(swap.map(e => [kgsOf(e), e.prefillFrom, e.prefillIds]), [[[60], inB.date, ['b1']], [[65], inB.date, ['b2']], [[100], newer.date, ['old']]]);
  const same = hookRig({ workouts: [inB], bench: hBench([hDraft('d1', '推胸机', [62], inB)]) }).gymTo('B').exercises[0];
  assert.deepEqual([kgsOf(same), same.sets[0].id, same.prefillIds], [[62], 'd1_0', ['old']], '同一场：行还是原来的行，不重抄成 60');
  // 换馆：做过一组的卡不重挑
  const begun = hDraft('d1', '推胸机', [70, 70], newer);
  delete begun.sets[0].ghost;
  assert.equal(hookRig({ workouts: [inB], bench: hBench([begun]) }).gymTo('B').exercises[0].prefillFrom, newer.date);

  // 换做法：做过的行留在原位，其余换成新做法同位置的那组，不接上多出来的
  const narrow = hPast('nar', 3, 'A', [hCard('v1', '推胸机', [20, 25, 30], { variantId: 'narrow' })]);
  const variant = (workouts, card, vid) => {
    const rig = hookRig({ workouts, bench: hBench([card]) });
    rig.mutations().switchExerciseVariant(card.id, vid);
    return rig.bench.exercises[0];
  };
  const mixed = variant([narrow], begun, 'narrow');
  assert.deepEqual([kgsOf(mixed), !!mixed.sets[0].ghost, srcOf(mixed)], [[70, 25], false, [narrow.date, 'A', ['v1']]]);
  // 新做法没练过、一组都没动：借这个动作最近一次的，标「确认一下重量」、不留「上次」参考
  const lent = variant([newer], hDraft('d1', '推胸机', [30], older), 'narrow');
  assert.deepEqual([kgsOf(lent), lent.sets[0].checkWeight, lent.sets[0].prefillRef, lent.prefillFrom], [[70], true, undefined, newer.date]);
  // 新做法没练过、已经做了一组：不借，剩下的留着，出处也不动
  const stay = variant([inB], begun, 'narrow');
  assert.deepEqual([kgsOf(stay), stay.sets[1].checkWeight, stay.prefillFrom], [[70, 70], true, newer.date]);

  // 拖过热身线：那个区没练过这个做法就是空行，不借正式组、也不借别的做法
  const drag = hookRig({
    workouts: [newer, hPast('w', 5, 'A', [hCard('w1', '推胸机', [15], { variantId: 'narrow', warm: true })])],
    bench: hBench([hDraft('h1', '划船机', [10], older, { warm: true }), hDraft('d1', '推胸机', [70], newer)]),
  });
  drag.mutations().moveCard(2, 0, false); // 位置条：划船机、分界线、推胸机
  const moved = drag.bench.exercises.find(e => e.id === 'd1');
  assert.deepEqual([moved.warm, kgsOf(moved), srcOf(moved)], [true, [0], [undefined, undefined, undefined]]);
});

await t('底稿 · 每个入口都带全条件：同一个馆优先、热身只抄热身、改旧训练只看那天之前', async () => {
  // 防的错：哪个入口漏传一个条件（换做法、复制漏过热身，换馆漏过日期，复制漏过本馆）
  const at = (id, days, gym, kg, warmKg, v) =>
    hPast(id, days, gym, [hCard(`${id}w`, '推胸机', [warmKg], { warm: true, ...(v ? { variantId: v } : {}) }), hCard(`${id}m`, '推胸机', [kg], v ? { variantId: v } : {})]);
  const past = [at('later', 1, 'A', 95, 35), at('laterN', 1, 'A', 90, 30, 'narrow'), at('other', 5, 'B', 85, 25), at('otherN', 5, 'B', 80, 20, 'narrow'), at('mine', 8, 'A', 60, 15), at('mineN', 8, 'A', 55, 10, 'narrow')];
  const old = { id: 'edit', date: ago(3), startTime: ago(3), finishedAt: ago(3) };
  const rigOf = (exercises, gym = 'A') => hookRig({ workouts: past, bench: hBench(exercises, { ...old, gym }), editing: true });
  for (const warm of [false, true]) {
    const zone = warm ? { warm: true } : {};
    const draft = (extra = {}) => hDraft('d1', '推胸机', [1], null, { ...zone, ...extra });
    const added = rigOf([]);
    added.add('推胸机', { variantId: '', warm });
    assert.deepEqual(kgsOf(added.bench.exercises[0]), [warm ? 15 : 60], '加动作');
    const switched = rigOf([draft()]);
    switched.mutations().switchExerciseVariant('d1', 'narrow');
    assert.deepEqual(kgsOf(switched.bench.exercises[0]), [warm ? 10 : 55], '换做法');
    assert.deepEqual(kgsOf(rigOf([draft()], 'B').gymTo('A').exercises[0]), [warm ? 15 : 60], '换馆');
    const dragged = rigOf([hDraft('x', '划船机', [1], null, { warm: true }), hDraft('d1', '推胸机', [1], null, warm ? {} : { warm: true })]);
    dragged.mutations().moveCard(warm ? 2 : 1, warm ? 0 : 2, false);
    assert.deepEqual(kgsOf(dragged.bench.exercises.find(e => e.id === 'd1')), [warm ? 15 : 60], '拖过热身线');
    // 复制为今天：抄到今天，没有「那天之前」
    const src = hPast('src', 6, 'B', [hCard('s1', '推胸机', [77], { ...zone, variantId: 'gone' })]);
    const [c] = (await hookRig({ workouts: [at('b0', 0.5, 'B', 85, 25), ...past, src], bench: hBench([]) }).copy('src', 'A')).exercises;
    assert.deepEqual(kgsOf(c), [warm ? 35 : 95], '复制为今天');
  }
});

/** 点「组合」栏的一行：members 是 [名字, 做法]，做法不写＝不分做法 */
const addCombo = (rig, members) =>
  rig.mutations().addComboToWorkout({ key: 'x', name: '推', at: 0, members: members.map(([name, variantId]) => ({ name, ...(variantId === undefined ? {} : { variantId }) })) });
await t('整组加入 · 每个成员都用组合里写明的做法，不看它排第几；没写做法的、做法已删的按上一次', async () => {
  // 防的错：只有第一个成员按组合里的做法建，其余的按各自上一次的 —— 「划船 ⇄ 窄握推胸」加进来是「划船 ⇄ 标准推胸」
  const past = [hPast('w1', 1, 'A', [hCard('p1', '推胸机', [70])]), hPast('w2', 5, 'A', [hCard('p2', '推胸机', [40], { variantId: 'narrow' })])];
  const rows = (...members) => {
    const rig = hookRig({ workouts: past, bench: hBench([]) });
    addCombo(rig, members);
    return rig.bench.exercises.map(e => [e.name, e.variantId ?? '', kgsOf(e)[0]]);
  };
  assert.deepEqual(rows(['划船机'], ['推胸机', 'narrow']), [['划船机', '', 0], ['推胸机', 'narrow', 40]]);
  assert.deepEqual(rows(['推胸机', 'narrow'], ['划船机']), [['推胸机', 'narrow', 40], ['划船机', '', 0]]);
  assert.deepEqual(rows(['划船机'], ['推胸机']), [['划船机', '', 0], ['推胸机', '', 70]]);
  assert.deepEqual(rows(['划船机'], ['推胸机', 'gone']), [['划船机', '', 0], ['推胸机', '', 70]]);
});
await t('整组加入 · 每个新成员都种下第一次的记录项，不只第一个', async () => {
  // 防的错：组合里第二个计时动作落回重量 × 次数，和单独加、从计划开练不一样
  const rig = hookRig({ workouts: [], bench: hBench([]) });
  addCombo(rig, [['泡沫轴'], ['推胸机'], ['瑜伽']]);
  assert.deepEqual(rig.seeds, [['泡沫轴', ['duration']], ['瑜伽', ['duration']]]);
});
await t('整组加入 · 成员本场都有时并现成的单卡、不多建一张；热身卡和别的组里的不并，再点一次是再加一整组', async () => {
  // 防的错：每个成员本场都有过，就拿第一个成员当「自己」再建一张，单卡留在外面、组里多一张重复的
  const rigOf = (exercises, extra) => hookRig({ workouts: [], bench: hBench(exercises), ...extra });
  const shape = rig => {
    const gids = [...new Set(rig.bench.exercises.map(e => e.altGroup).filter(Boolean))];
    return rig.bench.exercises.map(e => `${e.id.startsWith('exercise_') ? '新' : e.id}${e.warm ? '*' : ''}${e.altGroup ? gids.indexOf(e.altGroup) + 1 : ''}`).join(' ');
  };
  const pair = [['推胸机'], ['划船机']];
  const press = hDraft('p', '推胸机', [40]), row = hDraft('r', '划船机', [30]), other = hDraft('x', '卧推', [60]);
  const both = rigOf([row, other, press]);
  assert.ok(addCombo(both, pair));
  assert.equal(shape(both), 'p1 r1 x', '照组合里的先后，整组落在最靠前那张的位置');
  assert.deepEqual(both.bench.exercises.map(e => e.altName), ['推', '推', undefined]);
  addCombo(both, pair);
  assert.equal(shape(both), 'p1 r1 x 新2 新2', '再点一次');
  const one = rigOf([press, other]);
  addCombo(one, pair);
  assert.equal(shape(one), 'p1 新1 x');
  // 一个只在热身区、一个是单卡：热身的留在热身区，另建一张；单卡并进来
  const warm = rigOf([{ ...row, warm: true }, press]);
  addCombo(warm, pair);
  assert.equal(shape(warm), 'r* p1 新1');
  // 左右分记：同名成员按做法认
  const left = rigOf([hDraft('l', '推胸机', [20], null, { variantId: 'left' })]);
  addCombo(left, [['推胸机', 'left'], ['推胸机', 'right']]);
  assert.equal(shape(left), 'l1 新1');
  assert.deepEqual(left.bench.exercises.map(e => e.variantId), ['left', 'right']);
  // 上一次练的是标准，也建出「左 ⇄ 右」、各抄各的数，不是「标准 ⇄ 右」
  const sides = hookRig({
    workouts: [hPast('s', 1, 'A', [hCard('s0', '推胸机', [90])]), hPast('lr', 5, 'A', [hCard('sl', '推胸机', [15], { variantId: 'left' }), hCard('sr', '推胸机', [20], { variantId: 'right' })])],
    bench: hBench([]),
  });
  addCombo(sides, [['推胸机', 'left'], ['推胸机', 'right']]);
  assert.deepEqual(sides.bench.exercises.map(e => [e.variantId, ...kgsOf(e)]), [['left', 15], ['right', 20]]);
  // 不同名的组：本场那张换了做法也认名字并进来
  const other2 = rigOf([hDraft('n', '推胸机', [20], null, { variantId: 'narrow' })]);
  addCombo(other2, [['推胸机', ''], ['划船机', '']]);
  assert.equal(shape(other2), 'n1 新1');
  // 编辑旧训练：加进组的都算做过的
  const edit = rigOf([press, row], { editing: true });
  addCombo(edit, pair);
  assert.deepEqual([shape(edit), edit.bench.exercises.some(e => e.sets.some(s => s.ghost))], ['p1 r1', false]);
  // 编辑动作组合：整台就是这个组合，已有的不动、缺的补上，不另成组；加完超过上限一张都不加
  const template = rigOf([press], { editing: true, editingId: L.PB.planBenchId({ id: 't1', status: 'template' }) });
  addCombo(template, pair);
  assert.equal(shape(template), 'p 新');
  const crowd = Array.from({ length: 15 }, (_, i) => hDraft(`c${i}`, '卧推', [60]));
  const full = rigOf(crowd, { editing: true, editingId: L.PB.planBenchId({ id: 't1', status: 'template' }) });
  assert.equal(addCombo(full, pair), '');
  assert.deepEqual([full.bench.exercises.length, full.toasts.length], [15, 1]);
});
