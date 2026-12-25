/**
 * 训练记录的增改删：结束 / 放弃 / 删除 / 并入 / 继续这场 / 复制为今天，以及训练页各种改写的总出口。
 * 其余四件各在自己的 hook 里，这里拼起来：编辑态 useEditSession、排计划 usePlanBench、放卡挪卡换做法 useBenchCards、铺底稿 useCardPrefill。
 */
import React, { useCallback, useRef, useState } from 'react';
import { Exercise, Language, ScheduledExercise, ScheduledWorkout, WorkoutSession } from '../../types';
import { type ComboDraft, type PlanEntry, planSlot } from '../utils/planBench';
import { comboItems, comboNameClash, frameItems, unsavedCombos, type NamedCombo } from '../utils/altCombos';
import { fullDate } from '../utils/dateUtils';
import { plural } from '../utils/format';
import { db } from '../../services/db';
import { patchSession, removeSession, writeAbsorbed } from '../../services/sessionWrite';
import { readFinishMarks } from '../../services/finishMarks';
import { writeBench } from '../../services/workbenchPersist';
import { scheduleDebouncedFitlogPush } from '../../services/fitlogSyncScheduler';
import { useWorkoutContext } from '../contexts/WorkoutContext';
import { useScheduleContext } from '../contexts/ScheduleContext';
import { useUserSettingsContext } from '../contexts/UserSettingsContext';
import { useUiOverlay } from '../contexts/UiOverlayContext';
import { useExercisePrefs } from '../contexts/ExercisePrefsContext';
import { appPrefsNow } from '../../services/appPrefs';
import { detectPRs, sessionSummary, PRHit, realSets } from '../utils/prDetect';
import { isSignedLift, prRuleFor, prSetsOf } from '../utils/prRecords';
import { benchEndedText, hasDoneSets, hasWorkSets, isDefaultTitle, newGroupId, normalizeGroups, recordedExercises, recordedTitle, renameGroup, toRecorded } from '../utils/workbench';
import { useNotSaved } from './useSave';
import { useBenchCards, type AddExerciseOpts, type PickedExercise } from './useBenchCards';
import { useCardPrefill } from './useCardPrefill';
import { useEditSession, type EditSessionParams } from './useEditSession';
import { usePlanBench, type StartMaker, type StartPlan } from './usePlanBench';
import { useGymScopedPR } from './useLoadKind';
import { usesSignedLoad } from '../utils/load';
import { draftFrom, findLastIn, vsLastSession, withSource, type VsSet } from '../utils/prefillSource';
import { sessionDurationMin } from '../utils/sessionDuration';
import { canResumeFinished, FINISH_BENCH_PREFIX, redateEdited, redateLiveSession, resumeSource, sessionsBefore, type FinishBenchRow } from '../utils/sessionDate';
import type { BenchMode } from '../utils/benchMode';
import type { GymProfile } from '../utils/loadable';
import { absorbIntoResumed, planMergeIntoPrevious } from '../utils/sessionMerge';

/** 刊末页要显示的东西。结束训练时一次算好，避免组件里再摸一遍数据。 */
export interface ColophonState {
  issueNo: number | null;
  title: string;
  dateISO: string;
  exerciseCount: number;
  setCount: number;
  /** 练了多少分钟；补记 / 忘了结束的场算不出就不显示（sessionDurationMin） */
  durationMin: number | null;
  /** 总容量和 PB 牌上的数都存 kg：刊末页按当下的显示单位换，页上的单位键切得动 */
  volumeKg: number;
  stamps: PRHit[];
  extraCount: number;
  /**
   * 没破纪录时的「比上次」：每个项目这场与上一场的最好一组（带符号 kg，显示时再换单位）；破了纪录就是空的。
   * name＝项目键（带做法，同 PB 牌）；lastGym＝器械上一场不在今天这个馆时那个馆的名字
   */
  /** metrics：这个动作的记录项，刊末页按它写这一组（有氧写「30:00 5 km」） */
  vsLast: { name: string; signed: boolean; metrics: string[]; now: VsSet; last: VsSet; lastGym?: string }[];
}

export interface UseWorkoutMutationsResult {
  /** 结束 / 保存正在写库 */
  saving: boolean;

  editingWorkoutId: string | null;
  setEditingWorkoutId: React.Dispatch<React.SetStateAction<string | null>>;

  /** 编辑旧训练时，草稿和进来时的原样不一样（只在编辑态为 true；新训练每一下都已自动保存） */
  hasUnsavedChanges: boolean;

  /** 刊末页数据。§9：非 PR 日也必须有收尾，所以每次结束训练都会有值。 */
  colophon: ColophonState | null;
  dismissColophon: () => void;
  /**
   * 结束训练，不问（2026-11-29 用户定）：卡上有数的组全部入册；一组有数的都没有就放弃这场，不留空场在库里。编辑旧训练＝保存修改。
   * 只有一种情况先问：这一场里有没起名、也没存过的动作组合（comboAsk，2026-12-08 用户定）
   */
  handleFinish: () => Promise<void>;
  /** 结束前要问「留不留」的动作组合（UnsavedCombosPanel）；null＝没在问 */
  comboAsk: ReturnType<typeof unsavedCombos> | null;
  /** 问完了：names＝组 id → 起的名字（只有要留的），带着名字结束这一场 */
  finishWithCombos: (names: Record<string, string>) => Promise<void>;
  /** 不结束，回到训练 */
  closeComboAsk: () => void;
  comboNameTaken: (name: string) => boolean;
  /** 训练页顶栏改这场的日期时间：旧训练整场平移（见 redateEdited）；训练中的场挪到那个时刻＝补录（见 redateLiveSession） */
  changeWorkoutDate: (date: Date) => void;

  handleEditWorkout: (workoutId: string, focusExerciseId?: string) => void;
  handleNewWorkoutBack: () => Promise<void>;
  /** 「放弃这场」：记了组先确认（见实现处） */
  handleDiscardWorkout: () => Promise<void>;
  planLeaveAsk: boolean;
  answerPlanLeave: (answer: 'keep' | 'discard' | 'stay') => void;
  handleDeleteWorkout: (workoutId: string) => Promise<void>;
  /** §12.8 菜单项「并入上一场」：把这场的动作追加到紧邻的前一场，本场删除，可撤销 */
  handleMergeIntoPrevious: (workoutId: string) => Promise<void>;
  /**
   * §12.8 菜单项「复制为今天的训练」：整场结构铺成底稿进工作台（§12.6 语义）。
   * 只做检查，返回「选好馆之后怎么铺这一场」和要顶掉的那场；App 交给 startAtGym（先选馆，审查 A12）。null＝不开。
   */
  handleCopyWorkoutToToday: (workoutId: string) => Promise<StartPlan | null>;
  /** 删掉一场里的这几张卡（按动作历史的一行＝这场里这个项目的全部卡） */
  handleDeleteExerciseRecord: (e: React.MouseEvent, workoutId: string, exerciseIds: string[]) => Promise<void>;

  /** 从计划开练：同上，返回选好馆之后怎么铺这一场（App 交给 startAtGym）；null＝不开 */
  handleStartScheduledSession: (scheduleId: string) => Promise<StartPlan | null>;
  /** 排计划：训练页以计划模式打开。新建传 null 和日程页选中的那天（'YYYY-MM-DD'） */
  enterPlanEditing: (schedule: ScheduledWorkout | null, date: string, entry: PlanEntry, at: { gym: string; draftGym?: string; gyms?: Record<string, GymProfile> }) => void;
  replanAtGym: (w: WorkoutSession) => (gym: string | undefined, gyms?: Record<string, GymProfile>) => WorkoutSession;
  /** 全局改动落到放在一边的那场进行中训练上（见实现处） */
  mapStashedBench: (fn: (w: WorkoutSession) => WorkoutSession) => string | undefined;
  /** 库里正在编辑的那场被整批改动时，编辑的原样跟着改（见实现处） */
  mapEditOriginal: (fn: (w: WorkoutSession) => WorkoutSession) => void;
  mapBenches: (fn: (w: WorkoutSession) => WorkoutSession) => void;
  /** 放弃这次没保存的计划改动，回计划页 */
  discardPlanEditing: () => void;
  /** 一份计划或一场练过的训练能存成动作组合的样子（确认面板列的就是它）；里面没有动作返回 null（已提示） */
  comboDraftOf: (from: { plan: ScheduledWorkout } | { workoutId: string }) => ComboDraft | null;
  /** 存成一个动作组合：名字和行是确认面板里定下的。没存上返回 false（面板留着，起的名字还在） */
  saveAsTemplate: (src: { title?: string; notes?: string; gym?: string }, rows: ScheduledExercise[]) => Promise<boolean>;
  mode: BenchMode;
  /** 删掉一个做法时：还没练完的卡回到标准（见实现处） */
  releaseVariant: (exerciseName: string, variantId: string) => void;
  leaveToHome: () => void;

  /** 把一场已结束的训练接回工作台（时间线「继续这场」） */
  resumeWorkout: (w: WorkoutSession) => Promise<void>;
  /** 进入 new tab 后自动弹出添加动作弹层（FAB 印谱开练） */
  pendingScrollToPicker: boolean;
  setPendingScrollToPicker: React.Dispatch<React.SetStateAction<boolean>>;

  /** 从工作台删掉这几张卡（下标）；新训练删光＝这场不存在了 */
  deleteExercises: (exIdxs: number[]) => void;
  /** 切换一张卡的练法（第 8 条）；undefined＝标准 */
  switchExerciseVariant: (exerciseId: string, variantId: string | undefined, name?: string) => void;
  /**
   * 添加动作到当前训练
   */
  addExerciseToWorkout: (ex: PickedExercise, opts?: AddExerciseOpts) => string;
  /** 整组加入（选动作列表「组合」栏点一行）。返回要滚过去的那张卡的 id；'' ＝一张都没加 */
  addComboToWorkout: (combo: NamedCombo) => string;
  /** 拖动排序落定：from / to 是位置条的行号，拖过分界线就换区。byRow＝按动作排的那条（workbench.moveRow，能进出动作组合），否则按卡排（workbench.moveCard） */
  moveCard: (from: number, to: number, byRow: boolean) => void;
}

export function useWorkoutMutations({
  setActiveTab,
  getPreviousTab,
  onEnterEditWorkout,
  whenBooted,
}: EditSessionParams): UseWorkoutMutationsResult {
  const workoutCtx = useWorkoutContext();
  const scheduleCtx = useScheduleContext();
  const settingsCtx = useUserSettingsContext();
  const { confirm, confirmDelete, toast } = useUiOverlay();
  const notSaved = useNotSaved();
  const { resolveName, getActiveMetrics, liftKey, variantsOf, variantIdOf, mergeAliasOf, signedLoadOf } = useExercisePrefs();
  const gymScoped = useGymScopedPR();
  const { lastFor, roundAt } = useCardPrefill();

  const lang = settingsCtx.lang;
  const unit = settingsCtx.unit;
  const isCn = lang === Language.CN;
  // 确认框里写哪一天的那场。英文不写 11/12/2026：美式和欧式读者读成两个日子（i18n-settings#7）
  const dayLabel = useCallback((iso: string) => fullDate(iso, isCn), [isCn]);

  const { workouts, currentWorkout, setCurrentWorkout, deleteWorkout, refreshFromDb, finishWorkout: ctxFinishWorkout } =
    workoutCtx;

  const [colophon, setColophon] = useState<ColophonState | null>(null);
  const [comboAsk, setComboAsk] = useState<ReturnType<typeof unsavedCombos> | null>(null);
  const dismissColophon = useCallback(() => setColophon(null), []);

  const [saving, setSaving] = useState(false);
  const edit = useEditSession({ setActiveTab, getPreviousTab, onEnterEditWorkout, whenBooted });
  const {
    editingWorkoutId,
    setEditingWorkoutId,
    planDraftKey,
    mode,
    hasUnsavedChanges,
    getEditOriginal,
    exitEditing,
    leaveBench,
    leaveToHome,
    handleEditWorkout,
    mapStashedBench,
    mapEditOriginal,
    mapBenches,
  } = edit;
  const {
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
  } = usePlanBench(edit, setSaving);
  const [pendingScrollToPicker, setPendingScrollToPicker] = useState(false);

  /**
   * 「继续这场」接回来的训练 id。它们里面有真正练过的组，删光动作时不能像新训练那样整场删掉
   * （App.tsx onDeleteExerciseFromSession）。resumeWorkout 会剥掉 finishedAt，数据上分不出来，只能记在这里。
   */
  const resumedWorkoutIdsRef = useRef<Set<string>>(new Set());

  const changeWorkoutDate = useCallback(
    (date: Date) => {
      setCurrentWorkout(p => (mode === 'live' ? redateLiveSession(p, date, new Date()) : redateEdited(p, date, new Date())));
    },
    [mode, setCurrentWorkout],
  );

  /**
   * 整场从库里删掉（工作台已经先换成空的：先删库的话，自动落盘会把它又写回去）。
   * 没删成就把它放回工作台：库里那场和「工作台是这一场」的记号都还在，不放回的话下次回到前台它会自己冒出来
   */
  const dropSession = useCallback(async (bench: WorkoutSession) => {
    try {
      await removeSession(bench.id);
    } catch (err) {
      notSaved(err);
      if (!workoutCtx.getLiveWorkbench()) workoutCtx.replaceWorkbench(bench);
      return;
    }
    await refreshFromDb();
    scheduleDebouncedFitlogPush();
  }, [notSaved, refreshFromDb, workoutCtx]);

  /**
   * 放弃进行中的这场：从库里删掉 + 写墓碑（防拉取复活），工作台清空。
   * 不留「N 动作 0 组」的空场在时间线里（workbench-not-restored 的连带后果）。
   */
  const discardCurrentWorkout = useCallback(async () => {
    const bench = currentWorkout;
    setCurrentWorkout(workoutCtx.createNewWorkout());
    setActiveTab('dashboard');
    if (bench.id) await dropSession(bench);
  }, [currentWorkout, dropSession, setActiveTab, setCurrentWorkout, workoutCtx]);

  /** 这场是「继续这场」接回来的（库里本来有一条结束过的记录）。重启后内存里的没了，靠结束记号认（services/finishMarks） */
  const isResumed = (id: string) => resumedWorkoutIdsRef.current.has(id) || readFinishMarks().some(m => m.id === id);

  /**
   * 一张卡的「删除动作」传一个下标，组合的「全部删除」传整组的。单击即删，点错了用顶栏的全局撤销。
   * 新训练删光动作 = 这场不存在了（remove-last-exercise-not-persisted）：自动落盘以「有动作」为前提，删光后既不写也不删，
   * 库里会留下删之前那一版，所以从库里删掉并写墓碑。编辑旧训练时不这么做：那是在改历史，静默删整场太重。
   * 「继续这场」接回来的也不这么做（用户定）：里面有真正练过的组，删光多半是误操作。
   */
  const deleteExercises = useCallback(
    (exIdxs: number[]) => {
      const bench = currentWorkout;
      const remaining = (bench.exercises ?? []).filter((_, i) => !exIdxs.includes(i));
      const dropWhole = remaining.length === 0 && !editingWorkoutId && !!bench.id && !isResumed(bench.id);
      // 删的是动作组合成员：组里只剩一个就拆掉（normalize）。
      // 整场删掉的工作台换一个新 id：旧 id 已写墓碑，「删了加回来」接着练的话，下次同步会被墓碑连库带云一起抹掉（2026-10-18 审查）
      setCurrentWorkout({ ...bench, ...(dropWhole ? { id: workoutCtx.createNewWorkout().id } : {}), exercises: normalizeGroups(remaining) });
      if (dropWhole) void dropSession(bench);
    },
    [currentWorkout, dropSession, editingWorkoutId, setCurrentWorkout, workoutCtx],
  );

  /**
   * 「放弃这场」（2026-12-08 用户定）：首页进行中卡和训练页最底下两处入口。记了组（结束时会入册的组）先确认，什么都没记一点就放弃。
   * 「继续这场」接回来的场库里本来有一条结束过的记录，放弃就是删掉整场，确认框要写明。
   */
  const handleDiscardWorkout = useCallback(async () => {
    const bench = workoutCtx.getLiveWorkbench();
    const sets = recordedExercises(bench?.exercises).reduce((n, ex) => n + ex.sets.length, 0);
    if (bench && sets) {
      const resumed = isResumed(bench.id);
      const ok = await confirm({
        title: isCn ? '放弃这场训练？' : 'Discard this workout?',
        message: resumed
          ? isCn ? `这场结束时已经存进记录。放弃会把整场删掉，一共 ${sets} 组。` : `This workout was already saved when you ended it. Discarding deletes all of it, ${sets} ${plural(sets, 'set')}.`
          : isCn ? `这场一共 ${sets} 组，会全部删掉。` : `This workout has ${sets} ${plural(sets, 'set')}. Everything in it will be deleted.`,
        confirmLabel: isCn ? '放弃这场' : 'Discard workout',
        danger: true,
      });
      // 问的这会儿工作台换了场（过期被收尾等）：不删别的
      if (!ok || workoutCtx.getLiveWorkbench()?.id !== bench.id) return;
    }
    await discardCurrentWorkout();
  }, [confirm, discardCurrentWorkout, isCn, workoutCtx]);

  /**
   * 结束训练：标记 finishedAt → 写 DB → 清空 workbench → 跳转
   */
  const finishWorkout = useCallback(async (bench: WorkoutSession = currentWorkout) => {
    // 排计划：保存的是计划，不是一场训练。挡在最前面 —— 往下走会把工作台当成一场训练写进 workouts
    if (planDraftKey !== null) {
      await savePlan(planDraftKey);
      return;
    }
    setSaving(true);

    try {
      // 只给新训练：编辑旧训练删光动作要落到下面那句去向提示（上架审查 C90）
      if (!editingWorkoutId && !bench.exercises?.length) {
        setSaving(false);
        return;
      }

      const cleanedExercises = recordedExercises(bench.exercises);

      if (cleanedExercises.length === 0) {
        setSaving(false);
        // 卡上一组有数的都没有：没有可入册的东西。编辑旧训练时只提示；新训练直接放弃这场（不留空场在库里）
        if (editingWorkoutId) {
          toast(isCn ? '没有组可保存；删整场请去个人记录' : 'No sets left to save — delete the whole workout from Records', 'info');
          return;
        }
        await discardCurrentWorkout();
        toast(isCn ? '没有填数的组，这场没记下' : 'No sets with numbers, so this workout was not saved', 'info');
        return;
      }

      // 编辑旧训练＝保存修改：只写库，finishedAt / status / 期号都不动，不出刊末页，也不挂计划
      // （edit-history-end-semantics：原先这里会把 finishedAt 改成现在，接着「继续刚才那场」就指向这场旧训练）
      if (editingWorkoutId) {
        await workoutCtx.saveEditedWorkout({ ...bench, title: recordedTitle(bench.title, isCn, bench.date), exercises: cleanedExercises });
        setSaving(false);
        toast(isCn ? '已保存' : 'Saved', 'success');
        exitEditing();
        return;
      }

      // 和自动收尾（WorkoutContext.settle*）同一个口径；上面已经判过有可入册的组
      const finalWorkout = toRecorded(bench, { isCn })!;

      // PR 判定必须在写库【之前】算：写完之后 workouts 里就含本场了，
      // 拿它当「历史」会把自己和自己比，永远不可能破纪录。
      // 只和这场日期之前的比（补录到过去的场不能和它之后练的比），和按动作历史逐场判纪录同一口径
      const earlier = sessionsBefore(workouts, finalWorkout);
      const isSignedEx = (ex: Exercise) => usesSignedLoad(ex, signedLoadOf(ex));
      const pr = detectPRs({
        session: finalWorkout,
        history: earlier,
        resolveName,
        keyOf: liftKey,
        getActiveMetrics,
        unitLabel: unit,
        isSigned: isSignedEx,
        gymScoped,
      });
      // 「比上次」（D6）：上一场按底稿的口径找（同做法，器械本馆优先），在写库之前找，免得找到这场自己
      const peersOf = (ex: Exercise) =>
        [...earlier, finalWorkout].flatMap(w => (w.exercises ?? []).filter(e => liftKey(e) === liftKey(ex)).map(e => ({ e, gym: w.gym })));
      const signedLift = (ex: Exercise) => isSignedLift(peersOf(ex).map(p => p.e), isSignedEx);
      const vsLast = pr.stamps.length
        ? []
        : vsLastSession(finalWorkout.exercises.filter(e => !e.warm), {
            keyOf: liftKey,
            findLast: ex =>
              findLastIn(earlier, resolveName, variantIdOf, ex.name, variantIdOf(ex) ?? '', finalWorkout.id,
                finalWorkout.gym && gymScoped(ex) ? finalWorkout.gym : undefined),
            // 填没填过距离看这个项目此前 + 本场的全部组（同 detectPRs）：只记时长的有氧按时长挑这场最好的一组
            ruleOf: ex => prRuleFor(getActiveMetrics(resolveName(ex.name)), signedLift(ex), gymScoped(ex),
              peersOf(ex).flatMap(p => prSetsOf(p.e, p.gym, false))),
            gym: finalWorkout.gym,
          }).map(r => {
            const cards = finalWorkout.exercises.filter(e => liftKey(e) === r.key);
            const metrics = getActiveMetrics(resolveName(cards[0].name));
            return { name: r.key, signed: signedLift(cards[0]), metrics, now: r.now, last: r.last, ...(r.lastGym ? { lastGym: r.lastGym } : {}) };
          });
      const summary = sessionSummary(finalWorkout);
      // ctxFinishWorkout 才写 finishedAt；刊末页要的就是「到现在为止」，口径和时间线一致（补录的场没有 startTime，不显示）
      const durationMin = sessionDurationMin({ ...finalWorkout, finishedAt: new Date().toISOString() });

      await ctxFinishWorkout(finalWorkout, bench.exercises ?? []);

      setColophon({
        // 期号＝这场之前有几场真正练过的训练 + 1（空场、只热身的场不算；补录的场按日期排进去）。
        // 这场本身只热身就不算一期，不写期号：写了会和下一场撞号（规则 13）
        issueNo: hasWorkSets(finalWorkout) ? earlier.filter(hasWorkSets).length + 1 : null,
        title: finalWorkout.title,
        dateISO: finalWorkout.date,
        exerciseCount: summary.exerciseCount,
        setCount: summary.setCount,
        durationMin,
        volumeKg: summary.volumeKg,
        stamps: pr.stamps,
        extraCount: pr.extraCount,
        vsLast,
      });

      setSaving(false);
      // 换上别的 id 才放开结束写库期间的落盘闸（WorkoutContext finishingIdRef，上架审查 C94）
      workoutCtx.replaceWorkbench(workoutCtx.createNewWorkout());
      setActiveTab('dashboard');
    } catch (error) {
      setSaving(false);
      console.error('[useWorkoutMutations] 结束训练失败:', error);
      if (editingWorkoutId) notSaved(error);
      else toast(isCn ? '结束训练失败' : 'Failed to end workout', 'error');
    }
  }, [
    currentWorkout,
    isCn,
    setActiveTab,
    toast,
    workoutCtx,
    ctxFinishWorkout,
    workouts,
    editingWorkoutId,
    resolveName,
    liftKey,
    getActiveMetrics,
    unit,
    signedLoadOf,
    variantIdOf,
    gymScoped,
    discardCurrentWorkout,
    exitEditing,
    savePlan,
  ]);

  const handleFinish = useCallback(async () => {
    // 编辑旧训练没改动：没东西可存
    if (editingWorkoutId && !hasUnsavedChanges) return;
    // 没起名、也没存过的动作组合：先问留不留（名字＝要留，收录只收起了名的）。排计划、编辑旧训练不问
    if (mode === 'live') {
      const ask = unsavedCombos(
        recordedExercises(currentWorkout.exercises ?? []),
        comboItems(scheduleCtx.templates, appPrefsNow().altCombos, resolveName, variantIdOf),
        resolveName,
        variantIdOf,
      );
      if (ask.length) {
        setComboAsk(ask);
        return;
      }
    }
    await finishWorkout();
  }, [currentWorkout.exercises, editingWorkoutId, finishWorkout, hasUnsavedChanges, mode, resolveName, scheduleCtx.templates, variantIdOf]);

  const closeComboAsk = useCallback(() => setComboAsk(null), []);
  /** 结束面板起名查重：存过的组合，加上这一场里已经起了名的框 */
  const comboNameTaken = useCallback(
    (name: string) =>
      comboNameClash(
        [...comboItems(scheduleCtx.templates, appPrefsNow().altCombos, resolveName, variantIdOf), ...frameItems(currentWorkout.exercises ?? [], resolveName, variantIdOf)],
        name,
      ),
    [currentWorkout.exercises, resolveName, scheduleCtx.templates, variantIdOf],
  );
  const finishWithCombos = useCallback(
    async (names: Record<string, string>) => {
      setComboAsk(null);
      // 名字写在这一场的组上再入册；等不了 state，改过的这一份直接交给结束
      const exercises = Object.entries(names).reduce((exs, [gid, name]) => renameGroup(exs, gid, name), currentWorkout.exercises ?? []);
      await finishWorkout({ ...currentWorkout, exercises });
    },
    [currentWorkout, finishWorkout],
  );

  const handleNewWorkoutBack = useCallback(async () => {
    // 进行中的训练按返回＝只离开页面，工作台原样留着（workbench-not-restored）：
    // 想翻一眼时间线 / PR 是常事，回来点「回到训练」接着练。不再问「确定要返回吗」。
    if (!editingWorkoutId) {
      leaveBench();
      void workoutCtx.refreshFromDb();
      return;
    }
    // 排计划有没保存的改动：问保留草稿还是丢弃（2026-12-08 用户定，answerPlanLeave）
    if (planDraftKey !== null && hasUnsavedChanges) {
      askPlanLeave();
      return;
    }
    // 编辑旧训练：草稿从没写过库，返回＝放弃；改过的先问（2026-12-08 用户定）。确认框开着时按返回键＝继续编辑
    if (hasUnsavedChanges) {
      const orig = getEditOriginal();
      const ok = await confirm({
        title: isCn ? '放弃这次修改？' : 'Discard these changes?',
        message: isCn ? '这场训练保持修改前的样子。' : 'The workout stays as it was before editing.',
        confirmLabel: isCn ? '放弃修改' : 'Discard changes',
        cancelLabel: isCn ? '继续编辑' : 'Keep editing',
        danger: true,
      });
      if (!ok || getEditOriginal() !== orig) return;
    }
    exitEditing();
  }, [askPlanLeave, confirm, editingWorkoutId, exitEditing, getEditOriginal, hasUnsavedChanges, isCn, leaveBench, planDraftKey, workoutCtx]);

  const handleDeleteWorkout = useCallback(
    async (workoutId: string) => {
      const w = workouts.find(x => x.id === workoutId);
      if (!w) return;
      const n = w.exercises.length;
      const sets = w.exercises.reduce((k, ex) => k + realSets(ex).length, 0);
      // 删整场训练一律先确认（design-ink-and-paper §12.5 通则 3 的例外名单），时间线长按菜单也不例外。
      // 动作详情里删掉一场的最后一条也走这里，所以写明是整场
      const ok = await confirmDelete({
        name: [dayLabel(w.date), w.title?.trim()].filter(Boolean).join(' '),
        impact: isCn ? `整场训练都会删掉：${n} 个动作、${sets} 组。` : `The entire workout goes: ${n} ${plural(n, 'exercise')}, ${sets} ${plural(sets, 'set')}.`,
      });
      if (!ok) return;
      try {
        await deleteWorkout(workoutId);
      } catch (err) {
        console.error('Delete workout failed:', err);
        toast(isCn ? '删除失败' : 'Delete failed', 'error');
      }
    },
    [confirmDelete, dayLabel, deleteWorkout, isCn, toast, workouts],
  );

  /**
   * 并入上一场（§12.8 菜单项）—— 误结束拆场的事后补救。
   *
   * 把这场的动作追加到时间上紧邻的前一场，本场删除（挑目标、拼结果见 utils/sessionMerge）。
   * 合并后的那场从更早的 date 开始、到更晚的 finishedAt 结束，
   * 也就是「本来就该是的那一场」。前一场就是工作台上正在练的那场时，动作插在它第一张待做卡前面，
   * 合并结果放上工作台：只改库的话，工作台下一次落盘会整行盖回去，被并那场已删、墓碑已写，组就永久丢了（上架审查 C04）。
   *
   * ⚠️ 被并那场要带墓碑（db 的删除自带）：合并若没同步出去，远端会把它原样推回来 —— 拆场复活，
   * 而且动作已经在前一场里了，变成整场重复。撤销时墓碑跟着摘掉。
   */
  const handleMergeIntoPrevious = useCallback(
    async (workoutId: string) => {
      const w = workouts.find(x => x.id === workoutId);
      if (!w) return;
      const plan = planMergeIntoPrevious(workouts, w, workoutCtx.getLiveWorkbench());
      if (!plan) {
        toast(isCn ? '前面没有训练可并入' : 'No earlier workout to merge into', 'info');
        return;
      }
      // 并了就分不回来（规则 1：分不回来的并入要确认），写明并进哪一场
      const intoName = plan.into.title || (isCn ? '未命名训练' : 'Untitled workout');
      const ok = await confirm({
        title: isCn ? '并入上一场？' : 'Merge into previous?',
        message: isCn
          ? `这场的动作并进 ${dayLabel(plan.into.date)} 的「${intoName}」，并了就分不回来。`
          : `This workout's exercises go into "${intoName}" (${dayLabel(plan.into.date)}). Once merged, they can't be split apart again.`,
        confirmLabel: isCn ? '并入' : 'Merge',
      });
      if (!ok) return;
      try {
        // 先写库再换工作台：换上之后的自动落盘写的也是合并后的样子
        await writeAbsorbed(plan.merged, workoutId, plan.live);
        if (plan.live) workoutCtx.replaceWorkbench(plan.merged);
        await refreshFromDb();
        scheduleDebouncedFitlogPush();

        // 并到了哪一场在时间线上看不出来：说一声
        toast(isCn ? `已并入「${intoName}」` : `Merged into "${intoName}"`, 'info');
      } catch (err) {
        console.error('Merge workout failed:', err);
        toast(isCn ? '并入失败' : 'Merge failed', 'error');
      }
    },
    [confirm, dayLabel, isCn, refreshFromDb, toast, workoutCtx, workouts],
  );

  /** 复制为今天的那一场（见下）。src 按 id 重取：选馆弹层开着时改过馆名、并过馆的，照最新的抄 */
  const layCopy = (clicked: WorkoutSession, ...[gym, gyms]: Parameters<StartMaker>): WorkoutSession => {
    const src = workouts.find(w => w.id === clicked.id) ?? clicked;
    const stamp = Date.now();
    // 动作组合跟着复制，换新的组 id（同一个旧 id 映射到同一个新 id）
    const groupMap = new Map<string, string>();
    const regroup = (g?: string) => {
      if (!g) return undefined;
      if (!groupMap.has(g)) groupMap.set(g, newGroupId());
      return groupMap.get(g);
    };
    const base = workoutCtx.createNewWorkout();
    const goneVariant = (e: Exercise) => {
      const v = variantIdOf(e);
      return !!v && !variantsOf(e.name).some(x => x.id === v);
    };
    const exercises: Exercise[] = normalizeGroups((src.exercises || [])
      .map((ex, i) => {
        // 和新卡同一个口径（utils/liftIdentity.cardSourceFor）：旧名是并入别名就换成目标现名、做法写明；
        // 做法已经删了就回到标准，底稿改抄标准的上一次；标准没练过就留着复制来的组，标「确认一下重量」
        const alias = mergeAliasOf(ex.name);
        const name = alias ? resolveName(ex.name) : ex.name;
        const vid = variantIdOf(ex);
        const gone = goneVariant(ex);
        const std = gone ? lastFor({ name: ex.name, warm: ex.warm }, { gym })('') : null;
        const card = {
          id: `exercise_${stamp}_${i}`,
          name,
          category: ex.category,
          ...(ex.bodyPart ? { bodyPart: ex.bodyPart } : {}),
          tags: ex.tags ?? [],
          sets: [],
          ...(vid && !gone ? { variantId: vid, variantName: ex.variantName || variantsOf(ex.name).find(v => v.id === vid)?.name } : {}),
          exerciseTime: new Date().toISOString(),
          ...(ex.altGroup ? { altGroup: regroup(ex.altGroup) } : {}),
          ...(ex.altGroup && ex.altName ? { altName: ex.altName } : {}),
          ...(ex.warm ? { warm: true } : {}),
        } as Exercise;
        // 抄的是点的那一场的这张卡，不是最近一次；改抄标准的：来源里只有这一张就全抄，有几张就一一对应
        const { sets, source } = draftFrom(std ?? { ex, workout: src, borrowed: gone }, card, {
          ...(std ? { slot: planSlot(src.exercises, i, resolveName, e => (goneVariant(e) ? 'gone' : '')) } : {}),
          idPrefix: `${stamp}_${i}`,
          metrics: getActiveMetrics(ex.name),
          signed: signedLoadOf(card),
          round: roundAt(gym, gyms),
        });
        return { ...withSource(card, source), sets };
      })
      // 来源里只剩底稿的动作（未收尾的草稿）没有可抄的事实，整个动作丢掉
      .filter(ex => ex.sets.length > 0));
    return {
      ...base,
      ...(gym ? { gym } : {}),
      // 兜底标题写的是来源那天的日期：清掉，结束时 toRecorded 按新日期重新生成（审查 C95）
      title: isDefaultTitle(src.title) ? '' : src.title || '',
      tags: src.tags ?? [],
      // 复制过来的那场还是练这个部位：「添加动作」照样停在它
      ...(src.focusPart ? { focusPart: src.focusPart } : {}),
      exercises,
    };
  };
  const layCopyRef = useRef(layCopy);
  layCopyRef.current = layCopy;

  /**
   * 复制为今天的训练（§12.8 菜单项）—— 「上次那套，再来一遍」。
   *
   * 不发明新机制：动作与组数结构照抄，但每一组都以底稿铺下去
   * （§12.6 的 ghost + prefillFrom 全套语义），出处指向来源那一场。
   * 于是照抄仍是一组一击（点组号描实），而没描实的组结束训练时整行丢弃 ——
   * 复制永远不会替用户上报他没做的事。
   */
  const handleCopyWorkoutToToday = useCallback(
    async (workoutId: string): Promise<StartPlan | null> => {
      const src = workouts.find(x => x.id === workoutId);
      if (!src) return null;
      if (!hasDoneSets(src)) {
        toast(isCn ? '这场没有可复制的组' : 'Nothing to copy from this workout', 'info');
        return null;
      }

      // 工作台上还有没结束的一场：新的一场会替它结束、记进时间线（replaces），不问。
      // 先等启动接回落定、读工作台此刻的样子：渲染闭包里可能还是接回之前的空场（上架审查 C06）
      await workoutCtx.whenHydrated();
      const live = workoutCtx.getLiveWorkbench();

      // 和 FAB 一样先选馆（App 的 startAtGym），选好再按那个馆取整铺底稿
      return { make: (gym, gyms) => layCopyRef.current(src, gym, gyms), replaces: live?.id ?? null };
    },
    [isCn, toast, workoutCtx, workouts],
  );

  const handleDeleteExerciseRecord = useCallback(
    async (e: React.MouseEvent, workoutId: string, exerciseIds: string[]) => {
      e.stopPropagation();
      // 已存盘的记录，删前确认（规则 1）。删的是最后一个动作＝删整场，走 handleDeleteWorkout 那一个确认（审查 D10），不问两遍
      // 按动作历史的一行是这场里这个项目的全部卡（同场多卡合成一场，C84）：一次写库删掉，撤销一次全回来

      const ids = new Set(exerciseIds);
      try {
        const workout = await db.get<WorkoutSession>('workouts', workoutId);
        if (!workout) {
          toast(isCn ? '训练记录不存在' : 'Workout not found', 'error');
          return;
        }
        const removed = workout.exercises.filter(ex => ids.has(ex.id));
        if (removed.length === 0) {
          toast(isCn ? '动作记录不存在' : 'Exercise not found', 'error');
          return;
        }
        if (removed.length === workout.exercises.length) {
          await handleDeleteWorkout(workoutId);
          return;
        }
        const n = removed.reduce((k, ex) => k + ex.sets.length, 0);
        const day = dayLabel(workout.date);
        const ok = await confirmDelete({
          name: liftKey(removed[0]),
          impact: isCn ? `删掉 ${day} 那场里的这条记录，共 ${n} 组。` : `Removes this entry (${n} ${plural(n, 'set')}) from the ${day} workout.`,
        });
        if (!ok) return;
        // 确认框开着时同步可能改过这一场：按确认后的库里那行删，不拿弹框前读到的旧行盖回去
        if (!(await patchSession(workoutId, w => ({ ...w, exercises: w.exercises.filter(ex => !ids.has(ex.id)) })))) return;
        await refreshFromDb();
        scheduleDebouncedFitlogPush();
      } catch (error) {
        notSaved(error);
      }
    },
    [confirmDelete, dayLabel, handleDeleteWorkout, isCn, liftKey, notSaved, refreshFromDb, toast],
  );

  /**
   * 恢复一场已结束的训练回到工作台：清掉 finishedAt / status，
   * 它就重新变成「正在进行中的那一场」—— 再结束一次会写回同一个 id，
   * 不会多出一条记录。
   *
   * 工作台上还有正在练的另一场（上架审查 C05）：是误结束之后新开的那场，就把它并进接回的这场、删掉它
   * （absorbIntoResumed）；别的情形先替它收尾，别让它被顶下工作台后没人管。
   * 都不弹确认（§12.5.3），点错了用顶栏撤销，这些写入在同一步里。
   */
  const resumeWorkout = useCallback(
    async (record: WorkoutSession) => {
      // 菜单开着的这会儿可能已经过了 10 分钟：入口再按此刻复查一次
      if (!canResumeFinished(record, readFinishMarks(), Date.now())) {
        toast(isCn ? '这场结束超过 10 分钟了，不能继续' : 'Finished over 10 minutes ago, it can no longer be resumed', 'info');
        return;
      }
      // 结束前的工作台快照（底稿、指针、空卡原样）；没有或对不上就接入册的记录
      const w = resumeSource(record, await db.get<FinishBenchRow>('backups', FINISH_BENCH_PREFIX + record.id), Date.now());
      // 读工作台此刻的样子，不读渲染闭包：点按之后接回 / 撤销可能才落定
      const bench = workoutCtx.getLiveWorkbench();
      const live = bench && bench.id !== w.id ? bench : null;
      const absorbed = live && absorbIntoResumed(w, live);
      const ended = live && !absorbed ? await workoutCtx.settleWorkbench() : null;
      const { finishedAt: _fa, status: _st, ...rest } = w;
      const resumed: WorkoutSession = absorbed || { ...rest, updatedAt: new Date().toISOString() };
      // 先写库再换工作台。被并那场内容没变，工作台这时不会再把它落盘写回来（createWorkbenchSaver）
      if (live && absorbed) await writeAbsorbed(resumed, live.id, true);
      else await writeBench(resumed);
      resumedWorkoutIdsRef.current.add(resumed.id);
      workoutCtx.replaceWorkbench(resumed);
      await refreshFromDb();
      setEditingWorkoutId(null);
      setActiveTab('new');
      scheduleDebouncedFitlogPush();
      if (absorbed) toast(isCn ? '进行中的训练已并进这场' : 'Merged the workout in progress into this one', 'info');
      else if (ended !== null) toast(benchEndedText(ended, isCn), 'info');
    },
    [isCn, refreshFromDb, setActiveTab, toast, workoutCtx],
  );

  const { addExerciseToWorkout, addComboToWorkout, moveCard, switchExerciseVariant, releaseVariant } = useBenchCards(mode, mapStashedBench);

  return {
    switchExerciseVariant,
    releaseVariant,
    leaveToHome,
    saving,
    editingWorkoutId,
    setEditingWorkoutId,
    hasUnsavedChanges,
    colophon,
    dismissColophon,
    handleFinish,
    comboAsk,
    finishWithCombos,
    closeComboAsk,
    comboNameTaken,
    changeWorkoutDate,
    handleEditWorkout,
    handleNewWorkoutBack,
    handleDiscardWorkout,
    planLeaveAsk,
    answerPlanLeave,
    handleDeleteWorkout,
    handleMergeIntoPrevious,
    handleCopyWorkoutToToday,
    handleDeleteExerciseRecord,
    handleStartScheduledSession,
    enterPlanEditing,
    replanAtGym,
    mapStashedBench,
    mapEditOriginal,
    mapBenches,
    discardPlanEditing,
    comboDraftOf,
    saveAsTemplate,
    mode,
    resumeWorkout,
    pendingScrollToPicker,
    setPendingScrollToPicker,
    addExerciseToWorkout,
    addComboToWorkout,
    moveCard,
    deleteExercises,
  };
}