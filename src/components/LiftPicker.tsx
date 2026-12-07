import { Language } from '../../types';
import { translations } from '../../translations';
import { useExercisePrefs } from '../contexts/ExercisePrefsContext';
import { goalMetricsFor } from '../utils/goalProgress';
import type { LiftSummary } from '../utils/liftHistory';

/**
 * 力量目标绑哪个动作：练过、能比重量或次数的，最近练的在前。
 * picked 是存下的旧键，先规范化再和每组出现过的全部键比：绑的动作并入别处之后旧键也能亮起来，找不到了就在这里重选。
 */
export function LiftPicker({
  lang,
  lifts,
  picked,
  onPick,
}: {
  lang: Language;
  lifts: LiftSummary[];
  picked: string | undefined;
  onPick: (lift: LiftSummary) => void;
}) {
  const { canonicalLiftId, getActiveMetrics } = useExercisePrefs();
  const list = lifts.filter(l => goalMetricsFor(l, getActiveMetrics(l.baseName)).length > 0).sort((a, b) => b.lastTs - a.lastTs);
  const want = picked ? canonicalLiftId(picked) : undefined;
  return (
    <div>
      <div className="text-label text-tertiary mb-1.5">{translations.goalPickLift[lang]}</div>
      {list.length === 0 ? (
        <p className="text-small text-secondary">{translations.goalNoLifts[lang]}</p>
      ) : (
        <div className="flex flex-wrap gap-1.5 max-h-32 overflow-y-auto custom-scrollbar">
          {list.map(l => {
            const on = !!picked && (l.ids.includes(want!) || l.ids.includes(picked));
            return (
              <button
                key={l.stableId}
                type="button"
                onClick={() => onPick(l)}
                aria-pressed={on}
                className={`px-2.5 py-1 rounded-chip text-label font-medium ${on ? 'bg-accent-soft text-accent' : 'bg-inset text-secondary'}`}
              >
                {l.key}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
