/**
 * 「按动作」历史的显示换算：存储单位 → 显示单位、指标名、一组的写法。
 * 列表 / 详情 / 趋势图共用，数字长相要一致。
 */
import { Language, type SetLog } from '../../types';
import { translations } from '../../translations';
import { KG_TO_LBS } from '../constants';
import { digitsOf, distToDisplay, metricDirOf, metricUnitLabel } from './exerciseConfig';
import { pad2, plural, unitText } from './format';
import { E1RM, type ChartRange, type SetRef } from './liftHistory';
import type { BodyRange } from './chartWindow';
import type { RecordKind } from './prRecords';

/** 图表时间范围的四档与分段按钮文案（首页体重图 / 力量史同一套） */
export const CHART_RANGES: ChartRange[] = ['3m', '6m', '1y', 'all'];
/** 档位上的字：动作图用后四档，身体数据的图多「1周」「1月」两档 */
export const rangeLabel = (r: BodyRange, isCn: boolean) =>
  ({
    '1w': isCn ? '1周' : '1W',
    '1m': isCn ? '1月' : '1M',
    '3m': isCn ? '3月' : '3M',
    '6m': isCn ? '6月' : '6M',
    '1y': isCn ? '1年' : '1Y',
    all: isCn ? '全部' : 'All',
  })[r];

/** 数值智能去零：80 而不是 80.00；默认最多一位小数（§6.5） */
export function trimNum(v: number, digits = 1): string {
  const p = 10 ** digits;
  return String(Math.round(v * p) / p);
}

const isLoadMetric = (metric: string) => metric === 'weight' || metric === E1RM;

/** 存储单位 → 显示单位的数 */
export function toDisplay(metric: string, v: number, unit: 'kg' | 'lbs'): number {
  if (isLoadMetric(metric)) return unit === 'lbs' ? v * KG_TO_LBS : v;
  return distToDisplay(metric, v);
}

export function metricLabel(metric: string, lang: Language): string {
  const isCn = lang === Language.CN;
  if (metric === E1RM) return isCn ? '估算 1RM' : 'Est. 1RM';
  const t = translations[metric as keyof typeof translations] as Record<string, string> | undefined;
  return t?.[lang] || metric.replace('custom_', '');
}

/** 纪录的种类名（刊末页的牌、动作详情逐场的 PR 标）；自建项写它自己的名字 */
export function recordLabel(kind: RecordKind, lang: Language): string {
  const isCn = lang === Language.CN;
  switch (kind) {
    case 'weight': return isCn ? '最大重量' : 'Heaviest';
    case 'e1rm': return metricLabel(E1RM, lang);
    case 'volume': return isCn ? '单组容量' : 'Set volume';
    case 'reps': return isCn ? '次数' : 'Reps';
    case 'distance': return isCn ? '最远' : 'Farthest';
    case 'speed': return isCn ? '最快' : 'Fastest';
    case 'duration': return isCn ? '最长' : 'Longest';
    default: return metricLabel(kind, lang);
  }
}

/**
 * 指标的单位后缀：重量类跟重量单位；距离 / 速度跟首选项的距离单位（审查 B9：原来有氧的历史不写单位）；
 * 时长写成时:分:秒，不带后缀；自建项写用户定的单位；次数不写
 */
export function metricUnit(metric: string, unit: 'kg' | 'lbs'): string {
  if (isLoadMetric(metric)) return unitText(unit);
  if (metric === 'distance' || metric === 'speed' || metric.startsWith('custom_')) return metricUnitLabel(metric, unit, false);
  return '';
}

/** 秒 → 1:05:30 / 25:00（时长指标的显示） */
export function clockOf(sec: number): string {
  const t = Math.max(0, Math.round(sec));
  const h = Math.floor(t / 3600);
  const m = Math.floor((t % 3600) / 60);
  const s = t % 60;
  return h > 0 ? `${h}:${pad2(m)}:${pad2(s)}` : `${m}:${pad2(s)}`;
}

/** 已经换成显示单位的数怎么写：时长写成时:分:秒，距离 / 速度最多两位小数，其余一位 */
export function formatShown(metric: string, v: number): string {
  return metric === 'duration' ? clockOf(v) : trimNum(v, digitsOf(metric));
}

/** 存储单位的一个指标值 → 显示（换单位 + 写法） */
export function formatMetric(metric: string, v: number, unit: 'kg' | 'lbs'): string {
  return formatShown(metric, toDisplay(metric, v, unit));
}

/**
 * 负荷的写法。带号的动作：+10 / −20 / 自重；普通动作：90。
 */
export function formatLoad(kg: number, unit: 'kg' | 'lbs', signed: boolean, isCn: boolean): string {
  const v = trimNum(unit === 'lbs' ? kg * KG_TO_LBS : kg);
  if (!signed) return v;
  if (Number(v) === 0) return isCn ? '自重' : 'BW';
  return kg > 0 ? `+${v}` : `−${v.replace('-', '')}`;
}

/**
 * 一组：90×3。没有次数就只写重量。
 * tracksWeight 是这个动作的记录项里开没开「重量」：没开只写次数（「16 次」），不拼 0 和 ×。
 */
export function formatSet(set: SetRef, unit: 'kg' | 'lbs', signed: boolean, isCn: boolean, tracksWeight = true): string {
  if (!tracksWeight) return set.reps > 0 ? `${set.reps} ${isCn ? '次' : plural(set.reps, 'rep')}` : '';
  const load = formatLoad(set.kg, unit, signed, isCn);
  return set.reps > 0 ? `${load}×${set.reps}` : load;
}

/**
 * 一组里重量、次数以外的记录项：时长、距离、速度、自定义项（带名字），没值的不写（审查 gap-5#6：有氧的「上次」原来写成 0×0）。
 * 「30:00 5 km」
 */
export function metricsTail(set: Pick<SetLog, 'duration' | 'distance' | 'speed'>, metrics: string[], unit: 'kg' | 'lbs', lang: Language): string {
  return metrics
    .filter(m => m !== 'weight' && m !== 'reps')
    .flatMap(m => {
      const raw = (set as unknown as Record<string, unknown>)[m];
      const v = Number(raw) || 0;
      // 越小越好的项记了 0 是个成绩，要写出来
      if (!v && !(raw === 0 && metricDirOf(m) === 'down')) return [];
      if (m === 'duration') return [formatMetric(m, v, unit)];
      if (m === 'distance' || m === 'speed') return [`${formatMetric(m, v, unit)} ${metricUnit(m, unit)}`];
      return [`${metricLabel(m, lang)} ${trimNum(v)}${metricUnit(m, unit) && ` ${metricUnit(m, unit)}`}`];
    })
    .join(' ');
}

/**
 * 一场里挑出来的那一组（prefillSource.bestSetIn / vsLastSession）：记重量或次数的写「100×5」，有氧接时长、距离（「30:00 5 km」），
 * 负重平板写「30 1:00」，只记时长的平板写「1:30」（审查 C85），只记次数的写「16 次」。刊末页「比上次」和选动作弹层每行的「上次」共用
 */
export function bestSetText(
  s: SetRef & Pick<SetLog, 'duration' | 'distance' | 'speed'>,
  metrics: string[],
  unit: 'kg' | 'lbs',
  signed: boolean,
  isCn: boolean,
  lang: Language,
): string {
  return [metrics.includes('weight') || metrics.includes('reps') ? formatSet(s, unit, signed, isCn, metrics.includes('weight')) : '', metricsTail(s, metrics, unit, lang)]
    .filter(Boolean)
    .join(' ');
}

/**
 * 卡头「上次」的一组：记录项里有重量才写重量（load 是调用方写好的，递减档已用 → 连上），有次数才写 ×次（没开重量就只写次数），其余项接 metricsTail。
 * 「100×5」「16」「30:00 5 km」「30 1:00」
 */
export function lastSetLine(load: string, set: SetLog, metrics: string[], unit: 'kg' | 'lbs', lang: Language): string {
  const reps = Number(set.reps) || 0;
  // 没开重量只写次数：不留孤零零的「×」
  const head = `${metrics.includes('weight') ? load : ''}${metrics.includes('reps') ? (metrics.includes('weight') ? `×${reps}` : String(reps)) : ''}`;
  return [head, metricsTail(set, metrics, unit, lang)].filter(Boolean).join(' ');
}

/** 10-14；不是今年的带上年份 */
export function shortDate(ts: number, isCn: boolean): string {
  const d = new Date(ts);
  const sameYear = d.getFullYear() === new Date().getFullYear();
  if (isCn) {
    const md = `${d.getMonth() + 1}月${d.getDate()}日`;
    return sameYear ? md : `${d.getFullYear()}年${md}`;
  }
  return d.toLocaleDateString('en-US', sameYear
    ? { month: 'short', day: 'numeric' }
    : { year: 'numeric', month: 'short', day: 'numeric' });
}

/** 按馆看器械时的馆名；没标馆的旧训练归在一起 */
export const gymLabel = (gym: string | undefined, isCn: boolean) => gym || (isCn ? '未标馆' : 'No gym');

/** 英文句首 / 单独一行用的相对时间：首字母大写（Today / Yesterday / 9d ago） */
export const agoHead = (ts: number, isCn: boolean): string => {
  const s = agoLabel(ts, isCn);
  return s.charAt(0).toUpperCase() + s.slice(1);
};

/** 上次练是多久之前：今天 / 昨天 / 5 天前 / 3 周前 / 2 个月前 */
export function agoLabel(ts: number, isCn: boolean, now = Date.now()): string {
  const startOf = (t: number) => {
    const d = new Date(t);
    d.setHours(0, 0, 0, 0);
    return d.getTime();
  };
  const days = Math.round((startOf(now) - startOf(ts)) / 86400000);
  if (days <= 0) return isCn ? '今天' : 'today';
  if (days === 1) return isCn ? '昨天' : 'yesterday';
  if (days < 14) return isCn ? `${days} 天前` : `${days}d ago`;
  if (days < 60) {
    const w = Math.round(days / 7);
    return isCn ? `${w} 周前` : `${w}w ago`;
  }
  if (days < 365) {
    const m = Math.round(days / 30);
    return isCn ? `${m} 个月前` : `${m}mo ago`;
  }
  const y = Math.floor(days / 365);
  return isCn ? `${y} 年前` : `${y}y ago`;
}
