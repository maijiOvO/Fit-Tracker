/**
 * 把显示的重量写回一组：组行（SetCapsule）、底栏操作条（SetActionStrip）、大图拖动（ExerciseCard）共用一份，
 * 显示 ⇄ 存储的口径和 touched 的键表只在这里改。
 */
import type { Exercise, SetLog, SubSetLog } from '../../types';
import { KG_TO_LBS } from '../constants';
import type { ExRounder } from '../hooks/useLoadRounder';
import type { PlateUnit } from './plates';
import { parseTypedNum, parseWeight, unitText } from './format';
import { trimNum } from './liftDisplay';
import { clampLoadD, fromSignedKg, loadCapD } from './load';
import { isTouchKey } from './setValues';
import { DURATION_MAX, nextDropShown } from './setStep';
import { applySetUpdate, carrySign, type RowRef, type SetUpdate } from './workbench';

/** 一组的重量按显示单位写：两位小数、去尾零（体重用的是 format.formatBodyWeight，一位小数） */
export function formatLoad(kg: number, targetUnit: PlateUnit): string {
  const v = targetUnit === 'lbs' ? kg * KG_TO_LBS : kg;
  return v.toFixed(2).replace(/\.?0+$/, '');
}

/**
 * 换算预览（2026-11-16 用户定）：卡按器械单位写（useLoadRounder.cardUnitOf）、顶栏选的是另一种单位时，
 * 重量下面的小字「= 110.2 lb」。一位小数——只是给人看个大概，卡上的数和加减仍按器械单位。同单位 / 没填重量＝''。
 */
export function altLoadLabel(kg: number, cardUnit: string, shownUnit: string, word = ''): string {
  if (cardUnit === shownUnit || !(kg > 0)) return '';
  return `= ${word && `${word} `}${trimNum(shownUnit === 'lbs' ? kg * KG_TO_LBS : kg)} ${unitText(shownUnit)}`;
}

/**
 * 带正负的重量用文字写，不用 ± 号（2026-12-08 用户定）：负＝辅助、正＝负重、0＝自重。卡面、底栏、换算小字、导入确认页共用。
 * sign 只看正负。
 */
export const loadWord = (sign: number, isCn: boolean): string =>
  sign < 0 ? (isCn ? '辅助' : 'Assisted') : sign > 0 ? (isCn ? '负重' : 'Weighted') : isCn ? '自重' : 'Bodyweight';

/** shown＝显示单位下的带符号数：「辅助 30 kg」。不给 unit 就不带单位 */
export function signedLoadText(shown: number, isCn: boolean, unit?: string): string {
  if (!shown) return loadWord(0, isCn);
  return `${loadWord(shown, isCn)} ${Math.abs(shown)}${unit ? ` ${unitText(unit)}` : ''}`;
}

/**
 * 一组（或它的一档递减，给 parent）的号，组行、操作条、大图共用：写了辅助 / 负重按它；没写的，递减档跟母组、
 * 母组往卡上找（0 的组沿用上一组，workbench.carrySign）。signedCard：带正负的卡；不带正负传 null，一律正数。
 */
export function rowSign(signedCard: Exercise | null, x: SetLog | SubSetLog, parent?: SetLog): -1 | 1 {
  if (!signedCard) return 1;
  if (x.bodyweightMode === 'assisted') return -1;
  if (x.bodyweightMode === 'weighted') return 1;
  return parent ? rowSign(signedCard, parent) : carrySign(signedCard, x as SetLog);
}

/** 重量格横拖的上下限（显示单位）：到重量上限为止，已经超过的不往回夹；带正负的能拖过 0 */
export function scrubRange(shown: number, unit: PlateUnit, signed: boolean): { max: number; min?: number } {
  const max = Math.max(loadCapD(unit, signed), Math.abs(shown));
  return signed ? { max, min: -max } : { max };
}

/** 存储（kg，非负）→ 显示单位下的带符号数 */
export const shownWeight = (kg: number, sign: -1 | 1, unit: PlateUnit): number =>
  sign * Number(formatLoad(Number(kg) || 0, unit));

/**
 * 显示单位下的带符号数 → 写回一组的字段。写入前按显示单位夹在重量上限内（多按一个 0 就是一条假纪录）；
 * 有取整器的存格子的精确 kg（显示的两位小数换回去会差一点，见 ExRounder.kgOfD）。
 * 同时记下这一组挂的是哪种片：有馆档案的器材按这个馆的片子（审查 A8），纯数字的动作按显示单位。
 * from：横拖、± 这类在原数上改的传改之前的显示值（clampLoadD）。
 */
export function weightFromShown(
  raw: number,
  unit: PlateUnit,
  rounder: ExRounder | null | undefined,
  signed: boolean,
  from?: number,
): Pick<SetLog, 'weight' | 'plateUnit' | 'bodyweightMode'> {
  const v = clampLoadD(raw, unit, signed, from);
  const weight = rounder ? Math.abs(rounder.kgOfD(v)) : parseWeight(Math.abs(v), unit);
  const plateUnit: SetLog['plateUnit'] = rounder ? rounder.unit : unit;
  // 不带正负的卡写的是普通重量：清掉从底稿抄来的旧辅助号，不然纪录一直按 0 比（审查 gap-2#5）
  if (!signed) return { weight, plateUnit, bodyweightMode: undefined };
  return { weight, plateUnit, bodyweightMode: v < 0 ? 'assisted' : v > 0 ? 'weighted' : 'normal' };
}

/**
 * 「改回上次」的默认值（带符号 kg）：上次（或计划）的重量按今天的馆取整；同馆同片原样抄的（prefillRef.keep）就是原数。这一组现在的重量和它、和上次的原数
 * 都不一样才给，否则 undefined —— 换算的零头、切过单位后没取整的同一个重量（60 kg 显示成 132.28 lb）不算改过。
 * 组行的「上次 x」小字和卡片左下角的「改回上次」共用这一份。
 */
export function restoreKgOf(set: SetLog, sign: -1 | 1, unit: PlateUnit, snapKg?: (kg: number) => number): number | undefined {
  const ref = set.prefillRef;
  if (!ref || !(Math.abs(ref.kg) > 0)) return undefined;
  // 同馆同片原样抄的（keep）默认值就是原数，不取整
  const defKg = snapKg && ref.keep !== true ? snapKg(ref.kg) : ref.kg;
  const curD = shownWeight(Number(set.weight) || 0, sign, unit);
  const offBy = (kg: number) => Math.abs(shownWeight(Math.abs(kg), kg < 0 ? -1 : 1, unit) - curD) >= 0.01;
  return offBy(defKg) && offBy(ref.kg) ? defKg : undefined;
}

/** 把一组的重量改回 kg（restoreKgOf 给的）：顺手撤掉「改过重量」，格子回到底稿的墨色 */
export function restoreUpdate(set: SetLog, kg: number, signed: boolean): Partial<SetLog> {
  const w = signed ? fromSignedKg(kg) : { weight: Math.abs(kg), bodyweightMode: undefined };
  if (!set.touched?.weight) return w;
  const { weight: _w, bodyweightMode: _b, ...touched } = set.touched;
  return { ...w, touched };
}

/**
 * 重量格打字的一键（组行和递减档共用）。sign 是聚焦那一刻这一组的号（调用方记下，上架审查 C37）：
 * 原来每一键按「当前」的号乘 —— 清空那一下组变成 0、号变成 normal，下一键改按上一组 / 默认的号补，辅助 20 改 25 存成负重 25。
 * 打正数乘 sign，打负数就是辅助；空串算 0；打到一半不是完整的数（'-'、'1.2.3'）返回 null，这一键不写。上限照旧由 weightFromShown 夹。
 */
export function typedWeight(
  text: string,
  sign: -1 | 1,
  unit: PlateUnit,
  rounder: ExRounder | null | undefined,
  signed: boolean,
): Pick<SetLog, 'weight' | 'plateUnit' | 'bodyweightMode'> | null {
  const n = text.trim() === '' ? 0 : parseTypedNum(text);
  if (n === null) return null;
  const v = signed && n >= 0 ? n * sign : n;
  return weightFromShown(signed ? v : Math.max(0, v), unit, rounder, signed);
}

/**
 * 重量以外的格子打字的一键（显示单位下的数）：null＝打到一半，这一键不写。
 * 自建项清空＝没记（undefined）：越小越好的项记 0 算成绩，清空存成 0 就成了永远破不了的纪录。
 */
export function typedValue(metric: string, text: string): number | undefined | null {
  if (text.trim() !== '') return parseTypedNum(text);
  return metric.startsWith('custom_') ? undefined : 0;
}

/**
 * 手动加的一档递减（dir −1）/ 递增（1），长按组号和操作条共用：从上一行（最后一档，没有就是母组）走一档，次数跟上一行。
 * 关着的重量 / 次数写 0，不藏进组里入册。只算出这一档，写入（记 touched）归调用方。
 */
export function nextSubSet(
  set: SetLog,
  dir: -1 | 1,
  o: { signedCard: Exercise | null; metrics: string[]; unit: PlateUnit; rounder: ExRounder | null | undefined; dropStep: number },
): SubSetLog {
  const last = set.subSets?.[set.subSets.length - 1];
  const prev = last ?? set;
  const signed = !!o.signedCard;
  const shown = shownWeight(prev.weight, last ? rowSign(o.signedCard, last, set) : rowSign(o.signedCard, set), o.unit);
  return {
    id: `sub_${Date.now()}`,
    ...(o.metrics.includes('weight') && (shown !== 0 || signed)
      ? weightFromShown(nextDropShown(shown, dir, o.rounder, o.dropStep, signed), o.unit, o.rounder, signed)
      : { weight: 0 }),
    reps: o.metrics.includes('reps') ? Number(prev.reps) || 0 : 0,
  };
}

/**
 * 时长弹窗按「确认」：把总秒数写进这一组，和组行横拖同一口径 —— 一天以内、带不带后面的组看首选项（follow）；
 * 改值只改值，待做行只记 touched、不描实。没改动原样返回（不记撤销步，上架审查 A-02）。
 */
export function writeDuration(exs: Exercise[], r: RowRef, seconds: number, follow: ReadonlySet<string>): Exercise[] {
  const set = exs.find(e => e.id === r.exId)?.sets.find(s => String(s.id) === r.setId);
  const duration = Math.min(DURATION_MAX, Math.max(0, seconds));
  if (!set || duration === (Number(set.duration) || 0)) return exs;
  return applySetUpdate(exs, r, markTouched(set, { duration }), undefined, follow);
}

/**
 * 点「改成能挂的」时别的组怎么写（2026-11-30 用户定）：选中那组挪了 d（显示单位），这张卡里别的挂不整的待做组也挪 d ——
 * 同样重的落到同一格，差值一样的保持差值；挪过去仍挂不整的不动。做完的组不动：那是练的时候记下的数，改了就是改历史（同日用户定）。
 */
export function snapOthers(
  sets: SetLog[],
  focusIdx: number,
  d: number,
  shownOf: (s: SetLog) => number,
  unit: PlateUnit,
  rounder: ExRounder,
  signed: boolean,
): { idx: number; patch: SetUpdate }[] {
  return sets.flatMap((s, idx) => {
    const v = shownOf(s);
    if (idx === focusIdx || !s.ghost || Math.abs(v) < 1e-9 || rounder.loadableD(v)) return [];
    const to = Math.round((v + d) * 100) / 100;
    return rounder.loadableD(to) ? [{ idx, patch: { ...markTouched(s, weightFromShown(to, unit, rounder, signed)), noCarry: true } }] : [];
  });
}

/**
 * 指针下面的组：把这次改到的值字段记进 touched；指针上面的组原样返回。
 * 键表在 setValues.isTouchKey（含速度和自定义记录项）。touched 管格子墨色、递减档「手改过就不跟母组」（workbench.shiftSubs），
 * 也是「这一行动过没有」（setValues.rowEdited）的依据：换做法、换馆重铺时动过的行保留。
 */
export function markTouched<U extends Partial<SetLog>>(set: SetLog, updates: U): U {
  if (!set.ghost) return updates;
  const keys = Object.keys(updates).filter(isTouchKey);
  if (!keys.length) return updates;
  const touched = { ...(set.touched || {}) };
  for (const k of keys) touched[k] = true;
  return { ...updates, touched };
}
