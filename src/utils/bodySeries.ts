/**
 * 身体数据（体重 + 各项指标）共用的一串点和它上面的读数：区间统计、每周变化、7 天均线、一次记几项。
 * 体重存 kg、显示按顶栏单位；指标存什么单位显示什么。纯函数，用例在 scripts/logic-check.mjs。
 */
import { Goal, Measurement, WeightEntry } from '../../types';
import { KG_TO_LBS } from '../constants';
import { parseWeight } from './format';
import { clampBodyweightD } from './load';
import { localYmd } from './dateUtils';
import { metricSeries, moveToLocalDay, sameUnit } from './measurementLog';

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

/** 一项指标的点：只留和最新一条同单位的（口径同 metricSeries），从早到晚 */
export function metricPoints(measurements: Measurement[], name: string): { unit: string; points: BodyPoint[] } {
  const s = metricSeries(measurements, name);
  return { unit: s.unit, points: s.points.map(m => ({ id: m.id, ts: new Date(m.date).getTime(), v: m.value })) };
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

/** start 之后的点上的读数；这段时间一条都没有＝ null。数都取到一位小数 */
export function windowStats(points: readonly BodyPoint[], start: number): WindowStats | null {
  const win = points.filter(p => p.ts >= start);
  if (!win.length) return null;
  const first = win[0];
  const last = win[win.length - 1];
  const span = last.ts - first.ts;
  let perWeek: number | null = null;
  if (win.length >= 3 && span >= 14 * DAY) {
    const mx = win.reduce((s, p) => s + p.ts, 0) / win.length;
    const my = win.reduce((s, p) => s + p.v, 0) / win.length;
    const sxx = win.reduce((s, p) => s + (p.ts - mx) ** 2, 0);
    const sxy = win.reduce((s, p) => s + (p.ts - mx) * (p.v - my), 0);
    perWeek = r1((sxy / sxx) * 7 * DAY);
  }
  return {
    change: win.length > 1 ? r1(last.v - first.v) : null,
    days: Math.round(span / DAY),
    min: r1(Math.min(...win.map(p => p.v))),
    max: r1(Math.max(...win.map(p => p.v))),
    perWeek,
  };
}

/**
 * 7 天均线：每个点＝它往前 7 天内（含自己）各次的平均，和 points 一一对应。
 * 给一周称三次以上的人看走向用；称得不够密时均线只是把原线带偏，不画。
 * 密不密只看 start 之后（图上画出来的那一段）：这段不足 8 条、或不到一半的点在 7 天内凑得齐 3 次＝ null。
 * 以前称得稀、最近天天称的人，看近 3 个月有均线，看全部没有。
 */
export function trailingMean(points: readonly BodyPoint[], start: number): number[] | null {
  let lo = 0;
  let sum = 0;
  let shown = 0;
  let dense = 0;
  const out = points.map((p, i) => {
    sum += p.v;
    while (points[lo].ts < p.ts - 7 * DAY) sum -= points[lo++].v;
    const n = i - lo + 1;
    if (p.ts >= start) {
      shown++;
      if (n >= 3) dense++;
    }
    return sum / n;
  });
  return shown >= 8 && dense * 2 >= shown ? out : null;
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

export interface BodyBatch {
  weight: WeightEntry | null;
  rows: Measurement[];
}

/**
 * 一次记几项：填了的各存一条，同一个日期。今天＝现在，补记＝那天的这个钟点；晚于今天的按今天。
 * 体重按显示单位收、夹到体重范围后存 kg。id 逐条错开 1ms（同一毫秒里几条不能撞）。
 */
export function buildBodyBatch(
  input: { ymd: string; weight: number | null; unit: 'kg' | 'lbs'; values: { name: string; unit: string; value: number }[] },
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
        : { id: String(base), userId, weight: parseWeight(clampBodyweightD(input.weight, input.unit), input.unit), date, updatedAt: nowIso },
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
