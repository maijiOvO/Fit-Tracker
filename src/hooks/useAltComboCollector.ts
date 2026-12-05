/**
 * 交替组清单的自动收录：训练列表一变就把已结束的训练里交替做过的搭配收进清单（utils/altCombos.collectAltCombos）。
 * 挂在列表上而不是各个入口上：结束训练、保存旧训练、自动收尾、导入、从服务器拉取、第一次升级上来的全部历史，走的都是这一处。
 * 没有新搭配时什么都不写（收录是幂等的），所以不会和自己的写入打转。
 *
 * 撤销 / 重做之后（fitlog:local-restored）单独处理：先按历史收一遍，再把和撤销前不一样的条目时刻改成现在（restampAltCombos 说了为什么）。
 */
import { useEffect, useRef } from 'react';
import { useExercisePrefs, useUserSettingsContext, useWorkoutContext } from '../contexts';
import { appPrefsNow, writeAltCombos } from '../../services/appPrefs';
import { scheduleDebouncedFitlogPush } from '../../services/fitlogSyncScheduler';
import { collectAltCombos, restampAltCombos } from '../utils/altCombos';

export function useAltComboCollector(): void {
  const { workouts } = useWorkoutContext();
  const { resolveName, variantIdOf } = useExercisePrefs();
  const { appPrefs, reloadAppPrefs } = useUserSettingsContext();

  useEffect(() => {
    const next = collectAltCombos(appPrefs.altCombos, workouts, resolveName, variantIdOf);
    if (!next) return;
    writeAltCombos(next);
    reloadAppPrefs();
    scheduleDebouncedFitlogPush();
  }, [appPrefs.altCombos, reloadAppPrefs, resolveName, variantIdOf, workouts]);

  // 事件来的那一刻：state 里还是撤销前的清单，存储里已经是写回后的（useGlobalUndo 先作废缓存再发事件）
  const live = useRef({ list: appPrefs.altCombos, workouts, resolveName, variantIdOf, reloadAppPrefs });
  live.current = { list: appPrefs.altCombos, workouts, resolveName, variantIdOf, reloadAppPrefs };
  useEffect(() => {
    const onRestored = () => {
      const { list: before, workouts, resolveName, variantIdOf, reloadAppPrefs } = live.current;
      const written = appPrefsNow().altCombos;
      const collected = collectAltCombos(written, workouts, resolveName, variantIdOf) ?? written;
      const next = restampAltCombos(before, collected, Date.now()) ?? collected;
      if (next === written) return;
      writeAltCombos(next);
      reloadAppPrefs();
      scheduleDebouncedFitlogPush();
    };
    window.addEventListener('fitlog:local-restored', onRestored);
    return () => window.removeEventListener('fitlog:local-restored', onRestored);
  }, []);
}
