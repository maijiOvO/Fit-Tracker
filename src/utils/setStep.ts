import type { ExRounder } from '../hooks/useLoadRounder';
import type { PlateUnit } from './plates';
import { r2 } from './format';
import { clampLoadD } from './load';

/**
 * 选中组操作条（−/+ 一档、递减一档）的纯计算。都在【显示单位、带符号】的数上做：
 * 辅助为负、自重 0、负重为正，所以带正负的负荷能从 −5 走到 0 再走到 +5。
 * 组行（SetCapsule 长按组号 / 「再加一档」）和底栏上方的操作条（SetActionStrip）共用这一份。
 */

/**
 * 换算残留：显示值不是 0.5 的倍数（kg↔lbs 换算出来的 132.28、61.24）。
 * 62.5、132.5 这种用户自己定的半档不算。
 */
export const isResidue = (v: number) => Math.abs(v * 2 - Math.round(v * 2)) > 1e-6;

/**
 * − / + 一档：有馆档案的器材走这个馆这件器材的一档（第一下先吸到那个方向最近能挂的）；
 * 纯数字的动作走首选项的步长（默认 5），换算残留不取整。普通重量下限 0，带正负的负荷可以跨过 0。
 * 走不动（到了下限、空杠、上限）原样返回，不会反着走。
 */
export function bumpShown(shown: number, dir: 1 | -1, rounder: ExRounder | null | undefined, weightStep: number, signed: boolean, unit: PlateUnit): number {
  const next = rounder ? rounder.stepToD(shown, dir) : r2(shown + dir * weightStep);
  const kept = clampLoadD(next, unit, signed, shown);
  return (kept - shown) * dir > 1e-6 ? kept : shown;
}

/**
 * 键上写的步长，按方向各算：带正负的在 0 上往下走的是辅助一档、往上走的是最小一片，两边不一样。
 * 不在格子上（换算残留）时写这件器材的一档，不写「离格子还差多少」。0＝这个方向走不动（操作条上那颗键变灰）。
 */
export function stepShown(shown: number, dir: 1 | -1, rounder: ExRounder | null | undefined, weightStep: number, signed: boolean, unit: PlateUnit): number {
  if (bumpShown(shown, dir, rounder, weightStep, signed, unit) === shown) return 0;
  if (!rounder) return weightStep;
  const moved = Math.abs(rounder.stepToD(shown, dir) - shown);
  return r2(rounder.loadableD(shown) && moved > 0 ? moved : rounder.stepD(shown) || weightStep);
}

/**
 * 加一档子组（递减 dir = −1 / 递增 dir = 1）的重量，从【上一行】（最后一档，没有就是母组）走「递减每档」
 *（首选项，默认 5，按这张卡的单位：磅就 5 磅、公斤就 5 公斤，2026-11-18 用户定）：
 * 有馆档案的器材走完再吸到最近能挂的（每格比它粗、吸回原处时按能挂的下一个走）；已经是最轻一档的不降到 0，和上一档一样。
 * 以前有馆档案的只减一格，每格 2.5 的器材一档只降 2.5。纯数字的动作上一行是换算残留（132.28）先取整再走。
 */
export function nextDropShown(prevShown: number, dir: 1 | -1, rounder: ExRounder | null | undefined, dropStep: number, signed: boolean): number {
  let next: number;
  if (rounder) {
    next = rounder.snapD(prevShown + dir * dropStep);
    // 吸回了原处（空杠再往下、片子太粗）：按「能挂的下一个」走
    if (Math.abs(next - prevShown) < 0.01) next = rounder.stepToD(prevShown, dir);
    // 已经是最轻的一档（哑铃最小那对、空杠）：不降到 0，和上一档一样，自己再改
    if (!signed && next <= 0 && prevShown > 0) next = prevShown;
  } else {
    const base = isResidue(prevShown) ? (dir < 0 ? Math.floor(prevShown) : Math.ceil(prevShown)) : prevShown;
    next = base + dir * dropStep;
  }
  return signed ? next : Math.max(0, next);
}

/** 单组时长的上限（秒）：一天以内。组行横拖和时长弹窗共用 */
export const DURATION_MAX = 86399;

/** 时长格换档的分界：这以内一档 5 秒（平板支撑这类按秒数的），以上一档 1 分钟（跑步机这类按分钟数的） */
const DURATION_COARSE_FROM = 600;

/**
 * 时长格横拖一档（秒）。不在档上的值第一下先吸到那个方向最近的一档；
 * 5 秒档往上不越过分界（9:55 甩两档停在 10:00，不落到 10:05 这种分钟档上没有的数）。mult＝甩起来的倍数。
 */
export function durationStep(sec: number, dir: 1 | -1, mult: number): number {
  const unit = (dir > 0 ? sec >= DURATION_COARSE_FROM : sec > DURATION_COARSE_FROM) ? 60 : 5;
  if (sec % unit !== 0) return (dir > 0 ? Math.ceil(sec / unit) : Math.floor(sec / unit)) * unit;
  const next = Math.max(0, sec + dir * unit * mult);
  return sec < DURATION_COARSE_FROM ? Math.min(next, DURATION_COARSE_FROM) : next;
}
