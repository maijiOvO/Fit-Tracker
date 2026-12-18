/**
 * 「我的」页活跃度点读行的「看这天 / 周 / 月」：回首页「按时间」并定位到那一天。
 * 想看的那天记在模块里（同 TimelineView 的 keptLimit 写法）：首页是重挂的，挂载后展开到包含那天再滚过去、用完清掉。
 */
import { storage } from '../../services/appStorage';
import { localYmd } from './dateUtils';
import type { HeatScale } from './heatmapDays';

export const DASHBOARD_VIEW_KEY = 'fitlog_dashboard_view';
export const GRANULARITY_STORAGE_KEY = 'fitlog_timeline_granularity';

let wanted: string | null = null;
let wantedGroup = false;

/** 看一周 / 一个月时把时间线换到同一档（那一周、那个月排成一组）；看某一天不动档位，哪一档都找得到那天的卡 */
export function wantTimelineDay(ymd: string, scale: HeatScale): void {
  wanted = ymd;
  wantedGroup = scale !== 'day';
  storage.setItem(DASHBOARD_VIEW_KEY, 'timeline');
  if (wantedGroup) storage.setItem(GRANULARITY_STORAGE_KEY, scale);
}
export const peekTimelineDay = (): string | null => wanted;
/** 要看的是那天所在的一整组（周 / 月），滚到组头；否则滚到那天的卡 */
export const peekTimelineGroup = (): boolean => wantedGroup;
export const clearTimelineDay = (): void => {
  wanted = null;
};

/**
 * 时间线先挂前 limit 场（新的在前）：要把 ymd 那天的卡都挂上，至少得挂多少场。那天没有训练返回 0。
 * dates 是各场的 date（ISO），不要求有序。
 */
export function timelineLimitFor(dates: string[], ymd: string): number {
  const desc = [...dates].sort((a, b) => new Date(b).getTime() - new Date(a).getTime());
  let last = -1;
  desc.forEach((d, i) => {
    if (localYmd(new Date(d)) === ymd) last = i;
  });
  return last + 1;
}
