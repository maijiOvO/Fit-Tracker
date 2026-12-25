/**
 * 计划 ⇄ 工作台。计划编辑页就是训练页（hooks/usePlanBench，借用工作台），卡片和计划行在这里互相转。
 *
 * 计划行存两种（types.ScheduledExercise）：
 *   - 排计划时改过的卡：存逐组目标（sets），开练照它铺；
 *   - 没改的卡：只存「排了这个动作」（名字、做法、动作组合、热身），开练按当时最近一次的记录铺 ——
 *     周日排好、周三又练了一次，周五开练拿到的是周三的数。
 * 「改没改」不靠标记：保存时把同一份计划按「都没写目标」重铺一遍（fresh），卡上的值和重铺出来的一样就是没改。
 * 这样草稿、撤销、换做法重铺都不用各自维护一个「动过」的位；隔了几天再打开的草稿，历史已经变了，卡上的旧数自然算成改过的。
 */
import { Language, type Exercise, type ExerciseCategory, type ScheduledExercise, type ScheduledWorkout, type SetLog, type SubSetLog, type WorkoutSession } from '../../types';
import { FITLOG_SOLO_USER_ID } from '../../services/fitlogSolo';
import { roundPrefill, type ExRounder } from '../hooks/useLoadRounder';
import { unitText } from './format';
import { formatMetric, metricLabel, metricUnit, toDisplay, trimNum } from './liftDisplay';
import { fromSignedKg, planSummary, setSign, signedKg } from './load';
import { plateSide } from './loadable';
import { plateUnitOf } from './plates';
import { isValueKey, toGhostSets } from './setValues';
import { loadWord, signedLoadText } from './setWrite';
import { stripWorkbenchSet, userTitle } from './workbench';

/** 一组里算「排了什么」的东西：非零的值、单位、正负号；递减档的重量 / 次数 / 正负号 */
function setValues(s: SetLog): unknown {
  const rec = s as unknown as Record<string, unknown>;
  const vals = Object.keys(rec)
    .filter(k => (isValueKey(k) || k === 'timeUnit' || k === 'bodyweightMode') && !!rec[k])
    .sort()
    .map(k => [k, rec[k]]);
  return [vals, (s.subSets ?? []).map(sub => [sub.weight || 0, sub.reps || 0, sub.bodyweightMode ?? ''])];
}

/** 一张卡「排成什么样」的比较键：各组的值和卡上的自重类型。id、底稿标记、登记单位不算 */
const cardKey = (ex: Pick<Exercise, 'sets' | 'instanceConfig'>): string =>
  JSON.stringify([ex.instanceConfig?.bodyweightMode ?? 'none', (ex.sets ?? []).map(setValues)]);

/** 一串数里非零的最小和最大；一个都没有是 null */
function spanOf(values: unknown[]): [number, number] | null {
  const vs = values.map(Number).filter(v => Number.isFinite(v) && v !== 0);
  return vs.length ? [Math.min(...vs), Math.max(...vs)] : null;
}

/**
 * 计划卡右边那一句（重量按顶栏单位）：组数×次数 · 重量，各组不同写区间（3×3–5 · 60→100kg）；
 * 不记次数的写别的记录项（3×1:00、25:00 · 2 mi）；辅助 / 负重用文字写。没有逐组目标的行照 targetSets / targetReps / targetWeight。
 * topKg：最重一组的重量，画配片用；带正负的行不画配片，是 0。
 */
export function planRowSummary(row: ScheduledExercise, unit: 'kg' | 'lbs', lang: Language): { text: string; topKg: number } {
  const isCn = lang === Language.CN;
  const sets = (row.sets ?? []) as unknown as Record<string, unknown>[];
  const n = sets.length || row.targetSets || 0;
  const times = n ? `${n}×` : '';

  const mode = row.instanceConfig?.bodyweightMode;
  const signed = mode === 'assisted' || mode === 'weighted' || (row.sets ?? []).some(s => s.bodyweightMode === 'assisted' || s.bodyweightMode === 'weighted');
  const kgs = !sets.length ? [row.targetWeight ?? 0] : (row.sets ?? []).map(s => (signed ? signedKg(s, row as unknown as Exercise) : Number(s.weight) || 0));
  const shown = (kg: number) => Number(trimNum(toDisplay('weight', kg, unit)));
  let load = '';
  const weights = signed ? ([Math.min(...kgs), Math.max(...kgs)] as const) : spanOf(kgs);
  if (weights) {
    const [lo, hi] = [shown(weights[0]), shown(weights[1])];
    if (!signed) load = `${lo === hi ? hi : `${lo}→${hi}`}${unitText(unit)}`;
    else if (lo === hi) load = signedLoadText(hi, isCn, unit);
    // 两头同一个号只写一次「辅助 / 负重」
    else if (lo * hi > 0) load = `${loadWord(lo, isCn)} ${Math.abs(lo)}→${Math.abs(hi)} ${unitText(unit)}`;
    else load = `${signedLoadText(lo, isCn, unit)}→${signedLoadText(hi, isCn, unit)}`;
  }

  const reps = spanOf(sets.length ? sets.map(s => s.reps) : [row.targetReps]);
  const range = (v: [number, number], f: (x: number) => string) => (f(v[0]) === f(v[1]) ? f(v[1]) : `${f(v[0])}–${f(v[1])}`);
  let head = reps ? `${times}${range(reps, String)}` : '';
  if (!reps) {
    const custom = [...new Set(sets.flatMap(s => Object.keys(s).filter(k => k.startsWith('custom_'))))];
    const rest = ['duration', 'distance', 'speed', ...custom].flatMap(m => {
      const v = spanOf(sets.map(s => s[m]));
      if (!v) return [];
      const name = m.startsWith('custom_') ? `${metricLabel(m, lang)} ` : '';
      const suffix = metricUnit(m, unit);
      return [`${name}${range(v, x => formatMetric(m, x, unit))}${suffix && ` ${suffix}`}`];
    });
    head = rest.length ? `${n > 1 ? times : ''}${rest.join(' · ')}` : times;
  }
  return { text: load ? `${head} · ${load}` : head, topKg: signed || !weights ? 0 : weights[1] };
}

/**
 * 计划卡的配片，和开练同一口径（planCardSets → roundPrefill）：先把最重一组吸到这个馆这一台能挂的数，
 * 再按它的杠重 / 器械自重 / 单边 / 片子配，图和文字画真实单位（ctx.unit）。只有杠铃、挂片器械画。
 * startKg：计划的数挂不出来时，开练会填的数。比空杠还轻、一片都挂不上是 null。
 */
export function planPlates(kg: number, r: ExRounder | null): { perSide: number[]; oneSide: boolean; startKg: number | null } | null {
  const kind = r?.info.kind;
  if (!r || !(kg > 0) || (kind !== 'plates' && kind !== 'loaded')) return null;
  const startKg = r.snapKg(kg);
  const perSide = plateSide(r.toD(startKg), kind, r.ctx);
  if (!perSide.length) return null;
  return { perSide, oneSide: kind === 'loaded' && !!r.ctx.oneSide, startKg: r.loadableD(r.toD(kg)) ? null : startKg };
}

/** 进计划模式时新建的另两种开法：template＝建一份模板；from＝把这份模板排到某天（一份新计划，卡照模板铺） */
export interface PlanEntry {
  template?: boolean;
  from?: ScheduledWorkout;
}

/**
 * 计划编辑时工作台那一场的 id：'plan:' + 草稿键。草稿键：
 *   - 计划 id：改一份计划；'new'：新建；'new+模板 id'：把模板排到某天；
 *   - 前面带 'tpl:' 的是模板：'tpl:模板 id'、'tpl:new'。
 * 「在排哪一份、是计划还是模板」全从这个 id 读：它跟着编辑态一起进撤销、一起退出，不另存一份会对不上的状态。
 * 草稿是不是还对得上那一份，看草稿里记的内容版本（planRev），不看键。
 */
const PLAN_BENCH = 'plan:';
const TEMPLATE = 'tpl:';
const SEEDED = 'new+';
export const planBenchId = (schedule: Pick<ScheduledWorkout, 'id' | 'status'> | null, entry: { template?: boolean; from?: string } = {}): string =>
  PLAN_BENCH + ((schedule ? schedule.status === 'template' : entry.template) ? TEMPLATE : '') + (schedule ? schedule.id : entry.from ? SEEDED + entry.from : 'new');
/** 草稿键；不是计划工作台就是 null */
export const planDraftKeyOf = (benchId: string | null): string | null => (benchId?.startsWith(PLAN_BENCH) ? benchId.slice(PLAN_BENCH.length) : null);
/** 排的是模板 */
export const planIsTemplate = (draftKey: string): boolean => draftKey.startsWith(TEMPLATE);
/** 草稿键对的是存着的哪一份；新建是 null —— 从模板排出来的也是新建，保存不能写回那份模板 */
export const planScheduleIdOf = (draftKey: string): string | null => {
  const k = planIsTemplate(draftKey) ? draftKey.slice(TEMPLATE.length) : draftKey;
  return k === 'new' || k.startsWith(SEEDED) ? null : k;
};
/** 这份草稿离不开的那一行（在改的那一份，或者当底的那份模板）：那一行没了，草稿就再也打不开；纯新建是 null */
export const planDraftRowOf = (draftKey: string): string | null => {
  const k = planIsTemplate(draftKey) ? draftKey.slice(TEMPLATE.length) : draftKey;
  return k === 'new' ? null : k.startsWith(SEEDED) ? k.slice(SEEDED.length) : k;
};

/**
 * 一份计划 / 模板的内容版本：名字、日期、备注、各行。草稿记着开始排时的版本，再进来对不上（别的设备改过、撤销改回去了）就不接。
 * 状态、计划关联、updatedAt 不算：标成跳过、开练完成之后，没保存的草稿还接得回（原来键里带 updatedAt，这些操作一做草稿就再也打不开）。
 */
export function planRev(s: Pick<ScheduledWorkout, 'title' | 'date' | 'notes' | 'exercises'>): string {
  const text = JSON.stringify([s.title ?? '', s.date, s.notes ?? '', s.exercises ?? []]);
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
  return `${text.length}.${(h >>> 0).toString(36)}`;
}

/**
 * 两份动作组合存的是不是同一份东西。旧版写的行上带 tags（没人读，现在不写），比之前去掉，不然同一份再存一次会多出一份。
 * 不在 planRev 里去：没保存的计划草稿记着它算出的版本，算法一变，升级前的草稿就接不回了。
 */
export function sameCombo(a: ScheduledWorkout, b: ScheduledWorkout): boolean {
  const rev = (s: ScheduledWorkout) =>
    planRev({ ...s, exercises: (s.exercises ?? []).map(({ tags: _t, ...row }: ScheduledExercise & { tags?: string[] }) => row) });
  return rev(a) === rev(b);
}

export const newPlanId = (): string => `sw_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
/** 计划 / 模板的部位不单独勾选，由各行的部位聚合 */
export const planBodyParts = (rows: ScheduledExercise[]): string[] => [...new Set(rows.flatMap(r => (r.bodyPart ? [r.bodyPart] : [])))];

/** 计划行去掉逐组目标，只剩「排了这个动作」：开练时按当时最近一次的记录铺 */
export const barePlanRow = ({ sets: _s, targetSets: _n, targetReps: _r, targetWeight: _w, instanceConfig: _c, ...row }: ScheduledExercise): ScheduledExercise => row;

/** 动作组合存的那一份里的行：不分组、不带组名（整份就是一个组合） */
export const looseRows = (rows: ScheduledExercise[]): ScheduledExercise[] => rows.map(({ altGroup: _g, altName: _n, ...row }) => row);

/**
 * 动作组合带进训练 / 排到某天时的行（2026-12-06 用户定：一个组合＝一个框）：不算热身的成员框成一组，组名是这份的名字；
 * 只有一个成员不成框。热身的行照旧进热身区。
 */
export function comboRows(t: Pick<ScheduledWorkout, 'id' | 'title' | 'exercises'>): ScheduledExercise[] {
  const rows = looseRows(t.exercises ?? []);
  if (rows.filter(r => !r.warm).length < 2) return rows;
  const name = userTitle(t.title);
  return rows.map(r => (r.warm ? r : { ...r, altGroup: t.id, ...(name ? { altName: name } : {}) }));
}

/** 开练铺哪些行：动作库里删掉了的跳过（组合和计划里照样列着、标「已删除」）。skipped：跳过的动作名，不重复 */
export function startableRows(rows: ScheduledExercise[], isDeleted: (name: string) => boolean): { rows: ScheduledExercise[]; skipped: string[] } {
  const skipped = [...new Set(rows.filter(r => isDeleted(r.name)).map(r => r.name))];
  return { rows: rows.filter(r => !isDeleted(r.name)), skipped };
}

/** 存为动作组合之前给人确认的那一份：名字、备注（只有计划带）、来源的馆、能存的行 */
export interface ComboDraft {
  title: string;
  notes?: string;
  gym?: string;
  rows: ScheduledExercise[];
}

/** 按顺序找第一个还在的馆（计划 / 组合记的、草稿里换过的）；都没有＝得先选 */
export const knownGym = (candidates: (string | undefined)[], gyms: string[]): string | undefined =>
  candidates.find(g => !!g && gyms.includes(g));

/** 一份新模板：名字、备注和馆照来源（一份计划或一场训练），行由调用方给 */
export function newTemplate(src: { title?: string; notes?: string; gym?: string }, rows: ScheduledExercise[], id: string, now: string): ScheduledWorkout {
  return {
    id,
    userId: FITLOG_SOLO_USER_ID,
    date: '',
    title: src.title?.trim() || undefined,
    bodyParts: planBodyParts(rows),
    exercises: rows,
    notes: src.notes?.trim() || undefined,
    ...(src.gym ? { gym: src.gym } : {}),
    status: 'template',
    createdAt: now,
    updatedAt: now,
  };
}

/**
 * 保存计划时「写回原来那一份还是另排一份、状态和关联训练怎么带」。
 * 模板固定 'template'、不带关联；跳过的计划改了日期＝改天再练，回到「计划中」；已完成的改了日期＝另排一份（fork），其余照旧。
 */
export function planSaveOf(
  existing: Pick<ScheduledWorkout, 'date' | 'status' | 'linkedWorkoutId'> | undefined,
  date: string,
  tpl: boolean,
): { fork: boolean; status: ScheduledWorkout['status']; linkedWorkoutId: string | undefined } {
  if (tpl) return { fork: false, status: 'template', linkedWorkoutId: undefined };
  const moved = !!existing && date !== existing.date;
  // 已完成的改了日期：原来那份连同完成记号留在原日子，改后的是另排的一份（新的、计划中、没有关联训练）
  if (existing?.status === 'completed' && moved) return { fork: true, status: 'planned', linkedWorkoutId: undefined };
  return { fork: false, status: existing?.status === 'skipped' && moved ? 'planned' : (existing?.status ?? 'planned'), linkedWorkoutId: existing?.linkedWorkoutId };
}

/** 计划的本地日期 'YYYY-MM-DD' → 工作台上那一场的 date（当地正午，时差不到 12 小时的地方读回来都是同一天） */
export const planDateIso = (ymd: string): string => {
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(y, m - 1, d, 12).toISOString();
};

/**
 * 计划编辑「改没改」的比较键。不用 workbench.editKey：那一把只看会入册的组，计划里的组全是待做，
 * 刚加的没练过的动作（一行空组）也得算改过，不然保存键一直灰着。
 */
export const planBenchKey = (w: WorkoutSession): string => {
  // 动作组合只比「谁和谁一组」：组 id 每次铺卡都是新的，接回的草稿带着旧 id，照 id 比的话改回原样也一直算改过
  const groups = new Map<string, number>();
  const groupNo = (g?: string) => (g ? (groups.get(g) ?? groups.set(g, groups.size + 1).get(g)!) : 0);
  return JSON.stringify([w.title ?? '', w.date, w.notes ?? '', w.gym ?? '', (w.exercises ?? []).map(ex => [ex.name, ex.variantId ?? '', groupNo(ex.altGroup), ex.altName ?? '', !!ex.warm, cardKey(ex)])]);
};

/** 工作台上的一组 → 计划里存的样子：只留值 */
function planSet(s: SetLog, j: number): SetLog {
  const { ghost: _g, fromGhost: _fg, touched: _t, subSets, ...rest } = stripWorkbenchSet(s);
  const id = `p${j}`;
  return {
    ...rest,
    id,
    ...(subSets?.length ? { subSets: subSets.map(({ touched: _st, ...sub }, k): SubSetLog => ({ ...sub, id: `${id}_sub${k}` })) } : {}),
  };
}

/**
 * 工作台上的卡 → 计划行。fresh：同一份计划按「都没写目标」重铺出来的卡（和 cards 一一对应）；
 * 对不上张数（不该发生）或传 null 时每张都照卡上的存。
 */
export function benchToPlan(cards: Exercise[], fresh: Exercise[] | null): ScheduledExercise[] {
  const base = fresh && fresh.length === cards.length ? fresh : null;
  return cards.map((ex, i) => {
    const follows = !!base && cardKey(base[i]) === cardKey(ex);
    const sets = follows ? null : (ex.sets ?? []).map(planSet);
    return {
      id: ex.id,
      name: ex.name,
      category: (ex.category || 'STRENGTH') as ExerciseCategory,
      ...(ex.bodyPart ? { bodyPart: ex.bodyPart } : {}),
      variantId: ex.variantId ?? '',
      ...(ex.variantName ? { variantName: ex.variantName } : {}),
      ...(ex.altGroup ? { altGroup: ex.altGroup } : {}),
      ...(ex.altGroup && ex.altName ? { altName: ex.altName } : {}),
      ...(ex.warm ? { warm: true } : {}),
      ...(sets ? { sets, ...planSummary(sets), ...(ex.instanceConfig ? { instanceConfig: ex.instanceConfig } : {}) } : {}),
    };
  });
}

/**
 * 计划行存着的做法现在指哪个（C-01）：并进别的做法的跟过去、并回默认的是 ''（标准）、真删了的是 undefined（不指定，按上一次）。
 * 行上的名字是并进来的旧动作时，它的「标准」就是目标上那个做法（variantIdOf 认得）。没写做法的行（旧客户端存的）原样 undefined。
 */
export function planVariantOf(
  row: { name: string; variantId?: string },
  variantIdOf: (ex: { name: string; variantId?: string }) => string | undefined,
  live: (vid: string) => boolean,
): string | undefined {
  if (row.variantId === undefined) return undefined;
  const now = variantIdOf(row) ?? '';
  return !now || live(now) ? now : undefined;
}

/** 同一项目（名字 + 做法，热身和正式各算各的）在这些行里排了几张、这是第几张 */
export function planSlot<T extends { name: string; warm?: boolean }>(
  rows: T[],
  i: number,
  resolveName: (name: string) => string,
  variantAt: (row: T, j: number) => string | undefined,
): { index: number; count: number } {
  const name = resolveName(rows[i].name);
  const vid = variantAt(rows[i], i);
  const warm = !!rows[i].warm;
  const same = rows.map((_, j) => j).filter(j => !!rows[j].warm === warm && resolveName(rows[j].name) === name && variantAt(rows[j], j) === vid);
  return { index: same.indexOf(i), count: same.length };
}

/**
 * 旧版计划（v2.3.0 及以前）只存一个正数的目标重量：开练时按这个馆就近取整，记一份 plan 参考（标「计划 x」，换馆从它重算，不会越换越漂）。
 * 带正负的卡补上号：ex 的底稿里最近一组有重量的（没有按负重），重量、号、参考三处同一个数，换馆和「改回计划」才不会把辅助翻成负重。
 */
export function planWeight(kg: number, ex: Exercise, r: ExRounder): Partial<SetLog> {
  const lastLoaded = r.signed ? ex.sets.filter(s => Number(s.weight) > 0).pop() : undefined;
  const target = lastLoaded ? kg * setSign(lastLoaded, ex) : kg;
  const snapped = r.snapKg(target);
  return {
    ...(r.signed ? fromSignedKg(snapped) : { weight: Math.abs(snapped) }),
    plateUnit: r.unit,
    prefillRef: { kg: target, unit: plateUnitOf({ weight: kg }, r.unit), plan: true },
    draftAuto: true,
  };
}

/**
 * 计划行的逐组目标 → 卡上的组：一律待做（点组号才算做完），组数就是计划的，不叠历史底稿。
 * 只铺 metrics 里开着的记录项（和底稿同一套 toGhostSets）：关掉的项不能看不见地跟着入册（H-05）。signed＝开练这张卡带不带正负：带的照计划的号，不带的不抄（看到 50 就记 50）。
 * r：今天这个馆的取整（开练）——就近取整、记成计划来的参考（眉批「计划 x」，换馆从计划的数重算）；
 * 进编辑页不取整（传 null）：排的是多少就显示多少，存回去不会越存越漂。
 */
export function planCardSets(planSets: SetLog[], ex: Exercise, r: ExRounder | null, gym: string | undefined, metrics: string[], signed: boolean): SetLog[] {
  const ghosts = toGhostSets(planSets, ex.id, metrics, signed).map((s, j): SetLog => {
    const id = `${ex.id}_p${j}`;
    return { ...s, id, ...(s.subSets ? { subSets: s.subSets.map((sub, k) => ({ ...sub, id: `${id}_sub${k}` })) } : {}) };
  });
  // 编辑页不取整、没有 prefillRef 可标「计划」：用 fromPlan 记下这些是计划目标（换做法不整套换掉，workbench.refillDraft）
  if (!r) return ghosts.map(s => ({ ...s, fromPlan: true }));
  const { prefillGym: _pg, ...card } = ex;
  return roundPrefill(ghosts, card, r, gym).map(s => ({
    ...s,
    ...(s.prefillRef ? { prefillRef: { ...s.prefillRef, plan: true } } : {}),
    ...(s.subSets?.length ? { subSets: s.subSets.map(sub => (sub.prefillRef ? { ...sub, prefillRef: { ...sub.prefillRef, plan: true } } : sub)) } : {}),
  }));
}
