/**
 * 计划 / 模板卡片上的动作列表：一行一个动作，右边是目标摘要（planBench.planRowSummary），热身的行名字后面标「热身」。
 * 配片按这份计划的馆、这一行的做法和器械画（planBench.planPlates，和开练同一口径）；摘要里的数按顶栏单位。
 */
import React from 'react';
import { Language, ScheduledExercise } from '../../types';
import { useExercisePrefs } from '../contexts/ExercisePrefsContext';
import { useLoadRounder } from '../hooks/useLoadRounder';
import { MiniPlates } from './MiniPlates';
import { unitText } from '../utils/format';
import { toDisplay, trimNum } from '../utils/liftDisplay';
import { planPlates, planRowSummary } from '../utils/planBench';
import { plateWords } from '../utils/plates';
import { removeTapOk } from '../utils/tap';

interface Props {
  rows: ScheduledExercise[];
  /** 这份计划 / 组合的馆；以前存的没有 */
  gym: string | undefined;
  lang: Language;
  unit: 'kg' | 'lbs';
  /** 把一个删掉了的动作移出这一份 */
  onRemove: (row: ScheduledExercise) => void;
}

const PlanRowList: React.FC<Props> = ({ rows, gym, lang, unit, onRemove }) => {
  // 计划里存的是排计划那天的名字；改过名后要显示现名
  const { resolveName, findExerciseDef, variantTag, isDeletedName, restoreLibraryExercise } = useExercisePrefs();
  const rounderFor = useLoadRounder();
  const isCn = lang === Language.CN;
  const textBtn = 'tap-44 text-small font-medium text-primary active:opacity-60';
  return (
    <ul className="space-y-1.5">
      {rows.map(ex => {
        // 杠铃 / 挂片器械的目标重量画成配片，下面写每边要准备的片（「杠铃片」阶段二）：
        // 计划是「去之前想好挂什么」，正好是片子语言最有用的地方。哑铃、配重片照旧只写数字。
        const summary = planRowSummary(ex, unit, lang);
        const card = { ...ex, name: resolveName(ex.name), sets: ex.sets ?? [] };
        const rounder = summary.topKg > 0 ? rounderFor(card, gym) : null;
        const side = planPlates(summary.topKg, rounder);
        const shown = (kg: number) => trimNum(toDisplay('weight', kg, unit));
        // 计划的数在这一台上挂不出来：写开练会填多少
        const startAt = side?.startKg != null && shown(side.startKg) !== shown(summary.topKg) ? `${shown(side.startKg)} ${unitText(unit)}` : null;
        return (
          <li key={ex.id} className="border border-divider rounded-chip px-3 py-2">
            <div className="flex items-center justify-between gap-2 text-small">
              <span className="flex items-baseline min-w-0">
                <span className="text-primary truncate">
                  {/* 动作组合的成员前面带 ⇄；做法标签在名字左边 */}
                  {ex.altGroup && <span className="text-tertiary">+ </span>}
                  {variantTag(ex) && <span className="variant-tag">{variantTag(ex)}</span>}
                  {resolveName(ex.name)}
                </span>
                {ex.warm && <span className="ml-1.5 flex-shrink-0 text-micro font-normal text-tertiary">{isCn ? '热身' : 'Warm-up'}</span>}
              </span>
              <span className="flex items-center gap-2 font-mono tabular-nums text-secondary text-xs">
                {side && <MiniPlates perSide={side.perSide} unit={rounder!.unit} />}
                <span>{summary.text}</span>
              </span>
            </div>
            {isDeletedName(ex.name) && (
              <div className="mt-1 flex items-center gap-4" data-testid="plan-row-deleted">
                <span className="mr-auto text-micro font-bold text-tertiary">{isCn ? '已删除' : 'Deleted'}</span>
                <button
                  type="button"
                  className={textBtn}
                  onClick={() => {
                    const found = findExerciseDef(resolveName(ex.name));
                    if (found) restoreLibraryExercise(found.id);
                  }}
                >
                  {isCn ? '恢复' : 'Restore'}
                </button>
                {/* 整份只剩删掉了的动作时不给移出：要去掉就删整份 */}
                {rows.some(r => !isDeletedName(r.name)) && (
                  <button type="button" className={textBtn} onClick={e => removeTapOk(e) && onRemove(ex)}>
                    {isCn ? '移出' : 'Remove'}
                  </button>
                )}
              </div>
            )}
            {side && (
              <div className="mt-0.5 text-micro font-normal text-tertiary">
                {side.oneSide ? (isCn ? '单边：' : 'One side: ') : isCn ? '每边：' : 'Per side: '}
                {plateWords(side.perSide, rounder!.unit, isCn)}
                {startAt && (isCn ? `（开练按 ${startAt}）` : ` (starts at ${startAt})`)}
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
};

export default PlanRowList;
