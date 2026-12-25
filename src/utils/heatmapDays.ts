/**
 * 训练日历热力图的日数据（「我的」页 ActivityHeatmap 的输入）。
 *
 * ⚠️ 强度按【当日总组数】统计而不是场数（§6.5）：
 * 单人自用一天几乎只有 1 场，按场数分档会退化成一张二值图。
 * 场数仍然记着，只用于提示文案。
 */
import type { WorkoutSession } from '../../types';
import type { HeatmapDay } from '../components/ActivityHeatmap';
import { dateOfYmd, dayOfWeekIndex, localYmd, startOfWeek } from './dateUtils';
import { hasWorkSets, isFinished } from './workbench';

/** 往回看多少天 */
const SPAN = 91;

/** 0 / 1-8 / 9-16 / 17-24 / 25+ —— 一档约等于两个动作的量 */
function levelOf(sets: number): number {
  if (sets <= 0) return 0;
  if (sets <= 8) return 1;
  if (sets <= 16) return 2;
  if (sets <= 24) return 3;
  return 4;
}

export type HeatmapCell = HeatmapDay & { level: number; isToday: boolean; future: boolean };

/**
 * 热力图的格子：从 SPAN 天前所在那一周的第一天（首选项「每周开始于」）排到今天所在那一周的最后一天。
 * 每格单独用 new Date(y, m, d + i) 算、只读年月日，比较只比日期键（审查 C24）：
 * 以前一个带时刻的游标 setDate 往前走，在午夜拨夏令时的时区（圣地亚哥、开罗）过了那天游标停在 01:00，
 * 和今天 00:00 一比，今天那格成了「未来」，一周首日那天整行没了。
 */
export function heatmapCells(days: HeatmapDay[], todayKey: string): HeatmapCell[] {
  const byDate = new Map<string, HeatmapDay>(days.map(d => [d.date, d]));
  const [ty, tm, td] = todayKey.split('-').map(Number);
  const back = SPAN - 1 + dayOfWeekIndex(new Date(ty, tm - 1, td - (SPAN - 1)));

  const out: HeatmapCell[] = [];
  for (let i = 0; ; i++) {
    const key = localYmd(new Date(ty, tm - 1, td - back + i));
    if (key > todayKey && out.length % 7 === 0) break;
    const hit = byDate.get(key);
    out.push({
      date: key,
      sets: hit?.sets ?? 0,
      sessions: hit?.sessions ?? 0,
      level: levelOf(hit?.sets ?? 0),
      isToday: key === todayKey,
      future: key > todayKey,
    });
  }
  return out;
}

/** 一格代表多久。周、月两档和首页时间线的同名档位是同一个意思 */
export type HeatScale = 'day' | 'week' | 'month';

/** 从细到粗 */
const SCALE_ORDER: HeatScale[] = ['day', 'week', 'month'];

/** 在图上两指捏合（in）＝看得更久，往粗走一档；张开（out）＝往细走一档；到头不动 */
export function heatScaleStep(scale: HeatScale, dir: 'in' | 'out'): HeatScale {
  return SCALE_ORDER[SCALE_ORDER.indexOf(scale) + (dir === 'in' ? 1 : -1)] ?? scale;
}

/** 周 / 月刻度的一格 */
export interface HeatBucket {
  /** 这一格的第一天、最后一天（日期键） */
  start: string;
  end: string;
  /** 练了几天：周、月两档的深浅按它分，不按组数——「一周练几次」是这两档要读的东西 */
  days: number;
  sets: number;
  /** 破了纪录的天数 */
  prDays: number;
  level: number;
  /** 这一格里最近练的那天，跳时间线时定位用；没练过是 null */
  lastDay: string | null;
  /** 今天落在这一格里 */
  current: boolean;
}

/** 一行格子：周刻度一行一个月（key 是 YYYY-MM），月刻度一行一年（key 是 YYYY）。days 是这个月 / 这一年练了几天 */
export interface HeatRow {
  key: string;
  days: number;
  /** null 是还没到的月份，只占位 */
  cells: (HeatBucket | null)[];
}

/** 一周练 1 / 2 / 3 / 4 天以上 */
const weekLevel = (days: number): number => Math.min(days, 4);
/** 一个月练 1–4 / 5–8 / 9–12 / 13 天以上：和周刻度同一个读法，每深一档约等于每周多练一次 */
const monthLevel = (days: number): number => Math.min(Math.ceil(days / 4), 4);

const ymOf = (key: string): string => key.slice(0, 7);

/** [start, end] 这一段的合计。今天以后的日子不算（和日刻度不画未来格同一个口径） */
function bucketOf(
  days: HeatmapDay[],
  start: string,
  end: string,
  todayKey: string,
  prDays: Set<string>,
  levelOf: (days: number) => number,
): HeatBucket {
  const last = end < todayKey ? end : todayKey;
  const hit = days.filter(d => d.date >= start && d.date <= last);
  return {
    start,
    end,
    days: hit.length,
    sets: hit.reduce((n, d) => n + d.sets, 0),
    prDays: hit.filter(d => prDays.has(d.date)).length,
    level: levelOf(hit.length),
    lastDay: hit.reduce<string | null>((m, d) => (m === null || d.date > m ? d.date : m), null),
    current: start <= todayKey && todayKey <= end,
  };
}

/** 最多往回排几个月 */
const WEEK_ROWS = 12;

/**
 * 连续练了几周（审查 B10：按天数，休息一天就断，一周练三次的人永远是 1）：
 * 每周（按「每周开始于」）至少练过一次就算没断；这周还没练不算断，从上周往回数
 */
export function weekStreak(days: HeatmapDay[], todayKey: string): number {
  const weeks = new Set(days.filter(d => d.sessions > 0).map(d => localYmd(startOfWeek(dateOfYmd(d.date)))));
  const cursor = startOfWeek(dateOfYmd(todayKey));
  if (!weeks.has(localYmd(cursor))) cursor.setDate(cursor.getDate() - 7);
  let n = 0;
  while (weeks.has(localYmd(cursor))) {
    n += 1;
    cursor.setDate(cursor.getDate() - 7);
  }
  return n;
}

/**
 * 周刻度：一格一周，一行一个月，从第一次训练那个月（最多往回 WEEK_ROWS 个月）排到今天所在那一周。
 * 一周归它第 4 天所在的月份——七天里占多数的那个月：11/30–12/6 这一周算 12 月，不是 11 月。
 * 行尾的天数按日历月算，和月刻度同一个月的那一格是同一个数。
 */
export function heatmapWeekRows(days: HeatmapDay[], todayKey: string, prDays: Set<string>): HeatRow[] {
  const ymOfWeek = (ws: Date) => ymOf(localYmd(new Date(ws.getFullYear(), ws.getMonth(), ws.getDate() + 3)));

  const thisWeek = startOfWeek(dateOfYmd(todayKey));
  const lastYm = ymOfWeek(thisWeek);
  const first = days.reduce<string | null>((m, d) => (m === null || d.date < m ? d.date : m), null);
  let firstYm = lastYm;
  if (first && first < todayKey) firstYm = ymOfWeek(startOfWeek(dateOfYmd(first)));
  const [ly, lm] = lastYm.split('-').map(Number);
  const capYm = ymOf(localYmd(new Date(ly, lm - 1 - (WEEK_ROWS - 1), 1)));
  const startYm = firstYm > capYm ? firstYm : capYm;

  const [sy, sm] = startYm.split('-').map(Number);
  const from = startOfWeek(new Date(sy, sm - 1, 1));
  const rows = new Map<string, HeatBucket[]>();
  // 每格单独用 new Date(y, m, d + 7i) 算（同 heatmapCells）：带时刻的游标在午夜拨夏令时的时区会走偏
  for (let i = 0; ; i++) {
    const ws = new Date(from.getFullYear(), from.getMonth(), from.getDate() + 7 * i);
    if (ws.getTime() > thisWeek.getTime()) break;
    const ym = ymOfWeek(ws);
    // startYm 的 1 号所在那一周可能算上个月的
    if (ym < startYm) continue;
    const end = localYmd(new Date(ws.getFullYear(), ws.getMonth(), ws.getDate() + 6));
    const list = rows.get(ym) ?? [];
    list.push(bucketOf(days, localYmd(ws), end, todayKey, prDays, weekLevel));
    rows.set(ym, list);
  }
  return [...rows.entries()].map(([ym, cells]) => ({
    key: ym,
    days: days.filter(d => ymOf(d.date) === ym && d.date <= todayKey).length,
    cells,
  }));
}

/** 月刻度：一格一个月，一行一年，从第一次训练那年排到今年；今年还没到的月份是 null */
export function heatmapMonthRows(days: HeatmapDay[], todayKey: string, prDays: Set<string>): HeatRow[] {
  const thisYear = Number(todayKey.slice(0, 4));
  const thisYm = ymOf(todayKey);
  const firstYear = days.reduce((y, d) => Math.min(y, Number(d.date.slice(0, 4))), thisYear);
  const out: HeatRow[] = [];
  for (let y = firstYear; y <= thisYear; y++) {
    const cells = Array.from({ length: 12 }, (_, m) => {
      const start = localYmd(new Date(y, m, 1));
      if (ymOf(start) > thisYm) return null;
      return bucketOf(days, start, localYmd(new Date(y, m + 1, 0)), todayKey, prDays, monthLevel);
    });
    out.push({ key: String(y), days: cells.reduce((n, c) => n + (c?.days ?? 0), 0), cells });
  }
  return out;
}

/** currentWorkoutId：还在练的那一场不算（审查 B10）：练到一半格子先亮了、连续周数先涨了，结束前一放弃又掉回去 */
export function buildHeatmapDays(workouts: WorkoutSession[], currentWorkoutId?: string): HeatmapDay[] {
  if (!workouts || workouts.length === 0) return [];

  const map = new Map<string, { sets: number; sessions: number }>();
  workouts.forEach((w, index) => {
    try {
      if (!w || typeof w !== 'object') return;
      if (w.id === currentWorkoutId && !isFinished(w)) return;
      if (!w.date || typeof w.date !== 'string') return;
      const d = new Date(w.date);
      if (isNaN(d.getTime())) return;
      const currentYear = new Date().getFullYear();
      const workoutYear = d.getFullYear();
      if (workoutYear < 1900 || workoutYear > currentYear + 10) return;

      // 按本地日期归日（和 ActivityHeatmap 的网格同一个函数），不是 UTC 日期
      const dayString = localYmd(d);

      const sets = (w.exercises || []).reduce(
        (n: number, ex: any) =>
          n + (ex?.sets?.filter((s: any) => !s.ghost).length || 0),
        0,
      );
      // 一组都没做完的空场（放弃的、还在进行中的）不算一场
      if (sets === 0) return;
      const prev = map.get(dayString) || { sets: 0, sessions: 0 };
      // 只做了热身的那场不算一次训练（规则 13）：组数照旧含热身，场数不加；这天没有别的正式训练就不画（下面滤掉）
      map.set(dayString, { sets: prev.sets + sets, sessions: prev.sessions + (hasWorkSets(w) ? 1 : 0) });
    } catch (e) {
      console.warn(`Error processing workout at index ${index}:`, e, w);
    }
  });

  return Array.from(map.entries())
    .filter(([, v]) => v.sessions > 0)
    .map(([date, v]) => ({ date, sets: v.sets, sessions: v.sessions }));
}
