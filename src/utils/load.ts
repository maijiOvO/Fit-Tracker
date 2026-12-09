/**
 * 带正负的负荷（2026-10 变体第二层）
 *
 * 自重类动作（引体、双杠、悬垂举腿…）的「重量」是相对自重的一条数轴：辅助为负、自重 0、负重为正。
 * 从辅助 −30 一路练到负重 +10 是连续的进步，纪录按带符号的数比；递减可以从 +10 降到 −20。
 *
 * 存储不动：weight 仍是非负的 kg，号记在组上的 bodyweightMode（'assisted' / 'weighted' / 'normal'）。
 * 旧数据只在动作实例上有 instanceConfig.bodyweightMode（整场一个号），组上没写时按它算 —— 不用迁移。
 */
import type { Exercise, ExerciseDefinition, SetLog, SubSetLog, WorkoutSession } from '../../types';
import { layerAttrs, type Resistance } from './exerciseAttrs';
import { getLoadMode } from './exerciseConfig';

type AnySet = Pick<SetLog, 'weight' | 'bodyweightMode'>;

/** 这一组的号：组上写了辅助 / 负重就按组；没写按动作实例（旧数据整场一个号） */
export function setSign(s: AnySet, ex?: Exercise | null, parent?: AnySet): -1 | 1 {
  const own = s.bodyweightMode;
  if (own === 'assisted') return -1;
  if (own === 'weighted') return 1;
  // 'normal'（新代码只在 0 上写它）和没写一样，往上找：递减档跟母组、母组跟动作实例
  if (parent) return setSign(parent, ex);
  return ex && getLoadMode(ex) === 'assisted' ? -1 : 1;
}

/** 带符号的 kg：辅助为负 */
export function signedKg(s: AnySet, ex?: Exercise | null, parent?: AnySet): number {
  return (Number(s.weight) || 0) * setSign(s, ex, parent);
}

/** 把带符号的 kg 写回组：{ weight（非负）, bodyweightMode } */
export function fromSignedKg(v: number): Pick<SetLog, 'weight' | 'bodyweightMode'> {
  if (v < 0) return { weight: -v, bodyweightMode: 'assisted' };
  if (v > 0) return { weight: v, bodyweightMode: 'weighted' };
  return { weight: 0, bodyweightMode: 'normal' };
}

/**
 * 按动作库里的定义，这个动作（这个做法）带不带正负：看实际生效的阻力，自重才带。
 * def＝叠过覆盖层的定义；own＝做法自己设的器材 / 阻力（utils/exerciseAttrs.variantAttrs）。
 */
export function signedLoadIn(def: ExerciseDefinition, own: unknown, resistance: Resistance): boolean {
  // 做法自己设了器材 / 阻力：只看它的阻力
  if (own) return resistance === 'bodyweight';
  // 跟动作走：旧的「负荷记法」开关拨过的照旧（读时兼容，不写迁移；在动作设置里改器材 / 阻力时清掉）
  if (typeof def.signedLoad === 'boolean') return def.signedLoad;
  if (resistance === 'bodyweight') return true;
  // 定义上的自重类型只给从没选过器材的（旧自建动作）当默认
  const bt = def.exerciseConfig?.bodyweightType;
  return !!bt && bt !== 'none' && !layerAttrs(def)?.equipment;
}

/**
 * 动作在这场是不是按带正负记：定义说带，或这张卡带着旧记录的「辅助」标记（读旧数据，新卡不再写它）。
 * 旧的「负重」标记不算：数本来就是正的，阻力改过以后按普通重量读。
 */
export function usesSignedLoad(ex: Exercise, signedByDef: boolean): boolean {
  return signedByDef || getLoadMode(ex) === 'assisted';
}

/** 旧记录整场一个号（记在卡上）：抄进新卡之前落到每一组上 */
export function signedSetsOf(ex: Pick<Exercise, 'sets' | 'instanceConfig'>): SetLog[] {
  const mode = getLoadMode(ex as Exercise);
  if (mode === 'none') return ex.sets;
  return (ex.sets ?? []).map(s => (Number(s.weight) > 0 && s.bodyweightMode !== 'assisted' && s.bodyweightMode !== 'weighted' ? { ...s, bodyweightMode: mode } : s));
}

/**
 * 动作改成带正负以后给旧组补号（规则 9：问一次辅助还是负重）。只补 hit 认的卡上做过的（不是底稿）、没号、有重量的组，
 * 卡上带旧「辅助 / 负重」标记的整张不碰（它已经有号）；递减档跟母组一起补。只返回改动过的场次，sets＝补了几组。
 */
export function signLegacySets(workouts: WorkoutSession[], hit: (ex: Exercise) => boolean, mode: 'assisted' | 'weighted'): { rows: WorkoutSession[]; sets: number } {
  const bare = (s: AnySet) => s.bodyweightMode !== 'assisted' && s.bodyweightMode !== 'weighted';
  const lacks = (s: AnySet) => bare(s) && Number(s.weight) > 0;
  let sets = 0;
  const rows: WorkoutSession[] = [];
  for (const w of workouts) {
    let changed = false;
    const exercises = (w.exercises ?? []).map(ex => {
      if (getLoadMode(ex) !== 'none' || !hit(ex)) return ex;
      const next = (ex.sets ?? []).map(s => {
        // 母组已经有号：没号的递减档本来就跟着它读
        if (s.ghost || !bare(s) || !(lacks(s) || s.subSets?.some(lacks))) return s;
        sets++;
        changed = true;
        return {
          ...s,
          ...(lacks(s) ? { bodyweightMode: mode } : {}),
          ...(s.subSets ? { subSets: s.subSets.map(d => (lacks(d) ? { ...d, bodyweightMode: mode } : d)) } : {}),
        };
      });
      return { ...ex, sets: next };
    });
    if (changed) rows.push({ ...w, exercises });
  }
  return { rows, sets };
}

/* ── 上限（2026-11-13 用户定）：多按一个 0 就是一条假纪录，按显示单位夹，边界才是整数 ── */

type Unit = 'kg' | 'lbs';
/** 一组重量（显示单位）：普通 500 kg / 1100 lb；带正负的 ±300 kg（660 lb） */
const LOAD_CAP: Record<Unit, number> = { kg: 500, lbs: 1100 };
const SIGNED_CAP: Record<Unit, number> = { kg: 300, lbs: 660 };
/** 体重（显示单位） */
const BODYWEIGHT_RANGE: Record<Unit, [number, number]> = { kg: [20, 300], lbs: [44, 660] };

/** 设置里能填的数（按那一项自己的单位）：配重片每格 / 最轻一格、馆档案一档、自定义片（最重一格按 loadCapD） */
export const RIG_NUM_MAX = 100;
export const GYM_INC_MAX = 50;
export const PLATE_MAX = 100;
export const SHORT_BAR_MAX: Record<Unit, number> = { kg: 30, lbs: 65 };

/** 计划里一个动作最多排几组 */
export const PLAN_SETS_MAX = 30;

/**
 * 计划里一个动作的目标值规整（上架审查 C77）：组数、次数取整（编辑器显示的就是整数，开练按截断铺行，原来 2.5 组两边对不上），
 * 小于 1 当没写；组数夹到 PLAN_SETS_MAX；次数不设上限（D4）；目标重量（kg）不是正数当没写，超过训练页的上限夹到 500 kg
 * —— 原来多打一个 0 绕过上限，开练后原样入册报假 PB。编辑器保存和从库里读计划（ScheduleContext）都过这一道。
 *
 * 逐组目标（sets）：它的摘要和规整后的 target* 对不上，就是只认 target* 的旧客户端改过这一行 —— 丢掉 sets、以 target* 为准
 * （不丢的话，手机上改的组数 / 重量同步回来，开练还照旧的逐组目标铺）。形状不对的也丢。
 */
/** 计划 / 模板的一行从库里读进来：缺的数组补上（拉取进来的行没有别的规整，界面直接读 bodyParts.length），各动作行过 cleanPlanExercise */
export const cleanPlanRow = <R extends { bodyParts?: unknown; exercises?: unknown }>(r: R) => ({
  ...r,
  bodyParts: Array.isArray(r.bodyParts) ? (r.bodyParts as string[]) : [],
  exercises: (Array.isArray(r.exercises) ? r.exercises : []).map(cleanPlanExercise),
});

export function cleanPlanExercise<T extends { targetSets?: number; targetReps?: number; targetWeight?: number; sets?: { weight: number; reps: number }[] }>(pe: T): T {
  const out = { ...pe, ...planTargets(pe.targetSets, pe.targetReps, pe.targetWeight) };
  for (const k of ['targetSets', 'targetReps', 'targetWeight'] as const) if (out[k] === undefined) delete out[k];
  if ('sets' in out) {
    const raw: unknown = pe.sets;
    const ok =
      Array.isArray(raw) && raw.length > 0 && raw.every(s => !!s && typeof s === 'object' && Number.isFinite(s.weight) && Number.isFinite(s.reps));
    const sum = ok ? planSummary(raw as { weight: number; reps: number }[]) : null;
    if (
      !sum ||
      sum.targetSets !== out.targetSets ||
      sum.targetReps !== out.targetReps ||
      Math.abs((sum.targetWeight ?? 0) - (out.targetWeight ?? 0)) > 1e-6
    )
      delete out.sets;
  }
  return out;
}

type PlanTargets = { targetSets?: number; targetReps?: number; targetWeight?: number };

function planTargets(sets: unknown, reps: unknown, weight: unknown): PlanTargets {
  const whole = (v: unknown, max = Infinity) => {
    if (typeof v !== 'number' || !Number.isFinite(v)) return undefined;
    const r = Math.round(v);
    return r < 1 ? undefined : Math.min(r, max);
  };
  return {
    targetSets: whole(sets, PLAN_SETS_MAX),
    targetReps: whole(reps),
    targetWeight: typeof weight === 'number' && Number.isFinite(weight) && weight > 0 ? Math.min(weight, LOAD_CAP.kg) : undefined,
  };
}

/** 逐组目标的摘要：组数 + 第一组的次数和重量（没有的不带键），和 cleanPlanExercise 规整 target* 是同一套口径 */
export function planSummary(sets: { weight: number; reps: number }[]): PlanTargets {
  const t = planTargets(sets.length, sets[0]?.reps, sets[0]?.weight);
  return Object.fromEntries(Object.entries(t).filter(([, v]) => v !== undefined));
}

/**
 * 计划里手打的行按名字认回库里的动作：部位 / 类型 / 器材照库里的（开练按类型铺组，计划卡片的部位从行上聚合）。
 * 从库里选的行本来就带部位，不动；库里没有这个名字（def 为空）原样。
 */
export function linkPlanRow<T extends { bodyPart?: string; category: string; tags?: string[] }>(
  row: T,
  def: { bodyPart?: string; category?: string; equipment?: string } | undefined,
): T {
  if (row.bodyPart || !def) return row;
  return {
    ...row,
    category: def.category || 'STRENGTH',
    ...(def.bodyPart ? { bodyPart: def.bodyPart } : {}),
    ...(def.equipment ? { tags: [def.equipment] } : {}),
  };
}

/** 这一组重量能到多重（显示单位）；带正负的下限是它的相反数 */
export function loadCapD(unit: Unit, signed: boolean): number {
  return (signed ? SIGNED_CAP : LOAD_CAP)[unit];
}

/**
 * 写入一组重量前按显示单位夹：普通 [0, 上限]，带正负 [−上限, 上限]。
 * from＝改之前的数：它本来就超过上限（500 kg 换成磅是 1102）时只拦往上走，不能一改就被夹轻（上架审查 A-08）。
 */
export function clampLoadD(v: number, unit: Unit, signed: boolean, from = 0): number {
  const cap = Math.max(loadCapD(unit, signed), Math.abs(from));
  return Math.min(cap, Math.max(signed ? -cap : 0, v));
}

export function bodyweightRangeD(unit: Unit): [number, number] {
  return BODYWEIGHT_RANGE[unit];
}

export function clampBodyweightD(v: number, unit: Unit): number {
  const [lo, hi] = BODYWEIGHT_RANGE[unit];
  return Math.min(hi, Math.max(lo, v));
}

/**
 * 一组的容量（kg×次）：辅助的那部分不是你举起来的，不算；负重照算。
 * 普通动作（weight 恒为非负、没有号）跟原来一样。
 */
export function setVolumeKg(s: SetLog, ex?: Exercise | null): number {
  let v = Math.max(0, signedKg(s, ex)) * (Number(s.reps) || 0);
  for (const sub of (s.subSets ?? []) as SubSetLog[]) {
    v += Math.max(0, signedKg(sub, ex, s)) * (Number(sub.reps) || 0);
  }
  return v;
}
