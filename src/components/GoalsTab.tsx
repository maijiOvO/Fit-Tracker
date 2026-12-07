import { Fragment, useMemo, useState } from 'react';
import { Pencil, Plus } from 'lucide-react';
import { Goal, Language } from '../../types';
import { translations } from '../../translations';
import { useGoalsContext, useUserSettingsContext } from '../contexts';
import { useExercisePrefs } from '../contexts/ExercisePrefsContext';
import { useCardReorder } from '../hooks/useCardReorder';
import { useDoneWorkouts, useLiftSummaries } from '../hooks/useLiftSummaries';
import { useLiftUnit } from '../hooks/useLiftUnit';
import { useToday } from '../hooks/useToday';
import { goalProgress, goalView, orderGoals, type GoalView } from '../utils/goalProgress';
import { formatLoad, gymLabel, shortDate, toDisplay, trimNum } from '../utils/liftDisplay';
import { LongPressAffordance } from './LongPressAffordance';
import { GoalFormModal, goalMetricLabel, goalTypeLabel } from './modals/GoalFormModal';
import { ReorderStrip } from './ReorderStrip';

/**
 * 训练目标子页。卡上的数全是现算的（goalProgress.goalView）：记了一场、称了一次体重，卡自己就变。
 * 浏览时卡上只有「编辑」；改、删都在表单里。没达成过的可以长按拖着换顺序，达成过的沉到后面、新达成的在前。
 */
export function GoalsTab({ lang }: { lang: Language }) {
  const { goals } = useGoalsContext();
  const { unit, weightEntries, measurements, appPrefs, changeAppPrefs } = useUserSettingsContext();
  const { workouts } = useDoneWorkouts();
  const lifts = useLiftSummaries(workouts);
  const { canonicalLiftId } = useExercisePrefs();
  const liftUnit = useLiftUnit();
  // 跨过零点（周一那次尤其）重算「本周练了几场」
  const today = useToday();
  const isCn = lang === Language.CN;
  /** 开着的表单：n 每开一次加一，当 key 用（每次打开都是干净的草稿） */
  const [form, setForm] = useState<{ goal: Goal | null; n: number; open: boolean }>({ goal: null, n: 0, open: false });
  const openForm = (goal: Goal | null) => setForm(f => ({ goal, n: f.n + 1, open: true }));

  const views = useMemo(() => {
    const data = { lifts, workouts, weightEntries, measurements, canonical: canonicalLiftId, now: new Date() };
    return new Map(goals.map(g => [g.id, goalView(g, data)]));
    // today：日期变了要重算
  }, [goals, lifts, workouts, weightEntries, measurements, canonicalLiftId, today]);
  const { active, achieved } = orderGoals(goals, appPrefs.goalOrder, g => views.get(g.id)!.achievedAt);

  const reorder = useCardReorder({
    count: active.length,
    onReorder: (from, to) => {
      const ids = active.filter((_, i) => i !== from).map(g => g.id);
      ids.splice(to, 0, active[from].id);
      changeAppPrefs({ goalOrder: ids });
    },
  });

  const addButton = (
    <button
      onClick={() => openForm(null)}
      data-testid="goal-add"
      className="tap-44 flex-shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-control bg-btn text-primary border border-divider text-small font-medium active:scale-press-sm transition [&>svg]:text-accent"
    >
      <Plus size={16} strokeWidth={2} />
      {translations.setGoal[lang]}
    </button>
  );

  const card = (g: Goal, i: number | null) => {
    const v = views.get(g.id)!;
    const shown = shownOf(g, v, unit, liftUnit, lang);
    const progress = v.current == null ? null : goalProgress(v.current, v.start, g.targetValue);
    const meta = [
      goalTypeLabel(g.type, lang),
      g.type === 'strength' && g.metric ? goalMetricLabel(g.metric, lang) : null,
      g.type === 'measure' ? g.measure?.name : null,
      v.gym != null ? gymLabel(v.gym, isCn) : null,
      shown.start != null ? `${translations.goalStart[lang]} ${shown.start}` : null,
    ].filter(Boolean);
    return (
      <div
        key={g.id}
        ref={i == null ? undefined : reorder.itemRef(i)}
        className={`relative ui-card p-4 space-y-3${i == null ? '' : ' touch-pan-y select-none'}${i != null && reorder.draggingIdx === i ? ' reorder-lifted' : ''}`}
        {...(i == null ? {} : reorder.handleProps(i))}
        data-testid="goal-card"
      >
        {i != null && (
          <LongPressAffordance
            active={reorder.pressingIdx === i}
            hint={reorder.hintingIdx === i}
            label={translations.goalDrag[lang]}
            hintLabel={translations.goalDragHint[lang]}
            drawMs={reorder.drawMs}
            placement="down"
          />
        )}
        <div className="flex items-start gap-2">
          <h3 className="flex-1 min-w-0 title-face text-h2 text-primary leading-tight break-words">{g.title || translations.goalUntitled[lang]}</h3>
          {v.done && (
            <span
              className="flex-shrink-0 text-micro font-bold px-1.5 py-0.5 rounded-chip bg-chalk text-on-chalk border border-on-chalk tabular-nums"
              data-testid="goal-done"
            >
              {v.achievedAt == null ? translations.goalWeekDone[lang] : `${translations.goalAchieved[lang]} ${shortDate(v.achievedAt, isCn)}`}
            </span>
          )}
        </div>
        <div className="flex items-baseline gap-2">
          <span className="font-mono font-medium text-data-lg text-primary tabular-nums">
            {shown.current ?? '—'} / {shown.target}
          </span>
          <span className="text-label text-tertiary">{shown.unit}</span>
        </div>
        {/* 进度按「起点 → 目标」算：减重（80 → 75）刚建是 0，不是一建就满 */}
        {progress != null && (
          <div className="h-1.5 bg-inset rounded-full overflow-hidden">
            <div className="h-full bg-accent transition-ui duration-base rounded-full" style={{ width: `${progress * 100}%` }} />
          </div>
        )}
        {v.missing ? (
          <p className="text-small text-secondary" data-testid="goal-lift-missing">
            {translations.goalNeedsReset[lang]}
          </p>
        ) : (
          v.current == null && <p className="text-small text-secondary">{translations.goalNoRecord[lang]}</p>
        )}
        <div className="flex items-center gap-2">
          <span className="flex-1 min-w-0 truncate font-mono text-label text-tertiary tabular-nums">{meta.join(' · ')}</span>
          <button
            type="button"
            onClick={() => openForm(g)}
            className="tap-44 inline-flex items-center gap-1 px-2 text-small font-medium text-secondary active:opacity-60"
            data-testid="goal-edit"
          >
            <Pencil size={14} strokeWidth={2} />
            {translations.edit[lang]}
          </button>
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-3 anim-tab-enter" data-testid="goals-view">
      {/* 标题不写：上面的子页标签已经是「训练目标」。添加用次要样式，实色 ＋ 只留给右下角开练 */}
      <div className="flex justify-end">{addButton}</div>
      {goals.length === 0 && (
        <div className="ui-card p-6 text-center text-tertiary text-small" data-testid="goals-empty">
          {translations.goalEmpty[lang]}
        </div>
      )}
      <ReorderStrip strip={reorder.strip} rows={active.map(g => ({ kind: 'item' as const, label: g.title || translations.goalUntitled[lang] }))} />
      {active.map((g, i) => card(g, i))}
      {achieved.map(g => card(g, null))}
      <Fragment key={form.n}>
        <GoalFormModal open={form.open} goal={form.goal} lang={lang} lifts={lifts} onClose={() => setForm(f => ({ ...f, open: false }))} />
      </Fragment>
    </div>
  );
}

/**
 * 卡上写出来的数和单位：重量按这台器械的单位（没有自己单位的跟顶栏），体重跟顶栏；带号的动作写成 −20 / 自重 / +10。
 * 目标值留两位小数（1.25 的片子不被抹掉），其余一位。
 */
function shownOf(
  g: Goal,
  v: GoalView,
  unit: 'kg' | 'lbs',
  liftUnit: ReturnType<typeof useLiftUnit>,
  lang: Language,
): { current: string | null; target: string; start: string | null; unit: string } {
  const isCn = lang === Language.CN;
  const plain = (unitLabel: string) => ({
    current: v.current == null ? null : trimNum(v.current),
    target: trimNum(g.targetValue),
    start: v.start == null ? null : trimNum(v.start),
    unit: unitLabel,
  });
  if (g.type === 'frequency') return { ...plain(String(translations.goalUnitPerWeek[lang])), start: null };
  if (g.type === 'measure') return plain(g.measure?.unit ?? '');
  if (g.type === 'strength' && g.metric === 'reps') return plain(String(translations.goalUnitReps[lang]));
  if (g.type !== 'weight' && g.type !== 'strength') return { ...plain(''), start: null };
  const u = v.lift ? liftUnit(v.lift) : unit;
  const signed = !!v.lift?.signed && g.metric === 'weight';
  const fmt = (kg: number, digits: number) => (signed ? formatLoad(kg, u, true, isCn) : trimNum(toDisplay('weight', kg, u), digits));
  return {
    current: v.current == null ? null : fmt(v.current, 1),
    target: fmt(g.targetValue, 2),
    start: v.start == null ? null : fmt(v.start, 1),
    unit: u,
  };
}
