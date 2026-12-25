/**
 * 馆的加片（loadable.AddonSpec，全馆的配重片动作共用一份）：每块多重、一共几块。
 * 动作卡的设置和馆档案都能改，写入、上下限和步子只在这里定。
 */
import React from 'react';
import { useUiOverlay } from '../contexts/UiOverlayContext';
import { useUserSettingsContext } from '../contexts/UserSettingsContext';
import { keyedPatch } from '../../services/appPrefs';
import { haptic, H } from '../utils/haptics';
import { ADDON_EACH_MAX, ADDON_MAX, addonKey, nextAddon } from '../utils/loadable';
import type { PlateUnit } from '../utils/plates';
import { ScrubNumber } from './ScrubNumber';

/** 每块最轻 / 横拖一档（按它自己的单位）：1.25 这类小片要停得到 */
const EACH_MIN = 0.1;
const EACH_STEP: Record<PlateUnit, number> = { kg: 0.25, lbs: 0.5 };

/** 写加片；去掉是删馆里存着的东西，先确认。inForm＝改的地方有「保存」键：写明这里不等它 */
export function useAddonWrite(gym: string | undefined, isCn: boolean, inForm: boolean) {
  const { appPrefs, changeAppPrefs } = useUserSettingsContext();
  const { confirmDelete } = useUiOverlay();
  return async (patch: Parameters<typeof nextAddon>[1]) => {
    if (!gym) return;
    const key = addonKey(gym);
    const cur = appPrefs.gymAddons[key];
    const next = nextAddon(cur, patch);
    if (!next) {
      if (!cur) return;
      const impact = isCn
        ? `这个馆所有配重片动作都不再带加片。${inForm ? '立即删除，不跟着表单保存。' : ''}`
        : `No stack exercise at this gym will have add-on plates.${inForm ? ' Removed right away, not on Save.' : ''}`;
      if (!(await confirmDelete({ name: isCn ? '加片' : 'Add-on plates', impact }))) return;
    }
    haptic(H.tap);
    changeAppPrefs(keyedPatch('gymAddons', key, next));
  };
}

export const AddonEach: React.FC<{ value: number | null; u: PlateUnit; onEach: (each: number | null) => void; isCn: boolean; testId: string }> = ({ value, u, onEach, isCn, testId }) => (
  <ScrubNumber
    value={value}
    onCommit={onEach}
    allowEmpty
    min={EACH_MIN}
    max={ADDON_EACH_MAX[u]}
    stepFn={(v, d) => Math.max(EACH_MIN, (Math.round(v / EACH_STEP[u]) + d) * EACH_STEP[u])}
    steps={[1]}
    placeholder="—"
    testId={testId}
    ariaLabel={isCn ? '每块加片多重' : 'Add-on plate weight'}
  />
);

export const AddonCount: React.FC<{ count: number; onCount: (n: number) => void; isCn: boolean; testId: string }> = ({ count, onCount, isCn, testId }) => (
  <span className="gym-seg" role="group" data-testid={testId}>
    {Array.from({ length: ADDON_MAX }, (_, i) => i + 1).map(n => (
      <button
        key={n}
        type="button"
        className={`min-h-[36px] min-w-[40px] px-3 text-small font-semibold ${count === n ? 'seg-on' : 'text-secondary'}`}
        aria-pressed={count === n}
        aria-label={isCn ? `${n} 块` : `${n} plates`}
        onClick={() => count !== n && onCount(n)}
      >
        {n}
      </button>
    ))}
  </span>
);
