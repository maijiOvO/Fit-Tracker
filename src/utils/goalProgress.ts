/**
 * 目标的规则：表单、目标卡、数据进门时的迁移共用这一份，全是纯函数。
 *
 * - 当前值、起点、达成都从记录现算，不落库：力量看按动作的历史、体重 / 身体指标看各自的记录、频次数本周的场数。
 * - 这里的数一律是存储单位（重量 kg）。显示成什么单位由调用方定：力量跟这台器械（useLoadRounder），体重跟顶栏。
 * - 力量沿用按动作历史的口径（liftHistory）：热身卡、底稿不算；分馆的器械看最近练的那个馆；
 *   带号的动作按带号的数轴（辅助 −30 → 自重 0 → 负重 +10 一路往上），不估 1RM。和刊末页「最大重量只看加了负重的组」不是一回事。
 * - 达成是「建目标之后第一次到过目标值」，到过就算，之后掉回去也不取消；删掉那条记录它会跟着消失。
 */
import type { Goal, GoalMetric, GoalType, Measurement, WeightEntry, WorkoutSession } from '../../types';
import { KG_TO_LBS } from '../constants';
import { dayOfWeekIndex } from './dateUtils';
import { bestAsOf, chartMetricsFor, gymChoices, latestGymView, sessionMetric, type LiftSummary } from './liftHistory';
import { hasWorkSets } from './workbench';

const GOAL_TYPES: readonly GoalType[] = ['weight', 'strength', 'frequency', 'measure'];
const GOAL_METRICS: readonly GoalMetric[] = ['weight', 'e1rm', 'reps'];

/** targetValue 的存储单位标记（Goal.unit） */
function storedUnit(g: Pick<Goal, 'type' | 'metric' | 'measure' | 'unit'>): string {
  if (g.type === 'weight') return 'kg';
  if (g.type === 'strength') return g.metric === 'reps' ? 'reps' : 'kg';
  if (g.type === 'frequency') return 'times/week';
  if (g.type === 'measure' && g.measure) return g.measure.unit;
  return g.unit;
}

/** 旧形状里有、现在不要的字段 */
type LegacyGoal = Goal & {
  label?: string;
  category?: unknown;
  dataSource?: unknown;
  currentValue?: unknown;
  autoUpdateRule?: { exerciseName?: string };
};

/**
 * 数据进门时把目标换成现在的形状（IndexedDB 读出、远端 / 备份合并、备份恢复都过）。幂等；没变化返回原对象。
 * 判据只有一条会改数：unit 是 'lbs' → 目标值换成 kg、标记改成 'kg'。旧版设备编辑后写回来的行新旧字段并存，
 * 它不会把 'kg' 改回 'lbs'，所以不会换第二次。不动 updatedAt（迁移不是一次编辑，抬了会盖掉另一台真的编辑）。
 */
export function migrateGoal(raw: Goal): Goal {
  const { label, category, dataSource, currentValue, autoUpdateRule, ...g } = raw as LegacyGoal;
  g.title = (g.title || label || '').trim();
  if (g.type === 'strength') {
    if (!g.lift && autoUpdateRule?.exerciseName) g.lift = autoUpdateRule.exerciseName;
    // 旧口径就是最重一组
    if (g.lift && !g.metric) g.metric = 'weight';
  }
  if (!Number.isFinite(g.targetValue)) g.targetValue = 0;
  const unit = storedUnit(g);
  if (unit === 'kg' && g.unit === 'lbs') g.targetValue /= KG_TO_LBS;
  // 没有入口的旧类型本来就没单位的，不凭空添一个键
  if (unit !== undefined) g.unit = unit;
  // 都没有就留空：造一个「现在」每次迁出来都不一样
  const start = g.startDate || g.createdAt || g.updatedAt;
  if (start) g.startDate = start;
  const before = raw as unknown as Record<string, unknown>;
  const after = g as unknown as Record<string, unknown>;
  const same = Object.keys(before).length === Object.keys(after).length && Object.keys(after).every(k => before[k] === after[k]);
  return same ? raw : g;
}

/** 这个动作能设哪几种力量目标，第一个是默认（和图表默认看什么同一份规则：从没加过负重的自重动作先比次数） */
export function goalMetricsFor(lift: LiftSummary, activeMetrics: string[]): GoalMetric[] {
  return chartMetricsFor(lift, activeMetrics).filter((m): m is GoalMetric => (GOAL_METRICS as readonly string[]).includes(m));
}

export interface GoalData {
  lifts: LiftSummary[];
  workouts: Pick<WorkoutSession, 'date' | 'exercises'>[];
  weightEntries: WeightEntry[];
  measurements: Measurement[];
  /** 并入、补建之后的旧稳定键换成现在的 */
  canonical: (key: string) => string;
  now: Date;
}

export interface GoalView {
  /** 存储单位；null ＝ 还没有可比的记录，卡上写「—」 */
  current: number | null;
  start: number | null;
  /** 建目标之后第一次到目标值的时刻；频次目标每周重来，没有 */
  achievedAt: number | null;
  /** 卡上标不标「已达成」：到过目标值，或频次目标本周够数 */
  done: boolean;
  /** 要重设：力量目标没绑动作、绑的动作找不到了，或是没有入口的旧类型 */
  missing?: true;
  /** 力量：卡上的数来自这个视图（分馆的器械是最近那个馆的），显示单位、带号从它取 */
  lift?: LiftSummary;
  /** 分馆的器械且练过不止一个馆：这些数是哪个馆的 */
  gym?: string;
}

const MISSING: GoalView = { current: null, start: null, achievedAt: null, done: false, missing: true };
/** 比到没到目标值时让的一点：kg ↔ lb 来回换算的尾数 */
const EPS = 1e-6;

interface Point {
  ts: number;
  v: number;
}

/**
 * 一串记录（体重、身体指标）上的当前值、起点、达成。
 * 起点取建目标那一刻之前最近的一条，之前没记过取之后最早的一条；往哪边走由起点和目标值的大小定。
 */
function seriesView(points: Point[], startTs: number, target: number): GoalView {
  if (!points.length) return { current: null, start: null, achievedAt: null, done: false };
  const sorted = [...points].sort((a, b) => a.ts - b.ts);
  const start = (sorted.filter(p => p.ts <= startTs).pop() ?? sorted[0]).v;
  const dir = Math.sign(target - start);
  const hit = dir === 0 ? undefined : sorted.find(p => p.ts > startTs && (p.v - target) * dir >= -EPS);
  return { current: sorted[sorted.length - 1].v, start, achievedAt: hit?.ts ?? null, done: !!hit };
}

function strengthView(g: Goal, { lifts, canonical }: GoalData): GoalView {
  const id = g.lift;
  const whole = id ? lifts.find(l => l.ids.includes(canonical(id)) || l.ids.includes(id)) : undefined;
  if (!whole) return MISSING;
  const metric = g.metric ?? 'weight';
  const startTs = new Date(g.startDate).getTime();
  const view = latestGymView(whole);
  // 这个馆在建目标之前没练过（建完才换的馆）：起点取它之后最早的一场，不然起点是 0、进度一下跳到大半
  const start = bestAsOf(view, metric, startTs) ?? view.sessions.map(s => sessionMetric(s, metric)).find(v => v != null) ?? null;
  // 达成在全部馆里找：只看最近那个馆的话，换个馆练一次，达成过的目标又回到进行中
  const hit = whole.sessions.find(s => s.ts > startTs && (sessionMetric(s, metric) ?? -Infinity) >= g.targetValue - EPS);
  return {
    current: view.best[metric]?.value ?? null,
    start,
    achievedAt: hit?.ts ?? null,
    done: !!hit,
    lift: view,
    gym: gymChoices(whole).length > 1 ? (view.sessions[view.sessions.length - 1].gym ?? '') : undefined,
  };
}

/** 目标卡上的数：当前值、起点、达没达成 */
export function goalView(g: Goal, data: GoalData): GoalView {
  const startTs = new Date(g.startDate).getTime();
  if (g.type === 'strength') return strengthView(g, data);
  if (g.type === 'weight') {
    return seriesView(data.weightEntries.map(e => ({ ts: new Date(e.date).getTime(), v: e.weight })), startTs, g.targetValue);
  }
  if (g.type === 'measure' && g.measure) {
    const name = g.measure.name.toLowerCase();
    const unit = g.measure.unit;
    const rows = data.measurements.filter(m => m.name.toLowerCase() === name && m.unit === unit);
    return seriesView(rows.map(m => ({ ts: new Date(m.date).getTime(), v: m.value })), startTs, g.targetValue);
  }
  if (g.type === 'frequency') {
    const current = workoutsThisWeek(data.workouts, data.now);
    return { current, start: 0, achievedAt: null, done: g.targetValue > 0 && current >= g.targetValue };
  }
  return MISSING;
}

/** 从起点走到目标走了几成（0–1）。起点不明、或起点就是目标时返回 null（不画进度条） */
export function goalProgress(current: number, start: number | null, target: number): number | null {
  if (start == null || target === start) return null;
  return Math.min(1, Math.max(0, (current - start) / (target - start)));
}

/** 本周（按首选项的周起始日）练了几场；只做了热身的不算 */
export function workoutsThisWeek(workouts: Pick<WorkoutSession, 'date' | 'exercises'>[], now: Date): number {
  const weekStart = new Date(now);
  weekStart.setHours(0, 0, 0, 0);
  weekStart.setDate(weekStart.getDate() - dayOfWeekIndex(now));
  const from = weekStart.getTime();
  return workouts.filter(w => {
    const t = new Date(w.date).getTime();
    return t >= from && t <= now.getTime() && hasWorkSets(w);
  }).length;
}

/**
 * 表单里填的重量（显示单位）→ 存的 kg。填的数和原来的目标值显示出来是同一个数，就原样留着原来的：
 * 61.25 kg 在 lb 下显示 135.03，没改就保存不该存成 61.2486。
 */
export function targetFromShown(shown: number, unit: 'kg' | 'lbs', prevKg?: number): number {
  const f = unit === 'lbs' ? KG_TO_LBS : 1;
  if (prevKg != null && Math.abs(prevKg * f - shown) < 0.005) return prevKg;
  return shown / f;
}

/**
 * 列表顺序：没达成过的在前，按手动拖出来的顺序（appPrefs.goalOrder），不在表里的（另一台新建的）按创建先后跟在后面；
 * 达成过的沉到后面，新达成的在前。频次目标每周重来，不沉。
 */
export function orderGoals<T extends Pick<Goal, 'id' | 'createdAt'>>(
  goals: T[],
  order: string[],
  achievedAt: (g: T) => number | null,
): { active: T[]; achieved: T[] } {
  const rank = (g: T) => {
    const i = order.indexOf(g.id);
    return i < 0 ? order.length : i;
  };
  const active = goals
    .filter(g => achievedAt(g) == null)
    .sort((a, b) => rank(a) - rank(b) || a.createdAt.localeCompare(b.createdAt));
  const achieved = goals.filter(g => achievedAt(g) != null).sort((a, b) => achievedAt(b)! - achievedAt(a)!);
  return { active, achieved };
}

/** 表单里的草稿。target 是存储单位 */
export interface GoalDraft {
  type: GoalType;
  title: string;
  target: number | null;
  lift?: string;
  metric?: GoalMetric;
  measure?: { name: string; unit: string };
}

export function draftOf(g: Goal | null): GoalDraft {
  if (!g) return { type: 'weight', title: '', target: null };
  return { type: g.type, title: g.title, target: g.targetValue, lift: g.lift, metric: g.metric, measure: g.measure };
}

/**
 * 存得下：有名字、类型是有入口的四种之一、力量绑了动作、身体指标选了哪一项，目标值是正数。
 * signedWeight ＝ 带号的动作比重量：0 是自重、负数是辅助，都是正经的目标。
 */
export function canSaveGoal(d: GoalDraft, signedWeight = false): boolean {
  if (!d.title.trim() || !GOAL_TYPES.includes(d.type)) return false;
  if (d.type === 'strength' && !d.lift) return false;
  if (d.type === 'measure' && !d.measure) return false;
  return d.target != null && Number.isFinite(d.target) && (signedWeight || d.target > 0);
}

/**
 * 草稿 → 入库的目标（新建、编辑共用）。绑定只留这个类型用得上的；换了类型、动作、指标或哪一项身体指标，
 * 起点从现在重新算 —— 不然是拿旧日期去量新动作的成绩。
 */
export function buildGoal(d: GoalDraft, prev: Goal | null, fresh: { id: string; userId: string; now: string }): Goal {
  const lift = d.type === 'strength' ? d.lift : undefined;
  const metric = d.type === 'strength' ? (d.metric ?? 'weight') : undefined;
  const measure = d.type === 'measure' ? d.measure : undefined;
  const rebound =
    !prev ||
    prev.type !== d.type ||
    prev.lift !== lift ||
    prev.metric !== metric ||
    prev.measure?.name !== measure?.name ||
    prev.measure?.unit !== measure?.unit;
  return {
    id: prev?.id ?? fresh.id,
    userId: prev?.userId ?? fresh.userId,
    type: d.type,
    title: d.title.trim(),
    targetValue: d.target ?? 0,
    unit: storedUnit({ type: d.type, metric, measure, unit: prev?.unit ?? '' }),
    startDate: rebound ? fresh.now : prev.startDate,
    createdAt: prev?.createdAt ?? fresh.now,
    updatedAt: fresh.now,
    ...(lift ? { lift } : {}),
    ...(metric ? { metric } : {}),
    ...(measure ? { measure } : {}),
  };
}
