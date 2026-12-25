/**
 * 日期时间工具函数
 */
import { appPrefsNow } from '../../services/appPrefs';
import { pad2 } from './format';

const formatters = new Map<string, Intl.DateTimeFormat>();
/**
 * 按 (语言, 选项) 缓存的日期格式化器：toLocaleDateString 每调一次现建一个，时间线两千场光建格式化器就要一百多毫秒（审查 scale-perf#1）。
 * opts 的键序当缓存键的一部分，同一处调用写法固定就能命中。时差也算进键里：格式化器建好就锁定当时的时区，
 * 飞到别处 App 没重启，日期会停在原来的时区
 */
export function dateFormat(locale: string, opts: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
  const key = `${locale}|${new Date().getTimezoneOffset()}|${JSON.stringify(opts)}`;
  let f = formatters.get(key);
  if (!f) formatters.set(key, (f = new Intl.DateTimeFormat(locale, opts)));
  return f;
}

/** 首选项「每周开始于」：0 = 周日，1 = 周一（默认） */
const weekStartDay = (): 0 | 1 => (appPrefsNow().weekStart === 'sun' ? 0 : 1);

/** d 是它那一周的第几天（0 = 一周的第一天，按首选项） */
export const dayOfWeekIndex = (d: Date): number => (d.getDay() - weekStartDay() + 7) % 7;

/**
 * d 那一周第一天的零点。只能这样一步算到位，不能先归零再减天数：
 * 零点拨夏令时的那天归零落在 01:00，减完仍是 01:00，那周第一天零点到一点练的会漏掉（圣地亚哥、开罗）
 */
export const startOfWeek = (d: Date): Date => new Date(d.getFullYear(), d.getMonth(), d.getDate() - dayOfWeekIndex(d));

/** 把「周日在前」的七个名字按首选项转成一周的顺序 */
export const rotateWeekdays = <T,>(sunFirst: readonly T[]): T[] => {
  const s = weekStartDay();
  return [...sunFirst.slice(s), ...sunFirst.slice(0, s)];
};

/**
 * 本地日期的 YYYY-MM-DD。按天归组一律用它，别用 toISOString().split('T')[0] ——
 * 那是 UTC 日期，多伦多晚上 8 点（冬令时 7 点）以后练的会归到第二天（heatmap-utc-day）。
 */
export const localYmd = (d: Date): string =>
  `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;

/** localYmd 反过来：那天的本地零点 */
export const dateOfYmd = (ymd: string): Date => {
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(y, m - 1, d);
};

/**
 * 日期选择器「确定」的值：晚于 now 的夹到 now（这里只回答「什么时候练的」，不能是未来，审查 C25）；
 * 夹完和初值同一分钟就是没改，返回 null —— 原样确定不该走补录、截掉秒、亮「已修改」（审查 C26）。
 */
export function resolvePickedDate(initial: Date, picked: Date, now: Date): Date | null {
  const v = picked.getTime() > now.getTime() ? new Date(now.getTime()) : picked;
  const same =
    isSameDay(v, initial) && v.getHours() === initial.getHours() && v.getMinutes() === initial.getMinutes();
  return same ? null : v;
}

/** 时间选择器的分钟按 5 分钟的格子走：不在格子上的先吸到格子（3 往下是 0，不是 -2，审查 B13 / C27） */
export const stepMinute = (m: number, dir: 1 | -1): number =>
  dir > 0 ? (Math.floor(m / 5) * 5 + 5) % 60 : (Math.ceil(m / 5) * 5 + 55) % 60;

/** 到下一个本地零点还有多少毫秒。用 new Date(y, m, d + 1) 而不是 +24h：夏令时那天一天不是 24 小时、零点也可能不存在 */
export const msToNextLocalMidnight = (now: Date): number =>
  new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1).getTime() - now.getTime();

// 获取月份天数
export const getDaysInMonth = (month: number, year: number): number => {
  return new Date(year, month + 1, 0).getDate();
};

// 月历第一行要空几格（按首选项的周起始日）
export const getFirstDayOfMonth = (month: number, year: number): number => {
  return dayOfWeekIndex(new Date(year, month, 1));
};

// 判断是否是今天
export const isToday = (date: Date): boolean => {
  const today = new Date();
  return date.getDate() === today.getDate() && 
         date.getMonth() === today.getMonth() && 
         date.getFullYear() === today.getFullYear();
};

/**
 * 不带年的短日期，跟 App 语言走、不看系统 locale：中文「3/4」（design-plates.md 的规格），
 * 英文「Mar 4」—— 「3/4」英语读者分不清是 3 月 4 日还是 4 月 3 日（审查 i18n-settings#7）
 */
export const monthDay = (d: Date, isCn: boolean): string =>
  isCn ? `${d.getMonth() + 1}/${d.getDate()}` : dateFormat('en-US', { month: 'short', day: 'numeric' }).format(d);

// 判断是否是同一天
const isSameDay =(date1: Date, date2: Date): boolean => {
  return date1.getDate() === date2.getDate() && 
         date1.getMonth() === date2.getMonth() && 
         date1.getFullYear() === date2.getFullYear();
};

/** 时刻一律 24 小时制，两种语言一样：日期柱只有 40px，「06:09 PM」会折成两行（2026-10-22 界面审查） */
export const clockText = (at: Date | string | number): string => {
  const d = new Date(at);
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
};

/** 「2026年12月」/「December 2026」 */
export const yearMonth = (d: Date, isCn: boolean): string =>
  isCn ? `${d.getFullYear()}年${d.getMonth() + 1}月` : dateFormat('en-US', { year: 'numeric', month: 'long' }).format(d);

/** 「2026年12月7日」/「Dec 7, 2026」。读不出的日期照 Date 的写法给 Invalid Date：Intl 遇到会抛，整页跟着崩 */
export function fullDate(at: Date | string | number, isCn: boolean): string {
  const d = new Date(at);
  if (Number.isNaN(d.getTime())) return String(d);
  return isCn
    ? `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日`
    : dateFormat('en-US', { year: 'numeric', month: 'short', day: 'numeric' }).format(d);
}

export const dateTimeText = (at: Date | string | number, isCn: boolean): string =>
  `${fullDate(at, isCn)}${isCn ? ' ' : ', '}${clockText(at)}`;

/** 「10月14日」/「Oct 14」；不是今年的带上年份 */
export function shortDate(ts: number, isCn: boolean): string {
  const d = new Date(ts);
  if (d.getFullYear() !== new Date().getFullYear()) return fullDate(d, isCn);
  return isCn ? `${d.getMonth() + 1}月${d.getDate()}日` : monthDay(d, false);
}
