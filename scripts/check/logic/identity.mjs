/** 动作身份：并入、删做法、同名重建、器材库合并、改名接回之后还认得出同一个动作 */
import assert from 'node:assert/strict';
import { t } from '../harness.mjs';
import { L } from './_env.mjs';
import { NOW, ago } from './_fixtures.mjs';

// ── 动作身份（上架审查第 17 批）：并入、删做法、同名重建之后，读时别名之外的地方也认得出同一个动作 ──────────
/** 照 ExercisePrefsContext 的接法，把一份动作库状态绑成读取口径（全走 utils/liftIdentity 的纯函数） */
function identity(st, builtins = []) {
  const idx = L.buildNameIndex(builtins, st.customs, st.overrides);
  const def = n => idx.get((n || '').trim());
  const m = d => L.mergeOverride(d, st.overrides[d.id]);
  const aliases = d => st.overrides[d.id]?.variantAliases ?? d.variantAliases ?? {};
  const aliasOf = n => {
    const d = def(n);
    return (d && L.ownValue(aliases(d), (n || '').trim())) || undefined;
  };
  const sources = L.LI.mergedSourcesByName([...builtins, ...st.customs], st.overrides);
  const source = n => sources.get((n || '').trim());
  const vid = ex => {
    const d = def(ex.name);
    return d ? L.LI.variantIdOfDef(ex, d, st.overrides[d.id], source(ex.name)) : ex.variantId || undefined;
  };
  const label = ex => {
    const d = def(ex.name);
    const chain = L.LI.mergedChainOf(source(ex.name), [...builtins, ...st.customs], st.overrides);
    return L.LI.variantLabelIn(ex, vid(ex), d ? m(d).variants ?? [] : [], d ? m(d).deletedVariants : undefined, chain.flatMap(s => [...(s.variants ?? []), ...(s.deletedVariants ?? [])]));
  };
  const resolve = n => {
    const d = def(n);
    return d ? L.mergedName(d, st.overrides[d.id]).cn : n;
  };
  const liftKey = ex => (label(ex) ? `${resolve(ex.name)}（${label(ex)}）` : resolve(ex.name));
  const stableId = ex => L.LI.stableIdIn(def(ex.name)?.id, vid(ex), liftKey(ex));
  const all = [...builtins, ...st.customs];
  const canonical = key =>
    L.LI.canonicalLiftIdIn(key, {
      stableIdOf: stableId,
      known: n => !!def(n),
      mergedNamesOf: id => {
        const d = all.find(x => x.id === id);
        return d && st.overrides[id]?.mergedInto ? L.EM.mergeNamesOf(m(d)) : undefined;
      },
      isAlias: n => !!aliasOf(n),
      foldedOf: id => {
        const d = all.find(x => x.id === id);
        return d && { folded: m(d).foldedVariants, redirects: m(d).variantRedirects };
      },
    });
  return { def, vid, label, resolve, liftKey, stableId, aliasOf, aliases, canonical, isAlias: n => !!aliasOf(n) };
}
const idDef = (id, cn, variants) => ({ id, name: { cn, en: cn }, bodyPart: 'subChest', tags: [], category: 'STRENGTH', ...(variants ? { variants } : {}) });
const mergeIn = (st, src, tgt, newId) => L.EM.planMerge([], st, src, tgt, { lang: 'cn', named: l => l ?? [], newId }).state;
const summariesOf = (I, ws) =>
  L.buildLiftSummaries({
    workouts: ws,
    stableIdOf: I.stableId,
    liftKey: I.liftKey,
    resolveName: I.resolve,
    signedLoadOf: () => false,
    getActiveMetrics: () => ['weight', 'reps'],
  });
const oneSet = (id, d, ex, kg) => ({ id, date: ago(d), exercises: [{ id: `${id}_e`, category: 'STRENGTH', sets: [{ id: `${id}_s`, weight: kg, reps: 5 }], ...ex }] });

/** T「杠铃平板卧推」自带宽握 v_t；S「史密斯卧推」自带宽握 v_a；S 并入 T 成做法 v_m */
const benchMerged = () =>
  mergeIn({ customs: [idDef('T', '杠铃平板卧推', [{ id: 'v_t', name: '宽握' }]), idDef('S', '史密斯卧推', [{ id: 'v_a', name: '宽握' }])], overrides: {} }, 'S', 'T', 'v_m');
const benchWs = [
  oneSet('w1', 1, { name: '杠铃平板卧推', variantId: 'v_t', variantName: '宽握' }, 60),
  oneSet('w2', 2, { name: '史密斯卧推', variantId: 'v_a', variantName: '宽握' }, 90),
  oneSet('w3', 3, { name: '史密斯卧推' }, 100),
];

// 防 I-02：整体并入只认源动作现有的做法，早先并回默认 / 并进别的做法的又拆成单独一项，目标的「已达成」跟着没了
t('整体并入：源动作早先并过的做法照样算一个（并回默认的、并进别的做法的、连环并入都是），目标仍达成', () => {
  let st = {
    customs: [idDef('T', '平板卧推'), idDef('S', '窄距卧推', [{ id: 'v_w', name: '宽握' }, { id: 'v_s', name: '停顿' }, { id: 'v_p', name: '暂停' }])],
    overrides: {},
  };
  st = L.EM.planFoldVariant([], st, 'S', 'v_w', '宽握');
  st = L.EM.planFoldVariantInto([], st, 'S', 'v_s', 'v_p');
  const ws = [
    oneSet('w1', 20, { name: '窄距卧推', variantId: 'v_w', variantName: '宽握' }, 80),
    oneSet('w2', 15, { name: '窄距卧推' }, 72),
    oneSet('w3', 10, { name: '窄距卧推', variantId: 'v_s', variantName: '停顿' }, 60),
    oneSet('w4', 5, { name: '窄距卧推', variantId: 'v_p', variantName: '暂停' }, 65),
  ];
  const check = (st, into, head, tail) => {
    const I = identity(st);
    assert.deepEqual(ws.map(w => I.vid(w.exercises[0])), [head, head, tail, tail]);
    assert.equal(I.liftKey(ws[2].exercises[0]), I.liftKey(ws[3].exercises[0]));
    const lifts = summariesOf(I, ws);
    assert.equal(lifts.length, 2);
    const goal = { id: 'g', type: 'strength', unit: 'kg', startDate: ago(30), targetValue: 78, lift: 'S|v_w', metric: 'weight' };
    const view = L.G.goalView(goal, { lifts, workouts: [], weightEntries: [], measurements: [], canonical: I.canonical, inLibrary: () => false, metricsOf: () => ['weight', 'reps'], now: new Date(NOW) });
    assert.deepEqual([view.current, view.done], [80, true]);
    assert.equal(I.canonical('S|v_s'), `${into}|${tail}`);
  };
  const merged = mergeIn(st, 'S', 'T', 'v_m');
  check(merged, 'T', 'v_m', 'v_m/v_p');
  // 目标又整个并进第三个动作：记录名还是最早那个动作的，账也按它的算
  check(mergeIn({ ...merged, customs: [...merged.customs, idDef('U', '卧推架卧推')] }, 'T', 'U', 'v_n'), 'U', 'v_n/v_m', 'v_n/v_m/v_p');
});

t('并入：做法带走源动作生效的器材和阻力，跟目标一样才跟动作走', () => {
  const variantOf = (s, tg) => {
    const st = mergeIn({ customs: [{ ...idDef('T', '高位下拉'), ...tg }, { ...idDef('S', '器械高位下拉'), ...s }], overrides: {} }, 'S', 'T', 'v_m');
    return st.customs.find(d => d.id === 'T').variants.find(v => v.id === 'v_m');
  };
  // 防的错：源只有旧 tags（没有 equipment 字段）时按原始字段比，当成没器材，并进来做法丢了器材（现在靠 mergeOverride 换算）
  assert.equal(variantOf({ tags: ['tagMachine'] }, { equipment: 'tagCable', tags: ['tagCable'] }).equipment, 'tagMachine');
  // 防的错：同器材不同阻力（挂片器械并进配重片器械）没写在做法上，历史按配重片画
  const v = variantOf({ equipment: 'tagMachine', resistance: 'plates' }, { equipment: 'tagMachine', resistance: 'stack' });
  assert.deepEqual([v.equipment, v.resistance], ['tagMachine', 'plates']);
  // 器材阻力都一样：做法不写，跟着动作走
  assert.equal(variantOf({ tags: ['tagMachine'] }, { equipment: 'tagMachine' }).equipment, undefined);
});

// 防 C33#5：源动作自带的做法和目标的同名做法拼出同一个项目键，纪录混算（宽握两场、最好 90）
t('并入后：源自带的「宽握」和目标自己的「宽握」分开算纪录，源的标准落在并入做法上', () => {
  const I = identity(benchMerged());
  const lifts = summariesOf(I, benchWs);
  assert.equal(lifts.length, 3);
  const by = Object.fromEntries(lifts.map(l => [l.stableId, l]));
  assert.equal(by['T|v_t'].best.weight.value, 60);
  assert.equal(by['T|v_t'].sessions.length, 1);
  assert.equal(by['T|v_m/v_a'].best.weight.value, 90);
  assert.equal(by['T|v_m'].best.weight.value, 100);
  assert.equal(by['T|v_m/v_a'].key, '杠铃平板卧推（史密斯卧推 · 宽握）');
});

// 防 C30：目标 / 特别关注存的旧稳定键在并入、补建自建动作之后找不到，目标卡静默变成 0 / 目标
t('旧稳定键规范化：并入源「S|」「S|v_a」、连环并入、手填名补建成自建动作；目标绑的动作找不到时明说 missing', () => {
  const st = benchMerged();
  const I = identity(st);
  assert.equal(I.canonical('S|'), 'T|v_m');
  assert.equal(I.canonical('S|v_a'), 'T|v_m/v_a');
  assert.equal(I.canonical('T|v_t'), 'T|v_t');
  // 连环并入 A→B→C：A 的旧键落在 C 上 A 的名字指向的那个做法
  let chain = { customs: [idDef('3', '窄距高位下拉'), idDef('2', '宽握高位下拉'), idDef('1', '高位下拉')], overrides: {} };
  chain = mergeIn(chain, '3', '2', 'vB');
  chain = mergeIn(chain, '2', '1', 'vC');
  const IC = identity(chain);
  assert.equal(IC.canonical('3|'), IC.stableId({ name: '窄距高位下拉' }));
  assert.equal(IC.canonical('3|'), '1|vC/vB');
  // 手填的「name:X」：后来补建成自建动作 X
  assert.equal(identity({ customs: [], overrides: {} }).canonical('name:哑铃耸肩'), 'name:哑铃耸肩');
  assert.equal(identity({ customs: [idDef('X', '哑铃耸肩')], overrides: {} }).canonical('name:哑铃耸肩'), 'X|');
  // 目标进度：绑「S|」= 那一组（源的标准）的最好成绩；绑一个已经不存在的键 → missing，不是 0
  const lifts = summariesOf(I, benchWs);
  const goal = lift => ({ id: 'g', type: 'strength', unit: 'kg', startDate: ago(30), targetValue: 120, lift, metric: 'weight' });
  const data = { lifts, workouts: [], weightEntries: [], measurements: [], canonical: I.canonical, inLibrary: () => false, metricsOf: () => ['weight', 'reps'], now: new Date(NOW) };
  const hit = L.G.goalView(goal('S|'), data);
  assert.equal(hit.current, 100);
  assert.equal(hit.missing, undefined);
  const gone = L.G.goalView(goal('Q|'), data);
  assert.equal(gone.missing, true);
});

// 防 C32：被并动作按名字存的记录项 / 备注 / 收藏被 byDisplayName 用源的键顶到目标上，拆回后也搬不回去
t('并入后：源的记录项 / 备注 / 收藏不顶到目标上，读写都不认源的键；目标有自己的键时以它为准', () => {
  const st = mergeIn({ customs: [idDef('PW', '加重引体向上'), idDef('PU', 'Pull Up')], overrides: {} }, 'PU', 'PW', 'v_m1');
  const I = identity(st);
  for (const raw of [{ 'Pull Up': ['reps'] }, { 'Pull Up': '握距窄' }, { 'Pull Up': 1700000000000 }]) {
    const view = L.byDisplayName(raw, I.resolve, I.isAlias);
    assert.equal(view['加重引体向上'], undefined, '回落默认（记录项）/ 没有备注 / 没收藏');
    assert.deepEqual(L.rawKeysIn(raw, '加重引体向上', I.resolve, I.isAlias), []);
    assert.deepEqual(L.rawKeysIn(raw, 'Pull Up', I.resolve, I.isAlias), []);
  }
  const both = { 'Pull Up': ['reps'], 加重引体向上: ['weight', 'reps'] };
  assert.deepEqual(L.byDisplayName(both, I.resolve, I.isAlias)['加重引体向上'], ['weight', 'reps']);
  assert.deepEqual(L.rawKeysIn(both, '加重引体向上', I.resolve, I.isAlias), ['加重引体向上']);
  // 没有自己的键时新写入落在目标的显示名上（toggleMetric：own ?? resolveName）
  assert.equal(I.resolve('Pull Up'), '加重引体向上');
});

// 防：并回默认后旧记录还按原做法单独算（纪录、底稿、列表各一份）；做法进了墓碑、同名新建又接回被并掉的 id；绑在它身上的目标失联
t('做法并回默认：带这个 id 的记录按默认认、稳定键和默认同一个；做法从表上消失且不进墓碑；默认没起名就用它的名字；存的旧稳定键读成默认的', () => {
  const st0 = { customs: [idDef('T', '坐姿单手划船', [{ id: 'v_low', name: '靠下' }, { id: 'v_up', name: '靠上' }])], overrides: {} };
  const st = L.EM.planFoldVariant([], st0, 'T', 'v_low', '靠下');
  const T = st.customs.find(d => d.id === 'T');
  assert.deepEqual(T.variants.map(v => v.id), ['v_up']);
  assert.deepEqual(T.deletedVariants ?? [], []);
  assert.deepEqual(T.foldedVariants, ['v_low']);
  assert.equal(T.standardName, '靠下');
  const I = identity(st);
  const old = { name: '坐姿单手划船', variantId: 'v_low', variantName: '靠下' };
  assert.equal(I.vid(old), undefined);
  assert.equal(I.label(old), '');
  assert.equal(I.stableId(old), I.stableId({ name: '坐姿单手划船' }));
  assert.equal(I.vid({ name: '坐姿单手划船', variantId: 'v_up' }), 'v_up');
  assert.equal(I.canonical('T|v_low'), 'T|');
  assert.equal(I.canonical('T|v_up'), 'T|v_up');
  // 默认已经有名字：不被并进来的做法名顶掉
  const named = { customs: [{ ...st0.customs[0], standardName: '老做法' }], overrides: {} };
  assert.equal(L.EM.planFoldVariant([], named, 'T', 'v_low', '靠下').customs[0].standardName, '老做法');
  // 表上没有的做法：不动
  assert.equal(L.EM.planFoldVariant([], st0, 'T', 'v_x', 'x'), null);
  // 同名再建是一个新做法，不接回并掉的 id
  assert.equal(L.EM.planAddVariant(T.variants, T.deletedVariants ?? [], l => l, '靠下', 'v_new').id, 'v_new');
});
// 防：同一根杆子起了两个名字，合并后旧记录还单独算一份（纪录、底稿、列表各一份）；被并的进墓碑、同名再建接回；连环合并认不到头；写成环卡死
t('做法并进另一个做法：带它的记录按目标认、稳定键同一个；被并的不进墓碑；早先并进它的改指目标；环不卡死', () => {
  const st0 = { customs: [idDef('T', '绳索弯举', [{ id: 'a', name: '90°曲杆' }, { id: 'b', name: '短曲杆' }, { id: 'c', name: '直杆' }])], overrides: {} };
  const st = L.EM.planFoldVariantInto([], st0, 'T', 'a', 'b');
  const T = st.customs.find(d => d.id === 'T');
  assert.deepEqual(T.variants.map(v => v.id), ['b', 'c']);
  assert.deepEqual(T.deletedVariants ?? [], []);
  assert.deepEqual(T.variantRedirects, { a: 'b' });
  const I = identity(st);
  const old = { name: '绳索弯举', variantId: 'a', variantName: '90°曲杆' };
  assert.equal(I.vid(old), 'b');
  assert.equal(I.label(old), '短曲杆');
  assert.equal(I.stableId(old), I.stableId({ name: '绳索弯举', variantId: 'b' }));
  assert.equal(I.canonical('T|a'), 'T|b');
  assert.equal(I.canonical('T|c'), 'T|c');
  // 再把 b 并进 c：a 也写平指到 c
  const st2 = L.EM.planFoldVariantInto([], st, 'T', 'b', 'c');
  assert.deepEqual(st2.customs[0].variantRedirects, { a: 'c', b: 'c' });
  assert.equal(identity(st2).vid(old), 'c');
  // 再把 c 并回默认：沿链走到 c、c 在 folded 里 → 默认
  const st3 = L.EM.planFoldVariant([], st2, 'T', 'c', '直杆');
  assert.equal(identity(st3).vid(old), undefined);
  assert.equal(identity(st3).canonical('T|a'), 'T|');
  // 同一个、不在表上：不动
  assert.equal(L.EM.planFoldVariantInto([], st0, 'T', 'a', 'a'), null);
  assert.equal(L.EM.planFoldVariantInto([], st0, 'T', 'a', 'x'), null);
  // 环：停在走回的地方，不卡死
  assert.equal(L.LI.foldedIdIn('a', { redirects: { a: 'b', b: 'a' } }), 'a');
});
// 防：跨动作改做法名时，某个动作里已有同名做法 → 一个动作下两个同名做法（选哪个都对不上纪录）；默认就叫这个名字时同理；
// 并入生成的做法被并掉后旧记录（靠别名认）和「拆回」都丢了
t('按做法名跨动作改名：没撞名的改名；撞名的在那个动作里合成一个（含默认）；并入生成的反过来留它、改它的名；两个都是并入生成的跳过', () => {
  let st = {
    customs: [
      idDef('A', '绳索弯举', [{ id: 'a1', name: '90°曲杆' }, { id: 'a2', name: '短曲杆' }]),
      idDef('B', '绳索下压', [{ id: 'b1', name: '90°曲杆' }]),
      { ...idDef('C', '划船', [{ id: 'c1', name: '90°曲杆' }]), standardName: '短曲杆' },
      idDef('D', '高位下拉'),
      idDef('S', '短曲杆高位下拉'),
    ],
    overrides: {},
  };
  st = L.EM.planMerge([], st, 'S', 'D', { lang: 'cn', named: l => l ?? [], newId: 'd2' }).state;
  st = L.EM.writeDef(st, 'D', { variants: [{ id: 'd1', name: '90°曲杆' }, ...st.customs.find(d => d.id === 'D').variants] });
  assert.equal(st.customs.find(d => d.id === 'D').variants[1].name, '短曲杆');
  const uses = [['A', 'a1'], ['B', 'b1'], ['C', 'c1'], ['D', 'd1']].map(([defId, variantId]) => ({ defId, variantId }));
  const r = L.EM.planRenameVariantsNamed([], st, uses, '短曲杆', l => l ?? []);
  const def = id => r.state.customs.find(d => d.id === id);
  assert.deepEqual(def('A').variants.map(v => [v.id, v.name]), [['a2', '短曲杆']]);
  assert.deepEqual(def('A').variantRedirects, { a1: 'a2' });
  assert.deepEqual(def('B').variants.map(v => [v.id, v.name]), [['b1', '短曲杆']]);
  assert.deepEqual([def('C').variants, def('C').foldedVariants], [[], ['c1']]);
  // D：d2 是并入生成的 → d1 并进 d2，d2 不动
  assert.deepEqual(def('D').variants.map(v => [v.id, v.name]), [['d2', '短曲杆']]);
  assert.deepEqual(def('D').variantRedirects, { d1: 'd2' });
  assert.equal(r.merged, 3);
  assert.deepEqual(r.moves, [['|A|a1', '|A|a2'], ['|C|c1', '|C|'], ['|D|d1', '|D|d2']]);
  assert.deepEqual(r.skipped, []);
  // 被改名的那个是并入生成的、撞上的不是：反过来并，它改名
  const st2 = L.EM.planRenameVariantsNamed([], st, [{ defId: 'D', variantId: 'd2' }], '90°曲杆', l => l ?? []).state;
  assert.deepEqual(st2.customs.find(d => d.id === 'D').variants.map(v => [v.id, v.name]), [['d2', '90°曲杆']]);
  assert.deepEqual(st2.customs.find(d => d.id === 'D').variantRedirects, { d1: 'd2' });
});
// 防 C29：删掉并入生成的做法只滤 variants，别名指向死 id、来源还挂着 mergedInto，旧记录整批落进目标的「标准」
t('删并入生成的做法：一次拆回全部来源（别名、mergedInto、hidden 都清掉），做法进墓碑；名字各自解析回自己', () => {
  let st = { customs: [idDef('T', '高位下拉'), idDef('S1', '窄距高位下拉'), idDef('S2', '高位下拉（窄距）')], overrides: {} };
  st = mergeIn(st, 'S1', 'T', 'v_m');
  st = mergeIn(st, 'S2', 'T', 'v_other');
  assert.equal(st.customs.find(d => d.id === 'T').variantAliases['高位下拉（窄距）'], 'v_m', '同名做法直接认那一个');
  const { state, unmerged } = L.EM.planRemoveVariant([], st, 'T', 'v_m');
  assert.deepEqual(unmerged.sort(), ['S1', 'S2']);
  const T = state.customs.find(d => d.id === 'T');
  assert.deepEqual(Object.keys(T.variantAliases), []);
  assert.equal(T.variants.some(v => v.id === 'v_m'), false);
  assert.deepEqual(T.deletedVariants.map(v => [v.id, v.name]), [['v_m', '窄距']]);
  for (const s of ['S1', 'S2']) {
    assert.equal(state.overrides[s].mergedInto, undefined);
    assert.equal(state.overrides[s].hidden, undefined);
  }
  const idx = L.buildNameIndex([], state.customs, state.overrides);
  assert.equal(idx.get('窄距高位下拉').id, 'S1');
  assert.equal(idx.get('高位下拉（窄距）').id, 'S2');
  // 孤儿（这批之前删并入做法留下的）认得出来：mergedInto 还在、别名指向的做法没了
  const orphan = { ...st, customs: st.customs.map(d => (d.id === 'T' ? { ...d, variants: [] } : d)) };
  assert.deepEqual(L.EM.orphanMergesIn([], orphan).sort(), ['S1', 'S2']);
  assert.deepEqual(L.EM.orphanMergesIn([], st), []);
});

// 防 gap-6#7：删做法后同名重建得到新 id，liftKey / PR 按名字算、底稿 / 馆设置 / 稳定键按 id 算，两套口径分叉
t('同名新建做法：接回墓碑里最后删的那条（带回器材）；改名改成墓碑里的名字被拒；删掉的内置做法同名新建就放回去', () => {
  const tomb = [{ id: 'v_older', name: '宽握' }, { id: 'v_old', name: '宽握', equipment: 'tagDumbbell' }];
  const r = L.EM.planAddVariant([], tomb, l => l, '宽握', 'v_new');
  assert.equal(r.id, 'v_old');
  assert.equal(r.list[0].equipment, 'tagDumbbell');
  assert.equal(L.EM.planAddVariant([], tomb, l => l, '窄握', 'v_new').id, 'v_new');
  assert.equal(L.EM.variantNameStatus({ name: '宽握', variants: [], deleted: tomb }).kind, 'deleted');
  assert.equal(L.EM.variantNameStatus({ name: '窄握', variants: [], deleted: tomb }).kind, 'ok');
  // 删一个自己的做法 → 进墓碑；接回后墓碑里摘掉
  const st0 = { customs: [idDef('C', '划船', [{ id: 'v1', name: '宽握', equipment: 'tagCable' }])], overrides: {} };
  const del = L.EM.withVariantsIn([], st0, 'C', []);
  assert.deepEqual(del.customs[0].deletedVariants, [{ id: 'v1', name: '宽握', equipment: 'tagCable' }]);
  const back = L.EM.planAddVariant([], del.customs[0].deletedVariants, l => l, '宽握', 'v_new');
  assert.equal(L.EM.withVariantsIn([], del, 'C', back.list).customs[0].deletedVariants, undefined);
  // 内置做法（罗马尼亚硬拉的哑铃）删掉后同名新建：放回原 id，removedVariants 摘掉
  const rdl = { customs: [], overrides: { romanian_deadlift: { variants: [], removedVariants: ['eq_db'] } } };
  const add = L.EM.planAddVariant([], [{ id: 'eq_db', name: '', equipment: 'tagDumbbell' }], l => l.map(v => ({ ...v, name: '哑铃' })), '哑铃', 'v_new');
  assert.equal(add.id, 'eq_db');
  const after = L.EM.withVariantsIn(L.DEFAULT_EXERCISES, rdl, 'romanian_deadlift', add.list);
  assert.equal(after.overrides.romanian_deadlift.removedVariants, undefined);
});

// 防 gap-2#4、gap-2#1②：新卡沿用上一次已删的做法（下一场又带回来）；旧计划存的并入别名配上标准的底稿
t('新卡的来源（cardSourceFor）：上次的做法已删 → 按标准、抄标准的上一次；名字是并入别名 → 换成目标名、写明做法、按它找底稿', () => {
  const rdlWs = [
    oneSet('r1', 1, { name: '罗马尼亚硬拉', variantId: 'eq_db', variantName: '哑铃' }, 22.5),
    oneSet('r2', 5, { name: '罗马尼亚硬拉' }, 60),
  ];
  const a = L.LI.cardSourceFor({
    name: '罗马尼亚硬拉',
    aliasOf: () => undefined,
    resolveName: n => n,
    live: () => false,
    findLast: v => L.findLastIn(rdlWs, n => n, e => e.variantId, '罗马尼亚硬拉', v),
    variantIdOf: e => e.variantId,
  });
  assert.equal(a.variantId, undefined);
  assert.equal(a.last.ex.sets[0].weight, 60);
  const st = mergeIn({ customs: [idDef('T', '高位下拉'), idDef('S', '窄距高位下拉')], overrides: {} }, 'S', 'T', 'v_m');
  const I = identity(st);
  const ws = [oneSet('p1', 1, { name: '高位下拉' }, 60), oneSet('p2', 5, { name: '窄距高位下拉' }, 45)];
  const b = L.LI.cardSourceFor({
    name: '窄距高位下拉',
    aliasOf: I.aliasOf,
    resolveName: I.resolve,
    live: v => (st.customs.find(d => d.id === 'T').variants ?? []).some(x => x.id === v),
    findLast: v => L.findLastIn(ws, I.resolve, I.vid, '窄距高位下拉', v),
    variantIdOf: I.vid,
  });
  assert.deepEqual([b.name, b.variantId, b.last.ex.sets[0].weight], ['高位下拉', 'v_m', 45]);
});

// 防：合并器材后还有动作 / 做法 / 墓碑指着已经不存在的器材（显示成无器材、取整变不计重）；合并让一个动作下出现两个同名做法；
// 没碰到的动作被换了引用（commitLib 靠引用判断，会把整库重写一遍）
t('器材库 · 合并：动作、做法、墓碑都改指目标，tags 镜像跟着；同动作已有按目标建的做法时两个合成一个；动作本身就是目标时并回默认；没用到的条目保持原引用', () => {
  const untouched = { id: 'c0', name: { cn: '深蹲', en: '' }, bodyPart: '', equipment: 'tagBarbell' };
  const st = {
    customs: [
      untouched,
      { id: 'c1', name: { cn: '推肩', en: '' }, bodyPart: '', equipment: 'ct_b', tags: ['ct_b'], resistance: 'plates' },
      { id: 'c2', name: { cn: '卧推', en: '' }, bodyPart: '', equipment: 'tagBarbell', variants: [{ id: 'v1', name: '', equipment: 'ct_a' }, { id: 'v2', name: '', equipment: 'ct_b' }] },
    ],
    overrides: { sq: { variants: [{ id: 'v3', name: '', equipment: 'CT_B' }], deletedVariants: [{ id: 'v4', name: '旧', equipment: 'ct_b' }] } },
  };
  const nameOf = x => ({ ct_a: '史密斯架', ct_b: '史密斯机' })[x] ?? '';
  const { state: out, moves } = L.EQ.planMergeEquipment(L.DEFAULT_EXERCISES, st, 'ct_b', 'ct_a', 'equipment', nameOf, []);
  assert.equal(out.customs[0], untouched);
  assert.deepEqual([out.customs[1].equipment, out.customs[1].tags, out.customs[1].resistance], ['ct_a', ['ct_a'], 'plates']);
  // 同一个动作里按 ct_a 建的已经有了：按 ct_b 建的那个就是它，合成一个，记录跟过去
  assert.deepEqual(out.customs[2].variants.map(v => [v.id, v.name, v.equipment]), [['v1', '', 'ct_a']]);
  assert.deepEqual(out.customs[2].variantRedirects, { v2: 'v1' });
  assert.deepEqual(moves, [['|c2|v2', '|c2|v1']]);
  assert.deepEqual([out.overrides.sq.variants[0].equipment, out.overrides.sq.variants[0].name, out.overrides.sq.deletedVariants[0].equipment], ['ct_a', '', 'ct_a']);
  assert.ok(!JSON.stringify(out).toLowerCase().includes('ct_b'));
  const own = { customs: [{ id: 'c3', name: { cn: '下压', en: '' }, bodyPart: '', equipment: 'ct_a', variants: [{ id: 'v5', name: '', equipment: 'ct_b' }] }], overrides: {} };
  const r = L.EQ.planMergeEquipment(L.DEFAULT_EXERCISES, own, 'ct_b', 'ct_a', 'equipment', nameOf, []);
  assert.deepEqual([r.state.customs[0].variants, r.state.customs[0].foldedVariants, r.moves], [[], ['v5'], [['|c3|v5', '|c3|']]]);
});

// 防：删掉器材后按它建的做法没了名字（读成 id）；别的器材的无名做法被误写名字
t('器材库 · 删器材前落名：按它建的无名做法写上器材当时的名字，别的不动', () => {
  const st = { customs: [{ id: 'c', name: { cn: 'x', en: '' }, bodyPart: '', variants: [{ id: 'a', name: '', equipment: 'ct_a' }, { id: 'b', name: '', equipment: 'tagDumbbell' }, { id: 'c', name: '窄握', equipment: 'ct_a' }] }], overrides: {} };
  assert.deepEqual(L.EQ.planBakeEquipmentName(st, 'ct_a', 'equipment', x => (x === 'ct_a' ? '直杆' : '')).customs[0].variants.map(v => v.name), ['直杆', '', '窄握']);
});

// 防：合并器材后馆里按它存的那几台丢了（键还挂在旧器材上，读不到）；配重片全馆那一份、别的馆别的器材被动到
t('器材库 · 合并时馆里的台跟着走：「馆|器材」「馆|器材~画法」并到目标的键下，同 id 不重复，别的键不动', () => {
  const r = (id, v) => ({ id, v, u: 'kg' });
  const out = L.EQ.mergeEquipmentRigs(
    { 'A|ct_b': [r('1', 2), r('2', 4)], 'A|ct_a': [r('2', 4), r('3', 5)], 'A|ct_b~pair': [r('4', 1)], 'A|~stack': [r('5', 5)], 'B|tagDumbbell': [r('6', 2)] },
    'ct_b', 'ct_a', ['dumbbell'], [{ id: 'ct_a', category: 'equipment', resistance: 'dumbbell' }],
  );
  assert.deepEqual(Object.keys(out).sort(), ['A|ct_a', 'A|~stack', 'B|tagDumbbell']);
  assert.deepEqual(out['A|ct_a'].map(x => x.id), ['2', '3', '1', '4']);
});

// 防：做法名转配件后器材 / 阻力被改（重量的取整、选台变了）；同名以外的做法、墓碑被改；并入生成的做法（用户自己起的名）没列进候选
t('器材库 · 做法名转配件：候选按名字归拢（并入生成的也算，无名的不算）；转完名字清空、配件指过去，器材和阻力原样', () => {
  const defs = [
    { id: 'd1', name: { cn: '弯举', en: '' }, bodyPart: '', variants: [{ id: 'a', name: '直杆' }, { id: 'm', name: '直杆' }, { id: 'n', name: '', equipment: 'tagDumbbell' }], variantAliases: { 直杆弯举: 'm' } },
    { id: 'd2', name: { cn: '下压', en: '' }, bodyPart: '', variants: [{ id: 'b', name: '直杆', equipment: 'tagMachine', resistance: 'plates' }, { id: 'c', name: '单臂' }] },
  ];
  const uses = L.EQ.namedVariantUses(defs);
  assert.deepEqual(uses.map(u => [u.name, u.uses.length]), [['直杆', 3], ['单臂', 1]]);
  const tomb = [{ id: 'z', name: '直杆' }];
  const st = { customs: [{ ...defs[1], deletedVariants: tomb }], overrides: { d1: { variants: defs[0].variants } } };
  const out = L.EQ.planVariantsToAttachment(st, uses[0].uses, 'ct_bar');
  assert.deepEqual(out.overrides.d1.variants[0], { id: 'a', name: '', attachment: 'ct_bar' });
  assert.deepEqual(out.customs[0].variants[0], { id: 'b', name: '', equipment: 'tagMachine', resistance: 'plates', attachment: 'ct_bar' });
  assert.deepEqual([out.customs[0].variants[1], out.customs[0].deletedVariants, out.overrides.d1.variants[2]], [defs[1].variants[1], tomb, defs[0].variants[2]]);
});

// 防：早先建成器材的杆子转配件后，用它的动作 / 做法还按那件「器材」取整（不是龙门架那一档）；做法该跟动作走的写死了器材；墓碑漏改
t('器材库 · 器材转配件：动作上是它 → 器材改宿主、配件写它；做法上是它 → 配件写它，器材和动作一样就跟动作走，不一样写宿主', () => {
  const st = {
    customs: [
      { id: 'c1', name: { cn: '曲杆弯举', en: '' }, bodyPart: '', equipment: 'ct_ez', tags: ['ct_ez'], resistance: 'stack' },
      { id: 'c2', name: { cn: '绳索弯举', en: '' }, bodyPart: '', equipment: 'tagCable', variants: [{ id: 'v1', name: '', equipment: 'ct_ez', resistance: 'stack', tags: ['ct_ez'] }], deletedVariants: [{ id: 'v9', name: '旧', equipment: 'ct_ez' }] },
      { id: 'c3', name: { cn: '器械弯举', en: '' }, bodyPart: '', equipment: 'tagMachine', variants: [{ id: 'v2', name: '曲杆', equipment: 'ct_ez' }] },
    ],
    overrides: { cable_curl: { variants: [{ id: 'v3', name: '', equipment: 'ct_ez' }] } },
  };
  const out = L.EQ.planEquipmentToAttachment(st, 'ct_ez', 'tagCable', id => ({ equipment: id === 'cable_curl' ? 'tagCable' : '' }), []);
  assert.deepEqual(out.customs[0], { ...st.customs[0], equipment: 'tagCable', tags: ['tagCable'], resistance: undefined, attachment: 'ct_ez' });
  assert.deepEqual(out.customs[1].variants, [{ id: 'v1', name: '', attachment: 'ct_ez' }]);
  assert.deepEqual(out.customs[1].deletedVariants, [{ id: 'v9', name: '旧', attachment: 'ct_ez' }]);
  assert.deepEqual(out.customs[2].variants, [{ id: 'v2', name: '曲杆', equipment: 'tagCable', resistance: undefined, tags: ['tagCable'], attachment: 'ct_ez' }]);
  assert.deepEqual(out.overrides.cable_curl.variants, [{ id: 'v3', name: '', attachment: 'ct_ez' }]);
  // 转完：生效的器材是龙门架（取整按龙门架那一档）
  const m = L.mergeOverride(out.customs[1], undefined);
  assert.equal(L.A.variantAttrs(m.variants[0]), null);
});

// 防：配件合并时同一动作里两个按配件建的做法没合成一个（两个同名做法）；配件合并误动了器材字段 / tags 镜像
t('器材库 · 配件合并：做法和动作改指目标配件；同动作已有按目标建的做法时合成一个；器材和 tags 不动', () => {
  const st = { customs: [{ id: 'c', name: { cn: 'x', en: '' }, bodyPart: '', equipment: 'tagCable', tags: ['tagCable'], attachment: 'ct_a', variants: [{ id: 'v1', name: '', attachment: 'ct_b' }, { id: 'v2', name: '', attachment: 'ct_c' }, { id: 'v3', name: '窄握', attachment: 'ct_b' }] }], overrides: {} };
  const nameOf = x => ({ ct_a: '直杆', ct_b: '90°曲杆', ct_c: '曲杆' })[x] ?? '';
  const r = L.EQ.planMergeEquipment(L.DEFAULT_EXERCISES, st, 'ct_b', 'ct_c', 'attachment', nameOf, []);
  const c = r.state.customs[0];
  assert.deepEqual(c.variants, [{ id: 'v2', name: '', attachment: 'ct_c' }, { id: 'v3', name: '窄握', attachment: 'ct_c' }]);
  assert.deepEqual([c.variantRedirects, c.equipment, c.tags, c.attachment], [{ v1: 'v2' }, 'tagCable', ['tagCable'], 'ct_a']);
  // 动作本身就是目标配件 → 并回默认
  const r2 = L.EQ.planMergeEquipment(L.DEFAULT_EXERCISES, st, 'ct_b', 'ct_a', 'attachment', nameOf, []);
  assert.deepEqual(r2.state.customs[0].foldedVariants, ['v1']);
});

// 做法的身份＝器材 + 配件两维（2026-12-08）：下面三条都造另一维非空的形状
{
  const tags = { ct_g2: '龙门架2', ct_ga: '龙门架A', ct_s2: '史密斯2', ct_bar: '直杆', ct_v: 'V把', ct_grip: '直把', ct_curl: '曲杆', ct_ez: 'EZ 杆', ct_x: '奥杆', tagCable: '龙门架', tagBarbell: '杠铃' };
  const tagName = x => tags[x] ?? '';
  const def = (id, eq, variants, extra = {}) => ({ id, name: { cn: id, en: '' }, bodyPart: '', equipment: eq, tags: [eq], ...extra, variants });
  const merge = (st, from, to, field) => L.EQ.planMergeEquipment(L.DEFAULT_EXERCISES, st, from, to, field, tagName, []);
  const bake = (st, id, field) => L.EQ.planBakeEquipmentName(st, id, field, tagName);
  const shown = d => (d.variants ?? []).map(v => [v.id, v.name || tagName(v.attachment || v.equipment || '')]);

  // 防：删器材把按配件取名的做法全落成器材名，两个做法撞名后纪录和目标混算（I-01）
  t('器材库 · 删器材 / 配件前落名：配件还在的不落；落的是显示名；同动作撞名加号区分', () => {
    const st = { customs: [def('pull', 'tagCable', [
      { id: 'a', name: '', equipment: 'ct_g2', attachment: 'ct_bar' },
      { id: 'b', name: '', equipment: 'ct_g2', attachment: 'ct_v' },
      { id: 'c', name: '', equipment: 'ct_g2' },
      { id: 'd', name: '龙门架2', equipment: 'ct_ga' },
    ])], overrides: {} };
    assert.deepEqual(shown(bake(st, 'ct_g2', 'equipment').customs[0]), [['a', '直杆'], ['b', 'V把'], ['c', '龙门架2 2'], ['d', '龙门架2']]);
    assert.deepEqual(bake(st, 'ct_g2', 'equipment').customs[0].variants.slice(0, 2).map(v => v.name), ['', '']);
    // 删配件：名字就是从它来的，落配件名，不是器材名
    assert.deepEqual(shown(bake(st, 'ct_bar', 'attachment').customs[0])[0], ['a', '直杆']);
  });

  // 防：器材或配件不同的做法被并成一个，记录算到别的器材名下、拆不回（I-03）
  t('器材库 · 合并：器材和配件两样都一样才并成一个做法，否则只改指向、各自保留，撞名落原名', () => {
    // 例 1：只按器材建的，和「同一目标器材 + 直杆」不是一个
    const r1 = merge({ customs: [def('p1', 'tagCable', [{ id: 'g2', name: '', equipment: 'ct_g2' }, { id: 'bar', name: '', equipment: 'ct_ga', attachment: 'ct_bar' }])], overrides: {} }, 'ct_g2', 'ct_ga', 'equipment');
    assert.deepEqual(shown(r1.state.customs[0]), [['g2', '龙门架A'], ['bar', '直杆']]);
    assert.deepEqual([r1.state.customs[0].variantRedirects, r1.moves], [undefined, []]);
    // 例 2：动作本身就是目标器材，带配件的做法不并回默认
    const r2 = merge({ customs: [def('p2', 'ct_ga', [{ id: 'bar', name: '', equipment: 'ct_g2', attachment: 'ct_bar' }])], overrides: {} }, 'ct_g2', 'ct_ga', 'equipment');
    assert.deepEqual([r2.state.customs[0].variants.map(v => [v.id, v.equipment, v.attachment]), r2.state.customs[0].foldedVariants], [[['bar', 'ct_ga', 'ct_bar']], undefined]);
    // 例 3：并配件时器材不同的不并；改指向后撞名的那个落原名
    const r3 = merge({ customs: [def('curl', 'tagCable', [{ id: 'sm', name: '', equipment: 'ct_s2', attachment: 'ct_bar' }, { id: 'grip', name: '', attachment: 'ct_grip' }])], overrides: {} }, 'ct_bar', 'ct_grip', 'attachment');
    assert.deepEqual(r3.state.customs[0].variants.map(v => [v.id, v.name, v.equipment, v.attachment]), [['sm', '直杆', 'ct_s2', 'ct_grip'], ['grip', '', undefined, 'ct_grip']]);
    assert.equal(r3.state.customs[0].variantRedirects, undefined);
  });

  // 防：两个方向合并结果不同 —— 动作本身是被并的那件时留下两个同器材做法（K-06）
  t('器材库 · 合并两个方向一致：动作本身是被并的器材 / 配件时，按目标建的做法并回默认；内置动作按它自带的器材认', () => {
    const own = () => ({ customs: [def('c', 'ct_curl', [{ id: 'ez', name: '', equipment: 'ct_ez' }])], overrides: {} });
    for (const [from, to] of [['ct_curl', 'ct_ez'], ['ct_ez', 'ct_curl']]) {
      const r = merge(own(), from, to, 'equipment');
      assert.deepEqual([r.state.customs[0].variants, r.state.customs[0].foldedVariants, r.moves], [[], ['ez'], [['|c|ez', '|c|']]], `${from} → ${to}`);
    }
    const att = () => ({ customs: [def('c', 'tagCable', [{ id: 'g', name: '', attachment: 'ct_grip' }], { attachment: 'ct_bar' })], overrides: {} });
    for (const [from, to] of [['ct_bar', 'ct_grip'], ['ct_grip', 'ct_bar']]) assert.deepEqual(merge(att(), from, to, 'attachment').state.customs[0].foldedVariants, ['g'], `${from} → ${to}`);
    // 内置动作的器材写在内置定义里，覆盖层只有做法
    const st = { customs: [], overrides: { cu_barbell: { variants: [{ id: 'x', name: '', equipment: 'ct_x' }] } } };
    assert.deepEqual(merge(st, 'ct_x', 'tagBarbell', 'equipment').state.overrides.cu_barbell.foldedVariants, ['x']);
  });
}

// 防：并入时原来的阻力被目标默认悄悄盖掉（挂片的史密斯并进固定器械后变成配重片，F-04）；
// 阻力不同的做法被并回默认丢了区别；目标是锁定阻力的器材时误写一个装不下的值
t('器材库 · 并入器材带走阻力：和目标默认不同的写到动作 / 做法上；阻力不同的做法不并回默认，落原名区分；目标阻力锁定的不写', () => {
  const defs = [{ id: 'ct_s', category: 'equipment', resistance: 'plates' }];
  const nameOf = x => ({ ct_s: '史密斯机', tagMachine: '固定器械', tagCable: '龙门架' })[x] ?? '';
  const mk = () => ({
    customs: [
      { id: 'c1', name: { cn: '史密斯卧推', en: '' }, bodyPart: '', equipment: 'ct_s', tags: ['ct_s'] },
      { id: 'c2', name: { cn: '器械推', en: '' }, bodyPart: '', equipment: 'tagMachine', variants: [
        { id: 'v1', name: '', equipment: 'ct_s', tags: ['ct_s'] },
        { id: 'v2', name: '', equipment: 'ct_s', resistance: 'stack', tags: ['ct_s'] },
      ] },
    ],
    overrides: {},
  });
  const m = L.EQ.planMergeEquipment(L.DEFAULT_EXERCISES, mk(), 'ct_s', 'tagMachine', 'equipment', nameOf, defs).state;
  assert.deepEqual([m.customs[0].equipment, m.customs[0].resistance], ['tagMachine', 'plates']);
  assert.deepEqual(m.customs[1].variants.map(v => [v.id, v.equipment, v.resistance, v.name]), [['v1', 'tagMachine', 'plates', '史密斯机']]);
  assert.deepEqual(m.customs[1].foldedVariants, ['v2']);
  const c = L.EQ.planMergeEquipment(L.DEFAULT_EXERCISES, mk(), 'ct_s', 'tagCable', 'equipment', nameOf, defs).state;
  assert.equal(c.customs[0].resistance, undefined);
});

// 防：并入后台落在固定器械的旧配重片键里被当成配重片形式、存一次就清掉（F-04）；装不下的画法的台被误挪
t('器材库 · 并入后馆里的台按画法换键：固定器械上的非配重片台落「馆|tagMachine~画法」；目标装不下这种画法的留在原键', () => {
  const r = id => ({ id, v: 10, u: 'kg' });
  const defs = [{ id: 'ct_ez', category: 'equipment', resistance: 'fixedBar' }];
  const gym = () => ({ 'A|ct_ez': [r('1')], 'A|~stack': [r('5')] });
  const to = target => L.EQ.mergeEquipmentRigs(gym(), 'ct_ez', target, ['fixedBar'], defs);
  assert.deepEqual(Object.keys(to('tagMachine')).sort(), ['A|tagMachine~fixed', 'A|~stack']);
  assert.deepEqual(Object.keys(to('tagBarbell')).sort(), ['A|tagBarbell', 'A|~stack']);
  assert.deepEqual(Object.keys(to('tagCable')).sort(), ['A|ct_ez', 'A|~stack']);
  // 用的是配重片：旧的配重片键照旧并到目标键；认不出是哪种台的不往固定器械的旧配重片键里塞
  assert.deepEqual(Object.keys(L.EQ.mergeEquipmentRigs(gym(), 'ct_ez', 'tagMachine', ['stack'], defs)).sort(), ['A|tagMachine', 'A|~stack']);
  assert.deepEqual(Object.keys(L.EQ.mergeEquipmentRigs(gym(), 'ct_ez', 'tagMachine', ['plates'], defs)).sort(), ['A|ct_ez', 'A|~stack']);
});

// 防：器材转配件后阻力被丢（带来的阻力和宿主默认不同要写上）；做法阻力和动作不同时误并回「跟动作走」
t('器材库 · 器材转配件带走阻力：宿主可选阻力时写上原来的；做法阻力和动作不同的不改成跟动作走', () => {
  const defs = [{ id: 'ct_x', category: 'equipment', resistance: 'plates' }];
  const st = {
    customs: [
      { id: 'c1', name: { cn: '甲', en: '' }, bodyPart: '', equipment: 'ct_x', tags: ['ct_x'] },
      { id: 'c2', name: { cn: '乙', en: '' }, bodyPart: '', equipment: 'tagMachine', variants: [{ id: 'v1', name: '', equipment: 'ct_x', tags: ['ct_x'] }] },
      { id: 'c3', name: { cn: '丙', en: '' }, bodyPart: '', equipment: 'ct_x', tags: ['ct_x'], variants: [{ id: 'v2', name: '', equipment: 'ct_x', tags: ['ct_x'] }] },
    ],
    overrides: {},
  };
  const out = L.EQ.planEquipmentToAttachment(st, 'ct_x', 'tagMachine', () => ({ equipment: '' }), defs);
  assert.deepEqual([out.customs[0].equipment, out.customs[0].resistance, out.customs[0].attachment], ['tagMachine', 'plates', 'ct_x']);
  assert.deepEqual(out.customs[1].variants.map(v => [v.equipment, v.resistance, v.attachment]), [['tagMachine', 'plates', 'ct_x']]);
  assert.deepEqual(out.customs[2].variants.map(v => [v.equipment, v.attachment]), [[undefined, 'ct_x']]);
});

// 防：删 / 并入确认框里的数不全（只数动作不数做法、不数台）
t('器材库 · tagImpact：动作、做法（器材看 equipment、配件看 attachment）、各馆按它存的台都数到；旧的「馆|器材|动作」键不算', () => {
  const r = id => ({ id, v: 10, u: 'kg' });
  const defs = [
    { id: 'd1', equipment: 'ct_a', variants: [{ id: 'v1', name: '', equipment: 'ct_a' }, { id: 'v2', name: '', attachment: 'ct_t' }] },
    { id: 'd2', equipment: 'tagMachine', attachment: 'ct_t', variants: [{ id: 'v3', name: '', equipment: 'ct_a' }, { id: 'v4', name: 'x', equipment: 'CT_A' }] },
    { id: 'd3', equipment: 'tagMachine' },
  ];
  const rigs = { 'A|ct_a': [r('1'), r('2')], 'B|ct_a~pair': [r('3')], 'A|ct_a|d1': [r('4')], 'A|~stack': [r('5')] };
  assert.deepEqual(L.EQ.tagImpact(defs, rigs, 'ct_a', 'equipment'), { exercises: 1, variants: 3, rigs: 3 });
  assert.deepEqual(L.EQ.tagImpact(defs, rigs, 'ct_t', 'attachment'), { exercises: 1, variants: 1, rigs: 0 });
});

// 防：没练过的新做法铺成空行（换做法要从头试重量）；借来的那条把自己的做法带到新卡上
t('新卡的来源（cardSourceFor）：指定的做法没练过 → 借这个动作最近一次的并标 borrowed，做法不跟它走；练过就抄自己的', () => {
  const ws = [
    oneSet('n1', 1, { name: '高位下拉', variantId: 'wide', variantName: '宽握' }, 50),
    oneSet('n2', 5, { name: '高位下拉' }, 60),
  ];
  const src = variantId => L.LI.cardSourceFor({
    name: '高位下拉',
    variantId,
    aliasOf: () => undefined,
    resolveName: n => n,
    live: () => true,
    findLast: v => L.findLastIn(ws, n => n, e => e.variantId, '高位下拉', v),
    variantIdOf: e => e.variantId,
  });
  const fresh = src('v_new');
  assert.deepEqual([fresh.variantId, fresh.last.borrowed, fresh.last.ex.sets[0].weight], ['v_new', true, 50]);
  const own = src('');
  assert.deepEqual([own.variantId, own.last.borrowed, own.last.ex.sets[0].weight], [undefined, undefined, 60]);
  const never = L.LI.cardSourceFor({ name: '深蹲', variantId: 'x', aliasOf: () => undefined, resolveName: n => n, live: () => true, findLast: () => null, variantIdOf: e => e.variantId });
  assert.equal(never.last, null, '哪种做法都没练过：没有底稿');
});

// 防 gap-2#1①③：卡名是并入别名时选「标准」被别名认回并入做法；改名改成并进自己的旧动作的名字，拆回后两个同名
t('换做法与改名：并入别名的卡切到标准后名字换成目标名、读出来是标准；改名成并入源的名字被拒', () => {
  const st = mergeIn({ customs: [idDef('T', '高位下拉'), idDef('S', '窄距高位下拉')], overrides: {} }, 'S', 'T', 'v_m');
  const I = identity(st);
  const card = L.LI.switchedCardIdentity({ name: '窄距高位下拉' }, undefined, I.aliasOf, I.resolve);
  assert.equal(card.name, '高位下拉');
  assert.equal(I.vid(card), undefined);
  const T = st.customs.find(d => d.id === 'T');
  const clash = name =>
    L.findNameClash(
      { index: L.buildNameIndex([], st.customs, st.overrides), builtins: [], customs: st.customs, overrides: st.overrides, tagNames: () => [], lang: 'cn' },
      name,
      T.id,
    );
  assert.equal(clash('窄距高位下拉')?.kind, 'merged');
  assert.equal(clash('坐姿下拉'), null);
});

// ── 做法名唯一（utils/exerciseMerge，上架审查 F-03 / F-06）────────────────────────
{
  const status = o => L.EM.variantNameStatus({ variants: [], deleted: [], ...o });
  const gearNames = { dbell: '哑铃', smith: '史密斯', rope: '绳索' };
  const named = l => (l ?? []).map(v => (v.name ? v : { ...v, name: gearNames[v.attachment || v.equipment] ?? v.id }));
  const defOf = (st, id) => st.customs.find(d => d.id === id);

  // 防：两个做法都叫「默认」；活的做法和删掉的做法同名；按器材建的做法原样保存后名字被写死
  t('做法名：「默认 / Default」两种语言都占着，删掉的同名要接回，和现在的名字一样什么都不写', () => {
    for (const name of ['默认', 'Default', 'default']) assert.equal(status({ name }).kind, 'taken', name);
    const variants = [{ id: 'a', name: 'Wide' }, { id: 'g', name: '哑铃' }];
    assert.equal(status({ name: 'wide ', variants }).kind, 'taken');
    assert.deepEqual(status({ name: '窄握', deleted: [{ id: 'x', name: '窄握' }] }), { kind: 'deleted', id: 'x' });
    assert.equal(status({ name: '哑铃', variants, exceptId: 'g' }).kind, 'same');
    assert.equal(status({ name: '直杆', variants, standardName: '直杆' }).kind, 'taken');
    assert.deepEqual(status({ name: '宽握', labelTaken: n => (n === '宽握' ? '下拉（宽握）' : undefined) }), { kind: 'label', label: '下拉（宽握）' });
    assert.equal(status({ name: '宽握', variants }).kind, 'ok');
  });

  // 防：删掉手打的「哑铃」再打「哑铃」走器材路径生成新 id，旧记录接不回
  t('按器材建做法：删过手打的同名做法就接回它的 id；删过按同一件器材建的优先', () => {
    const plan = tombstones => L.EM.planGearVariant({ list: [], tombstones, gear: { equipment: 'dbell' }, name: '哑铃', newId: 'v_new' });
    const back = plan([{ id: 'old', name: '哑铃', region: 'r1' }]);
    assert.deepEqual([back.id, back.list[0].equipment, back.list[0].region], ['old', 'dbell', 'r1']);
    assert.equal(plan([{ id: 'old', name: '哑铃' }, { id: 'gear', name: '', equipment: 'dbell' }]).id, 'gear');
    assert.equal(plan([{ id: 'other', name: '杠铃' }]).id, 'v_new');
  });

  // 防：跨动作改做法名改成「默认」出两个「默认」；改成删过的名字，记录分成两条同名的线
  t('跨动作改做法名：改成「默认」并回默认做法；撞删掉的做法的动作不动并计数', () => {
    const st = {
      customs: [idDef('D', '下压', [{ id: 'd1', name: '直杆' }]), { ...idDef('E', '划船', [{ id: 'e1', name: '直杆' }]), deletedVariants: [{ id: 'eX', name: '宽握' }] }],
      overrides: {},
    };
    const toStd = L.EM.planRenameVariantsNamed([], st, [{ defId: 'D', variantId: 'd1' }], '默认', named);
    assert.deepEqual(defOf(toStd.state, 'D').variants, []);
    assert.deepEqual(defOf(toStd.state, 'D').foldedVariants, ['d1']);
    assert.equal(defOf(toStd.state, 'D').standardName, undefined);
    const dead = L.EM.planRenameVariantsNamed([], st, [{ defId: 'D', variantId: 'd1' }, { defId: 'E', variantId: 'e1' }], '宽握', named);
    assert.deepEqual([dead.blocked, defOf(dead.state, 'E').variants[0].name, defOf(dead.state, 'D').variants[0].name], [['E'], '直杆', '宽握']);
  });

  // 防：器材改名后同一个动作里出现两个「史密斯」，纪录按名字混算、底稿按 id 分开
  t('器材 / 配件改名撞上同名做法：合成一个（跟器材走的那条留下），删掉的同名记录一起归过来；默认做法占着就不让改', () => {
    const st = {
      customs: [
        idDef('A', '卧推', [{ id: 'g', name: '', equipment: 'smith' }, { id: 'h', name: '史密斯' }]),
        { ...idDef('B', '深蹲', [{ id: 'g2', name: '', equipment: 'smith' }]), deletedVariants: [{ id: 'dead', name: '史密斯' }] },
        idDef('C', '弯举', [{ id: 'k', name: '史密斯' }]),
      ],
      overrides: {},
    };
    const r = L.EM.planTagRenamed([], st, 'smith', '史密斯', named);
    assert.equal(r.blocked, undefined);
    assert.deepEqual(defOf(r.state, 'A').variants.map(v => v.id), ['g']);
    assert.deepEqual(defOf(r.state, 'A').variantRedirects, { h: 'g' });
    assert.deepEqual([defOf(r.state, 'B').variantRedirects, defOf(r.state, 'B').deletedVariants], [{ dead: 'g2' }, []]);
    assert.equal(defOf(r.state, 'C'), st.customs[2], '没用这件器材的动作不动');
    assert.deepEqual([r.merged, r.moves], [2, [['|A|h', '|A|g'], ['|B|dead', '|B|g2']]]);
    const std = { customs: [{ ...idDef('A', '卧推', [{ id: 'g', name: '', equipment: 'smith' }]), standardName: '史密斯' }], overrides: {} };
    assert.equal(L.EM.planTagRenamed([], std, 'smith', '史密斯', named).blocked, 'A');
  });
}

// ── 并入后的记录、同名、器材 ──────────────────────────────
// 防：A 并进 B 成做法、B 再并进 C，两个动作的历史混成一项（纪录、列表、底稿都分不开）
t('连着并入两次：最里层动作和中间动作的记录各算各的，标签写全，旧稳定键、旧名开卡都跟着', () => {
  let st = { customs: [idDef('C', '哑铃弯举'), idDef('B', '弯举'), idDef('A', '窄距弯举')], overrides: {} };
  st = mergeIn(st, 'A', 'B', 'v_a');
  st = mergeIn(st, 'B', 'C', 'v_b');
  const I = identity(st);
  assert.equal(I.vid({ name: '弯举' }), 'v_b');
  assert.equal(I.vid({ name: '窄距弯举' }), 'v_b/v_a');
  // 中间动作名下、写明那个做法的记录，和最里层动作自己的记录是同一项
  assert.equal(I.vid({ name: '弯举', variantId: 'v_a', variantName: '窄距' }), 'v_b/v_a');
  assert.match(I.label({ name: '窄距弯举' }), / · 窄距$/);
  assert.equal(summariesOf(I, [oneSet('a', 1, { name: '窄距弯举' }, 30), oneSet('b', 2, { name: '弯举' }, 40)]).length, 2);
  assert.equal(I.canonical('A|'), I.stableId({ name: '窄距弯举' }));
  assert.equal(I.canonical('B|v_a'), I.stableId({ name: '窄距弯举' }));
  // 计划里存的旧名开卡：做法表里没有带斜杠的 id，按前半段认，底稿仍抄它自己的上一次
  const card = L.LI.cardSourceFor({
    name: '窄距弯举', aliasOf: n => I.aliases(I.def(n))[n], resolveName: I.resolve, live: v => v === 'v_b',
    findLast: v => (v === 'v_b/v_a' ? { ex: { name: '窄距弯举' } } : null), variantIdOf: I.vid,
  });
  assert.deepEqual([card.name, card.variantId, card.last?.ex.name, card.last?.borrowed], ['哑铃弯举', 'v_b', '窄距弯举', undefined]);
  // 拆回第二次：恢复原样
  assert.equal(identity(L.EM.planUnmerge([], st, ['B'])).stableId({ name: '窄距弯举' }), 'B|v_a');
});

// 防：并入时做法重名逐字比，只差大小写的、撞上默认名的、撞上删掉的内置做法的都会另建一个同名做法
t('并入：同名做法不分大小写和空格；撞上默认做法的名字改用全名；撞上删掉的内置做法接回它', () => {
  const lib = (tgt, src) => ({ customs: [{ ...idDef('T', '卧推'), ...tgt }, idDef('S', src)], overrides: {} });
  const variantsAfter = st => mergeIn(st, 'S', 'T', 'v_new').customs[0].variants;
  assert.deepEqual(variantsAfter(lib({ variants: [{ id: 'v1', name: 'Close Grip' }] }, 'close grip 卧推')).map(v => v.id), ['v1']);
  assert.deepEqual(variantsAfter(lib({ standardName: '宽握' }, '宽握卧推')), [{ id: 'v_new', name: '宽握卧推' }]);
  assert.deepEqual(variantsAfter(lib({}, '默认卧推')), [{ id: 'v_new', name: '默认卧推' }]);
  const builtin = [idDef('T', '卧推', [{ id: 'eq_db', name: '', equipment: 'tagDumbbell' }])];
  const named = l => (l ?? []).map(v => (v.name ? v : { ...v, name: '哑铃' }));
  const st = { customs: [idDef('S', '哑铃卧推')], overrides: { T: { variants: [], removedVariants: ['eq_db'] } } };
  const r = L.EM.planMerge(builtin, st, 'S', 'T', { lang: 'cn', named, newId: 'v_new' });
  assert.equal(r.state.overrides.T.removedVariants, undefined, '接回之后不再算删掉的');
  assert.deepEqual(r.state.overrides.T.variants, [{ id: 'eq_db', name: '', equipment: 'tagDumbbell' }]);
  assert.equal(r.state.overrides.T.variantAliases['哑铃卧推'], 'eq_db');
  assert.equal(r.variantName, '哑铃');
});

// 防：并掉的内置做法不算「删掉的」，同名新建要给新 id，不然新做法的记录又被认成默认的
t('新建做法：撞上并回默认的内置做法给新 id；撞上删掉的内置做法接回它（名字留空，跟着器材走）', () => {
  const builtin = [idDef('T', '卧推', [{ id: 'eq_db', name: '', equipment: 'tagDumbbell' }])];
  const named = l => (l ?? []).map(v => (v.name ? v : { ...v, name: '哑铃' }));
  const add = over => L.EM.planAddVariant([], L.EM.goneVariantsOf(builtin, L.mergeOverride(builtin[0], over)), named, '哑铃', 'v_new');
  assert.deepEqual(add({ variants: [], removedVariants: ['eq_db'], foldedVariants: ['eq_db'] }), { list: [{ id: 'v_new', name: '哑铃' }], id: 'v_new' });
  assert.deepEqual(add({ variants: [], removedVariants: ['eq_db'] }), { list: [{ id: 'eq_db', name: '', equipment: 'tagDumbbell' }], id: 'eq_db' });
});

// 防：器材并走、转成配件之后，旧的「负荷记法」开关还压着新阻力
t('器材并入 / 转成配件：动作上旧的负荷记法开关一起摘掉，没用到这件器材的不动', () => {
  const st = { customs: [{ ...idDef('X', '甲'), equipment: 'ct_b', signedLoad: true }, { ...idDef('Y', '乙'), equipment: 'tagCable', signedLoad: true }], overrides: {} };
  const defs = [{ id: 'ct_b', category: 'equipment', resistance: 'stack' }];
  const flags = s => s.customs.map(c => c.signedLoad);
  assert.deepEqual(flags(L.EQ.planMergeEquipment([], st, 'ct_b', 'tagMachine', 'equipment', id => id, defs).state), [undefined, true]);
  assert.deepEqual(flags(L.EQ.planEquipmentToAttachment(st, 'ct_b', 'tagCable', id => ({ equipment: id === 'X' ? 'ct_b' : 'tagCable' }), defs)), [undefined, true]);
});

// ── 改名撞上已删除的动作（B44）：当成同一个动作接回来 ─────────────────────────────
const absorbSt = () => ({
  customs: [
    { ...idDef('A', '史密斯卧推', [{ id: 'va', name: '窄握' }]), equipment: 'tagSmith', aliases: ['旧史密斯'] },
    { ...idDef('B', '杠铃卧推', [{ id: 'vb', name: '宽握' }]), equipment: 'tagBarbell', resistance: 'fixedBar' },
  ],
  overrides: { B: { hidden: true } },
});
t('改名撞已删除动作：B 摘掉隐藏、A 并进 B，两个名字（含 A 的曾用名）都解析到 B，A 的做法在 B 上认得', () => {
  const r = L.EM.planAbsorb([], absorbSt(), 'A', 'B');
  assert.ok(r);
  const { state } = r;
  const mB = L.mergeOverride(state.customs.find(c => c.id === 'B'), state.overrides.B);
  assert.equal(!!mB.hidden, false);
  assert.equal(state.overrides.A.mergedInto, 'B');
  assert.equal(state.overrides.A.hidden, true);
  assert.deepEqual(mB.variants.map(v => v.id).sort(), ['va', 'vb']);
  const idx = L.buildNameIndex([], state.customs, state.overrides);
  for (const n of ['杠铃卧推', '史密斯卧推', '旧史密斯']) assert.equal(idx.get(n)?.id, 'B', n);
  assert.equal(mB.name.cn, '杠铃卧推');
  // 没写做法的 A 的记录落在标准做法上；写了 A 自己做法 id 的认 B 上带过来的那个
  const vid = ex => L.LI.variantIdOfDef(ex, state.customs.find(c => c.id === 'B'), state.overrides.B);
  assert.equal(vid({ name: '史密斯卧推' }), undefined);
  assert.equal(vid({ name: '史密斯卧推', variantId: 'va' }), 'va');
  assert.deepEqual(r.moves, [['|A|', '|B|'], ['|A|va', '|B|va']]);
});
t('改名撞已删除动作：设置以 A 为准（器材 / 阻力盖掉 B 旧的，A 没有阻力就清掉）', () => {
  const st = absorbSt();
  st.customs[0] = { ...st.customs[0], equipment: 'tagDumbbell' };
  const { state } = L.EM.planAbsorb([], st, 'A', 'B');
  const mB = L.mergeOverride(state.customs.find(c => c.id === 'B'), state.overrides.B);
  assert.equal(mB.equipment, 'tagDumbbell');
  assert.equal(mB.resistance, undefined);
});
// 防：接回来时默认做法名、选的杠、热身用途丢了；两边同名的做法并排留成两个；旧的负荷记法开关从 B 带出来
t('改名撞已删除动作：默认名 / 杠 / 热身用途跟 A 走，A 没设的留 B 的；同名做法合成一个；负荷记法只认 A 的', () => {
  const st = absorbSt();
  st.customs[0] = { ...st.customs[0], standardName: '平底', bar: 'smith', warmParts: ['subChest'], warmOnly: true, variants: [{ id: 'va', name: '宽握 ', equipment: 'tagMachine' }] };
  st.customs[1] = { ...st.customs[1], standardName: '老名', bar: 'std', signedLoad: true };
  const r = L.EM.planAbsorb([], st, 'A', 'B');
  const mB = L.mergeOverride(r.state.customs.find(c => c.id === 'B'), r.state.overrides.B);
  assert.deepEqual([mB.standardName, mB.bar, mB.warmParts, mB.warmOnly, mB.signedLoad], ['平底', 'smith', ['subChest'], true, undefined]);
  assert.deepEqual(mB.variants, [{ id: 'vb', name: '宽握', equipment: 'tagMachine' }]);
  assert.deepEqual(r.moves, [['|A|', '|B|'], ['|A|va', '|B|vb']]);
  assert.equal(L.LI.variantIdOfDef({ name: '史密斯卧推', variantId: 'va' }, r.state.customs.find(c => c.id === 'B'), r.state.overrides.B), 'vb');
  const plain = absorbSt();
  plain.customs[1] = { ...plain.customs[1], standardName: '老名', bar: 'std' };
  const b2 = L.EM.planAbsorb([], plain, 'A', 'B').state.customs.find(c => c.id === 'B');
  assert.deepEqual([b2.standardName, b2.bar], ['老名', 'std']);
});
// 防：接回来以后绑着 A 的目标、特别关注找不到动作
t('改名撞已删除动作：存着的 A 的旧稳定键换算到 B，带做法的也对', () => {
  const I = identity(L.EM.planAbsorb([], absorbSt(), 'A', 'B').state);
  assert.equal(I.canonical('A|'), 'B|');
  assert.equal(I.canonical('A|va'), 'B|va');
});
t('改名撞已删除动作：B 没删除（或已并进别处）不走这条，返回 null（防修过头：撞活动作仍然拒绝）', () => {
  const st = absorbSt();
  assert.equal(L.EM.planAbsorb([], { ...st, overrides: {} }, 'A', 'B'), null);
  assert.equal(L.EM.planAbsorb([], { ...st, overrides: { B: { hidden: true, mergedInto: 'X' } } }, 'A', 'B'), null);
  assert.equal(L.EM.planAbsorb([], st, 'A', 'A'), null);
});
