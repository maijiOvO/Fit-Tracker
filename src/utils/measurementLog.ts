import { Goal, Measurement } from '../../types';
import { localYmd } from './dateUtils';
import { r1 } from './format';

/**
 * 把一条记录挪到另一天（本地日期 `YYYY-MM-DD`），几点几分照原来的；还是同一天就原样返回。
 * 新记一条时 base 传现在：选今天＝现在，补记以前的＝那天的这个钟点（同一天记两条也分得出先后）。
 */
export function moveToLocalDay(baseIso: string, ymd: string): string {
  const base = new Date(baseIso);
  if (localYmd(base) === ymd) return baseIso;
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(y, m - 1, d, base.getHours(), base.getMinutes(), base.getSeconds(), base.getMilliseconds()).toISOString();
}

/** 不能记到将来：晚于今天的按今天 */
export function notAfterToday(ymd: string, now: Date): string {
  const today = localYmd(now);
  return ymd > today ? today : ymd;
}

export interface MetricGlance {
  name: string;
  value: number;
  unit: string;
  date: string;
  /** 比上一条变了多少；只有一条、或上一条单位不同（没法相减）＝ null */
  delta: number | null;
}

/** 两条记录是不是同一个单位：不分大小写和首尾空白（卡面把 cm / CM 写成一样）。只用来比，存的字符串不改 */
export function sameUnit(a: string, b: string): boolean {
  return a.trim().toLowerCase() === b.trim().toLowerCase();
}

/** 每个指标卡面上的那一条：按记录日期最新的（不是最后录入的 —— 补记一条以前的不会顶到卡面上） */
export function latestByMetric(measurements: Measurement[]): MetricGlance[] {
  // 先整体按日期排：卡片顺序＝各指标第一条记录的先后，组内自然也是从早到晚
  const byName = new Map<string, Measurement[]>();
  for (const m of [...measurements].sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime())) {
    byName.set(m.name, [...(byName.get(m.name) ?? []), m]);
  }
  return [...byName.values()].map(sorted => {
    const last = sorted[sorted.length - 1];
    const prev = sorted[sorted.length - 2];
    return {
      name: last.name,
      value: last.value,
      unit: last.unit,
      date: last.date,
      // 一位小数：录入就是一位小数，直接相减会出 0.30000000000000004
      delta: prev && sameUnit(prev.unit, last.unit) ? r1(last.value - prev.value) : null,
    };
  });
}

/**
 * 新记 / 改名时用的指标名：去掉首尾空白；已有同名的原样用；只差大小写的并到已有那个名字
 * （输入 waist 原来另起一项，和已有的 Waist 分成两张卡，审查 C79）
 */
export function canonicalMetricName(measurements: Measurement[], raw: string): string {
  const name = raw.trim();
  if (measurements.some(m => m.name === name)) return name;
  const lower = name.toLowerCase();
  return measurements.find(m => m.name.toLowerCase() === lower)?.name ?? name;
}

/** 「体重」不是一项指标：它有自己的记录和单位换算，建成指标就分成两份，首页和体重目标都读不到 */
export const isWeightName = (name: string): boolean => ['体重', 'weight', 'body weight', 'bodyweight'].includes(name.trim().toLowerCase());

/** 整项改名这一下要写的东西 */
export interface MetricRename {
  rows: Measurement[];
  /** 绑这一项的目标，改指新名字（和记录同一步写） */
  goals: Goal[];
  /** 新名字撞上已有的指标＝并进去，分不回来（界面据此先确认）；没撞上＝ null */
  merge: { into: string; fromCount: number; intoCount: number } | null;
  /** 新名字是「体重」：不让改（界面据此说明），其余字段都是空的 */
  refused?: true;
}

/**
 * 整项改名：from 那一项的每一行换成新名字、打 updatedAt，id 不变（不用墓碑）。新名字已经有了就等于合并进去。
 * 新名字和原来一样（或是空的）什么都不返回：不写库，也就不留一步空的撤销。
 */
export function metricRename(measurements: Measurement[], goals: Goal[], from: string, toRaw: string, nowIso: string): MetricRename {
  const others = measurements.filter(m => m.name !== from);
  const to = canonicalMetricName(others, toRaw);
  if (!to || to === from) return { rows: [], goals: [], merge: null };
  if (isWeightName(to)) return { rows: [], goals: [], merge: null, refused: true };
  const rows = measurements.filter(m => m.name === from).map(m => ({ ...m, name: to, updatedAt: nowIso }));
  const intoCount = others.filter(m => m.name === to).length;
  // 目标认指标不分大小写：写法对得上 from、又没有另一项正好叫它那个名字的，才算绑的这一项
  const bound = (name: string) =>
    name === from || (name.toLowerCase() === from.toLowerCase() && !others.some(m => m.name === name));
  return {
    rows,
    // 名字还是自动带的指标名（没自己改过）就一起换
    goals: goals.flatMap(g =>
      g.type === 'measure' && g.measure && bound(g.measure.name)
        ? [{ ...g, title: g.title === g.measure.name ? to : g.title, measure: { ...g.measure, name: to }, updatedAt: nowIso }]
        : [],
    ),
    merge: intoCount ? { into: to, fromCount: rows.length, intoCount } : null,
  };
}
