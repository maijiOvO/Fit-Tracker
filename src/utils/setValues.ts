/**
 * 组上有哪些「值」只在这里定义（上架审查 C21 / gap-3#1 / gap-5#2 / gap-2#2）。
 *
 * 原来有四份各写各的：入册判定（setHasValue）、记 touched 的键表（setWrite.VALUE_KEYS）、底稿复制（toGhostSets）、
 * 添加组的展开。前三份都漏了速度和自定义记录项：只记速度 / RPE 的组被当成空组整个丢掉，底稿上只改了速度被当成没动过整行换掉，
 * 底稿、复制、计划开练都不抄它们。反过来，复制点又不看动作当前开着哪些记录项：训练中关掉的次数、计划塞进的「次数 10」
 * 藏在组里照样入册、一场场抄下去。
 *
 * 用白名单、不用「任意数值字段」：seq（时间戳）、want、added 都是数，但不是数据。
 */
import type { SetLog } from '../../types';

const STANDARD = new Set(['weight', 'reps', 'distance', 'duration', 'speed']);
/** 旧字段：time / score 只在老数据里有 */
const LEGACY = new Set(['time', 'score']);
/** 跟着值一起改的伴随键：改了它们也算这一格动过 */
const COMPANIONS = new Set(['timeUnit', 'distanceUnit', 'bodyweightMode', 'subSets']);

export const isValueKey = (k: string): boolean => STANDARD.has(k) || LEGACY.has(k) || k.startsWith('custom_');
export const isTouchKey = (k: string): boolean => isValueKey(k) || COMPANIONS.has(k);

const anyTouched = (t: Record<string, boolean | undefined> | undefined) => Object.values(t ?? {}).some(Boolean);

/**
 * 这一行亲手动过：改过某一格（touched），或某个递减档改过。
 */
export function rowEdited(s: SetLog): boolean {
  return anyTouched(s.touched) || (s.subSets ?? []).some(sub => anyTouched(sub.touched));
}

/**
 * 旧记录进门时丢掉力竭标记（组上的 toFailure，2026-12-08 起不记）：本机库启动时（fitlogRemote.migrateLocalData）、
 * 远端和备份合并（mergeLocalWithRemote）各过一遍；备份文件在 fitlogBackup.normalizeSnapshot 里删。没有这个键的回原对象。
 */
export function dropFailureMark<W extends { exercises?: { sets?: SetLog[] }[] }>(w: W): W {
  const marked = (s: unknown) => !!s && typeof s === 'object' && 'toFailure' in s;
  const hit = (ex: { sets?: SetLog[] } | null | undefined) => Array.isArray(ex?.sets) && ex.sets.some(marked);
  if (!Array.isArray(w?.exercises) || !w.exercises.some(hit)) return w;
  return {
    ...w,
    exercises: w.exercises.map(ex =>
      hit(ex) ? { ...ex, sets: ex.sets!.map(s => (marked(s) ? (({ toFailure: _f, ...rest }) => rest as SetLog)(s as SetLog & { toFailure?: unknown }) : s)) } : ex,
    ),
  };
}

/** 这一组「做完或改过」：描实了（不是底稿），或底稿上亲手动过。换做法 / 换馆重铺时保留它、开练时刻在第一次有它时重打 */
export const setActedOn = (s: SetLog): boolean => !s.ghost || rowEdited(s);

/**
 * 没动过的底稿行：待做、一格没改、不是手加的、不是计划目标。换做法 / 换馆 / 换区重铺时只有它可以被换掉，
 * 其余的行（做完的、改过的、手加的、计划目标）原位保留。
 */
export const setIsDraft = (s: SetLog): boolean => !setActedOn(s) && !s.added && !s.fromPlan && !s.prefillRef?.plan;

/** 有没有填数：任一值字段是非 0 的有限数（自定义项可以是负数），或某个递减档有重量 / 次数 */
export function setHasValue(s: SetLog): boolean {
  const rec = s as unknown as Record<string, unknown>;
  const num = (v: unknown) => typeof v === 'number' && Number.isFinite(v) && v !== 0;
  return Object.keys(rec).some(k => isValueKey(k) && num(rec[k])) || (s.subSets ?? []).some(sub => Number(sub.weight) > 0 || Number(sub.reps) > 0);
}

/**
 * 抄一组的值（底稿、添加组共用）：只抄开着的记录项。重量连带正负号和片子单位，次数照抄；这两项没开就写 0。
 * 其余开着的项有值才抄。touched、seq、want、prefillRef、added 一律不抄。
 */
export function copyValues(s: SetLog, metrics: string[]): Partial<SetLog> & { weight: number; reps: number } {
  const on = new Set(metrics);
  const src = s as unknown as Record<string, unknown>;
  const out: Record<string, unknown> = {
    weight: on.has('weight') ? s.weight ?? 0 : 0,
    reps: on.has('reps') ? s.reps ?? 0 : 0,
  };
  if (on.has('weight')) {
    // 带正负的负荷：号跟着抄，否则辅助的组下次会变成负重；挂的是哪种片也跟着抄
    if (s.bodyweightMode) out.bodyweightMode = s.bodyweightMode;
    if (s.plateUnit) out.plateUnit = s.plateUnit;
  }
  if (on.has('duration')) {
    if (s.duration) out.duration = s.duration;
    if (s.time) Object.assign(out, { time: s.time, timeUnit: s.timeUnit });
  }
  if (on.has('distance') && s.distance) Object.assign(out, { distance: s.distance, distanceUnit: s.distanceUnit });
  if (on.has('speed') && s.speed) out.speed = s.speed;
  for (const k of Object.keys(src)) {
    if (k.startsWith('custom_') && on.has(k) && typeof src[k] === 'number' && Number.isFinite(src[k]) && src[k] !== 0) out[k] = src[k];
  }
  return out as Partial<SetLog> & { weight: number; reps: number };
}

/**
 * 把一串既有的组铺成底稿行（§12.6）：添加单个动作（底稿预填）、整场复制、换做法 / 换馆重铺共用，语义必须是同一套。
 * 只抄开着的记录项（copyValues）；递减档只在重量或次数开着时抄（和母组一样是上次的数据，跟着母组一起描实 / 丢弃）。
 * 上次若本身是未收尾的草稿，先滤掉它的 ghost —— 别把底稿再抄成底稿。
 * signed：今天这张卡带不带正负（load.usesSignedLoad）。不带的卡不抄组上的号（动作后来关了带正负 / 换了器材，
 * 旧组还记着辅助）：看到的是 30 就按 30 记，不然没动过的底稿组纪录一直按 0 比（2026-11-24 作者定，审查第 19 批）。
 */
export function toGhostSets(sets: SetLog[] | undefined, idPrefix: string, metrics: string[], signed: boolean): SetLog[] {
  const subsOn = metrics.includes('weight') || metrics.includes('reps');
  return (sets ?? [])
    .filter(s => !s.ghost)
    .map((s, j) => {
      const { bodyweightMode, ...vals } = copyValues(s, metrics);
      return {
        id: `${idPrefix}_${j}`,
        ...vals,
        ...(signed && bodyweightMode ? { bodyweightMode } : {}),
        ...(subsOn && s.subSets?.length
          ? {
              subSets: s.subSets.map((sub, k) => ({
                id: `${idPrefix}_${j}_sub${k}`,
                weight: metrics.includes('weight') ? sub.weight ?? 0 : 0,
                reps: metrics.includes('reps') ? sub.reps ?? 0 : 0,
                // 重量没开时号也不带（和母组 copyValues 一样）
                ...(signed && metrics.includes('weight') && sub.bodyweightMode ? { bodyweightMode: sub.bodyweightMode } : {}),
                // 递减档的登记单位也抄（原先只抄了母组的，子组下一场又得靠推断）
                ...(sub.plateUnit ?? s.plateUnit ? { plateUnit: sub.plateUnit ?? s.plateUnit } : {}),
              })),
            }
          : {}),
        ghost: true,
      };
    });
}

/**
 * 训练中关掉记录项：目标动作指针以下（ghost）、没改过的那一格清掉 —— 不清的话旧值藏在组里照样入册、一场场抄下去（gap-2#2）。
 * 做完的行和改过的格子不动。什么都没变时返回原数组（不产生写入、不进撤销）。
 */
export function pruneDraftToMetrics<E extends { name: string; sets: SetLog[] }>(exs: E[], isTarget: (e: E) => boolean, keep: string[]): E[] {
  const on = new Set(keep);
  let changed = false;
  const next = exs.map(e => {
    if (!isTarget(e)) return e;
    let exChanged = false;
    const sets = e.sets.map(s => {
      if (!s.ghost) return s;
      const rec = { ...s } as unknown as Record<string, unknown>;
      const touched = s.touched ?? {};
      let c = false;
      for (const k of Object.keys(rec)) {
        if (!isValueKey(k) || on.has(k) || touched[k]) continue;
        if (k === 'weight' || k === 'reps') {
          if (rec[k] === 0) continue;
          rec[k] = 0;
          if (k === 'weight') for (const w of ['bodyweightMode', 'signWas', 'prefillRef', 'draftAuto', 'checkWeight', 'want']) delete rec[w];
        } else {
          delete rec[k];
          if (k === 'distance') delete rec.distanceUnit;
          if (k === 'time') delete rec.timeUnit;
        }
        c = true;
      }
      if (!c) return s;
      exChanged = true;
      return rec as unknown as SetLog;
    });
    if (!exChanged) return e;
    changed = true;
    return { ...e, sets };
  });
  return changed ? next : exs;
}
