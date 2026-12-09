/**
 * 「我的」页点活跃度里有训练的格子：回首页「按时间」并定位到那一天。
 * 想看的那天记在模块里（同 TimelineView 的 keptLimit 写法）：首页是重挂的，挂载后展开到包含那天再滚过去、用完清掉。
 */
import { storage } from '../../services/appStorage';
import { localYmd } from './dateUtils';

export const DASHBOARD_VIEW_KEY = 'fitlog_dashboard_view';

let wanted: string | null = null;

export function wantTimelineDay(ymd: string): void {
  wanted = ymd;
  storage.setItem(DASHBOARD_VIEW_KEY, 'timeline');
}
export const peekTimelineDay = (): string | null => wanted;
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
