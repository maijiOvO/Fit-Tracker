/**
 * 按「今天这个馆的片子」给一个动作取整 —— docs/design-plates.md §3「馆档案」。
 * 格子按馆的片子单位算，进出按显示单位换算（2026-10-22，审查 A9）。
 *
 * 把馆档案（AppPrefs.gyms）、这个馆这个动作单独设的一档（gymOverrides）、这个动作用的杠（barOf）、
 * 画法（useLoadInfoOf）、带符号负荷、有没有重量这一项，收成一个按动作取用的取整器。
 * 纯数字的动作（含没有重量这一项的）拿到 null：调用方照旧走首选项的步长，什么都不取整。
 *
 * 换算常数和 setWrite.formatLoad 用同一个（2.20462），否则 kg → 显示值 → kg 来回会在等距点上翻转。
 */
import { useCallback } from 'react';
import { KG_TO_LBS } from '../constants';
import { useExercisePrefs } from '../contexts/ExercisePrefsContext';
import { useUserSettingsContext } from '../contexts/UserSettingsContext';
import type { Exercise, SetLog, SubSetLog } from '../../types';
import { gymMachineKey, useLoadInfoOf, type LoadInfo } from './useLoadKind';
import { barWeight, cardSetsUnit, plateUnitOf, type PlateUnit } from '../utils/plates';
import {
  bracket,
  addonIn,
  addonKey,
  cablePickKey,
  endIn,
  gymSpecOf,
  incIn,
  isLoadable,
  machineSpecOf,
  nearest,
  profileIn,
  r2,
  rigKind,
  rigPickOf,
  rigsOf,
  startIn,
  snap,
  stepOf,
  stepTo,
  type GymProfile,
  type IncSpec,
  type LoadCtx,
} from '../utils/loadable';
import { EQ_MACHINE } from '../utils/exerciseAttrs';
import type { ResolvedAppPrefs } from '../../services/appPrefs';
import { fromSignedKg, setSign, signedKg, usesSignedLoad } from '../utils/load';
import { setIsDraft } from '../utils/setValues';
import { reghostForSign } from '../utils/workbench';

const K = KG_TO_LBS;

export interface ExRounder {
  info: LoadInfo;
  /** 这个馆的片子单位（ctx 里的数都按它）；没标馆 / 没设过档案＝显示单位 */
  unit: PlateUnit;
  /** 卡面单位（rounderFor 里恒等于 unit，见 makeRounder）：…D 那几个函数的进出都按它 */
  display: PlateUnit;
  ctx: LoadCtx;
  signed: boolean;
  /** 带符号的 kg ⇄ 显示值 */
  toD: (kg: number) => number;
  fromD: (d: number) => number;
  /** 显示值 → 要存的带符号 kg：落在格子上的存格子的精确值，其余同 fromD */
  kgOfD: (d: number) => number;
  /** 显示值层面的取整 / 一档 / 走一下 / 上下两档 */
  snapD: (d: number) => number;
  loadableD: (d: number) => boolean;
  stepD: (d: number) => number;
  stepToD: (d: number, dir: 1 | -1, mult?: number) => number;
  bracketD: (d: number) => { lo: number; hi: number };
  /** 带符号 kg 层面的取整（自动生成的重量用它） */
  snapKg: (kg: number) => number;
}

/**
 * 返回 rounderFor(ex, gym)：
 *   - gym：这场训练记的馆（WorkoutSession.gym）；没标馆 / 没设过档案 → 标准片 + 常见档位
 */
export type RounderFor = (
  ex: Exercise,
  gym: string | undefined,
  /** 刚存的馆档案（context 里的 appPrefs 还没刷新） */
  gymsOverride?: Record<string, GymProfile>,
  /** 刚存的按动作设置（同上；辅助恢复馆默认那一刻） */
  fresh?: Partial<Pick<ResolvedAppPrefs, 'gymOverrides'>>,
) => ExRounder | null;

export function useLoadRounder(): RounderFor {
  const { unit, appPrefs } = useUserSettingsContext();
  const { barOf, signedLoadOf, getActiveMetrics, resolveName } = useExercisePrefs();
  const infoOf = useLoadInfoOf();
  const gyms = appPrefs.gyms;
  const { gymOverrides, gymTares, gymRigs, gymRigPick, gymAddons, gymAddonPick } = appPrefs;

  return useCallback(
    (ex, gym, gymsOverride, fresh) => {
      const overrides = fresh?.gymOverrides ?? gymOverrides;
      if (!getActiveMetrics(resolveName(ex.name)).includes('weight')) return null;
      const du: PlateUnit = unit === 'lbs' ? 'lbs' : 'kg';
      const signed = usesSignedLoad(ex, signedLoadOf(ex));
      // 带上馆：这台器械在这个馆是插销还是挂片（gymKinds）
      const info = infoOf(ex, signed, gym);
      if (info.kind === 'plain') return null;
      // 格子和卡面按同一个单位（cardUnitOf）：± / 取整落在这个馆挂得出的重量上（审查 A9），顶栏单位不改它
      const profile = gym ? (gymsOverride ?? gyms)[gym] : undefined;
      const okey = gymMachineKey(gym, info);
      // 这一台的刻度：选中的台（这件器材在这个馆存的几台之一）→ 以前按动作单独设的 → 龙门架在这个馆上次选的 → 馆默认
      const pick = okey ? rigPickOf(gymRigPick, okey, cablePickKey(gym, info), !!overrides[okey]).id : undefined;
      const ov = okey ? machineSpecOf(rigsOf(gymRigs, gym, info, pick), pick, overrides[okey]) : undefined;
      const u = cardUnitOf(info, profile, ov, ex, du);
      // 挂片式器械的自重（gymTares）：这一台选了「算进记录」才当空杠算进总重（2026-11-08 用户定），按馆的片子单位换算
      const tspec = okey ? gymTares[okey] : undefined;
      const tare = tspec?.counted ? tareIn(tspec, u) : undefined;
      const prof = profileIn(profile, u);
      const stackInc = ov ? incIn(ov, u) : info.stack === 'cable' ? prof.cable : prof.machine;
      // 配重片的起始（最轻一格）：这台单独设过就用这台的，否则馆的默认（2026-10-20）
      const stackStart = ov ? startIn(ov, u) : info.stack === 'cable' ? prof.cableStart : prof.machineStart;
      const ctx: LoadCtx = {
        unit: u,
        plates: prof.plates,
        bar: barWeight(barOf(ex.name), u),
        inc:
          info.kind === 'pair'
            ? ov ? incIn(ov, u) : prof.dumbbell
            : info.kind === 'bell'
              ? ov ? incIn(ov, u) : prof.kettlebell
              : info.kind === 'fixed'
                ? ov ? incIn(ov, u) : prof.fixedBar
                : stackInc,
        start: info.kind === 'pin' ? stackStart : 0,
        // 最重一格只在存下来的台上（馆默认没有）
        ...(info.kind === 'pin' && ov && endIn(ov, u) > 0 ? { end: endIn(ov, u) } : {}),
        // 加片是馆的，哪种形式都能挂；挂几块按动作记（2026-11-30）
        ...(info.kind === 'pin' && gym && okey && gymAddons[addonKey(gym)] ? { addon: addonIn(gymAddons[addonKey(gym)], gymAddonPick[okey], u) } : {}),
        ...(info.kind === 'loaded' && okey && overrides[oneSideKey(okey)] ? { oneSide: true } : {}),
        ...(tare !== undefined ? { tare } : {}),
      };
      return makeRounder(info, u, ctx, signed);
    },
    [unit, gyms, gymOverrides, gymTares, gymRigs, gymRigPick, gymAddons, gymAddonPick, barOf, signedLoadOf, getActiveMetrics, resolveName, infoOf],
  );
}

/**
 * 一档就是这件器械本身的器材（配重片 / 哑铃 / 壶铃 / 固定杠铃）：一台器械只有一种片，格子按它自己的单位算
 * （2026-10-25 用户定：同一个馆里可以一台 lb 的龙门架、一台 kg 的）——这一台单独设过就是它设的单位，
 * 否则是馆档案里这一类的单位。没设档案＝null。
 * 杠铃、挂片挂的是馆的片子，按馆的片子单位；带正负的见 assistUnitOf。
 */
export function ownUnitOf(
  info: Pick<LoadInfo, 'kind' | 'stack'>,
  profile: GymProfile | undefined,
  ov: IncSpec | undefined,
): PlateUnit | null {
  if (!rigKind(info.kind)) return null;
  if (ov) return ov.u;
  return profile ? gymSpecOf(profile, info.kind, info.stack).u : null;
}

/**
 * 带正负的动作辅助那一半是器械上的插销，单位跟这一台单独设的一档、否则这个馆这类器械的一档（上架审查 G-10：
 * 按片子单位建格时，kg 片馆里 10 lb 一档的辅助器械被吸到 5 kg 格上）。负重那一半挂的是片子：卡上有一组负重就回到片子单位。
 * 还没填数的只有固定器械算辅助（辅助引体机），免得第一下 − 按完单位当场换。
 */
function assistUnitOf(
  info: Pick<LoadInfo, 'kind' | 'stack' | 'equipment'>,
  profile: GymProfile | undefined,
  ov: IncSpec | undefined,
  card: Pick<Exercise, 'sets' | 'instanceConfig'>,
): PlateUnit | null {
  if (info.kind !== 'signed') return null;
  const kgs = (card.sets ?? []).map(s => signedKg(s, card as Exercise));
  if (kgs.some(v => v > 0) || (!kgs.some(v => v < 0) && info.equipment !== EQ_MACHINE)) return null;
  if (ov) return ov.u;
  return profile ? (info.stack === 'cable' ? profile.cable : profile.machine).u : null;
}

/**
 * 这张卡按什么单位写（2026-12-08 作者定的单位总原则：写跟器械和馆，读跟顶栏）：器械自己的单位（ownUnitOf、辅助的 assistUnitOf）→
 * 这个馆的片子单位（杠铃、挂片、负重）→ 没标馆时组上记的片子（cardSetsUnit）→ 顶栏。
 * 组行、插销、配片、± 键、上次参考都按它，格子也按它算；存储照旧是精确 kg。
 * 顶栏是另一种单位时，组行重量下面标一个换算预览（setWrite.altLoadLabel，2026-11-16 用户定）。
 */
export function cardUnitOf(
  info: Pick<LoadInfo, 'kind' | 'stack' | 'equipment'>,
  profile: GymProfile | undefined,
  ov: IncSpec | undefined,
  card: Pick<Exercise, 'sets' | 'instanceConfig'>,
  du: PlateUnit,
): PlateUnit {
  return ownUnitOf(info, profile, ov) ?? assistUnitOf(info, profile, ov, card) ?? profile?.plateUnit ?? cardSetsUnit(card.sets, du);
}

/** 同一个口径给没有取整器的卡（纯数字的动作）：它没有器械，写这个馆的单位 */
export function useCardUnit(): (ex: Exercise, gym: string | undefined) => PlateUnit {
  const { unit, appPrefs } = useUserSettingsContext();
  const rounderFor = useLoadRounder();
  const gyms = appPrefs.gyms;
  return useCallback(
    (ex, gym) =>
      rounderFor(ex, gym)?.unit ?? (gym ? gyms[gym]?.plateUnit : undefined) ?? cardSetsUnit(ex.sets, unit === 'lbs' ? 'lbs' : 'kg'),
    [rounderFor, gyms, unit],
  );
}

/** 单边挂片的开关存在这一台的 gymOverrides 里，键是这一台的键 + '|one'（值 { v: 1 }，删键＝两边挂） */
export const oneSideKey = (machineKey: string) => `${machineKey}|one`;

/** 这一台存的自重（gymTares，带单位）换到馆的片子单位，留一位小数；没填＝undefined */
export function tareIn(spec: IncSpec | undefined, unit: PlateUnit): number | undefined {
  if (!spec) return undefined;
  return Math.round((spec.u === unit ? spec.v : spec.u === 'kg' ? spec.v * K : spec.v / K) * 10) / 10;
}

/**
 * 按画法 / 片子单位 / 这套片和一档造一个取整器（换一档时 withInc 也用它）。
 * u：片子单位（ctx 按它）；du：卡面单位，两者不同时 …D 进来先换成片子单位算、出去再换回。
 * 现在 rounderFor 造出来的两者恒相同（cardUnitOf），不同的那条路和 PlateGlyph.displayConv 的换算只有单元测试走得到。
 */
export function makeRounder(info: LoadInfo, u: PlateUnit, ctx: LoadCtx, signed: boolean, du: PlateUnit = u): ExRounder {
  const toD = (kg: number) => r2(du === 'lbs' ? kg * K : kg);
  const fromD = (d: number) => (du === 'lbs' ? d / K : d);
  const toG = (kg: number) => (u === 'lbs' ? kg * K : kg);
  const fromG = (g: number) => (u === 'lbs' ? g / K : g);
  const k = info.kind;
  // 显示值只留两位小数（49.9 kg），换回片子单位差格子一点点（110.01 lb）：差在显示精度以内就认回那一格。
  // 不认的话 isLoadable 的 0.01 容差判它不在格子上，往一个方向先「吸回」同一格——拖不动 / 只走一下（2026-10-25 用户报）
  const tolG = du === u ? 0 : 0.005 * (u === 'lbs' ? K : 1 / K) + 1e-6;
  const d2g = (d: number) => {
    if (du === u) return d;
    const g = toG(fromD(d));
    // 取格子本身（nearest），不用 snap：snap 对 0.01 以内的数原样返回 139.99，还是差那一点
    const s = nearest(k, g, ctx);
    return Math.abs(s - g) <= tolG ? s : g;
  };
  const g2d = (g: number) => (du === u ? g : toD(fromG(g)));
  return {
    info,
    unit: u,
    display: du,
    ctx,
    signed,
    toD,
    fromD,
    // 写回：在格子上的存格子的精确 kg（110 lb → 49.8952，不是显示的 49.9），不在格子上的（手打的）照显示值换
    kgOfD: d => {
      const g = d2g(d);
      return Math.abs(d) > 1e-9 && isLoadable(k, g, ctx) ? fromG(nearest(k, g, ctx)) : fromD(d);
    },
    snapD: d => g2d(snap(k, d2g(d), ctx)),
    loadableD: d => isLoadable(k, d2g(d), ctx),
    stepD: d => {
      const st = stepOf(k, d2g(d), ctx) ?? 0;
      return du === u ? st : r2(du === 'lbs' ? st * K : st / K);
    },
    stepToD: (d, dir, mult = 1) => g2d(stepTo(k, d2g(d), dir, mult, ctx)),
    bracketD: d => {
      const b = bracket(k, d2g(d), ctx);
      return { lo: g2d(b.lo), hi: g2d(b.hi) };
    },
    // 0 不取整：空着的组（没填数）不能被吸成一根空杠 20 kg / 一档 5 kg
    snapKg: kg => (Math.abs(kg) < 1e-9 ? 0 : fromG(snap(k, toG(kg), ctx))),
  };
}

/** 同一个取整器换形式（⋯ 里改「这台是插销 / 挂片」那一刻，档案还没刷新）：片子和一档 ctx 里都有 */
export function withKind(r: ExRounder, kind: LoadInfo['kind']): ExRounder {
  return makeRounder({ ...r.info, kind }, r.unit, r.ctx, r.signed, r.display);
}

/** 同一个取整器换一档（⋯ 里改「这台器械一档多重」那一刻，档案还没刷新）；起始照旧 */
export function withInc(r: ExRounder, inc: number): ExRounder {
  return makeRounder(r.info, r.unit, { ...r.ctx, inc }, r.signed, r.display);
}

/** 同一个取整器开 / 关单边挂片（大图上拨「单边」那一刻，档案还没刷新） */
export function withOneSide(r: ExRounder, oneSide: boolean): ExRounder {
  return makeRounder(r.info, r.unit, { ...r.ctx, oneSide }, r.signed, r.display);
}

/** 同一个取整器换算进记录的器械自重（填 / 改 / 清空 / 切算不算那一刻，档案还没刷新）；undefined＝不算，只算片子 */
export function withTare(r: ExRounder, tare: number | undefined): ExRounder {
  return makeRounder(r.info, r.unit, { ...r.ctx, tare }, r.signed, r.display);
}

/* ── 组级工具（纯函数，给工作台 / 底稿 / 切单位用） ── */

type W = Pick<SetLog, 'weight' | 'bodyweightMode'>;

/** 带符号 kg 写回：带正负的动作连号一起写，普通动作只写非负的 weight */
function writeKg<T extends W>(x: T, kg: number, signed: boolean): T {
  // 组上自己写了号、卡却不带正负（铺下底稿之后才关了带正负；新铺的底稿 toGhostSets 已经清了号）：按带号写，别截成 0。
  // 取整 / 换台只是重吸格子，清号留给改值的那一下（setWrite.weightFromShown、workbench.shiftRow）
  const own = x.bodyweightMode === 'assisted' || x.bodyweightMode === 'weighted';
  return signed || own ? { ...x, ...fromSignedKg(kg) } : { ...x, weight: Math.max(0, kg) };
}

/**
 * 递减 / 递增档取整后保持方向（2026-10-20 用户报：22 → 16.6 lb 的递减，切到 kg 后两档都吸成同一个数）。
 * 原来比上一档轻的（递减），取整后必须仍然更轻；吸到和上一档一样或反了，就往原方向挪到紧挨着的那一格。
 * 原值和上一档一样的、改过的（touched）不管；已经到最轻 / 最重挪不动的照原样。
 * orig：取整前的带符号 kg（和 subs 一一对应），parentOrig / parentKg：母组取整前后的带符号 kg。
 */
function keepSubOrder(
  subs: SubSetLog[],
  orig: number[],
  parentOrig: number,
  parentKg: number,
  ex: Exercise,
  parent: SetLog,
  r: ExRounder,
): SubSetLog[] {
  let prevOrig = parentOrig;
  let prevKg = parentKg;
  return subs.map((sub, i) => {
    const o = orig[i];
    let kg = signedKg(sub, ex, parent);
    const dir = o < prevOrig - 1e-6 ? -1 : o > prevOrig + 1e-6 ? 1 : 0;
    const ok = dir === 0 || (dir < 0 ? kg < prevKg - 1e-6 : kg > prevKg + 1e-6);
    let out = sub;
    if (!ok && !sub.touched?.weight) {
      // 在片子单位里走一格（stepTo 的探测量盖得住换算带来的格子偏差）、存格子的精确 kg：
      // 原来按显示值探 0.001，kg 片显示成 lb 时探不出下一格，fromD 又会存成 34.9992 这类近似值（上架审查 C50）
      const prevD = r.toD(prevKg);
      const cand = r.stepToD(prevD, dir as 1 | -1);
      if (dir < 0 ? cand < prevD - 1e-6 : cand > prevD + 1e-6) {
        kg = r.kgOfD(cand);
        out = writeKg(sub, kg, r.signed);
      }
    }
    prevOrig = o;
    prevKg = kg;
    return out;
  });
}

type Ref = NonNullable<SetLog['prefillRef']>;

/**
 * 这一组的底稿要不要原样抄上一次的数（2026-11-24 作者定，上架审查 C45）：今天的馆就是来源那场的馆、
 * 片子单位一样、不是计划来的、这张卡在本馆没换过台（keep !== false）。上一次手打的 14 在同一个馆就是挂得出的，
 * 吸成 15 会悄悄改写入册、还出假纪录。没标馆的两场判断不了是不是同一个地方，照旧取整（单机版开练必须先选馆，少见）。
 */
function keepOf(ref: Pick<Ref, 'unit' | 'plan' | 'keep'>, ex: Exercise, r: ExRounder, gym: string | undefined): boolean {
  return !!gym && ex.prefillGym === gym && !ref.plan && ref.unit === r.unit && ref.keep !== false;
}

/** 按这一次的来路重写 keep：换台（regrid）记 false；同馆同片记 true；别的馆去掉，但换过台的 false 留着 */
function withKeep(ref: Ref, keep: boolean, regrid: boolean): Ref {
  const { keep: old, ...rest } = ref;
  if (regrid) return { ...rest, keep: false };
  if (keep) return { ...rest, keep: true };
  return old === false ? { ...rest, keep: false } : rest;
}

/**
 * 底稿：从上一次铺下来的组，记下 prefillRef（参考）和 draftAuto。同馆同片（keepOf）原样抄、带 keep；
 * 其余按今天的馆和单位就近取整。gym：今天这场的馆。
 * 上一次那组挂的片：组上记的 plateUnit，没记（旧数据）按重量推断。
 */
export function roundPrefill(sets: SetLog[], ex: Exercise, r: ExRounder | null, gym: string | undefined): SetLog[] {
  if (!r || !sets) return sets;
  return sets.map(s => {
    const kg = signedKg(s, ex);
    // 旧数据没记登记单位：按重量推断（整 kg 格优先，见 plateUnitOf），不能直接当成今天的单位
    const unit = plateUnitOf(s, r.unit);
    // 借来的（checkWeight：换做法没练过，借同动作别的做法的数）：对新器材没有「上次」可言，一律取整、不留参考
    const lent = !!s.checkWeight;
    const keep = !lent && keepOf({ unit }, ex, r, gym);
    const ref: Ref = { kg, unit, ...(keep ? { keep: true } : {}) };
    const next: SetLog = { ...writeKg(s, keep ? kg : r.snapKg(kg), r.signed), ...(lent ? {} : { prefillRef: ref }), draftAuto: true, plateUnit: r.unit };
    if (s.subSets?.length) {
      const orig = s.subSets.map(sub => signedKg(sub, ex, s));
      // 原样抄的递减档先后本来就对，keepSubOrder 不会动它们
      const subs = s.subSets.map((sub, i) => {
        const skg = orig[i];
        return { ...writeKg(sub, keep ? skg : r.snapKg(skg), r.signed), ...(lent ? {} : { prefillRef: { ...ref, kg: skg } }), draftAuto: true, plateUnit: r.unit } as SubSetLog;
      });
      next.subSets = keepSubOrder(subs, orig, kg, signedKg(next, ex), ex, next, r);
    }
    return next;
  });
}

/**
 * 切单位 / 换馆（用户手动的）：没做完的组都换到新单位那套片子上取整 ——
 * 没动过的底稿（draftAuto）从上一次的原值重算（135 lb → 60 kg → 再切回还是 135，不会越换越漂），
 * 被带着平移过的从当前值换算；手打过的照原样（2026-10-22）。做完的组不动（2026-10-18 用户定）。
 * gym 分两种来路：
 *   - 今天的馆（字符串或 undefined）：useGymSwitch 换馆、存今天这个馆的档案、开练切单位。同馆同片（keepOf）的
 *     纯底稿回到上一次的原数，并按新馆重写每组的 keep；
 *   - null：这一台的刻度变了（useMachineSettings 换台、改刻度 / 加重方式、单边、辅助一档）：照旧全部吸到新刻度，keep 记成 false。
 */
export function reRoundPending(sets: SetLog[], ex: Exercise, r: ExRounder | null, gym: string | undefined | null): SetLog[] {
  if (!r || !sets) return sets;
  const regrid = gym === null;
  const pure = (x: SetLog | SubSetLog) => !!(x.draftAuto && x.prefillRef && !x.touched?.weight);
  const refPatch = (x: SetLog | SubSetLog, keep: boolean) => (x.prefillRef ? { prefillRef: withKeep(x.prefillRef, keep, regrid) } : {});
  return sets.map(s => {
    if (!s.ghost) return s;
    const keep = !regrid && !!s.prefillRef && keepOf(s.prefillRef, ex, r, gym ?? undefined);
    // 没动过的底稿从上一次的原值重算，被带着平移过的从当前值换
    const base = pure(s) ? s.prefillRef!.kg : signedKg(s, ex);
    // 手打过这一格的照原样记、不重新取整（口径同 snapUntouched，审查 A10）
    const next: SetLog = s.touched?.weight
      ? { ...s, ...refPatch(s, keep) }
      : { ...writeKg(s, pure(s) && keep ? base : r.snapKg(base), r.signed), plateUnit: r.unit, ...refPatch(s, keep) };
    if (s.subSets?.length) {
      const orig = s.subSets.map(sub => (pure(sub) ? sub.prefillRef!.kg : signedKg(sub, ex, s)));
      const subs = s.subSets.map((sub, i) =>
        sub.touched?.weight
          ? sub.prefillRef ? { ...sub, ...refPatch(sub, keep) } : sub
          : { ...writeKg(sub, pure(sub) && keep ? orig[i] : r.snapKg(orig[i]), r.signed), plateUnit: r.unit, ...refPatch(sub, keep) },
      );
      next.subSets = keepSubOrder(subs, orig, base, signedKg(next, ex), ex, next, r);
    }
    return next;
  });
}

/**
 * 换了做法、新做法没练过：没做完 / 没改过的底稿按新器材硬取整。旧做法的「上次」对新器材没有参考意义
 *（杠铃的 60 不是哑铃的 60）：去掉 prefillRef，标「换了做法，确认一下重量」。做完 / 改过的组原样。
 * 新做法不带正负时先换号再取整：反过来「辅助 30」会当成 −30 吸到 0 / 空杠。
 */
export function snapForNewVariant(sets: SetLog[], nextEx: Exercise, r: ExRounder): SetLog[] {
  return reghostForSign(sets, r.signed).map(st => {
    if (!setIsDraft(st)) return st;
    const snapOne = <T extends { weight: number; bodyweightMode?: SetLog['bodyweightMode'] }>(x: T, parent?: SetLog): T => {
      const kg = signedKg(x, nextEx, parent);
      const v = r.snapKg(kg);
      return r.signed ? { ...x, ...fromSignedKg(v) } : { ...x, weight: Math.max(0, v) };
    };
    const { prefillRef: _pr, ...base } = snapOne(st);
    return {
      ...base,
      draftAuto: false,
      checkWeight: true,
      ...(st.subSets?.length
        ? { subSets: st.subSets.map(sub => { const { prefillRef: _spr, ...b } = snapOne(sub, st); return { ...b, draftAuto: false }; }) }
        : {}),
    };
  });
}

/**
 * 换了一档（单独设 / 恢复馆默认）：没做完、这一格没改过的组吸到新的一档上（递减档一起）。
 * 改过的照原样（打的数照原样记）；做完的不动。
 * shiftKg：先平移再吸（填 / 改 / 清空器械自重，2026-11-08）—— 挂的片不变，数字连自重一起增减；空着的组（0）不动。
 * 平移过的就不再是「从上一次纯换算来的」（draftAuto 摘掉，口径同 workbench.shiftRow）：之后换台 / 换馆从当前值算，
 * 不退回上一次的原值把自重丢掉。
 * 这也是「这一台的刻度变了」（同 reRoundPending 传 null）：同馆同片原样抄来的底稿照样吸过去，keep 记成 false。
 */
export function snapUntouched(sets: SetLog[], ex: Exercise, r: ExRounder | null, shiftKg = 0): SetLog[] {
  if (!r || !sets) return sets;
  const moved = (kg: number) => (Math.abs(kg) < 1e-9 ? 0 : kg + shiftKg);
  const shifted = (kg: number) => (shiftKg !== 0 && Math.abs(kg) > 1e-9 ? { draftAuto: false } : {});
  const noKeep = (x: SetLog | SubSetLog) => (x.prefillRef ? { prefillRef: withKeep(x.prefillRef, false, true) } : {});
  return sets.map(s => {
    if (!s.ghost) return s;
    const kg0 = signedKg(s, ex);
    // 改过的那组也要新对象：下面会给它换 subSets，不能写进上一份 state
    const next: SetLog = s.touched?.weight
      ? { ...s, ...noKeep(s) }
      : { ...writeKg(s, r.snapKg(moved(kg0)), r.signed), plateUnit: r.unit, ...shifted(kg0), ...noKeep(s) };
    if (s.subSets?.length) {
      const orig = s.subSets.map(sub => signedKg(sub, ex, s));
      const subs = s.subSets.map((sub, i) =>
        sub.touched?.weight
          ? sub.prefillRef ? { ...sub, ...noKeep(sub) } : sub
          : { ...writeKg(sub, r.snapKg(moved(orig[i])), r.signed), plateUnit: r.unit, ...shifted(orig[i]), ...noKeep(sub) },
      );
      next.subSets = keepSubOrder(subs, orig, kg0, signedKg(next, ex), ex, next, r);
    }
    return next;
  });
}

/** 一个带符号 kg 在这个动作上的号：带动后面时给 workbench 用 */
export { setSign };
