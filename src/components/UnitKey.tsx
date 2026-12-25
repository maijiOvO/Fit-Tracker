/**
 * 就地的单位键 —— 和顶栏那颗是同一个开关：只管读，不改记录、不重新取整（docs/design-plates.md §3「单位总原则」）。
 *
 * 弹层和整屏页会把顶栏盖住，在里面看或填重量时原来得先退出去才能切单位，所以各自补一颗：
 * 要填数的地方，它就是数字旁边的那个单位；只看的地方放在右上角（顶栏那颗原来的位置）。
 */
import React from 'react';
import { Language } from '../../types';
import { useUserSettingsContext } from '../contexts/UserSettingsContext';
import { unitText } from '../utils/format';

interface UnitKeyProps {
  className?: string;
  /** 整串换掉外观（顶栏、训练页头各有自己的键样）：叠加的话同类工具类谁生效看样式表先后，不可靠 */
  look?: string;
  testId?: string;
  /** 切之前先叫，带上要切到的单位：表单里按旧单位填着的数在这里跟着换算（和切单位落在同一次渲染里） */
  onSwitch?: (next: 'kg' | 'lbs') => void;
}

const LOOK =
  'flex-shrink-0 inline-flex items-center justify-center min-w-[44px] min-h-[36px] px-2.5 rounded-control bg-card border border-divider text-xs font-semibold uppercase tracking-wider text-accent transition-ui active:scale-press-sm';

export const UnitKey: React.FC<UnitKeyProps> = ({ className = '', look = LOOK, testId = 'unit-key', onSwitch }) => {
  const { lang, unit, changeUnit } = useUserSettingsContext();
  const isCn = lang === Language.CN;
  return (
    <button
      type="button"
      onClick={() => {
        const next = unit === 'kg' ? 'lbs' : 'kg';
        onSwitch?.(next);
        changeUnit(next);
      }}
      title={isCn ? '切换 kg / 磅显示' : 'Toggle kg / lb'}
      aria-label={isCn ? '切换重量单位' : 'Toggle weight unit'}
      data-testid={testId}
      className={`${look} ${className}`}
    >
      {unitText(unit)}
    </button>
  );
};
