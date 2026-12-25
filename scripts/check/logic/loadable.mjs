/** 档位与片子（src/utils/loadable.ts）：就近取整、存的几台、自定义片、最轻一格、换片子单位 */
import assert from 'node:assert/strict';
import { t } from '../harness.mjs';
import { W } from '../workbench/_env.mjs';

t('loadable：就近取整、等距取轻、不规则片、空杠下限、跨 0、哑铃下限', () => {
  const L = W.L;
  const kg = { unit: 'kg', plates: [25, 20, 15, 10, 5, 2.5, 1.25], bar: 20, inc: 5 };
  // 等距取轻
  assert.equal(L.nearest('plates', 21.25, kg), 20);
  assert.equal(L.nearest('plates', 21.3, kg), 22.5);
  assert.equal(L.nearest('pin', 12.5, kg), 10);
  assert.equal(L.snap('pin', 12.5, kg), 10);
  assert.equal(L.snap('plates', 22.5, kg), 22.5, 'loadable stays');
  assert.equal(L.snap('plain', 12.34, kg), 12.34);
  // 不规则片 [25, 20]：60 往上一下是 70（不是跳到 100）；65 等距取轻 60
  const odd = { ...kg, plates: [25, 20] };
  assert.equal(L.stepTo('plates', 60, 1, 1, odd), 70);
  assert.equal(L.stepTo('plates', 70, -1, 1, odd), 60);
  assert.equal(L.nearest('plates', 65, odd), 60);
  assert.equal(L.isLoadable('plates', 80, odd), false);
  // 杠铃到空杠为止
  assert.equal(L.nearest('plates', 10, kg), 20);
  assert.equal(L.stepTo('plates', 20, -1, 1, kg), 20);
  assert.equal(L.stepTo('plates', 20, 1, 1, kg), 22.5, 'one step = smallest pair');
  // 不在格子上：第一下先落到那个方向最近能挂的
  assert.equal(L.stepTo('plates', 61, 1, 1, kg), 62.5);
  assert.equal(L.stepTo('plates', 61, -1, 1, kg), 60);
  // 带正负：辅助按一档、负重按最小片；跨过 0 不出 -0
  assert.ok(Object.is(L.stepTo('signed', -5, 1, 1, kg), 0));
  assert.equal(L.stepTo('signed', 0, 1, 1, kg), 1.25);
  assert.equal(L.stepTo('signed', 0, -1, 1, kg), -5);
  assert.equal(L.nearest('signed', -7.4, kg), -5);
  // 哑铃：最轻那一对就是下限
  const db = { ...kg, inc: 2.5 };
  assert.equal(L.nearest('pair', 1, db), 2.5);
  assert.equal(L.stepTo('pair', 2.5, -1, 1, db), 2.5);
  assert.equal(L.stepTo('pair', 2.5, 1, 1, db), 5);
});

t('存的几台：选中的台 → 以前按动作单独设的 → 馆默认；选的台删了＝没选；只有自带器材的画法能存', () => {
  const L = W.L;
  const lb = { id: 'a', v: 5, u: 'lbs', s: 12.5 };
  const kg = { id: 'b', v: 2.5, u: 'kg', s: 5 };
  const own = { v: 10, u: 'lbs' };
  assert.equal(L.machineSpecOf([lb, kg], 'b', own), kg, 'picked rig beats the per-exercise override');
  assert.equal(L.machineSpecOf([lb, kg], '', own), own, 'no pick → the old per-exercise override');
  assert.equal(L.machineSpecOf([lb], 'b', own), own, 'picked rig was deleted → as if not picked');
  assert.equal(L.machineSpecOf([lb], 'b', undefined), undefined, 'nothing → gym default');
  assert.equal(L.machineSpecOf(undefined, 'b', undefined), undefined);
  assert.equal(L.rigListKey('A', { kind: 'pin', equipment: 'tagCable' }), 'A|~stack', 'stack formats are one list per gym');
  assert.equal(L.rigListKey('A', { kind: 'pair' }), 'A|~pair', 'no equipment → by kind');
  assert.equal(L.rigListKey('A', { kind: 'loaded', equipment: 'tagMachine' }), null, 'plate-loaded uses the gym plates');
  assert.equal(L.rigListKey('A', { kind: 'signed', equipment: 'x' }), null);
  assert.equal(L.rigListKey(undefined, { kind: 'pin', equipment: 'tagCable' }), null, 'no gym, nowhere to remember');
  assert.ok(L.sameSpec({ v: 5, u: 'kg' }, { v: 5, u: 'kg', s: 0 }));
  assert.ok(!L.sameSpec({ v: 5, u: 'kg', s: 5 }, { v: 5, u: 'kg' }));
  assert.ok(!L.sameSpec({ v: 5, u: 'kg' }, { v: 5, u: 'lbs' }));
  const prof = { plateUnit: 'lbs', plates: [45], cable: { v: 5, u: 'lbs', s: 12.5 }, machine: { v: 10, u: 'lbs' }, dumbbell: { v: 5, u: 'lbs' } };
  assert.deepEqual(L.gymSpecOf(prof, 'pin', 'cable'), { v: 5, u: 'lbs', s: 12.5 });
  assert.deepEqual(L.gymSpecOf(prof, 'pin', 'machine'), { v: 10, u: 'lbs' });
  // 每格不再限于档位表：15 kg 一格照样落在格子上
  assert.deepEqual(L.bracket('pin', 40, { unit: 'kg', plates: [], bar: 0, inc: 15, start: 5 }), { lo: 35, hi: 50 });
});

t('自定义片（按馆的单位存）：20.4 kg 的 45 lb 片、0.5 kg 微调片都按原值参与取整和配片', () => {
  const L = W.L;
  // kg 馆里只有一对 45 lb 片（存 20.4）+ 标准小片：20 杠 + 2×20.4 = 60.8 能挂，不能被当成 20.5 算成 61
  const ctx = { unit: 'kg', plates: [20.4, 5, 2.5, 1.25], bar: 20, inc: 5 };
  assert.ok(L.isLoadable('plates', 60.8, ctx));
  assert.ok(!L.isLoadable('plates', 61, ctx));
  assert.deepEqual(L.sidePlates(20.4, ctx.plates, 'kg'), [20.4]);
  assert.equal(L.snap('plates', 61, ctx), 60.8);
  // 馆里没有 1.25、自带 0.5 kg 微调片：一次加 1 kg（每边 0.5），不是一对 2.5 的 5 kg
  const micro = { unit: 'kg', plates: [20, 10, 5, 2.5, 0.5], bar: 20, inc: 5 };
  assert.equal(L.stepTo('plates', 60, 1, 1, micro), 61);
  // lb 馆的 51 lb 八角片：挂片式器械只算片子，两片 = 102
  assert.ok(L.isLoadable('loaded', 102, { unit: 'lbs', plates: [51, 45, 25], bar: 45, inc: 10 }));
});

t('配重片：最轻一格钉住后改每格，起点不跟着变', () => {
  const L = W.L;
  // 没设最轻一格：下限就是一档（5 → 5、10、15…）
  assert.deepEqual(L.bracket('pin', 7, { unit: 'kg', plates: [], bar: 0, inc: 5 }), { lo: 5, hi: 10 });
  // 每格从 5 改成 2.5、最轻一格按显示的 5 存下（ExerciseCard.setStack 存 s=5）：5、7.5、10…
  assert.deepEqual(L.bracket('pin', 6, { unit: 'kg', plates: [], bar: 0, inc: 2.5, start: 5 }), { lo: 5, hi: 7.5 });
  assert.deepEqual(L.bracket('pin', 3, { unit: 'kg', plates: [], bar: 0, inc: 2.5, start: 5 }), { lo: 5, hi: 5 });
});

t('固定杠铃：杠铃上能选，一根一个总重、按馆的一档走，没有杆重和配片', () => {
  const { A, L } = W;
  assert.deepEqual(A.resistanceChoices('tagBarbell'), ['plates', 'fixedBar']);
  assert.equal(A.effectiveResistance('tagBarbell', undefined, []), 'plates');
  assert.equal(A.effectiveResistance('tagBarbell', 'fixedBar', []), 'fixedBar');
  assert.equal(A.effectiveResistance('tagBarbell', 'stack', []), 'plates'); // 杠铃选不了配重片
  assert.equal(A.effectiveResistance('tagDumbbell', 'fixedBar', []), 'dumbbell'); // 哑铃锁定
  assert.deepEqual(L.gymSpecOf(L.defaultProfile('kg'), 'fixed', 'machine'), { v: 2.5, u: 'kg' });
  assert.deepEqual(L.gymSpecOf(L.defaultProfile('lbs'), 'fixed', 'machine'), { v: 5, u: 'lbs' });
  const ctx = { unit: 'kg', plates: [20, 2.5], bar: 20, inc: 2.5 };
  assert.equal(L.snap('fixed', 31, ctx), 30); // 不算杆重、不按片子凑
  assert.equal(L.stepTo('fixed', 30, 1, 1, ctx), 32.5);
  assert.equal(L.stepTo('fixed', 2.5, -1, 1, ctx), 2.5); // 最轻一根就是一档
  assert.equal(L.stepOf('fixed', 30, ctx), 2.5);
});

t('默认片：kg 2.5–20、lb 2.5–45，kg 杠铃一下 5 kg', () => {
  const L = W.L;
  assert.deepEqual(L.defaultProfile('kg').plates, [20, 15, 10, 5, 2.5]);
  assert.deepEqual(L.defaultProfile('lbs').plates, [45, 35, 25, 10, 5, 2.5]);
  assert.equal(L.stepOf('plates', 60, { unit: 'kg', plates: L.platesIn(undefined, 'kg'), bar: 20, inc: 5 }), 5);
});

/** 去掉换单位前那份（IncSpec.was）和显式的 undefined：换算出来的值照旧比，记没记 was 由专门的用例管 */
const noWas = x => Object.fromEntries(Object.entries(x).filter(([k, v]) => k !== 'was' && v !== undefined));

t('loadable.withPlateUnit：切馆的片子单位，跟着旧片子单位走的各档一起换，单独设成别的单位的保留', () => {
  const L = W.L;
  // 新馆按显示单位 kg 起的档案，切成磅片：五档都没动过 → 就是一份 lb 的默认档案（壶铃 4 kg → 5 lb，不是表里最近的 10 lb）
  const lb = L.withPlateUnit(L.defaultProfile('kg'), 'lbs');
  assert.deepEqual(lb, L.defaultProfile('lbs'));
  // 改过的档按实重取档位表里最近的：哑铃 2 kg ≈ 4.4 lb → 5；已经单独设成 lb 的龙门架原样保留；
  // kg 的机器一档带起始点 → 单位、一档和起始一起换
  const mixed = { ...L.defaultProfile('kg'), dumbbell: { v: 2, u: 'kg' }, cable: { v: 10, u: 'lbs', s: 12.5 }, machine: { v: 5, u: 'kg', s: 10 } };
  const m = L.withPlateUnit(mixed, 'lbs');
  assert.deepEqual(noWas(m.dumbbell), { v: 5, u: 'lbs' });
  assert.deepEqual(m.cable, { v: 10, u: 'lbs', s: 12.5 }, '单独设过的保留');
  assert.equal(m.machine.u, 'lbs');
  assert.equal(m.machine.v, 10);
  assert.equal(m.machine.s, Math.round(10 * 2.20462 * 20) / 20, '起始按实重换算');
  // 换回 kg：刚才跟着换成 lb 的又跟着回来，原本就是 lb 的龙门架照旧不动（它在 lb 馆里是「跟着走」的，所以也换）
  const back = L.withPlateUnit(m, 'kg');
  assert.equal(back.cable.u, 'kg');
  assert.equal(back.machine.u, 'kg');
  // 同单位切同单位：原样
  assert.deepEqual(L.withPlateUnit(mixed, 'kg'), mixed);
});

// 防 C48：切片子单位只做单向换算（吸到最近的档位），来回切一次各档就回不到原值
t('loadable.withPlateUnit：磅片馆切成公斤片再切回来，改过的各档原样还原，片子表照旧重置成标准片（上架审查 C48）', () => {
  const L = W.L;
  const p = { ...L.defaultProfile('lbs'), plates: [45, 25, 10, 5, 2.5, 1.25], cable: { v: 5, u: 'lbs', s: 12.5 }, machine: { v: 15, u: 'lbs' }, dumbbell: { v: 2.5, u: 'lbs' } };
  const back = L.withPlateUnit(L.withPlateUnit(p, 'kg'), 'lbs');
  for (const k of ['cable', 'machine', 'dumbbell', 'kettlebell', 'fixedBar']) assert.deepEqual(noWas(back[k]), p[k], k);
  // 还原出来的不再挂着 was；片子表按「换馆重量」D 重置，自定义的 1.25 不回来
  assert.equal(back.cable.was, undefined);
  assert.deepEqual(back.plates, W.P.DEFAULT_PLATES.lbs);
});

// 防 C47：stepTo 探 0.001，比格子经 r2 带来的偏差（≤ 0.005）还小，下一格被认回同一格、± 卡住不动
t('loadable.stepTo：换算过来的短杠、手打三位小数的每格，± 一格一格走，不卡住（上架审查 C47）', () => {
  const L = W.L;
  const kgPlates = L.platesIn(L.defaultProfile('kg'), 'kg');
  const lbPlates = L.platesIn(L.defaultProfile('lbs'), 'lbs');
  const stuckAt = (bars, c0) => {
    const stuck = [];
    for (const [w, bar] of bars) {
      const c = { ...c0, bar };
      const g = L.stepTo('plates', L.stepTo('plates', bar, 1, 1, c), 1, 1, c);
      if (L.stepTo('plates', g, -1, 1, c) >= g) stuck.push(`${w}−`);
      if (L.stepTo('plates', g, 1, 1, c) <= g) stuck.push(`${w}+`);
    }
    return stuck;
  };
  // 公斤短杠在磅片馆：1–30 kg 每 0.5 一根（原来 23 根卡「−」、23 根卡「＋」）；ctx.bar 就是 barWeight 换算出来的值
  const kgBars = Array.from({ length: 59 }, (_, i) => 1 + i * 0.5).map(w => [w, W.P.barWeight({ kind: 'short', weight: w, unit: 'kg' }, 'lbs')]);
  assert.equal(kgBars[18][1], 10 / 0.45359237, '短杠按实重换算、不取整（这正是偏差的来源）');
  assert.deepEqual(stuckAt(kgBars, { unit: 'lbs', plates: lbPlates, inc: 10 }), []);
  // 反方向：10–60 lb 的磅短杠在公斤片馆
  const lbBars = Array.from({ length: 51 }, (_, i) => 10 + i).map(w => [w, W.P.barWeight({ kind: 'short', weight: w, unit: 'lbs' }, 'kg')]);
  assert.deepEqual(stuckAt(lbBars, { unit: 'kg', plates: kgPlates, inc: 5 }), []);
  // 插销手打每格 2.333：往上一格一格走，再原路走回来（原来卡在 7）
  const c = { unit: 'kg', plates: kgPlates, bar: 20, inc: 2.333, start: 0 };
  let x = L.stepTo('pin', 2.333, 1, 1, c);
  const seen = [x];
  for (let i = 0; i < 4; i++) seen.push((x = L.stepTo('pin', x, 1, 1, c)));
  for (let i = 0; i < 4; i++) seen.push((x = L.stepTo('pin', x, -1, 1, c)));
  assert.deepEqual(seen, [4.67, 7, 9.33, 11.67, 14, 11.67, 9.33, 7, 4.67]);
});
