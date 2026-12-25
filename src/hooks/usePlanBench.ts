/**
 * 在训练页上排计划和动作组合：计划行铺成卡、进计划编辑、换馆重铺、保存、返回时问留不留、存为动作组合，以及从计划开练。
 * 「编辑态」本身（换下来的那场、草稿键、改没改）在 useEditSession；这里只管计划和卡之间怎么互相转。
 */
import { useCallback, useRef, useState } from 'react';
import { Exercise, Language, ScheduledExercise, ScheduledWorkout, SetLog, WorkoutSession } from '../../types';
import { focusScheduleDay } from '../utils/scheduleFocus';
import { barePlanRow, benchToPlan, comboRows, looseRows, type ComboDraft, newPlanId, newTemplate, planBenchId, planBenchKey, planBodyParts, planWeight, planCardSets, planDateIso, startableRows, planDraftKeyOf, planIsTemplate, planRev, planSaveOf, planScheduleIdOf, type PlanEntry, planSlot, planVariantOf } from '../utils/planBench';
import { readPlanDraft, writePlanDraft } from '../utils/planDrafts';
import { comboItems, comboNameClash, comboTakenText } from '../utils/altCombos';
import { localYmd } from '../utils/dateUtils';
import { FITLOG_SOLO_USER_ID } from '../../services/fitlogSolo';
import { useWorkoutContext } from '../contexts/WorkoutContext';
import { useScheduleContext } from '../contexts/ScheduleContext';
import { useUserSettingsContext } from '../contexts/UserSettingsContext';
import { useUiOverlay } from '../contexts/UiOverlayContext';
import { useExercisePrefs } from '../contexts/ExercisePrefsContext';
import { appPrefsNow } from '../../services/appPrefs';
import { seedMetricsOf } from '../utils/metricDefaults';
import { mergeOverride } from '../utils/exerciseOverride';
import { hasDoneSets, newGroupId, normalizeGroups, userTitle } from '../utils/workbench';
import { useNotSaved } from './useSave';
import { useCardPrefill } from './useCardPrefill';
import type { EditSession } from './useEditSession';
import { useLoadRounder, useCardUnit } from './useLoadRounder';
import { plateUnitOf } from '../utils/plates';
import { cleanPlanExercise, linkPlanRow, signedSetsOf } from '../utils/load';
import { planRowPicks, sourceCards } from '../utils/prefillSource';
import type { GymProfile } from '../utils/loadable';

/** 选好馆之后铺出新的一场（gyms：刚存的馆档案，context 还没刷新） */
export type StartMaker = (gym: string | undefined, gyms?: Record<string, GymProfile>) => WorkoutSession;
/** 开练前检查过的结果：replaces＝新的一场要顶掉的那场进行中训练的 id（startAtGym 复查时只放行它） */
export interface StartPlan {
  make: StartMaker;
  replaces: string | null;
}

/** setSaving：保存计划写库时训练页的结束键置灰，和结束训练同一个状态 */
export function usePlanBench(edit: EditSession, setSaving: (saving: boolean) => void) {
  const { editingWorkoutId, planDraftKey, enterEditing, stashLiveBench, exitEditing } = edit;
  const workoutCtx = useWorkoutContext();
  const { workouts, currentWorkout } = workoutCtx;
  const scheduleCtx = useScheduleContext();
  const isCn = useUserSettingsContext().lang === Language.CN;
  const { toast } = useUiOverlay();
  const notSaved = useNotSaved();
  const { resolveName, getActiveMetrics, variantsOf, variantIdOf, signedLoadOf, seedMetricsIfUnset, findExerciseDef, exerciseOverrides, exerciseMetricConfigs, isDeletedName } = useExercisePrefs();
  /** 「杠铃片」馆档案：底稿按今天的馆和单位就近取整（docs/design-plates.md §3） */
  const rounderFor = useLoadRounder();
  const cardUnit = useCardUnit();
  const { lastFor, pickSource, buildExercise } = useCardPrefill();

  /** 返回时正在问「保留草稿还是丢弃」 */
  const [planLeaveAsk, setPlanLeaveAsk] = useState(false);
  const askPlanLeave = useCallback(() => setPlanLeaveAsk(true), []);

  /** 保存计划 / 存为模板正在写库：这期间再点一下不再存一份 */
  const savingPlanRef = useRef(false);

  /**
   * 计划行铺成工作台上的卡。每个动作和手动添加走同一条路（buildExercise）：上一次的底稿、动作设置里的自重类型、
   * 有氧第一次加的默认记录项。行有三种（types.ScheduledExercise）：
   *   - 有逐组目标（sets）：照它铺，不叠历史（planCardSets）；
   *   - 计划编辑页存的、没写目标的：做法、动作组合、热身照行上的，组按当时最近一次的记录；
   *   - 旧客户端存的（没有 variantId）：做法和动作组合从历史里推，target* 写了的盖在底稿上。
   * 铺出来的组一律待做（第 4 条）：有数的结束时照样入册（willRecord），不做的删掉。
   * round：逐组目标要不要按这个馆取整 —— 开练要；进计划编辑页不要（排的是多少就显示多少，存回去不漂）。
   */
  const layPlan = useCallback(
    (plan: ScheduledExercise[], g: string | undefined, gyms: Record<string, GymProfile> | undefined, round: boolean): Exercise[] => {
      const now = new Date().toISOString();
      // 旧行的做法和动作组合：同名两行对上次的左 / 右，「卧推、深蹲、卧推」不并成一组（审查 gap-4#3）；上次交替做的几个动作这次计划里都有
      // 就照样排成动作组合（planRowPicks 只给对到至少两张旧卡的行）。
      // 这里不看「起没起名」：只把计划里本来就列着的几行框起来，不多带动作进来
      // 做法已经删了就不指定，按上一次（cardSourceFor 退回标准）
      // 每行都写了做法（现在存的计划都是）就用不上推的，省得把历史扫一遍。要么整份跳过、要么整份推：第几个同名行、几行成一组都得看全
      const guessed: ReturnType<typeof planRowPicks> = plan.every(pe => pe.variantId !== undefined)
        ? plan.map(() => ({}))
        : planRowPicks(
            plan.map(pe => pe.name),
            workouts,
            resolveName,
            variantIdOf,
            n => lastFor({ name: n }, { gym: g })(null),
          );
      const picks = guessed.map((p, i) => {
        const pe = plan[i];
        // 没写做法的行（旧客户端存的、清单里收录的成员）做法照历史推；行上带着组的照行上的组
        const group = pe.altGroup ? `plan|${pe.altGroup}` : undefined;
        const live = (vid: string) => variantsOf(pe.name).some(v => v.id === vid);
        const pick = pe.variantId !== undefined ? { variantId: planVariantOf(pe, variantIdOf, live), group } : group ? { ...p, group } : p;
        return pick.variantId && !live(pick.variantId) ? { ...pick, variantId: undefined } : pick;
      });
      const built = plan.map((pe, i) => {
        const raw = findExerciseDef(pe.name);
        const def = raw && mergeOverride(raw, exerciseOverrides[raw.id]);
        const category = pe.category || def?.category || 'STRENGTH';
        const pick = picks[i];
        const src = pickSource({ name: pe.name, variantId: pick.variantId, warm: pe.warm }, { gym: g });
        // 「第一次加」按不分做法判（审查 cardio-default-metrics）：指定了做法、那个做法没记过，不等于这个动作没记过
        const initial = seedMetricsOf({ id: def?.id ?? '', category }, pe.name, workouts, resolveName, exerciseMetricConfigs, appPrefsNow().cardioMetrics);
        if (initial) seedMetricsIfUnset(pe.name, initial);
        // 和上面 seed 的是同一份：没练过的按第一次的默认（seed 写进状态要等下一次渲染）；配置过的 initial 是 null，按配置
        const metrics = initial ?? getActiveMetrics(pe.name);
        const variant = src.variantId ? { id: src.variantId } : undefined;
        const meta = { ...(pe.bodyPart ? { bodyPart: pe.bodyPart } : {}), tags: pe.tags ?? [], ...(pe.warm ? { warm: true } : {}), ...(pe.altName ? { altName: pe.altName } : {}) };
        if (pe.sets?.length) {
          const card = buildExercise(src.name, category, null, now, variant, g, gyms);
          const planned = signedSetsOf({ sets: pe.sets, instanceConfig: pe.instanceConfig });
          const sets = planCardSets(planned, card, round ? rounderFor(card, g, gyms) : null, g, metrics, signedLoadOf(card));
          return { ex: { ...card, id: `${card.id}_${i}`, ...meta, sets }, group: pick.group };
        }
        // 计划里同一项目（名字 + 做法）排了几行：第 k 行抄上一场第 k 张同项目卡（sourceCards）；只有一行就抄那场合起来的全部组。
        // 不对应的话，没写组数的两行会各铺出全部组
        const slot = planSlot(plan, i, resolveName, (_, j) => picks[j].variantId);
        const last = src.last ? { ...src.last, exs: sourceCards(src.last, slot.index, slot.count) } : null;
        const ex = buildExercise(src.name, category, last, now, variant, g, gyms);
        const r = round ? rounderFor(ex, g, gyms) : null;
        // 编辑页（r＝null）原值照放，底稿的参考一并摘掉：排的是多少就显示多少、存多少
        const targetWeight = (kg: number): Partial<SetLog> =>
          r ? planWeight(kg, ex, r) : { weight: kg, plateUnit: plateUnitOf({ weight: kg }, cardUnit(ex, g)), prefillRef: undefined, draftAuto: undefined };
        const n = pe.targetSets && pe.targetSets > 0 ? pe.targetSets : ex.sets.length;
        const sets = Array.from({ length: n }, (_, j): SetLog => {
          const src = ex.sets[Math.min(j, ex.sets.length - 1)];
          const id = `${ex.id}_p${j}`;
          let row: SetLog = {
            ...src,
            id,
            ghost: true,
            ...(src.subSets?.length ? { subSets: src.subSets.map((sub, k) => ({ ...sub, id: `${id}_sub${k}` })) } : {}),
          };
          // 只写这个动作记着的项：有氧 / 计时动作不记次数，计划里的「次数 10」原来藏进组里入册，出「0 → 10 次」的假 PB（上架审查 gap-5#1）
          if (pe.targetReps && pe.targetReps > 0 && metrics.includes('reps')) row = { ...row, reps: pe.targetReps };
          if (pe.targetWeight && pe.targetWeight > 0 && metrics.includes('weight')) row = { ...row, ...targetWeight(pe.targetWeight) };
          return row;
        });
        // 交替关系看最近一次交替做的那场（同 addExerciseToWorkout，不走「上一次在组里就用上一次」的按馆捷径）
        return { ex: { ...ex, id: `${ex.id}_${i}`, ...meta, sets }, group: pick.group };
      });
      const ids = new Map<string, string>();
      return normalizeGroups(
        built.map(b => {
          if (!b.group) return b.ex;
          if (!ids.has(b.group)) ids.set(b.group, newGroupId());
          return { ...b.ex, altGroup: ids.get(b.group) };
        }),
      );
    },
    [buildExercise, exerciseMetricConfigs, exerciseOverrides, findExerciseDef, getActiveMetrics, lastFor, pickSource, resolveName, rounderFor, cardUnit, seedMetricsIfUnset, variantIdOf, variantsOf, workouts],
  );
  // 选馆弹层开着的时候可能改馆名、并馆：早先点开练时留下的闭包也要按最新的历史和档案铺
  const layPlanRef = useRef(layPlan);
  layPlanRef.current = layPlan;
  const planCards = useCallback<typeof layPlan>((...args) => layPlanRef.current(...args), []);

  /**
   * 编辑页换馆（顶栏选馆、改了这个馆的档案 / 名字）：按计划行重铺，不走训练页的 switchGym——那条会把排好的重量
   * 吸到新馆的片上再存回计划。改过的卡带着逐组目标、原值不动；没改过的按新馆重挑底稿。
   * 分两步：认「没改过」要按铺卡时的那份档案，改了档案的在存之前先取行、存完再铺。
   */
  const replanAtGym = useCallback(
    (w: WorkoutSession) => {
      const cards = normalizeGroups(w.exercises ?? []);
      const rows = benchToPlan(cards, planCards(benchToPlan(cards, null).map(barePlanRow), w.gym, undefined, false));
      return (gym: string | undefined, gyms?: Record<string, GymProfile>): WorkoutSession => ({ ...w, gym, exercises: planCards(rows, gym, gyms, false) });
    },
    [planCards],
  );

  /**
   * 排计划（新建：schedule 传 null，date 是日程页选中的那天）：计划铺成卡放上工作台，训练页以计划模式打开。
   * at.gym：这一份的馆（存着的或刚选的）；at.draftGym：没保存的草稿里换过的馆。
   * 和编辑旧训练同一套进出（enterEditing / exitEditing）：不自动落盘、不被自动收尾、在练的那场换下来记着、退出时放回。
   * 有没保存的草稿就接着排；比较键按计划现在的样子算，草稿和它不一样「已修改」才亮。
   */
  const enterPlanEditing = useCallback(
    (schedule: ScheduledWorkout | null, date: string, entry: PlanEntry, at: { gym: string; draftGym?: string; gyms?: Record<string, GymProfile> }) => {
      const id = planBenchId(schedule, { template: entry.template, from: entry.from?.id });
      const key = planDraftKeyOf(id)!;
      // 模板不属于哪一天：工作台上那一场记成今天，日期格不显示，草稿里的日期也不用
      const day = planIsTemplate(key) ? localYmd(new Date()) : null;
      const base: WorkoutSession = {
        ...workoutCtx.createNewWorkout(),
        gym: at.gym,
        id,
        title: schedule?.title ?? '',
        date: planDateIso(day ?? schedule?.date ?? date),
        notes: schedule?.notes ?? '',
        exercises: schedule ? planCards(schedule.status === 'template' ? looseRows(schedule.exercises ?? []) : (schedule.exercises ?? []), at.gym, at.gyms, false) : [],
      };
      const from = entry.from;
      // 草稿对的那一份（或当底的模板）现在的内容版本：进来时定下、跟着编辑态走，草稿里记的就是它。
      // 草稿开始排之后那一份的内容变过（别的设备改了、模板后来改了）：不接，照现在的样子重新排
      const rev = schedule ? planRev(schedule) : from ? planRev(from) : '';
      const kept = readPlanDraft(key);
      const draft = kept && kept.rev === rev ? kept : undefined;
      if (kept && !draft) writePlanDraft(key, null);
      // 「安排训练」新建到一半的草稿换到这次点的那天（日程上点的是哪天就排哪天）；改已有计划、从模板排的草稿留着自己选过的日期
      const draftDay = schedule || from ? draft?.date : date;
      // 从模板排到某天：比较键仍是空的新计划（一进来就是「已修改」、能直接保存），工作台上是照模板铺的卡
      const start: WorkoutSession = draft
        ? { ...base, gym: at.draftGym ?? at.gym, ...(draft.focusPart ? { focusPart: draft.focusPart } : {}), title: draft.title, date: day ? base.date : planDateIso(draftDay ?? draft.date), notes: draft.notes, exercises: draft.exercises }
        : from
          ? { ...base, title: from.title ?? '', notes: from.notes ?? '', exercises: planCards(comboRows(from), at.gym, at.gyms, false) }
          : base;
      stashLiveBench();
      if (!editingWorkoutId && hasDoneSets(currentWorkout)) {
        toast(isCn ? '进行中的训练已暂存，排完计划后接回' : 'Your workout in progress is saved; it comes back after planning', 'info');
      }
      // 新建到一半的那份冒出来要说一声，别让人以为是这次点出来的
      if (draft && !schedule && !from) {
        const combo = planIsTemplate(key);
        toast(isCn ? `接着上次没保存的${combo ? '组合' : '计划'}` : `Picking up your unsaved ${combo ? 'combo' : 'plan'}`, 'info');
      }
      enterEditing({ id, key: planBenchKey(base), rev }, start);
    },
    [currentWorkout, editingWorkoutId, enterEditing, isCn, planCards, stashLiveBench, toast, workoutCtx],
  );

  /** 放弃这次没保存的改动：草稿删掉，回计划页。页底那行和返回框里的「丢弃」都走这里 */
  const discardPlanEditing = useCallback(() => {
    if (planDraftKey !== null) writePlanDraft(planDraftKey, null);
    exitEditing();
  }, [exitEditing, planDraftKey]);

  /** 返回框的三个答案：保留草稿（下次接着排）/ 丢弃 / 接着排（点遮罩、再按返回也是它） */
  const answerPlanLeave = useCallback(
    (answer: 'keep' | 'discard' | 'stay') => {
      setPlanLeaveAsk(false);
      if (answer === 'keep') exitEditing();
      if (answer === 'discard') discardPlanEditing();
    },
    [discardPlanEditing, exitEditing],
  );

  /** 按 id 找存着的那一份，计划和模板都算 */
  const planById = useCallback(
    (id: string) => scheduleCtx.schedules.find(s => s.id === id) ?? scheduleCtx.templates.find(s => s.id === id),
    [scheduleCtx.schedules, scheduleCtx.templates],
  );

  /**
   * 保存计划 / 模板：卡转回计划行，写计划表，清草稿，回计划页。模板没有日期、状态固定是 'template'。
   * 没改过的卡不存逐组目标（utils/planBench）：「没改过」的参照是同一份计划按都没写目标重铺出来的卡。
   * 库里没有的名字（旧计划手打的行）原样留着；有的按名字认回库，把部位 / 类型 / 器材携带进来（linkPlanRow）。
   */
  const writePlan = useCallback(
    async (draftKey: string) => {
      const cards = normalizeGroups(currentWorkout.exercises ?? []);
      const bare = benchToPlan(cards, null).map(barePlanRow);
      const tpl = planIsTemplate(draftKey);
      const linked = benchToPlan(cards, planCards(bare, currentWorkout.gym, undefined, false)).map(row => cleanPlanExercise(linkPlanRow(row, findExerciseDef(row.name))));
      // 动作组合存的那一份里不分组：整份带进训练时才成一个框（comboRows）
      const rows = tpl ? looseRows(linked) : linked;
      const sid = planScheduleIdOf(draftKey);
      const found = sid ? planById(sid) : undefined;
      const now = new Date().toISOString();
      const date = tpl ? '' : localYmd(new Date(currentWorkout.date));
      const how = planSaveOf(found, date, tpl);
      // 另排一份时不接原来那份的身份：新 id、新创建时间，原来那份不动
      const existing = how.fork ? undefined : found;
      // 组合改成了别的组合的名字（规则 18）：留在页面上改
      const title = currentWorkout.title?.trim() ?? '';
      if (tpl && comboNameClash(
        comboItems(scheduleCtx.templates, appPrefsNow().altCombos, resolveName, variantIdOf),
        title,
        { key: existing?.id, was: existing?.title, members: comboItems([newTemplate({}, rows, '', now)], {}, resolveName, variantIdOf)[0].entry.members, saving: true },
      )) {
        toast(comboTakenText(title, isCn), 'error');
        return;
      }
      const next: ScheduledWorkout = {
        id: existing?.id ?? newPlanId(),
        userId: existing?.userId ?? FITLOG_SOLO_USER_ID,
        date,
        title: currentWorkout.title?.trim() || undefined,
        ...(currentWorkout.gym ? { gym: currentWorkout.gym } : {}),
        bodyParts: planBodyParts(rows),
        exercises: rows,
        notes: currentWorkout.notes?.trim() || undefined,
        status: how.status,
        linkedWorkoutId: how.linkedWorkoutId,
        createdAt: existing?.createdAt ?? now,
        updatedAt: now,
      };
      try {
        await (existing ? scheduleCtx.updateSchedule(next) : scheduleCtx.addSchedule(next));
      } catch (err) {
        // 留在页面上，草稿还在
        notSaved(err);
        return;
      }
      writePlanDraft(draftKey, null);
      // 存完落到那一天：改了日期的计划别让人回到原来那天找不到（模板没有日期，回动作组合页）
      if (!tpl) focusScheduleDay(date);
      exitEditing();
    },
    [currentWorkout, exitEditing, findExerciseDef, isCn, planById, planCards, resolveName, scheduleCtx, toast, variantIdOf],
  );

  const savePlan = useCallback(
    async (draftKey: string) => {
      // 连点两下：第二下落在第一下写库的空档里，新建的会再存出一份一模一样的。ref 同步挡住，按钮跟着置灰
      if (savingPlanRef.current) return;
      savingPlanRef.current = true;
      setSaving(true);
      try {
        await writePlan(draftKey);
      } finally {
        savingPlanRef.current = false;
        setSaving(false);
      }
    },
    [setSaving, writePlan],
  );

  /**
   * 存为动作组合的底：一份计划照它的行（排过逐组目标的照样带着、备注也带）；一场练过的训练只有「排了哪些动作」
   * （做法、热身）、不带那天的数和备注 —— 开练时按当时最近一次的记录铺。存哪几行、叫什么由确认面板定（SaveComboPanel）。
   */
  const comboDraftOf = useCallback(
    (from: { plan: ScheduledWorkout } | { workoutId: string }): ComboDraft | null => {
      const w = 'plan' in from ? null : workouts.find(x => x.id === from.workoutId);
      const rows =
        'plan' in from
          ? (from.plan.exercises ?? [])
          : benchToPlan(normalizeGroups(w?.exercises ?? []), null).map(row => cleanPlanExercise(linkPlanRow(barePlanRow(row), findExerciseDef(row.name))));
      if (!rows.length) {
        toast(isCn ? '里面没有动作，没有存' : 'Nothing to save: no exercises', 'info');
        return null;
      }
      // 兜底标题（训练 日期）不是名字：不预填
      return { gym: 'plan' in from ? from.plan.gym : w?.gym, title: userTitle('plan' in from ? from.plan.title : w?.title), ...('plan' in from && from.plan.notes ? { notes: from.plan.notes } : {}), rows: looseRows(rows) };
    },
    [findExerciseDef, isCn, toast, workouts],
  );

  const saveAsTemplate = useCallback(
    async (src: { title?: string; notes?: string; gym?: string }, rows: ScheduledExercise[]) => {
      const tpl = newTemplate(src, rows, newPlanId(), new Date().toISOString());
      // 同一份东西再存一次（入口按钮点完原地不动）：已经有一模一样的就不再建
      const same = planRev(tpl);
      if (scheduleCtx.templates.some(t => planRev(t) === same)) {
        toast(isCn ? '已经有一个一样的动作组合了' : 'There is already an identical combo', 'info');
        return true;
      }
      if (savingPlanRef.current) return false;
      savingPlanRef.current = true;
      try {
        await scheduleCtx.addSchedule(tpl);
      } catch (err) {
        notSaved(err);
        return false;
      } finally {
        savingPlanRef.current = false;
      }
      toast(isCn ? '已存为动作组合，在「计划 › 动作组合」里' : 'Saved as a combo (Plan › Combos)', 'success');
      return true;
    },
    [isCn, notSaved, scheduleCtx, toast],
  );

  const handleStartScheduledSession = useCallback(
    async (scheduleId: string): Promise<StartPlan | null> => {
      const target = planById(scheduleId);
      if (!target) return null;
      // 模板练完还是模板：这场不记计划关联，结束时没有哪一份要标完成
      const tpl = target.status === 'template';
      // 工作台上还有没结束的一场：新的一场会替它结束、记进时间线（replaces），不问。
      // 先等启动接回落定、读工作台此刻的样子：渲染闭包里可能还是接回之前的空场（上架审查 C06）
      await workoutCtx.whenHydrated();
      const live = workoutCtx.getLiveWorkbench();

      /**
       * 和 FAB 一样先选馆（App 的 startAtGym），选好再铺（planCards，审查 A12）。
       * 按哪条计划练的只记在这场的 fromSchedule 上：跟着这场落盘、接回、撤销，别在内存里另存一份。
       */
      const make: StartMaker = (gym, gyms) => {
        const empty = workoutCtx.createNewWorkout();
        const { rows, skipped } = startableRows(target.exercises ?? [], isDeletedName);
        if (skipped.length) {
          const names = skipped.map(n => (isCn ? `「${resolveName(n)}」` : `"${resolveName(n)}"`)).join(isCn ? '、' : ', ');
          toast(isCn ? `跳过了已删除的${names}` : `Skipped deleted ${names}`, 'info');
        }
        return {
          ...empty,
          ...(gym ? { gym } : {}),
          // 组合的名字是兜底格式（旧版存的「训练 日期」）算没写：开练是新的一天，标题用新建的这场的
          title: (tpl ? userTitle(target.title) : target.title) || (tpl ? empty.title : isCn ? '计划训练' : 'Planned session'),
          tags: target.bodyParts ?? [],
          // 计划只练一个部位：当开练时选的部位；练好几个部位的不猜
          ...(target.bodyParts?.length === 1 ? { focusPart: target.bodyParts[0] } : {}),
          notes: target.notes || '',
          ...(tpl ? {} : { fromSchedule: { scheduleId } }),
          exercises: planCards(tpl ? comboRows({ ...target, exercises: rows }) : rows, gym, gyms, true),
        };
      };
      return { make, replaces: live?.id ?? null };
    },
    [isCn, isDeletedName, planById, planCards, resolveName, toast, workoutCtx],
  );

  return {
    planLeaveAsk,
    askPlanLeave,
    replanAtGym,
    enterPlanEditing,
    discardPlanEditing,
    answerPlanLeave,
    savePlan,
    comboDraftOf,
    saveAsTemplate,
    handleStartScheduledSession,
  };
}
