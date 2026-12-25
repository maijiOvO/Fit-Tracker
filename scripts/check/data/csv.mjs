/** CSV：导出、Strong / Hevy / fitlog 自己的导入、往返 */
import assert from 'node:assert/strict';
import { t } from '../harness.mjs';
import { D, S } from './_env.mjs';
import { SEED, SH, W, importOpts, iso, mat, seedWorkout, srow, strongOf } from './_fixtures.mjs';

// ── CSV 导出 ─────────────────────────────────────────────────────────
await t('CSV：BOM + 中文表头、一组一行、重量带单位和 kg 两列', () => {
  const { text, rows } = D.buildWorkoutsCsv(SEED, {
    variantOf: ex => ex.variantName ?? '',
    isCn: true,
    resolveName: x => x,
    bodyPartOf: x => (x === '杠铃平板卧推' ? '胸部' : ''),
    regionsOf: () => '',
    fallbackUnit: 'kg',
  });
  assert.ok(text.startsWith('﻿日期,开始时间,训练时长(分),训练'));
  const lines = text.replace(/^﻿/, '').trim().split('\r\n');
  const sets = SEED.reduce((k, w) => k + w.exercises[0].sets.length, 0);
  assert.equal(rows, sets);
  assert.equal(lines.length, sets + 1);
  assert.ok(lines.some(l => /杠铃平板卧推,,胸部,[^,]*,1,正式,100,kg,100,5/.test(l)), lines.slice(0, 3).join('\n'));
  // 种子没有 startTime：时长列留空，不编一个数
  assert.ok(lines.slice(1).every(l => /^[^,]*,[^,]*,,/.test(l)), lines[1]);
});

await t('CSV：有开始和结束时间的场，每一行都带整场时长（分）', () => {
  const w = seedWorkout('seed_t', 3, 'E2E 时长', '杠铃推举', [[50, 5], [50, 5]]);
  w.startTime = new Date(Date.parse(w.finishedAt) - 52 * 60000 - 30000).toISOString();
  const { text } = D.buildWorkoutsCsv([w], { isCn: true, resolveName: x => x, variantOf: () => '', bodyPartOf: () => '', regionsOf: () => '', fallbackUnit: 'kg' });
  const lines = text.replace(/^﻿/, '').trim().split('\r\n').slice(1);
  assert.equal(lines.length, 2);
  assert.ok(lines.every(l => /^[^,]*,[^,]*,52,E2E 时长,/.test(l)), lines[0]);
});

// 防 C23 读取侧：库里 / 备份里已经分叉的旧记录（编辑时只改了 date，startTime 还在原来那天），CSV 按 date 写日期、排序
await t('CSV：日期 / 开始时间 / 排序跟 date 走，startTime 只用来算时长', () => {
  const moved = seedWorkout('seed_moved', 3, 'E2E 改过日期', '杠铃推举', [[50, 5]]);
  moved.date = new Date(2026, 9, 15, 18, 3, 27).toISOString();
  moved.startTime = new Date(2026, 10, 20, 10, 3, 27).toISOString();
  moved.finishedAt = new Date(2026, 10, 20, 11, 15, 59).toISOString();
  const other = seedWorkout('seed_other', 3, 'E2E 另一场', '杠铃推举', [[50, 5]]);
  other.date = new Date(2026, 10, 19, 18, 0).toISOString();
  const { text } = D.buildWorkoutsCsv([other, moved], { isCn: true, resolveName: x => x, variantOf: () => '', bodyPartOf: () => '', regionsOf: () => '', fallbackUnit: 'kg' });
  const lines = text.replace(/^﻿/, '').trim().split('\r\n').slice(1);
  assert.ok(lines[0].startsWith('2026-10-15,18:03,72,E2E 改过日期,'), lines[0]);
  assert.ok(lines[1].includes('E2E 另一场'), lines[1]);
});

// 防：旧版导入写过、现在不写的字段（endTime / duration / 距离单位）影响导出 —— 同一场在新旧两种形状下必须导出一模一样；
//     v2.1.0 / v2.2.0 对导入场点过「继续」、没再结束的，时长只在 duration 里，那一列不能变空
await t('CSV 导出：旧形状和现在的形状导出逐字节一样；没有结束时刻、只剩 duration 的旧场照样写出时长', () => {
  const now = seedWorkout('seed_imp', 3, '导入的', '跑步机', []);
  now.startTime = new Date(2026, 10, 20, 18, 0).toISOString();
  now.finishedAt = new Date(2026, 10, 20, 19, 2).toISOString();
  now.exercises[0].sets = [{ id: 'r', weight: 0, reps: 0, distance: 5, duration: 1800 }];
  const old = { ...now, endTime: now.finishedAt, duration: 62 * 60, tags: [], exercises: [{ ...now.exercises[0], tags: [], sets: [{ ...now.exercises[0].sets[0], distanceUnit: 'km' }] }] };
  const h = { isCn: true, resolveName: x => x, variantOf: () => '', bodyPartOf: () => '', regionsOf: () => '', fallbackUnit: 'kg' };
  const text = w => D.buildWorkoutsCsv([w], h).text;
  assert.equal(text(old), text(now));
  assert.ok(text(now).includes(',62,导入的,') && text(now).includes(',5,km,'), text(now));
  const { finishedAt: _f, status: _s, ...open } = old;
  assert.equal(text(open), text(now));
});

// 防 L-06 / M-13 / L-13：速度和自建记录项导出时丢了，距离原值十几位小数，没次数的有氧写 0
await t('CSV 导出：速度和自建记录项按出现加列（表头带名字和单位）、没出现过的不加；距离 3 位小数；没次数留空；分号版同样成立', () => {
  const run = seedWorkout('seed_run', 2, '跑步', '跑步机', []);
  run.exercises[0].category = 'CARDIO';
  run.exercises[0].sets = [
    { id: 'r1', weight: 0, reps: 0, distance: 4.988967300000001, duration: 1800, speed: 9.5 },
    { id: 'r2', weight: 0, reps: 0, duration: 600, speed: 10 },
  ];
  const lift = seedWorkout('seed_lift', 1, '推', '杠铃平板卧推', [[100, 5]]);
  lift.exercises[0].sets[0].custom_rpe = 8;
  const h = {
    isCn: true, resolveName: x => x, variantOf: () => '', bodyPartOf: () => '', regionsOf: () => '', fallbackUnit: 'kg', decimalComma: false,
    metricHeader: k => (k === 'speed' ? '速度(km/h)' : k === 'custom_rpe' ? 'RPE(分)' : k),
  };
  const lines = D.buildWorkoutsCsv([run, lift], h).text.replace(/^﻿/, '').trim().split('\r\n');
  const head = lines[0].split(',');
  assert.equal(head.length, 21, '19 列 + 速度 + RPE');
  assert.deepEqual(head.slice(17, 21), ['距离单位', '速度(km/h)', 'RPE(分)', '训练备注']);
  const f = i => lines[i].split(',');
  assert.ok(lines.slice(1).every((l, i) => f(i + 1).length === 21), '每行和表头一样宽');
  assert.deepEqual([f(1)[14], f(1)[15], f(1)[16], f(1)[17], f(1)[18], f(1)[19]], ['', '1800', '4.989', 'km', '9.5', ''], '跑步第 1 组：次数空、距离 3 位、速度有、RPE 空');
  assert.equal(f(2)[14], '', '次数为 0 的有氧组留空');
  assert.deepEqual([f(3)[14], f(3)[18], f(3)[19]], ['5', '', '8'], '力量组：次数照写、没速度、RPE 是 8');
  const only = D.buildWorkoutsCsv([lift], { ...h, metricHeader: h.metricHeader }).text.replace(/^﻿/, '').trim().split('\r\n');
  assert.equal(only[0].split(',').length, 20, '只出现 RPE：只多一列');
  const plain = D.buildWorkoutsCsv([seedWorkout('seed_p', 1, '推', '杠铃平板卧推', [[100, 5]])], h).text.replace(/^﻿/, '').trim().split('\r\n');
  assert.equal(plain[0].split(',').length, 19, '都没出现过：列数不变');
  const de = D.buildWorkoutsCsv([run, lift], { ...h, decimalComma: true }).text.replace(/^﻿/, '').trim().split('\r\n');
  assert.equal(de[0].split(';').length, 21);
  assert.deepEqual([de[1].split(';')[16], de[1].split(';')[18]], ['4,989', '9,5']);
});

// ── Strong / Hevy 导入 ───────────────────────────────────────────────
const STRONG_ANDROID = `Date;Workout Name;Duration;Exercise Name;Set Order;Weight;Reps;Distance;Seconds;Notes;Workout Notes;RPE
2024-03-14 18:05:12;Push;1h 5m;Bench Press (Barbell);W;135;10;0;0;;;
2024-03-14 18:05:12;Push;1h 5m;Bench Press (Barbell);1;225;5;0;0;;;8
2024-03-14 18:05:12;Push;1h 5m;Bench Press (Barbell);D;185;8;0;0;;;
2024-03-14 18:05:12;Push;1h 5m;Bench Press (Barbell);Rest Timer;0;0;0;90;;;
2024-03-16 09:00:00;Legs;45m;Squat (Barbell);1;315;3;0;0;;;
2024-03-16 09:00:00;Legs;45m;Strong Only Machine;F;50;12;0;0;;;
`;
const HEVY = `"title","start_time","end_time","description","exercise_title","superset_id","exercise_notes","set_index","set_type","weight_lbs","reps","distance_miles","duration_seconds","rpe"
"Upper","18 Oct 2025, 08:47","18 Oct 2025, 09:50","","Bench Press (Barbell)","","",0,"normal",185,5,,,
`;
/** 一场 Hevy 训练，每个名字一组（kg） */
const hevyOf = names =>
  `"title","start_time","end_time","description","exercise_title","superset_id","exercise_notes","set_index","set_type","weight_kg","reps","distance_km","duration_seconds","rpe"\n` +
  names.map((n, i) => `"Day","18 Oct 2025, 08:47","18 Oct 2025, 09:50","","${n}","","",${i},"normal",40,8,,,`).join('\n') +
  '\n';
const importAs = (names, customs, overrides) => {
  const plan = D.parseImportCsv(hevyOf(names));
  return D.materialize(plan, importOpts(plan, customs, overrides));
};
const recs = r => r.workouts.flatMap(w => w.exercises);

await t('Strong：文件没写单位要问；按 lb 导入 225 → 102.06 kg、热身组默认不导、递减组挂在下面、认不出的动作新建自定义', () => {
  const plan = D.parseImportCsv(STRONG_ANDROID);
  assert.equal(plan.fileUnit, null);
  assert.ok(plan.exercises.some(e => e.needsUnit));
  const r = D.materialize(plan, importOpts(plan));
  assert.equal(r.workouts.length, 2);
  const bench = r.workouts.flatMap(w => w.exercises).find(e => e.name === '杠铃平板卧推');
  assert.ok(bench, 'Bench Press (Barbell) should map to the built-in 杠铃平板卧推');
  assert.equal(bench.sets.length, 1);
  assert.ok(Math.abs(bench.sets[0].weight - 102.058) < 0.01);
  assert.equal(bench.sets[0].plateUnit, 'lbs');
  assert.equal(bench.sets[0].subSets?.length, 1);
  assert.ok(r.newDefs.some(d => d.name.en === 'Strong Only Machine'));
});

await t('Strong：同一份文件再导一次（iOS 的逗号版）训练 id 不变 —— 只覆盖、不翻倍', () => {
  const ids = csv => {
    const plan = D.parseImportCsv(csv);
    return D.materialize(plan, importOpts(plan)).workouts.map(w => w.id).sort();
  };
  const a = ids(STRONG_ANDROID);
  assert.deepEqual(ids(STRONG_ANDROID.replace(/;/g, ',')), a);
  assert.ok(a.every(id => id.startsWith('imp_strong_')));
});

await t('Hevy：单位来自文件（weight_lbs）不问；185 lb → 83.91 kg', () => {
  const plan = D.parseImportCsv(HEVY);
  assert.equal(plan.fileUnit, 'lbs');
  const w = D.materialize(plan, importOpts(plan)).workouts[0];
  assert.ok(w.id.startsWith('imp_hevy_'));
  assert.ok(Math.abs(w.exercises[0].sets[0].weight - 83.91) < 0.01);
});

// 防：名字只留 a-z0-9 时非拉丁文字整段剥成空串，全并进同样剥空的中文曾用名「杠铃上斜卧推」。
// 后三个是对照：中文曾用名 / 英文名照旧认得；标点删而不是换空格（换了 Farmers Walk 就对不上 Farmer's Walk）
await t('导入：非拉丁文字的动作名各自新建，不再并进上斜杠铃卧推；中文曾用名和英文名照旧认得', () => {
  const r = importAs(['悍马卧推', 'Жим лёжа', 'ベンチプレス', '🔥🔥', '杠铃上斜卧推', 'Bench Press (Barbell)', 'Farmers Walk']);
  assert.deepEqual(recs(r).map(e => e.name), ['悍马卧推', 'Жим лёжа', 'ベンチプレス', '🔥🔥', '上斜杠铃卧推', '杠铃平板卧推', '农夫行走']);
  assert.deepEqual(r.newDefs.map(d => d.name.en), ['悍马卧推', 'Жим лёжа', 'ベンチプレス', '🔥🔥']);
});

// 防：剥到只剩器材词（「卧推 (Barbell)」→ barbell）也拿去比，第二次导入时新名字被第一次建的自建动作吞掉。
// 只放宽字符集、不加守卫的半截修法，💪 (Barbell) 会并进 🔥 (Barbell)
await t('导入：第二次导入时已有的自建动作不吞新名字，同名的认回自己', () => {
  const first = importAs(['卧推 (Barbell)', '🔥 (Barbell)']);
  const customs = [
    ...first.newDefs,
    { id: '1700000000001', name: { en: '史密斯 Squat', cn: '史密斯 Squat' }, bodyPart: 'subLegs', tags: [], category: 'STRENGTH' },
  ];
  const r = importAs(['架上拉 (Barbell)', '💪 (Barbell)', 'Squat', '卧推 (Barbell)'], customs);
  assert.deepEqual(recs(r).map(e => e.name), ['架上拉 (Barbell)', '💪 (Barbell)', 'Squat', '卧推 (Barbell)']);
  assert.deepEqual(r.newDefs.map(d => d.name.en), ['架上拉 (Barbell)', '💪 (Barbell)', 'Squat']);
});

// 防：手工表只给动作 id、不看括号里的器材 —— 器械提踵落到自重的标准做法（画成自重 +80）、
// 哑铃牧师凳弯举进了杠铃那条纪录线；以及 materialize 没把做法写到记录上
await t('导入：带器材后缀的名字记到同器材的做法，动作没有这个做法就新建', () => {
  const r = importAs(['Calf Raise (Machine)', 'Standing Calf Raise (Machine)', 'Preacher Curl (Dumbbell)', 'Preacher Curl (Barbell)']);
  const pick = e => ({ name: e.name, variantId: e.variantId });
  assert.deepEqual(recs(r).map(pick), [
    { name: '提踵', variantId: 'eq_machine' },
    { name: '提踵', variantId: 'eq_machine' },
    { name: 'Preacher Curl (Dumbbell)', variantId: undefined },
    { name: '牧师凳弯举', variantId: undefined },
  ]);
  assert.deepEqual(r.newDefs.map(d => d.name.en), ['Preacher Curl (Dumbbell)']);
});

// 防：新建的力量动作硬写成「全身」、括号里的器材丢掉 —— 它们混在全身里像是归过类的，没人提醒去分部位
await t('导入：新建的力量动作不写部位（落进「未分部位」），括号里认得的器材带上', () => {
  const r = importAs(['Mystery Lift (Barbell)', 'Odd Thing']);
  const [a, b] = r.newDefs;
  assert.equal(a.bodyPart, '');
  assert.match(a.equipment, /barbell/i);
  assert.equal(b.bodyPart, '');
  assert.equal(b.equipment, undefined);
});

// 防真机测试：Hevy 的「Pull Up」「Romanian Deadlift (Dumbbell)」认不出、每次导入都新建自定义动作；
// 内置英文名不带器材词（Hack Squat、Close-Grip Bench Press）时带括号的名字整串比不上。后三个是对照：器材 / 动作对不上的照旧新建
// （辅助引体的重量是辅助量，记到加重引体上会变成 +40）
await t('导入：Hevy / Strong 常见名认回内置动作（引体、哑铃罗马尼亚硬拉落到哑铃做法、去掉括号器材再比）；对不上的照旧新建', () => {
  const r = importAs([
    'Pull Up', 'Romanian Deadlift (Dumbbell)', 'Hack Squat (Machine)', 'Bench Press - Close Grip (Barbell)', 'Arnold Press (Dumbbell)',
    'Triceps Rope Pushdown', 'Chest Fly (Dumbbell)', 'Bench Press (Smith Machine)', 'Skullcrusher (Dumbbell)', 'Ab Wheel',
    'Deadlift (Dumbbell)', 'Pull Up (Assisted)', 'Sumo Deadlift (Barbell)',
  ]);
  assert.deepEqual(recs(r).map(e => [e.name, e.variantId]), [
    ['加重引体向上', undefined], ['罗马尼亚硬拉', 'eq_db'], ['哈克深蹲', undefined], ['窄距杠铃卧推', undefined], ['阿诺德推举', undefined],
    ['Triceps Rope Pushdown', undefined], ['哑铃飞鸟', undefined], ['史密斯平板卧推', undefined], ['仰卧臂屈伸', 'eq_db'], ['健腹轮', undefined],
    ['Deadlift (Dumbbell)', undefined], ['Pull Up (Assisted)', undefined], ['Sumo Deadlift (Barbell)', undefined],
  ]);
  assert.deepEqual(r.newDefs.map(d => d.name.en), ['Triceps Rope Pushdown', 'Deadlift (Dumbbell)', 'Pull Up (Assisted)', 'Sumo Deadlift (Barbell)']);
});

// 防：做法写死成内置的 eq_machine、或弹窗拿没合覆盖层的动作表 —— 用户删掉的做法还往上记、
// 用户早先自建的同器材做法（combineVariants 认成同一个）记不上
// 防 L-03：做法并回默认 / 并进别的做法之后再导同一份文件，对不上就另建一个同名自定义动作，历史一分为二
await t('导入：括号器材对上已并掉的做法，记到它的并入目标，不新建动作', () => {
  const folded = importAs(['Calf Raise (Machine)'], [], { calf_raise: { variants: [], removedVariants: ['eq_machine'], foldedVariants: ['eq_machine'] } });
  assert.deepEqual(recs(folded).map(e => [e.name, e.variantId]), [['提踵', undefined]]);
  assert.equal(folded.newDefs.length, 0);
  const into = importAs(['Calf Raise (Machine)'], [], {
    calf_raise: { variants: [{ id: 'v_1', name: '坐姿' }], removedVariants: ['eq_machine'], variantRedirects: { eq_machine: 'v_1' } },
  });
  assert.deepEqual(recs(into).map(e => [e.name, e.variantId, e.variantName]), [['提踵', 'v_1', '坐姿']]);
  assert.equal(into.newDefs.length, 0);
});

await t('导入：做法按合上覆盖层后的做法表认 —— 删掉的不记、自建的同器材做法认它', () => {
  const removed = importAs(['Calf Raise (Machine)'], [], { calf_raise: { variants: [], removedVariants: ['eq_machine'] } });
  assert.deepEqual(recs(removed).map(e => [e.name, e.variantId]), [['Calf Raise (Machine)', undefined]]);
  assert.deepEqual(removed.newDefs.map(d => d.name.en), ['Calf Raise (Machine)']);
  const own = importAs(['Calf Raise (Machine)'], [], { calf_raise: { variants: [{ id: 'v_1', name: '固定器械' }] } });
  assert.deepEqual(recs(own).map(e => [e.name, e.variantId, e.variantName]), [['提踵', 'v_1', '固定器械']]);
});

// 防 C33#6：并入之后再导同一份文件，按完整名字解析会把已导入的记录名改写成目标名（落进标准）、或另建一个重复动作
await t('CSV 导入：并入之后再导同一份 Strong 文件，记录名和第一次相同、落在并入做法上，不另建动作', () => {
  const csv = `Date;Workout Name;Duration;Exercise Name;Set Order;Weight;Reps;Distance;Seconds;Notes;Workout Notes;RPE
2024-03-14 18:05:12;Pull;1h;Chin Up;1;0;10;0;0;;;
2024-03-14 18:05:12;Pull;1h;Incline Bench Press (Dumbbell);1;30;10;0;0;;;
`;
  const plan = D.parseImportCsv(csv);
  const r1 = D.materialize(plan, importOpts(plan));
  const names1 = recs(r1).map(e => e.name);
  assert.deepEqual(names1, ['Chin Up', '上斜哑铃卧推']);
  const customs = r1.newDefs;
  const pull = customs.find(d => d.name.en === 'Chin Up').id;
  // 用户把 Chin Up 并进加重引体向上、上斜哑铃卧推并进哑铃卧推
  let st = { customs, overrides: {} };
  st = D.planMerge(D.DEFAULT_EXERCISES, st, pull, 'pu_weighted', { lang: 'cn', named: l => l ?? [], newId: 'v_m1' }).state;
  st = D.planMerge(D.DEFAULT_EXERCISES, st, 'bp_incline_dumbbell', 'bp_dumbbell', { lang: 'cn', named: l => l ?? [], newId: 'v_m2' }).state;
  const r2 = D.materialize(plan, importOpts(plan, st.customs, st.overrides));
  assert.equal(r2.workouts[0].id, r1.workouts[0].id);
  assert.deepEqual(recs(r2).map(e => e.name), names1);
  assert.deepEqual(r2.newDefs, []);
  // 读的时候照样经名字索引 + 别名落到并入做法上
  const idx = D.buildNameIndex(D.DEFAULT_EXERCISES, st.customs, st.overrides);
  const landed = recs(r2).map(e => {
    const d = idx.get(e.name);
    const aliases = st.overrides[d.id]?.variantAliases ?? d.variantAliases ?? {};
    return [d.id, aliases[e.name]];
  });
  assert.deepEqual(landed, [['pu_weighted', 'v_m1'], ['bp_dumbbell', 'v_m2']]);
});

// 防 C33 csv#10：CSV 的做法列直接读记录上存的 variantName —— 并入前的记录（没有 variantName）是空的，做法改过名的写旧名
await t('CSV 导出：做法列按 variantOf 写（并入前的记录写并入做法名、做法改过名的写现名）', () => {
  const w = seedWorkout('seed_v', 2, 'E2E 做法', '窄距高位下拉', [[45, 10]]);
  w.exercises.push({ ...w.exercises[0], id: 'seed_v_2', name: '高位下拉', variantId: 'v1', variantName: '宽握' });
  const now = { 窄距高位下拉: '窄距', v1: '宽距' };
  const { text } = D.buildWorkoutsCsv([w], {
    isCn: true,
    resolveName: x => (x === '窄距高位下拉' ? '高位下拉' : x),
    variantOf: ex => now[ex.variantId ?? ex.name] ?? '',
    bodyPartOf: () => '',
    regionsOf: () => '',
    fallbackUnit: 'kg',
  });
  const variantCol = text.replace(/^﻿/, '').trim().split('\r\n').slice(1).map(l => l.split(',')[6]);
  assert.deepEqual(variantCol, ['窄距', '宽距']);
});

// 防 csv#2 / gap-5#7 导入端：对上内置动作时不写记录项，平板支撑的时长、跑步机的距离被按重量 × 次数 / 首选项现算藏掉
await t('CSV 导入：对上内置的计时 / 距离 / 有氧动作写记录项，正好重量 × 次数的力量动作不写', () => {
  const H = `"title","start_time","end_time","description","exercise_title","superset_id","exercise_notes","set_index","set_type","weight_lbs","reps","distance_miles","duration_seconds","rpe"\n`;
  const row = (n, i, w, r, d, s) => `"Day","18 Oct 2025, 08:47","18 Oct 2025, 09:50","","${n}","","",${i},"normal",${w},${r},${d},${s},`;
  const csv =
    H +
    [
      row('Plank', 0, '', '', '', 60),
      row('Treadmill', 0, '', '', 3.23, 1800),
      row('Jump Rope', 0, '', 200, '', ''),
      row('Farmers Walk', 0, 88, '', 0.03, 30),
      row('Yoga', 0, '', '', '', 1800),
      row('Rowing Machine', 0, 143, 12, '', ''),
      row('Bench Press (Barbell)', 0, 185, 5, '', ''),
    ].join('\n') +
    '\n';
  const plan = D.parseImportCsv(csv);
  const r = D.materialize(plan, importOpts(plan));
  assert.deepEqual(r.newDefs.map(d => d.name.en), [], '都应对上内置动作');
  assert.deepEqual({ ...r.metricSeeds }, {
    平板支撑: ['duration'],
    跑步机: ['distance', 'duration'],
    跳绳: ['reps'],
    农夫行走: ['weight', 'distance', 'duration'],
    瑜伽: ['duration'],
    划船机: ['weight', 'reps'],
  });
});

// 防 csv#2：新动作的类型和种子只看第一场 —— 第二场带了重量也被建成有氧、看不到重量
await t('CSV 导入：新动作按整份文件定类型和记录项（第一场只有时长、第二场带重量 → 力量 + 重量 / 时长）', () => {
  const H = `"title","start_time","end_time","description","exercise_title","superset_id","exercise_notes","set_index","set_type","weight_kg","reps","distance_km","duration_seconds","rpe"\n`;
  const csv =
    H +
    `"A","18 Oct 2025, 08:47","18 Oct 2025, 09:50","","Dead Hang","","",0,"normal",,,,45,\n` +
    `"B","20 Oct 2025, 08:47","20 Oct 2025, 09:50","","Dead Hang","","",0,"normal",10,,,30,\n`;
  const plan = D.parseImportCsv(csv);
  const r = D.materialize(plan, importOpts(plan));
  const def = r.newDefs.find(d => d.name.en === 'Dead Hang');
  assert.ok(def, 'Dead Hang 应新建');
  assert.equal(def.category, 'STRENGTH');
  assert.deepEqual(r.metricSeeds['Dead Hang'], ['weight', 'duration']);
});

// 防：另一种语言下的原键配置被导入种子盖掉；导入把本机按重量 × 次数记过的列藏掉
await t('CSV 导入种子：显示名已配置的丢掉，本机有记录没配置的取当前那组和种子的并集，其余原样', () => {
  const out = D.mergeImportSeeds(
    // 英文界面导入，种子键是 Plank；本机是在中文名下配置的
    { Plank: ['duration'], 农夫行走: ['distance', 'duration'], 跑步机: ['distance', 'duration'] },
    {
      resolveName: n => (n === 'Plank' ? '平板支撑' : n),
      // 按显示名归并过的配置（原键是 'Plank'）
      configs: { 平板支撑: ['weight', 'reps'] },
      recorded: new Set(['农夫行走']),
      activeOf: () => ['weight', 'reps'],
    },
  );
  assert.deepEqual({ ...out }, { 农夫行走: ['weight', 'reps', 'distance', 'duration'], 跑步机: ['distance', 'duration'] });
});

// ── 解析从严、报账、重叠（第 28 批审查：csv#3–#8、gap-4#6、C69） ──────────────────────────────
const HH = '"title","start_time","end_time","description","exercise_title","superset_id","exercise_notes","set_index","set_type","weight_kg","reps","distance_km","duration_seconds","rpe"';
const hrow = (title, start, ex, ss, type, w, r) => `"${title}","${start}","","","${ex}","${ss}","",0,"${type}",${w},${r},,,`;
const hevyRows = rows => `${HH}\n${rows.join('\n')}\n`;

// 防 csv#6：new Date 兜底把 01/03 读成 1 月 3 日、13 号以后整行丢；PM 读成上午
await t('CSV 导入日期：日 / 月文件 28 场全进、首尾是 3 月 1 日和 28 日；美式 PM、Hevy 的 PM 读成下午', () => {
  const days = Array.from({ length: 28 }, (_, i) => srow(`${String(i + 1).padStart(2, '0')}/03/2024 18:00`, `D${i + 1}`, 'Squat (Barbell)', 1, 100, 5));
  const plan = D.parseImportCsv(strongOf(days));
  assert.equal(plan.workouts.length, 28);
  const first = plan.workouts[0].start;
  const last = plan.workouts[27].start;
  assert.deepEqual([first.getMonth(), first.getDate(), last.getMonth(), last.getDate()], [2, 1, 2, 28]);
  assert.equal(plan.dateOrderGuessed, null);
  assert.equal(D.parseImportCsv(strongOf([srow('3/14/2024 6:05 PM', 'A', 'Squat (Barbell)', 1, 100, 5)])).workouts[0].start.getHours(), 18);
  assert.equal(D.parseImportCsv(hevyRows([hrow('A', '18 Oct 2025, 8:47 PM', 'Squat (Barbell)', '', 'normal', 100, 5)])).workouts[0].start.getHours(), 20);
  // 德式 / 荷式写法
  const de = D.parseImportCsv(strongOf([srow('14.03.2024 18:00', 'A', 'Squat (Barbell)', 1, 100, 5), srow('14-3-2024 19:00', 'B', 'Squat (Barbell)', 1, 100, 5)]));
  assert.deepEqual(de.workouts.map(w => [w.start.getMonth(), w.start.getDate(), w.start.getHours()]), [[2, 14, 18], [2, 14, 19]]);
});

// 防 csv#6：认不出的日期被兜底成 2000 / 2001 年的两场，或整行悄悄没了、确认页不知道
await t('CSV 导入报账：日期认不出的行不进来、计数；整份都认不出时报 bad-dates', () => {
  const plan = D.parseImportCsv(
    strongOf([
      srow('2024-03-14 18:05:12', 'A', 'Squat (Barbell)', 1, 100, 5),
      srow('2024-03-16 09:00:00', 'B', 'Squat (Barbell)', 1, 100, 5),
      srow('0', 'C', 'Squat (Barbell)', 1, 100, 5),
      srow('Squat 1', 'D', 'Squat (Barbell)', 1, 100, 5),
      srow('"18 Okt 2025, 08:47"', 'E', 'Squat (Barbell)', 1, 100, 5),
      srow('31/02/2024 18:00', 'F', 'Squat (Barbell)', 1, 100, 5),
    ]),
  );
  assert.equal(plan.workouts.length, 2);
  assert.equal(plan.skipped.date, 4);
  assert.throws(() => D.parseImportCsv(strongOf([srow('0', 'C', 'Squat (Barbell)', 1, 100, 5)])), e => e.code === 'bad-dates');
  // 少了动作名、多出有字的列：算格式不对
  const bad = D.parseImportCsv(strongOf([srow('2024-03-14 18:05:12', 'A', 'Squat (Barbell)', 1, 100, 5), srow('2024-03-14 18:05:12', 'A', '', 1, 100, 5), srow('2024-03-14 18:05:12', 'A', 'Squat (Barbell)', 1, 100, 5) + ',x']));
  assert.equal(bad.skipped.malformed, 2);
});

// 防 csv#6：字段中间一个没转义的引号开始引用、吞掉后面几场；收尾规则改坏合法的 "" 转义和多行备注
await t('CSV 导入引号：没转义的引号当字面字符、10 场全进；"" 转义和带换行的引用字段照常', () => {
  const ten = title => strongOf(Array.from({ length: 10 }, (_, i) => srow(`2024-03-${String(i + 1).padStart(2, '0')} 18:00:00`, i === 3 ? title : `D${i}`, 'Squat (Barbell)', 1, 100, 5)));
  const a = D.parseImportCsv(ten('Push "heavy day'));
  assert.equal(a.workouts.length, 10);
  assert.equal(a.workouts[3].title, 'Push "heavy day');
  const b = D.parseImportCsv(ten('"Push "heavy" day"'));
  assert.equal(b.workouts.length, 10);
  assert.equal(b.workouts[3].title, 'Push "heavy" day');
  const c = D.parseImportCsv(`${SH}\n2024-03-01 18:00:00,"Say ""hi""",1h,Squat (Barbell),1,100,5,0,0,,"line 1\nline 2",\n`);
  assert.equal(c.workouts[0].title, 'Say "hi"');
  assert.equal(c.workouts[0].notes, 'line 1\nline 2');
});

// 防 csv#6：分隔符只看第一行，文件开头空一行的分号文件整份认不出
await t('CSV 导入分隔符：开头空一行的分号 Strong 文件照样认得', () => {
  assert.equal(D.parseImportCsv('\n' + STRONG_ANDROID).workouts.length, 2);
});

// 防 csv#7：Number() 兜底把 1,000 读成 1、0x10 读成 16、1e3 读成 1000、「100 kg」丢掉；负次数、小数次数原样入库；1 后面多按几个 0 也照导
await t('CSV 导入数字：千分位按整份文件的小数符号读，0x10 / 1e3 / 「100 kg」不认并计数，次数取整不为负，超上限的组默认不导', () => {
  const comma = D.parseImportCsv(strongOf([srow('2024-03-01 18:00:00', 'A', 'Squat (Barbell)', 1, '"1,000"', 1), srow('2024-03-02 18:00:00', 'B', 'Squat (Barbell)', 1, 22.5, 5)]));
  assert.equal(comma.workouts[0].exercises[0].sets[0].weight, 1000);
  const semi = D.parseImportCsv(STRONG_ANDROID.split('\n')[0] + '\n2024-03-14 18:05:12;Push;1h;Squat (Barbell);1;1.000,5;1;0;0;;;\n');
  assert.equal(semi.workouts[0].exercises[0].sets[0].weight, 1000.5);
  const junk = D.parseImportCsv(
    strongOf([
      srow('2024-03-01 18:00:00', 'A', 'Squat (Barbell)', 1, '0x10', 5),
      srow('2024-03-01 18:00:00', 'A', 'Squat (Barbell)', 2, '1e3', 5),
      srow('2024-03-01 18:00:00', 'A', 'Squat (Barbell)', 3, '100 kg', 5),
      srow('2024-03-01 18:00:00', 'A', 'Squat (Barbell)', 4, 100, -3),
      srow('2024-03-01 18:00:00', 'A', 'Squat (Barbell)', 5, 100, 5.5),
      srow('2024-03-01 18:00:00', 'A', 'Squat (Barbell)', 6, 99999, 1),
    ]),
  );
  assert.equal(junk.skipped.numbers, 3);
  const plan = { ...junk, fileUnit: 'kg' };
  const sets = mat(plan).workouts[0].exercises[0].sets;
  assert.deepEqual(sets.map(s => [s.weight, s.reps]), [[0, 5], [0, 5], [0, 5], [100, 0], [100, 6]]);
  const r = mat(plan, { overCap: 'keep' });
  assert.equal(r.overCapSets, 1);
  assert.equal(r.workouts[0].exercises[0].sets.length, 6);
  assert.equal(mat(plan).overCapSets, 1);
});

// 防 csv#4 / csv#3：「日期原文 + 标题」的 32 位哈希撞号（两场成了同一个 id、互相覆盖）；来源改了标题、Excel 换了日期写法就成了另一场
await t('CSV 导入 id：按文件里的开始时间到分钟，不撞号、改标题和换日期写法都不变；同一分钟两场各有 id', () => {
  const ids = csv => D.parseImportCsv(csv).workouts.map(w => w.id);
  const [a, b] = ids(strongOf([srow('2020-04-29 19:12:53', 'Morning Workout', 'Squat (Barbell)', 1, 100, 5), srow('2022-12-10 20:01:54', 'Evening Workout', 'Squat (Barbell)', 1, 100, 5)]));
  assert.notEqual(a, b);
  const twin = strongOf([srow('2024-03-14 18:05:12', 'Push', 'Squat (Barbell)', 1, 100, 5), srow('2024-03-14 18:05:40', 'Pull', 'Squat (Barbell)', 1, 100, 5)]);
  const t1 = ids(twin);
  assert.equal(new Set(t1).size, 2);
  assert.deepEqual(ids(twin), t1);
  assert.deepEqual(ids(strongOf([srow('2024-03-14 18:05:12', 'Push (renamed)', 'Squat (Barbell)', 1, 100, 5)])), [t1[0]]);
  assert.deepEqual(ids(strongOf([srow('3/14/2024 18:05', 'Push', 'Squat (Barbell)', 1, 100, 5)])), [t1[0]]);
});

// 防 csv#3：再导一次无条件覆盖 App 里改过的场；来源改过标题的那场翻倍；用户删掉的导入训练被捞回来
await t('CSV 导入重叠：默认保留 fitlog 里改过的、不翻倍、删过的不回来；选覆盖才换成文件里的、旧 id 一并删', async () => {
  const day = (d, title) => srow(`2024-03-0${d} 18:00:00`, title, 'Squat (Barbell)', 1, 100, 5);
  const write = async (rows, mode) => {
    const plan = D.parseImportCsv(strongOf(rows));
    await S.addImportedRecords(mat(plan), mode);
  };
  const A = [day(1, 'A1'), day(2, 'A2'), day(3, 'A3')];
  await write(A, 'skip');
  const all = async () => (await S.db.getAll('workouts')).sort((x, y) => x.startTime.localeCompare(y.startTime));
  const [w1] = await all();
  const edited = { ...w1, title: '改过', notes: '我的备注', exercises: [{ ...w1.exercises[0], sets: [{ ...w1.exercises[0].sets[0], weight: 100, reps: 12 }] }] };
  await S.db.save('workouts', edited);
  // 旧版 32 位 id、和 A2 同一开始时间的一场
  const [, w2] = await all();
  await S.db.save('workouts', { ...w2, id: 'imp_strong_1ea6psa' });
  await S.db.delete('workouts', w2.id);
  const A2 = [day(1, 'A1'), day(2, 'A2 renamed'), day(3, 'A3'), day(4, 'A4')];
  const plan = D.parseImportCsv(strongOf(A2));
  const local = { workouts: await S.db.getAll('workouts'), tombstonedIds: [] };
  assert.equal(D.planImportWrite(mat(plan).workouts, local, 'strong', 'skip').inLocal, 3);
  await write(A2, 'skip');
  let rows = await all();
  assert.equal(rows.length, 4);
  assert.deepEqual([rows[0].title, rows[0].notes, rows[0].exercises[0].sets[0].reps], ['改过', '我的备注', 12]);
  assert.equal(rows[1].id, 'imp_strong_1ea6psa');
  await write(A2, 'replace');
  rows = await all();
  assert.equal(rows.length, 4);
  assert.equal(new Set(rows.map(w => w.startTime)).size, 4);
  assert.deepEqual([rows[0].title, rows[0].exercises[0].sets[0].reps], ['A1', 5]);
  assert.ok(!rows.some(w => w.id === 'imp_strong_1ea6psa'));
  // 删掉一场导入的训练（墓碑）：'skip' 再导不回来
  await S.db.delete('workouts', rows[3].id);
  S.writeTombstones({ workouts: [rows[3].id] });
  await write(A2, 'skip');
  assert.equal((await all()).length, 3);
});

// 防 L-09：fitlog 自己导出的 CSV 一律 unknown-format，导出当不了备份
const LB = 0.45359237;
const rtWorkout = () => ({
  id: 'rt1', userId: 'u_solo', title: '往返 推', gym: '铁馆', notes: '备注 "引号", 逗号',
  date: new Date(2026, 10, 20, 18, 5).toISOString(), startTime: new Date(2026, 10, 20, 18, 5, 40).toISOString(),
  finishedAt: new Date(2026, 10, 20, 19, 7, 40).toISOString(), createdAt: iso(1), updatedAt: iso(1), status: 'completed',
  exercises: [
    { id: 'e1', name: '自家卧推', category: 'STRENGTH', variantId: 'v_wide', variantName: '宽握', warm: true, sets: [{ id: 's0', weight: 40, reps: 10, plateUnit: 'kg' }] },
    {
      id: 'e2', name: '自家卧推', category: 'STRENGTH', variantId: 'v_wide', variantName: '宽握',
      sets: [
        { id: 's1', weight: 100, reps: 5, plateUnit: 'kg' },
        { id: 's2', weight: 135 * LB, reps: 5, plateUnit: 'lbs', subSets: [{ id: 's2a', weight: 115 * LB, reps: 6, plateUnit: 'lbs' }] },
      ],
    },
    { id: 'e3', name: '新自建深蹲', category: 'STRENGTH', variantId: 'v_new', variantName: '新做法', sets: [{ id: 's3', weight: 60, reps: 8, plateUnit: 'kg' }] },
    { id: 'e4', name: '跑步机', category: 'CARDIO', sets: [{ id: 's4', weight: 0, reps: 0, duration: 1800, distance: 5.123, speed: 10, custom_RPE: 7 }] },
    { id: 'e5', name: '辅助引体向上', category: 'STRENGTH', sets: [{ id: 's5', weight: 20, reps: 8, bodyweightMode: 'assisted' }] },
  ],
});
const rtHelpers = (isCn, decimalComma) => ({
  isCn, decimalComma, resolveName: x => x, variantOf: ex => ex.variantName ?? '', bodyPartOf: () => '', regionsOf: () => '', fallbackUnit: 'kg',
  metricHeader: k => (k === 'speed' ? (isCn ? '速度(km/h)' : 'Speed (km/h)') : isCn ? `${k.slice(7)}(分)` : `${k.slice(7)} (pts)`),
});
for (const [isCn, dc] of [[true, false], [true, true], [false, false], [false, true]]) {
  await t(`fitlog CSV 往返（${isCn ? '中文' : '英文'}表头、${dc ? '分号 + 小数逗号' : '逗号'}）：重量（lb 组还原）、片子单位、热身、递减挂母组、做法、馆、备注、时长、距离、速度、自建项逐项一致，再导一次 0 场新增（L-09）`, () => {
    const w0 = rtWorkout();
    const csv = D.buildWorkoutsCsv([w0], rtHelpers(isCn, dc)).text;
    const plan = D.parseImportCsv(csv);
    assert.equal(plan.source, 'fitlog');
    const custom = { id: 'ex_home_bench', name: { en: 'Home Bench', cn: '自家卧推' }, bodyPart: '', tags: [], category: 'STRENGTH', variants: [{ id: 'v_wide', name: '宽握' }] };
    const r = D.materialize(plan, { ...importOpts(plan, [custom]), includeWarmups: true });
    assert.equal(r.workouts.length, 1);
    const w = r.workouts[0];
    assert.deepEqual([w.title, w.gym, w.notes, w.date], [w0.title, w0.gym, w0.notes, new Date(2026, 10, 20, 18, 5).toISOString()]);
    assert.equal(Date.parse(w.finishedAt) - Date.parse(w.startTime), 62 * 60_000, '时长只由开练和结束时刻表达');
    assert.ok(!('duration' in w) && !('endTime' in w), '没人读的旧字段不再写');
    assert.deepEqual(w.exercises.map(e => [e.name, !!e.warm]), [['自家卧推', true], ['自家卧推', false], ['新自建深蹲', false], ['跑步机', false], ['辅助引体向上', false]]);
    assert.deepEqual(w.exercises.slice(0, 2).map(e => [e.variantId, e.variantName]), [['v_wide', '宽握'], ['v_wide', '宽握']], '做法对上自建动作已有的那个');
    assert.equal(w.exercises[2].variantName, '新做法', '没有的做法：记录自己带名字');
    const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-3, `${a} vs ${b}`);
    const [warm, work, sq, run, pull] = w.exercises;
    assert.deepEqual([warm.sets[0].weight, warm.sets[0].reps, warm.sets[0].plateUnit], [40, 10, 'kg']);
    assert.deepEqual([work.sets[0].weight, work.sets[0].reps, work.sets[0].plateUnit], [100, 5, 'kg']);
    near(work.sets[1].weight, 135 * LB);
    assert.equal(work.sets[1].plateUnit, 'lbs');
    near(work.sets[1].subSets[0].weight, 115 * LB);
    assert.deepEqual([work.sets[1].subSets[0].reps, work.sets[1].subSets[0].plateUnit], [6, 'lbs']);
    assert.equal(work.sets.length, 2, '递减档不另成一组');
    assert.deepEqual([sq.sets[0].weight, sq.sets[0].reps], [60, 8]);
    assert.deepEqual([run.sets[0].duration, run.sets[0].distance, run.sets[0].speed, run.sets[0].custom_RPE, run.sets[0].reps], [1800, 5.123, 10, 7, 0]);
    assert.deepEqual([pull.sets[0].weight, pull.sets[0].bodyweightMode], [20, 'assisted']);
    assert.deepEqual(r.metricDefs, { custom_RPE: { dir: 'none', unit: isCn ? '分' : 'pts' } });
    assert.ok(r.metricSeeds['跑步机'].includes('speed') && r.metricSeeds['跑步机'].includes('custom_RPE'), '记录项种子带上速度和自建项');
    // 再导一次：同一场（id 同）不新增
    assert.equal(D.planImportWrite(r.workouts, { workouts: r.workouts, tombstonedIds: [] }, 'fitlog', 'skip').write.length, 0);
  });
}

// 导出给公式符号开头的文字加了单引号，读回来不去掉：训练名、备注多一个引号，动作名对不上、另建一个自建动作
await t('fitlog CSV 往返：以 - = + @ 开头的训练名、馆、动作、做法、备注、记录项名原样回来；自己就以单引号开头的字不动', () => {
  const w0 = { ...rtWorkout(), title: '- 左肩不舒服', gym: '@home', notes: "=1+1", exercises: [
    { id: 'e1', name: '+负重引体', category: 'STRENGTH', variantId: 'v', variantName: '-窄握', sets: [{ id: 's', weight: 10, reps: 5, plateUnit: 'kg', 'custom_+组间': 90 }] },
    { id: 'e2', name: "'quoted", category: 'STRENGTH', sets: [{ id: 's2', weight: 10, reps: 5, plateUnit: 'kg' }] },
  ] };
  const plan = D.parseImportCsv(D.buildWorkoutsCsv([w0], rtHelpers(true, false)).text);
  const w = plan.workouts[0];
  assert.deepEqual([w.title, w.gym, w.notes], [w0.title, w0.gym, w0.notes]);
  assert.deepEqual(w.exercises.map(e => [e.srcName, e.variantName]), [['+负重引体', '-窄握'], ["'quoted", undefined]]);
  assert.deepEqual(plan.extraMetrics, [{ key: 'custom_+组间', unit: '分' }]);
});

// 「握力(左)」没单位时导回来拆成名字「握力」、单位「左」，和「握力(右)」落到同一项，后一列盖掉前一列
await t('fitlog CSV 记录项名带括号：没单位的左右两项往返仍是两项；旧文件里撞成同一项的留第一列、后一列报进 ignoredColumns', () => {
  const w0 = { ...rtWorkout(), exercises: [{ id: 'e1', name: '握力器', category: 'STRENGTH', sets: [{ id: 's', weight: 0, reps: 5, 'custom_握力(左)': 40, 'custom_握力(右)': 45 }] }] };
  const csv = D.buildWorkoutsCsv([w0], { ...rtHelpers(true, false), metricHeader: k => D.metricHeaderText(k.slice(7), '', true) }).text;
  const plan = D.parseImportCsv(csv);
  assert.deepEqual(plan.extraMetrics, [{ key: 'custom_握力(左)', unit: '' }, { key: 'custom_握力(右)', unit: '' }]);
  assert.deepEqual(plan.workouts[0].exercises[0].sets[0].extra, { 'custom_握力(左)': 40, 'custom_握力(右)': 45 });
  const old = D.parseImportCsv(csv.replace('握力(左)()', '握力(左)').replace('握力(右)()', '握力(右)'));
  assert.deepEqual(old.workouts[0].exercises[0].sets[0].extra, { custom_握力: 40 });
  assert.deepEqual(old.ignoredColumns, ['握力(右)']);
});

// 导入用精确换算、手记用 2.20462：同一个 225 lb 存成两个 kg，导入的那组差万分之几，纪录和目标判不到
await t('CSV 导入的磅数和手记存成同一个 kg', () => {
  const plan = D.parseImportCsv('Date,Workout Name,Exercise Name,Set Order,Weight,Weight Unit,Reps\n2024-03-01 18:00:00,A,Squat (Barbell),1,225,lbs,5\n');
  assert.equal(mat(plan).workouts[0].exercises[0].sets[0].weight, 225 / 2.20462);
});

// 有氧的回落值 2026-10-22 从重量 × 次数改成时长 / 距离：没配过的旧动作历史全显示成空的
await t('只按重量 × 次数记过的有氧动作补上那组记录项（中英文名算同一个）；记过时长的、配过的、力量动作、有氧默认本来就含次数的都不动；再跑一次不写', () => {
  const cardio = D.DEFAULT_EXERCISES.filter(d => d.category === 'CARDIO').slice(0, 3);
  const lift = D.DEFAULT_EXERCISES.find(d => d.category === 'STRENGTH');
  const ex = (name, set) => ({ id: name, name, category: 'CARDIO', sets: [{ id: 's', weight: 0, reps: 0, ...set }] });
  const ws = [
    { id: 'w1', exercises: [ex(cardio[0].name.cn, { weight: 20, reps: 10 }), ex(cardio[1].name.cn, { reps: 10 }), ex(cardio[2].name.cn, { reps: 10 }), ex(lift.name.cn, { weight: 60, reps: 5 })] },
    { id: 'w2', exercises: [ex(cardio[0].name.en, { reps: 12 }), ex(cardio[1].name.en, { duration: 600 })] },
    { id: 'w3', exercises: null },
  ];
  D.storage.setItem('fitlog_metric_configs', JSON.stringify({ [cardio[2].name.en]: ['duration'] }));
  assert.equal(D.pinWeightOnlyCardio(ws, ['duration', 'reps']), false);
  assert.equal(D.pinWeightOnlyCardio(ws, ['duration', 'distance']), true);
  const p = D.readPrefsFromLocalStorage();
  assert.deepEqual(p.exerciseMetricConfigs, { [cardio[2].name.en]: ['duration'], [cardio[0].name.cn]: ['weight', 'reps'] });
  assert.deepEqual(p.metricAutoKeys, [cardio[0].name.cn]);
  assert.equal(D.pinWeightOnlyCardio(ws, ['duration', 'distance']), false);
});

await t('fitlog CSV 旧版导出（固定 19 列、距离十几位小数、有氧次数写 0）照样读得进来；认不出表头的仍是 unknown-format', () => {
  const old =
    '﻿日期,开始时间,训练时长(分),训练,场地,动作,做法,部位,细分,组序,类型,重量,单位,重量(kg),次数,时长(秒),距离,距离单位,训练备注\r\n' +
    '2026-11-20,18:05,62,推,铁馆,跑步机,,,,1,正式,,,,0,1800,4.988967300000001,km,\r\n' +
    '2026-11-20,18:05,62,推,铁馆,杠铃深蹲,,,,1,正式,100,kg,100,5,,,,\r\n';
  const plan = D.parseImportCsv(old);
  const r = D.materialize(plan, importOpts(plan));
  assert.equal(r.workouts.length, 1);
  assert.deepEqual(r.workouts[0].exercises.map(e => e.name), ['跑步机', '杠铃深蹲']);
  assert.equal(r.workouts[0].exercises[0].sets[0].distance, 4.989);
  assert.throws(() => D.parseImportCsv('日期,开始时间,别的\r\n1,2,3\r\n'), e => e.code === 'unknown-format');
});

// 防 L-11（规则 15）：重叠只按同来源认，先后从 Strong、Hevy 导入同一批训练会整批重复
await t('跨来源重叠：先导 Strong 的 3 场再导 Hevy 的同 3 场（同一分钟开始、名字写法不同）→ 0 场新增、sameMinute 3；差 3 分钟的那场照常导入（已知边界）；覆盖会换掉本机那场', async () => {
  const strong = D.parseImportCsv(strongOf([1, 2, 3].map(d => srow(`2024-03-0${d} 18:00:00`, `Push ${d}`, 'Squat (Barbell)', 1, 100, 5))));
  await S.addImportedRecords(mat(strong), 'skip');
  const local = async () => ({ workouts: await S.db.getAll('workouts'), tombstonedIds: [] });
  const hevy = (min3 = '00') =>
    mat(D.parseImportCsv(hevyRows([1, 2, 3].map(d => hrow(`推 ${d}`, `0${d} Mar 2024, 18:${d === 3 ? min3 : '00'}`, 'Squat (Barbell)', 0, 'normal', 100, 5)))));
  const same = D.planImportWrite(hevy().workouts, await local(), 'hevy', 'skip');
  assert.deepEqual([same.sameMinute, same.inLocal, same.tombstoned, same.write.length], [3, 0, 0, 0]);
  const off = D.planImportWrite(hevy('03').workouts, await local(), 'hevy', 'skip');
  assert.deepEqual([off.sameMinute, off.write.length], [2, 1], '差 3 分钟算另一场，照常导入');
  const rep = D.planImportWrite(hevy().workouts, await local(), 'hevy', 'replace');
  assert.deepEqual([rep.write.length, rep.replaceIds.length], [3, 3], '选覆盖：写文件里的、本机那 3 场摘掉，不出现两份');
  await S.addImportedRecords(hevy(), 'replace');
  assert.equal((await S.db.getAll('workouts')).length, 3);
  // 本机手记的训练（不是导入的）同一分钟开始也算；本机的 startTime 优先，没有就看 date
  const hand = { ...W('hand', 1), date: new Date(2024, 2, 1, 18, 0, 30).toISOString() };
  const p = D.planImportWrite(hevy().workouts.slice(0, 1), { workouts: [hand], tombstonedIds: [] }, 'hevy', 'skip');
  assert.deepEqual([p.sameMinute, p.write.length], [1, 0]);
  // 本机自己导过的（同 id）归「还在本机」，不重复算成同一分钟
  const again = D.planImportWrite(hevy().workouts, { workouts: hevy().workouts, tombstonedIds: [] }, 'hevy', 'skip');
  assert.deepEqual([again.inLocal, again.sameMinute], [3, 0]);
});

await t('fitlog 自己的 CSV 导回本机：本机原来就有这场手记的训练（同一分钟开始）→ 不新增', () => {
  const w0 = rtWorkout();
  const r = D.materialize(D.parseImportCsv(D.buildWorkoutsCsv([w0], rtHelpers(true, false)).text), { ...importOpts(D.parseImportCsv(D.buildWorkoutsCsv([w0], rtHelpers(true, false)).text)), includeWarmups: true });
  const plan = D.planImportWrite(r.workouts, { workouts: [w0], tombstonedIds: [] }, 'fitlog', 'skip');
  assert.deepEqual([plan.sameMinute, plan.write.length], [1, 0]);
});

// 防 L-09：CSV 里的自建记录项导进来没有定义（没名字没单位），或把本机已有的单位盖掉
await t('fitlog CSV 导入写库：自建记录项的定义（名字加单位）进 appPrefs，本机已有的定义不被盖掉，记录和记录项种子都在', async () => {
  const csv = D.buildWorkoutsCsv([rtWorkout()], rtHelpers(true, false)).text;
  const plan = D.parseImportCsv(csv);
  await S.addImportedRecords(mat(plan, { includeWarmups: true }), 'skip');
  assert.deepEqual(S.readPrefsFromLocalStorage().appPrefs.metricDefs, { custom_RPE: { dir: 'none', unit: '分' } });
  assert.equal((await S.db.getAll('workouts')).length, 1);
  assert.ok(S.readPrefsFromLocalStorage().exerciseMetricConfigs['跑步机'].includes('custom_RPE'));
  await S.db.replaceStores([['workouts', []]]);
  const prefs = S.readPrefsFromLocalStorage();
  S.writePrefsToLocalStorage({ ...prefs, appPrefs: { ...prefs.appPrefs, metricDefs: { custom_RPE: { dir: 'down', unit: 'RPE' } } } });
  await S.addImportedRecords(mat(plan, { includeWarmups: true }), 'skip');
  assert.deepEqual(S.readPrefsFromLocalStorage().appPrefs.metricDefs, { custom_RPE: { dir: 'down', unit: 'RPE' } });
});

// 防 L-12：「还在本机」和「在墓碑里」混算成「以前导入过」，库里没有的场也写「保留 fitlog 里的」
await t('planImportWrite 拆两种计数：库里还在 3 场、删过 1 场 → inLocal 3、tombstoned 1；skip 都不写，replace 全写', () => {
  const ws4 = mat(D.parseImportCsv(strongOf([1, 2, 3, 4].map(d => srow(`2024-03-0${d} 18:00:00`, `T${d}`, 'Squat (Barbell)', 1, 100, 5))))).workouts;
  const local = { workouts: ws4.slice(0, 3), tombstonedIds: [ws4[3].id] };
  const skip = D.planImportWrite(ws4, local, 'strong', 'skip');
  assert.deepEqual([skip.inLocal, skip.tombstoned, skip.write.length], [3, 1, 0]);
  const rep = D.planImportWrite(ws4, local, 'strong', 'replace');
  assert.deepEqual([rep.inLocal, rep.tombstoned, rep.write.length], [3, 1, 4]);
  // 既在库里又挂着墓碑（撤销删除救回来的）算还在的
  assert.deepEqual(((r) => [r.inLocal, r.tombstoned])(D.planImportWrite(ws4.slice(0, 1), { workouts: ws4.slice(0, 1), tombstonedIds: [ws4[0].id] }, 'strong', 'skip')), [1, 0]);
});

// 防 C69：确认页和写入口径不一致 —— 只有热身组的动作也新建成空动作；一场都没有还照样整库改写
await t('CSV 导入 C69：只有热身组的动作不建定义、不种记录项，预览不列；一场都没有时 write 为空', () => {
  const only = D.parseImportCsv(strongOf([srow('2024-03-01 18:00:00', 'A', 'Warm Only Lift', 'W', 20, 10)]));
  const r0 = mat(only);
  assert.equal(r0.workouts.length, 0);
  assert.deepEqual(r0.newDefs, []);
  assert.deepEqual(D.planImportWrite(r0.workouts, { workouts: [], tombstonedIds: [] }, 'strong', 'skip').write, []);
  const two = D.parseImportCsv(
    strongOf([srow('2024-03-01 18:00:00', 'A', 'Squat (Barbell)', 1, 100, 5), srow('2024-03-01 18:00:00', 'A', 'Warm Two', 'W', 20, 10), srow('2024-03-02 18:00:00', 'B', 'Warm Only Lift', 'W', 20, 10)]),
  );
  const r = mat(two);
  assert.equal(r.workouts.length, 1);
  assert.deepEqual(r.newDefs.map(d => d.name.en), []);
  assert.ok(!('Warm Two' in r.metricSeeds) && !('Warm Only Lift' in r.metricSeeds));
  const look = D.importLookup([], {});
  assert.deepEqual(D.previewMatches(two, look.defs, look.findByName, false).map(e => e.srcName), ['Squat (Barbell)']);
  assert.equal(D.previewMatches(two, look.defs, look.findByName, true).length, 3);
});

// 防：勾了「热身组也导入」的热身组和正式组写进同一张卡，热身的重量进了纪录 / 最佳 / 容量（2026-12-03 用户定：导成热身卡）
await t('CSV 导入热身：勾选后热身组落在热身卡上、排在这一场最前、不进纪录；只有热身组的动作只有一张热身卡；不勾不导；重导 id 不变', () => {
  const T = '2024-03-01 18:00:00';
  const S1 = '18 Oct 2025, 08:47';
  const files = {
    strong: strongOf([
      srow(T, 'A', 'Squat (Barbell)', 1, 100, 5),
      srow(T, 'A', 'Bench Press (Barbell)', 'W', 40, 10),
      srow(T, 'A', 'Bench Press (Barbell)', 1, 80, 5),
      srow(T, 'A', 'Bench Press (Barbell)', 'W', 50, 5),
      srow(T, 'A', 'Bench Press (Barbell)', 2, 85, 5),
      srow(T, 'A', 'Warm Only Lift', 'W', 20, 10),
    ]),
    hevy: hevyRows([
      hrow('A', S1, 'Squat (Barbell)', '', 'normal', 100, 5),
      hrow('A', S1, 'Bench Press (Barbell)', '', 'warmup', 40, 10),
      hrow('A', S1, 'Bench Press (Barbell)', '', 'normal', 80, 5),
      hrow('A', S1, 'Bench Press (Barbell)', '', 'warmup', 50, 5),
      hrow('A', S1, 'Bench Press (Barbell)', '', 'normal', 85, 5),
      hrow('A', S1, 'Warm Only Lift', '', 'warmup', 20, 10),
    ]),
  };
  const shape = exs => exs.map(e => `${e.name}${e.warm ? '*' : ''}:${e.sets.map(s => s.weight).join('/')}`);
  for (const [src, csv] of Object.entries(files)) {
    const plan = D.parseImportCsv(csv);
    const opts = { includeWarmups: true, unitByExercise: Object.fromEntries(plan.exercises.map(e => [e.srcName, 'kg'])) };
    const r = mat(plan, opts);
    const exs = r.workouts[0].exercises;
    assert.deepEqual(shape(exs), ['杠铃平板卧推*:40/50', 'Warm Only Lift*:20', '深蹲:100', '杠铃平板卧推:80/85'], src);
    assert.equal(r.sets, 6, src);
    assert.ok(exs.every(e => (e.warm ? e.warm === true : !('warm' in e))), src);
    assert.deepEqual(exs.map(e => D.prSetsOf(e, undefined, false).length), [0, 0, 1, 2], src);
    assert.deepEqual(r.newDefs.map(d => d.name.en), ['Warm Only Lift'], src);
    // 卡 id、组 id 各不相同，同一份文件再导一次一模一样
    const ids = x => x.workouts.flatMap(w => w.exercises.flatMap(e => [e.id, ...e.sets.map(s => s.id)]));
    assert.equal(new Set(ids(r)).size, 4 + 6, src);
    assert.ok(ids(r).every(id => id.startsWith(`imp_${src}_`)), src);
    assert.deepEqual(ids(mat(D.parseImportCsv(csv), opts)), ids(r), src);
    // 不勾：热身组不导，正式卡的 id 和勾了的时候是同一个
    const off = mat(plan, { unitByExercise: opts.unitByExercise }).workouts[0].exercises;
    assert.deepEqual(shape(off), ['深蹲:100', '杠铃平板卧推:80/85'], src);
    assert.deepEqual(off.map(e => e.id), exs.filter(e => !e.warm).map(e => e.id), src);
  }
  // 超级组里一个成员带热身组：热身卡不进动作组合（不然整组跟着第一个成员进热身区），正式卡照旧成组
  const ss = mat(
    D.parseImportCsv(
      hevyRows([hrow('A', S1, 'Bench Press (Barbell)', 0, 'warmup', 40, 10), hrow('A', S1, 'Bench Press (Barbell)', 0, 'normal', 80, 5), hrow('A', S1, 'Incline Bench Press (Dumbbell)', 0, 'normal', 20, 10)]),
    ),
    { includeWarmups: true },
  ).workouts[0];
  assert.deepEqual(ss.exercises.map(e => [!!e.warm, e.altGroup ?? null]), [[true, null], [false, `${ss.id}_ss0`], [false, `${ss.id}_ss0`]]);
});

// 防 csv#5：有 Weight Unit 列也当没写单位去问；kg / lb 混着的动作按原值比「最重」，135 lb 压过 100 kg
await t('CSV 导入单位：Weight Unit 列全是 lbs 时整份按 lb；kg / lb 混着时按 kg 比最重、带上它的单位', () => {
  const H = 'Date,Workout Name,Duration,Exercise Name,Set Order,Weight,Weight Unit,Reps';
  const lbs = D.parseImportCsv(`${H}\n2024-03-01 18:00:00,A,1h,Squat (Barbell),1,225,lbs,5\n2024-03-01 18:00:00,A,1h,Squat (Barbell),2,0,,5\n`);
  assert.equal(lbs.fileUnit, 'lbs');
  const mixed = D.parseImportCsv(`${H}\n2024-03-01 18:00:00,A,1h,Squat (Barbell),1,100,kg,5\n2024-03-02 18:00:00,B,1h,Squat (Barbell),1,135,lbs,5\n`);
  assert.equal(mixed.fileUnit, null);
  const s = mixed.exercises[0];
  assert.deepEqual([s.maxWeight, s.maxUnit], [100, 'kg']);
});

// 防 csv#8：Distance (meters) 不认、距离丢掉；Distance (miles) 被当成米；认不出的单位悄悄按米导
await t('CSV 导入距离：表头 (meters) / (miles) 按单位换算，认不出的单位整列不导、列进 ignoredColumns', () => {
  const run = (h, v) => D.parseImportCsv(`Date,Workout Name,Exercise Name,Set Order,${h},Seconds\n2024-03-01 18:00:00,A,Running,1,${v},1800\n`);
  const m = run('Distance (meters)', 5000);
  const set = mat(m).workouts[0].exercises[0].sets[0];
  assert.equal(set.distance, 5);
  assert.ok(Math.abs(run('Distance (miles)', 3.1).workouts[0].exercises[0].sets[0].distanceKm - 4.989) < 0.001);
  const yd = run('Distance (yd)', 100);
  assert.equal(yd.workouts[0].exercises[0].sets[0].distanceKm, null);
  assert.deepEqual(yd.ignoredColumns, ['Distance (yd)']);
});

// 防 gap-4#6：Hevy 的 superset_id 不读，超级组导进来拆成单个动作；各场的 superset_id 0 串成同一组
await t('CSV 导入超级组：Hevy 同一 superset_id 的动作成动作组合、挨着放，组 id 每场不同；只剩一个成员的、同名一块组一块单做的不成组', () => {
  const S1 = '18 Oct 2025, 08:47';
  const S2 = '20 Oct 2025, 08:47';
  const plan = D.parseImportCsv(
    hevyRows([
      hrow('A', S1, 'Bench Press (Barbell)', 0, 'normal', 60, 8),
      hrow('A', S1, 'Lat Pulldown (Cable)', '', 'normal', 40, 10),
      hrow('A', S1, 'Incline Bench Press (Dumbbell)', 0, 'normal', 20, 10),
      hrow('A', S1, 'Bench Press (Barbell)', 0, 'normal', 60, 8),
      hrow('A', S1, 'Incline Bench Press (Dumbbell)', 0, 'normal', 20, 10),
      hrow('B', S2, 'Bench Press (Barbell)', 0, 'normal', 60, 8),
      hrow('B', S2, 'Incline Bench Press (Dumbbell)', 0, 'normal', 20, 10),
    ]),
  );
  const [a, b] = mat(plan).workouts;
  assert.deepEqual(a.exercises.map(e => e.altGroup ?? null), [`${a.id}_ss0`, `${a.id}_ss0`, null]);
  assert.notEqual(b.exercises[0].altGroup, a.exercises[0].altGroup);
  assert.equal(b.exercises[0].altGroup, b.exercises[1].altGroup);
  // 一个成员只有热身组、被跳过：剩下的那个不成组
  const warm = D.parseImportCsv(hevyRows([hrow('A', S1, 'Bench Press (Barbell)', 0, 'normal', 60, 8), hrow('A', S1, 'Incline Bench Press (Dumbbell)', 0, 'warmup', 20, 10)]));
  assert.equal(mat(warm).workouts[0].exercises[0].altGroup, undefined);
  // 同名动作一块在超级组里、一块单做：不成组
  const mixed = D.parseImportCsv(
    hevyRows([hrow('A', S1, 'Bench Press (Barbell)', 0, 'normal', 60, 8), hrow('A', S1, 'Incline Bench Press (Dumbbell)', 0, 'normal', 20, 10), hrow('A', S1, 'Bench Press (Barbell)', '', 'normal', 60, 8)]),
  );
  assert.deepEqual(mat(mixed).workouts[0].exercises.map(e => e.altGroup), [undefined, undefined]);
});

// 防 C70：文字格以 = + - @ 开头时被表格软件当公式算；德语区域的 Excel 不按逗号分列、把 22.5 读成日期 / 文本
await t('CSV 导出：公式符号开头的文字加单引号、数值不加；系统区域用逗号当小数点时按分号分隔、小数写逗号', () => {
  const w = { ...seedWorkout('seed_f', 2, '=1+1', '杠铃深蹲', [[22.5, 5]]), gym: '@home', notes: '- 左肩不舒服; 下次轻点' };
  w.exercises.push({ id: 'seed_f_2', name: '辅助引体向上', sets: [{ id: 'a1', weight: 20, reps: 8, bodyweightMode: 'assisted' }] });
  const h = { isCn: true, resolveName: x => x, variantOf: () => '+宽握', bodyPartOf: () => '', regionsOf: () => '', fallbackUnit: 'kg' };
  const lines = D.buildWorkoutsCsv([w], { ...h, decimalComma: false }).text.replace(/^﻿/, '').trim().split('\r\n');
  const row = lines[1].split(',');
  assert.deepEqual([row[3], row[4], row[6]], ["'=1+1", "'@home", "'+宽握"]);
  assert.ok(lines[1].endsWith(`"'- 左肩不舒服; 下次轻点"`) || lines[1].endsWith(`'- 左肩不舒服; 下次轻点`));
  const assisted = lines[2].split(',');
  assert.deepEqual([assisted[11], assisted[13]], ['-20', '-20']);
  const de = D.buildWorkoutsCsv([w], { ...h, decimalComma: true }).text.replace(/^﻿/, '').trim().split('\r\n');
  assert.equal(de[0].split(';').length, 19);
  const deRow = de[1].split(';');
  assert.deepEqual([deRow[11], deRow[13]], ['22,5', '22,5']);
  assert.ok(de[1].endsWith(`"'- 左肩不舒服; 下次轻点"`));
});

const signedDef = def => D.signedLoadIn(def, null, D.effectiveResistance(def.equipment ?? '', def.resistance, []));

// 防 L-01：辅助量当成负重导入，辅助 40 那天（最弱）成了纪录
await t('导入：Assisted 动作的重量按辅助记，新建的动作带正负，最好的是辅助最少那天', () => {
  const head = `"title","start_time","end_time","description","exercise_title","superset_id","exercise_notes","set_index","set_type","weight_kg","reps","distance_km","duration_seconds","rpe"\n`;
  const row = (day, name, i, type, w) => `"D${day}","${day} Oct 2025, 08:47","${day} Oct 2025, 09:50","","${name}","","",${i},"${type}",${w},8,,,`;
  const csv = head + [row(18, 'Pull Up (Assisted)', 0, 'normal', 40), row(18, 'Pull Up (Assisted)', 1, 'dropset', 45), row(25, 'Pull Up (Assisted)', 0, 'normal', 20), row(25, 'Assisted Dip (Machine)', 0, 'normal', 30)].join('\n') + '\n';
  const plan = D.parseImportCsv(csv);
  const r = D.materialize(plan, importOpts(plan));
  const [a, b, c] = recs(r);
  assert.deepEqual([a.sets[0].bodyweightMode, a.sets[0].subSets[0].bodyweightMode, b.sets[0].bodyweightMode, c.sets[0].bodyweightMode], ['assisted', 'assisted', 'assisted', 'assisted']);
  assert.deepEqual(r.newDefs.map(signedDef), [true, true]);
  // 确认页这一行要标「辅助」、数照正数写：名字写着 Assisted，或这一项的重量全是负的
  assert.deepEqual(D.previewMatches(plan, [], () => undefined, false).map(e => [e.assisted, e.maxWeight]), [[true, 45], [true, 30]]);
  const neg = D.parseImportCsv(head + [row(18, 'Pull Up', 0, 'normal', -25), row(18, 'Pull Up', 1, 'normal', -10), row(18, 'Dip', 0, 'normal', -10), row(18, 'Dip', 1, 'normal', 5)].join('\n') + '\n');
  assert.deepEqual(D.previewMatches(neg, [], () => undefined, false).map(e => [e.srcName, e.assisted, e.maxWeight]), [['Pull Up', true, 25], ['Dip', false, 5]]);
  assert.equal(Math.max(...[a, b].flatMap(e => e.sets.map(s => D.signedKg(s, e)))), -20);
  // 已有的带正负动作同样按辅助写
  const own = [{ id: '1700000000009', name: { en: 'Pull Up (Assisted)', cn: 'Pull Up (Assisted)' }, bodyPart: 'subBack', equipment: 'tagBodyweight', category: 'STRENGTH' }];
  const again = D.materialize(plan, importOpts(plan, own));
  assert.equal(recs(again)[0].sets[0].bodyweightMode, 'assisted');
  assert.deepEqual(again.newDefs.map(d => d.name.en), ['Assisted Dip (Machine)']);
});

// 防 L-04：两台器械 / 两种握法并进一个内置动作，底稿和纪录混在一起，事后拆不开
await t('导入：俯卧 / 坐姿腿弯举、直杆 / 绳索下压不并成一个动作', () => {
  const r = importAs(['Lying Leg Curl (Machine)', 'Seated Leg Curl (Machine)', 'Triceps Pushdown (Cable - Straight Bar)', 'Triceps Rope Pushdown']);
  assert.deepEqual(recs(r).map(e => e.name), ['腿弯举', 'Seated Leg Curl (Machine)', '肱三头肌下压', 'Triceps Rope Pushdown']);
});

// 防 L-05：GBK 的中文名成了乱码还一声不吭；UTF-16 被说成「认不出这个文件」
await t('导入：文件不是 UTF-8 要说出来 —— GBK 打标记、UTF-16 直接报编码错误；带 BOM 的 UTF-8 照常', () => {
  const head = 'Date,Workout Name,Duration,Exercise Name,Set Order,Weight,Reps,Distance,Seconds,Notes,Workout Notes,RPE\n';
  const line = name => Buffer.concat([Buffer.from('2025-10-18 08:47:00,Day,1h,'), name, Buffer.from(',1,60,8,0,0,,,\n')]);
  const parse = bytes => D.parseImportCsv(D.decodeImportCsv(new Uint8Array(bytes)));
  const gbk = Buffer.concat([Buffer.from(head), line(Buffer.from([0xce, 0xd4, 0xcd, 0xc6]))]);
  assert.equal(parse(gbk).badEncoding, true);
  const utf8 = Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from(head), line(Buffer.from('卧推'))]);
  assert.equal(parse(utf8).badEncoding, false);
  assert.equal(parse(utf8).exercises[0].srcName, '卧推');
  for (const bom of [[0xff, 0xfe], [0xfe, 0xff]]) assert.throws(() => D.decodeImportCsv(new Uint8Array([...bom, 0x44, 0x00])), e => e.code === 'encoding');
});

// 防 L-08：超上限的母组被跳过，它的递减挂到前一组下面
await t('导入：母组没导进来时它的递减一起跳过、计进超上限组数；勾上超上限后一起回来', () => {
  const head = 'Date,Workout Name,Duration,Exercise Name,Set Order,Weight,Reps,Distance,Seconds,Notes,Workout Notes,RPE\n';
  const csv = rows => head + rows.map(([order, w]) => `2025-10-18 08:47:00,Day,1h,Squat (Barbell),${order},${w},5,0,0,,,`).join('\n') + '\n';
  const run = (rows, over) => {
    const plan = D.parseImportCsv(csv(rows));
    return D.materialize(plan, { ...importOpts(plan), unitByExercise: { 'Squat (Barbell)': 'kg' }, overCap: over });
  };
  const shape = r => recs(r).flatMap(e => e.sets.map(s => [s.weight, (s.subSets ?? []).map(x => x.weight)]));
  const heavy = [['1', 100], ['2', 1000], ['D', 80]];
  const skip = run(heavy, 'skip');
  assert.deepEqual(shape(skip), [[100, []]]);
  assert.equal(skip.overCapSets, 2);
  const keep = run(heavy, 'keep');
  assert.deepEqual(shape(keep), [[100, []], [1000, [80]]]);
  assert.equal(keep.overCapSets, 2);
  // 热身组没导：跟着它的递减也不挂到正式组上
  assert.deepEqual(shape(run([['1', 100], ['W', 40], ['D', 20]], 'skip')), [[100, []]]);
});
