/**
 * 动作组合清单的自动收录：训练列表一变就把已结束的训练里起了名字的动作组合收进清单（utils/altCombos.collectAltCombos；没起名的不收）。
 * 挂在列表上而不是各个入口上：结束训练、保存旧训练、自动收尾、导入、从服务器拉取、第一次升级上来的全部历史，走的都是这一处。
 * 没有新搭配时什么都不写（收录是幂等的），所以不会和自己的写入打转；写了没落地（存储写不进）就不重读，同样不转。
 * 清单在存储里的现表上收，state 只当触发：拉取、恢复刚写进存储而界面还没重读的那一会儿，不拿旧 state 把它盖掉。
 *
 * 撤销 / 重做之后（fitlog:local-restored）单独处理：按**写回后**库里的训练收一遍，再把和撤销前不一样的条目时刻改成现在
 * （recollectAfterUndo / restampAltCombos 说了为什么）。界面上的训练列表这时还是撤销前的，照它收会把刚撤掉的那场里起名的组合写回去，
 * 所以这一小会儿上面那条自动收录也停着。
 *
 * 启动读完训练后再查一遍重名（规则 18：组合名字不能重复；旧版本存下的、别的设备和备份带来的同名在这里加后缀）。记成撤销里的一步。
 */
import { useEffect, useMemo, useRef } from 'react';
import { Language, type ScheduledWorkout } from '../../types';
import { useExercisePrefs, useScheduleContext, useUiOverlay, useUserSettingsContext, useWorkoutContext } from '../contexts';
import { getDataEnv } from '../../services/appEnv';
import { appPrefsNow, writeAltCombos } from '../../services/appPrefs';
import { db } from '../../services/db';
import { readWorkouts } from '../../services/workbenchPersist';
import { scheduleDebouncedFitlogPush } from '../../services/fitlogSyncScheduler';
import { undoJournal } from '../../services/undoJournal';
import { collectAltCombos, comboItems, dedupeComboNames, recollectAfterUndo, type ComboItem } from '../utils/altCombos';
import { cleanPlanRow } from '../utils/load';

/** 「动作组合」的全部条目（计划页列的、选动作时能整组加的、起名时查重的是同一份） */
export function useComboItems(): ComboItem[] {
  const { templates } = useScheduleContext();
  const { resolveName, variantIdOf } = useExercisePrefs();
  const { appPrefs } = useUserSettingsContext();
  return useMemo(() => comboItems(templates, appPrefs.altCombos, resolveName, variantIdOf), [templates, appPrefs.altCombos, resolveName, variantIdOf]);
}

export function useAltComboCollector(): void {
  const { workouts, hydration } = useWorkoutContext();
  const { resolveName, variantIdOf } = useExercisePrefs();
  const { appPrefs, reloadAppPrefs, lang } = useUserSettingsContext();
  const { refreshFromDb: reloadSchedules } = useScheduleContext();
  const { toast } = useUiOverlay();

  // 这份训练列表是在哪个数据环境里读出来的。切环境时存储和首选项先换、列表后换，中间那一拍列表还是旧环境的：
  // 那时收，就把旧环境练过的搭配写进新环境的清单并推上去（开发环境的测试数据进正式环境）
  const from = useRef({ workouts, env: getDataEnv() });
  if (from.current.workouts !== workouts) from.current = { workouts, env: getDataEnv() };

  /** 撤销 / 重做之后的重收还没做完（第几次）；0＝没有 */
  const restoring = useRef(0);

  useEffect(() => {
    if (restoring.current || from.current.env !== getDataEnv()) return;
    const next = collectAltCombos(appPrefsNow().altCombos, workouts, resolveName, variantIdOf);
    if (!next) return;
    writeAltCombos(next);
    // 没落地就停在这：重读会换一份新的清单对象把这个 effect 再叫起来，一直转，推送的防抖也一直被重排
    if (collectAltCombos(appPrefsNow().altCombos, workouts, resolveName, variantIdOf)) return;
    reloadAppPrefs();
    scheduleDebouncedFitlogPush();
  }, [appPrefs.altCombos, reloadAppPrefs, resolveName, variantIdOf, workouts]);

  // 放在收录后面：同一次提交里先收再查。行直接从库里读 —— 计划的 state 这时可能还没读回来，拿空的去查会把本该被认领的条目改了名
  const deduped = useRef(false);
  useEffect(() => {
    if (hydration !== 'ready' || deduped.current) return;
    deduped.current = true;
    void (async () => {
      const rows = (await db.getAll<ScheduledWorkout>('scheduledWorkouts')).map(r => cleanPlanRow(r) as ScheduledWorkout);
      const list = appPrefsNow().altCombos;
      const next = dedupeComboNames(rows.filter(r => r.status === 'template'), list, resolveName, variantIdOf);
      if (!next) return;
      const isCn = lang === Language.CN;
      undoJournal.beginStep(isCn ? '同名组合加后缀' : 'Rename duplicate combos');
      if (next.list !== list) writeAltCombos(next.list);
      await db.saveMany('scheduledWorkouts', next.templates);
      await reloadSchedules();
      reloadAppPrefs();
      scheduleDebouncedFitlogPush();
      toast(
        isCn ? `动作组合有重名，已改成「${next.names.join('」「')}」` : `Duplicate combo names renamed: ${next.names.join(', ')}`,
        'info',
      );
    })().catch(err => console.error('[useAltComboCollector] 组合重名处理失败:', err));
  }, [hydration, lang, reloadAppPrefs, reloadSchedules, resolveName, toast, variantIdOf]);

  // 事件来的那一刻：state 里还是撤销前的清单，存储里已经是写回后的（useGlobalUndo 先作废缓存再发事件）
  const live = useRef({ list: appPrefs.altCombos, resolveName, variantIdOf, reloadAppPrefs });
  live.current = { list: appPrefs.altCombos, resolveName, variantIdOf, reloadAppPrefs };
  useEffect(() => {
    let latest = 0;
    const onRestored = () => {
      const { list: before, resolveName, variantIdOf, reloadAppPrefs } = live.current;
      const written = appPrefsNow().altCombos;
      const turn = (restoring.current = ++latest);
      void readWorkouts().then(
        rows => {
          if (turn !== latest) return;
          restoring.current = 0;
          const next = recollectAfterUndo(before, written, rows, resolveName, variantIdOf, Date.now());
          if (next === written) return;
          // 系统写入，不记进读库期间可能新开的那一步
          void undoJournal.withoutJournal(async () => writeAltCombos(next));
          reloadAppPrefs();
          scheduleDebouncedFitlogPush();
        },
        err => {
          if (turn === latest) restoring.current = 0;
          console.error('[useAltComboCollector] 撤销后读训练失败:', err);
        },
      );
    };
    window.addEventListener('fitlog:local-restored', onRestored);
    return () => window.removeEventListener('fitlog:local-restored', onRestored);
  }, []);
}
