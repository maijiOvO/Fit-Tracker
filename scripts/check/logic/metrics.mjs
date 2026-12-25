/** 记录项：谁在用、什么时候清理、默认给哪几项 */
import assert from 'node:assert/strict';
import { t } from '../harness.mjs';
import { L } from './_env.mjs';
import { ago } from './_fixtures.mjs';

// ── 记录项落定要用的查询（utils/metricDefaults）────────────────────────────
// 防：把 0/0 空行当成记录，没练过的动作改有氧也被钉成重量 × 次数；漏掉训练中已有数的组，训练中改类型不落定（C105）
t('有记录的动作：只看有数的组（进行中那场的底稿行有数也算），旧名记到现名上', () => {
  const ex = (name, sets) => ({ id: name, name, category: 'STRENGTH', sets });
  const done = { id: 'w1', userId: 'u', date: ago(3), title: '', exercises: [ex('卧推', [{ id: 'a', weight: 60, reps: 5 }]), ex('Bench Old', [{ id: 'c', weight: 50, reps: 5 }])] };
  const live = {
    id: 'w2', userId: 'u', date: ago(0), title: '',
    exercises: [ex('农夫走', [{ id: 'b', weight: 70, reps: 6, ghost: true }]), ex('空的', [{ id: 'd', weight: 0, reps: 0 }])],
  };
  const got = L.MD.recordedNames([done, live], n => (n === 'Bench Old' ? '杠铃卧推' : n));
  assert.deepEqual([...got].sort(), ['农夫走', '卧推', '杠铃卧推'].sort());
});
// 防 gap-5#8：关掉的自定义项从选项里消失，历史上记的那一列再也点不回来
t('自定义记录项：这个动作历史里记过数的都列出来，0 和别的动作的不算', () => {
  const w = {
    id: 'w', userId: 'u', date: ago(1), title: '',
    exercises: [
      { id: 'e1', name: '跑步机', category: 'CARDIO', sets: [{ id: 's1', weight: 0, reps: 0, custom_坡度: 3, custom_心率: 0 }] },
      { id: 'e2', name: '划船', category: 'STRENGTH', sets: [{ id: 's2', weight: 0, reps: 0, custom_x: 5 }] },
    ],
  };
  assert.deepEqual(L.MD.customKeysIn([w], n => n, '跑步机'), ['custom_坡度']);
});
// 防：打错字建的自定义项关掉后定义永远留着（首选项「改一组带动后面的组」里删不掉）；也防删过头——别的动作开着、或历史里记过数的定义被删，方向 / 单位丢了
t('自定义记录项：关掉后没人用了才删定义（别的动作开着、任何一场记过数都算在用；自己这个动作的开关不算）', () => {
  const w = { id: 'w', userId: 'u', date: ago(1), title: '', exercises: [{ id: 'e1', name: '跑步机', category: 'CARDIO', sets: [{ id: 's1', weight: 0, reps: 0, custom_坡度: 3, custom_错字: 0 }] }] };
  const same = n => (n === 'Treadmill' ? '跑步机' : n);
  assert.equal(L.MD.customKeyInUse('custom_错字', [w], { 跑步机: ['duration', 'custom_错字'] }, same, '跑步机'), false, '只有自己开着、记的是 0');
  assert.equal(L.MD.customKeyInUse('custom_错字', [w], { Treadmill: ['custom_错字'] }, same, '跑步机'), false, '旧名下的配置还是自己');
  assert.equal(L.MD.customKeyInUse('custom_错字', [w], { 划船: ['custom_错字'] }, same, '跑步机'), true, '别的动作开着');
  assert.equal(L.MD.customKeyInUse('custom_坡度', [w], {}, same, '划船'), true, '历史里记过数');
});
// 防（X1-01）：打内置项的名字建出一个同名的自定义项，两颗一样的「重量」
t('「自定义」里打的名字：撞内置记录项（中英文、不分大小写）就是那一项，否则是自定义项', () => {
  assert.deepEqual(['重量', 'Reps', 'weight', '时长', 'RPE'].map(L.MD.typedMetricKey), ['weight', 'reps', 'weight', 'duration', 'custom_RPE']);
});

// 防（F-05）两头：恢复默认 / 删动作后没人用的定义删不掉、到处列着；或删过头——记过数、别的动作开着的定义没了，方向和单位丢了
t('自定义记录项清理与列出：没动作开着、也没记过数的才清；只被已删除动作开着的不列但不清', () => {
  const w = { id: 'w', userId: 'u', date: ago(1), title: '', exercises: [{ id: 'e1', name: '跑步机', category: 'CARDIO', sets: [{ id: 's1', weight: 0, reps: 0, custom_坡度: 3, custom_握历: 0 }] }] };
  const keys = ['custom_握历', 'custom_坡度', 'custom_别的'];
  const configs = { 深蹲: ['weight'], 划船: ['custom_别的'] };
  assert.deepEqual(L.MD.unusedCustomMetrics(keys, configs, [w]), ['custom_握历']);
  const listed = L.MD.listedCustomMetrics(['custom_a', 'custom_b', 'custom_c'], { 已删: ['custom_a', 'custom_b'], 在用: ['custom_b'] }, n => n === '已删');
  assert.deepEqual(listed, ['custom_b', 'custom_c']);
});

// 防：改单位 / 方向时说错影响几个动作（旧名和现名各算一次、只在历史里记过的漏掉）
t('这一项几个动作在用：开着的和记过数的合在一起，旧名并到现名', () => {
  const w = { id: 'w', userId: 'u', date: ago(1), title: '', exercises: [{ id: 'e1', name: '划船', category: 'STRENGTH', sets: [{ id: 's1', weight: 0, reps: 0, custom_x: 5 }] }] };
  const users = L.MD.metricUsers('custom_x', { Treadmill: ['custom_x'], 跑步机: ['custom_x'], 深蹲: ['weight'] }, [w], n => (n === 'Treadmill' ? '跑步机' : n));
  assert.deepEqual([...users].sort(), ['划船', '跑步机']);
});

// 防 gap-5#3：平板支撑、瑜伽第一次加进来只能记重量 × 次数；也防有人把计时默认塞进回落值，把按重量 × 次数记过的历史重读掉
t('记录项默认：计时 / 自由类第一次给时长，有氧跟首选项，农夫行走不给；回落值不变', () => {
  const byId = id => {
    const d = L.DEFAULT_EXERCISES.find(x => x.id === id);
    assert.ok(d, id);
    return d;
  };
  const cardio = ['duration', 'speed'];
  for (const id of ['plank', 'side_plank', 'yoga_flow', 'ball_basket', 'stretch_all', 'hiit_session']) {
    assert.deepEqual(L.MD.initialMetricsOf(byId(id), cardio), ['duration'], id);
  }
  assert.deepEqual(L.MD.initialMetricsOf({ id: '1732', name: { cn: '自建拉伸', en: '自建拉伸' }, category: 'FREE' }, cardio), ['duration']);
  assert.equal(L.MD.initialMetricsOf(byId('bp_barbell'), cardio), null);
  assert.equal(L.MD.initialMetricsOf(byId('farmer_walk'), cardio), null);
  assert.deepEqual(L.MD.initialMetricsOf(byId('run_tread'), cardio), cardio);
  assert.deepEqual(L.MD.initialMetricsOf(L.mergeOverride(byId('plank'), { category: 'CARDIO' }), cardio), cardio);
  assert.deepEqual(L.MD.fallbackMetricsOf(byId('plank').category, cardio), ['weight', 'reps']);
  // 返回的是新数组：调用方拿去写配置，不能和常量共用一个对象
  const a = L.MD.initialMetricsOf(byId('plank'), cardio);
  a.push('x');
  assert.deepEqual(L.MD.initialMetricsOf(byId('plank'), cardio), ['duration']);
});
// 防 D4 审查#1：补录 / 编辑旧训练加平板支撑时只看那一场之前的，漏掉之后按重量 × 次数记的，种下时长把那些历史重读掉
// 防 D4 审查#2：配过记录项（带重量的平板支撑）还按「第一次」给时长，计划开练把目标重量、次数丢掉
t('种子记录项：任何一场记过数就不种（含那一场自己和之后的），配置过的不种', () => {
  const plank = L.DEFAULT_EXERCISES.find(x => x.id === 'plank');
  const cardio = ['duration', 'speed'];
  const id = n => n;
  const w = (wid, d, sets) => ({ id: wid, userId: 'u', date: ago(d), title: '', exercises: [{ id: wid + 'e', name: '平板支撑', category: 'STRENGTH', sets }] });
  const later = w('w20', 5, [{ id: 's', weight: 10, reps: 1 }]);
  const backfill = { id: 'w10', userId: 'u', date: ago(15), title: '', exercises: [] };
  assert.equal(L.MD.seedMetricsOf(plank, '平板支撑', [backfill, later], id, {}, cardio), null, '之后的场记过');
  assert.equal(L.MD.seedMetricsOf(plank, '平板支撑', [later], id, {}, cardio), null, '编辑的就是记过的那一场');
  assert.deepEqual(L.MD.seedMetricsOf(plank, '平板支撑', [backfill, w('w0', 1, [{ id: 'z', weight: 0, reps: 0 }])], id, {}, cardio), ['duration']);
  assert.equal(L.MD.seedMetricsOf(plank, '平板支撑', [backfill], id, { 平板支撑: ['weight', 'reps', 'duration'] }, cardio), null, '配置过');
  assert.equal(L.MD.seedMetricsOf(plank, 'Plank', [backfill], n => (n === 'Plank' ? '平板支撑' : n), { 平板支撑: ['duration'] }, cardio), null, '配置按现名找');
});
