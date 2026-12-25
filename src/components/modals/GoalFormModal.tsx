import { useRef, useState } from 'react';
import { ChevronRight, Trash2 } from 'lucide-react';
import { Goal, GoalMetric, GoalType, Language } from '../../../types';
import { translations } from '../../../translations';
import { FITLOG_SOLO_USER_ID } from '../../../services/fitlogSolo';
import { KG_TO_LBS } from '../../constants';
import { useGoalsContext, useUiOverlay, useUserSettingsContext } from '../../contexts';
import { useSave } from '../../hooks/useSave';
import { useExercisePrefs } from '../../contexts/ExercisePrefsContext';
import { useLibraryLift } from '../../hooks/useLibraryLift';
import {
  autoGoalTitle,
  buildGoal,
  canSaveGoal,
  draftOf,
  followTitle,
  goalMetricsFor,
  goalMetricsForUnlogged,
  isLangAutoTitle,
  targetFromShown,
  type GoalDraft,
  latestMeasure,
  latestOf,
} from '../../utils/goalProgress';
import { H, haptic } from '../../utils/haptics';
import { E1RM, latestGymView, type LiftSummary } from '../../utils/liftHistory';
import { formatLoad, metricLabel, trimNum } from '../../utils/liftDisplay';
import { latestByMetric, sameUnit } from '../../utils/measurementLog';
import { Modal, ModalFooter } from '../Modal';
import { Seg } from '../prefsRows';
import { ScrubNumber } from '../ScrubNumber';
import { UnitKey } from '../UnitKey';
import { NAME_MAX, unitText } from '../../utils/format';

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
 * 名字自动带（goalProgress.autoGoalTitle），没自己改过就跟着类别、动作、哪一项换。
 * 力量绑哪个动作不在这里挑：点那一行，调用方打开「添加动作」那套选择器（onPickLift），选回来的是稳定键。
 * 动作库里的都能绑，没练过的也行 —— 那时没有「现在」，可比的项、带不带号从动作定义取。
 * 删除在这里（浏览时卡上不放改东西的键），删前确认（规则 1）。
 */
export function GoalFormModal({
  open,
  goal,
  lang,
  lifts,
  onPickLift,
  onClose,
}: {
  open: boolean;
  goal: Goal | null;
  lang: Language;
  lifts: LiftSummary[];
  /** 打开选择器；current 是眼下绑着的稳定键，选好了回 onPicked */
  onPickLift: (current: string | undefined, onPicked: (key: string) => void) => void;
  onClose: () => void;
}) {
  const { saveGoal, deleteGoal } = useGoalsContext();
  const { confirmDelete } = useUiOverlay();
  const { unit, measurements, weightEntries } = useUserSettingsContext();
  const { canonicalLiftId, getActiveMetrics } = useExercisePrefs();
  const libraryLiftOf = useLibraryLift();
  const autoNames = { weight: String(translations.goalWeight[lang]), frequency: String(translations.goalAutoFrequency[lang]) };
  /** 绑的动作：练过的看记录（whole），没练过的看动作库；两头都没有＝还没绑上 */
  const boundOf = (key: string | undefined) => {
    const whole = key ? lifts.find(l => l.ids.includes(canonicalLiftId(key)) || l.ids.includes(key)) : undefined;
    if (whole) return { whole, name: whole.key, signed: whole.signed, metrics: goalMetricsFor(whole, getActiveMetrics(whole.baseName)) };
    const lib = key ? libraryLiftOf(key) : undefined;
    return { whole, name: lib?.label, signed: !!lib?.signed, metrics: lib ? goalMetricsForUnlogged(lib.metrics, lib.signed) : [] };
  };
  const autoOf = (d: GoalDraft) => autoGoalTitle(d, d.type === 'strength' ? boundOf(d.lift).name : undefined, autoNames);
  // 体重 / 每周场数没自己起过名的存的是空：表单里先填当前语言的自动名，存的时候没改就仍存空
  const [draft, setDraft] = useState(() => {
    const d = draftOf(goal, autoNames.weight);
    return d.title ? d : { ...d, title: autoOf(d) };
  });
  const [assist, setAssist] = useState((goal?.targetValue ?? 0) < 0);
  const run = useSave();
  /** 存过了：弹窗退场中再点不再存一份 */
  const saved = useRef(false);
  const isCn = lang === Language.CN;

  const bound = boundOf(draft.type === 'strength' ? draft.lift : undefined);
  const { whole, metrics } = bound;
  const view = whole && latestGymView(whole);
  const metric = draft.metric ?? 'weight';
  /** 带号的动作比重量：辅助是负的、0 是自重 */
  const signedWeight = bound.signed && draft.type === 'strength' && metric === 'weight';
  const load = isLoad(draft);
  const f = load && unit === 'lbs' ? KG_TO_LBS : 1;
  const unitLabel = load
    ? unitText(unit)
    : draft.type === 'strength'
      ? translations.goalUnitReps[lang]
      : draft.type === 'frequency'
        ? translations.goalUnitPerWeek[lang]
        : (draft.measure?.unit ?? '');
  const sign = signedWeight && assist ? -1 : 1;

  /** 换了类别 / 动作 / 哪一项：名字没自己改过就跟着换 */
  const rebind = (next: GoalDraft) => setDraft({ ...next, title: followTitle(draft.title, autoOf(draft), autoOf(next)) });
  const pickLift = (key: string) => {
    const b = boundOf(key);
    // 还没选过比什么：用这个动作的默认（第一个），不是一律「最重一组」
    const m = draft.metric && b.metrics.includes(draft.metric) ? draft.metric : b.metrics[0];
    // 重量和次数不是一种数：换过去目标值清掉。带号的换成不带号的：辅助的负数不留
    const kept = isLoad({ type: 'strength', metric: m }) === load ? draft.target : null;
    const target = kept != null && !(b.signed && m === 'weight') ? Math.abs(kept) : kept;
    rebind({ ...draft, lift: key, metric: m, target });
  };
  const commitTarget = (n: number | null) => {
    const prev = goal ? Math.abs(goal.targetValue) : undefined;
    setDraft({ ...draft, target: n == null ? null : load ? sign * targetFromShown(n, unit, prev) : n });
  };
  const save = async () => {
    if (saved.current || !canSaveGoal(draft, signedWeight)) return;
    const next = buildGoal({ ...draft, title: isLangAutoTitle(draft.type, draft.title) ? '' : draft.title }, goal, { id: Date.now().toString(), userId: FITLOG_SOLO_USER_ID, now: new Date().toISOString() });
    if (!(await run(() => saveGoal(next)))) return;
    saved.current = true;
    onClose();
  };

  const isBound = (m: { name: string; unit: string }) => draft.measure?.name.toLowerCase() === m.name.toLowerCase() && sameUnit(draft.measure.unit, m.unit);
  const latest: { name: string; unit: string }[] = latestByMetric(measurements);
  // 绑着的那一项最近换了单位：照旧列出绑着的那个，不然「现在」有数、一个选项都不亮
  const measures = draft.measure && !latest.some(isBound) && latestMeasure(measurements, draft.measure) !== undefined ? [...latest, draft.measure] : latest;
  /** 「现在」：力量是这个动作眼下的最好，体重和身体指标是最近记的那一条 */
  const current =
    draft.type === 'strength'
      ? view?.best[metric]?.value
      : draft.type === 'weight'
        ? latestOf(weightEntries)?.weight
        : draft.type === 'measure' && draft.measure
          ? latestMeasure(measurements, draft.measure)
          : undefined;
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
          onPick={type => type !== draft.type && rebind({ ...draft, type, target: null })}
          testId="goal-type"
        />
        {draft.type === 'strength' && (
          <div>
            <div className="text-label text-tertiary mb-1.5">{translations.goalPickLift[lang]}</div>
            <button
              type="button"
              onClick={() => onPickLift(draft.lift && canonicalLiftId(draft.lift), pickLift)}
              className="ui-input w-full flex items-center gap-2 text-left"
              data-testid="goal-lift"
            >
              <span className={`flex-1 min-w-0 truncate ${bound.name ? '' : 'text-tertiary'}`}>{bound.name ?? translations.goalPickLiftEmpty[lang]}</span>
              <ChevronRight size={17} className="flex-shrink-0 text-tertiary" />
            </button>
          </div>
        )}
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
                  const on = isBound(m);
                  return (
                    <button
                      key={`${m.name}|${m.unit}`}
                      type="button"
                      onClick={() => rebind({ ...draft, measure: { name: m.name, unit: m.unit } })}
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
        <div>
          <div className="text-label text-tertiary mb-1.5">{translations.goalName[lang]}</div>
          <input
            className="ui-input"
            value={draft.title}
            onChange={e => setDraft({ ...draft, title: e.target.value })}
            placeholder={translations[PLACEHOLDER[draft.type as keyof typeof PLACEHOLDER] ?? 'goalLabelPlaceholderStrength'][lang]}
            aria-label={String(translations.goalName[lang])}
            maxLength={NAME_MAX}
            enterKeyHint="done"
          />
        </div>
        <div>
          <div className="text-label text-tertiary mb-1.5">{translations.target[lang]}</div>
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
              // 原来是辅助 / 自重的目标、动作现在不带正负了：空着让人重填，不能写个 10 却存不了
              value={draft.target == null || (load && !signedWeight && draft.target <= 0) ? null : Math.abs(draft.target) * f}
              onCommit={commitTarget}
              allowEmpty
              live
              min={0}
              // 每周场数：一周就七天
              max={draft.type === 'frequency' ? 14 : 1e5}
              decimals={load ? 2 : draft.type === 'measure' ? 1 : 0}
              steps={load ? [1, 5] : [1, 2]}
              placeholder={String(translations.target[lang])}
              ariaLabel={String(translations.target[lang])}
              fill
              className="flex-1"
              inputClassName="ledger-input text-left"
            />
            {load ? <UnitKey className="self-center" /> : <span className="ledger-unit self-center">{unitLabel}</span>}
          </label>
          </div>
        </div>
        {current != null && (
          <p className="font-mono text-label text-tertiary tabular-nums" data-testid="goal-now">
            {/* 带号的动作 0 写成「自重」，后面不跟单位 */}
            {translations.goalNow[lang]} {signedWeight ? formatLoad(current, unit, true, isCn) : trimNum(current * f)} {signedWeight && current === 0 ? '' : unitLabel}
          </p>
        )}
        {goal && (
          <button
            type="button"
            onClick={async () => {
              haptic(H.tap);
              const ok = await confirmDelete({
                name: draft.title.trim() || goalTypeLabel(goal.type, lang) || '',
                impact: isCn ? '只删这个目标，训练和身体记录不受影响。' : 'Only the goal is removed. Your workouts and body logs stay.',
              });
              if (!ok) return;
              if (await run(() => deleteGoal(goal.id))) onClose();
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
