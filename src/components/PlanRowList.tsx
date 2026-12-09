/**
 * 计划 / 模板卡片上的动作列表：一行一个动作，右边是目标摘要（planBench.planRowSummary），热身的行名字后面标「热身」。
 */
import React from 'react';
import { Language, ScheduledExercise } from '../../types';
import { useExercisePrefs } from '../contexts/ExercisePrefsContext';
import { MiniPlates, planSide } from './MiniPlates';
import { planRowSummary } from '../utils/planBench';
import { barWeight, plateWords } from '../utils/plates';
import { EQ_BARBELL } from '../utils/exerciseAttrs';
import { mergeOverride } from '../utils/exerciseOverride';
import { removeTapOk } from '../utils/tap';

interface Props {
  rows: ScheduledExercise[];
  lang: Language;
  unit: 'kg' | 'lbs';
  /** 把一个删掉了的动作移出这一份 */
  onRemove: (row: ScheduledExercise) => void;
}

const PlanRowList: React.FC<Props> = ({ rows, lang, unit, onRemove }) => {
  // 计划里存的是排计划那天的名字；改过名后要显示现名
  const { resolveName, findExerciseDef, attrsOf, exerciseOverrides, variantTag, isDeletedName, restoreLibraryExercise } = useExercisePrefs();
  const isCn = lang === Language.CN;
  const textBtn = 'tap-44 text-small font-medium text-primary active:opacity-60';
  return (
    <ul className="space-y-1.5">
      {rows.map(ex => {
        // 杠铃 / 挂片器械的目标重量画成配片，下面写每边要准备的片（「杠铃片」阶段二）：
        // 计划是「去之前想好挂什么」，正好是片子语言最有用的地方。哑铃、配重片照旧只写数字。
        const def = findExerciseDef(ex.name);
        // 器材按覆盖层之后的（内置动作改过器材 / 阻力的按现状，审查 C105）
        const a = def ? attrsOf(mergeOverride(def, exerciseOverrides[def.id])) : undefined;
        const summary = planRowSummary(ex, unit, lang);
        const side =
          a?.resistance === 'plates' && summary.topKg > 0
            ? planSide(summary.topKg, unit, a.equipment === EQ_BARBELL ? barWeight(undefined, unit) : 0)
            : null;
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
                {side && <MiniPlates perSide={side.perSide} unit={unit} />}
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
                {lang === Language.CN ? '每边：' : 'Per side: '}
                {plateWords(side.perSide, unit, lang === Language.CN)}
                {side.approx !== null &&
                  (lang === Language.CN
                    ? `（凑不整，最接近 ${side.approx} ${unit === 'lbs' ? 'lb' : 'kg'}）`
                    : ` (closest: ${side.approx} ${unit === 'lbs' ? 'lb' : 'kg'})`)}
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
};

export default PlanRowList;
