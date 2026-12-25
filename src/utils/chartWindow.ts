/**
 * 趋势图的时间窗口：图上画的是 [start, end] 这一段，档位（1 周 … 全部）和手势（捏合缩放、拖动平移）都只是在改它。
 * 纯函数，用例在 scripts/logic-check.mjs。
 */
import { dateFormat, monthDay } from './dateUtils';

const DAY = 86400000;

export interface TimeWindow {
  start: number;
  end: number;
}

/** 最远能到哪、最窄能缩到多窄 */
export interface WindowLimits extends TimeWindow {
  minSpan: number;
}

/** 身体数据最窄看一周：再窄，天天称的人图上也只剩三四个点 */
export const SPAN_WEEK = 7 * DAY;
/** 动作最窄看一个月：一个动作一周练一两次，再窄图上只剩一两场 */
export const SPAN_MONTH = 30 * DAY;

export type BodyRange = '1w' | '1m' | '3m' | '6m' | '1y' | 'all';
export const BODY_RANGES = ['1w', '1m', '3m', '6m', '1y', 'all'] as const;
/** 动作图不要最短的两档：最窄就是一个月（SPAN_MONTH） */
export const LIFT_RANGES = ['3m', '6m', '1y', 'all'] as const;
const RANGE_DAYS: Record<Exclude<BodyRange, 'all'>, number> = { '1w': 7, '1m': 30, '3m': 91, '6m': 183, '1y': 365 };

/** 动作图没选过档位时：历史不到半年看全部，再长先看半年 */
export const autoLiftRange = (firstTs: number, now: number): '6m' | 'all' => (now - firstTs > RANGE_DAYS['6m'] * DAY ? '6m' : 'all');

/** 档位上的字 */
export const rangeLabel = (r: BodyRange, isCn: boolean) =>
  ({
    '1w': isCn ? '1周' : '1W',
    '1m': isCn ? '1月' : '1M',
    '3m': isCn ? '3月' : '3M',
    '6m': isCn ? '6月' : '6M',
    '1y': isCn ? '1年' : '1Y',
    all: isCn ? '全部' : 'All',
  })[r];

/** 能看到的最大范围：第一条稍往前一点到现在；记录的时间还不到最窄宽度时也给足最窄宽度 */
export function windowBounds(firstTs: number, now: number, minSpan: number): WindowLimits {
  const lead = Math.max((now - firstTs) * 0.04, DAY);
  return { start: Math.min(firstTs - lead, now - minSpan), end: now, minSpan };
}

/** 档位对应的窗口：截止到现在往前数；比有记录的时间还长的档位只到最早那条，不留一大片空白 */
export function presetWindow(range: BodyRange, bounds: TimeWindow): TimeWindow {
  const start = range === 'all' ? bounds.start : Math.max(bounds.start, bounds.end - RANGE_DAYS[range] * DAY);
  return { start, end: bounds.end };
}

/**
 * 把一个 span 这么宽的窗口摆到「anchorTs 这个时刻落在图上横向 anchorFrac（0 左缘 … 1 右缘）处」。
 * 平移、捏合、滚轮都是它：手指按住的那个时刻跟着手指走，宽度按两指间距变。
 * 宽度夹在最窄宽度和全部之间；摆出界就整段推回来，宽度不变。
 */
export function placeWindow(span: number, anchorTs: number, anchorFrac: number, bounds: WindowLimits): TimeWindow {
  const s = Math.min(Math.max(span, bounds.minSpan), bounds.end - bounds.start);
  const start = Math.min(Math.max(anchorTs - anchorFrac * s, bounds.start), bounds.end - s);
  return { start, end: start + s };
}

const DAY_STEPS = [1, 2, 7, 14];
const MONTH_STEPS = [1, 2, 3, 6, 12, 24, 60, 120];
const MAX_TICKS = 5;

/**
 * 时间轴刻度：落在日历上（隔天、周一、月初、年初），窗口多宽都不超过 5 个。
 * 刻度跟着日期走，不跟着窗口走：拖动时它和曲线一起移动，不会原地换字（所以不按窗口均匀等分）。
 * 也不落在数据点上：那样疏密跟着记录的频率走，读不出时间。
 */
export function calendarTicks(win: TimeWindow, isCn: boolean): { ticks: number[]; format: (ts: number) => string } {
  const days = (win.end - win.start) / DAY;
  const ticks: number[] = [];
  const from = new Date(win.start);
  const dayStep = DAY_STEPS.find(st => days / st <= MAX_TICKS);
  if (dayStep) {
    for (let d = new Date(from.getFullYear(), from.getMonth(), from.getDate()); d.getTime() <= win.end; d.setDate(d.getDate() + 1)) {
      // 从 1970-01-01（周四）数起的第几天，+3 让 7 的倍数落在周一
      const n = Math.round(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / DAY) + 3;
      if (n % dayStep === 0 && d.getTime() >= win.start) ticks.push(d.getTime());
    }
    return {
      ticks,
      format: ts => {
        const d = new Date(ts);
        return isCn ? `${d.getMonth() + 1}月${d.getDate()}日` : monthDay(d, false);
      },
    };
  }
  const monthStep = MONTH_STEPS.find(st => days / 30.44 / st <= MAX_TICKS) ?? MONTH_STEPS[MONTH_STEPS.length - 1];
  for (let d = new Date(from.getFullYear(), from.getMonth(), 1); d.getTime() <= win.end; d.setMonth(d.getMonth() + 1)) {
    if ((d.getFullYear() * 12 + d.getMonth()) % monthStep === 0 && d.getTime() >= win.start) ticks.push(d.getTime());
  }
  return {
    ticks,
    format: ts => {
      const d = new Date(ts);
      // 一月带年份：往回拖过一年时，轴上看得出跨年了
      if (monthStep >= 12) return isCn ? `${d.getFullYear()}年` : String(d.getFullYear());
      if (d.getMonth() === 0) return isCn ? `${String(d.getFullYear()).slice(2)}年1月` : String(d.getFullYear());
      return isCn ? `${d.getMonth() + 1}月` : dateFormat('en-US', { month: 'short' }).format(d);
    },
  };
}
