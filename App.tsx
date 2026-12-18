/**
 * App.tsx —— 顶层壳层
 *
 * 历史上这个文件曾承担了所有 UI 状态、模态框、副作用、数据迁移逻辑（3000+ 行）。
 * 现已被拆分到：
 *   - src/contexts/ExercisePrefsContext       动作偏好（标签 / 自定义动作 / 备注 / 维度 / 星标 / 覆盖）
 *   - src/hooks/useFitlogSync                 启动初始化 + 远端同步
 *   - src/hooks/useWorkoutMutations           训练增删改 + 计划训练联动
 *   - src/hooks/useWeightLog                  体重日志
 *   - src/hooks/useMeasurementLog             身体指标
 *   - src/hooks/useAvatarUpload               头像上传
 *   - src/hooks/useExportData                 数据导出
 *   - src/hooks/useResetAccount               一键重置账户
 *   - src/hooks/useFilteredExercises          动作库过滤 + 热力图
 *   - src/components/modals/*                 全部 Modal UI（14 个）
 *   - src/components/AppHeader                顶部导航
 *
 * 本文件只保留：Provider 装配、Tab 路由、跨 Tab 共享的 UI 胶水。
 */
import React, {
  Suspense,
  lazy,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';

import { Exercise, ExerciseDefinition, Language, type ScheduledWorkout, WorkoutSession } from './types';
import { defaultProfile, type GymProfile } from './src/utils/loadable';
import { prefillSourceLookup, type LastHit } from './src/utils/prefillSource';
import { translations } from './translations';
import { db } from './services/db';
import { isRemoteConfigured, readPrefsFromLocalStorage } from './services/fitlogRemote';
import { switchDataEnv } from './services/fitlogRemoteSync';
import { scheduleDebouncedFitlogPush } from './services/fitlogSyncScheduler';

import {
  BODY_PARTS,
  DEFAULT_EXERCISES,
  ExerciseCategory,
} from './src/constants/exercises';
import { attrsPatch, regionsPatch, type Resistance } from './src/utils/exerciseAttrs';
import { hasDoneSets, normalizeGroups } from './src/utils/workbench';
import { writeDuration } from './src/utils/setWrite';
import { resetWordOk } from './src/utils/resetWord';
import { usedGyms } from './src/utils/gyms';
import { nameClashText, normalizeName, warmPartsFor } from './src/utils/nameIndex';
import { sessionsBefore } from './src/utils/sessionDate';
import { mergeOverride } from './src/utils/exerciseOverride';
import { usesSignedLoad } from './src/utils/load';
import { metricDirOf } from './src/utils/exerciseConfig';
import { prSetsOf } from './src/utils/prRecords';
import type { PRPool } from './src/components/ExerciseCard';

import TabNavigation from './src/components/TabNavigation';
import { bodyPartTagFor } from './src/components/BodyPartPicker';
import { NewWorkoutTab } from './src/components/NewWorkoutTab';
import { DateTimePicker } from './src/components/DateTimePicker';
import type { NewExercisePreset } from './src/components/ExercisePickerSheet';
import { SaveComboPanel } from './src/components/SaveComboPanel';
import { UnsavedCombosPanel } from './src/components/UnsavedCombosPanel';
import { knownGym, planBenchId, planDraftKeyOf, planScheduleIdOf, type ComboDraft, type PlanEntry } from './src/utils/planBench';
import { readPlanDraft } from './src/utils/planDrafts';
import type { PlanKind } from './src/components/modals/GymPickerModal';
import { Panel, panelBtn } from './src/components/ComboFrame';
import { AppHeader } from './src/components/AppHeader';
import { ErrorBoundary } from './src/components/ErrorBoundary';
import { undoLabelOf, useUndoGestures } from './src/hooks/useUndoGestures';
import { installTapLog } from './src/utils/tap';
import { isDevMode, isEnvLocked, isSolo } from './services/appEnv';
import { useGlobalUndoHost } from './src/hooks/useGlobalUndo';
import { undoJournal } from './services/undoJournal';
import {
  AddCustomExerciseModal,
  DurationPickerModal,
  GymPickerModal,
  MeasurementModal,
  MetricSettingsModal,
  NoteModal,
  ResetAccountModal,
  WeightInputModal,
} from './src/components/modals';
import { LegacySignAsk } from './src/components/modals/LegacySignAsk';
import type { NoteModalData } from './src/components/modals/NoteModal';
import { appPrefsNow, gymDropPatch, gymSavePatch, keyedPatch, removeMetricDefsPatch, rigPickPatch } from './services/appPrefs';
import { fallbackMetricsOf, initialMetricsOf, unusedCustomMetrics } from './src/utils/metricDefaults';
import { markGymRename, renameGymRows, unmarkGymRename } from './services/gymRename';
import type { NewExerciseRig } from './src/components/modals/AddCustomExerciseModal';

import {
  AvatarProvider,
  ExercisePrefsProvider,
  GoalsProvider,
  ScheduleProvider,
  UiOverlayProvider,
  UserSettingsProvider,
  WorkoutProvider,
  useAvatar,
  useExercisePrefs,
  useScheduleContext,
  useUiOverlay,
  useUserSettingsContext,
  useWorkoutContext,
} from './src/contexts';
import { pruneDraftToMetrics } from './src/utils/setValues';

import { useKeyboardScroll } from './src/hooks/useKeyboardScroll';
import { useTheme } from './src/hooks/useTheme';
import { useExerciseStats } from './src/hooks/useFilteredExercises';
import { useFitlogSync } from './src/hooks/useFitlogSync';
import { useAltComboCollector } from './src/hooks/useAltComboCollector';
import { useWorkoutMutations, type ActiveTab } from './src/hooks/useWorkoutMutations';
import { useWeightLog } from './src/hooks/useWeightLog';
import { useMeasurementLog } from './src/hooks/useMeasurementLog';
import { BodyDetailSheet, type BodyDetailKey } from './src/components/body/BodyDetailSheet';
import { BodyLogModal } from './src/components/body/BodyLogModal';
import { useAvatarUpload } from './src/hooks/useAvatarUpload';
import { useExportData } from './src/hooks/useExportData';
import { useImportData } from './src/hooks/useImportData';
import FirstRunNotice from './src/components/FirstRunNotice';
import { DataSafetyHost } from './src/components/data/DataSafetyHost';
import { useResetAccount } from './src/hooks/useResetAccount';
import { useGymSwitch } from './src/hooks/useGymSwitch';
import { useGymScopedPR } from './src/hooks/useLoadKind';
import { storage } from './services/appStorage';
import { WorkoutColophon } from './src/components/WorkoutColophon';
import { createPortal } from 'react-dom';
import { Capacitor, type PluginListenerHandle } from '@capacitor/core';
import { App as CapApp } from '@capacitor/app';
import { handleHardwareBack } from './src/hooks/useBackClose';
import { plural } from './src/utils/format';
import { wantTimelineDay } from './src/utils/timelineFocus';

const NO_ADDED_COUNTS: Record<string, number> = Object.create(null);
const LibrarySheet = lazy(() =>
  import('./src/components/ExercisePickerSheet').then(m => ({ default: m.ExercisePickerSheet })),
);

// 懒加载 Tab 组件
const Dashboard = lazy(() => import('./src/components/Dashboard'));
const ProfileTab = lazy(() => import('./src/components/ProfileTab'));
const PlanTab = lazy(() => import('./src/components/PlanTab'));

const TabSuspenseFallback: React.FC = () => (
  <div className="flex items-center justify-center min-h-[60vh]">
    <div className="animate-spin w-8 h-8 border-4 border-accent border-t-transparent rounded-full" />
  </div>
);

const AppWithAuth: React.FC = () => {
  const lang = useUserSettingsContext().lang;
  return (
    <UiOverlayProvider lang={lang}>
      <ExercisePrefsProvider>
        {/* 只在 solo 发行版渲染；自用版里这个组件直接返回 null */}
        <FirstRunNotice />
        {/* 自动备份、重装恢复、CSV 导入的弹窗与后台时机 */}
        <DataSafetyHost />
        <AppWithAuthShell />
      </ExercisePrefsProvider>
    </UiOverlayProvider>
  );
};

const AppWithAuthShell: React.FC = () => {
  const { toast, confirm } = useUiOverlay();

  const { avatarUrl, setAvatarUrl } = useAvatar();
  const workoutCtx = useWorkoutContext();
  const scheduleCtx = useScheduleContext();
  const settingsCtx = useUserSettingsContext();
  const prefs = useExercisePrefs();

  const lang = settingsCtx.lang;
  const isCn = lang === Language.CN;
  const unit = settingsCtx.unit;

  const workouts = workoutCtx.workouts;
  const currentWorkout = workoutCtx.currentWorkout;
  const setCurrentWorkout = workoutCtx.setCurrentWorkout;

  // ============== 一级 UI 状态：Tab 切换 ==============
  const [activeTab, _setActiveTab] = useState<ActiveTab>('dashboard');
  const [previousTab, setPreviousTab] = useState<ActiveTab>('dashboard');
  /**
   * 各页离开时滚到多深。四个页共用 window 的滚动条、换页就整页重挂：不记的话，回首页沿用的是训练页滚到的深度
   * （练到第六个动作退出来，落在时间线二三十场之前）。键是 scrollKeyRef：训练页只认进行中的那一场。
   */
  const tabScrollRef = useRef<Record<string, number>>({});
  const scrollKeyRef = useRef<string | null>('dashboard');
  const setActiveTab = useCallback((tab: ActiveTab) => {
    // 这时屏幕上还是要离开的那一页
    if (scrollKeyRef.current) tabScrollRef.current[scrollKeyRef.current] = window.scrollY;
    _setActiveTab(prev => {
      if (prev !== 'new' && tab === 'new') {
        setPreviousTab(prev);
      }
      return tab;
    });
  }, []);
  useKeyboardScroll(activeTab === 'new');

  // ============== 全局撤销 / 重做（services/undoJournal.ts） ==============
  useUndoGestures();
  // 点按记录：按下了却没触发的那几下留个底（首选项「点按记录」）。自用版查丢点击的诊断，单机版不装（solo-isolation#6）
  useEffect(() => (isSolo() ? undefined : installTapLog(undoLabelOf)), []);
  useGlobalUndoHost({
    activeTab,
    goTo: tab => setActiveTab(tab),
    toast,
    isCn,
    restoreInProgress: workoutCtx.restoreInProgress,
  });
  /** 写回期间挡住触摸：收尾时状态源整份 set 回去，这段时间里的改动会被盖掉、也不进日志（上架审查 C19）。
   *  撤销按钮在顶栏和训练页各一份，挡板只在这里渲染一处；写回卡住时 undoJournal 的超时会把 busy 撤掉 */
  const undoBusy = useSyncExternalStore(undoJournal.subscribe, undoJournal.getState).busy;

  /**
   * 新建动作弹窗建好的动作交给谁：null＝加进当前训练；计划编辑器的选动作弹层打开它时放自己的回调（加进计划）；
   * 'library'＝从「动作库与标签」建的，只进动作库（审查 Cm2：原来传空回调，弹窗副标题说成「加入计划」）。
   */
  const createdExerciseTargetRef = useRef<'library' | null>(null);

  // ============== 训练页「添加动作」弹层 ==============
  /** 首选项「动作库与标签 ›」打开的那一个：只管动作库，一打开就是整理态 */
  const [librarySheetOpen, setLibrarySheetOpen] = useState(false);
  /** 第一次打开才挂（懒加载），之后留着，关的时候才有退场动画 */
  const [libraryMounted, setLibraryMounted] = useState(false);
  useEffect(() => {
    if (librarySheetOpen) setLibraryMounted(true);
  }, [librarySheetOpen]);
  const [pickerSheetOpen, setPickerSheetOpen] = useState(false);
  /** 这次打开弹层要停在的部位栏（选了部位印才有；其余入口一律 null = 沿用筛选记忆） */
  const [pickerFocusPart, setPickerFocusPart] = useState<string | null>(null);
  /** 这次弹层是从动作组合「添加动作」打开的：选的动作加进这个组 */
  const [pickerTargetGroup, setPickerTargetGroup] = useState<string | null>(null);
  /** FAB 印谱开练时先存在这里，等进页后 pendingScrollToPicker 那一拍打开弹层时再交出去 */
  const pendingFocusPartRef = useRef<string | null>(null);
  // 这一场开练时选的部位：给「添加动作」当默认栏。放 ref：打开弹层的回调是稳定的（[] 依赖），直接读会拿到旧闭包
  const sessionFocusPartRef = useRef<string | null>(null);
  sessionFocusPartRef.current = currentWorkout.focusPart ?? null;
  /** §12.4：经由 FAB 印谱选了「制」的训练 id —— 进页不再问部位、聚焦标题 */
  const [partPrechosenId, setPartPrechosenId] = useState<string | null>(null);
  const [sheetSessionAdded, setSheetSessionAdded] = useState(0);
  const [flashExerciseId, setFlashExerciseId] = useState<string | null>(null);
  const lastAddedExerciseIdRef = useRef<string | null>(null);


  const [showAddExerciseModal, setShowAddExerciseModal] = useState(false);
  const [newExerciseName, setNewExerciseName] = useState('');
  /** 新动作的器材与阻力（resistance 不写 = 跟器材默认） */
  const [newExerciseEquip, setNewExerciseEquip] = useState<{ equipment: string; resistance?: Resistance; attachment?: string }>({ equipment: '' });
  const [newExerciseRig, setNewExerciseRig] = useState<NewExerciseRig | null>(null);
  /** 新动作的细分（第 3 条）；'' = 未细分 */
  const [newExerciseRegions, setNewExerciseRegions] = useState<string[]>([]);
  const [newExerciseBodyPart, setNewExerciseBodyPart] = useState<string>('');
  /** 从添加动作的「热身」栏点的新建：建出来挂上热身用途 */
  const [newExerciseWarm, setNewExerciseWarm] = useState(false);
  const [newExerciseCategory, setNewExerciseCategory] =
    useState<ExerciseCategory>('STRENGTH');
  /** 新动作记录哪些数：null＝没动过，跟这个类型的默认走（力量：重量 × 次数）；换类型时清回 null */
  const [newExerciseMetrics, setNewExerciseMetrics] = useState<string[] | null>(null);
  const newExerciseMetricsShown =
    newExerciseMetrics ??
    initialMetricsOf({ id: '', category: newExerciseCategory }, appPrefsNow().cardioMetrics) ??
    fallbackMetricsOf(newExerciseCategory, appPrefsNow().cardioMetrics);

  // ============== Dashboard PR 选择 / 图表偏好 ==============
  const [selectedPRProject, setSelectedPRProject] = useState<string | null>(null);
  const [chartMetricPreference, setChartMetricPreference] = useState<
    Record<string, string>
  >({});
  // ============== 动作维度 / 备注 弹窗 ==============
  const [showMetricModal, setShowMetricModal] = useState<{ name: string; exIdx?: number; focus?: 'gym' } | null>(null);
  /** 动作设置弹窗里「在 X 的这一台」的挂载点（卡片把这台器械的设置 portal 进去） */
  const [metricGymSlot, setMetricGymSlot] = useState<HTMLElement | null>(null);
  const [noteModalData, setNoteModalData] = useState<NoteModalData | null>(null);
  /** 「存为动作组合」的确认面板开着：要存的那一份的底（挑哪些动作、叫什么在面板里定） */
  const [comboDraft, setComboDraft] = useState<ComboDraft | null>(null);

  // ============== 单组时长 / 单条动作时间 弹窗 ==============
  const [showTimePicker, setShowTimePicker] = useState<{
    exIdx: number;
    setIdx: number;
  } | null>(null);
  const [showTimePickerModal, setShowTimePickerModal] = useState<{
    exerciseId?: string;
    currentTime?: string;
  } | null>(null);
  // ============== 编辑模式下训练日期选择 ==============
  const [showWorkoutDatePicker, setShowWorkoutDatePicker] = useState(false);
  /** §12.11 场地选择器。候选从历史训练现算（最近用过的排最前），不落 prefs。 */
  const [showGymPicker, setShowGymPicker] = useState(false);
  /** 首选项「馆」：只管档案的管理态。和 showGymPicker / gymStart 分开，关掉不会换馆也不会开练 */
  const [gymManageOpen, setGymManageOpen] = useState(false);
  /**
   * 历史训练上的馆名整批从 from 改成 to（改名、并入另一个馆共用）：一个事务写完才摘标记、报改了几场；
   * 失败标记留着，下次打开续完（services/gymRename）。done 是成功那句的开头。
   */
  const moveGymRows = (from: string, to: string, liveId: string | undefined, done: string) =>
    void renameGymRows(from, to, liveId).then(
      n => {
        unmarkGymRename({ from, to });
        toast(done + (n ? (isCn ? `，${n} 场训练一起改了` : ` — ${n} ${plural(n, 'workout')} updated`) : ''), 'success');
        scheduleDebouncedFitlogPush();
        return Promise.all([workoutCtx.refreshFromDb(), scheduleCtx.refreshFromDb()]);
      },
      err => {
        console.error('Move gym on workouts failed:', err);
        toast(done + (isCn ? '，历史训练下次打开时补改' : ", but past workouts weren't updated — will retry next launch"), 'error');
      },
    );
  const gymOptions = useMemo(() => usedGyms(workouts, workoutCtx.getLiveWorkbench()), [workouts, currentWorkout]);

  // ============== 业务 hooks ==============
  const { syncStatus, setSyncStatus, lastSyncedAt, pushState, performFullSync, loadLocalData, whenBooted } =
    useFitlogSync();
  useAltComboCollector();
  /** 导出 / 导入在忙：自己一个状态，不再借同步的（原来导出时首选项那一行会显示「同步中」，审查 B12） */
  const [dataBusy, setDataBusy] = useState<'idle' | 'syncing' | 'error'>('idle');

  const {
    saveStatus,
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
    handleCopyWorkoutToToday: prepareCopyToToday,
    handleDeleteExerciseRecord,
    handleStartScheduledSession: prepareScheduledSession,
    enterPlanEditing,
    replanAtGym,
    mapStashedBench,
    discardPlanEditing,
    comboDraftOf,
    saveAsTemplate,
    planMode,
    templateMode,
    startWorkoutGuarded,
    resumeWorkout,
    pendingScrollToPicker,
    setPendingScrollToPicker,
    addExerciseToWorkout,
    moveCard,
    switchExerciseVariant,
    resumedWorkoutIdsRef,
    activeScheduleIdRef,
  } = useWorkoutMutations({
    setActiveTab,
    getPreviousTab: () => previousTab,
    // 从纪录详情点进来的：详情留着（回来接着看），编辑页滚到那个动作（审查 B5）
    onEnterEditWorkout: focusId => {
      if (focusId) window.setTimeout(() => setFlashExerciseId(focusId), 150);
    },
    onPersist: () => workoutCtx.persistCurrentWorkout(),
    whenBooted,
  });

  /**
   * 开练先选馆（2026-10-21 用户定）：点开练先弹「这场在哪个馆练」，选了 / 新建了馆才真正开这一场，
   * 一个馆都没有就直接是「新的馆」表单。关掉＝这次不开练。
   * gymStart 是选好馆之后要跑的那一下；switchGym 在下面才拿到，经 ref 读（这里的闭包在点击时才执行）。
   * make 拿到选的馆：计划开练、复制为今天按这个馆铺底稿（FAB 新建的空场不用）。
   * expectedLiveId：复制 / 计划开练要顶掉的那场进行中训练（不问，收尾记进时间线）。工作台上有别的进行中训练（启动接回、撤销在点按之后才落定）
   * 就不开练、直接回到它（上架审查 C06）；弹层开着时也可能落定，换工作台之前再查一次。
   */
  const [gymStart, setGymStart] = useState<((gym: string | undefined, gyms?: Record<string, GymProfile>) => void) | null>(null);
  /** 这次选馆是给谁选的：弹层的标题、排第一的馆 */
  const [gymAsk, setGymAsk] = useState<{ ask?: PlanKind; pinned?: { gym: string; kind: PlanKind } }>({});
  /** 弹选馆，选了（或新建了一个）就接着做 run：开练、排计划、编辑动作组合共用 */
  const pickGymThen = useCallback(
    (run: (gym: string | undefined, gyms?: Record<string, GymProfile>) => void, ask: { ask?: PlanKind; pinned?: { gym: string; kind: PlanKind } } = {}) => {
      setGymAsk(ask);
      setGymStart(() => run);
    },
    [],
  );
  const switchGymRef = useRef<((w: WorkoutSession, gym: string | undefined, gyms?: Record<string, GymProfile>) => WorkoutSession) | null>(null);
  const startAtGym = useCallback(
    async (
      make: (gym: string | undefined, gyms?: Record<string, GymProfile>) => WorkoutSession,
      after?: (w: WorkoutSession) => void,
      expectedLiveId: string | null = null,
      pinned?: { gym: string; kind: PlanKind },
    ) => {
      await workoutCtx.whenHydrated();
      const backToLive = () => {
        const live = workoutCtx.getLiveWorkbench();
        if (!live || live.id === expectedLiveId) return false;
        setGymStart(null);
        setActiveTab('new');
        toast(isCn ? '进行中的训练已接回' : 'Your workout in progress is back', 'info');
        return true;
      };
      if (backToLive()) return;
      pickGymThen((gym, gyms) => {
        if (backToLive()) return;
        void startWorkoutGuarded(async () => {
          // 复制为今天 / 从计划开始会把工作台上正在练的那场换下来：先替它收尾，别留一场没人管的未结束训练（上架审查 C02）
          const ended = await workoutCtx.settleWorkbench();
          const base = make(gym, gyms);
          // 记上这个馆（空白开练的 make 不带馆）；底稿已经按这个馆铺好的，同一个馆不会重挑
          const w = gym && switchGymRef.current ? switchGymRef.current(base, gym, gyms) : base;
          workoutCtx.replaceWorkbench(w);
          setEditingWorkoutId(null);
          setActiveTab('new');
          after?.(w);
          if (ended !== null) toast(isCn ? `进行中的「${ended}」已结束，记进时间线` : `"${ended}" has been finished and saved to your timeline`, 'info');
        });
      }, { pinned });
    },
    [isCn, pickGymThen, startWorkoutGuarded, setEditingWorkoutId, setActiveTab, toast, workoutCtx],
  );

  /** 复制为今天 / 从计划开练：先检查、确认，再和 FAB 一样先选馆（审查 A12） */
  const handleCopyWorkoutToToday = useCallback(
    async (workoutId: string) => {
      const plan = await prepareCopyToToday(workoutId);
      if (!plan) return;
      await startAtGym(
        plan.make,
        () => toast(isCn ? '已按这场填好参考' : 'Filled in from that workout as reference', 'info'),
        plan.replaces,
      );
    },
    [isCn, prepareCopyToToday, startAtGym, toast],
  );
  const handleStartScheduledSession = useCallback(
    async (scheduleId: string) => {
      const plan = await prepareScheduledSession(scheduleId);
      if (!plan) return;
      // 计划关联同时记在 ref（旧口径）和这一场的 fromSchedule 上（make 里写的）
      const row = scheduleCtx.schedules.find(s => s.id === scheduleId) ?? scheduleCtx.templates.find(s => s.id === scheduleId);
      await startAtGym(
        plan.make,
        () => {
          // 从模板开练不关联计划（schedules 里没有模板）
          activeScheduleIdRef.current = scheduleCtx.schedules.some(s => s.id === scheduleId) ? scheduleId : null;
        },
        plan.replaces,
        row?.gym ? { gym: row.gym, kind: row.status === 'template' ? 'combo' : 'plan' } : undefined,
      );
    },
    [activeScheduleIdRef, prepareScheduledSession, scheduleCtx.schedules, scheduleCtx.templates, startAtGym],
  );

  /**
   * 排计划 / 编辑动作组合：先定下馆。记着的馆还在就直接进（没保存的草稿换过馆的接草稿的）；
   * 新建、旧的没记馆、记的馆删了：先选，已有的那一份选完就补记上。
   */
  const handleEditPlan = useCallback(
    async (schedule: ScheduledWorkout | null, date: string, entry: PlanEntry = {}) => {
      await workoutCtx.whenHydrated();
      const key = planDraftKeyOf(planBenchId(schedule, { template: entry.template, from: entry.from?.id }))!;
      const gyms = [...gymOptions, ...Object.keys(settingsCtx.appPrefs.gyms)];
      const draftGym = knownGym([readPlanDraft(key)?.gym], gyms);
      const gym = knownGym([schedule?.gym, draftGym], gyms);
      if (gym) {
        enterPlanEditing(schedule, date, entry, { gym, draftGym });
        return;
      }
      pickGymThen(
        (picked, fresh) => {
          if (!picked) return;
          if (schedule) void scheduleCtx.updateSchedule({ ...schedule, gym: picked, updatedAt: new Date().toISOString() });
          enterPlanEditing(schedule, date, entry, { gym: picked, gyms: fresh });
        },
        {
          ask: entry.template || schedule?.status === 'template' ? 'combo' : 'plan',
          pinned: entry.from?.gym ? { gym: entry.from.gym, kind: 'combo' } : undefined,
        },
      );
    },
    [enterPlanEditing, gymOptions, pickGymThen, scheduleCtx, settingsCtx.appPrefs.gyms, workoutCtx],
  );


  const {
    showWeightInput,
    weightInputValue,
    setWeightInputValue,
    weightInputDate,
    setWeightInputDate,
    editingWeightId,
    openNewWeight,
    closeWeightInput,
    handleLogWeight,
    handleDeleteEditingWeight,
    triggerEditWeight,
    convertWeightInput,
  } = useWeightLog();

  const {
    showMeasureModal,
    editingMeasurementId,
    measureForm,
    setMeasureForm,
    handleSaveMeasurement,
    handleDeleteMeasurement,
    triggerEditMeasurement,
    renameMetric,
    deleteMetric,
    openAddMeasurementEntry,
    closeMeasureModal,
  } = useMeasurementLog();
  /** 身体数据：开着哪一项的详情、一次记几项的弹层开没开（add＝展开「添加指标」） */
  const [bodyDetail, setBodyDetail] = useState<BodyDetailKey | null>(null);
  const [bodyLog, setBodyLog] = useState<false | 'log' | 'add'>(false);
  const closeBodyDetail = useCallback(() => setBodyDetail(null), []);

  const { fileInputRef, handleAvatarUpload, handleAvatarRemove } = useAvatarUpload();
  const handleExportData = useExportData(setDataBusy);
  const handleImportData = useImportData(setDataBusy);

  // ============== 数据环境切换（dev ⇄ prod，运行时，无需重启）==============
  // 本地存储已按环境分区（IndexedDB 分库 + localStorage 前缀），
  // 切换只是换一个命名空间；switchDataEnv 内部保证失败时回滚。
  const [devMode, setDevModeState] = useState(() => isDevMode());
  const envLocked = isEnvLocked();

  const handleToggleDevMode = useCallback(async () => {
    if (envLocked) return;
    const next = !devMode;
    setSyncStatus('syncing');
    try {
      await switchDataEnv(next ? 'dev' : 'prod');
      setDevModeState(next);

      const refreshedPrefs = readPrefsFromLocalStorage();
      prefs.applyPrefsFromSnapshot(refreshedPrefs);
      if (refreshedPrefs.lang) settingsCtx.setLang(refreshedPrefs.lang as Language);
      if (refreshedPrefs.unit) settingsCtx.setUnit(refreshedPrefs.unit);
      settingsCtx.reloadAppPrefs();
      setAvatarUrl(refreshedPrefs.avatarDataUrl || undefined);
      await loadLocalData();
      toast(
        isCn
          ? (next ? '已切换到开发环境（state-dev）' : '已切换到用户环境（state）')
          : (next ? 'Switched to dev env (state-dev)' : 'Switched to user env (state)'),
        'info',
      );
    } catch (e) {
      // switchDataEnv 已回滚到原环境，UI 状态保持不变即可
      console.error('[fitlog] 切换数据环境失败:', e);
      setDevModeState(isDevMode());
      await loadLocalData();
      toast(
        isCn
          ? '切换失败，已回到原环境'
          : 'Switch failed, rolled back to the previous environment',
        'error',
      );
    } finally {
      setSyncStatus('idle');
    }
  }, [devMode, envLocked, isCn, toast, loadLocalData, prefs, settingsCtx, setAvatarUrl, setSyncStatus]);

  const {
    showResetAccountModal,
    setShowResetAccountModal,
    resetConfirmText,
    setResetConfirmText,
    isResetting,
    handleResetAccount,
  } = useResetAccount({ setActiveTab, setEditingWorkoutId });

  const { heatmapData } = useExerciseStats();

  /**
   * 安卓返回键（审查 B11）：先关最上面那一层（useBackClose 登记的弹窗 / 弹层 / 确认框）；
   * 没有了：在训练页＝和页头「返回」同一下（进行中的训练原样留在工作台，排计划有改动先问留不留草稿）；
   * 在别的页＝回首页；已经在首页＝收到后台（不退出，进行中的训练不丢）。恢复 / 导入正在写数据时不理。
   */
  const backRef = useRef<() => void>(() => {});
  /** 返回键开的那一步叫什么（监听只登记一次，语言从这里取） */
  const backLabelRef = useRef('');
  backLabelRef.current = isCn ? '返回' : 'Back';
  backRef.current = () => {
    if (activeTab === 'new') {
      void handleNewWorkoutBack();
      return;
    }
    if (activeTab !== 'dashboard') {
      setActiveTab('dashboard');
      return;
    }
    void CapApp.minimizeApp();
  };
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    let sub: PluginListenerHandle | undefined;
    let gone = false;
    void CapApp.addListener('backButton', () => handleHardwareBack(backLabelRef.current, () => backRef.current())).then(h => {
      if (gone) void h.remove();
      else sub = h;
    });
    return () => {
      gone = true;
      void sub?.remove();
    };
  }, []);

  // ============== FAB 印谱开练：进入训练页后直接弹出添加动作弹层 ==============
  useEffect(() => {
    if (activeTab === 'new' && pendingScrollToPicker) {
      const timer = setTimeout(() => {
        // 打开就要复位动作组合目标和这次的添加数，同 handlePickerSheetOpenChange
        setPickerTargetGroup(null);
        setSheetSessionAdded(0);
        lastAddedExerciseIdRef.current = null;
        // FAB 印谱那条路留下部位；没留的 → 退回这一场开练时选的部位
        setPickerFocusPart(pendingFocusPartRef.current ?? sessionFocusPartRef.current);
        pendingFocusPartRef.current = null;
        setPickerSheetOpen(true);
        setPendingScrollToPicker(false);
      }, 120);
      return () => clearTimeout(timer);
    }
  }, [activeTab, pendingScrollToPicker, setPendingScrollToPicker]);

  // 离开训练页时还没用掉的「进页就弹添加动作」「滚到刚加的那张卡」作废：留着的话下次进训练页会自己弹层 / 自己滚走
  useEffect(() => {
    if (activeTab === 'new') return;
    if (pendingScrollToPicker) setPendingScrollToPicker(false);
    if (flashExerciseId) setFlashExerciseId(null);
  }, [activeTab, pendingScrollToPicker, flashExerciseId, setPendingScrollToPicker]);

  // ============== 工作台一变就落盘（编辑旧训练的草稿除外，persistCurrentWorkout 自己认） ==============
  useEffect(() => {
    if (currentWorkout.exercises && currentWorkout.exercises.length > 0) {
      workoutCtx.persistCurrentWorkout();
    }
  }, [currentWorkout, workoutCtx]);

  // ============== 监听远端推送失败：通知用户 ==============
  useEffect(() => {
    const handler = (e: Event) => {
      const detail = (e as CustomEvent).detail;
      const message = typeof detail === 'string' ? detail : (detail?.message ?? '');
      const kind = typeof detail === 'string' ? 'unreachable' : detail?.kind;

      // 403 / 409 是配置问题（key 用错端点 / 环境标记写反），不是网络抖动，
      // 提示要直接指向该改的地方，而不是笼统的"同步失败"。
      if (kind === 'forbidden-endpoint') {
        toast(String(translations.remoteForbiddenEndpoint[lang]), 'error');
        return;
      }
      if (kind === 'env-mismatch') {
        toast(String(translations.remoteEnvMismatch[lang]), 'error');
        return;
      }
      if (kind === 'env-guard') {
        toast(String(translations.remoteEnvGuard[lang]), 'error');
        return;
      }
      // message 是服务端／网络的原始诊断（英文或 HTTP 文本、整串 URL）：只进控制台，不贴给人看（审查 C）
      if (message) console.warn('[fitlog] push failed:', message);
      toast(
        isCn
          ? '同步失败，改动已存在本机，联网后自动补推'
          : 'Sync failed — changes are saved on this device and will sync once online',
        'error',
      );
    };
    window.addEventListener('fitlog:push-failed', handler);
    return () => window.removeEventListener('fitlog:push-failed', handler);
  }, [isCn, lang, toast]);

  // 本机存储写满（appStorage.setItem 失败）：设置改动会在重启后丢，要让人知道
  useEffect(() => {
    const handler = () =>
      toast(
        isCn ? '本机存储已满，刚才的设置改动可能没存住' : 'Device storage is full — recent setting changes may not be saved',
        'error',
      );
    window.addEventListener('fitlog:storage-write-failed', handler);
    return () => window.removeEventListener('fitlog:storage-write-failed', handler);
  }, [isCn, toast]);

  // 本机库（IndexedDB）写不进去：db.ts 重试过一次仍失败才发，连败只发一次。这里只弹一次提示；
  // 失败期间常驻的是顶栏和训练页头部的红签（LocalDataAlert，上架审查 C13：原来是让同步图标变红，单机版没有那颗按钮）
  useEffect(() => {
    const failed = () => toast(isCn ? '刚才的记录没存进本机' : "Your last change wasn't saved on this device", 'error');
    window.addEventListener('fitlog:db-write-failed', failed);
    return () => window.removeEventListener('fitlog:db-write-failed', failed);
  }, [isCn, toast]);

  /** 工作台里有一场进行中的训练（不是在编辑旧训练）：FAB 变「回到训练」，首页顶上一行「进行中」 */
  const inProgress = !editingWorkoutId && !!currentWorkout.id && (currentWorkout.exercises?.length ?? 0) > 0;
  // 训练页：进行中的那一场回到离开时的位置；编辑旧训练、新开一场没有「上次的位置」，从页顶起
  scrollKeyRef.current = activeTab !== 'new' ? activeTab : inProgress ? `new:${currentWorkout.id}` : null;
  // 只跟换页走：留在训练页里换了一场（id 变了）不动滚动条
  useLayoutEffect(() => {
    // 上一页刚发起、还没走完的平滑滚动（训练页滚到某张卡）不会被下面的 scrollTo 打断，剩下的位移会加在新页面上；
    // 让根元素有一瞬间滚不动，才掐得掉它
    const root = document.documentElement;
    root.style.overflow = 'hidden';
    root.getBoundingClientRect();
    root.style.overflow = '';
    window.scrollTo(0, (scrollKeyRef.current && tabScrollRef.current[scrollKeyRef.current]) || 0);
  }, [activeTab]);

  /**
   * 「回到训练」之前先看工作台那场过没过期（上架审查 C03）：闲置满 12 小时的已经替它收尾、工作台清空，
   * 这次就照没有进行中的训练走（start）；没过期才回训练页。
   */
  const resumeOrStart = useCallback(
    (start: () => void) => {
      if (!inProgress) return start();
      void workoutCtx.settleStale().then(settled => (settled ? start() : setActiveTab('new')));
    },
    [inProgress, workoutCtx, setActiveTab],
  );

  const dashboardActions = useMemo(
    () => ({
      onResumeWorkout: () => resumeOrStart(() => {}),
      onEndInProgress: () => void handleFinish(),
      onDiscardInProgress: () => void handleDiscardWorkout(),
      onStartScheduledSession: (id: string) => void handleStartScheduledSession(id),
      // 和 FAB 同一条路：先选馆，再新建一个带 id / startTime 的对象，别复用上一个 currentWorkout
      onStartNewWorkout: () => resumeOrStart(() => startAtGym(() => workoutCtx.createNewWorkout())),
      onResumeFinishedWorkout: (id: string) => {
        const w = workouts.find(x => x.id === id);
        if (w) void resumeWorkout(w);
      },
      onEditWorkout: handleEditWorkout,
      onDeleteWorkout: handleDeleteWorkout,
      onMergeIntoPrevious: handleMergeIntoPrevious,
      onCopyWorkoutToToday: handleCopyWorkoutToToday,
      onSaveWorkoutAsTemplate: (workoutId: string) => setComboDraft(comboDraftOf({ workoutId })),
      onDeleteExerciseRecord: handleDeleteExerciseRecord,
      onLogWeight: openNewWeight,
      onOpenWeight: () => setBodyDetail('weight'),
    }),
    [
      handleEditWorkout,
      handleDeleteWorkout,
      handleMergeIntoPrevious,
      handleCopyWorkoutToToday,
      comboDraftOf,
      handleStartScheduledSession,
      handleDeleteExerciseRecord,
      openNewWeight,
      handleExportData,
      handleImportData,
      startWorkoutGuarded,
      startAtGym,
      resumeWorkout,
      workouts,
      setCurrentWorkout,
      workoutCtx,
      setEditingWorkoutId,
      setActiveTab,
      inProgress,
      resumeOrStart,
      handleFinish,
      handleDiscardWorkout,
    ],
  );

  const handleToggleLanguage = useCallback(() => {
    const nextLang = lang === Language.CN ? Language.EN : Language.CN;
    if (selectedPRProject) {
      // 切换语言时把当前所选 PR 项目同步成另一语言的名字，保持高亮
      const allDef = [...DEFAULT_EXERCISES, ...prefs.customExercises];
      const def = allDef.find(d => {
        const over = prefs.exerciseOverrides[d.id];
        const nameInCurrentLang = over?.name?.[lang] || d.name[lang];
        return nameInCurrentLang === selectedPRProject;
      });
      if (def) {
        const nameInNextLang =
          prefs.exerciseOverrides[def.id]?.name?.[nextLang] || def.name[nextLang];
        setSelectedPRProject(nameInNextLang);
      }
    }
    settingsCtx.changeLang(nextLang);
  }, [lang, prefs.customExercises, prefs.exerciseOverrides, selectedPRProject, settingsCtx]);

  // 手动切单位 / 换馆：工作台上没做完的组按新单位 / 新馆的片子重新取整（同步回来的单位不走这里）
  const { switchUnit, switchGym } = useGymSwitch();
  switchGymRef.current = switchGym;

  /** 排的是还没存过的一份：页底和返回框里写「丢弃」而不是「放弃修改」 */
  const planNew = planMode && !!editingWorkoutId && planScheduleIdOf(planDraftKeyOf(editingWorkoutId)!) === null;

  /** 工作台换馆（顶栏选馆、改这个馆的档案 / 名字、并馆）：排计划时按计划行重铺，训练里重新取整 */
  const moveBenchGym = (w: WorkoutSession, gym: string | undefined, gyms?: Record<string, GymProfile>): WorkoutSession => {
    if (!planMode) return switchGym(w, gym, gyms);
    return !gyms && gym === w.gym ? w : replanAtGym(w, gym, gyms);
  };
  const handleUnitToggle = useCallback(() => {
    switchUnit(unit === 'kg' ? 'lbs' : 'kg');
  }, [switchUnit, unit]);

  // ============== 动作设置：记录项恢复默认 ==============
  const handleResetMetricsToDefault = useCallback(async () => {
    if (!showMetricModal) return;
    const name = showMetricModal.name;
    // 留确认：一组记录项是一个个点出来的，恢复了要重新点回去（2026-11-30 用户定）
    const ok = await confirm({
      message: isCn ? `「${name}」的记录项恢复成默认那组？你勾选过的要重新一个个点回来。` : `Reset what "${name}" tracks to the default? Your picks would need to be made again one by one.`,
      confirmLabel: isCn ? '恢复默认' : 'Reset',
    });
    if (!ok) return;
    prefs.resetMetricsToDefault(name);
    // 没人用了的自建项定义跟着清（design-ink §6.6，F-05）：这个动作的开关按已经删掉算
    const self = prefs.resolveName(name);
    const rest = Object.fromEntries(Object.entries(prefs.exerciseMetricConfigs).filter(([n]) => prefs.resolveName(n) !== self));
    const drop = unusedCustomMetrics(Object.keys(appPrefsNow().metricDefs), rest, [...workouts, currentWorkout]);
    if (drop.length) settingsCtx.changeAppPrefs(removeMetricDefsPatch(drop));
  }, [confirm, currentWorkout, isCn, prefs, settingsCtx, showMetricModal, workouts]);

  /**
   * 训练中关掉一个记录项：这个动作指针以下、没改过的那一格清掉（上架审查 gap-2#2）。不清的话旧值藏在组里照样入册、
   * 算进容量 / 1RM，还一场场抄下去。和改设置在同一次点按里，全局撤销一步把两边一起退回。没变化就不换对象（不进撤销）
   */
  const handleMetricsNarrowed = useCallback(
    (name: string, keep: string[]) => {
      const target = prefs.resolveName(name);
      const prune = (w: WorkoutSession): WorkoutSession => {
        const exs = w.exercises ?? [];
        const next = pruneDraftToMetrics(exs, e => prefs.resolveName(e.name) === target, keep);
        return next === exs ? w : { ...w, exercises: next };
      };
      setCurrentWorkout(prune);
      mapStashedBench(prune);
    },
    [mapStashedBench, prefs, setCurrentWorkout],
  );

  // ============== Time picker（单组时长） ==============
  const openTimePicker = (exIdx: number, setIdx: number) => {
    setShowTimePicker({ exIdx, setIdx });
  };

  const confirmTimePicker = (totalSeconds: number) => {
    if (!showTimePicker) {
      return;
    }
    const { exIdx, setIdx } = showTimePicker;
    if (
      !currentWorkout.exercises ||
      exIdx < 0 ||
      exIdx >= currentWorkout.exercises.length
    ) {
      setShowTimePicker(null);
      return;
    }
    const targetExercise = currentWorkout.exercises[exIdx];
    if (!targetExercise.sets || setIdx < 0 || setIdx >= targetExercise.sets.length) {
      setShowTimePicker(null);
      return;
    }
    // 走和重量 / 次数同一条改值路径（审查 A5）；没改动就只关弹窗
    const set = targetExercise.sets[setIdx];
    const exercises = writeDuration(currentWorkout.exercises, { exId: targetExercise.id, setId: String(set.id) }, totalSeconds, new Set(appPrefsNow().followMetrics));
    if (exercises !== currentWorkout.exercises) setCurrentWorkout({ ...currentWorkout, exercises });
    setShowTimePicker(null);
  };

  // 当前组初始秒数（供 DurationPickerModal）
  const initialDurationSeconds = (() => {
    if (!showTimePicker) return 0;
    const { exIdx, setIdx } = showTimePicker;
    return currentWorkout.exercises?.[exIdx]?.sets?.[setIdx]?.duration || 0;
  })();

  /** 卡头点开的「上次」：底稿抄自哪一场的哪几张卡（utils/prefillSource.prefillSourceLookup，按键缓存、同键回同一个对象） */
  const lastSessionFor = useMemo(
    () => prefillSourceLookup(workouts, prefs.resolveName, prefs.variantIdOf),
    [workouts, prefs.resolveName, prefs.variantIdOf],
  );

  /**
   * 「杠铃片」§1 训练中实时标 PB：每个项目（同一练法，prefs.liftKey）以前做完的每一组（带上那场的馆）。
   * 比法在 utils/prRecords（和结束训练的 PB 牌、历史纪录点同一份）：底稿行不算、本场不算，只看这场日期之前的（补录的场）。
   */
  const gymScopedPR = useGymScopedPR();
  const isSignedEx = useCallback((e: Exercise) => usesSignedLoad(e, prefs.signedLoadOf(e)), [prefs.signedLoadOf]);
  const prHistoryByLift = useMemo(() => {
    const out = new Map<string, { ex: Exercise; gym?: string }[]>();
    for (const w of sessionsBefore(workouts, { id: currentWorkout.id, date: currentWorkout.date })) {
      for (const e of w.exercises ?? []) {
        const key = prefs.liftKey(e).trim();
        if (!out.has(key)) out.set(key, []);
        out.get(key)!.push({ ex: e, gym: w.gym });
      }
    }
    return out;
    // 只依赖 liftKey：依赖整个 prefs 会让改备注 / 换杠这类无关偏好也触发全历史重算
  }, [workouts, currentWorkout.id, currentWorkout.date, prefs.liftKey]);
  /**
   * 卡 ⋯ 里的「历史」入口：这个动作在别的做完的训练里出现过就有（进行中、编辑旧训练、排计划都一样）。
   * 和判纪录（prPoolFor）分开：编辑旧训练、排计划不判纪录，但历史照样能看。本场自己不算。
   */
  const liftsEverDone = useMemo(() => {
    const out = new Set<string>();
    for (const w of workouts) {
      if (w.id === currentWorkout.id || !hasDoneSets(w)) continue;
      for (const e of w.exercises ?? []) out.add(prefs.liftKey(e).trim());
    }
    return out;
  }, [workouts, currentWorkout.id, prefs.liftKey]);
  const hasHistoryFor = useCallback((ex: Exercise) => liftsEverDone.has(prefs.liftKey(ex).trim()), [liftsEverDone, prefs.liftKey]);
  /**
   * 本场里同一项目有几张卡的（计划排两行、并入、复制为今天）：PB 标几张合起来只标一行（审查 C84）。
   * groups 只在这些卡的内容签名变了时才换一份：prPoolFor 不跟着每改一格就换身份（F4）。只有一张的项目不在里面。
   */
  const peerInfo = useMemo(() => {
    const groups = new Map<string, Exercise[]>();
    for (const e of currentWorkout.exercises ?? []) {
      const key = prefs.liftKey(e).trim();
      groups.set(key, [...(groups.get(key) ?? []), e]);
    }
    for (const [k, cards] of groups) if (cards.length < 2) groups.delete(k);
    const sig = JSON.stringify([...groups].map(([k, cards]) => [k, cards.map(c => ({ ...c, sets: (c.sets ?? []).filter(st => !st.ghost) }))]));
    return { groups, sig };
  }, [currentWorkout.exercises, prefs.liftKey]);
  const peerGroups = useMemo(() => peerInfo.groups, [peerInfo.sig]);
  /**
   * 摊平的历史按「项目 + 正负」、整个 pool 按它的全部输入缓存（审查 F4：原来每张卡每次渲染都把这个动作的全部历史组重摊一遍）。
   * 依赖一变整个缓存作废；同样的输入回同一个对象，卡片里 prSetIndex 的 useMemo 才比得住。
   */
  const prPoolFor = useMemo(() => {
    const histories = new Map<string, PRPool['history']>();
    const pools = new Map<string, PRPool>();
    return (ex: Exercise): PRPool => {
      const signed = isSignedEx(ex);
      const key = prefs.liftKey(ex).trim();
      const metrics = prefs.getActiveMetrics(prefs.resolveName(ex.name));
      const machine = gymScopedPR(ex);
      const group = peerGroups.get(key);
      const at = group ? group.findIndex(c => c.id === ex.id) : -1;
      // 本场还有同项目别的卡的：peers 各张不同，pool 各一份
      // 键带上记录项和自建项的方向：训练中改了，PB 标要按新规则判
      const pk = `${key}\n${signed}\n${metrics.map(m => `${m}:${metricDirOf(m)}`).join()}\n${machine}${at >= 0 ? `\n${ex.id}` : ''}`;
      const cached = pools.get(pk);
      if (cached) return cached;
      const hk = `${key}\n${signed}`;
      let history = histories.get(hk);
      if (!history) {
        history = (prHistoryByLift.get(key) ?? []).flatMap(p => prSetsOf(p.ex, p.gym, signed));
        histories.set(hk, history);
      }
      const peerSets = (cards: Exercise[]) => cards.flatMap(c => prSetsOf(c, currentWorkout.gym, signed).map(({ at: _at, ...x }) => x));
      const pool: PRPool = {
        metrics,
        signed,
        machine,
        history,
        gym: currentWorkout.gym,
        ...(group && at >= 0 ? { peers: { before: peerSets(group.slice(0, at)), after: peerSets(group.slice(at + 1)) } } : {}),
      };
      pools.set(pk, pool);
      return pool;
    };
  }, [prHistoryByLift, isSignedEx, prefs.liftKey, prefs.getActiveMetrics, prefs.resolveName, gymScopedPR, currentWorkout.gym, peerGroups]);

  // ============== 训练页弹层：pick / 开关 / 徽标数据 ==============
  const handlePickFromSheet = useCallback(
    (ex: ExerciseDefinition, variantId: string | undefined, altFrom: LastHit | undefined, warm: boolean) => {
      // 点一下加一张，再点再加一张（2026-11-29 用户定：加错了删掉就是，不拦、不当成取消）
      let created = 0;
      const newId = addExerciseToWorkout(ex, {
        altGroup: pickerTargetGroup,
        variantId,
        // 往动作组合里加的跟着那个组所在的区
        warm: warm && !pickerTargetGroup,
        altFrom,
        onCreated: ids => {
          created = ids.length;
        },
      });
      lastAddedExerciseIdRef.current = newId;
      if (created) setSheetSessionAdded(n => n + 1);
    },
    [addExerciseToWorkout, pickerTargetGroup],
  );

  const handlePickerSheetOpenChange = useCallback((open: boolean, focusPart?: string | null, targetGroup?: string | null) => {
    if (open) {
      // 没指定部位（底部「添加动作」、练到一半再加）→ 停在这一场开练时选的部位
      setPickerFocusPart(focusPart ?? sessionFocusPartRef.current);
      setPickerTargetGroup(targetGroup ?? null);
      setSheetSessionAdded(0);
      lastAddedExerciseIdRef.current = null;
    } else if (lastAddedExerciseIdRef.current) {
      // 关闭后滚动定位：这次加了几张时落在排在最前的那张（NewWorkoutTab 按弹层打开时的快照认）
      setFlashExerciseId(lastAddedExerciseIdRef.current);
      lastAddedExerciseIdRef.current = null;
    }
    setPickerSheetOpen(open);
  }, []);

  const handleFlashDone = useCallback(() => setFlashExerciseId(null), []);

  /** 小写显示名 -> 当前训练中出现次数（弹层「已添加 ×N」徽标） */
  const sheetAddedCounts = useMemo(() => {
    // 没有原型的对象：键是小写动作名，constructor / tostring 之类不会读到继承来的东西（上架审查 C09）
    const counts: Record<string, number> = Object.create(null);
    for (const ex of currentWorkout.exercises ?? []) {
      const key = prefs.resolveName(ex.name).toLowerCase();
      counts[key] = (counts[key] || 0) + 1;
      // 做法小卡按「动作::做法」认
      const vid = prefs.variantIdOf(ex);
      if (vid) counts[`${key}::${vid}`] = (counts[`${key}::${vid}`] || 0) + 1;
    }
    return counts;
  }, [currentWorkout.exercises, prefs.resolveName, prefs.variantIdOf]);

  /** 弹层头部「加到 内收 ⇄ 外展」 */
  const pickerTargetLabel = useMemo(() => {
    if (!pickerTargetGroup) return null;
    const names = (currentWorkout.exercises ?? [])
      .filter(e => e.altGroup === pickerTargetGroup)
      .map(e => prefs.resolveName(e.name));
    return names.length ? names.join(' + ') : null;
  }, [currentWorkout.exercises, pickerTargetGroup, prefs.resolveName]);

  /** 新建 / 恢复出来的动作：从动作库（整理态）建的只进库，否则加进工作台上这一场（排计划时就是进计划） */
  const deliverCreatedExercise = (ex: ExerciseDefinition) => {
    const target = createdExerciseTargetRef.current;
    createdExerciseTargetRef.current = null;
    if (target === 'library') return;
    // 从动作组合「添加动作」弹层里新建 / 按名恢复的，照样进这个组（上架审查 C101）；弹层关着时 pickerTargetGroup 可能是上一次的残留
    const altGroup = pickerSheetOpen ? pickerTargetGroup : null;
    // 热身栏里新建的直接进热身区（同从热身栏点现成的动作）
    const newId = addExerciseToWorkout(ex, { altGroup, warm: newExerciseWarm && !altGroup });
    if (pickerSheetOpen) {
      lastAddedExerciseIdRef.current = newId;
      setSheetSessionAdded(n => n + 1);
    }
  };
  /**
   * 拆回的孤儿等拆回生效后的那次渲染再交出去：同一个事件里 addExerciseToWorkout 闭包里的 resolveName / mergeAliasOf
   * 还是拆回前的，卡会挂到目标名下、铺目标标准的底稿（第 17 批审查）
   */
  const [unmergedToDeliver, setUnmergedToDeliver] = useState<ExerciseDefinition | null>(null);
  useEffect(() => {
    if (!unmergedToDeliver) return;
    setUnmergedToDeliver(null);
    deliverCreatedExercise(unmergedToDeliver);
  }, [unmergedToDeliver]);

  /** preset：弹层眼下停的部位 / 细分 / 有氧栏、只筛了一样的器材，新动作照它预填（审查 A16 / C5：原来一律清空成力量、无部位） */
  const openCreateCustomExerciseModal = useCallback(
    (
      prefilledName?: string,
      target?: 'library',
      preset?: NewExercisePreset,
    ) => {
      createdExerciseTargetRef.current = target ?? null;
      setNewExerciseName(prefilledName?.trim() || '');
      setNewExerciseBodyPart(preset?.bodyPart ?? '');
      setNewExerciseEquip({ equipment: preset?.equipment ?? '' });
      // 细分：竖栏正停在哪个细分组就带上那一组（new-ex-no-part-prefill）
      setNewExerciseRegions(preset?.regions ?? []);
      setNewExerciseWarm(!!preset?.warm);
      setNewExerciseRig(null);
      setNewExerciseMetrics(null);
      const cat = preset?.category;
      setNewExerciseCategory(cat === 'CARDIO' || cat === 'FREE' || cat === 'OTHER' ? cat : 'STRENGTH');
      setShowAddExerciseModal(true);
    },
    [],
  );

  /** 动作库的选动作弹层（不加进训练）要开的弹窗：新建的动作只进动作库 */
  const libraryPickerHost = useMemo(
    () => ({
      onCreateCustomExercise: (name?: string, preset?: NewExercisePreset) => openCreateCustomExerciseModal(name, 'library', preset),
      onDeleteExercise: (id: string) => prefs.deleteLibraryExercise(id),
      onOpenNote: (name: string) => setNoteModalData({ name, note: prefs.exerciseNotes[name] || '' }),
      onOpenMetrics: (name: string) => setShowMetricModal({ name }),
    }),
    [openCreateCustomExerciseModal, prefs],
  );

  // =========================================================
  // Render
  // =========================================================
  return (
    <div className="min-h-screen bg-base text-primary font-sans selection:bg-accent/20">
      <WeightInputModal
        open={showWeightInput}
        lang={lang}
        unit={unit}
        onSwitchUnit={convertWeightInput}
        weightInputValue={weightInputValue}
        setWeightInputValue={setWeightInputValue}
        date={weightInputDate}
        setDate={setWeightInputDate}
        editingWeightId={editingWeightId}
        onClose={closeWeightInput}
        onSubmit={handleLogWeight}
        onDelete={handleDeleteEditingWeight}
      />

      <BodyDetailSheet
        detail={bodyDetail}
        onClose={closeBodyDetail}
        onLog={d => (d === 'weight' ? openNewWeight() : openAddMeasurementEntry(d.metric))}
        onEditWeight={triggerEditWeight}
        onEditMeasurement={triggerEditMeasurement}
        // 改了名详情跟到新名字上（并进另一项也是）
        onRenameMetric={async (from, to) => {
          const name = await renameMetric(from, to);
          if (name) setBodyDetail({ metric: name });
        }}
        onDeleteMetric={deleteMetric}
      />
      <BodyLogModal open={bodyLog} onClose={() => setBodyLog(false)} />

      <MeasurementModal
        open={showMeasureModal}
        lang={lang}
        editingMeasurementId={editingMeasurementId}
        measureForm={measureForm}
        setMeasureForm={setMeasureForm}
        onClose={closeMeasureModal}
        onSubmit={handleSaveMeasurement}
        onDelete={handleDeleteMeasurement}
      />

      {/* 动作时间只调时分：改日期统一走「编辑这场 → 改日期」，整场一起平移（审查 C27） */}
      <DateTimePicker
        timeOnly
        isOpen={!!showTimePickerModal}
        lang={lang}
        initialDate={showTimePickerModal?.currentTime ? new Date(showTimePickerModal.currentTime) : undefined}
        onClose={() => setShowTimePickerModal(null)}
        onConfirm={picked => {
          const timeISO = picked.toISOString();
          if (showTimePickerModal?.exerciseId && currentWorkout.exercises) {
            const exerciseId = showTimePickerModal.exerciseId;
            const exerciseIndex = currentWorkout.exercises.findIndex(
              ex => ex.id === exerciseId,
            );
            if (exerciseIndex !== -1) {
              const updatedExercises = [...currentWorkout.exercises];
              updatedExercises[exerciseIndex] = {
                ...updatedExercises[exerciseIndex],
                exerciseTime: timeISO,
              };
              setCurrentWorkout({
                ...currentWorkout,
                exercises: updatedExercises,
              });
            }
          }
          setShowTimePickerModal(null);
        }}
      />

      <AddCustomExerciseModal
        open={showAddExerciseModal}
        lang={lang}
        newExerciseName={newExerciseName}
        setNewExerciseName={setNewExerciseName}
        newExerciseCategory={newExerciseCategory}
        setNewExerciseCategory={cat => {
          setNewExerciseCategory(cat);
          setNewExerciseMetrics(null);
        }}
        metrics={newExerciseMetricsShown}
        onToggleMetric={m => {
          const next = newExerciseMetricsShown.includes(m) ? newExerciseMetricsShown.filter(x => x !== m) : [...newExerciseMetricsShown, m];
          // 最后一项关不掉：一项都不记的动作，组行什么都填不了
          if (next.length) setNewExerciseMetrics(next);
        }}
        newExerciseBodyPart={newExerciseBodyPart}
        setNewExerciseBodyPart={setNewExerciseBodyPart}
        newExerciseEquip={newExerciseEquip}
        setNewExerciseEquip={setNewExerciseEquip}
        newExerciseRegions={newExerciseRegions}
        setNewExerciseRegions={setNewExerciseRegions}
        gym={createdExerciseTargetRef.current ? undefined : currentWorkout.gym}
        newExerciseRig={newExerciseRig}
        setNewExerciseRig={setNewExerciseRig}
        onClose={() => {
          createdExerciseTargetRef.current = null;
          setShowAddExerciseModal(false);
          setNewExerciseRig(null);
        }}
        onConfirm={() => {
          if (!newExerciseName.trim()) return;
          // 撞名就拒绝（口径见 utils/nameIndex.findNameClash），弹窗留着改
          // 撞上已成孤儿的并入动作（它的做法在目标上被删了）：拆回成独立动作交出去，历史还挂在它身上（审查 C29）
          const typedKey = normalizeName(newExerciseName);
          const orphan = prefs.orphanMerges.find(d => [d.name.cn, d.name.en, ...(d.aliases ?? [])].some(n => normalizeName(n) === typedKey));
          if (orphan) {
            prefs.unmergeExercise(orphan.id);
            setUnmergedToDeliver({ ...orphan, hidden: false, mergedInto: undefined });
            setShowAddExerciseModal(false);
            setNewExerciseName('');
            return;
          }
          const found = prefs.nameClashOf(newExerciseName);
          const clash = found?.def;
          // 撞上的是删掉（隐藏）的动作：把它恢复出来接着用，历史、PR 都还挂在它身上（hidden-builtin-name-locked）
          if (clash && found.kind !== 'label' && prefs.exerciseOverrides[clash.id]?.hidden) {
            prefs.restoreLibraryExercise(clash.id);
            const restored = mergeOverride(clash, { ...prefs.exerciseOverrides[clash.id], hidden: false });
            deliverCreatedExercise(restored);
            setShowAddExerciseModal(false);
            setNewExerciseName('');
            return;
          }
          if (found) {
            toast(nameClashText(found, newExerciseName, lang), 'error');
            return;
          }
          const currentCat = newExerciseCategory;
          // 切类前先清理 customTag 的 parentCategory（保持原行为）
          const selectedTagIds = [newExerciseEquip.equipment, newExerciseBodyPart].filter(Boolean);
          prefs.setCustomTags(prevTags => {
            const next = prevTags.map(tag => {
              if (
                selectedTagIds.includes(tag.id) &&
                tag.parentCategory &&
                tag.parentCategory !== currentCat
              ) {
                return { ...tag, parentCategory: undefined };
              }
              return tag;
            });
            storage.setItem('fitlog_custom_tags', JSON.stringify(next));
            return next;
          });

          const ex: ExerciseDefinition = {
            id: Date.now().toString(),
            name: { en: newExerciseName.trim(), cn: newExerciseName.trim() },
            bodyPart: newExerciseBodyPart,
            ...attrsPatch(newExerciseEquip.equipment, newExerciseEquip.resistance),
            ...(newExerciseEquip.attachment ? { attachment: newExerciseEquip.attachment } : {}),
            category: currentCat,
            ...(newExerciseRegions.length ? regionsPatch(newExerciseRegions) : {}),
            // 热身栏里建的：挂在选的部位上（没选部位就全部部位），训练用途照留
            ...(newExerciseWarm ? { warmParts: warmPartsFor(newExerciseBodyPart, [...BODY_PARTS, ...prefs.customTags.filter(t => t.category === 'bodyPart').map(t => t.id)]) } : {}),
          };
          prefs.addCustomExercise(ex);
          // 弹窗里选过就按选的；没动过时有氧按首选项「有氧默认记录」、自由类按时长先定好（不然交给计划的、动作库里看的都还是重量 × 次数）
          const initial = newExerciseMetrics ?? initialMetricsOf(ex, appPrefsNow().cardioMetrics);
          if (initial) prefs.seedMetricsIfUnset(ex.name.cn, initial);

          // 建的时候就选了在这个馆用哪一台：先记下，加进训练时取整器已经按它算（换器材时弹窗已经把选的清掉）
          const gym = createdExerciseTargetRef.current ? undefined : currentWorkout.gym;
          if (gym && newExerciseRig)
            settingsCtx.changeAppPrefs(rigPickPatch(settingsCtx.appPrefs.gymRigs, newExerciseRig.listKey, newExerciseRig.rig, `${gym}|${ex.id}|`));
          setNewExerciseRig(null);

          deliverCreatedExercise(ex);
          setShowAddExerciseModal(false);
          setNewExerciseName('');
          setNewExerciseBodyPart('');
          setNewExerciseEquip({ equipment: '' });
          setNewExerciseRegions([]);
        }}
      />

      {activeTab !== 'new' && (
        <AppHeader
          lang={lang}
          unit={unit}
          syncStatus={syncStatus}
          pushState={pushState}
          syncDisabled={syncStatus === 'syncing'}
          onSync={() => performFullSync()}
          onToggleUnit={handleUnitToggle}
        />
      )}

      <main
        className={`max-w-2xl mx-auto p-4 md:p-8 ${activeTab === 'new' ? 'pb-10' : ''}`}
        style={
          activeTab === 'new'
            ? undefined
            : { paddingBottom: 'calc(7rem + env(safe-area-inset-bottom))' }
        }
      >
        {/* 每个 Tab 一层兜底（以 activeTab 为 key，换页即重置）：一页渲染出错，底栏还在，能回首页结束 / 放弃那一场 */}
        <ErrorBoundary key={activeTab} onHome={activeTab === 'dashboard' ? undefined : () => setActiveTab('dashboard')}>
        {activeTab === 'dashboard' && (
          <Suspense fallback={<TabSuspenseFallback />}>
            <Dashboard
              selectedPRProject={selectedPRProject}
              setSelectedPRProject={setSelectedPRProject}
              chartMetricPreference={chartMetricPreference}
              setChartMetricPreference={setChartMetricPreference}
              actions={dashboardActions}
            />
          </Suspense>
        )}

        {activeTab === 'new' && (
          <NewWorkoutTab
            lang={lang}
            unit={unit}
            currentWorkout={currentWorkout}
            setCurrentWorkout={setCurrentWorkout}
            editingWorkoutId={editingWorkoutId}
            hasUnsavedChanges={hasUnsavedChanges}
            saveStatus={saveStatus}
            exerciseNotes={prefs.exerciseNotes}
            resolveName={prefs.resolveName}
            getActiveMetrics={prefs.getActiveMetrics}
            onBack={handleNewWorkoutBack}
            onSave={() => void handleFinish()}
            onDiscardWorkout={() => void handleDiscardWorkout()}
            onToggleUnit={handleUnitToggle}
            pickerOpen={pickerSheetOpen}
            onPickerOpenChange={handlePickerSheetOpenChange}
            pickerFocusPart={pickerFocusPart}
            pickerTargetLabel={pickerTargetLabel}
            addedCounts={sheetAddedCounts}
            sessionAdded={sheetSessionAdded}
            onPickExercise={handlePickFromSheet}
            onCreateCustomExercise={(name, preset) => openCreateCustomExerciseModal(name, undefined, preset)}
            onDeleteLibraryExercise={id => prefs.deleteLibraryExercise(id)}
            onSwitchVariant={switchExerciseVariant}
            onMoveCard={moveCard}
            flashExerciseId={flashExerciseId}
            onFlashDone={handleFlashDone}
            partPrechosenId={partPrechosenId}
            onOpenTimePicker={openTimePicker}
            lastSessionFor={lastSessionFor}
            prPoolFor={prPoolFor}
            hasHistoryFor={hasHistoryFor}
            onOpenExerciseTime={
              planMode
                ? undefined
                : exId => {
                    const ex = currentWorkout.exercises?.find(e => e.id === exId);
                    setShowTimePickerModal({ exerciseId: exId, currentTime: ex?.exerciseTime });
                  }
            }
            onToggleNote={(name, gymKey) =>
              setNoteModalData({
                name,
                note: prefs.exerciseNotes[name] || '',
                // 标了馆的训练：多一栏本馆备注（「换馆重量」B）
                ...(gymKey && currentWorkout.gym
                  ? { gym: currentWorkout.gym, gymKey, gymNote: settingsCtx.appPrefs.gymNotes[gymKey] ?? '' }
                  : {}),
              })
            }
            onOpenMetricModal={(name, exIdx, focus) => setShowMetricModal({ name, exIdx, focus })}
            metricSlot={showMetricModal?.exIdx != null ? { exIdx: showMetricModal.exIdx, el: metricGymSlot } : null}
            onChangeDate={() => setShowWorkoutDatePicker(true)}
            onChangeGym={() => setShowGymPicker(true)}
            planNew={planNew}
            onDiscardPlan={planMode ? discardPlanEditing : undefined}
            template={templateMode}
            // 一张卡的「删除动作」传一个下标，组合的「全部删除」传整组的
            onDeleteExerciseFromSession={exIdxs => {
              const remaining = (currentWorkout.exercises ?? []).filter((_, i) => !exIdxs.includes(i));
              /**
               * 新训练删光动作 = 这场不存在了（remove-last-exercise-not-persisted）。
               * 自动落盘以「有动作」为前提，删光后既不写也不删，库里会留下删之前那一版，
               * 时间线多出一场没练过的训练。这里直接从库里删掉并写墓碑（防拉取复活）。
               * 编辑旧训练时不这么做：那是在改历史，静默删整场太重，保持原样（库里不变）。
               * 「继续这场」接回来的也不这么做（用户定）：里面有真正练过的组，删光多半是误操作。
               */
              const workoutId = currentWorkout.id;
              const dropWhole =
                remaining.length === 0 &&
                !editingWorkoutId &&
                !!workoutId &&
                !resumedWorkoutIdsRef.current.has(workoutId);
              // 删的是动作组合成员：组里只剩一个就拆掉（normalize）。
              // 删光且整场删掉了：工作台换一个新 id —— 旧 id 已写墓碑，「删了加回来」接着练的话，
              // 同一个 id 会在下次同步时被墓碑连库带云一起抹掉（撤销条去掉后这是正常路径，2026-10-18 审查）
              setCurrentWorkout({
                ...currentWorkout,
                ...(dropWhole ? { id: workoutCtx.createNewWorkout().id } : {}),
                exercises: normalizeGroups(remaining),
              });
              if (dropWhole) {
                void db
                  .delete('workouts', workoutId)
                  .then(() => workoutCtx.refreshFromDb())
                  .then(() => scheduleDebouncedFitlogPush())
                  .catch(err => console.error('Drop emptied workout failed:', err));
              }
              // 单击即删，不给撤销条：点错了用顶栏的全局撤销（2026-10-25；做完过组的也一样，工作台和那场的记录一起撤回）
            }}
          />
        )}

        {activeTab === 'plan' && (
          <Suspense fallback={<TabSuspenseFallback />}>
            <PlanTab
              lang={lang}
              unit={unit}
              onStartScheduledSession={handleStartScheduledSession}
              onEditPlan={handleEditPlan}
              onSavePlanAsTemplate={plan => setComboDraft(comboDraftOf({ plan }))}
            />
          </Suspense>
        )}

        {activeTab === 'profile' && (
          <Suspense fallback={<TabSuspenseFallback />}>
            <ProfileTab
              avatarUrl={avatarUrl}
              lang={lang}
              heatmapData={heatmapData}
              onPickDay={(ymd, scale) => {
                wantTimelineDay(ymd, scale);
                setActiveTab('dashboard');
              }}
              fileInputRef={fileInputRef}
              onAvatarUpload={handleAvatarUpload}
              onAvatarRemove={handleAvatarRemove}
              onToggleLanguage={handleToggleLanguage}
              onOpenBody={setBodyDetail}
              onLogWeight={openNewWeight}
              onLogBody={setBodyLog}
              setShowResetAccountModal={setShowResetAccountModal}
              devMode={devMode}
              onToggleDevMode={envLocked ? undefined : handleToggleDevMode}
              syncStatus={syncStatus}
              lastSyncedAt={lastSyncedAt}
              pushState={pushState}
              dataBusy={dataBusy === 'syncing'}
              onSync={syncStatus === 'syncing' || !isRemoteConfigured() ? undefined : () => void performFullSync()}
              onExportData={handleExportData}
              onImportData={handleImportData}
              onOpenLibrary={() => setLibrarySheetOpen(true)}
              onOpenGyms={() => setGymManageOpen(true)}
            />
          </Suspense>
        )}
        </ErrorBoundary>
      </main>

      {planMode && planLeaveAsk && (
        <Panel
          title={templateMode ? (isCn ? '这个组合还没保存' : 'This combo isn’t saved') : isCn ? '这份计划还没保存' : 'This plan isn’t saved'}
          onClose={() => answerPlanLeave('stay')}
          cancel={isCn ? '接着排' : 'Keep editing'}
          testId="plan-leave-panel"
        >
          <button type="button" className={panelBtn} onClick={() => answerPlanLeave('keep')}>
            {isCn ? '保留草稿' : 'Keep draft'}
          </button>
          <button type="button" className={panelBtn} onClick={() => answerPlanLeave('discard')}>
            {planNew ? (isCn ? '丢弃' : 'Discard') : isCn ? '丢弃修改' : 'Discard changes'}
          </button>
        </Panel>
      )}

      {comboDraft && (
        <SaveComboPanel
          isCn={isCn}
          title={comboDraft.title}
          notes={comboDraft.notes}
          rows={comboDraft.rows}
          onSave={(title, rows) => {
            setComboDraft(null);
            void saveAsTemplate({ title, notes: comboDraft.notes, gym: comboDraft.gym }, rows);
          }}
          onClose={() => setComboDraft(null)}
        />
      )}

      {comboAsk && <UnsavedCombosPanel isCn={isCn} combos={comboAsk} nameTaken={comboNameTaken} onFinish={names => void finishWithCombos(names)} onClose={closeComboAsk} fromWorkout={activeTab === 'new'} />}

      {libraryMounted && createPortal(
        <Suspense fallback={null}>
          <LibrarySheet
            open={librarySheetOpen}
            libraryOnly
            onClose={() => setLibrarySheetOpen(false)}
            addedCounts={NO_ADDED_COUNTS}
            sessionAdded={0}
            onPickExercise={() => {}}
            {...libraryPickerHost}
          />
        </Suspense>,
        document.body,
      )}

      <NoteModal
        open={!!noteModalData}
        lang={lang}
        data={noteModalData}
        setData={setNoteModalData}
        onClose={() => setNoteModalData(null)}
        onSave={d => {
          prefs.saveExerciseNote(d.name, d.note);
          if (d.gymKey) {
            const g = (d.gymNote ?? '').trim() ? d.gymNote! : '';
            if (g !== (settingsCtx.appPrefs.gymNotes[d.gymKey] ?? '')) {
              settingsCtx.changeAppPrefs(keyedPatch('gymNotes', d.gymKey, g));
            }
          }
          setNoteModalData(null);
        }}
      />

      <LegacySignAsk
        lang={lang}
        bench={currentWorkout}
        mapBench={fn => {
          setCurrentWorkout(fn);
          mapStashedBench(fn);
          window.setTimeout(() => workoutCtx.persistCurrentWorkout(), 0);
        }}
      />

      <MetricSettingsModal
        open={!!showMetricModal}
        exerciseName={showMetricModal?.name || null}
        lang={lang}
        onResetMetrics={handleResetMetricsToDefault}
        onMetricsNarrowed={handleMetricsNarrowed}
        onClose={() => setShowMetricModal(null)}
        card={
          showMetricModal?.exIdx != null
            ? {
                variantId: currentWorkout.exercises?.[showMetricModal.exIdx]
                  ? prefs.variantIdOf(currentWorkout.exercises[showMetricModal.exIdx])
                  : undefined,
                gym: currentWorkout.gym,
              }
            : undefined
        }
        gymSlotRef={setMetricGymSlot}
        focusGym={showMetricModal?.focus === 'gym'}
        // 设置弹窗里改了名：标题换成新名（旧名照样解析得到，这里只是显示）
        onRenamed={name => setShowMetricModal(m => (m ? { ...m, name } : m))}
      />

      <DurationPickerModal
        open={!!showTimePicker}
        lang={lang}
        initialSeconds={initialDurationSeconds}
        onClose={() => setShowTimePicker(null)}
        onConfirm={confirmTimePicker}
      />

      <ResetAccountModal
        open={showResetAccountModal}
        lang={lang}
        resetConfirmText={resetConfirmText}
        setResetConfirmText={setResetConfirmText}
        isResetting={isResetting}
        onClose={() => {
          setShowResetAccountModal(false);
          setResetConfirmText('');
        }}
        onConfirmRequested={() => {
          if (resetWordOk(resetConfirmText, lang)) {
            handleResetAccount();
          } else {
            toast(
              isCn ? '输入「重置」确认' : 'Type "RESET" to confirm',
              'error',
            );
          }
        }}
      />

      {/* ============== 训练日期选择器 ============== */}
      <DateTimePicker
        isOpen={showWorkoutDatePicker}
        lang={lang}
        initialDate={currentWorkout.date ? new Date(currentWorkout.date) : new Date()}
        onClose={() => setShowWorkoutDatePicker(false)}
        onConfirm={changeWorkoutDate}
      />

      {/* ============== 场地选择器（§12.11）============== */}
      <GymPickerModal
        open={showGymPicker || !!gymStart || gymManageOpen}
        startMode={!!gymStart}
        manage={gymManageOpen}
        ask={gymStart ? gymAsk.ask : planMode ? (templateMode ? 'combo' : 'plan') : undefined}
        pinned={gymStart ? gymAsk.pinned : undefined}
        lang={lang}
        options={gymOptions}
        current={gymStart || gymManageOpen ? undefined : currentWorkout.gym}
        onClose={() => {
          setGymManageOpen(false);
          setShowGymPicker(false);
          setGymStart(null);
        }}
        onPick={gym => {
          if (gymStart) {
            gymStart(gym);
            return;
          }
          setCurrentWorkout(moveBenchGym(currentWorkout, gym));
          // 落盘读的是 ref（渲染时才更新）：等这次改动渲染完再写
          window.setTimeout(() => workoutCtx.persistCurrentWorkout(), 0);
        }}
        profiles={settingsCtx.appPrefs.gyms}
        unit={unit}
        onRemoveGym={(name, into) => {
          // 并入另一个馆：同改名，先记标记再动首选项，训练整批改记到目标馆。目标馆的档案和器械设置原样，这个馆的丢弃
          const stay = settingsCtx.appPrefs.gyms;
          if (into) markGymRename({ from: name, to: into, profile: stay[into] ?? defaultProfile(unit === 'lbs' ? 'lbs' : 'kg'), merge: true });
          settingsCtx.changeAppPrefs(gymDropPatch(name));
          // 在这个馆的那场换到目标馆（没有目标＝清掉馆），没做完的组按那边的档案重新取整；不在这个馆就原样返回
          const leave = (w: WorkoutSession, move: typeof moveBenchGym): WorkoutSession => {
            const exs = w.exercises ?? [];
            if (w.gym !== name && !exs.some(e => e.prefillGym === name)) return w;
            const next = { ...w, exercises: exs.map(e => (e.prefillGym === name ? { ...e, prefillGym: into } : e)) };
            return w.gym === name ? move(next, into) : next;
          };
          const stashId = mapStashedBench(w => leave(w, switchGym));
          const liveId = editingWorkoutId ? stashId : currentWorkout.id;
          if (into) moveGymRows(name, into, liveId, isCn ? `「${name}」已并入「${into}」` : `"${name}" merged into "${into}"`);
          else toast(isCn ? `已删除「${name}」` : `Deleted "${name}"`, 'success');
          const benched = leave(currentWorkout, moveBenchGym);
          if (benched !== currentWorkout) {
            setCurrentWorkout(benched);
            window.setTimeout(() => workoutCtx.persistCurrentWorkout(), 0);
          }
        }}
        onSaveProfile={(name, profile, isNew, renamedFrom) => {
          // 改名先记「进行中」标记、再改首选项（同一个任务里的两笔 localStorage 写）：下面整批改训练之前被杀，下次打开按标记续完（services/gymRename）
          if (renamedFrom) markGymRename({ from: renamedFrom, to: name, profile });
          // 在存储里的原表上改（保留改名墓碑）；改名时这个馆每台器械的设置一起挪到新名字
          settingsCtx.changeAppPrefs(gymSavePatch(name, profile, renamedFrom));
          // 给 switchGym 用的洗过的馆表（context 还没刷新）
          const gyms = { ...settingsCtx.appPrefs.gyms, [name]: profile };
          // 放在一边的那场（编辑 / 排计划时）和训练中同样处理：换新名字，在这个馆的话按新档案重新取整
          const stashId = mapStashedBench(w => {
            const here = w.gym === (renamedFrom ?? name);
            const exs = w.exercises ?? [];
            if (!here && !exs.some(e => !!renamedFrom && e.prefillGym === renamedFrom)) return w;
            const next = renamedFrom
              ? { ...w, gym: here ? name : w.gym, exercises: exs.map(e => (e.prefillGym === renamedFrom ? { ...e, prefillGym: name } : e)) }
              : w;
            return here ? switchGym(next, name, gyms) : next;
          });
          if (renamedFrom) {
            delete gyms[renamedFrom];
            // 历史训练上的馆名一起改：按馆找底稿、按馆比纪录都认馆名，不改就和新名字对不上。
            // 一个事务整批写（要么全改要么全没改），提交后才摘标记、报改了几场；失败标记留着，下次打开续完。
            // 直接写库、不走 updateWorkout：那个会拿库里的旧副本顶掉工作台上进行中的那场（审查 A3）。
            // 工作台上那场（进行中的或编辑草稿）由下面 switchGym 换名字，进行中的那场随它落盘
            const from = renamedFrom;
            const liveId = editingWorkoutId ? stashId : currentWorkout.id;
            moveGymRows(from, name, liveId, isCn ? `已改名为「${name}」` : `Renamed to "${name}"`);
            // 底稿眉批「在 X」记的也是馆名
            const renamePrefill = (w: WorkoutSession): WorkoutSession => ({
              ...w,
              exercises: (w.exercises ?? []).map(e => (e.prefillGym === renamedFrom ? { ...e, prefillGym: name } : e)),
            });
            if ((currentWorkout.exercises ?? []).some(e => e.prefillGym === renamedFrom)) {
              setCurrentWorkout(w => renamePrefill(w));
            }
          }
          // 开练前选馆：新建或改完哪个馆，就在这个馆开这一场（存完弹层会关，不开就等于白选了）。
          // gyms 是刚存的，context 还没刷新
          if (gymStart) {
            gymStart(name, gyms);
            if (!renamedFrom) toast(gymAsk.ask ? (isCn ? `已存「${name}」` : `Saved "${name}"`) : isCn ? `已存「${name}」，这场按它算` : `Saved "${name}" — this workout uses it`, 'success');
            return;
          }
          // 新的馆＝这场就用它；改的是今天这个馆＝没做完的组按新档案重新取整。别的馆只存档案，不动今天这场
          const today = (isNew && !gymManageOpen) || currentWorkout.gym === name || (!!renamedFrom && currentWorkout.gym === renamedFrom);
          if (today) {
            // 今天这场在被改名的馆：先换成新名字再交给 switchGym（同一个馆，不按「换馆」重挑底稿，只按新档案重新取整）
            // 排计划按行重铺，传原样的工作台（旧名的档案还在 context 里）
            const base = renamedFrom && currentWorkout.gym === renamedFrom && !planMode ? { ...currentWorkout, gym: name } : currentWorkout;
            setCurrentWorkout(moveBenchGym(
              renamedFrom && !planMode ? { ...base, exercises: (base.exercises ?? []).map(e => (e.prefillGym === renamedFrom ? { ...e, prefillGym: name } : e)) } : base,
              name, gyms,
            ));
            window.setTimeout(() => workoutCtx.persistCurrentWorkout(), 0);
          }
          if (renamedFrom) return;
          if (planMode || (isNew && gymManageOpen)) {
            toast(isCn ? `已存「${name}」` : `Saved "${name}"`, 'success');
            return;
          }
          toast(
            isCn
              ? isNew
                ? `已存「${name}」，这场按它算`
                : today
                  ? `「${name}」改好了：没做完的组按新档案重新取整`
                  : `「${name}」改好了（今天不在这个馆，不影响这场）`
              : isNew
                ? `Saved "${name}" — this workout uses it`
                : today
                  ? `"${name}" updated — unfinished sets re-rounded`
                  : `"${name}" updated (not today's gym, this workout is unaffected)`,
            'success',
          );
        }}
      />

      {activeTab !== 'new' && (
        <TabNavigation
          activeTab={activeTab}
          onTabChange={setActiveTab}
          lang={lang}
          resume={inProgress}
          onStartWorkout={() =>
            // 有进行中的训练：FAB 就是「回到训练」（workbench-not-restored），过期了的先收尾再开新的（resumeOrStart）。
            // 先选馆再开练（startAtGym）。进页后【不】自动弹添加动作弹层：空白页现在先问「今天练哪里」
            // （BodyPartPicker），选完即作为训练名称，再进正常的添加动作流程。
            resumeOrStart(() => startAtGym(() => workoutCtx.createNewWorkout()))
          }
          onStartWorkoutWithPart={(partKey, title) => resumeOrStart(() => {
            // §12.4 印谱扇开：一笔完成「开练 + 选部位」。
            // 部位印 → 标题已定，进页后 120ms 自动弹动作弹层（pendingScrollToPicker）；
            // 「制」 → 不填名，进页聚焦标题（partPrechosenId 抑制页内印谱再问一遍）。
            // 同样先选馆，选好再开
            const focus = partKey !== 'other' ? bodyPartTagFor(partKey) : null;
            startAtGym(
              () => ({ ...workoutCtx.createNewWorkout(), ...(title ? { title } : {}), ...(focus ? { focusPart: focus } : {}) }),
              w => {
                if (partKey === 'other') setPartPrechosenId(w.id);
                if (partKey !== 'other') {
                  // 选的是「胸」印 → 弹层打开时直接停在胸部那一栏
                  pendingFocusPartRef.current = bodyPartTagFor(partKey);
                  setPendingScrollToPicker(true);
                }
              },
            );
          })}
        />
      )}

      {/* 刊末页 —— §9：非 PR 日也必须有收尾。90% 的训练不刷 PR，
          只为 PR 设计仪式是原方案最大的功能性空白。 */}
      <WorkoutColophon
        open={!!colophon}
        lang={lang}
        issueNo={colophon?.issueNo ?? 1}
        title={colophon?.title ?? ''}
        dateISO={colophon?.dateISO ?? new Date().toISOString()}
        exerciseCount={colophon?.exerciseCount ?? 0}
        setCount={colophon?.setCount ?? 0}
        durationMin={colophon?.durationMin ?? null}
        volumeKg={colophon?.volumeKg ?? 0}
        stamps={colophon?.stamps ?? []}
        extraCount={colophon?.extraCount ?? 0}
        vsLast={colophon?.vsLast ?? []}
        onDone={dismissColophon}
      />
      {undoBusy && createPortal(<div className="fixed inset-0 z-undo-shield" data-undo-ignore data-testid="undo-shield" aria-hidden />, document.body)}
    </div>
  );
};

// 把 useTheme 挂在最外层，确保系统颜色方案监听始终活跃
const ThemeRoot: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  useTheme();
  return <>{children}</>;
};

const AppWithProviders: React.FC = () => (
  <ThemeRoot>
    <AvatarProvider>
      <UserSettingsProvider>
        <WorkoutProvider>
          <GoalsProvider>
            <ScheduleProvider>
              <AppWithAuth />
            </ScheduleProvider>
          </GoalsProvider>
        </WorkoutProvider>
      </UserSettingsProvider>
    </AvatarProvider>
  </ThemeRoot>
);

export default AppWithProviders;
