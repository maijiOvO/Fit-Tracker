/**
 * 训练记录的增改删 + 计划训练联动 + 单组动作删除
 * v3: 移除 draft/completed 分流，简化结束训练逻辑
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Exercise, Language, ScheduledExercise, ScheduledWorkout, SetLog, WorkoutSession } from '../../types';
import { focusScheduleDay } from '../utils/scheduleFocus';
import { barePlanRow, benchToPlan, comboRows, looseRows, type ComboDraft, newPlanId, newTemplate, planBenchId, planBenchKey, planBodyParts, planWeight, planCardSets, planDateIso, startableRows, planDraftKeyOf, planIsTemplate, planRev, planSaveOf, planScheduleIdOf, type PlanEntry, planSlot, planVariantOf } from '../utils/planBench';
import { readPlanDraft, writePlanDraft } from '../utils/planDrafts';
import { comboItems, comboNameClash, comboTakenText, frameItems, unsavedCombos } from '../utils/altCombos';
import { fullDate, localYmd } from '../utils/dateUtils';
import { plural } from '../utils/format';
import { FITLOG_SOLO_USER_ID } from '../../services/fitlogSolo';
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
import { seedMetricsOf } from '../utils/metricDefaults';
import { mergeOverride } from '../utils/exerciseOverride';
import { ExerciseCategory } from '../constants/exercises';
import { detectPRs, sessionSummary, PRHit, realSets } from '../utils/prDetect';
import { isSignedLift, prRuleFor, prSetsOf } from '../utils/prRecords';
import { benchEndedText, COMBO_MAX, comboFull, editKey, groupExercises, hasDoneSets, hasWorkSets, isDefaultTitle, doneInGroups, moveCard as moveCardIn, moveRow, newGroupId, normalizeGroups, placeNewGroup, recordedExercises, recordedTitle, refillDraft, renameGroup, rowDropFull, templateDropFull, toRecorded, userTitle } from '../utils/workbench';
import { setIsDraft, toGhostSets } from '../utils/setValues';
import { useNotSaved } from './useSave';
import { useLoadRounder, roundPrefill, snapForNewVariant, useCardUnit } from './useLoadRounder';
import { plateUnitOf } from '../utils/plates';
import { useGymScopedPR } from './useLoadKind';
import { cleanPlanExercise, linkPlanRow, signedSetsOf, usesSignedLoad } from '../utils/load';
import { altPartners, altSelfVariant, findLastIn, isPristineDraftCard, planRowPicks, sourceCards, vsLastSession, type LastHit, type VsSet } from '../utils/prefillSource';
import { sessionDurationMin } from '../utils/sessionDuration';
import { cardSourceFor, switchedCardIdentity } from '../utils/liftIdentity';
import { canResumeFinished, FINISH_BENCH_PREFIX, historyCutoff, redateEdited, redateLiveSession, resumeSource, sessionsBefore, type FinishBenchRow } from '../utils/sessionDate';
import { benchModeOf, type BenchMode } from '../utils/benchMode';
import { ENV_SWITCHED_EVENT } from '../../services/fitlogRemoteSync';
import { undoJournal } from '../../services/undoJournal';
import type { GymProfile } from '../utils/loadable';
import { absorbIntoResumed, planMergeIntoPrevious } from '../utils/sessionMerge';
import { EDIT_DRAFT_ID, resumableEditDraft, type EditDraftRow } from '../../services/workbenchPersist';

/** 选好馆之后铺出新的一场（gyms：刚存的馆档案，context 还没刷新） */
type StartMaker = (gym: string | undefined, gyms?: Record<string, GymProfile>) => WorkoutSession;
/** 开练前检查过的结果：replaces＝新的一场要顶掉的那场进行中训练的 id（startAtGym 复查时只放行它） */
interface StartPlan {
  make: StartMaker;
  replaces: string | null;
}
export type ActiveTab = 'dashboard' | 'new' | 'plan' | 'profile';

/** 从动作库里点中的一条 */
type PickedExercise = { id: string; name: { en: string; cn: string }; category?: ExerciseCategory };

interface AddExerciseOpts {
  /** 加进这个动作组合（动作组合卡的「添加动作」）：本场已经有这个动作的单独卡片就把那张并进来，已经在组里就不重复加 */
  altGroup?: string | null;
  /** 直接用这个做法（细分格里点的是某个做法的小卡） */
  variantId?: string;
  /** 加进热身区（从弹层的「热身」栏点的）：底稿抄上一次的热身卡，不连带组合 */
  warm?: boolean;
  /** 选动作列表「组合」栏里点的那个组合：整组加进来，ex 是组里当「自己」的那个成员。不传＝只加这一张 */
  altFrom?: LastHit;
  /** 真的新建了卡片才回调：本次建出的全部 id（含组合里的其他成员） */
  onCreated?: (ids: string[]) => void;
}

interface UseWorkoutMutationsParams {
  setActiveTab: (tab: ActiveTab) => void;
  /** 返回当前的 previousTab（用于「返回」按钮回到来源页） */
  getPreviousTab: () => ActiveTab;
  /** 进入「编辑历史训练」时的副作用钩子；focusExerciseId：从纪录详情进来的，编辑页滚到这个动作 */
  onEnterEditWorkout?: (focusExerciseId?: string) => void;
  /** 启动流程走完（useFitlogSync）：启动接回编辑草稿要等它，见那里的注释 */
  whenBooted: () => Promise<void>;
}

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
  /** 拖动排序落定：from / to 是位置条的行号，拖过分界线就换区。byRow＝按动作排的那条（workbench.moveRow，能进出动作组合），否则按卡排（workbench.moveCard） */
  moveCard: (from: number, to: number, byRow: boolean) => void;
}

export function useWorkoutMutations({
  setActiveTab,
  getPreviousTab,
  onEnterEditWorkout,
  whenBooted,
}: UseWorkoutMutationsParams): UseWorkoutMutationsResult {
  const workoutCtx = useWorkoutContext();
  const scheduleCtx = useScheduleContext();
  const settingsCtx = useUserSettingsContext();
  const { confirm, confirmDelete, toast } = useUiOverlay();
  const notSaved = useNotSaved();
  const { resolveName, getActiveMetrics, liftKey, variantsOf, variantIdOf, mergeAliasOf, signedLoadOf, seedMetricsIfUnset, findExerciseDef, exerciseOverrides, exerciseMetricConfigs, isDeletedName } = useExercisePrefs();
  /** 「杠铃片」馆档案：底稿按今天的馆和单位就近取整（docs/design-plates.md §3） */
  const rounderFor = useLoadRounder();
  const cardUnit = useCardUnit();
  const gymScoped = useGymScopedPR();

  const lang = settingsCtx.lang;
  const unit = settingsCtx.unit;
  const isCn = lang === Language.CN;
  // 确认框里写哪一天的那场。英文不写 11/12/2026：美式和欧式读者读成两个日子（i18n-settings#7）
  const dayLabel = useCallback((iso: string) => fullDate(iso, isCn), [isCn]);

  const { workouts, currentWorkout, setCurrentWorkout, deleteWorkout, refreshFromDb, finishWorkout: ctxFinishWorkout } =
    workoutCtx;
  /** 今天这一场记的馆：底稿 / 换做法按它的档案取整 */

  const [colophon, setColophon] = useState<ColophonState | null>(null);
  const [comboAsk, setComboAsk] = useState<ReturnType<typeof unsavedCombos> | null>(null);
  const dismissColophon = useCallback(() => setColophon(null), []);

  const [saving, setSaving] = useState(false);
  const [editingWorkoutId, setEditingWorkoutId] = useState<string | null>(null);
  /**
   * 排计划：训练页以计划模式打开，工作台上是计划铺成的卡（enterPlanEditing）。这是那份计划的草稿键，
   * 从工作台那一场的 id 读（utils/planBench.planBenchId）；编辑旧训练、正常训练都是 null。
   */
  const planDraftKey = planDraftKeyOf(editingWorkoutId);
  const mode = benchModeOf(editingWorkoutId);
  const [pendingScrollToPicker, setPendingScrollToPicker] = useState(false);

  /**
   * 「继续这场」接回来的训练 id。它们里面有真正练过的组，删光动作时不能像新训练那样整场删掉
   * （App.tsx onDeleteExerciseFromSession）。resumeWorkout 会剥掉 finishedAt，数据上分不出来，只能记在这里。
   */
  const resumedWorkoutIdsRef = useRef<Set<string>>(new Set());

  /**
   * session：编辑旧训练时库里那场的原样，key 从它算，全局改动落到库里那场时它也跟着改（mapBenches）。
   * rev：排计划时，草稿对的那一份（或当底的模板）进来时的内容版本（planBench.planRev）。跟着编辑态一起撤销
   */
  type EditOriginal = { id: string; key: string; rev?: string; session?: WorkoutSession };
  /**
   * 编辑旧训练：进来时那场的原样。工作台上改的是一份深拷贝的草稿，
   * 库里只在「保存修改」时写（edit-history-cannot-discard）；返回＝放弃修改（有改动先问），什么都不写。
   * 深拷贝是因为工作台有些改动仍是原地写对象（set-update-mutates-shared-objects），浅拷贝会连 workouts 里的原场次一起改掉。
   */
  const editOriginalRef = useRef<EditOriginal | null>(null);
  /** 原样换了一份就加一：草稿没变时「改没改」和草稿槽也要重算 */
  const [originalRev, setOriginalRev] = useState(0);

  // 全局撤销：「在编辑哪一场」跟工作台那一场一起撤（services/undoJournal.ts）。
  // 只撤工作台、不撤这个，会把进行中的那场当成编辑草稿去「保存修改」。
  // stash 一起撤：撤回「进编辑 / 保存修改」时，退出编辑要放回的那场也回到当时的样子
  type EditMode = { id: string | null; original: EditOriginal | null; stash: WorkoutSession | null };
  /**
   * 进编辑时被换下工作台的那场进行中训练（上架审查 gap-r3-1#1）：退出编辑时同步放回。
   * 原来先放一场空训练、再异步整表读库接回，空档里点开练会把它顶掉
   */
  const benchStashRef = useRef<WorkoutSession | null>(null);
  const editModeRef = useRef<EditMode>({ id: null, original: null, stash: null });
  if (editModeRef.current.id !== editingWorkoutId)
    editModeRef.current = { id: editingWorkoutId, original: editOriginalRef.current, stash: benchStashRef.current };
  useEffect(
    () =>
      undoJournal.registerSource('editMode', {
        get: () => editModeRef.current,
        set: v => {
          const m = v as EditMode;
          editModeRef.current = m;
          editOriginalRef.current = m.original;
          benchStashRef.current = m.stash;
          setOriginalRev(n => n + 1);
          workoutCtx.setDraftWorkoutId(m.id, m.stash?.id);
          setEditingWorkoutId(m.id);
        },
      }),
    [],
  );

  // 草稿 id 交给 WorkoutContext，自动落盘的几条路（改动即存、切后台、pagehide）都跳过它。
  // handleEditWorkout 里也同步设一次：等这个 effect 跑之前，App 的自动落盘 effect 可能先跑。
  // 只跟 editingWorkoutId 走、不跟 workoutCtx：context 每变一次都会排一遍这个 effect，启动接回草稿（异步里进编辑）
  // 正好落在某次提交和它的 effect 之间时，那一遍拿着旧的 null 把刚设的草稿 id 和原样清掉
  const { setDraftWorkoutId } = workoutCtx;
  useEffect(() => {
    setDraftWorkoutId(editingWorkoutId, benchStashRef.current?.id);
    if (!editingWorkoutId) editOriginalRef.current = null;
  }, [editingWorkoutId, setDraftWorkoutId]);

  const hasUnsavedChanges = useMemo(() => {
    const orig = editOriginalRef.current;
    if (!editingWorkoutId || !orig || orig.id !== currentWorkout.id) return false;
    return (planDraftKey === null ? editKey(currentWorkout) : planBenchKey(currentWorkout)) !== orig.key;
  }, [currentWorkout, editingWorkoutId, originalRev, planDraftKey]);

  const originalOf = (session: WorkoutSession): EditOriginal => ({ id: session.id, key: editKey(session), session });

  /** 进编辑态，顺序不能换：先设草稿 id 再换工作台，App 的自动落盘 effect 不能先把这份写回库。bySystem 见 replaceWorkbench */
  const enterEditing = useCallback(
    (original: EditOriginal, bench: WorkoutSession, bySystem?: boolean) => {
      const { id } = original;
      workoutCtx.setDraftWorkoutId(id, benchStashRef.current?.id);
      editOriginalRef.current = original;
      workoutCtx.replaceWorkbench(bench, bySystem);
      setEditingWorkoutId(id);
      setActiveTab('new');
    },
    [setActiveTab, workoutCtx],
  );

  /**
   * 编辑草稿槽（services/workbenchPersist 的 EDIT_DRAFT_ID）：改了没保存时工作台一变就写，和进行中训练的改动即存一样，
   * 不靠 pagehide / visibilitychange（被系统回收时不一定有）。保存、放弃、撤销到没改动、切换数据环境都落到「不在编辑态 / 没改动」，删槽。
   */
  const wroteDraftRef = useRef(false);
  useEffect(() => {
    const orig = editOriginalRef.current;
    // 计划草稿另存一处（utils/planDrafts，按计划分槽）：返回＝留着下次接着排，所以退出时不删；改回原样就删
    if (planDraftKey !== null) {
      if (orig?.id === currentWorkout.id)
        writePlanDraft(
          planDraftKey,
          hasUnsavedChanges
            ? { v: 3, rev: orig.rev ?? '', title: currentWorkout.title ?? '', date: localYmd(new Date(currentWorkout.date)), notes: currentWorkout.notes ?? '', exercises: currentWorkout.exercises ?? [], ...(currentWorkout.gym ? { gym: currentWorkout.gym } : {}), ...(currentWorkout.focusPart ? { focusPart: currentWorkout.focusPart } : {}) }
            : null,
        );
      return;
    }
    if (editingWorkoutId && hasUnsavedChanges && orig) {
      wroteDraftRef.current = true;
      // 自动落盘：没写成有红签（LocalDataAlert），下一次改动会再写
      void db.save('backups', { id: EDIT_DRAFT_ID, base: orig.key, draft: currentWorkout } satisfies EditDraftRow).catch(() => {});
    } else if (wroteDraftRef.current) {
      wroteDraftRef.current = false;
      void db.delete('backups', EDIT_DRAFT_ID).catch(() => {});
    }
  }, [currentWorkout, editingWorkoutId, hasUnsavedChanges, originalRev, planDraftKey]);

  /**
   * 启动时接回被杀前没保存的编辑草稿（2026-11-24 作者定）：直接回到编辑页，「已修改」亮着，返回照常问放不放弃。
   * 接回时不弹框、不出提示（确认框只留给 §12.5 例外名单里那几处）。接不回的槽删掉。
   * 工作台上已接回的进行中那场换下来记着，退出编辑时放回；还没接回的，restoreInProgress 见到草稿 id 就不接，退出编辑时再接。
   * 接回是系统做的：启动时先碰了屏、开着的那一步不能把它记成一步撤销（C07），工作台和编辑态两个状态源都挪基线。
   * 等启动流程走完再读槽和原记录：启动迁移、续完馆改名、拉取合并都会改 workouts，先读就是拿改之前的原记录去比，
   * 别的设备被杀期间改过这场也照样接回，「保存修改」再拿旧字段盖回去（D2 审查）。NAS 不通时最多多等一次拉取超时
   */
  const bootRestoreRef = useRef(false);
  useEffect(() => {
    if (bootRestoreRef.current) return; // StrictMode 下 effect 会跑两遍
    bootRestoreRef.current = true;
    void (async () => {
      try {
        await whenBooted();
        const row = await db.get<unknown>('backups', EDIT_DRAFT_ID);
        if (!row) return;
        const id = (row as { draft?: { id?: unknown } }).draft?.id;
        const hit = resumableEditDraft(row, typeof id === 'string' ? await db.get<WorkoutSession>('workouts', id) : undefined);
        // 读库这一会儿已经自己进了编辑：不抢。进的是排计划（它不用这个槽）就把槽留着，下次启动再接；
        // 删掉的话，那场旧训练没保存的修改就因为启动时点了一下「安排训练」没了
        if (!hit || editOriginalRef.current) {
          if (!hit || planDraftKeyOf(editOriginalRef.current?.id ?? null) === null) await db.delete('backups', EDIT_DRAFT_ID);
          return;
        }
        const prevMode = editModeRef.current;
        benchStashRef.current = workoutCtx.getLiveWorkbench();
        enterEditing(originalOf(hit.original), hit.draft, true);
        editModeRef.current = { id: hit.draft.id, original: editOriginalRef.current, stash: benchStashRef.current };
        undoJournal.rebaseSource('editMode', prevMode);
      } catch (err) {
        console.error('[useWorkoutMutations] 接回编辑草稿失败:', err);
      }
    })();
  }, []);

  /**
   * 全局改动（馆改名 / 并馆 / 删馆、关记录项）落到放在一边的那场进行中训练上：App 对工作台上那份做的事，
   * 对它也得做一遍，不然退出编辑时旧副本原样放回、一改动就写回库（D-01 / D-02）。以后的全局改动一律走这里。
   * fn 没改就返回原对象。返回写进库的那场的 id（馆改名整批改库时要跳过它），没写返回 undefined。
   * editModeRef 换成新对象：撤销日志按引用认变化，一步撤销能把这边一起退回
   */
  const mapStashedBench = useCallback(
    (fn: (w: WorkoutSession) => WorkoutSession): string | undefined => {
      const stash = benchStashRef.current;
      if (!stash) return undefined;
      const next = fn(stash);
      if (next === stash) return undefined;
      benchStashRef.current = next;
      editModeRef.current = { ...editModeRef.current, stash: next };
      return workoutCtx.persistAside(next) ? next.id : undefined;
    },
    [workoutCtx],
  );

  /**
   * 编辑旧训练时，全局改动也会改到库里那场：进来时的原样跟着改，不然没动过内容也亮「已修改」，
   * 被杀后草稿对不上库里那场、接不回来。只收库里真会变的那部分改动
   */
  const mapEditOriginal = useCallback((fn: (w: WorkoutSession) => WorkoutSession) => {
    const orig = editOriginalRef.current;
    if (!orig?.session) return;
    const session = fn(orig.session);
    if (session === orig.session) return;
    editOriginalRef.current = originalOf(session);
    editModeRef.current = { ...editModeRef.current, original: editOriginalRef.current };
    setOriginalRev(n => n + 1);
  }, []);

  /** 全局改动落到手上的三份：工作台、放在一边的那场、编辑时的原样 */
  const mapBenches = useCallback(
    (fn: (w: WorkoutSession) => WorkoutSession) => {
      setCurrentWorkout(fn);
      mapStashedBench(fn);
      mapEditOriginal(fn);
    },
    [mapEditOriginal, mapStashedBench, setCurrentWorkout],
  );

  /** 离开训练页：回到来之前的那一页；就是从训练页来的回首页 */
  const leaveBench = useCallback(() => {
    const prev = getPreviousTab();
    setActiveTab(prev === 'new' ? 'dashboard' : prev);
  }, [getPreviousTab, setActiveTab]);

  /** 离开编辑态（保存完 / 放弃）：进来前在练的那场同步放回工作台，回到进来前的页面。keepDraft：没保存的草稿槽留着，下次启动照常接回 */
  const exitEditing = useCallback((keepDraft = false) => {
    // effect 也会删；这里直接删，缩短「刚放弃就被杀」草稿又复活的窗口。排计划不用这个槽，退出时不碰（见启动接回）
    wroteDraftRef.current = false;
    if (!keepDraft && planDraftKeyOf(editOriginalRef.current?.id ?? null) === null) void db.delete('backups', EDIT_DRAFT_ID).catch(() => {});
    const stash = benchStashRef.current;
    benchStashRef.current = null;
    workoutCtx.setDraftWorkoutId(null, undefined);
    editOriginalRef.current = null;
    setEditingWorkoutId(null);
    leaveBench();
    if (stash) {
      workoutCtx.replaceWorkbench(stash);
      // 编辑期间它可能已经闲置过期（库里那份已被收尾）：照回前台的口径再判一次，过期就收掉、不放回在练
      void workoutCtx.settleStale().then(() => workoutCtx.refreshFromDb());
      return;
    }
    // 冷启动接回之前就进了编辑：没有换下来的那场，照旧从库里接回
    workoutCtx.replaceWorkbench(workoutCtx.createNewWorkout());
    void workoutCtx.refreshFromDb().then(() => workoutCtx.restoreInProgress());
  }, [leaveBench, workoutCtx]);

  /** 出错页的「回首页」：在编辑旧训练、排计划就先退出编辑，首页才认得出在练的是哪一场。没保存的改动不丢 */
  const leaveToHome = useCallback(() => {
    if (mode !== 'live') exitEditing(true);
    setActiveTab('dashboard');
  }, [exitEditing, mode, setActiveTab]);

  /**
   * 切换数据环境（只在未锁定的构建里）时 WorkoutContext 把工作台换成新环境那边的场；编辑态得一起放掉，
   * 否则顶栏还写「编辑训练」，结束时会把新环境那场当成旧训练去「保存修改」（审查 Em0）
   */
  useEffect(() => {
    const onSwitched = () => {
      setDraftWorkoutId(null, undefined);
      editOriginalRef.current = null;
      // 换下来的那场属于旧环境，退出编辑时不能放回新环境的工作台
      benchStashRef.current = null;
      setEditingWorkoutId(null);
    };
    window.addEventListener(ENV_SWITCHED_EVENT, onSwitched);
    return () => window.removeEventListener(ENV_SWITCHED_EVENT, onSwitched);
  }, [setDraftWorkoutId]);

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

  /** savePlan 定义在下面（要用 planCards），结束键这条路在它前面，经这个 ref 调 */
  const savePlanRef = useRef<(draftKey: string) => Promise<void>>(async () => {});
  /** 保存计划 / 存为模板正在写库：这期间再点一下不再存一份 */
  const savingPlanRef = useRef(false);

  /**
   * 结束训练：标记 finishedAt → 写 DB → 清空 workbench → 跳转
   */
  const finishWorkout = useCallback(async (bench: WorkoutSession = currentWorkout) => {
    // 排计划：保存的是计划，不是一场训练。挡在最前面 —— 往下走会把工作台当成一场训练写进 workouts
    if (planDraftKey !== null) {
      // 连点两下：第二下落在第一下写库的空档里，新建的会再存出一份一模一样的。ref 同步挡住，按钮跟着置灰
      if (savingPlanRef.current) return;
      savingPlanRef.current = true;
      setSaving(true);
      try {
        await savePlanRef.current(planDraftKey);
      } finally {
        savingPlanRef.current = false;
        setSaving(false);
      }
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

  const handleEditWorkout = useCallback(
    (workoutId: string, focusExerciseId?: string) => {
      const workoutToEdit = workouts.find(w => w.id === workoutId);
      if (workoutToEdit) {
        // 工作台上还有进行中的一场：记下来，退出编辑时同步放回（exitEditing）；说一声，别让人以为丢了。
        // 已经在编辑另一场时不换：放回的仍是最初换下来的那场
        if (!editingWorkoutId) benchStashRef.current = workoutCtx.getLiveWorkbench();
        if (!editingWorkoutId && hasDoneSets(currentWorkout)) {
          toast(isCn ? '进行中的训练已暂存，退出编辑后接回' : 'Your workout in progress is saved; it comes back after editing', 'info');
        }
        enterEditing(originalOf(workoutToEdit), structuredClone(workoutToEdit));
        onEnterEditWorkout?.(focusExerciseId);
      }
    },
    [currentWorkout, editingWorkoutId, enterEditing, isCn, onEnterEditWorkout, toast, workoutCtx, workouts],
  );

  /** 返回时正在问「保留草稿还是丢弃」 */
  const [planLeaveAsk, setPlanLeaveAsk] = useState(false);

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
      setPlanLeaveAsk(true);
      return;
    }
    // 编辑旧训练：草稿从没写过库，返回＝放弃；改过的先问（2026-12-08 用户定）。确认框开着时按返回键＝继续编辑
    if (hasUnsavedChanges) {
      const orig = editOriginalRef.current;
      const ok = await confirm({
        title: isCn ? '放弃这次修改？' : 'Discard these changes?',
        message: isCn ? '这场训练保持修改前的样子。' : 'The workout stays as it was before editing.',
        confirmLabel: isCn ? '放弃修改' : 'Discard changes',
        cancelLabel: isCn ? '继续编辑' : 'Keep editing',
        danger: true,
      });
      if (!ok || editOriginalRef.current !== orig) return;
    }
    exitEditing();
  }, [confirm, editingWorkoutId, exitEditing, hasUnsavedChanges, isCn, leaveBench, planDraftKey, workoutCtx]);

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

  /**
   * 这个动作（某个做法）最近一次练过的那一条，连同那一场。
   * preferGym：先找这个馆的，没有再退回任意馆（design-plates.md「换馆重量」A）。
   */
  const findLast = useCallback(
    (exerciseName: string, variantId?: string | null, skipWorkoutId?: string, preferGym?: string, before?: string, warm?: boolean) =>
      findLastIn(workouts, resolveName, variantIdOf, exerciseName, variantId, skipWorkoutId, preferGym, before, warm),
    [resolveName, variantIdOf, workouts],
  );
  /** 本馆优先只给器械类（配重片 / 挂片）：真重量的器材抄最近一次，哪个馆都一样（审查 A11） */
  const preferGymFor = useCallback(
    (name: string, variantId: string | undefined, gym: string | undefined) =>
      gym && gymScoped({ id: '', name, category: 'STRENGTH', sets: [], ...(variantId ? { variantId } : {}) } as Exercise) ? gym : undefined,
    [gymScoped],
  );
  /**
   * 新卡的名字、做法和底稿来源（utils/liftIdentity.cardSourceFor）：计划里存的旧名是并入别名时卡名换成目标现名、
   * 做法显式写上；上一次的做法已经删了就按标准铺、抄标准的上一次。
   */
  const pickSource = useCallback(
    (name: string, variantId: string | undefined, skipWorkoutId?: string, preferGym?: string, before?: string, warm?: boolean) =>
      cardSourceFor({
        name,
        variantId,
        aliasOf: mergeAliasOf,
        resolveName,
        live: vid => variantsOf(name).some(v => v.id === vid),
        findLast: vid => findLast(name, vid, skipWorkoutId, preferGym, before, warm),
        variantIdOf,
      }),
    [findLast, mergeAliasOf, resolveName, variantIdOf, variantsOf],
  );

  /** 按一条历史铺一张新卡（底稿 §12.6）；这个动作哪种做法都没练过才是一行空的待做 */
  const buildExercise = useCallback(
    (
      name: string,
      category: string,
      last: LastHit | null,
      exerciseTime: string,
      variant: { id: string; name?: string } | undefined,
      /**
       * 按哪个馆取整，没有馆（排计划）传 undefined。不给默认值：默认参数遇显式 undefined 也生效，
       * 进计划编辑页时拿到上一场的馆取整，保存时重铺却按无馆，没动过的卡就被钉成逐组目标（H-01）。
       */
      gym: string | undefined,
      /** 刚存的馆档案（选馆开练那一刻 context 还没刷新） */
      gyms?: Record<string, GymProfile>,
    ): Exercise => {
      const stamp = `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      // 上一场这个项目有几张卡（并入、计划排两行）：合起来按卡序铺（gap-4#1：原来只抄第一张，热身卡顶掉了正式组）。
      // 要一一对应的（计划开练）由调用方用 sourceCards 先挑好 exs 传进来
      const srcCards = last ? (last.exs ?? [last.ex]) : [];
      const srcSets = srcCards.flatMap(e => signedSetsOf(e) ?? []);
      // 借来的底稿（last.borrowed）只抄数：没指定做法＝标准，不跟来源那条的做法走
      const own = last && !last.borrowed ? last : null;
      const vid = variant ? variant.id : own ? variantIdOf(own.ex) : undefined;
      const vname = variant
        ? variant.name || variantsOf(name).find(v => v.id === variant.id)?.name
        : own?.ex.variantName || (vid ? variantsOf(name).find(v => v.id === vid)?.name : undefined);
      // 只抄开着的记录项：关掉的次数 / 重量不再藏在底稿里入册（上架审查 gap-2#2）；不带正负的卡不抄旧号
      const signed = signedLoadOf({ name, variantId: vid });
      const ghosts = srcSets.length ? toGhostSets(srcSets, stamp, getActiveMetrics(name), signed) : null;
      const rawGhosts = ghosts && last?.borrowed ? ghosts.map(st => ({ ...st, checkWeight: true })) : ghosts;
      // 「杠铃片」：底稿按今天的馆和单位就近取整，记下上一次的原值当参考（递减档一起）
      // 带上来源那场的馆：同馆同片的原样抄（useLoadRounder.keepOf）
      const draftEx = { id: '', name, category, sets: rawGhosts, ...(vid ? { variantId: vid } : {}), ...(last?.workout.gym ? { prefillGym: last.workout.gym } : {}) } as Exercise;
      const ghostSets = rawGhosts ? roundPrefill(rawGhosts, draftEx, rounderFor(draftEx, gym, gyms), gym) : null;
      return {
        id: `exercise_${stamp}`,
        name,
        category: category || 'STRENGTH',
        // 做法沿用上次：底稿就是从那次抄的，两者必须是同一种做法
        ...(vid ? { variantId: vid, ...(vname ? { variantName: vname } : {}) } : {}),
        sets:
          ghostSets && ghostSets.length > 0
            ? ghostSets
            : // 没练过的新动作：第一行空着、从待做开始（第 4 条），点组号才算做完
              [{ id: `${stamp}_0`, weight: 0, reps: 0, ghost: true }],
        ...(ghostSets && ghostSets.length > 0 && last?.workout.date ? { prefillFrom: last.workout.date, prefillIds: srcCards.map(e => e.id) } : {}),
        // §12.11：记下底稿来源那一场的场地，**无条件记**。
        ...(ghostSets && ghostSets.length > 0 && last?.workout.gym ? { prefillGym: last.workout.gym } : {}),
        exerciseTime,
      } as Exercise;
    },
    [variantIdOf, variantsOf, rounderFor, signedLoadOf],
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
        const live = !!vid && !goneVariant(ex);
        const std = vid && !live ? findLast(ex.name, '', undefined, preferGymFor(ex.name, undefined, gym), undefined, !!ex.warm) : null;
        const signed = signedLoadOf(live ? { name, variantId: vid } : name);
        const copied = toGhostSets(signedSetsOf(ex), `${stamp}_${i}`, getActiveMetrics(ex.name), signed);
        const from = std ? std.workout : src;
        // 标准的上一次有几张卡：来源里只有这一张要改抄就全抄，有几张就一一对应（sourceCards）
        const slot = planSlot(src.exercises, i, resolveName, e => (goneVariant(e) ? 'gone' : ''));
        const cards = std ? sourceCards(std, slot.index, slot.count) : [ex];
        return {
          id: `exercise_${stamp}_${i}`,
          name,
          category: ex.category,
          ...(ex.bodyPart ? { bodyPart: ex.bodyPart } : {}),
          tags: ex.tags ?? [],
          sets: std
            ? toGhostSets(cards.flatMap(e => signedSetsOf(e) ?? []), `${stamp}_${i}`, getActiveMetrics(ex.name), signed)
            : vid && !live
              ? copied.map(st => ({ ...st, checkWeight: true }))
              : copied,
          ...(live ? { variantId: vid, variantName: ex.variantName || variantsOf(ex.name).find(v => v.id === vid)?.name } : {}),
          exerciseTime: new Date().toISOString(),
          ...(from.date ? { prefillFrom: from.date, prefillIds: cards.map(e => e.id) } : {}),
          // 来源那一场的馆：和今天不是一个馆时眉批写明（「换馆重量」A）
          ...(from.date && from.gym ? { prefillGym: from.gym } : {}),
          ...(ex.altGroup ? { altGroup: regroup(ex.altGroup) } : {}),
          ...(ex.altGroup && ex.altName ? { altName: ex.altName } : {}),
          ...(ex.warm ? { warm: true } : {}),
        };
      })
      .map(e => ({ ...e, sets: roundPrefill(e.sets, e as Exercise, rounderFor(e as Exercise, gym, gyms), gym) }))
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
            n => findLast(n, null, undefined, preferGymFor(n, undefined, g)),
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
        const src = pickSource(pe.name, pick.variantId, undefined, preferGymFor(pe.name, pick.variantId || undefined, g), undefined, pe.warm);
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
    [buildExercise, exerciseMetricConfigs, exerciseOverrides, findExerciseDef, findLast, getActiveMetrics, pickSource, preferGymFor, resolveName, rounderFor, cardUnit, seedMetricsIfUnset, variantIdOf, variantsOf, workouts],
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
      if (!editingWorkoutId) benchStashRef.current = workoutCtx.getLiveWorkbench();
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
    [currentWorkout, editingWorkoutId, enterEditing, isCn, planCards, toast, workoutCtx],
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
  const savePlan = useCallback(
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
  savePlanRef.current = savePlan;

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

  const comboFullMsg = isCn ? `一个动作组合最多 ${COMBO_MAX} 个动作` : `A combo holds up to ${COMBO_MAX} exercises`;

  const addExerciseToWorkout = useCallback(
    (ex: PickedExercise, opts: AddExerciseOpts = {}) => {
      // 旧训练和补录的场：动作时间落在那一场的时刻上，不是现在
      const before = historyCutoff(currentWorkout, mode);
      const exerciseTime = before ?? new Date().toISOString();

      const exerciseName = ex.name[lang];
      const resolvedTarget = resolveName(exerciseName);
      // 点的是某个做法：按名字 + 做法认（左右分记的「右」能加进有「左」的组，审查 gap-4#2）；点母行照旧按名字
      const already = (currentWorkout.exercises ?? []).filter(
        e => resolveName(e.name) === resolvedTarget && (opts.variantId === undefined || (variantIdOf(e) ?? '') === opts.variantId),
      );

      // 加进动作组合：已经在组里 → 不重复加；本场已有单独卡片 → 并进来；否则新加一张进组
      if (opts.altGroup) {
        const gid = opts.altGroup;
        const inGroup = already.find(e => e.altGroup === gid);
        if (inGroup) {
          const label = opts.variantId === undefined ? resolvedTarget : liftKey(inGroup);
          toast(isCn ? `「${label}」已经在这个组合里了` : `"${label}" is already in the combo`, 'info');
          return inGroup.id;
        }
        // 界面上满员的组合「添加动作」已经置灰，这里兜的是弹层开着时组合被别的路径加满
        if (comboFull(currentWorkout.exercises ?? [], gid)) {
          toast(comboFullMsg, 'info');
          return '';
        }
        // 只并同一个区的：整组的区跟第一个成员，热身卡排在最前，把它并进正式组会让整组（连做完的组）变成热身
        const groupWarm = (currentWorkout.exercises ?? []).some(e => e.altGroup === gid && e.warm);
        const single = already.find(e => !e.altGroup && !!e.warm === groupWarm);
        if (single) {
          setCurrentWorkout((p: WorkoutSession) => {
            const list = p.exercises ?? [];
            const members = list.filter(e => e.altGroup === gid).map(e => e.id);
            const joined = groupExercises(list, [...members, single.id], mode === 'edit');
            return { ...p, exercises: mode === 'edit' ? doneInGroups(joined) : joined };
          });
          return single.id;
        }
      }

      /**
       * 底稿预填（§12.6）：上次的每一组以 ghost 行躺进来 —— 点组号照抄、改哪格记哪格，没描实的结束时整行丢弃。
       * 指定了做法就找这个做法上次的那几组；它还没练过就借这个动作最近一次的，标「确认一下重量」（cardSourceFor）。
       */
      // 跳过今天这一场自己：工作台上的这场也存在 workouts 里，不能把今天刚做的抄成今天的底稿
      // 同一个馆的上一次优先（器械的数各馆不通用）；本馆没练过才抄别的馆的，眉批写明在哪个馆
      // 给旧训练补加动作、补录的场：只抄那一场之前练的（之后的数那天还没有）
      // 整组加进来只有一条路：选动作列表「组合」栏点的那一行（altFrom）。往现成的组里加、热身卡不带
      const altHit = opts.altGroup || opts.warm ? null : opts.altFrom ?? null;
      // 组合行没指定做法、组里又是左 ⇄ 右这种同名成员：做法跟组里的成员，不按上一次的（altSelfVariant）
      const pickVid = opts.variantId ?? (altHit ? altSelfVariant(altHit, resolvedTarget, resolveName, variantIdOf) : undefined);
      const src = pickSource(
        exerciseName,
        pickVid,
        currentWorkout.id || undefined,
        preferGymFor(exerciseName, pickVid, currentWorkout.gym),
        before,
        opts.warm,
      );
      /**
       * 第一次加进来（没配置过记录项、哪个做法都没记过）：有氧按首选项「有氧默认记录」，平板支撑这类计时动作和自由类记时长（initialMetricsOf）。
       * 记过的不动 —— 划船机被当器械记成 65×12 的那种必须保持重量 × 次数（审查 cardio-default-metrics）。
       * 记没记过看全部训练，不像底稿那样跳过这一场、只看 before 之前（seedMetricsOf）。
       * 记过之后的几个口子各自落定：改类型（saveExerciseAttrs）、改有氧默认（pinCardioMetrics）、导入（mergeImportSeeds）。
       */
      const initial = seedMetricsOf(ex, exerciseName, [...workouts, currentWorkout], resolveName, exerciseMetricConfigs, appPrefsNow().cardioMetrics);
      if (initial) seedMetricsIfUnset(exerciseName, initial);
      const built = buildExercise(
        src.name,
        ex.category || 'STRENGTH',
        src.last,
        exerciseTime,
        src.variantId ? { id: src.variantId } : undefined,
        currentWorkout.gym,
      );
      const newEx: Exercise = opts.warm ? { ...built, warm: true } : built;

      /**
       * 上次是在动作组合里练的：同组的其他动作一起带进来（本场已有的并进来），按轮换排（用户定：底稿按干净的轮换重排）。
       */
      const joinIds: string[] = [];
      let gid: string | undefined = opts.altGroup ?? undefined;
      // 成员顺序照清单里那一条（轮换的先后）：新卡占它在组里的位置。同名成员（左右分记）按做法认，各抄各自最近的数（审查 C103）
      const slots = altHit ? altPartners(altHit, newEx, resolveName, liftKey) : [];
      const ordered: Exercise[] = [];
      /** 组里各成员的卡 id，按清单里的先后（新建的和并进来的都在） */
      const order: string[] = [];
      if (slots.length > 1) {
        gid = newGroupId();
        for (const { member: m, self, byVariant } of slots) {
          if (self) {
            ordered.push(newEx);
            order.push(newEx.id);
            continue;
          }
          const mName = resolveName(m.name);
          const vid = byVariant ? (variantIdOf(m) ?? '') : null;
          // 本场已有的单卡并进这个组。热身卡不算：并进来整组会跟着它进热身区，正式的那张也建不出来；
          // 已经在别的组里的也不算：再点一次组合行是再加一整组（点几下加几张），不是只多出一张「自己」
          const inSession = (currentWorkout.exercises ?? []).find(
            e => !e.warm && !e.altGroup && resolveName(e.name) === mName && (vid === null || (variantIdOf(e) ?? '') === vid),
          );
          if (inSession) {
            joinIds.push(inSession.id);
            order.push(inSession.id);
            continue;
          }
          // 搭档的底稿抄它自己最近一次的数；没练过（清单里手动搭的）就是一行空的待做。清单成员不带类型，按动作库的来
          const mSrc = pickSource(m.name, vid ?? undefined, currentWorkout.id || undefined, preferGymFor(mName, vid || undefined, currentWorkout.gym), before);
          const p = buildExercise(mSrc.name, findExerciseDef(mName)?.category || 'STRENGTH', mSrc.last, exerciseTime, mSrc.variantId ? { id: mSrc.variantId } : undefined, currentWorkout.gym);
          ordered.push(p);
          order.push(p.id);
        }
      }
      // 连带进来的整组带上清单里那一条的名字；往现成的组里加的由 normalizeGroups 补
      const altName = ordered.length ? altHit?.ex.altName : undefined;
      // 编辑一个动作组合时整张工作台就是这个组合：连带进来的成员照样加，不另成组
      const inCombo = mode === 'combo';
      const fresh = (ordered.length ? ordered : [newEx]).map(e => (gid && !inCombo ? { ...e, altGroup: gid, ...(altName ? { altName } : {}) } : e));
      // 模板工作台的成员不带 altGroup（整台非热身的卡就是这个组合），上限在这里数
      if (inCombo && !opts.warm && (currentWorkout.exercises ?? []).filter(e => !e.warm).length + fresh.length > COMBO_MAX) {
        toast(comboFullMsg, 'info');
        return '';
      }

      opts.onCreated?.(fresh.map(e => e.id));
      setCurrentWorkout((p: WorkoutSession) => {
        // 首次添加动作：如果没有 id，说明是全新的训练，先分配 id
        const needsId = !p.id;
        const workoutId = needsId ? Date.now().toString() : p.id;
        const base = needsId
          ? { ...p, id: workoutId, startTime: p.startTime || new Date().toISOString() }
          : p;
        // 追加到末尾（训练内按添加顺序排列；配合弹层关闭后的定位高亮）；本场已有的搭档并进来时整组落在它那里
        const placed = placeNewGroup(base.exercises || [], fresh, inCombo ? [] : joinIds, order, mode === 'edit');
        return { ...base, exercises: mode === 'edit' ? doneInGroups(placed) : placed };
      });

      // 添加动作后立即触发 persist
      return newEx.id;
    },
    [buildExercise, comboFullMsg, currentWorkout.date, currentWorkout.exercises, currentWorkout.gym, currentWorkout.id, mode, exerciseMetricConfigs, findExerciseDef, isCn, lang, liftKey, pickSource, preferGymFor, resolveName, seedMetricsIfUnset, setCurrentWorkout, toast, variantIdOf, workouts],
  );

  /**
   * 拖动排序落定（§12.7）。换了区、还全是没动过的底稿的卡，底稿换成那个区上一次的；那个区没练过就是一行空的待做
   *（正式组的重量不借给热身，反过来也一样）。有做完 / 改过的组的卡原样带过去。
   */
  const moveCard = useCallback(
    (from: number, to: number, byRow: boolean) => {
      // 往满员的组合里拖：moveRow 原样返回，这里说一句为什么没动
      if (byRow && rowDropFull(currentWorkout.exercises ?? [], from, to)) {
        toast(comboFullMsg, 'info');
        return;
      }
      // 模板工作台里热身卡拖进正式区：整台非热身的卡就是这个组合，同样不超过上限
      if (mode === 'combo' && templateDropFull(currentWorkout.exercises ?? [], from, to, byRow)) {
        toast(comboFullMsg, 'info');
        return;
      }
      setCurrentWorkout((p: WorkoutSession) => {
        const list = p.exercises ?? [];
        const was = new Map(list.map(e => [e.id, !!e.warm]));
        const before = historyCutoff(p, mode);
        const exercises = (byRow ? moveRow(list, from, to, mode === 'edit') : moveCardIn(list, from, to)).map(e => {
          if (was.get(e.id) === !!e.warm || !isPristineDraftCard(e.sets)) return e;
          const vid = variantIdOf(e);
          const hit = findLast(e.name, vid ?? '', p.id, preferGymFor(e.name, vid, p.gym), before, !!e.warm);
          const fresh = buildExercise(e.name, e.category, hit, e.exerciseTime ?? p.date, vid ? { id: vid } : undefined, p.gym);
          const { prefillFrom: _pf, prefillGym: _pg, prefillIds: _pi, ...rest } = e;
          return {
            ...rest,
            sets: fresh.sets,
            ...(fresh.prefillFrom ? { prefillFrom: fresh.prefillFrom } : {}),
            ...(fresh.prefillGym ? { prefillGym: fresh.prefillGym } : {}),
            ...(fresh.prefillIds ? { prefillIds: fresh.prefillIds } : {}),
          };
        });
        // 换区重铺出来的又是待做行，所以放在最后
        return { ...p, exercises: mode === 'edit' ? doneInGroups(exercises) : exercises };
      });
    },
    [buildExercise, comboFullMsg, currentWorkout.exercises, mode, findLast, preferGymFor, setCurrentWorkout, toast, variantIdOf],
  );

  /**
   * 切换一张卡的做法（变体第一层）。variantId 为 undefined＝标准。
   * 这张卡还全是底稿（一组都没做完、也没改过）时，底稿换成这个做法上次的那几组；
   * 这个做法从没练过 → 借这个动作最近一次的那几组（不分做法），标「确认一下重量」。
   * 已经有做完 / 改过的组：只换标签，不动组。
   */
  const switchVariantOn = useCallback(
    (p: WorkoutSession, exerciseId: string, variantId: string | undefined, name: string | undefined, at: BenchMode): WorkoutSession => {
      const exs = p.exercises ?? [];
      const idx = exs.findIndex(e => e.id === exerciseId);
      if (idx < 0) return p;
      const ex = exs[idx];
      // 卡名是并入别名：名字一并换成目标现名，不然选「标准」也会被别名认回并入的做法（审查 gap-2#1①）
      const cardName = switchedCardIdentity(ex, variantId, mergeAliasOf, resolveName).name;
      if ((variantIdOf(ex) || undefined) === (variantId || undefined)) {
        if (cardName === ex.name) return p;
        const copy = [...exs];
        copy[idx] = { ...ex, name: cardName, ...(variantId ? { variantId } : {}) };
        return { ...p, exercises: copy };
      }
      const variantName = variantId
        ? name || variantsOf(ex.name).find(v => v.id === variantId)?.name
        : undefined;
      /**
       * 2026-10-18（馆档案）：做完的、改过的组不动；没动过的底稿按新做法上一次的组重填（做法可能换了器材：
       * 杠铃 → 哑铃，原来的数没法用）。新做法没练过：全是底稿 → 借这个动作最近一次的那几组、标「确认一下重量」
       * （2026-12-07 用户定，一律借；哪种做法都没练过才是一行空的待做）；
       * 已经有做完 / 改过的 → 剩下的底稿留着，按新做法的器材取整。
       * 卡上有做完 / 改过的行时组数不变（上架审查 C43：原来把新做法上次多出来的组接在后面，结束时作为有数的底稿入册；
       * 新做法比卡短也不删行）。「改过」含速度 / 自定义项、手加过 / 删过组、计划目标（setValues.setIsDraft）。
       */
      const kept = ex.sets.filter(st => !setIsDraft(st));
      const nextEx = { ...ex, name: cardName, ...(variantId ? { variantId } : { variantId: undefined }) } as Exercise;
      const r = rounderFor(nextEx, p.gym);
      let sets = ex.sets;
      let prefillFrom: string | undefined = ex.prefillFrom;
      let prefillGym: string | undefined = ex.prefillGym;
      let prefillIds: string[] | undefined = ex.prefillIds;
      const lastOf = (vid: string | null) =>
        findLast(ex.name, vid, p.id, preferGymFor(ex.name, variantId, p.gym), historyCutoff(p, at), !!ex.warm);
      const own = lastOf(variantId ?? '');
      // 新做法没练过、卡上全是底稿：借这个动作最近一次的（不分做法），标「确认一下重量」
      const lent = !own && !kept.length;
      const hit = own ?? (lent ? lastOf(null) : null);
      const stamp = Date.now();
      if (hit) {
        // 做完 / 改过的组留在原来的位置（审查 A6：原来全挪到最前面），其余位置换成新做法上一次同位置的那组（refillDraft）
        // 新做法上一场这个项目的全部卡合起来（同 buildExercise）
        // 借来的先标 checkWeight 再取整：roundPrefill 对它一律就近取整、不留「上次」参考
        const ghosts = toGhostSets(hit.exs.flatMap(e => signedSetsOf(e) ?? []), `${stamp}`, getActiveMetrics(ex.name), usesSignedLoad(nextEx, signedLoadOf(nextEx)));
        const fill = roundPrefill(lent ? ghosts.map(st => ({ ...st, checkWeight: true })) : ghosts, { ...nextEx, prefillGym: hit.workout.gym }, r, p.gym);
        // 新做法比卡短时多出来的底稿行照留，按新器材取整（refillDraft 不删短）
        const old = new Set(ex.sets);
        sets = refillDraft(ex.sets, fill).map(st => (r && old.has(st) && setIsDraft(st) ? snapForNewVariant([st], nextEx, r)[0] : st));
        if (!sets.length) sets = [{ id: `${stamp}`, weight: 0, reps: 0, ghost: true }];
        prefillFrom = hit.workout.date;
        prefillGym = hit.workout.gym;
        prefillIds = hit.exs.map(e => e.id);
      } else if (!kept.length) {
        sets = [{ id: `${stamp}`, weight: 0, reps: 0, ghost: true }];
        prefillFrom = undefined;
        prefillGym = undefined;
        prefillIds = undefined;
      } else if (r) {
        sets = snapForNewVariant(ex.sets, nextEx, r);
      }
      const { variantId: _v, variantName: _n, prefillFrom: _pf, prefillGym: _pg, prefillIds: _pi, ...rest } = ex;
      const next: Exercise = {
        ...rest,
        name: cardName,
        ...(variantId ? { variantId, variantName } : {}),
        ...(prefillFrom ? { prefillFrom } : {}),
        ...(prefillFrom && prefillGym ? { prefillGym } : {}),
        ...(prefillFrom && prefillIds?.length ? { prefillIds } : {}),
        sets,
      };
      const copy = [...exs];
      copy[idx] = next;
      return { ...p, exercises: copy };
    },
    [findLast, mergeAliasOf, preferGymFor, resolveName, rounderFor, variantIdOf, variantsOf, signedLoadOf],
  );

  const switchExerciseVariant = useCallback(
    (exerciseId: string, variantId: string | undefined, name?: string) =>
      setCurrentWorkout(p => switchVariantOn(p, exerciseId, variantId, name, mode)),
    [mode, setCurrentWorkout, switchVariantOn],
  );

  /**
   * 动作库或卡片做法弹窗里删掉一个做法（审查 gap-2#4）：还没练完的卡当场回到标准，和卡片自己弹窗里点「标准」一样；
   * 放在一边的那场也一起改。编辑旧训练不动：那是记录，留着原来的做法（标签从删除记录里取名字），和别的历史一样。
   * 只看卡上写明的 variantId：靠并入别名认出的卡不用管 —— 删并入做法会先拆回，那些卡自己就回到了原来的动作。
   */
  const releaseVariant = (exerciseName: string, variantId: string) => {
    const target = resolveName(exerciseName);
    const release = (w: WorkoutSession, at: BenchMode) =>
      (w.exercises ?? [])
        .filter(ex => ex.variantId === variantId && resolveName(ex.name) === target)
        .reduce((p, ex) => switchVariantOn(p, ex.id, undefined, undefined, at), w);
    if (mode !== 'edit') setCurrentWorkout(w => release(w, mode));
    mapStashedBench(w => release(w, 'live'));
  };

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
    moveCard,
    deleteExercises,
  };
}