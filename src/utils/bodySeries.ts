/**
 * 身体数据（体重 + 各项指标）共用的一串点和它上面的读数：区间统计、每周变化、7 天均线、一次记几项。
 * 体重存 kg、显示按顶栏单位；指标存什么单位显示什么。纯函数，用例在 scripts/logic-check.mjs。
 */
import { Goal, Measurement, WeightEntry } from '../../types';
import { KG_TO_LBS } from '../constants';
import { parseWeight } from './format';
import { clampBodyweightD } from './load';
import { localYmd } from './dateUtils';
import { moveToLocalDay, sameUnit } from './measurementLog';

const DAY = 86400000;
const r1 = (v: number) => Math.round(v * 10) / 10;

export interface BodyPoint {
  id: string;
  ts: number;
  /** 显示单位下的数（体重已按顶栏单位换算，不取整） */
  v: number;
}

/** 体重记录 → 显示单位下的点，从早到晚 */
export function weightPoints(entries: readonly WeightEntry[], unit: 'kg' | 'lbs'): BodyPoint[] {
  return entries
    .map(e => ({ id: e.id, ts: new Date(e.date).getTime(), v: unit === 'lbs' ? e.weight * KG_TO_LBS : e.weight }))
    .sort((a, b) => a.ts - b.ts);
}

/**
 * 一项指标的点：按日期从早到晚，只留和最新一条同单位的（cm 和 in 的点画在一根线上会连成锯齿，审查 C76）。
 * 和卡面 latestByMetric 的 delta 规则一致：单位不同的没法比。
 */
export function metricPoints(measurements: Measurement[], name: string): { unit: string; points: BodyPoint[] } {
  const sorted = measurements
    .filter(m => m.name === name)
    .sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());
  const unit = sorted[sorted.length - 1]?.unit ?? '';
  return { unit, points: sorted.filter(m => sameUnit(m.unit, unit)).map(m => ({ id: m.id, ts: new Date(m.date).getTime(), v: m.value })) };
}

export interface WindowStats {
  /** 这段时间里最后一条 − 第一条；只有一条＝ null */
  change: number | null;
  /** 第一条到最后一条隔了几天 */
  days: number;
  min: number;
  max: number;
  /** 每周变多少（最小二乘斜率 × 7）：隔了不到 14 天或不足 3 条时一两次称重就能把它带偏，不给 */
  perWeek: number | null;
}

/** 图上这一段（start 到 end，两头都含）的点上的读数；这段时间一条都没有＝ null。数都取到一位小数 */
export function windowStats(points: readonly BodyPoint[], start: number, end: number): WindowStats | null {
  const win = points.filter(p => p.ts >= start && p.ts <= end);
  if (!win.length) return null;
  const first = win[0];
  const last = win[win.length - 1];
  const span = last.ts - first.ts;
  const perDay = dailySlope(win);
  return {
    change: win.length > 1 ? r1(last.v - first.v) : null,
    days: Math.round(span / DAY),
    min: r1(Math.min(...win.map(p => p.v))),
    max: r1(Math.max(...win.map(p => p.v))),
    perWeek: perDay == null ? null : r1(perDay * 7),
  };
}

/** 一串点每天变多少（最小二乘斜率）；不足 3 条或首尾隔不到 14 天＝ null：一两次称重就能把它带偏 */
function dailySlope(win: readonly BodyPoint[]): number | null {
  if (win.length < 3 || win[win.length - 1].ts - win[0].ts < 14 * DAY) return null;
  const mx = win.reduce((s, p) => s + p.ts, 0) / win.length;
  const my = win.reduce((s, p) => s + p.v, 0) / win.length;
  const sxx = win.reduce((s, p) => s + (p.ts - mx) ** 2, 0);
  const sxy = win.reduce((s, p) => s + (p.ts - mx) * (p.v - my), 0);
  return (sxy / sxx) * DAY;
}

/** eta＝照现在的速度哪天到；away＝方向反了或没在动，到不了 */
export type GoalEta = { kind: 'eta'; ts: number } | { kind: 'away' };

/**
 * 体重目标预计哪天到：最近 4 周的斜率，从最新一条往后推。
 * 固定看最近 4 周，不跟图上的窗口走（一缩放日期就跳），也不拿更早的速度估（减到后面都会慢下来）。
 * 不说（null）：这 4 周的记录不够算斜率（含最近没称）、已经到了、照这个速度要一年以上。
 * 一年开外不给日期：慢成那样的斜率多半是称重的日常起伏（每周不到 0.1 就能推出一年半后的某一天），写出某月某日是假精确。
 */
export function goalEta(points: readonly BodyPoint[], target: number, now: number): GoalEta | null {
  const perDay = dailySlope(points.filter(p => p.ts >= now - 28 * DAY));
  if (perDay == null) return null;
  const latest = points[points.length - 1];
  const toGo = target - latest.v;
  if (r1(toGo) === 0) return null;
  // 一周动不到 0.05（写出来是 0）也算没在动
  if (Math.abs(perDay * 7) < 0.05 || perDay > 0 !== toGo > 0) return { kind: 'away' };
  const days = toGo / perDay;
  return days > 365 ? null : { kind: 'eta', ts: latest.ts + days * DAY };
}

/**
 * 7 天均线：每个点＝它往前 7 天内（含自己）各次的平均，和 points 一一对应。
 * 给一周称三次以上的人看走向用；称得不够密时均线只是把原线带偏，不画。
 * 密不密只看图上画出来的那一段（start 到 end）：这段不足 8 条、或不到一半的点在 7 天内凑得齐 3 次＝ null。
 * 以前称得稀、最近天天称的人，看近 3 个月有均线，看全部没有。
 */
export function trailingMean(points: readonly BodyPoint[], start: number, end: number): number[] | null {
  let lo = 0;
  let sum = 0;
  let shown = 0;
  let dense = 0;
  const out = points.map((p, i) => {
    sum += p.v;
    while (points[lo].ts < p.ts - 7 * DAY) sum -= points[lo++].v;
    const n = i - lo + 1;
    if (p.ts >= start && p.ts <= end) {
      shown++;
      if (n >= 3) dense++;
    }
    return sum / n;
  });
  return shown >= 8 && dense * 2 >= shown ? out : null;
}

/** 图上的一个点。edge＝线在窗口边上的补点：插值出来的，不是一次记录，不画点、不能点读 */
export interface ChartDatum {
  ts: number;
  val?: number;
  avg?: number;
  edge?: true;
}

/**
 * 窗口（start 到 end）里要画的那一串：窗口里的记录（shown），加上线穿出窗口的地方在边上的补点（和窗口外最近一条之间插值）。
 * 这样线一直画到图的边上，而画进去的点全在窗口里 —— 图就不用按窗口裁切。裁切会把贴着右边缘的线尾读数一起切掉一半。
 * 有均线时补点只带均线的高度：原始值那一串只画点、不连线。lastIndex＝最后一条记录在 data 里的位置（线尾读数挂在它上面），没有＝ −1。
 */
export function windowSeries(
  points: readonly BodyPoint[],
  mean: readonly number[] | null,
  start: number,
  end: number,
): { data: ChartDatum[]; shown: { ts: number; val: number; avg?: number }[]; lastIndex: number } {
  let i0 = points.findIndex(p => p.ts >= start);
  if (i0 < 0) i0 = points.length;
  let i1 = i0 - 1;
  while (i1 + 1 < points.length && points[i1 + 1].ts <= end) i1++;
  const shown = points.slice(i0, i1 + 1).map((p, k) => ({ ts: p.ts, val: p.v, avg: mean?.[i0 + k] }));
  // 线在 ts 这一刻的高度：夹着它的两条记录 points[i − 1]、points[i] 之间插值；有一边没有记录就没有线
  const edge = (i: number, ts: number): ChartDatum[] => {
    const a = points[i - 1];
    const b = points[i];
    if (!a || !b || a.ts === ts || b.ts === ts) return [];
    const k = (ts - a.ts) / (b.ts - a.ts);
    return [mean ? { ts, avg: mean[i - 1] + (mean[i] - mean[i - 1]) * k, edge: true } : { ts, val: a.v + (b.v - a.v) * k, edge: true }];
  };
  const left = edge(i0, start);
  return { data: [...left, ...shown, ...edge(i1 + 1, end)], shown, lastIndex: shown.length ? left.length + shown.length - 1 : -1 };
}

/** 列表里每条比上一条（更早的那条）变了多少，按 id 取；最早一条没有 */
export function stepDeltas(points: readonly BodyPoint[]): Map<string, number> {
  const out = new Map<string, number>();
  for (let i = 1; i < points.length; i++) out.set(points[i].id, r1(points[i].v - points[i - 1].v));
  return out;
}

/** 带号的一位小数：+1.2 / −0.5 / 0（负号用 −，和卡面一致） */
export function signed1(v: number): string {
  const r = r1(v);
  return r > 0 ? `+${r}` : r < 0 ? `−${Math.abs(r)}` : '0';
}

/**
 * 这一项上最近建的那个目标的目标值（存储单位：体重是 kg，指标是它自己的单位）；没有＝ null。
 * 指标认名字不分大小写、单位同 sameUnit（和目标卡 goalView 一个口径）。
 */
export function seriesTarget(goals: readonly Goal[], of: 'weight' | { name: string; unit: string }): number | null {
  const hit = goals
    .filter(g =>
      of === 'weight'
        ? g.type === 'weight'
        : g.type === 'measure' && !!g.measure && g.measure.name.toLowerCase() === of.name.toLowerCase() && sameUnit(g.measure.unit, of.unit),
    )
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
  return hit ? hit.targetValue : null;
}

/** 新建指标时给的常见项：点一下带出名字和单位，不用自己打 */
const PRESETS: { cn: string; en: string; pct?: true }[] = [
  { cn: '体脂', en: 'Body fat', pct: true },
  { cn: '腰围', en: 'Waist' },
  { cn: '胸围', en: 'Chest' },
  { cn: '臀围', en: 'Hips' },
  { cn: '上臂围', en: 'Upper arm' },
  { cn: '大腿围', en: 'Thigh' },
  { cn: '小腿围', en: 'Calf' },
  { cn: '肩围', en: 'Shoulders' },
];

/** 还没建过的常见项（两种语言的名字都算建过）；长度单位跟顶栏：kg → cm，lb → in */
export function presetChoices(existing: readonly string[], isCn: boolean, unit: 'kg' | 'lbs'): { name: string; unit: string }[] {
  const have = new Set(existing.map(n => n.trim().toLowerCase()));
  return PRESETS.filter(p => !have.has(p.cn) && !have.has(p.en.toLowerCase())).map(p => ({
    name: isCn ? p.cn : p.en,
    unit: p.pct ? '%' : unit === 'lbs' ? 'in' : 'cm',
  }));
}

/** 「体重」不是一项指标：它有自己的记录和单位换算，建成指标就分成两份，首页和体重目标都读不到 */
export const isWeightName = (name: string): boolean => ['体重', 'weight', 'body weight', 'bodyweight'].includes(name.trim().toLowerCase());

/**
 * 表单里填的体重（显示单位，一位小数）→ kg。
 * anchorKg＝这一格里的数原本对应的精确值（编辑的那一条，或切单位前换出来的）：填的还是它在这个单位下的写法就认回它。
 * 弹窗里切单位、切回来、原样保存，154 lb 不会变成 69.9 kg、再显示成 154.1 lb（同 goalProgress.targetFromShown）。
 */
export function bodyWeightKg(shown: number, unit: 'kg' | 'lbs', anchorKg?: number | null): number {
  if (anchorKg != null && r1(unit === 'lbs' ? anchorKg * KG_TO_LBS : anchorKg) === r1(shown)) return anchorKg;
  return parseWeight(shown, unit);
}

export interface BodyBatch {
  weight: WeightEntry | null;
  rows: Measurement[];
}

/**
 * 一次记几项：填了的各存一条，同一个日期。今天＝现在，补记＝那天的这个钟点；晚于今天的按今天。
 * 体重按显示单位收、夹到体重范围后存 kg（anchorKg 见 bodyWeightKg）。id 逐条错开 1ms（同一毫秒里几条不能撞）。
 */
export function buildBodyBatch(
  input: { ymd: string; weight: number | null; unit: 'kg' | 'lbs'; anchorKg?: number | null; values: { name: string; unit: string; value: number }[] },
  now: Date,
  userId: string,
): BodyBatch {
  const nowIso = now.toISOString();
  const today = localYmd(now);
  const date = moveToLocalDay(nowIso, input.ymd > today ? today : input.ymd);
  const base = now.getTime();
  return {
    weight:
      input.weight == null
        ? null
        : { id: String(base), userId, weight: bodyWeightKg(clampBodyweightD(input.weight, input.unit), input.unit, input.anchorKg), date, updatedAt: nowIso },
    rows: input.values.map((v, i) => ({
      id: String(base + 1 + i),
      userId,
      name: v.name,
      value: v.value,
      unit: v.unit.trim(),
      date,
      updatedAt: nowIso,
    })),
  };
}
