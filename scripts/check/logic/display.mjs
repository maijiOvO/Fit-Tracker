/** 界面上的文字和读数：正负重量、单位、文案表的英文、指标写法、日期 */
import assert from 'node:assert/strict';
import { t } from '../harness.mjs';
import { L } from './_env.mjs';

// 防的错（规则 9）：卡面、底栏、换算小字各写一份 ± 号或缩写；英文单位 lbs / lb 混着写
t('带正负的重量用文字写：辅助 / 负重 / 自重，不用 ± 号；磅一律写 lb（内部值仍是 lbs）', () => {
  assert.equal(L.LDS.signedLoadText(-30, true, 'kg'), '辅助 30 kg');
  assert.equal(L.LDS.signedLoadText(10, true, 'kg'), '负重 10 kg');
  assert.equal(L.LDS.signedLoadText(0, true, 'kg'), '自重');
  assert.equal(L.LDS.signedLoadText(-66.14, false, 'lbs'), 'Assisted 66.14 lb');
  assert.equal(L.LDS.signedLoadText(22.5, false), 'Weighted 22.5');
  assert.equal(L.LDS.signedLoadText(0, false, 'lbs'), 'Bodyweight');
  // 防：回看各页（列表、详情、特别关注、目标、上次）另写一份 −30 / +10
  assert.equal(L.LDS.formatSet({ kg: -30, reps: 8 }, 'kg', true, true), '辅助 30×8');
  assert.equal(L.LDS.formatSet({ kg: 10, reps: 5 }, 'lbs', true, false), 'Weighted 22×5');
  assert.equal(L.LDS.loadText(0, 'kg', true, true), '自重');
  assert.equal(L.LDS.loadText(-20, 'kg', false, true), '-20', '不带正负的照原样');
  assert.equal(L.metricUnitLabel('weight', 'kg', true, 'assisted'), 'kg');
  assert.equal(L.metricUnitLabel('weight', 'lbs', false), 'lb');
  assert.equal(L.LDS.metricUnit('weight', 'lbs'), 'lb');
  assert.equal(L.formatVolume(100, 'lbs'), '220lb');
});

// ── 文案表的英文（英文界面漏翻：结束确认框的单位、弹窗关闭按钮的 aria-label 都漏过）────────
t('translations.ts：每个 key 都有英文，英文里没有汉字（组件里写死的中文不在这里，归真机手测）', () => {
  const CJK = /[一-鿿]/;
  const bad = Object.entries(L.translations).filter(([, v]) => {
    const en = [].concat(v?.en ?? []);
    return !en.length || en.some(x => typeof x !== 'string' || !x.trim() || CJK.test(x));
  });
  assert.deepEqual(bad.map(([k]) => k), []);
});

// ── 指标的写法 ────────────────────────
t('显示：距离 / 速度留两位小数、重量仍一位；按写出来的精度取整再算增量，不出「+0 lbs」', () => {
  // 防的错：0.05 km 写成 0.1、0.025 写成 0、1.25 写成 1.3；特别关注 lbs 下 100.0172 比起步 100 写「+0 lbs」
  const F = (m, v) => L.LDS.formatMetric(m, v, 'kg');
  assert.deepEqual([F('distance', 0.05), F('distance', 0.025), F('distance', 1.25), F('speed', 11.538), F('weight', 1.25)], ['0.05', '0.03', '1.25', '11.54', '1.3']);
  const R = L.roundShown;
  assert.equal(R('weight', 100.0172) - R('weight', 100), 0);
  assert.equal(R('weight', 102.5) - R('weight', 100), 2.5);
  assert.equal(R('duration', 89.6), 90);
});

t('卡头「上次」：只写记录项里有的 —— 有氧写「30:00 5 km」不写 0×0，重量 + 时长不出 ×0', () => {
  // 防的错：ExerciseCard / AlternatingCard 固定拼「重量×次数」，跑步机的上次写成「0×0 kg」
  const line = (load, set, metrics) => L.LDS.lastSetLine(load, set, metrics, 'kg', 'cn');
  assert.equal(line('0', { id: 'a', duration: 1800, distance: 5 }, ['duration', 'distance']), '30:00 5 km');
  assert.equal(line('100', { id: 'b', weight: 100, reps: 5 }, ['weight', 'reps']), '100×5');
  assert.equal(line('30', { id: 'c', weight: 30, duration: 60 }, ['weight', 'duration']), '30 1:00');
});

// 防 J-10：记录项里没开「重量」、只记次数的动作，刊末页比上次写「0×16」、卡头眉批写「×16」
t('只记次数的动作（没开重量）：刊末页 / 选动作弹层写「16 次」、卡头眉批写「16、14」，不出「0×」和孤零零的「×」', () => {
  const set = (id, reps) => ({ id, reps });
  const only = ['reps'];
  const b = L.bestSetIn([{ id: 'e', name: '卷腹', sets: [set('a', 16), set('b', 14)] }], false, only);
  assert.equal(L.LDS.bestSetText(b, only, 'kg', false, true, 'cn'), '16 次');
  assert.equal(L.LDS.bestSetText(b, only, 'kg', false, false, 'en'), '16 reps');
  assert.equal(L.LDS.formatSet({ kg: 0, reps: 16 }, 'kg', false, true, false), '16 次');
  assert.equal(L.LDS.formatSet({ kg: 0, reps: 0 }, 'kg', false, true, false), '', '次数也没记就什么都不写');
  assert.equal(L.LDS.formatSet({ kg: 0, reps: 16 }, 'kg', true, true, false), '16 次', '带号的自重动作关掉重量：不写「自重×16」');
  const line = s => L.LDS.lastSetLine('0', s, only, 'kg', 'cn');
  assert.deepEqual([line(set('a', 16)), line(set('b', 14))], ['16', '14']);
  assert.equal(L.LDS.lastSetLine('100', { id: 'c', weight: 100, reps: 5 }, ['weight', 'reps'], 'kg', 'cn'), '100×5', '重量 + 次数照旧');
  assert.equal(L.LDS.formatSet({ kg: 100, reps: 5 }, 'kg', false, true), '100×5', '默认照旧');
});

// 防 J-14：时间线副行拿热身卡顶掉正式动作 —— 热身区的卡排在前面，「练了啥」全是热身
t('时间线副行：跳过热身、同名只写一次、取正式区前三个；整场只有热身才列热身', () => {
  const ex = (name, warm) => ({ id: name + (warm ? 'w' : ''), name, ...(warm ? { warm: true } : {}), sets: [] });
  const keyOf = e => e.name;
  const w = (...xs) => ({ exercises: xs });
  assert.deepEqual(L.timelineHeadNames(w(ex('划船', true), ex('卧推'), ex('深蹲'), ex('卧推'), ex('硬拉'), ex('推举')), keyOf), ['卧推', '深蹲', '硬拉']);
  assert.deepEqual(L.timelineHeadNames(w(ex('划船', true), ex('开合跳', true), ex('划船', true)), keyOf), ['划船', '开合跳'], '只有热身：列热身并去重');
  assert.deepEqual(L.timelineHeadNames(w(), keyOf), []);
});

// 防真机测试：选动作弹层每行的「上次」写最重那组的重量 × 次数，只记时长的平板支撑写成「上次 自重」
t('选动作弹层的「上次」：挑法、写法同刊末页 —— 平板写撑得最久的「1:30」，有氧「30:00 5 km」，力量照旧最重一组「100×5」', () => {
  const ex = sets => ({ id: 'e', name: 'x', sets: sets.map((s, i) => ({ id: `s${i}`, ...s })) });
  const line = (cards, signed, metrics) => {
    const b = L.bestSetIn(cards, signed, metrics);
    return b && L.LDS.bestSetText(b, metrics, 'kg', signed, true, 'cn');
  };
  assert.equal(line([ex([{ duration: 60 }, { duration: 90 }, { duration: 75 }])], true, ['duration']), '1:30');
  assert.equal(line([ex([{ duration: 1500, distance: 4 }, { duration: 1800, distance: 5 }])], false, ['duration', 'distance']), '30:00 5 km');
  assert.equal(line([ex([{ weight: 90, reps: 8 }]), ex([{ weight: 100, reps: 3 }, { weight: 100, reps: 5 }])], false, ['weight', 'reps']), '100×5');
  assert.equal(line([ex([{ weight: 30, duration: 60 }, { weight: 20, duration: 90 }])], false, ['weight', 'duration']), '30 1:00');
});

// ── 日期和配片的文字 ──────────────────────────────
t('不带年的短日期：英文写月份缩写，中文保持 3/4（i18n-settings#7）', () => {
  // 防的错：英文写成「3/4」，美式和欧式读者读成两个不同的日子；或有人把中文「统一」成「3月4日」，破了 design-plates 的规格
  const d = new Date(2026, 2, 4);
  assert.equal(L.monthDay(d, false), 'Mar 4');
  assert.ok(!L.monthDay(d, false).includes('/'));
  assert.equal(L.monthDay(d, true), '3/4');
});

t('配片文字：七到十片照样写汉字，超过十片写数字', () => {
  // 防的错：G-07 汉字表只到「六」，七片写成「7片蓝 20」
  const words = n => L.plateWords(Array(n).fill(20), 'kg', true);
  assert.deepEqual([words(2), words(7), words(10), words(11)], ['两片蓝 20', '七片蓝 20', '十片蓝 20', '11 片蓝 20']);
});
