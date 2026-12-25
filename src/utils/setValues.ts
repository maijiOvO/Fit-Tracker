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
import type { SetLog, SubSetLog } from '../../types';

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

/** 这一组的这一项记着数：非 0 的有限数（自定义项可以是负数） */
export function hasNumber(s: SetLog, key: string): boolean {
  const v = (s as unknown as Record<string, unknown>)[key];
  return typeof v === 'number' && Number.isFinite(v) && v !== 0;
}

/** 有没有填数：任一值字段记着数，或某个递减档有重量 / 次数 */
export function setHasValue(s: SetLog): boolean {
  return Object.keys(s).some(k => isValueKey(k) && hasNumber(s, k)) || (s.subSets ?? []).some(sub => Number(sub.weight) > 0 || Number(sub.reps) > 0);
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
 * 抄递减档（底稿、添加组共用）：同 copyValues，只抄开着的重量 / 次数，没开的写 0；两项都没开就没有递减档可抄。
 * 工作台标记（want / signWas / touched…）一律不抄。
 */
function copySubSets(s: SetLog, id: string, metrics: string[], signed: boolean, unitOf: (sub: SubSetLog) => SetLog['plateUnit']): { subSets?: SubSetLog[] } {
  const weightOn = metrics.includes('weight');
  const repsOn = metrics.includes('reps');
  if (!s.subSets?.length || !(weightOn || repsOn)) return {};
  return {
    subSets: s.subSets.map((sub, k) => {
      const plateUnit = unitOf(sub);
      return {
        id: `${id}_sub${k}`,
        weight: weightOn ? sub.weight ?? 0 : 0,
        reps: repsOn ? sub.reps ?? 0 : 0,
        // 重量没开时号也不带（和母组 copyValues 一样）
        ...(signed && weightOn && sub.bodyweightMode ? { bodyweightMode: sub.bodyweightMode } : {}),
        ...(plateUnit ? { plateUnit } : {}),
      };
    }),
  };
}

/**
 * 「添加组」的新一行：照这张卡最后一组的值（只抄开着的记录项），没有上一组就是一行空的。
 * 递减档照抄（2026-10-15 用户定：和普通组一样继承；不做那档就删掉）。
 * 不标「上次」（上一次并没有这一组）；片子按 plateUnit＝这个馆今天挂的片。
 */
export function nextSetFrom(last: SetLog | undefined, id: string, metrics: string[], plateUnit: SetLog['plateUnit'], ghost: boolean): SetLog {
  if (!last) return { id, weight: 0, reps: 0, ghost, added: true };
  const base = copyValues(last, metrics);
  return {
    ...base,
    id,
    ghost,
    added: true,
    ...(Number(base.weight) > 0 ? { plateUnit } : {}),
    ...copySubSets(last, id, metrics, true, sub => (Number(sub.weight) > 0 ? plateUnit : sub.plateUnit)),
  };
}

/**
 * 把一串既有的组铺成底稿行（§12.6）：添加单个动作（底稿预填）、整场复制、换做法 / 换馆重铺共用，语义必须是同一套。
 * 只抄开着的记录项（copyValues）；递减档只在重量或次数开着时抄（和母组一样是上次的数据，跟着母组一起描实 / 丢弃）。
 * 上次若本身是未收尾的草稿，先滤掉它的 ghost —— 别把底稿再抄成底稿。
 * signed：今天这张卡带不带正负（load.usesSignedLoad）。不带的卡不抄组上的号（动作后来关了带正负 / 换了器材，
 * 旧组还记着辅助）：看到的是 30 就按 30 记，不然没动过的底稿组纪录一直按 0 比（2026-11-24 作者定，审查第 19 批）。
 */
export function toGhostSets(sets: SetLog[] | undefined, idPrefix: string, metrics: string[], signed: boolean): SetLog[] {
  return (sets ?? [])
    .filter(s => !s.ghost)
    .map((s, j) => {
      const { bodyweightMode, ...vals } = copyValues(s, metrics);
      return {
        id: `${idPrefix}_${j}`,
        ...vals,
        ...(signed && bodyweightMode ? { bodyweightMode } : {}),
        // 递减档的登记单位也抄（原先只抄了母组的，子组下一场又得靠推断）
        ...copySubSets(s, `${idPrefix}_${j}`, metrics, signed, sub => sub.plateUnit ?? s.plateUnit),
        ghost: true,
      };
    });
}

/**
 * 训练中关掉记录项：目标动作指针以下（ghost）、没改过的那一格清掉，递减档一样 —— 不清的话旧值藏在组里照样入册、一场场抄下去（gap-2#2）。
 * 重量和次数都关了，没改过的递减档整个去掉（和抄底稿时一样）。
 * 做完的行和改过的格子不动。什么都没变时返回原数组（不产生写入、不进撤销）。
 */
export function pruneDraftToMetrics<E extends { name: string; sets: SetLog[] }>(exs: E[], isTarget: (e: E) => boolean, keep: string[]): E[] {
  const on = new Set(keep);
  const subsOn = on.has('weight') || on.has('reps');
  const zero = (rec: Record<string, unknown>, k: 'weight' | 'reps'): boolean => {
    if (!rec[k]) return false;
    rec[k] = 0;
    if (k === 'weight') for (const w of ['bodyweightMode', 'signWas', 'prefillRef', 'draftAuto', 'checkWeight', 'want']) delete rec[w];
    return true;
  };
  const pruneSubs = (subs: SubSetLog[]): SubSetLog[] => {
    const next = subs.flatMap(sub => {
      if (!subsOn && !anyTouched(sub.touched)) return [];
      const rec = { ...sub } as unknown as Record<string, unknown>;
      let c = false;
      for (const k of ['weight', 'reps'] as const) if (!on.has(k) && !sub.touched?.[k] && zero(rec, k)) c = true;
      return [c ? (rec as unknown as SubSetLog) : sub];
    });
    return next.length === subs.length && next.every((x, i) => x === subs[i]) ? subs : next;
  };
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
          if (!zero(rec, k)) continue;
        } else {
          delete rec[k];
          if (k === 'distance') delete rec.distanceUnit;
          if (k === 'time') delete rec.timeUnit;
        }
        c = true;
      }
      const subs = s.subSets && pruneSubs(s.subSets);
      if (subs !== s.subSets) {
        rec.subSets = subs;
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
