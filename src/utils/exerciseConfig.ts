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

/** 输入框里打的数（当前距离单位）→ 存储用的 km / km/h */
export function distFromDisplay(metric: string, v: number): number {
  if ((metric === 'distance' || metric === 'speed') && appPrefsNow().distUnit === 'mi') return v / KM_TO_MI;
  return v;
}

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
export function ledgerCols(metricCount: number, firstCol = 36): string {
  // 组号 36 | 各指标 | 力竭 | 删组 44
  //
  // 力竭列不取 44：它紧挨删组按钮，两个 44 并排会把指标列挤爆，
  // 撞上硬约束 1（抬眼 0.3 秒读到重量和次数）。36 有先例——
  // 组号胶囊本身就是 36×36 且承载长按；且它左右两侧误触的代价都很低
  // （左边是输入框，点了只是聚焦；右边删组点错了有顶栏的全局撤销）。
  //
  // 指标 ≥3 时再收到 26：那种配置在 375px 上本来就装不下
  // （实测 26px 的「102.5」要 78px，而 3 指标每列只有 79px、输入框约 64px，
  // 加这一列之前就已经在溢出）。收窄是为了不把已经紧的场景推得更远。
  const fail = metricCount >= 3 ? 26 : 36;
  // minmax(0,1fr) 而不是 1fr：1fr 的自动最小值是 min-content，
  // 26px 数字撑不下时整行会横向溢出而不是让列收缩。
  // firstCol：交替组的组号前多一个动作简称（「收」「展」），首列放宽
  return `${firstCol}px repeat(${metricCount}, minmax(0, 1fr)) ${fail}px 44px`;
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
  loadMode: LoadMode = 'none',
): string {
  switch (metric) {
    case 'weight': {
      const u = unit === 'kg' ? 'kg' : 'lbs';
      return loadMode === 'weighted' ? `+${u}` : loadMode === 'assisted' ? `−${u}` : u;
    }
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
