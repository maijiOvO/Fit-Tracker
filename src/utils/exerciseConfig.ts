/**
 * 动作实例配置（负重/辅助标记、子组配置）相关的纯函数
 */
import { Exercise } from '../../types';
import { appPrefsNow, type MetricDir } from '../../services/appPrefs';

const KM_TO_MI = 0.621371;

/**
 * 距离 / 速度：存储固定 km、km/h，显示按首选项「距离单位」换算（和重量单位分开，审查 distance-unit）。
 * 其它指标原样返回。
 */
export function distToDisplay(metric: string, v: number): number {
  if ((metric === 'distance' || metric === 'speed') && appPrefsNow().distUnit === 'mi') return v * KM_TO_MI;
  return v;
}

/** 输入框里打的数（当前距离单位）→ 存储用的 km / km/h；距离和速度没有负数。别的记录项原样过 */
export function distFromDisplay(metric: string, v: number): number {
  if (metric !== 'distance' && metric !== 'speed') return v;
  const n = Math.max(0, v);
  return appPrefsNow().distUnit === 'mi' ? n / KM_TO_MI : n;
}

/** 距离 / 速度留两位（0.05 km 不能写成 0.1，同只读历史 SetCapsule），其余一位（审查 gap-5#9） */
export const digitsOf = (metric: string): number => (metric === 'distance' || metric === 'speed' ? 2 : 1);

/** 显示单位的数按写出来的精度取整：先取整再相减，100.0172 lbs 和 100 lbs 写出来一样，差就是 0（审查 C83「+0 lbs」） */
export function roundShown(metric: string, v: number): number {
  const p = 10 ** digitsOf(metric);
  return metric === 'duration' ? Math.round(v) : Math.round(v * p) / p;
}

/** 存储的距离 / 速度对齐到写出来的精度（仍是 km、km/h）：mi 下原样重打 3.11 存回的是 5.00506，和原来的 5 得算同一个数 */
export const distAsShown = (metric: 'distance' | 'speed', v: number): number =>
  distFromDisplay(metric, roundShown(metric, distToDisplay(metric, v)));

const DEFAULT_INSTANCE_CONFIG: NonNullable<Exercise['instanceConfig']> = { bodyweightMode: 'none' };

function getExerciseConfig(
  exercise: Exercise,
): NonNullable<Exercise['instanceConfig']> {
  return exercise.instanceConfig || DEFAULT_INSTANCE_CONFIG;
}

/**
 * 负重/辅助标记（合并了旧的实例级 + 组级双层 bodyweightMode）。
 * 旧数据里的 'bodyweight' 档等价于「标准」（纯自重 = 隐藏重量列，走指标配置）。
 */
export type LoadMode = 'none' | 'weighted' | 'assisted';

export function getLoadMode(exercise: Exercise): LoadMode {
  const m = getExerciseConfig(exercise).bodyweightMode;
  return m === 'weighted' || m === 'assisted' ? m : 'none';
}

/**
 * 账本行的网格列宽（§6.1）。
 *
 * 父行、子组行、表头共用同一份，根治原先「表头 px-2 vs 行 p-3」的错位。
 * 行自己也要设一遍：只读的历史视图里没有 ExerciseCard 当父级，
 * 只靠父级下发的话 var(--cols) 会解析失败、网格塌成单列。
 */
export function ledgerCols(metricCount: number): string {
  // 组号 36 | 各指标 | 把手（收起的组合里：＋ 和把手） | 删组 44
  //
  // 把手列不取 44：它紧挨删组按钮，两个 44 并排会把指标列挤爆，
  // 撞上硬约束 1（抬眼 0.3 秒读到重量和次数）。36 有先例——
  // 组号胶囊本身就是 36×36 且承载长按；且它短按什么都不发生，按偏了没有代价。
  //
  // 指标 ≥3 时再收到 26：那种配置在 375px 上本来就装不下
  // （实测 26px 的「102.5」要 78px，而 3 指标每列只有 79px、输入框约 64px）。
  const grip = metricCount >= 3 ? 26 : 36;
  // minmax(0,1fr) 而不是 1fr：1fr 的自动最小值是 min-content，
  // 26px 数字撑不下时整行会横向溢出而不是让列收缩。
  // --ledger-tools：把手那一列放几个件。平时 1（只有把手）；训练页收起时是 2，最后一组的把手左边多一颗「＋」
  //（index.css .cards-folded、SetCapsule 的 onAdd）。只读的历史视图没人设它，取 1。
  return `36px repeat(${metricCount}, minmax(0, 1fr)) calc(${grip}px * var(--ledger-tools, 1)) 44px`;
}

/**
 * 指标列对应的单位标签（按 metric 类型 + 当前单位制 + 语言返回）。
 * - 自定义 → 用户给它定的单位，没定不显示
 * - weight → kg / lbs，负重/辅助标记体现在符号上（备忘用途，不参与统计）
 * - duration → 不显示（值本身就是 h:m:s）
 *
 * 放这里而不是组件里：账本行要在数值右下角内嵌单位（§6.1 删掉了 10px 表头副行），
 * 而只读的历史视图也要显示，两边都得拿到它。
 */
/** 这个指标往哪边算好：自建记录项看用户给它定的方向（没设过＝只记录不比），别的都是越大越好 */
export const metricDirOf = (metric: string): MetricDir => (metric.startsWith('custom_') ? (appPrefsNow().metricDefs[metric]?.dir ?? 'none') : 'up');

export function metricUnitLabel(
  metric: string,
  unit: string,
  isCn: boolean,
): string {
  switch (metric) {
    case 'weight':
      // 辅助 / 负重不记在单位上（原来写 +kg / −kg）：组行另起一个词（setWrite.loadWord）
      return unit === 'kg' ? 'kg' : 'lb';
    case 'reps':
      return isCn ? '次' : 'reps';
    case 'distance':
      return appPrefsNow().distUnit === 'mi' ? 'mi' : 'km';
    case 'speed':
      return appPrefsNow().distUnit === 'mi' ? 'mph' : 'km/h';
    default:
      // 自建记录项：用户定义时写的单位（只是文字）
      return appPrefsNow().metricDefs[metric]?.unit ?? '';
  }
}
