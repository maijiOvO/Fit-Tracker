import React, { lazy, Suspense, useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { DateTimePicker } from './DateTimePicker';
import { SetCapsule } from './SetCapsule';
import {
  Trophy, PlusCircle, Plus, Trash2, Edit2,
  Scale, TrendingUp, History, ChevronDown, ChevronUp,
  Clock, CalendarCheck
} from 'lucide-react';
import { Language, WeightEntry } from '../../types';
import { translations } from '../../translations';
import { formatBodyWeight, plural, unitText } from '../utils/format';
import { CHART_RANGES, rangeLabel, shortDate } from '../utils/liftDisplay';
import { type ChartRange, type LiftSummary } from '../utils/liftHistory';
import { liftGroupOf } from '../utils/partGroup';
import { mergeOverride } from '../utils/exerciseOverride';
import { DEFAULT_EXERCISES } from '../constants/exercises';
import { LiftList } from './LiftList';
import { FeaturedLifts } from './FeaturedLifts';
import { dropResume, LiftDetailSheet } from './LiftDetailSheet';
import { TimelineView, type TimelineGranularity } from './TimelineView';
import { useUserSettingsContext } from '../contexts/UserSettingsContext';
import { useExercisePrefs } from '../contexts/ExercisePrefsContext';
import { useExerciseTimeEditor } from '../hooks/useExerciseTimeEditor';
import { useToday } from '../hooks/useToday';
import { storage } from '../../services/appStorage';
import { RestoreFromBackupLink } from './data/RestoreFromBackupLink';
import { weightBaseline, weightDelta } from '../utils/weightSummary';
import { useDoneWorkouts, useLiftSummaries } from '../hooks/useLiftSummaries';
import { useScheduleContext } from '../contexts/ScheduleContext';
import { dateFormat } from '../utils/dateUtils';
import { useWorkoutContext } from '../contexts/WorkoutContext';
import { DASHBOARD_VIEW_KEY } from '../utils/timelineFocus';
import { useLocalDataHealth } from '../hooks/useLocalDataHealth';
import { LocalLossCard, LocalReadErrorCard } from './data/LocalDataCards';

const WeightTrendChart = lazy(() => import('./LazyCharts').then(m => ({ default: m.WeightTrendChart })));

type DashboardView = 'timeline' | 'pr';
const GRANULARITY_STORAGE_KEY = 'fitlog_timeline_granularity';
const WEIGHT_RANGE_STORAGE_KEY = 'fitlog_weight_chart_range';

/** 必须由 App 注入的交互（依赖 Tab 切换、Modal、Workout 变更等） */
export interface DashboardActions {
  onStartNewWorkout: () => void;
  /** 回到进行中的训练 */
  onResumeWorkout: () => void;
  /** 结束进行中的训练（不问；口径同训练页的结束，见 useWorkoutMutations.handleFinish） */
  onEndInProgress: () => void;
  /** 放弃进行中的这场（记了组先确认） */
  onDiscardInProgress: () => void;
  /** 按今天的计划开练：和计划页「开始这次训练」同一条路（先选馆） */
  onStartScheduledSession: (scheduleId: string) => void;
  onEditWorkout: (workoutId: string, focusExerciseId?: string) => void;
  onDeleteWorkout: (workoutId: string) => void | Promise<void>;
  onMergeIntoPrevious: (workoutId: string) => void | Promise<void>;
  onCopyWorkoutToToday: (workoutId: string) => void | Promise<void>;
  onSaveWorkoutAsTemplate: (workoutId: string) => void | Promise<void>;
  /** 刚结束 10 分钟内的那场接回工作台（时间线长按菜单） */
  onResumeFinishedWorkout: (workoutId: string) => void;
  onDeleteExerciseRecord: (e: React.MouseEvent, workoutId: string, exerciseIds: string[]) => void;
  onDeleteWeightEntry: (e: React.MouseEvent, id: string) => void;
  onLogWeight: () => void;
  onEditWeight: (entry: WeightEntry) => void;
}

interface DashboardProps {
  selectedPRProject: string | null;
  setSelectedPRProject: (key: string | null) => void;
  chartMetricPreference: Record<string, string>;
  setChartMetricPreference: React.Dispatch<React.SetStateAction<Record<string, string>>>;
  actions: DashboardActions;
}

const Dashboard: React.FC<DashboardProps> = ({
  selectedPRProject,
  setSelectedPRProject,
  chartMetricPreference,
  setChartMetricPreference,
  actions,
}) => {
  const { lang, unit, weightEntries, appPrefs, changeAppPrefs } = useUserSettingsContext();
  const isCn = lang === Language.CN;
  const prefs = useExercisePrefs();
  /**
   * 进行中的那场（工作台里有动作、还没结束）：顶上单独一行，不进时间线。
   * 一组都没做完的空场（练到一半放弃留下的「N 动作 0 组」）也不进时间线 —— 它不是数据。
   */
  const { workouts, inProgress } = useDoneWorkouts();
  const { hydration } = useWorkoutContext();
  const health = useLocalDataHealth();
  // 视图模式：默认按时间线
  const [view, setView] = useState<DashboardView>(() => (storage.getItem(DASHBOARD_VIEW_KEY) === 'pr' ? 'pr' : 'timeline'));
  // 「按动作」的逐场数据：列表、详情、趋势图共用一份口径（见 utils/liftHistory；「我的」页也用同一个钩子）。
  // 「按时间」视图里只有开着的动作详情要它：没开就不算
  const lifts = useLiftSummaries(workouts, view === 'pr' || (!!selectedPRProject && selectedPRProject !== '__WEIGHT__'));
  // 「按动作」列表按部位分组：动作定义叠上覆盖层（改过的部位按改后的算），从库里删掉的动作历史还在、照样归组
  const { customExercises, exerciseOverrides, customTags } = prefs;
  const liftGroup = useMemo(() => {
    const defs = new Map([...DEFAULT_EXERCISES, ...customExercises].map(d => [d.id, d]));
    return (l: LiftSummary) =>
      liftGroupOf(l.stableId, id => {
        const d = defs.get(id);
        return d && mergeOverride(d, exerciseOverrides[id]);
      }, customTags);
  }, [customExercises, exerciseOverrides, customTags]);
  const openLift =
    selectedPRProject && selectedPRProject !== '__WEIGHT__'
      ? lifts.find(l => l.key === selectedPRProject) ?? null
      : null;
  // 选中的动作已经没有记录了（删光、那一场被接回工作台）：选中值当场清掉。详情开不开只由 lifts.find 推导，
  // 不清的话这个动作以后再有记录（撤销、再练一次），详情会自己弹出来。'__WEIGHT__' 是体重卡的展开，不归这里管；
  // 还在读库时 lifts 是空的，别误清。动作还在时不动（审查 B5：编辑回来详情还开着）
  useEffect(() => {
    if (hydration !== 'ready' || !selectedPRProject || selectedPRProject === '__WEIGHT__' || openLift) return;
    dropResume();
    setSelectedPRProject(null);
  }, [selectedPRProject, openLift, hydration]);
  const { updateExerciseTime } = useExerciseTimeEditor();
  // 今天排了还没练的计划（审查 D6）：没有进行中的训练时，首页顶上直接给开练入口
  const { schedulesByDate } = useScheduleContext();
  // 跨过零点要换成新一天的计划：渲染时现取 new Date() 不够，过零点时首页不一定重渲染（审查 C78）
  const todayKey = useToday();
  const todayPlans = inProgress ? [] : schedulesByDate(todayKey).filter(s => s.status === 'planned');

  const renderSetCapsule = useCallback(
    // setIdx 是这一组在它所在列表里的下标：组号显示 setIdx + 1（set-number-all-one：以前写死 0，全是「1」）
    (s: any, exerciseName: string, setIdx = 0) => (
      <SetCapsule
        key={`${s.id ?? 'set'}-${setIdx}`}
        set={s}
        setIdx={setIdx}
        activeMetrics={prefs.getActiveMetrics(exerciseName)}
        unit={unit}
        lang={lang}
        readOnly
        onUpdate={() => {}}
        onRemove={() => {}}
      />
    ),
    [prefs, unit, lang],
  );

  const [weightRange, setWeightRange] = useState<ChartRange>(() => {
    const saved = storage.getItem(WEIGHT_RANGE_STORAGE_KEY);
    return saved && (CHART_RANGES as string[]).includes(saved) ? (saved as ChartRange) : '3m';
  });
  useEffect(() => {
    storage.setItem(WEIGHT_RANGE_STORAGE_KEY, weightRange);
  }, [weightRange]);
  const [granularity, setGranularity] = useState<TimelineGranularity>(() => {
    const saved = storage.getItem(GRANULARITY_STORAGE_KEY);
    return saved === 'day' || saved === 'week' || saved === 'month' || saved === 'year' ? saved : 'day';
  });
  useEffect(() => {
    storage.setItem(DASHBOARD_VIEW_KEY, view);
  }, [view]);
  useEffect(() => {
    storage.setItem(GRANULARITY_STORAGE_KEY, granularity);
  }, [granularity]);

  const [exerciseTimeEdit, setExerciseTimeEdit] = useState<{
    workoutId: string;
    exerciseId: string;
    initial: Date;
  } | null>(null);

  const weightSummary = useMemo(() => {
    const s = weightBaseline(weightEntries);
    if (!s) return null;
    const d = weightDelta(weightEntries, unit);
    return {
      value: formatBodyWeight(s.latest.weight, unit),
      delta: d?.text ?? null,
      days: d?.days ?? 30,
    };
  }, [weightEntries, unit]);

  // 本机数据读不出：数据还在库里，不能显示成全新用户的空状态（上架审查 C14）
  if (health.readFailing || hydration === 'error') {
    return (
      <div className="space-y-4 anim-tab-enter">
        {health.loss && <LocalLossCard loss={health.loss} isCn={isCn} />}
        <LocalReadErrorCard isCn={isCn} />
      </div>
    );
  }
  // 还在读：留空，不闪「还没有训练记录」
  if (hydration === 'loading') return <div className="min-h-[60vh]" data-testid="dashboard-loading" />;

  // 进行中的训练要能接回去：哪怕还没有任何历史，也别落到空状态页（那里没有「进行中」那一行）
  if (workouts.length === 0 && weightEntries.length === 0 && !inProgress && todayPlans.length === 0) {
    // 本机数据不见了（上架审查 C12）：给丢失卡和恢复入口，不是新用户的空状态
    if (health.loss) {
      return (
        <div className="space-y-4 anim-tab-enter">
          <LocalLossCard loss={health.loss} isCn={isCn} />
          <button onClick={actions.onStartNewWorkout} className="ui-btn-secondary w-full flex items-center justify-center gap-2 px-6 py-3">
            <PlusCircle size={22} strokeWidth={1.75} />
            {translations.newWorkout[lang]}
          </button>
        </div>
      );
    }
    return (
      <div className="flex flex-col items-center justify-center min-h-[60vh] text-center p-6 anim-tab-enter">
        <div className="bg-accent-soft p-8 rounded-control mb-8">
          <Trophy size={64} className="text-accent" strokeWidth={1.75} />
        </div>
        <h2 className="font-display text-display-sm text-primary mb-3">
          {translations.dashboardEmptyTitle[lang]}
        </h2>
        <button onClick={actions.onStartNewWorkout} className="ui-btn-secondary flex items-center gap-2 px-6 py-3">
          <PlusCircle size={22} strokeWidth={1.75} />
          {translations.newWorkout[lang]}
        </button>
        {/* 体重卡在完整视图里，空首页原来连唯一的「记录体重」入口一起挡掉了（审查 C73）；记下第一笔就切到完整视图。
            次要样式的文字按钮：一屏一个主操作。aria-label 和体重卡上那颗逐字相同 */}
        <button
          type="button"
          onClick={actions.onLogWeight}
          aria-label={lang === Language.CN ? '记录体重' : 'Log weight'}
          className="mt-6 min-h-[44px] flex items-center gap-2 text-secondary text-small px-3 rounded-control active:bg-inset"
        >
          <Scale size={16} strokeWidth={1.75} className="text-accent" />
          {lang === Language.CN ? '记录体重' : 'Log weight'}
        </button>
        <RestoreFromBackupLink />
      </div>
    );
  }

  const inProgressDone = inProgress
    ? inProgress.exercises.reduce((n, ex) => n + ex.sets.filter(s => !s.ghost).length, 0)
    : 0;

  return (
    <div className="space-y-5 anim-tab-enter">
      {health.loss && <LocalLossCard loss={health.loss} isCn={isCn} />}
      {/* 进行中的训练（workbench-not-restored）：练到一半出来看一眼，从这里接回去 */}
      {inProgress && (
        <div className="ui-card flex items-stretch overflow-hidden shadow-[inset_4px_0_0_var(--text-primary)]" data-testid="in-progress">
          <button
            type="button"
            onClick={actions.onResumeWorkout}
            className="flex-1 min-w-0 min-h-[56px] px-4 flex items-center gap-3 text-left active:bg-card-hover"
          >
            <span className="w-2 h-2 rounded-full bg-accent animate-pulse flex-shrink-0" aria-hidden />
            <span className="flex-1 min-w-0">
              <span className="block text-label font-semibold text-accent">{isCn ? '进行中' : 'In progress'}</span>
              <span className="block font-semibold text-primary truncate">
                {inProgress.title || (isCn ? '未命名训练' : 'Untitled workout')}
                <span className="font-mono text-label text-tertiary tabular-nums ml-2">
                  {inProgress.exercises.length} {isCn ? '动作' : 'ex.'} · {inProgressDone} {isCn ? '组' : plural(inProgressDone, 'set')}
                </span>
              </span>
            </span>
            <span className="text-small font-bold text-accent whitespace-nowrap">{isCn ? '回到训练 ›' : 'Resume ›'}</span>
          </button>
          <button
            type="button"
            onClick={actions.onDiscardInProgress}
            aria-label={isCn ? '放弃这场' : 'Discard workout'}
            className="px-3 border-l border-divider text-small font-medium text-tertiary active:bg-card-hover whitespace-nowrap"
            data-testid="in-progress-discard"
          >
            {isCn ? '放弃' : 'Discard'}
          </button>
          <button
            type="button"
            onClick={actions.onEndInProgress}
            className="px-4 border-l border-divider text-small font-semibold text-secondary active:bg-card-hover whitespace-nowrap"
            data-testid="in-progress-end"
          >
            {isCn ? '结束' : 'End'}
          </button>
        </div>
      )}

      {todayPlans.map(s => (
        <button
          key={s.id}
          type="button"
          onClick={() => actions.onStartScheduledSession(s.id)}
          className="ui-card w-full min-h-[56px] px-4 flex items-center gap-3 text-left active:bg-card-hover"
          data-testid="today-plan"
        >
          <CalendarCheck size={16} strokeWidth={2} className="text-accent flex-shrink-0" />
          <span className="flex-1 min-w-0">
            <span className="block text-label font-semibold text-accent">{isCn ? '今天的计划' : "Today's plan"}</span>
            <span className="block font-semibold text-primary truncate">
              {s.title || (isCn ? '未命名训练' : 'Untitled workout')}
              <span className="font-mono text-label text-tertiary tabular-nums ml-2">
                {s.exercises.length} {isCn ? '动作' : 'ex.'}
              </span>
            </span>
          </span>
          <span className="text-small font-bold text-accent whitespace-nowrap">{isCn ? '开始 ›' : 'Start ›'}</span>
        </button>
      ))}

      {/* 体重：单行摘要，点击展开趋势 */}
      <div className="ui-card px-4 py-3">
        <div
          className="flex items-center gap-3 cursor-pointer min-h-[44px]"
          onClick={() => setSelectedPRProject(selectedPRProject === '__WEIGHT__' ? null : '__WEIGHT__')}
        >
          <Scale size={16} strokeWidth={2} className="text-accent flex-shrink-0" />
          <div className="flex-1 min-w-0 flex items-baseline gap-2 flex-wrap">
            <span className="font-mono font-bold text-lg text-primary tabular-nums">
              {weightSummary?.value ?? '--'}
            </span>
            <span className="text-xs text-tertiary uppercase tracking-wider">{unitText(unit)}</span>
            {weightSummary?.delta && (
              <span
                data-testid="weight-delta-30d"
                // 涨跌不上色：增肌期体重涨是好事，用「警告」色等于替用户下了判断；方向由正负号说明（2026-10-22 颜色审查）
                className="text-xs font-semibold tabular-nums text-secondary"
              >
                {weightSummary.delta} {unitText(unit)}
                <span className="text-tertiary font-normal ml-0.5">
                  {lang === Language.CN ? `· ${weightSummary.days}天` : `· ${weightSummary.days}d`}
                </span>
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              actions.onLogWeight();
            }}
            // 次要样式：首页的实心按钮只留右下角的「开练」（2026-10-22 界面审查：一屏一个主操作）
            className="w-10 h-10 flex items-center justify-center bg-btn text-accent border border-divider rounded-control active:scale-press-sm"
            aria-label={lang === Language.CN ? '记录体重' : 'Log weight'}
          >
            <Plus size={18} strokeWidth={2} />
          </button>
          <span className="text-tertiary flex-shrink-0">
            {selectedPRProject === '__WEIGHT__' ? <ChevronUp size={18} /> : <ChevronDown size={18} />}
          </span>
        </div>

        {selectedPRProject === '__WEIGHT__' && (
          <div className="border-t border-divider mt-5 pt-5">
            <div className="flex items-center justify-between gap-2 mb-3">
              <p className="ui-section-label flex items-center gap-2">
                <TrendingUp size={12} strokeWidth={1.75} />
                {translations.weightTrend[lang]}
              </p>
              <div className="flex gap-0.5 bg-inset rounded-control p-0.5" role="group">
                {CHART_RANGES.map(r => (
                  <button
                    key={r}
                    type="button"
                    onClick={() => setWeightRange(r)}
                    className={`tap-44 px-2 py-1 rounded-chip text-xs font-semibold tabular-nums ${r === weightRange ? 'seg-on' : 'text-tertiary'}`}
                    aria-pressed={r === weightRange}
                  >
                    {rangeLabel(r, isCn)}
                  </button>
                ))}
              </div>
            </div>
            <Suspense fallback={<div className="h-[200px]" />}>
              <WeightTrendChart weightEntries={weightEntries} range={weightRange} lang={lang} unit={unit} />
            </Suspense>

            <WeightHistoryList
              entries={weightEntries}
              onEdit={actions.onEditWeight}
              onDelete={actions.onDeleteWeightEntry}
            />
          </div>
        )}
      </div>

      {/* 视图切换：按时间 / 按动作 PR。
          做成页内标签（底下一条线、选中项下划线），不再是一张卡里的分段切换：
          原来这里和下面的天 / 周 / 月 / 年是两张一模一样的灰卡，列表前先叠三块卡，
          两层切换也看不出谁管谁（2026-10-22 界面审查：卡片套卡片）。
          下划线取 --accent-text：浅色的青 / 橙 / 浅蓝填充色在白底上不到 3:1，当唯一的选中标记不够。 */}
      {/* flex-wrap：英文 / 大字号下放不下时天周月年整组掉到第二行靠右，不出屏（审查 i18n-settings#4） */}
      <div className="flex flex-wrap items-stretch border-b border-divider">
        <button
          type="button"
          onClick={() => setView('timeline')}
          aria-pressed={view === 'timeline'}
          className={`min-h-[44px] px-3 -mb-px flex items-center justify-center gap-2 border-b-2 text-small font-bold transition-ui ${
            view === 'timeline'
              ? 'border-[color:var(--accent-text)] text-primary [&>svg]:text-accent'
              : 'border-transparent text-tertiary hover:text-primary'
          }`}
        >
          <Clock size={14} strokeWidth={2} />
          <span>{lang === Language.CN ? '按时间' : 'Timeline'}</span>
        </button>
        <button
          type="button"
          onClick={() => setView('pr')}
          aria-pressed={view === 'pr'}
          className={`min-h-[44px] px-3 -mb-px flex items-center justify-center gap-2 border-b-2 text-small font-bold transition-ui ${
            view === 'pr'
              ? 'border-[color:var(--accent-text)] text-primary [&>svg]:text-accent'
              : 'border-transparent text-tertiary hover:text-primary'
          }`}
        >
          <Trophy size={14} strokeWidth={2} />
          <span>{lang === Language.CN ? '按动作' : 'By exercise'}</span>
        </button>
        {/* 天 / 周 / 月 / 年只管「按时间」，和标签同一行：列表前少叠一层控件 */}
        {view === 'timeline' && workouts.length > 0 && (
          <div className="ml-auto shrink-0 self-center flex gap-0.5 p-0.5 bg-inset rounded-control" role="group" data-testid="timeline-granularity">
            {([
              ['day', '天', 'D'],
              ['week', '周', 'W'],
              ['month', '月', 'M'],
              ['year', '年', 'Y'],
            ] as const).map(([g, cn, en]) => (
              <button
                key={g}
                type="button"
                onClick={() => setGranularity(g)}
                aria-pressed={g === granularity}
                className={`tap-44 w-8 min-h-[30px] rounded-chip text-xs font-bold ${g === granularity ? 'seg-on' : 'text-secondary'}`}
              >
                {isCn ? cn : en}
              </button>
            ))}
          </div>
        )}
      </div>

      {view === 'timeline' && (
        <TimelineView
          lang={lang}
          workouts={workouts}
          granularity={granularity}
          renderSetCapsule={renderSetCapsule}
          onEditWorkout={actions.onEditWorkout}
          onDeleteWorkout={actions.onDeleteWorkout}
          onMergeIntoPrevious={actions.onMergeIntoPrevious}
          onCopyToToday={actions.onCopyWorkoutToToday}
          onSaveAsTemplate={id => void actions.onSaveWorkoutAsTemplate(id)}
          onResumeFinished={actions.onResumeFinishedWorkout}
        />
      )}

      {/* 按动作：列表 + 详情 */}
      {view === 'pr' && (
        <FeaturedLifts
          lifts={lifts}
          chosen={appPrefs.featuredLifts}
          onChange={ids => changeAppPrefs({ featuredLifts: ids })}
          mode={appPrefs.featuredMode}
          onModeChange={m => changeAppPrefs({ featuredMode: m })}
          onOpen={setSelectedPRProject}
          getActiveMetrics={prefs.getActiveMetrics}
          weightEntries={weightEntries}
          lang={lang}
          unit={unit}
        />
      )}

      {view === 'pr' && (
        <LiftList
          lifts={lifts}
          lang={lang}
          unit={unit}
          starred={prefs.starredExercises}
          onToggleStar={prefs.toggleStarExercise}
          onOpen={setSelectedPRProject}
          getActiveMetrics={prefs.getActiveMetrics}
          groupOf={liftGroup}
          groupName={g => (g ? prefs.getTagName(g) : isCn ? '其他' : 'Other')}
        />
      )}

      <LiftDetailSheet
        lift={openLift}
        onClose={() => setSelectedPRProject(null)}
        lang={lang}
        unit={unit}
        activeMetrics={openLift ? prefs.getActiveMetrics(openLift.baseName) : []}
        metric={openLift ? chartMetricPreference[openLift.key] : undefined}
        onMetricChange={m => openLift && setChartMetricPreference(prev => ({ ...prev, [openLift.key]: m }))}
        onEditExerciseTime={(workoutId, exerciseId, initial) => setExerciseTimeEdit({ workoutId, exerciseId, initial })}
        // 详情不关（审查 B5）：改完回到首页，详情还开着、停在原处；编辑页滚到这个动作
        onEditWorkout={actions.onEditWorkout}
        onDeleteRecord={actions.onDeleteExerciseRecord}
      />

      <DateTimePicker
        timeOnly
        isOpen={!!exerciseTimeEdit}
        lang={lang}
        initialDate={exerciseTimeEdit?.initial}
        onClose={() => setExerciseTimeEdit(null)}
        onConfirm={async (date) => {
          if (!exerciseTimeEdit) return;
          await updateExerciseTime(
            exerciseTimeEdit.workoutId,
            exerciseTimeEdit.exerciseId,
            date.toISOString(),
          );
          setExerciseTimeEdit(null);
        }}
      />

    </div>
  );
};

/** 体重记录先挂这么多条，滚到列表底再续一段（审查 scale-perf#3：五年每天一条是一千八百行、两万多个节点，展开就全挂） */
const PAGE_WEIGHTS = 30;

/** 体重卡展开后的记录列表：在自己的滚动框里分段挂载 */
function WeightHistoryList({
  entries,
  onEdit,
  onDelete,
}: {
  entries: WeightEntry[];
  onEdit: DashboardActions['onEditWeight'];
  onDelete: DashboardActions['onDeleteWeightEntry'];
}) {
  const { lang, unit } = useUserSettingsContext();
  const isCn = lang === Language.CN;
  // 日期走共用的 shortDate：不是今年的带年份（审查 C89），同年的和原来一样
  const time = dateFormat(isCn ? 'zh-CN' : 'en-US', { hour: '2-digit', minute: '2-digit' });
  const stamp = (iso: string) => {
    const d = new Date(iso);
    return `${shortDate(d.getTime(), isCn)} ${time.format(d)}`;
  };
  const [limit, setLimit] = useState(PAGE_WEIGHTS);
  const hasMore = entries.length > limit;
  const boxRef = useRef<HTMLDivElement>(null);
  const sentinelRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = sentinelRef.current;
    if (!hasMore || !el) return;
    // root 必须是这个 300px 的滚动框：按视口看，框里滚到底时哨兵可能一直在视口外，更早的记录就够不着了
    const io = new IntersectionObserver(
      es => {
        if (es.some(e => e.isIntersecting)) setLimit(n => n + PAGE_WEIGHTS);
      },
      { root: boxRef.current, rootMargin: '200px 0px' },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [hasMore, limit]);

  return (
    <div ref={boxRef} className="mt-6 space-y-3 max-h-[300px] overflow-y-auto custom-scrollbar pr-1 pt-4 border-t border-divider">
      <h4 className="ui-section-label flex items-center gap-2 mb-2">
        <History size={12} strokeWidth={1.75} />
        {isCn ? '体重记录' : 'Weight history'} ({entries.length})
      </h4>
      {entries.slice(0, limit).map(entry => (
        <div
          key={entry.id}
          className="bg-inset p-3 rounded-control flex justify-between items-center"
        >
          {/* 热区补到 44（tap-44）且两颗间隔 16px，补出来的热区才不互相盖住（审查 D13）；删错了用顶栏全局撤销 */}
          <div className="flex items-center gap-4">
            <button
              onClick={(e) => {
                e.stopPropagation();
                onEdit(entry);
              }}
              className="tap-44 p-2 text-accent bg-accent-soft rounded-chip hover:opacity-80 transition-opacity"
              aria-label={isCn ? '编辑' : 'Edit'}
            >
              <Edit2 size={12} strokeWidth={1.75} />
            </button>
            <button
              onClick={(e) => onDelete(e, entry.id)}
              className="tap-44 p-2 text-secondary bg-inset rounded-chip hover:opacity-80 transition-opacity"
              aria-label={isCn ? '删除' : 'Delete'}
            >
              <Trash2 size={12} strokeWidth={1.75} />
            </button>
            <span className="font-mono font-medium text-small text-primary tabular-nums ml-1">
              {formatBodyWeight(entry.weight, unit)}
              <span className="text-tertiary text-xs ml-1">{unitText(unit)}</span>
            </span>
          </div>
          <span className="text-xs text-tertiary">{stamp(entry.date)}</span>
        </div>
      ))}
      {hasMore && <div ref={sentinelRef} aria-hidden className="h-px" />}
    </div>
  );
}

export default Dashboard;
