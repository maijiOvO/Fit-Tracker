/**
 * 记录项的默认与「记过的不动」要用的查询。
 *
 * 没配置过记录项的动作每次读历史都按 fallbackMetricsOf 现算；所以改类型、改有氧默认、导入之前，
 * 有记录的动作要先把此刻生效的那组写成显式配置（ExercisePrefsContext 的 saveExerciseAttrs / pinCardioMetrics、
 * fitlogCsvImport.mergeImportSeeds），不然同一批历史会按新口径重读。
 */
import type { Exercise, ExerciseCategory, WorkoutSession } from '../../types';
import { translations } from '../../translations';
import { INITIAL_METRICS, STANDARD_METRICS } from '../constants/exercises';
import { setHasValue } from './setValues';

/** 没配置时的回落值：有氧跟首选项「有氧默认记录」，其余重量 × 次数。改它会重读所有没配置的动作的历史 */
export function fallbackMetricsOf(category: ExerciseCategory | '' | undefined, cardio: string[]): string[] {
  return category === 'CARDIO' ? [...cardio] : ['weight', 'reps'];
}

/**
 * 第一次添加（从没记过、没配置过）时写下的那组；null＝不写，跟回落值走。
 * 计时类不放进回落值：已经按重量 × 次数记过平板支撑的历史会被按时长重读。def 要传合并覆盖层之后的（改成有氧的平板支撑按有氧）
 */
export function initialMetricsOf(def: { id: string; category?: ExerciseCategory | '' }, cardio: string[]): string[] | null {
  if (def.category === 'CARDIO') return [...cardio];
  const listed = INITIAL_METRICS[def.id];
  if (listed) return [...listed];
  return def.category === 'FREE' ? ['duration'] : null;
}

/**
 * 加动作、计划开练时种下的那组（initialMetricsOf）；null＝不种，按 getActiveMetrics 走。
 * 配置过的不种（用户先在记录项设置里配了带重量的平板支撑，计划的目标重量要照填，审查 D4#2）。
 * 记没记过看全部训练：补录、编辑旧训练时只看那一场之前的，会漏掉之后按重量 × 次数记的平板支撑，种下时长把它们重读掉（审查 D4#1）
 */
export function seedMetricsOf(
  def: { id: string; category?: ExerciseCategory | '' },
  name: string,
  workouts: WorkoutSession[],
  resolveName: (n: string) => string,
  configs: Record<string, string[]>,
  cardio: string[],
): string[] | null {
  const target = resolveName(name);
  if (configs[target]) return null;
  const initial = initialMetricsOf(def, cardio);
  return initial && !recordedNames(workouts, resolveName).has(target) ? initial : null;
}

/** 至少有一组填了数的动作（现名）。进行中那场也算：按值判，底稿行有数也算（它就是上次记的） */
export function recordedNames(workouts: WorkoutSession[], resolveName: (n: string) => string): Set<string> {
  const out = new Set<string>();
  for (const w of workouts) {
    for (const e of w.exercises ?? []) {
      if ((e.sets ?? []).some(setHasValue)) out.add(resolveName(e.name));
    }
  }
  return out;
}

/**
 * 没配置过、只按重量 × 次数记过的有氧动作（2026-10-22 前有氧的回落值是重量 × 次数）：现在按时长 / 距离读，那些组全显示成空的。
 * 返回要写成重量 × 次数的原名，一个动作一个。记过时长或距离的不算；首选项里有氧默认就含重量或次数的不用管。
 * idOf：名字 → 动作 id，不是有氧（或不认识）返回 null。
 */
export function weightOnlyCardio(workouts: WorkoutSession[], configs: Record<string, string[]>, cardio: string[], idOf: (name: string) => string | null): string[] {
  if (cardio.includes('weight') || cardio.includes('reps')) return [];
  const configured = new Set(Object.keys(configs).map(idOf));
  const found = new Map<string, string>();
  const timed = new Set<string>();
  for (const w of workouts) {
    for (const e of Array.isArray(w.exercises) ? w.exercises : []) {
      const id = idOf(e.name);
      if (!id || configured.has(id)) continue;
      if (recorded(e, 'duration') || recorded(e, 'distance')) timed.add(id);
      else if (!found.has(id) && (recorded(e, 'weight') || recorded(e, 'reps'))) found.set(id, e.name);
    }
  }
  return [...found].filter(([id]) => !timed.has(id)).map(([, name]) => name);
}

/** 这张卡的组上记过这一项的数 */
const recorded = (e: Exercise, key: string): boolean =>
  (e.sets ?? []).some(s => {
    const v = (s as unknown as Record<string, unknown>)[key];
    return typeof v === 'number' && Number.isFinite(v) && v !== 0;
  });

/**
 * 这个自定义记录项还有没有人用：别的动作开着它，或者任何一场的组上记过数。都没有＝在 exceptName 上关掉后定义也该删，
 * 否则打错字建的那项永远留在 metricDefs 里。exceptName 自己的开关不算（调用时它的配置可能还没写回）。
 */
export function customKeyInUse(
  key: string,
  workouts: WorkoutSession[],
  configs: Record<string, string[]>,
  resolveName: (n: string) => string,
  exceptName: string,
): boolean {
  const self = resolveName(exceptName);
  if (Object.entries(configs).some(([n, list]) => list.includes(key) && resolveName(n) !== self)) return true;
  return workouts.some(w => (w.exercises ?? []).some(e => recorded(e, key)));
}

/** 「自定义」表单里打的名字指哪个记录项：撞内置项（中英文、不分大小写）就是它 */
export function typedMetricKey(typed: string): string {
  const want = typed.toLowerCase();
  const builtin = STANDARD_METRICS.find(m => {
    const names = translations[m as keyof typeof translations];
    return [m, names.cn, names.en].some(n => String(n).toLowerCase() === want);
  });
  return builtin ?? `custom_${typed}`;
}

/** 这一项现在有哪些动作在用（开着它，或哪一场记过数），按现名去重 */
export function metricUsers(key: string, configs: Record<string, string[]>, workouts: WorkoutSession[], resolveName: (n: string) => string): Set<string> {
  const out = new Set(Object.keys(configs).filter(n => configs[n].includes(key)).map(resolveName));
  for (const w of workouts) for (const e of w.exercises ?? []) if (recorded(e, key)) out.add(resolveName(e.name));
  return out;
}

/** 没人用的自建记录项：没有动作开着它（已删除的动作也算开着），哪一场也没记过数 */
export const unusedCustomMetrics = (keys: string[], configs: Record<string, string[]>, workouts: WorkoutSession[]): string[] =>
  keys.filter(k => !metricUsers(k, configs, workouts, n => n).size);

/** 「记录哪些数」里列哪些自建项：只被已删除动作开着的不列（定义留着，动作恢复了还在） */
export function listedCustomMetrics(keys: string[], configs: Record<string, string[]>, isDeleted: (name: string) => boolean): string[] {
  return keys.filter(k => {
    const on = Object.keys(configs).filter(n => configs[n].includes(k));
    return !on.length || on.some(n => !isDeleted(n));
  });
}

/** 这个动作（所有做法）的组上记过数的自定义记录项，按首次出现排序：关掉以后还要能在选项里点回来 */
export function customKeysIn(workouts: WorkoutSession[], resolveName: (n: string) => string, name: string): string[] {
  const target = resolveName(name);
  const out: string[] = [];
  for (const w of workouts) {
    for (const e of w.exercises ?? []) {
      if (resolveName(e.name) !== target) continue;
      for (const s of e.sets ?? []) {
        for (const [k, v] of Object.entries(s)) {
          if (k.startsWith('custom_') && typeof v === 'number' && Number.isFinite(v) && v !== 0 && !out.includes(k)) out.push(k);
        }
      }
    }
  }
  return out;
}
