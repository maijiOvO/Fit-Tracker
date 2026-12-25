/**
 * 选中组操作条：−/+ 一档、次数 ±1、递减、递增（带正负的动作多一颗辅助 ⇄ 负重），固定在底栏「添加动作」上方（2026-10-27 用户定）。
 * 没手动选中时改的是指针下面那一条待做组（组号不实心，小字写明第几组）。
 *
 * 原来这一行跟着选中的组长在卡片里：换一组它就换一个位置，每次按之前都得先找再瞄；
 * 固定之后这些键永远在同一个坐标（拇指区），卡片布局也不再因选中换组而抖。
 * 代价是键离开了那一行，所以上面一行小字写清在改哪一组。
 *
 * 改值口径与组行完全一致：走 workbench.applySetUpdate（只改这一组），
 * 待做行记 touched（改值不挪指针，这一组还在指针下面）；算法在 utils/setStep。
 */
import React, { useContext } from 'react';
import { Exercise, Language, SetLog } from '../../types';
import { UserSettingsContext } from '../contexts/UserSettingsContext';
import { appPrefsNow } from '../../services/appPrefs';
import type { ExRounder } from '../hooks/useLoadRounder';
import { markTouched, nextSubSet, rowSign, shownWeight, weightFromShown } from '../utils/setWrite';
import { loadWord, signedLoadText } from '../utils/liftDisplay';
import { unitText } from '../utils/format';
import { haptic, H } from '../utils/haptics';
import { bumpShown, stepShown } from '../utils/setStep';

interface Props {
  exercise: Exercise;
  set: SetLog;
  /** 行上显示的组号（动作组合里按动作各数各的，口径同组行） */
  setNo: number;
  /** 当前语言的动作名 */
  name: string;
  activeMetrics: string[];
  /** 这张卡的单位（useCardUnit），口径同组行 */
  unit: 'kg' | 'lbs';
  lang: Language;
  /** 带正负的负荷：辅助为负、自重 0、负重为正，± 可以跨过 0 */
  signed: boolean;
  rounder: ExRounder | null;
  onUpdate: (updates: Partial<SetLog>) => void;
}

export const SetActionStrip: React.FC<Props> = ({ exercise, set, setNo, name, activeMetrics, unit, lang, signed, rounder, onUpdate }) => {
  const isCn = lang === Language.CN;
  const { weightStep, dropStep } = useContext(UserSettingsContext)?.appPrefs ?? appPrefsNow();
  const hasWeight = activeMetrics.includes('weight');
  const hasReps = activeMetrics.includes('reps');
  if (!hasWeight && !hasReps) return null;

  // 显示绝对值、运算在带符号的数上做，取号和组行同一份（setWrite.rowSign）
  const signedCard = signed ? exercise : null;
  // 显示 ⇄ 存储、待做行记 touched：和组行同一份（utils/setWrite）
  const update = (updates: Partial<SetLog>) => onUpdate(markTouched(set, updates));

  const sign = rowSign(signedCard, set);
  const shown = shownWeight(set.weight, sign, unit);
  const u = unitText(unit);
  // 0＝这个方向走不动：键变灰，上面照写这件器材的一档
  const stepDown = stepShown(shown, -1, rounder, weightStep, signed, unit);
  const stepUp = stepShown(shown, 1, rounder, weightStep, signed, unit);
  const idleStep = rounder?.stepD(shown) || weightStep;
  const bump = (dir: 1 | -1) => {
    haptic(H.tap);
    update(weightFromShown(bumpShown(shown, dir, rounder, weightStep, signed, unit), unit, rounder, signed, shown));
  };
  const bumpReps = (dir: 1 | -1) => {
    haptic(H.tap);
    const cur = Number(set.reps) || 0;
    const next = Math.max(0, cur + dir);
    if (next !== cur) update({ reps: next });
  };
  /**
   * 辅助 ⇄ 负重：绝对值不动，后面同号、没改过的待做组一起换（workbench.followFlip）。
   * 重量是 0 时没有号可显示，点它定下接下来打的数记成哪一边。
   */
  const flip = () => {
    haptic(H.tap);
    update({ bodyweightMode: sign < 0 ? 'weighted' : 'assisted' });
  };
  /** 加一档递减（dir −1）/ 递增（1）：从上一行（最后一档，没有就是母组）走一档；次数跟上一行 */
  const addSub = (dir: 1 | -1) => {
    haptic(H.tap);
    update({ subSets: [...(set.subSets ?? []), nextSubSet(set, dir, { signedCard, metrics: activeMetrics, unit, rounder, dropStep })] });
  };

  return (
    <div className="set-strip max-w-2xl mx-auto" data-testid="weight-step">
      <div className="text-micro text-tertiary truncate tabular-nums px-0.5 pb-0.5" data-testid="weight-step-target">
        {name} · {isCn ? `第 ${setNo} 组` : `Set ${setNo}`}
        {/* 带正负的组写明这一组是辅助多少还是负重多少：−/+ 是在这条数轴上走 */}
        {hasWeight && signed && ` · ${signedLoadText(shown, isCn, unit)}`}
      </div>
      <div className="ledger-step">
        {hasWeight && (
          <>
            <button type="button" disabled={!stepDown} onClick={() => bump(-1)} aria-label={isCn ? `重量减 ${stepDown || idleStep} ${u}` : `Weight −${stepDown || idleStep} ${u}`}>
              −{stepDown || idleStep} <span className="ledger-unit">{u}</span>
            </button>
            <button type="button" disabled={!stepUp} onClick={() => bump(1)} aria-label={isCn ? `重量加 ${stepUp || idleStep} ${u}` : `Weight +${stepUp || idleStep} ${u}`}>
              +{stepUp || idleStep} <span className="ledger-unit">{u}</span>
            </button>
          </>
        )}
        {hasReps && (
          <>
            <button type="button" onClick={() => bumpReps(-1)} aria-label={isCn ? '次数减 1' : 'Reps −1'} data-testid="reps-dec">
              −1 <span className="ledger-unit">{isCn ? '次' : 'rep'}</span>
            </button>
            <button type="button" onClick={() => bumpReps(1)} aria-label={isCn ? '次数加 1' : 'Reps +1'} data-testid="reps-inc">
              +1 <span className="ledger-unit">{isCn ? '次' : 'rep'}</span>
            </button>
          </>
        )}
        {hasWeight && (
          <>
            <button type="button" className="ledger-step-drop" onClick={() => addSub(-1)} aria-label={isCn ? '加一档递减' : 'Add a drop set'} data-testid="add-drop-set">
              {isCn ? '递减' : 'Drop'}
            </button>
            <button type="button" className="ledger-step-drop" onClick={() => addSub(1)} aria-label={isCn ? '加一档递增' : 'Add a heavier set'} data-testid="add-up-set">
              {isCn ? '递增' : 'Heavier'}
            </button>
          </>
        )}
        {hasWeight && signed && (
          <button
            type="button"
            className="ledger-step-drop"
            onClick={flip}
            aria-label={isCn ? (sign < 0 ? '改成负重' : '改成辅助') : sign < 0 ? 'Switch to weighted' : 'Switch to assisted'}
            data-testid="flip-sign"
          >
            ⇄ {loadWord(-rowSign, isCn)}
          </button>
        )}
      </div>
    </div>
  );
};
