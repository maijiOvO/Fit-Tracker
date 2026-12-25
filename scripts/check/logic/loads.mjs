/** 装载与取整：按馆的片子和格子取整、写回一组、± 一档、上限、换台、加片、带不带正负 */
import assert from 'node:assert/strict';
import { t } from '../harness.mjs';
import { L } from './_env.mjs';
import { K, LB, ex1, goalLift, goalOf, lbCtx, lbsOf, pinInfo, viewOf } from './_fixtures.mjs';

const dropSet = (main, drop) => ({ id: 's', weight: main * LB, reps: 9, ghost: true, subSets: [{ weight: drop * LB, reps: 6 }] });

const kgCtx = { unit: 'kg', plates: [20, 10, 5, 2.5], bar: 20, inc: 5, start: 0 };
// 防：换到不带正负的做法时先取整后收号，「辅助 30」吸成 0
t('换做法：剩下的「辅助 30」底稿换到不带正负的器材按看到的 30 记（递减档一起），改回来还认得号', () => {
  const row = { id: 's', weight: 30, reps: 8, ghost: true, bodyweightMode: 'assisted', subSets: [{ id: 'd', weight: 35, reps: 5, bodyweightMode: 'assisted' }] };
  const [s] = L.snapForNewVariant([row], ex1, L.makeRounder(pinInfo, 'kg', kgCtx, false));
  assert.deepEqual([s.weight, s.bodyweightMode, s.signWas, s.checkWeight], [30, undefined, 'assisted', true]);
  assert.deepEqual([s.subSets[0].weight, s.subSets[0].bodyweightMode], [35, undefined]);
});

// 防：旧版计划只存正数的目标重量，参考值丢了辅助的号，换馆 / 改回计划就变成负重
t('旧计划的目标重量：带正负的卡按上次最近一组有重量的号写，换馆、改回计划都不翻号；不带的卡不写号', () => {
  const sr = L.makeRounder({ kind: 'signed', stack: 'machine', libKind: 'signed', defId: 'pullup' }, 'kg', kgCtx, true);
  const rows = [{ id: 'a', weight: 35, reps: 8, bodyweightMode: 'assisted' }, { id: 'b', weight: 0, reps: 8, bodyweightMode: 'normal' }];
  const row = { id: 'p', reps: 8, ghost: true, ...L.PB.planWeight(30, { ...ex1, sets: rows }, sr) };
  assert.deepEqual([row.weight, row.bodyweightMode, row.prefillRef.kg, row.prefillRef.plan], [30, 'assisted', -30, true]);
  assert.equal(L.SW.restoreKgOf(row, -1, 'kg', sr.snapKg), undefined, '一格没动不出「改回计划」');
  assert.equal(L.reRoundPending([row], ex1, sr, 'B')[0].bodyweightMode, 'assisted');
  assert.equal(L.PB.planWeight(30, ex1, sr).bodyweightMode, 'weighted', '没练过按负重');
  const plain = L.PB.planWeight(30, { ...ex1, sets: rows }, L.makeRounder(pinInfo, 'kg', kgCtx, false));
  assert.deepEqual([plain.weight, 'bodyweightMode' in plain, plain.prefillRef.kg], [30, false, 30]);
});

// 防：开了加片的配重片上，递减 / 递增档走出格子或方向反了；关掉加片吸回插销格子时递减链被吸平或反向
t('加片 × 递减档：下一档落在加片格子上、方向对；开着加片原样留，关掉后吸回插销格子仍逐档变轻 / 变重', () => {
  const ctx = on => ({ ...lbCtx(2.5, 2.5), addon: { each: 1.5, max: 2, on } });
  const rOn = L.makeRounder(pinInfo, 'lbs', ctx(true), false);
  const rOff = L.makeRounder(pinInfo, 'lbs', ctx(false), false);
  assert.equal(L.SS.nextDropShown(60.5, -1, rOn, 5, false), 55.5);
  assert.equal(L.SS.nextDropShown(59, -1, rOn, 5, false), 54);
  assert.equal(L.SS.nextDropShown(57.5, 1, rOn, 2.5, false), 60);
  const chain = (...w) => ({ id: 's', weight: w[0] * LB, reps: 9, ghost: true, subSets: w.slice(1).map((x, i) => ({ id: `d${i}`, weight: x * LB, reps: 6 })) });
  assert.deepEqual(lbsOf(L.snapUntouched([chain(60.5, 55.5, 50.5)], ex1, rOn)[0]), [60.5, 55.5, 50.5]);
  assert.deepEqual(lbsOf(L.snapUntouched([chain(60.5, 55.5, 50.5)], ex1, rOff)[0]), [60, 55, 50]);
  assert.deepEqual(lbsOf(L.snapUntouched([chain(57.5, 59, 60.5)], ex1, rOff)[0]), [57.5, 60, 62.5]);
});
t('递减档保持方向：22 → 16.6 lb 在每格 10 的插销上两档都会吸成 20，递减必须仍然更轻（→ 10）', () => {
  const r = L.makeRounder(pinInfo, 'lbs', lbCtx(10), false);
  const [s] = L.roundPrefill([dropSet(22, 16.6)], ex1, r);
  assert.deepEqual(lbsOf(s), [20, 10]);
  assert.ok(s.draftAuto && s.subSets[0].draftAuto);
});
t('递减档保持方向：最轻 12.5 · 每格 5 —— 从原值铺 22 / 16.6 → 22.5 / 17.5；卡上的 20 / 10 再吸 → 17.5 / 12.5（等距取轻）；挪不动（已到最轻）的照原样；改过的递减档不管', () => {
  const r = L.makeRounder(pinInfo, 'lbs', lbCtx(5, 12.5), false);
  assert.deepEqual(lbsOf(L.roundPrefill([dropSet(22, 16.6)], ex1, r)[0]), [22.5, 17.5]);
  assert.deepEqual(lbsOf(L.snapUntouched([dropSet(20, 10)], ex1, r)[0]), [17.5, 12.5]);
  // 没动过的底稿换刻度：从上一次的原值（prefillRef）重算，不从已经取整过的数再换
  const [drafted] = L.roundPrefill([dropSet(22, 16.6)], ex1, L.makeRounder(pinInfo, 'lbs', lbCtx(10), false));
  assert.deepEqual(lbsOf(L.reRoundPending([drafted], ex1, r)[0]), [22.5, 17.5]);
  // 母组本来就在最轻一格：递减档挪不到更轻，留在 12.5（不能吸到格子外面）
  assert.deepEqual(lbsOf(L.roundPrefill([dropSet(12.5, 10)], ex1, r)[0]), [12.5, 12.5]);
  // 改过的递减档：snapUntouched 不碰它
  const touched = { ...dropSet(22, 16.6) };
  touched.subSets = [{ ...touched.subSets[0], touched: { weight: true } }];
  const [u] = L.snapUntouched([touched], ex1, r);
  assert.equal(u.subSets[0], touched.subSets[0]);
});
// ── 选中组操作条的 ± / 递减一档（固定在底栏上方，和组行上原来那一行同一套算法）────────
t('± 一档：纯数字走首选项步长、换算残留不取整、普通重量下限 0、带正负的跨过 0；有馆档案先吸到那个方向最近能挂的', () => {
  assert.equal(L.SS.bumpShown(61.24, 1, null, 5, false, 'kg'), 66.24);
  assert.equal(L.SS.bumpShown(3, -1, null, 5, false, 'kg'), 0);
  assert.equal(L.SS.bumpShown(3, -1, null, 5, true, 'kg'), -2);
  const r = L.makeRounder(pinInfo, 'lbs', lbCtx(10), false);
  assert.equal(L.SS.bumpShown(22, 1, r, 5, false, 'lbs'), 30);
  assert.equal(L.SS.bumpShown(22, -1, r, 5, false, 'lbs'), 20);
  // 键上的数：在格子上写一档；不在格子上（换算残留）也写一档，不写「离格子还差多少」
  assert.equal(L.SS.stepShown(20, 1, r, 5, false, 'lbs'), 10);
  assert.equal(L.SS.stepShown(22, 1, r, 5, false, 'lbs'), 10);
  assert.equal(L.SS.stepShown(61.24, 1, null, 5, false, 'kg'), 5);
});
t('递减一档：纯数字 ∓ 递减步长（残留先取整）、下限 0、带正负可降进辅助；有馆档案 ∓ 一格，吸回原处按能挂的下一个走，最轻一格不动', () => {
  assert.equal(L.SS.nextDropShown(61.24, -1, null, 5, false), 56);
  assert.equal(L.SS.nextDropShown(61.24, 1, null, 5, false), 67);
  assert.equal(L.SS.nextDropShown(2, -1, null, 5, false), 0);
  assert.equal(L.SS.nextDropShown(2, -1, null, 5, true), -3);
  assert.equal(L.SS.nextDropShown(20, -1, L.makeRounder(pinInfo, 'lbs', lbCtx(10), false), 5, false), 10);
  // 2026-11-18 用户定：有馆档案的器材也减「递减每档」（卡的单位下的 5），再吸到能挂的；不是只减一格（每格 2.5 时只降 2.5）
  assert.equal(L.SS.nextDropShown(20, -1, L.makeRounder(pinInfo, 'lbs', lbCtx(2.5), false), 5, false), 15);
  assert.equal(L.SS.nextDropShown(20, 1, L.makeRounder(pinInfo, 'lbs', lbCtx(2.5), false), 5, false), 25);
  assert.equal(L.SS.nextDropShown(12.5, -1, L.makeRounder(pinInfo, 'lbs', lbCtx(5, 12.5), false), 5, false), 12.5);
});

// ── 显示值写回一组（setWrite）：组行、底栏操作条、大图三处共用，防一处改了另两处还是旧口径 ──
t('写回一组：显示值 ⇄ 存储 kg（两位小数去尾零；lb 换回 kg；有取整器存格子的精确 kg；带正负写号；按显示单位夹上限）', () => {
  assert.equal(L.SW.formatLoad(62.25, 'kg'), '62.25');
  assert.equal(L.SW.formatLoad(20, 'kg'), '20');
  assert.equal(L.SW.formatLoad(100 * LB, 'lbs'), '100');
  assert.equal(L.SW.shownWeight(10, -1, 'kg'), -10);
  // 不带正负写的是普通重量：bodyweightMode 写成 undefined，清掉底稿抄来的旧号
  assert.deepEqual(L.SW.weightFromShown(62.5, 'kg', null, false), { weight: 62.5, plateUnit: 'kg', bodyweightMode: undefined });
  const lb = L.SW.weightFromShown(100, 'lbs', null, false);
  assert.equal(lb.plateUnit, 'lbs');
  assert.ok(Math.abs(lb.weight - 100 / 2.20462) < 1e-9);
  assert.deepEqual(L.SW.weightFromShown(-10, 'kg', null, true), { weight: 10, plateUnit: 'kg', bodyweightMode: 'assisted' });
  assert.equal(L.SW.weightFromShown(0, 'kg', null, true).bodyweightMode, 'normal');
  assert.equal(L.SW.weightFromShown(5, 'kg', null, true).bodyweightMode, 'weighted');
  assert.equal(L.SW.weightFromShown(9999, 'kg', null, false).weight, 500);
  const r = L.makeRounder(pinInfo, 'lbs', lbCtx(10), false);
  const w = L.SW.weightFromShown(30, 'lbs', r, false);
  assert.deepEqual([w.weight, w.plateUnit], [r.kgOfD(30), r.unit]);
});
// 防「不带正负时清旧号」那次修法自带的回退：改器材后不带正负的卡上打 / 改回的重量还挂着旧辅助号，新记的组一直按 0 比，再也不出纪录
t('写回一组：不带正负的卡写重量（打字、改回上次）时清掉组上旧的辅助号', () => {
  const old = { id: 's', weight: 30, reps: 8, bodyweightMode: 'assisted' };
  const typed = { ...old, ...L.SW.weightFromShown(45, 'kg', null, false) };
  assert.equal(typed.weight, 45);
  assert.equal(typed.bodyweightMode, undefined);
  const back = { ...old, ...L.SW.restoreUpdate(old, 40, false) };
  assert.equal(back.weight, 40);
  assert.equal(back.bodyweightMode, undefined);
  // 带正负的照旧写号
  assert.equal(L.SW.restoreUpdate(old, -40, true).bodyweightMode, 'assisted');
});
t('换算预览：卡按器械单位写、顶栏是另一种单位时给一位小数的换算；同单位、空重量不给', () => {
  assert.equal(L.SW.altLoadLabel(50, 'kg', 'lbs'), '= 110.2 lb');
  assert.equal(L.SW.altLoadLabel(100 * LB, 'lbs', 'kg'), '= 45.4 kg');
  assert.equal(L.SW.altLoadLabel(20, 'lbs', 'kg'), '= 20 kg');
  assert.equal(L.SW.altLoadLabel(50, 'kg', 'kg'), '');
  assert.equal(L.SW.altLoadLabel(50, 'lbs', 'lbs'), '');
  assert.equal(L.SW.altLoadLabel(0, 'kg', 'lbs'), '');
});
t('写回一组：待做组改了哪个值字段就记进 touched（含号），plateUnit 不算；做完的组原样不记', () => {
  const ghost = { id: 'g', weight: 20, reps: 8, ghost: true, touched: { reps: true } };
  assert.deepEqual(L.SW.markTouched(ghost, { weight: 10, plateUnit: 'kg', bodyweightMode: 'assisted' }).touched, { reps: true, weight: true, bodyweightMode: true });
  assert.deepEqual(L.SW.markTouched(ghost, { subSets: [] }).touched, { reps: true, subSets: true });
  const u = { plateUnit: 'kg' };
  assert.equal(L.SW.markTouched(ghost, u), u);
  const done = { id: 'd', weight: 20, reps: 8 };
  const u2 = { weight: 10 };
  assert.equal(L.SW.markTouched(done, u2), u2);
});

t('递减档保持方向：递增档（比上一档重）吸到同一格时往重的方向挪', () => {
  const r = L.makeRounder(pinInfo, 'lbs', lbCtx(10), false);
  const s = { id: 's', weight: 18 * LB, reps: 9, ghost: true, subSets: [{ weight: 23.4 * LB, reps: 6 }] };
  assert.deepEqual(lbsOf(L.reRoundPending([s], ex1, r)[0]), [20, 30]);
});
// 防：两档吸到同一格时不挪、方向丢了；写回照显示值换成近似 kg
t('递减档保持方向：吸到同一格时挪到下一格 —— kg 杠铃 62.5 / 60 → 60 / 55，lb 插销 22 / 16.6 → 20 / 10；存格子的精确 kg（上架审查 C50）', () => {
  const kgPlates = L.LB.platesIn(L.LB.defaultProfile('kg'), 'kg');
  const bar = L.makeRounder({ kind: 'plates' }, 'kg', { unit: 'kg', plates: kgPlates, bar: 20, inc: 5 }, false);
  const [s] = L.roundPrefill([{ id: 's', weight: 62.5, reps: 5, plateUnit: 'kg', subSets: [{ id: 'd', weight: 60, reps: 5 }] }], ex1, bar);
  assert.deepEqual([s.weight, s.subSets[0].weight], [60, 55]);
  const pin = L.makeRounder(pinInfo, 'lbs', lbCtx(10), false);
  const [p] = L.roundPrefill([{ ...dropSet(22, 16.6), ghost: undefined, plateUnit: 'lbs' }], ex1, pin);
  assert.deepEqual(lbsOf(p), [20, 10]);
  assert.equal(p.subSets[0].weight, 10 / K, '10 lb 那一格的精确 kg');
});

// 防：同馆同片的底稿被吸到格子上（手打的 14 变 15 入册、出假纪录）；以及原样抄漏到别的馆 / 别的片子 / 没标馆
const kgProf = () => L.LB.defaultProfile('kg');
const kgRounders = () => {
  const prof = kgProf();
  const c = inc => ({ unit: 'kg', plates: prof.plates, bar: 20, inc });
  return {
    db: L.makeRounder({ kind: 'pair' }, 'kg', c(prof.dumbbell.v), false),
    bar: L.makeRounder({ kind: 'plates' }, 'kg', c(5), false),
    cable: L.makeRounder({ kind: 'pin', stack: 'cable' }, 'kg', { ...c(prof.cable.v), start: 0 }, false),
  };
};
const exAtA = { id: 'e', name: 'x', category: 'STRENGTH', sets: [], prefillGym: 'A' };
const lastSet = (kg, u = 'kg') => [{ id: 's', weight: kg, reps: 8, plateUnit: u }];
t('底稿同馆同片原样抄：默认 kg 档案下上次的 14 / 62.5 / 32.5 不取整、带 keep，递减档一起；别的馆、上次挂磅片、没标馆照旧取整（上架审查 C45）', () => {
  const { db, bar, cable } = kgRounders();
  const [d] = L.roundPrefill(lastSet(14), exAtA, db, 'A');
  assert.deepEqual([d.weight, d.prefillRef.keep], [14, true]);
  assert.equal(L.roundPrefill(lastSet(62.5), exAtA, bar, 'A')[0].weight, 62.5);
  assert.equal(L.roundPrefill(lastSet(32.5), exAtA, cable, 'A')[0].weight, 32.5);
  const [dd] = L.roundPrefill([{ ...lastSet(14)[0], subSets: [{ id: 'd', weight: 11, reps: 6 }] }], exAtA, db, 'A');
  assert.deepEqual([dd.weight, dd.subSets[0].weight, dd.subSets[0].prefillRef.keep], [14, 11, true]);
  const [b] = L.roundPrefill(lastSet(14), exAtA, db, 'B');
  assert.deepEqual([b.weight, b.prefillRef.keep], [15, undefined], '别的馆');
  assert.equal(L.roundPrefill(lastSet(62.5), exAtA, bar, 'B')[0].weight, 60);
  assert.equal(L.roundPrefill(lastSet(32.5), exAtA, cable, 'B')[0].weight, 30);
  assert.equal(L.roundPrefill(lastSet(30 / K, 'lbs'), exAtA, db, 'A')[0].weight, 12.5, '上次挂的是磅片，今天是 kg 格子');
  assert.equal(L.roundPrefill(lastSet(14), { ...exAtA, prefillGym: undefined }, db, undefined)[0].weight, 15, '没标馆');
});
t('底稿重新取整的三种来路：换馆按新馆算、回来源馆又是原数；换台（gym=null）吸到新刻度并记 keep:false，之后同馆也不回原数（上架审查 C45）', () => {
  const { db } = kgRounders();
  const [s] = L.roundPrefill(lastSet(14), exAtA, db, 'A');
  const g = { ...s, ghost: true };
  assert.equal(L.reRoundPending([g], exAtA, db, 'A')[0].weight, 14, '同馆（存档案 / 开练切单位）');
  const atB = L.reRoundPending([g], exAtA, db, 'B')[0];
  assert.deepEqual([atB.weight, atB.prefillRef.keep], [15, undefined]);
  assert.equal(L.reRoundPending([atB], exAtA, db, 'A')[0].weight, 14, '回到来源馆');
  const rig4 = L.makeRounder({ kind: 'pair' }, 'kg', { unit: 'kg', plates: kgProf().plates, bar: 20, inc: 4 }, false);
  const regrid = L.reRoundPending([g], exAtA, rig4, null)[0];
  assert.deepEqual([regrid.weight, regrid.prefillRef.keep], [12, false], '14 在每格 4 上 → 12（等距取轻）');
  const back = L.reRoundPending([regrid], exAtA, rig4, 'A')[0];
  assert.deepEqual([back.weight, back.prefillRef.keep], [12, false], '换过台的同馆再重算也按格子');
});
t('改算进记录的器械自重（snapUntouched）也是这一台的刻度变了：原样抄的底稿记 keep:false，之后存同馆档案不跳回原数；手打过的只摘 keep（D1 审查）', () => {
  const prof = kgProf();
  const loaded = tare => L.makeRounder({ kind: 'loaded' }, 'kg', { unit: 'kg', plates: prof.plates, bar: 0, inc: 0, ...(tare ? { tare } : {}) }, false);
  const [s] = L.roundPrefill(lastSet(63), exAtA, loaded(), 'A');
  assert.deepEqual([s.weight, s.prefillRef.keep], [63, true], '前提：同馆原样抄');
  const [a] = L.snapUntouched([{ ...s, ghost: true }], exAtA, loaded(25), 25);
  assert.equal(a.prefillRef.keep, false, '吸过格子就不再按原数');
  assert.equal(L.reRoundPending([a], exAtA, loaded(25), 'A')[0].prefillRef.keep, false, '之后存甲馆档案也不跳回原数');
  const [t2] = L.snapUntouched([{ ...s, ghost: true, weight: 70, touched: { weight: true } }], exAtA, loaded(25), 25);
  assert.deepEqual([t2.weight, t2.prefillRef.keep], [70, false]);
});

// ── 配重片拖动的下限（用户报：改了最轻一格还能拖到更轻）────────────────────
t('配重片：一路往轻拖不会轻过最轻一格；最轻一格和每格对齐（15 / 每格 5）照样是下限', () => {
  for (const [start, from] of [[12.5, 22.5], [15, 30]]) {
    const r = L.makeRounder(pinInfo, 'lbs', lbCtx(5, start), false);
    let v = from;
    for (let i = 0; i < 12; i++) v = r.stepToD(v, -1);
    assert.equal(v, start);
    assert.equal(r.snapD(start - 5), start);
  }
});

// ── 按馆的片子单位取整、换馆不重新取整手打的数、单边挂片 ─────────
t('取整：按这个馆的公斤片走格子；手打过的组换馆时不动', () => {
  const ctx = { unit: 'kg', plates: [20, 15, 10, 5, 2.5], bar: 20, inc: 5 };
  const r = L.makeRounder({ kind: 'plates' }, 'kg', ctx, false);
  assert.equal(r.unit, 'kg');
  assert.equal(r.snapD(61.2), 60);
  // 往上一下＝最小一对 2.5
  assert.equal(r.stepToD(60, 1), 65);
  assert.ok(r.loadableD(65));
  assert.equal(r.snapKg(61.2), 60);
  const ex = { id: 'e', name: '卧推', category: 'STRENGTH', sets: [] };
  const sets = [
    { id: 'a', weight: 61, reps: 5, ghost: true, touched: { weight: true } },
    { id: 'b', weight: 61, reps: 5, ghost: true },
  ];
  const out = L.reRoundPending(sets, ex, L.makeRounder({ kind: 'plates' }, 'kg', ctx, false));
  assert.equal(out[0].weight, 61, 'typed value is kept');
  assert.equal(out[1].weight, 60);
});
t('组行 / 大图拿到的是两位小数的显示值，连着拖每一下都要走一格、落在格子上（2026-10-25 用户报：拖不动 / 只能走一下）', () => {
  // 照 SetCapsule：存 kg → 显示两位小数 → stepToD → 写回
  const walk = (r, kg, dir, n) => {
    const seen = [];
    for (let i = 0; i < n; i++) {
      const d = r.toD(kg);
      const next = r.stepToD(d, dir);
      assert.notEqual(next, d, `第 ${i + 1} 下没动（${d}）`);
      kg = r.kgOfD(next);
      seen.push(Math.round(kg * K * 1000) / 1000);
    }
    return { kg, seen };
  };
  const pin = L.makeRounder(pinInfo, 'lbs', lbCtx(10, 10), false);
  const up = walk(pin, 100 / K, 1, 8);
  assert.deepEqual(up.seen, [110, 120, 130, 140, 150, 160, 170, 180]);
  assert.deepEqual(walk(pin, up.kg, -1, 8).seen, [170, 160, 150, 140, 130, 120, 110, 100]);
  // 走到的格子也认得出「挂得出」（大图不弹两档）
  assert.ok(pin.loadableD(pin.toD(150 / K)));
  // 杠铃（磅片，最小一对 2.5）、哑铃（每对 5 lb）同理
  const bar = L.makeRounder({ kind: 'plates' }, 'lbs', lbCtx(5), false);
  assert.deepEqual(walk(bar, 135 / K, 1, 4).seen, [140, 145, 150, 155]);
  assert.deepEqual(walk(bar, 225 / K, -1, 4).seen, [220, 215, 210, 205]);
  const db = L.makeRounder({ kind: 'pair' }, 'lbs', lbCtx(5), false);
  assert.deepEqual(walk(db, 50 / K, -1, 4).seen, [45, 40, 35, 30]);
  // 10 kg 短杠在磅片馆：格子带三位以上小数，显示的两位小数差一点
  const short = L.makeRounder({ kind: 'plates' }, 'lbs', { ...lbCtx(5), bar: 22.046 }, false);
  assert.deepEqual(walk(short, 22.046 / K, 1, 4).seen, [27.05, 32.05, 37.05, 42.05]);
});
t('kgOfD：格子上的显示值存成格子的精确 kg；不在格子上的（手打的）照打的存', () => {
  const pin = L.makeRounder(pinInfo, 'lbs', lbCtx(10, 10), false);
  assert.equal(pin.kgOfD(110), 110 / K);
  assert.equal(pin.kgOfD(110.005), 110 / K);
  assert.equal(pin.kgOfD(112.5), 112.5 / K);
});
t('一台器械一种片：配重片 / 哑铃按这一台（或馆档案里这一类）自己的单位定格子；杠铃 / 挂片按馆的片子', () => {
  const lbGym = { plateUnit: 'lbs', plates: [45, 25, 10, 5, 2.5], cable: { v: 5, u: 'kg', s: 5 }, machine: { v: 10, u: 'lbs' }, dumbbell: { v: 5, u: 'lbs' } };
  const cable = { kind: 'pin', stack: 'cable' };
  assert.equal(L.ownUnitOf(cable, lbGym, undefined), 'kg', '馆档案里龙门架设的是 kg');
  assert.equal(L.ownUnitOf({ kind: 'pin', stack: 'machine' }, lbGym, undefined), 'lbs');
  assert.equal(L.ownUnitOf(cable, lbGym, { v: 10, u: 'lbs' }), 'lbs', '这一台单独设的单位优先');
  assert.equal(L.ownUnitOf({ kind: 'plates' }, lbGym, undefined), null);
  assert.equal(L.ownUnitOf({ kind: 'loaded' }, lbGym, undefined), null);
  assert.equal(L.ownUnitOf(cable, undefined, undefined), null, '没设档案跟显示单位走');
  // lb 馆里一台 kg 的龙门架（5 起、每格 5 kg）：走的是 kg 格子
  const r = L.makeRounder(cable, 'kg', { unit: 'kg', plates: [20, 10, 5, 2.5], bar: 20, inc: 5, start: 5 }, false);
  assert.equal(r.stepToD(r.toD(20), 1), 25);
  assert.equal(r.kgOfD(25), 25);
  assert.equal(r.stepToD(25, -1), 20);
});
t('cardSetsUnit：没馆的卡按组上记的片子写（计划编辑页、清掉馆的训练），空卡才跟顶栏', () => {
  const U = L.PL.cardSetsUnit;
  assert.equal(U([{ weight: 135 / K, plateUnit: 'lbs' }], 'kg'), 'lbs');
  assert.equal(U([{ weight: 60, plateUnit: 'kg' }], 'lbs'), 'kg');
  assert.equal(U([{ weight: 0 }, { weight: 135 / K, plateUnit: 'lbs' }], 'kg'), 'lbs', '热身空组跳过');
  assert.equal(U([{ weight: 185 / K }], 'kg'), 'lbs', '旧数据没记单位按重量推断');
  assert.equal(U([{ weight: 0, prefillRef: { kg: 0, unit: 'lbs' } }], 'kg'), 'lbs');
  assert.equal(U([{ weight: 0 }], 'lbs'), 'lbs');
  assert.equal(U([], 'kg'), 'kg');
});
t('卡面单位（规则 8）：器械自己的 → 这个馆的片子 → 没馆时组上记的 → 顶栏；± 键一档恒为 5 lb', () => {
  const kgGym = { plateUnit: 'kg', plates: [20, 10, 5, 2.5], cable: { v: 5, u: 'kg' }, machine: { v: 5, u: 'kg' } };
  const lbGym = { ...kgGym, plateUnit: 'lbs' };
  const cable = { kind: 'pin', stack: 'cable' };
  const lbSet = [{ weight: 135 / K, plateUnit: 'lbs' }];
  assert.equal(L.cardUnitOf(cable, kgGym, { v: 5, u: 'lbs' }, { sets: [] }, 'kg'), 'lbs', '这一台设的是 lb');
  assert.equal(L.cardUnitOf(cable, kgGym, undefined, { sets: lbSet }, 'lbs'), 'kg', 'kg 器械在 lb 顶栏下仍写 kg');
  assert.equal(L.cardUnitOf({ kind: 'plates' }, lbGym, undefined, { sets: [] }, 'kg'), 'lbs', 'kg 顶栏在 lb 馆练杠铃写 lb');
  assert.equal(L.cardUnitOf({ kind: 'plates' }, kgGym, undefined, { sets: lbSet }, 'lbs'), 'kg', '有馆时按馆，不按组上记的');
  assert.equal(L.cardUnitOf({ kind: 'signed' }, kgGym, undefined, { sets: [] }, 'lbs'), 'kg');
  assert.equal(L.cardUnitOf({ kind: 'plates' }, undefined, undefined, { sets: lbSet }, 'kg'), 'lbs', '没馆按组上记的片子');
  assert.equal(L.cardUnitOf(cable, undefined, undefined, { sets: [] }, 'lbs'), 'lbs', '没馆没组跟顶栏');
  // 换成 kg 显示时键上在 2.26 / 2.27 之间跳；按器械单位就是整数
  const r = L.makeRounder(cable, L.cardUnitOf(cable, kgGym, { v: 5, u: 'lbs' }, { sets: [] }, 'kg'), lbCtx(5, 10), false);
  let d = 110;
  for (let i = 0; i < 4; i++) {
    assert.equal(L.SS.stepShown(d, 1, r, 5, false, 'lbs'), 5, `${d} lb 上键写 5`);
    d = L.SS.bumpShown(d, 1, r, 5, false, 'lbs');
  }
  assert.equal(d, 130);
  assert.equal(r.kgOfD(130), 130 / K, '存的仍是精确 kg');
});
t('单边挂片：总重＝一边的片，一档＝最小一片', () => {
  const ctx = { unit: 'kg', plates: [20, 10, 5, 2.5], bar: 0, inc: 5 };
  const two = L.makeRounder({ kind: 'loaded' }, 'kg', ctx, false);
  const one = L.makeRounder({ kind: 'loaded' }, 'kg', { ...ctx, oneSide: true }, false);
  assert.equal(two.snapD(26), 25, 'both sides: pairs of 2.5 → 25');
  assert.equal(one.snapD(26), 25);
  assert.equal(one.snapD(23.5), 22.5, 'one side: 20 + 2.5');
  assert.equal(two.stepD(25), 5);
  assert.equal(one.stepD(25), 2.5);
  assert.equal(one.stepToD(25, 1), 27.5);
});
t('挂片器械填了自重：当空杠算进总重（记的数＝自重 + 片子），比空杠轻的吸到空杠；没填只算片子（2026-11-08 用户定）', () => {
  const ctx = { unit: 'lbs', plates: [45, 35, 25, 10, 5, 2.5], bar: 45, inc: 10 };
  const bare = L.makeRounder({ kind: 'loaded' }, 'lbs', ctx, false);
  const smith = L.makeRounder({ kind: 'loaded' }, 'lbs', { ...ctx, tare: 25 }, false);
  assert.equal(bare.snapD(70), 70, '没填：35 + 35');
  assert.equal(smith.snapD(95), 95, '25 的杠 + 35 + 35');
  assert.ok(smith.loadableD(70), '25 + 22.5 × 2 也挂得出');
  assert.equal(smith.snapD(20), 25, '比空杠轻的吸到空杠');
  assert.equal(smith.stepToD(0, 1), 25, '空着往上第一下是空杠');
  assert.equal(smith.stepToD(25, -1), 25, '空杠往下不动');
  assert.equal(smith.stepToD(25, 1), 30);
  assert.deepEqual(smith.bracketD(96), { lo: 95, hi: 100 });
  // 带配重平衡的史密斯：自重可以是负数
  const cb = L.makeRounder({ kind: 'loaded' }, 'lbs', { ...ctx, tare: -5 }, false);
  assert.equal(cb.snapD(65), 65, '-5 + 35 + 35');
  // 自重不影响别的画法
  assert.equal(L.makeRounder({ kind: 'plates' }, 'lbs', { ...ctx, tare: 25 }, false).snapD(135), 135, '杠铃还是按空杠 45');
});
t('填 / 改 / 清空自重：没做完、没改过的组挂的片不变、数字连自重一起增减（递减档一起）；做完的、改过的、空着的不动', () => {
  const ctx = { unit: 'kg', plates: [20, 10, 5, 2.5], bar: 20, inc: 5 };
  const ex = { id: 'e', name: '史密斯推肩', sets: [] };
  const sets = [
    { id: 'a', weight: 40, reps: 8 },
    { id: 'b', weight: 40, reps: 8, ghost: true },
    { id: 'c', weight: 42, reps: 8, ghost: true, touched: { weight: true } },
    { id: 'd', weight: 0, reps: 8, ghost: true },
    { id: 'e', weight: 40, reps: 8, ghost: true, subSets: [{ id: 'e1', weight: 30, reps: 8 }] },
  ];
  const withTare = L.makeRounder({ kind: 'loaded' }, 'kg', { ...ctx, tare: 15 }, false);
  const out = L.snapUntouched(sets, ex, withTare, 15);
  assert.deepEqual(out.map(s => s.weight), [40, 55, 42, 0, 55]);
  assert.equal(out[4].subSets[0].weight, 45);
  const bare = L.makeRounder({ kind: 'loaded' }, 'kg', ctx, false);
  assert.deepEqual(L.snapUntouched(out, ex, bare, -15).map(s => s.weight), [40, 40, 42, 0, 40], '清空：减回去');
  assert.equal(L.snapUntouched(out, ex, bare, -15)[4].subSets[0].weight, 30);
});

// ── 器械与重量（2026-11-13）：上限、最重一格、大图只写待做 / 选中的组、换台不漂、固定器械按动作分台 ──────────
t('重量上限按显示单位夹：500 kg / 1100 lb，带正负 ±300 kg（660 lb），普通重量不低于 0；体重 20~300 kg（44~660 lb）', () => {
  assert.equal(L.LD.clampLoadD(1000, 'kg', false), 500);
  assert.equal(L.LD.clampLoadD(2000, 'lbs', false), 1100);
  assert.equal(L.LD.clampLoadD(137.5, 'kg', false), 137.5);
  assert.equal(L.LD.clampLoadD(-5, 'kg', false), 0);
  assert.equal(L.LD.clampLoadD(-400, 'kg', true), -300);
  assert.equal(L.LD.clampLoadD(700, 'lbs', true), 660);
  assert.equal(L.LD.clampBodyweightD(0, 'kg'), 20);
  assert.equal(L.LD.clampBodyweightD(750, 'kg'), 300);
  assert.equal(L.LD.clampBodyweightD(181.5, 'lbs'), 181.5);
  assert.equal(L.LD.clampBodyweightD(7, 'lbs'), 44);
});
t('拖动到顶 / 到底：落在边界上，已经在边界就原地（不震不回调）；超限的旧数据往回拖照常走、往外拖不动', () => {
  assert.equal(L.boundDetent(495, 505, 1, 0, 500), 500);
  assert.equal(L.boundDetent(500, 505, 1, 0, 500), 500);
  assert.equal(L.boundDetent(600, 602.5, 1, 0, 500), 600);
  assert.equal(L.boundDetent(600, 597.5, -1, 0, 500), 597.5);
  assert.equal(L.boundDetent(2.5, -2.5, -1, 0, 500), 0);
  assert.equal(L.boundDetent(0, -2.5, -1, 0, 500), 0);
});

// ── 最重一格、大图画哪一组、换台、存的台 ──────────────────────────────
t('配重片最重一格：± / 拖动到它为止，自动取整吸到它；不在格子上的最重一格按它以下最近的一格算', () => {
  const r = L.makeRounder(pinInfo, 'lbs', { ...lbCtx(5, 12.5), end: 52.5 }, false);
  assert.equal(r.stepToD(47.5, 1), 52.5);
  assert.equal(r.stepToD(52.5, 1), 52.5);
  assert.equal(r.stepToD(42.5, 1, 4), 52.5);
  assert.equal(r.snapD(60), 52.5);
  assert.equal(r.stepToD(52.5, -1), 47.5);
  const odd = L.makeRounder(pinInfo, 'lbs', { ...lbCtx(5, 12.5), end: 50 }, false);
  assert.equal(odd.stepToD(47.5, 1), 47.5);
  // 手打的超过最重一格照原样记（不是自动生成的）
  assert.equal(r.loadableD(60), false);
});
t('大图画哪一组、能不能写：选中的组 → 第一组待做（能写）；全做完又没选中画最后一组但不能写；选中做完的组能写', () => {
  const done = [{ id: 'a' }, { id: 'b' }];
  const half = [{ id: 'a' }, { id: 'b', ghost: true }, { id: 'c', ghost: true }];
  assert.deepEqual(L.heroFocus(done, null), { idx: 1, live: false });
  assert.deepEqual(L.heroFocus(done, 'a'), { idx: 0, live: true });
  assert.deepEqual(L.heroFocus(half, null), { idx: 1, live: true });
  assert.deepEqual(L.heroFocus(half, 'zz'), { idx: 1, live: true });
  assert.deepEqual(L.heroFocus([], null), { idx: -1, live: false });
});
t('换台：没动过的底稿从上一次的原值重取整，lb 台 ⇄ kg 台来回切回到原值；填过自重平移过的底稿之后从当前值算', () => {
  const ex = { id: 'e', name: '器械推肩', sets: [] };
  const lbRig = L.makeRounder(pinInfo, 'lbs', lbCtx(5, 12.5), false);
  const kgRig = L.makeRounder(pinInfo, 'kg', { unit: 'kg', plates: [20, 10, 5, 2.5], bar: 20, inc: 5, start: 0 }, false);
  const [s0] = L.roundPrefill([{ id: 's', weight: 17.5 * LB, reps: 8, ghost: true }], ex, lbRig);
  const back = L.reRoundPending(L.reRoundPending([s0], ex, kgRig), ex, lbRig);
  assert.equal(Math.round(back[0].weight * K * 100) / 100, 17.5);
  // 自重平移过：不再是从上一次纯换算来的
  const ctx = { unit: 'kg', plates: [20, 10, 5, 2.5], bar: 20, inc: 5 };
  const loaded = { id: 'e', name: '史密斯推肩', sets: [] };
  const bare = L.makeRounder({ kind: 'loaded' }, 'kg', ctx, false);
  const [p] = L.roundPrefill([{ id: 'p', weight: 40, reps: 8, ghost: true }], loaded, bare);
  const shifted = L.snapUntouched([p], loaded, L.makeRounder({ kind: 'loaded' }, 'kg', { ...ctx, tare: 15 }, false), 15);
  assert.equal(shifted[0].draftAuto, false);
  assert.equal(L.reRoundPending(shifted, loaded, L.makeRounder({ kind: 'loaded' }, 'kg', { ...ctx, tare: 15, oneSide: true }, false))[0].weight, 55);
});
t('配重片形式全馆一份（馆|~stack）：龙门架和固定器械看到同一份；旧键里的读的时候折进来；第一次存就整份落进新键、旧键清空', () => {
  const mach = { kind: 'pin', equipment: 'tagMachine', defId: 'leg_ext' };
  const cable = { kind: 'pin', equipment: 'tagCable', defId: 'pulldown' };
  assert.equal(L.LB.rigListKey('A', mach), 'A|~stack');
  assert.equal(L.LB.rigListKey('A', cable), 'A|~stack');
  assert.equal(L.LB.rigListKey('A', { kind: 'pair', equipment: 'tagDumbbell', defId: 'db_press' }), 'A|tagDumbbell');
  const r1 = { id: 'r1', v: 5, u: 'lbs', s: 12.5 };
  const r2 = { id: 'r2', v: 10, u: 'kg' };
  const r3 = { id: 'r3', v: 5, u: 'lbs', s: 2.5 };
  const db = { id: 'd1', v: 2.5, u: 'kg' };
  // 升级前的样子：龙门架共用一份、腿屈伸自己一份、11-13 前固定器械共用的一份；哑铃、别的馆不相干
  const old = { 'A|tagCable': [r1], 'A|tagMachine|leg_ext': [r3], 'A|tagMachine': [r2, r1], 'A|tagDumbbell': [db], 'B|tagCable': [{ id: 'x', v: 1, u: 'kg' }] };
  const ids = list => list.map(r => r.id).sort();
  // 新动作（没选过台）在哪种器材上都看到全馆的三种，同一个 id 只算一次
  assert.deepEqual(ids(L.LB.rigsOf(old, 'A', mach, undefined)), ['r1', 'r2', 'r3']);
  assert.deepEqual(ids(L.LB.rigsOf(old, 'A', cable, undefined)), ['r1', 'r2', 'r3']);
  assert.deepEqual(L.LB.rigsOf(old, 'A', { kind: 'pair', equipment: 'tagDumbbell' }, undefined), [db]);
  // 自定义器材的旧键认不出是不是配重片：只接这个动作选着的那一台
  const custom = { kind: 'pin', equipment: 'tag_custom', defId: 'c' };
  const withCustom = { ...old, 'A|tag_custom': [{ id: 'c1', v: 4, u: 'kg' }, { id: 'c2', v: 6, u: 'kg' }] };
  assert.deepEqual(ids(L.LB.rigsOf(withCustom, 'A', custom, 'c2')), ['c2', 'r1', 'r2', 'r3']);
  assert.deepEqual(ids(L.LB.rigsOf(withCustom, 'A', mach, undefined)), ['r1', 'r2', 'r3']);
  // 删掉 r2 存一次：新键只有剩下的两种，旧的配重片键清空（不清的话 r2 下次读又从旧键折回来）；哑铃、别的馆不动
  const saved = L.LB.rigsPatch(old, 'A', mach, [r1, r3]);
  assert.deepEqual(saved['A|~stack'], [r1, r3]);
  assert.deepEqual([saved['A|tagCable'], saved['A|tagMachine|leg_ext'], saved['A|tagMachine']], [[], [], []]);
  assert.deepEqual(saved['A|tagDumbbell'], [db]);
  assert.equal(saved['B|tagCable'].length, 1);
  assert.deepEqual(ids(L.LB.rigsOf(saved, 'A', cable, undefined)), ['r1', 'r3']);
  // 哑铃照旧只写自己的键
  assert.deepEqual(L.LB.rigsPatch(old, 'A', { kind: 'pair', equipment: 'tagDumbbell' }, []), { ...old, 'A|tagDumbbell': [] });
  // 各动作各建过一份同样刻度的：药丸排只出一枚，选着的那枚优先；起了名的各算各的
  const twin = { id: 't', v: 5, u: 'lbs', s: 12.5 };
  const named = { id: 'n', v: 5, u: 'lbs', s: 12.5, n: '高位下拉' };
  assert.deepEqual(ids(L.LB.distinctRigs([r1, twin, named, r2], '')), ['n', 'r1', 'r2']);
  assert.deepEqual(ids(L.LB.distinctRigs([r1, twin, named, r2], 't')), ['n', 'r2', 't']);
});

t('一级入口的药丸排只留和眼下这台同单位的：另一种单位的（含没存过台时那枚候选）要进设置才切得到', () => {
  const ids = l => l.map(r => r.id);
  const def = { id: '', v: 10, u: 'lbs' };
  const lb = { id: 'a', v: 5, u: 'lbs', s: 2.5 };
  const kg = { id: 'b', v: 5, u: 'kg' };
  const alt = { id: '~alt', v: 5, u: 'kg' };
  // 在默认（lb）上：kg 的那台和 kg 候选都不出
  assert.deepEqual(ids(L.LB.faceRigs([def, lb, kg], '', false)), ['', 'a']);
  assert.deepEqual(ids(L.LB.faceRigs([def, alt], '', false)), ['']);
  // 选着 kg 的那台：lb 的默认和 lb 的台不出，自己留着
  assert.deepEqual(ids(L.LB.faceRigs([def, lb, kg], 'b', false)), ['b']);
  // 选中的不在列表里（不该发生）：原样给，别把一排清空
  assert.deepEqual(ids(L.LB.faceRigs([def, kg], 'gone', false)), ['', 'b']);
  // 这个动作自己还没选过台：存过的台不分单位都出（lb 馆里的 kg 龙门架一点就定），没存的候选照旧不出
  assert.deepEqual(ids(L.LB.faceRigs([def, lb, kg], '', true)), ['', 'a', 'b']);
  assert.deepEqual(ids(L.LB.faceRigs([def, lb, kg], 'b', true)), ['', 'a', 'b']);
  assert.deepEqual(ids(L.LB.faceRigs([def, alt], '', true)), ['']);
});

// 10 lb 的加片在 kg 卡上改块数，按 kg 重存成 4.55 kg
t('改加片：只改块数时每块的重量和单位原样；改每块按给的单位存、块数留着；清空写墓碑；没有加片时改块数不凭空建一份', () => {
  const cur = { v: 10, u: 'lbs', n: 2 };
  assert.deepEqual(L.LB.nextAddon(cur, { n: 3 }), { v: 10, u: 'lbs', n: 3 });
  assert.deepEqual(L.LB.nextAddon(cur, { each: 1.25, u: 'kg' }), { v: 1.25, u: 'kg', n: 2 });
  assert.deepEqual(L.LB.nextAddon(undefined, { each: 2.5, u: 'kg' }), { v: 2.5, u: 'kg', n: 1 });
  assert.equal(L.LB.nextAddon(cur, { each: null, u: 'kg' }), '');
  assert.equal(L.LB.nextAddon(undefined, { n: 3 }), '');
});

t('龙门架动作在这个馆没选过台：跟这个馆龙门架上次选的那台；自己选过的（含明确选馆默认）、旧的按动作设置、固定器械都不跟', () => {
  const cable = { kind: 'pin', stack: 'cable' };
  const ck = L.LB.cablePickKey('F', cable);
  assert.equal(ck, 'F|~cable');
  // 固定器械每台不一样、挂片 / 哑铃没有这回事、没标馆：都没有这个键
  assert.equal(L.LB.cablePickKey('F', { kind: 'pin', stack: 'machine' }), null);
  assert.equal(L.LB.cablePickKey('F', { kind: 'loaded', stack: 'cable' }), null);
  assert.equal(L.LB.cablePickKey(undefined, cable), null);
  const picks = { 'F|row|': 'kg1', 'F|fly|': L.LB.DEF_RIG, 'F|~cable': 'kg1', 'G|~cable': 'lb9' };
  // 第一次在 F 练的龙门架动作、同一个动作的另一种做法：跟 kg 那台，算没选过
  assert.deepEqual(L.LB.rigPickOf(picks, 'F|curl|', ck, false), { id: 'kg1', own: false });
  assert.deepEqual(L.LB.rigPickOf(picks, 'F|row|v2', ck, false), { id: 'kg1', own: false });
  // 自己选过的照自己的；明确选过馆默认的不被带走
  assert.deepEqual(L.LB.rigPickOf({ ...picks, 'F|row|': 'lb2' }, 'F|row|', ck, false), { id: 'lb2', own: true });
  assert.deepEqual(L.LB.rigPickOf(picks, 'F|fly|', ck, false), { id: '', own: true });
  // 旧的按动作设置排在跟来的前面；固定器械（没有键）、这个馆龙门架没选过：馆默认
  assert.deepEqual(L.LB.rigPickOf(picks, 'F|curl|', ck, true), { id: '', own: true });
  assert.deepEqual(L.LB.rigPickOf(picks, 'F|press|', null, false), { id: '', own: false });
  assert.deepEqual(L.LB.rigPickOf(picks, 'H|curl|', L.LB.cablePickKey('H', cable), false), { id: '', own: false });
});

t('固定器械上挂哑铃 / 壶铃的台存在「馆|tagMachine~画法」：不再被当成配重片旧键折进配重片、也不被存配重片清掉（上架审查 gap-3#2）', () => {
  const db = { id: 'd1', v: 2, u: 'kg' };
  const st = { id: 's1', v: 5, u: 'kg', s: 5 };
  const pairM = { kind: 'pair', equipment: 'tagMachine' };
  const bellM = { kind: 'bell', equipment: 'tagMachine' };
  const pinC = { kind: 'pin', equipment: 'tagCable' };
  const all = L.LB.rigsPatch({ 'A|~stack': [st] }, 'A', pairM, [db]);
  assert.equal(L.LB.rigListKey('A', pairM), 'A|tagMachine~pair');
  assert.deepEqual(L.LB.rigsOf(all, 'A', pinC, undefined).map(r => r.id), ['s1']);
  const after = L.LB.rigsPatch(all, 'A', pinC, [st]);
  assert.deepEqual(L.LB.rigsOf(after, 'A', pairM, 'd1'), [db]);
  assert.deepEqual(L.LB.rigsOf(all, 'A', bellM, undefined), []);
});

// ── 按馆存的键、加片 ──────────────────────────────
t('馆名不能新带半角「|」（上架审查 C51：「力健」和「力健|二楼」的键前缀分不开）；全角放行，存量名字不改时照样能存', () => {
  assert.equal(L.GY.gymNameIssue('力健|二楼', '', ['力健']), 'pipe');
  assert.equal(L.GY.gymNameIssue('新|名', '老馆', ['老馆']), 'pipe');
  assert.equal(L.GY.gymNameIssue('力健｜二楼', '', []), null);
  assert.equal(L.GY.gymNameIssue('老馆|A', '老馆|A', ['老馆|A']), null);
  assert.equal(L.GY.gymNameIssue('  ', '', []), 'empty');
  assert.equal(L.GY.gymNameIssue('力健', '', ['力健']), 'taken');
});

// 防：加片按动作记块数、各组互相牵连（11-30 真机：第 3 组挂 2 块后第 4 组加不上、只挂 1 块的 59 被吸成 58、± 走出 58 / 55.5 的怪步）
t('配重片加片：开了就是更细的格子「插销格子 + 0…一共几块」，各组各挂各的；没开就是插销的格子；插销至少插在最轻一格；大图拆成插销 + 挂得最少的几块', () => {
  const base = { unit: 'lbs', plates: [], bar: 0, inc: 5, start: 5 };
  const use = (on, more = {}) => ({ ...base, ...more, addon: { each: 1.5, max: 2, on } });
  const walk = (ctx, n) => {
    const out = [5];
    while (out.length < n) out.push(L.LB.stepTo('pin', out.at(-1), 1, 1, ctx));
    return out;
  };
  // 5 + 5 lb、每块 1.5、两块
  assert.deepEqual(walk(use(true), 6), [5, 6.5, 8, 10, 11.5, 13]);
  assert.deepEqual(walk(use(false), 4), [5, 10, 15, 20], '没开加片：就是插销的格子');
  // 真机那一场：2.5 + 2.5 lb。挂 0 / 1 / 2 块的组同时都在格子上，谁挂多少不影响别的组
  const cable = { unit: 'lbs', plates: [], bar: 0, inc: 2.5, start: 2.5, addon: { each: 1.5, max: 2, on: true } };
  for (const w of [57.5, 59, 60.5]) assert.equal(L.LB.isLoadable('pin', w, cable), true, `${w} 挂得出`);
  assert.equal(L.LB.nearest('pin', 59.2, cable), 59, '只挂 1 块的 59 不会被吸成 58');
  assert.deepEqual(L.LB.splitStack(57.5, cable), { pin: 57.5, add: [] });
  assert.deepEqual(L.LB.splitStack(59, cable), { pin: 57.5, add: [1.5] });
  assert.deepEqual(L.LB.splitStack(60.5, cable), { pin: 57.5, add: [1.5, 1.5] });
  assert.deepEqual(L.LB.splitStack(60, cable), { pin: 60, add: [] }, '插销到得了的不算挂');
  assert.deepEqual(L.LB.splitStack(61.2, cable), { pin: 61.2, add: [] }, '拆不出来就全算插销');
  // 插销至少插在最轻一格：只挂加片不算一个重量
  assert.deepEqual(L.LB.bracket('pin', 3, use(true)), { lo: 5, hi: 5 });
  assert.equal(L.LB.stepTo('pin', 5, -1, 1, use(true)), 5);
  // 最重一格 50：往上只剩 50 + 1 块、50 + 2 块
  const capped = use(true, { end: 50 });
  assert.deepEqual(L.LB.bracket('pin', 51, capped), { lo: 50, hi: 51.5 });
  assert.deepEqual(L.LB.bracket('pin', 80, capped), { lo: 53, hi: 53 });
  assert.equal(L.LB.stepTo('pin', 53, 1, 1, capped), 53);
  // 馆的加片换到这台的单位按实重换算；块数存的是开关
  assert.deepEqual(L.LB.addonIn({ v: 1.25, u: 'kg', n: 2 }, 2, 'lbs'), { each: 2.75, max: 2, on: true });
  assert.deepEqual(L.LB.addonIn({ v: 1.25, u: 'kg', n: 2 }, 0, 'kg'), { each: 1.25, max: 2, on: false });
  assert.equal(L.LB.addonIn(undefined, 1, 'lbs'), undefined);
});

// ── 一台器械换单位 / 关设置时收掉白加的台 ──────────────────
/** 去掉换单位前那份（IncSpec.was）：换算值照旧比，记没记 was 由往返那条管 */
const noWas = ({ was: _w, ...rest }) => rest;
t('换这一台的单位：最轻一格没单独设过（＝一档）跟新的一档走，不出现「11 + 10 lb」；设过的按实重换算；最重一格照换', () => {
  assert.deepEqual(noWas(L.LB.rigInUnit({ v: 5, u: 'kg', s: 5 }, 'lbs')), { v: 10, u: 'lbs', s: undefined, e: undefined });
  assert.deepEqual(noWas(L.LB.rigInUnit({ v: 5, u: 'kg' }, 'lbs')), { v: 10, u: 'lbs', s: undefined, e: undefined });
  assert.deepEqual(noWas(L.LB.rigInUnit({ v: 2.5, u: 'kg', s: 5, e: 50 }, 'lbs')), { v: 5, u: 'lbs', s: 11, e: 110.25 });
  assert.deepEqual(noWas(L.LB.rigInUnit({ v: 5, u: 'lbs', s: 12.5 }, 'kg')), { v: 2.5, u: 'kg', s: 5.65, e: undefined });
});
// 防：换单位只做单向换算（吸到最近的档位），换过去再换回来回不到原值
t('换这一台的单位再换回：中间没改过就原样还原（12.5 起每格 5、每格 15、最重 200……）；改过的按改过的换算（上架审查 C48）', () => {
  const clean = x => Object.fromEntries(Object.entries(noWas(x)).filter(([, v]) => v !== undefined));
  const specs = [
    { v: 5, u: 'lbs', s: 12.5 }, { v: 15, u: 'lbs' }, { v: 5, u: 'lbs', s: 12.5, e: 200 },
    { v: 15, u: 'kg' }, { v: 20, u: 'kg' }, { v: 1, u: 'kg', s: 3 }, { v: 2.5, u: 'kg', s: 5, e: 50 },
  ];
  for (const c of specs) {
    const back = L.LB.rigInUnit(L.LB.rigInUnit(c, c.u === 'kg' ? 'lbs' : 'kg'), c.u);
    assert.deepEqual(clean(back), c, JSON.stringify(c));
    assert.equal(back.was, undefined, '还原出来的不再挂着 was');
  }
  // 记下的只有刻度字段：台的 id / 名字不能进 was（馆档案「存的形式」会把补丁铺到每一台刻度一样的上）
  assert.deepEqual(L.LB.rigInUnit({ id: 'r1', n: '左边', v: 15, u: 'lbs' }, 'kg').was, { v: 15, u: 'lbs' });
  // 换过去之后把每格改成 10 kg 再换回：按改过的换算（20 lb、起始按实重），不拿旧的那份盖掉
  const edited = { ...L.LB.rigInUnit({ v: 5, u: 'lbs', s: 12.5 }, 'kg'), v: 10 };
  const back = L.LB.rigInUnit(edited, 'lbs');
  assert.equal(back.v, 20);
  assert.notEqual(back.s, 12.5);
});

t('关设置时收台：只收「＋」出来、没起名、和默认或前面某台一模一样的；选着它的改指那一台；配重片没设最轻一格按一档比', () => {
  const def = { v: 5, u: 'kg' };
  const a = { id: 'a', v: 5, u: 'kg', s: 5 };
  const b = { id: 'b', v: 10, u: 'lbs' };
  const b2 = { id: 'b2', v: 10, u: 'lbs', s: 10 };
  const named = { id: 'n', v: 5, u: 'kg', s: 5, n: '左边' };
  const fresh = new Set(['a', 'b2', 'n']);
  assert.deepEqual(L.LB.dropTwins([a, b, b2, named], fresh, def, 'b2', true), { list: [b, named], pick: 'b' });
  assert.deepEqual(L.LB.dropTwins([a], fresh, def, 'a', true), { list: [], pick: '' });
  // 不是这次加的（别的动作可能选着它）不动
  assert.deepEqual(L.LB.dropTwins([a, b, b2], new Set(), def, 'a', true), { list: [a, b, b2], pick: 'a' });
  // 改过刻度的留着
  const a2 = { ...a, v: 2.5 };
  assert.deepEqual(L.LB.dropTwins([a2], fresh, def, 'a', true), { list: [a2], pick: 'a' });
  // 不是配重片：没有最轻一格，s 不补
  assert.deepEqual(L.LB.dropTwins([{ id: 'a', v: 2.5, u: 'kg' }], fresh, { v: 2.5, u: 'kg' }, 'a', false), { list: [], pick: '' });
});

// ── 存的台只列器材还在的 ──────────────────────────────
// 防：删掉的器材存的台在馆档案里显示成原始 id（F-08）
t('馆档案 · 「存的台」只列器材还在的键：已删器材的键（含「~画法」键）不列，数据不删', () => {
  const r = id => ({ id, v: 10, u: 'kg' });
  const all = { 'A|ct_gone': [r('1')], 'A|ct_gone~pair': [r('2')], 'A|ct_live': [r('3')], 'A|tagMachine~fixed': [r('4')], 'A|~pair': [r('5')] };
  const live = eq => eq !== 'ct_gone';
  assert.deepEqual(L.LB.otherRigGroups(all, 'A', new Set(), live).map(g => g.key).sort(), ['A|ct_live', 'A|tagMachine~fixed', 'A|~pair']);
});

// ── 带不带正负只看阻力（上架审查 F-02 / F-01 / F-07）──────────────────────────
{
  const builtin = id => L.DEFAULT_EXERCISES.find(d => d.id === id);
  const signedOf = (def, own = null) => {
    const eq = own?.equipment ?? def.equipment ?? '';
    return L.LD.signedLoadIn(def, own, L.A.effectiveResistance(eq, own ? own.resistance : def.resistance, []));
  };

  // 防：配重片的读数存成「负重 +40」，不估 1RM、器械纪录不分馆，还冒出假的负重纪录
  t('内置自重动作改成固定器械 + 配重片后不带正负；没动过的照样带', () => {
    for (const id of ['chest_dip', 'pushup', 'pu_weighted']) {
      assert.equal(signedOf(builtin(id)), true, id);
      assert.equal(signedOf({ ...builtin(id), equipment: 'tagMachine' }), false, `${id} 改器材`);
    }
    assert.equal(signedOf(builtin('pu_weighted'), { equipment: 'tagMachine', resistance: 'stack' }), false, '辅助器械做法');
    // 改成无器材（不计重）也不带：内置定义上另存过一份「自重类型」，俯卧撑改完还带、悬垂举腿不带
    for (const id of ['chest_dip', 'pushup', 'pu_weighted']) assert.equal(signedOf({ ...builtin(id), equipment: '', resistance: 'none' }), false, `${id} 无器材`);
  });

  // 防：卡上旧的「负重」标记压过阻力（加重引体的器械做法照样带号）；反过来把旧的辅助当成加重
  t('卡上的旧标记：只有辅助还算数（读旧记录），「负重」不再让卡带号', () => {
    assert.equal(L.LD.usesSignedLoad({ instanceConfig: { bodyweightMode: 'weighted' } }, false), false);
    assert.equal(L.LD.usesSignedLoad({ instanceConfig: { bodyweightMode: 'assisted' } }, false), true);
    assert.equal(L.LD.usesSignedLoad({}, true), true);
  });

  // 防：buildExercise 不再把旧标记抄到新卡上以后，整场一个号的旧辅助记录铺成加重
  t('整场一个号的旧记录抄进新卡前，号落到每一组上', () => {
    const sets = [{ id: 'a', weight: 20, reps: 5 }, { id: 'b', weight: 5, reps: 5, bodyweightMode: 'weighted' }, { id: 'c', weight: 0, reps: 9 }];
    assert.deepEqual(L.LD.signedSetsOf({ instanceConfig: { bodyweightMode: 'assisted' }, sets }).map(s => s.bodyweightMode), ['assisted', 'weighted', undefined]);
    assert.equal(L.LD.signedSetsOf({ sets }), sets);
  });

  // 防：计划里排的「辅助 50」在改成配重片的卡上铺成辅助（按 0 入册）
  t('按计划开练：不带正负的卡不抄计划里的号，看到 50 就是 50', () => {
    const plan = [{ id: 'p0', weight: 50, reps: 8, bodyweightMode: 'assisted', subSets: [{ id: 'p0_sub0', weight: 40, reps: 6, bodyweightMode: 'assisted' }] }];
    const card = { ...ex1, id: 'card' };
    const [plain] = L.PB.planCardSets(plan, card, null, undefined, ['weight', 'reps'], false);
    assert.deepEqual([plain.weight, plain.bodyweightMode, plain.subSets[0].weight, plain.subSets[0].bodyweightMode], [50, undefined, 40, undefined]);
    const [signed] = L.PB.planCardSets(plan, card, null, undefined, ['weight', 'reps'], true);
    assert.deepEqual([signed.bodyweightMode, signed.subSets[0].bodyweightMode], ['assisted', 'assisted']);
  });

  // 防：辅助类动作改成配重片后，辅助组被截成 0，「−10 kg」的目标被判已达成
  t('带号的目标绑的动作现在不带正负：需要重设，不判达成、不算进度', () => {
    const lifts = [goalLift([[20, 0, 8], [3, 0, 8]])];
    const v = viewOf(goalOf({ targetValue: -10 }), { lifts });
    assert.deepEqual([v.resign, v.done, v.achievedAt, v.current], [true, false, null, null]);
    assert.equal(L.G.orderGoals([goalOf({ targetValue: -10 })], [], () => v.achievedAt).achieved.length, 0);
    assert.equal(viewOf(goalOf({ targetValue: 0 }), { lifts: [], inLibrary: () => true, signedUnlogged: () => false }).resign, true, '还没练过的同样');
    assert.equal(viewOf(goalOf({ targetValue: 0 }), { lifts: [], inLibrary: () => true, signedUnlogged: () => true }).resign, undefined);
    assert.equal(viewOf(goalOf({ targetValue: 10 }), { lifts }).resign, undefined, '正数目标两种记法下是同一个意思');
  });
}

// ── 改值入口收口（上架审查 A-02 / A-07 / A-08 / B-03）─────────────
{
  const card = sets => [{ id: 'e', name: '卧推', category: 'STRENGTH', sets }];
  const ref = id => ({ exId: 'e', setId: id });

  // 防 A-02：时长弹窗不带动后面的组、能存超过一天、没改也记一笔
  t('时长弹窗确认：跟横拖同一个带动开关、夹在一天以内、同值原样返回', () => {
    const exs = card(['a', 'b', 'c'].map(id => ({ id, weight: 0, reps: 0, duration: 60, ghost: true })));
    const on = new Set(['duration']);
    const durations = x => x[0].sets.map(s => s.duration);
    assert.deepEqual(durations(L.SW.writeDuration(exs, ref('a'), 90, on)), [90, 90, 90]);
    assert.deepEqual(durations(L.SW.writeDuration(exs, ref('a'), 90, new Set())), [90, 60, 60]);
    assert.equal(L.SW.writeDuration(exs, ref('a'), 99999, new Set())[0].sets[0].duration, 86399);
    assert.equal(L.SW.writeDuration(exs, ref('b'), 60, on), exs);
  });

  // 防 A-08：走不动的键照样亮着（按了记一笔空改动）；超过上限的旧值按「+」反而变轻
  t('± 一档：走不动时步长是 0；超过上限的旧值只拦上行', () => {
    const bar = L.makeRounder({ kind: 'plates' }, 'kg', { unit: 'kg', plates: [20, 10, 5, 2.5, 1.25], bar: 20, inc: 2.5 }, false);
    assert.equal(L.SS.stepShown(20, -1, bar, 5, false, 'kg'), 0, '空杠往下走不动');
    assert.ok(L.SS.stepShown(20, 1, bar, 5, false, 'kg') > 0);
    assert.equal(L.SS.stepShown(0, -1, null, 5, false, 'kg'), 0, '0 往下走不动');
    assert.equal(L.SS.stepShown(0, -1, null, 5, true, 'kg'), 5, '带正负的能走到辅助');
    const shown = L.SW.shownWeight(500, 1, 'lbs');
    assert.equal(L.SS.bumpShown(shown, 1, null, 5, false, 'lbs'), shown);
    assert.equal(L.SS.stepShown(shown, 1, null, 5, false, 'lbs'), 0);
    assert.equal(L.SS.bumpShown(shown, -1, null, 5, false, 'lbs'), Math.round((shown - 5) * 100) / 100);
    assert.ok(L.SW.weightFromShown(shown - 1, 'lbs', null, false, shown).weight > 499, '往下改一点不能被夹回上限');
    assert.equal(L.SW.weightFromShown(shown + 50, 'lbs', null, false, shown).weight, L.SW.weightFromShown(shown, 'lbs', null, false, shown).weight, '上行拦在原值');
    assert.equal(L.SW.shownWeight(L.SW.weightFromShown(1200, 'lbs', null, false).weight, 1, 'lbs'), 1100, '没超过的照旧夹在上限');
  });

  // 防 A-07：距离 / 速度能存负数
  t('距离、速度不写负数', () => {
    assert.equal(L.distFromDisplay('distance', -3), 0);
    assert.equal(L.distFromDisplay('speed', -1), 0);
    assert.equal(L.distFromDisplay('custom_x', -2), -2);
  });

  // 防 B-03：点「改成能挂的」时别的组自己的递减档被冻住，和母组的差值变了
  t('改成能挂的：别的组的递减档跟着母组平移、差值不变且能挂，后面的组不被再带一次', () => {
    const r = L.makeRounder({ kind: 'plates' }, 'kg', { unit: 'kg', plates: [20, 10, 5, 2.5], bar: 20, inc: 5 }, false);
    const set = id => ({ id, weight: 61.25, reps: 5, ghost: true, subSets: [{ id: `${id}d`, weight: 51.25, reps: 5 }] });
    let exs = card([set('a'), set('b'), set('c')]);
    const writes = L.SW.snapOthers(exs[0].sets, 0, 60 - 61.25, s => L.SW.shownWeight(s.weight, 1, 'kg'), 'kg', r, false);
    assert.equal(writes.length, 2);
    exs = L.applySetUpdate(exs, ref('b'), writes[0].patch, () => r.snapKg, new Set(['weight']));
    assert.deepEqual([exs[0].sets[1].weight, exs[0].sets[1].subSets[0].weight], [60, 50]);
    assert.equal(exs[0].sets[2].weight, 61.25, '后面的组由它自己那一笔写');
  });
}

// 防 F-13：动作改成带正负后补记旧组的号 —— 只动这个动作做过的、没号的、有重量的组
t('改成带正负：旧组补号只动命中的动作，底稿 / 已有号 / 0 重量不动，再跑一次没有变化', () => {
  const s = (id, weight, more = {}) => ({ id, weight, reps: 5, ...more });
  const w = (id, name, sets, more = {}) => ({ id, exercises: [{ id: `${id}e`, name, sets, ...more }] });
  const rows = [
    w('a', '引体向上', [
      s('1', 20, { subSets: [s('d', 10), s('z', 0), s('w', 5, { bodyweightMode: 'weighted' })] }),
      s('2', 0),
      s('3', 15, { bodyweightMode: 'weighted' }),
      s('4', 15, { ghost: true }),
      s('5', 0, { subSets: [s('d5', 10)] }),
    ]),
    w('b', '卧推', [s('6', 60)]),
    w('c', '引体向上', [s('7', 20)], { instanceConfig: { bodyweightMode: 'assisted' } }),
  ];
  const hit = ex => ex.name === '引体向上';
  const out = L.LD.signLegacySets(rows, hit, 'assisted');
  assert.deepEqual(out.rows.map(r => r.id), ['a']);
  assert.equal(out.sets, 2);
  const got = out.rows[0].exercises[0].sets;
  assert.deepEqual(got.map(x => x.bodyweightMode), ['assisted', undefined, 'weighted', undefined, undefined]);
  assert.deepEqual(got[0].subSets.map(x => x.bodyweightMode), ['assisted', undefined, 'weighted']);
  assert.equal(got[4].subSets[0].bodyweightMode, 'assisted');
  assert.equal(got[0].weight, 20, '数本身不动');
  assert.deepEqual(L.LD.signLegacySets(out.rows, hit, 'weighted'), { rows: [], sets: 0 });
});

// 防 G-10：kg 片馆里 lb 刻度的辅助器械，一档被换成 4.54 kg 再吸到 5 kg 格上
t('辅助器械的单位跟这个馆固定器械一档：辅助卡按它建格，负重卡照旧按片子单位', () => {
  const gym = { ...L.LB.defaultProfile('kg'), machine: { v: 10, u: 'lbs' } };
  const info = { kind: 'signed', stack: 'machine', equipment: 'tagMachine' };
  const set = (weight, bodyweightMode) => ({ id: 's', weight, reps: 8, bodyweightMode });
  const unit = (sets, more = {}, i = info, ov) => L.cardUnitOf(i, gym, ov, { sets, ...more }, 'kg');
  const lbKg = 0.45359237;
  assert.equal(unit([set(80 * lbKg, 'assisted')]), 'lbs');
  assert.equal(unit([set(20, undefined)], { instanceConfig: { bodyweightMode: 'assisted' } }), 'lbs', '旧记录整卡一个号');
  assert.equal(unit([set(0, 'normal')]), 'lbs', '辅助器械还没填数');
  assert.equal(unit([set(0, 'normal')], {}, { kind: 'signed', stack: 'machine' }), 'kg', '单杠引体没填数');
  assert.equal(unit([set(10, 'weighted')]), 'kg');
  assert.equal(unit([set(20, 'assisted'), set(5, 'weighted')]), 'kg', '过了自重那一头挂的是片子');
  assert.equal(unit([set(20, 'assisted')], {}, info, { v: 2.5, u: 'kg' }), 'kg', '这一台单独设的优先');

  const u = unit([set(80 * lbKg, 'assisted')]);
  const r = L.makeRounder(info, u, { unit: u, plates: L.LB.platesIn(gym, u), bar: 0, inc: L.LB.incIn(gym.machine, u), start: 0 }, true);
  assert.equal(r.stepD(-80), 10);
  assert.equal(r.stepToD(-80, 1), -70);
  assert.ok(r.loadableD(-80));
  assert.ok(Math.abs(r.toD(r.snapKg(r.kgOfD(-80))) + 80) < 0.01, '−80 lb 在格子上，取整不动');
});

// ── 删台、练过的馆、没动过的底稿 ──────────────────────────────
t('删台前数谁在用：别的动作自己选的算数、眼下这张卡不算；龙门架「上次选的」另记（没选过的跟着它）', () => {
  // 防的错：G-02 只给配重片数「别的动作在用」，哑铃台两个动作在用也直接删、一句话不说
  const picks = { '铁馆|bp_dumbbell|': 'r1', '铁馆|ohp_dumbbell|': 'r1', '铁馆|~cable': 'c1', '铁馆|fly|': 'c1', '家|bp_dumbbell|': 'r1' };
  assert.deepEqual(L.LB.rigUsers(picks, '铁馆', 'r1', '铁馆|bp_dumbbell|'), { count: 1, cable: false });
  assert.deepEqual(L.LB.rigUsers(picks, '铁馆', 'r1'), { count: 2, cable: false });
  assert.deepEqual(L.LB.rigUsers(picks, '铁馆', 'c1', '铁馆|fly|'), { count: 0, cable: true });
  assert.deepEqual(L.LB.rigUsers(picks, '铁馆', 'x'), { count: 0, cable: false });
});

t('练过的馆：正在练的这场的馆也算；空工作台、已结束的不另算', () => {
  // 防的错：G-03 首场还在练的馆当成没练过，能直接删掉
  const done = [{ gym: '乙', exercises: [] }];
  const live = (more = {}) => ({ gym: '甲', exercises: [{ id: 'e' }], ...more });
  assert.deepEqual(L.GY.usedGyms(done, live()), ['甲', '乙']);
  assert.deepEqual(L.GY.usedGyms(done, live({ exercises: [] })), ['乙']);
  assert.deepEqual(L.GY.usedGyms(done, live({ finishedAt: 'x' })), ['乙']);
  assert.deepEqual(L.GY.usedGyms(done, undefined), ['乙']);
});

t('借来的底稿（换做法没练过、checkWeight）同馆同片也按新器材取整、不写 prefillRef（B38 A-03）', () => {
  // 防的错：keepOf 把借来的当成同做法原样抄，杠铃做法上 24 kg 的哑铃重量挂不出来还不提醒取整
  const { bar } = kgRounders();
  const borrowed = [{ ...lastSet(24)[0], checkWeight: true, subSets: [{ id: 'd', weight: 21, reps: 6 }] }];
  const [s] = L.roundPrefill(borrowed, exAtA, bar, 'A');
  assert.equal(s.weight, 25, '24 吸到杠铃能挂的 25');
  assert.equal(s.prefillRef, undefined);
  assert.equal(s.subSets[0].prefillRef, undefined);
  assert.equal(s.checkWeight, true);
  const [own] = L.roundPrefill(lastSet(24), exAtA, bar, 'A');
  assert.deepEqual([own.weight, own.prefillRef.keep], [24, true], '自己做法的上次照旧原样抄');
});
t('没动过的底稿卡（B38 B-02）：手加过组、来自计划的卡不算，换馆 / 换区不重铺它', () => {
  // 防的错：加过组的卡、计划编辑页铺出的目标行被当成「全是没动过的底稿」整套换掉
  const d = id => ({ id, weight: 60, reps: 8, ghost: true });
  assert.equal(L.isPristineDraftCard([d('a'), d('b')]), true);
  assert.equal(L.isPristineDraftCard([d('a'), { ...d('b'), added: true }]), false);
  assert.equal(L.isPristineDraftCard([{ ...d('a'), fromPlan: true }]), false);
  assert.equal(L.isPristineDraftCard([{ ...d('a'), prefillRef: { kg: 60, unit: 'kg', plan: true } }]), false);
});
