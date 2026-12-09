import { useCallback } from 'react';
import { DEFAULT_EXERCISES } from '../constants/exercises';
import { useUserSettingsContext } from '../contexts';
import { useExercisePrefs } from '../contexts/ExercisePrefsContext';
import { mergeOverride } from '../utils/exerciseOverride';
import { seedMetricsOf } from '../utils/metricDefaults';
import { useDoneWorkouts } from './useLiftSummaries';

/** 动作库里的一个动作（带做法），从定义看得出的那几样 */
export interface LibraryLift {
  /** 项目键：现名，带做法时是「现名（做法）」，和 LiftSummary.key 同一个写法 */
  label: string;
  /** 带正负的负荷（自重类） */
  signed: boolean;
  /** 记哪几项：记过或配置过的是眼下那组，否则是开练会种下的那组 */
  metrics: string[];
}

/**
 * 目标绑的稳定键 → 动作库里的那一条。给绑了但还没练过的动作用：练过的一律从 LiftSummary 取（那里是按记录算的）。
 * 库里没有（手填名、键认不出）返回 undefined。
 */
export function useLibraryLift(): (key: string) => LibraryLift | undefined {
  const { customExercises, findExerciseDef, resolveName, canonicalLiftId, liftKey, signedLoadOf, getActiveMetrics, exerciseOverrides, exerciseMetricConfigs } = useExercisePrefs();
  const { lang, appPrefs } = useUserSettingsContext();
  const { workouts } = useDoneWorkouts();
  return useCallback(
    key => {
      const k = canonicalLiftId(key);
      const i = k.indexOf('|');
      if (i < 0 || k.startsWith('name:')) return undefined;
      const id = k.slice(0, i);
      const raw = DEFAULT_EXERCISES.find(e => e.id === id) ?? customExercises.find(e => e.id === id);
      // 改过名的拿原名也找得到；找到的不是它自己＝已经并进别的动作，这个键不算数
      if (!raw || findExerciseDef(raw.name[lang] || raw.name.cn)?.id !== id) return undefined;
      const ex = { name: resolveName(raw.name[lang] || raw.name.cn), variantId: k.slice(i + 1) || undefined };
      // 没记过、没配置过的按开练会种下的那组：平板支撑回落值是重量 × 次数，开练却只记时长
      const seed = seedMetricsOf(mergeOverride(raw, exerciseOverrides[id]), ex.name, workouts, resolveName, exerciseMetricConfigs, appPrefs.cardioMetrics);
      return { label: liftKey(ex), signed: signedLoadOf(ex), metrics: seed ?? getActiveMetrics(ex.name) };
    },
    [customExercises, findExerciseDef, resolveName, canonicalLiftId, liftKey, signedLoadOf, getActiveMetrics, exerciseOverrides, exerciseMetricConfigs, appPrefs.cardioMetrics, workouts, lang],
  );
}
