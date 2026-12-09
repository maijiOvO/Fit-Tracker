/**
 * 日程页「看的是哪个月、选中哪天」：日程页每次回来都是重挂的，所以记在模块里（同一天之内接着看）。
 * 保存 / 排好一份计划后调 focusScheduleDay：回到计划页的「日程」子页，落在那一天，别让人在原来那天找不到刚改的计划。
 */
import { storage } from '../../services/appStorage';
import { localYmd } from './dateUtils';

export const PLAN_SUBVIEW_KEY = 'fitlog_plan_subview';

/** 日期键所在那个月的 1 号（本地零点） */
export const monthOfKey = (key: string): Date => {
  const [y, m] = key.split('-').map(Number);
  return new Date(y, m - 1, 1);
};

export interface KeptScheduleView {
  today: string;
  viewMonth: Date;
  selectedDate: string;
}

let kept: KeptScheduleView | null = null;

export const readScheduleView = (): KeptScheduleView | null => kept;
export const keepScheduleView = (v: KeptScheduleView): void => {
  kept = v;
};

export function focusScheduleDay(ymd: string): void {
  kept = { today: localYmd(new Date()), viewMonth: monthOfKey(ymd), selectedDate: ymd };
  storage.setItem(PLAN_SUBVIEW_KEY, 'schedule');
}
