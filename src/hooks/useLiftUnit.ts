import { useCallback } from 'react';
import { useUserSettingsContext } from '../contexts';
import type { LiftSummary } from '../utils/liftHistory';
import { useLoadRounder } from './useLoadRounder';

/**
 * 一个动作的重量在目标卡、目标表单上按什么单位写：最近一场用的那台器械有自己的单位就按它（和训练卡同一份 cardUnitOf），
 * 否则跟顶栏。哑铃这类跨馆比、单位却按馆的，也是按最近一场的馆定。
 */
export function useLiftUnit(): (lift: LiftSummary) => 'kg' | 'lbs' {
  const { unit } = useUserSettingsContext();
  const rounderFor = useLoadRounder();
  return useCallback(
    lift => {
      const last = lift.sessions[lift.sessions.length - 1];
      return rounderFor(last.exercise, last.gym)?.display ?? unit;
    },
    [rounderFor, unit],
  );
}
