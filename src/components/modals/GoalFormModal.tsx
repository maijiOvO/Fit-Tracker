import { useRef, useState } from 'react';
import { Trash2 } from 'lucide-react';
import { Goal, GoalMetric, GoalType, Language } from '../../../types';
import { translations } from '../../../translations';
import { FITLOG_SOLO_USER_ID } from '../../../services/fitlogSolo';
import { KG_TO_LBS } from '../../constants';
import { useGoalsContext, useUserSettingsContext } from '../../contexts';
import { useExercisePrefs } from '../../contexts/ExercisePrefsContext';
import { useLiftUnit } from '../../hooks/useLiftUnit';
import { buildGoal, canSaveGoal, draftOf, goalMetricsFor, targetFromShown, type GoalDraft } from '../../utils/goalProgress';
import { H, haptic } from '../../utils/haptics';
import { E1RM, latestGymView, type LiftSummary } from '../../utils/liftHistory';
import { formatLoad, metricLabel, trimNum } from '../../utils/liftDisplay';
import { latestByMetric } from '../../utils/measurementLog';
import { LiftPicker } from '../LiftPicker';
import { Modal, ModalFooter } from '../Modal';
import { Seg } from '../prefsRows';
import { ScrubNumber } from '../ScrubNumber';

const TYPE_LABEL = { weight: 'goalWeight', strength: 'goalStrength', frequency: 'goalFrequency', measure: 'goalMeasure' } as const;
const TYPES = Object.keys(TYPE_LABEL) as (keyof typeof TYPE_LABEL)[];
const PLACEHOLDER = {
  weight: 'goalLabelPlaceholderWeight',
  strength: 'goalLabelPlaceholderStrength',
  frequency: 'goalLabelPlaceholderFrequency',
  measure: 'goalLabelPlaceholderMeasure',
} as const;

/** 目标的类别名；没有入口的旧类型没有 */
export const goalTypeLabel = (type: GoalType, lang: Language): string | undefined =>
  type in TYPE_LABEL ? String(translations[TYPE_LABEL[type]][lang]) : undefined;

/** 力量目标比的那一项叫什么 */
export const goalMetricLabel = (metric: GoalMetric, lang: Language): string =>
  metric === 'e1rm' ? metricLabel(E1RM, lang) : String(translations[metric === 'reps' ? 'goalMostReps' : 'goalTopSet'][lang]);

const isLoad = (d: Pick<GoalDraft, 'type' | 'metric'>) => d.type === 'weight' || (d.type === 'strength' && d.metric !== 'reps');

/**
 * 新建和编辑目标的表单（goal 为 null ＝ 新建）。草稿在这里面；调用方每次打开换一个 key，所以打开就是干净的。
 * 当前值不用填：都从记录现算。几样要一起成立才存得下，所以是「填完点保存」，不是改一样存一样。
 * 删除在这里（浏览时卡上不放改东西的键），点了就删，删错了用顶栏的撤销。
 */
export function GoalFormModal({
  open,
  goal,
  lang,
  lifts,
  onClose,
}: {
  open: boolean;
  goal: Goal | null;
  lang: Language;
  lifts: LiftSummary[];
  onClose: () => void;
}) {
  const { saveGoal, deleteGoal } = useGoalsContext();
  const { unit, measurements } = useUserSettingsContext();
  const { canonicalLiftId, getActiveMetrics } = useExercisePrefs();
  const liftUnit = useLiftUnit();
  const [draft, setDraft] = useState(() => draftOf(goal));
  const [assist, setAssist] = useState((goal?.targetValue ?? 0) < 0);
  /** 上一次自动填进去的名字：名称还是它（没自己改过）时，换动作 / 换指标跟着换名 */
  const autoTitle = useRef<string | null>(null);
  /** 连点保存、退场中再点：只存一次 */
  const state = useRef<'idle' | 'saving' | 'saved'>('idle');
  const isCn = lang === Language.CN;

  const liftId = draft.type === 'strength' ? draft.lift : undefined;
  const whole = liftId ? lifts.find(l => l.ids.includes(canonicalLiftId(liftId)) || l.ids.includes(liftId)) : undefined;
  const view = whole && latestGymView(whole);
  const metrics = whole ? goalMetricsFor(whole, getActiveMetrics(whole.baseName)) : [];
  const metric = draft.metric ?? 'weight';
  /** 带号的动作比重量：辅助是负的、0 是自重 */
  const signedWeight = !!whole?.signed && draft.type === 'strength' && metric === 'weight';
  const load = isLoad(draft);
  const shownUnit = view ? liftUnit(view) : unit;
  const f = load && shownUnit === 'lbs' ? KG_TO_LBS : 1;
  const unitLabel = load
    ? shownUnit
    : draft.type === 'strength'
      ? translations.goalUnitReps[lang]
      : draft.type === 'frequency'
        ? translations.goalUnitPerWeek[lang]
        : (draft.measure?.unit ?? '');
  const sign = signedWeight && assist ? -1 : 1;

  const withTitle = (next: GoalDraft, name: string): GoalDraft => {
    const keep = !!next.title.trim() && next.title !== autoTitle.current;
    autoTitle.current = name;
    return keep ? next : { ...next, title: name };
  };
  const pickLift = (l: LiftSummary) => {
    const ms = goalMetricsFor(l, getActiveMetrics(l.baseName));
    const m = ms.includes(metric) ? metric : ms[0];
    // 重量和次数不是一种数：换过去目标值清掉
    const target = isLoad({ type: 'strength', metric: m }) === load ? draft.target : null;
    setDraft(withTitle({ ...draft, lift: l.stableId, metric: m, target }, l.key));
  };
  const commitTarget = (n: number | null) => {
    const prev = goal ? Math.abs(goal.targetValue) : undefined;
    setDraft({ ...draft, target: n == null ? null : load ? sign * targetFromShown(n, shownUnit, prev) : n });
  };
  const save = async () => {
    if (state.current !== 'idle' || !canSaveGoal(draft, signedWeight)) return;
    state.current = 'saving';
    await saveGoal(buildGoal(draft, goal, { id: Date.now().toString(), userId: FITLOG_SOLO_USER_ID, now: new Date().toISOString() }));
    state.current = 'saved';
    onClose();
  };

  const best = view?.best[metric]?.value;
  const measures = latestByMetric(measurements);
  return (
    <Modal
      isOpen={open}
      onClose={onClose}
      title={translations[goal ? 'goalEdit' : 'setGoal'][lang]}
      variant="sheet"
      dismissOnScrim={false}
      footer={
        <ModalFooter
          cancelLabel={translations.cancel[lang]}
          confirmLabel={translations.save[lang]}
          onCancel={onClose}
          onConfirm={save}
          confirmDisabled={!canSaveGoal(draft, signedWeight)}
          confirmTestId="goal-confirm"
        />
      }
    >
      <div className="space-y-4">
        <Seg
          opts={TYPES.map(v => ({ v, label: translations[TYPE_LABEL[v]][lang] }))}
          value={draft.type as keyof typeof TYPE_LABEL}
          // 各类的目标值不是一种数（kg、次、场）：换类别清掉
          onPick={type => type !== draft.type && setDraft({ ...draft, type, target: null })}
          testId="goal-type"
        />
        {draft.type === 'strength' && <LiftPicker lang={lang} lifts={lifts} picked={draft.lift} onPick={pickLift} />}
        {draft.type === 'strength' && metrics.length > 1 && (
          <div>
            <div className="text-label text-tertiary mb-1.5">{translations.goalCompare[lang]}</div>
            <Seg
              opts={metrics.map(v => ({ v, label: goalMetricLabel(v, lang) }))}
              value={metric}
              onPick={m => m !== metric && setDraft({ ...draft, metric: m, target: isLoad({ type: 'strength', metric: m }) === load ? draft.target : null })}
              testId="goal-metric"
            />
          </div>
        )}
        {draft.type === 'measure' && (
          <div>
            <div className="text-label text-tertiary mb-1.5">{translations.goalPickMeasure[lang]}</div>
            {measures.length === 0 ? (
              <p className="text-small text-secondary">{translations.goalNoMeasures[lang]}</p>
            ) : (
              <div className="flex flex-wrap gap-1.5">
                {measures.map(m => {
                  const on = draft.measure?.name.toLowerCase() === m.name.toLowerCase() && draft.measure.unit === m.unit;
                  return (
                    <button
                      key={m.name}
                      type="button"
                      onClick={() => setDraft(withTitle({ ...draft, measure: { name: m.name, unit: m.unit } }, m.name))}
                      aria-pressed={on}
                      className={`px-2.5 py-1 rounded-chip text-label font-medium ${on ? 'bg-accent-soft text-accent' : 'bg-inset text-secondary'}`}
                    >
                      {m.name}
                      {m.unit && <span className="ml-1 font-mono tabular-nums opacity-70">{m.unit}</span>}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}
        <input
          className="ui-input"
          value={draft.title}
          onChange={e => setDraft({ ...draft, title: e.target.value })}
          placeholder={translations[PLACEHOLDER[draft.type as keyof typeof PLACEHOLDER] ?? 'goalLabelPlaceholderStrength'][lang]}
          maxLength={40}
          enterKeyHint="done"
        />
        <div className="flex items-stretch gap-2">
          {signedWeight && (
            <Seg
              inline
              opts={[
                { v: 'assist', label: translations.goalAssist[lang] },
                { v: 'added', label: translations.goalAdded[lang] },
              ]}
              value={assist ? 'assist' : 'added'}
              onPick={v => {
                setAssist(v === 'assist');
                if (draft.target) setDraft({ ...draft, target: (v === 'assist' ? -1 : 1) * Math.abs(draft.target) });
              }}
              testId="goal-sign"
            />
          )}
          <label className="ledger-field flex-1 min-w-0 justify-start gap-3 px-4 py-3 bg-inset border border-divider rounded-control">
            <ScrubNumber
              value={draft.target == null ? null : Math.abs(draft.target) * f}
              onCommit={commitTarget}
              allowEmpty
              live
              min={0}
              max={1e5}
              decimals={load ? 2 : draft.type === 'measure' ? 1 : 0}
              steps={load ? [1, 5, 10, 50] : [1, 2, 5, 10]}
              placeholder={String(translations.target[lang])}
              ariaLabel={String(translations.target[lang])}
              fill
              className="flex-1"
              inputClassName="ledger-input text-left"
            />
            <span className="ledger-unit self-center">{unitLabel}</span>
          </label>
        </div>
        {best != null && (
          <p className="font-mono text-label text-tertiary tabular-nums">
            {/* 带号的动作 0 写成「自重」，后面不跟单位 */}
            {translations.goalNow[lang]} {signedWeight ? formatLoad(best, shownUnit, true, isCn) : trimNum(best * f)} {signedWeight && best === 0 ? '' : unitLabel}
          </p>
        )}
        {goal && (
          <button
            type="button"
            onClick={() => {
              haptic(H.tap);
              void deleteGoal(goal.id);
              onClose();
            }}
            className="tap-44 inline-flex items-center gap-1.5 text-small font-medium text-secondary active:opacity-60"
            data-testid="goal-delete"
          >
            <Trash2 size={14} strokeWidth={1.75} />
            {translations.goalDelete[lang]}
          </button>
        )}
      </div>
    </Modal>
  );
}
