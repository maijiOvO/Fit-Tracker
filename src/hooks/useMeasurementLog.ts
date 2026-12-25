/**
 * 身体指标整项的改名 / 删除（单条记录的录入、修改、删除在 BodyEntryModal，一次记几项在 BodyLogModal）
 */
import { useCallback } from 'react';
import { Language } from '../../types';
import { db } from '../../services/db';
import { deleteMetric as deleteMetricRows } from '../../services/metricDelete';
import { scheduleDebouncedFitlogPush } from '../../services/fitlogSyncScheduler';
import { useGoalsContext } from '../contexts/GoalsContext';
import { useUiOverlay } from '../contexts/UiOverlayContext';
import { useSave } from './useSave';
import { useUserSettingsContext } from '../contexts/UserSettingsContext';
import { plural } from '../utils/format';
import { metricRename } from '../utils/measurementLog';

export interface UseMeasurementLogResult {
  /** 整项改名（绑它的目标跟着改指；新名字已有就是并进去，先确认）；改成同名不写库。返回改成的名字，没改＝ null */
  renameMetric: (from: string, to: string) => Promise<string | null>;
  /** 整项删除：先弹确认框（§12.5 通则 3 规则 1），确定后删掉这个名字下的全部记录 */
  deleteMetric: (name: string) => Promise<void>;
}

export function useMeasurementLog(): UseMeasurementLogResult {
  const settingsCtx = useUserSettingsContext();
  const { confirm, confirmDelete, toast } = useUiOverlay();
  const { goals, refreshFromDb: refreshGoals } = useGoalsContext();

  const lang = settingsCtx.lang;
  const isCn = lang === Language.CN;
  const measurements = settingsCtx.measurements;

  const save = useSave();

  const renameMetric = useCallback(
    async (from: string, to: string) => {
      const { rows, goals: moved, merge, refused } = metricRename(measurements, goals, from, to, new Date().toISOString());
      if (refused) toast(isCn ? '体重单独记，指标不能叫这个名字' : 'Weight is tracked on its own; pick another name', 'error');
      if (rows.length === 0) return null;
      // 撞名＝两项并成一项，记录混在一起分不回来：先问（§12.5 通则 3 规则 1）
      if (merge) {
        const ok = await confirm({
          title: isCn ? `把「${from}」并入「${merge.into}」？` : `Merge "${from}" into "${merge.into}"?`,
          message: isCn
            ? `「${from}」${merge.fromCount} 条和「${merge.into}」${merge.intoCount} 条合成一项，并了就分不回来。`
            : `${merge.fromCount} from "${from}" and ${merge.intoCount} from "${merge.into}" become one metric. This can't be split back.`,
          confirmLabel: isCn ? '并入' : 'Merge',
          danger: true,
        });
        if (!ok) return null;
      }
      // 记录和绑它的目标同一个事务写：全局撤销记成一步、一下撤回。id 不变，不用墓碑
      const ok = await save(
        () => db.saveMany('custom_metrics', rows, moved.map(g => ({ store: 'goals', id: g.id, row: { ...g } }))),
        () => Promise.all([settingsCtx.reloadFromIndexedDb(), refreshGoals()]),
      );
      if (!ok) return null;
      scheduleDebouncedFitlogPush();
      return rows[0].name;
    },
    [confirm, goals, isCn, measurements, refreshGoals, save, settingsCtx, toast],
  );

  /**
   * 整项删除要先问（2026-11-24 作者定，§12.5 通则 3 规则 1）：一碰丢掉一整项的全部记录，
   * 全局撤销只在内存里、重启就没了，和删整场训练同一个理由。
   */
  const deleteMetric = useCallback(
    async (name: string) => {
      const n = measurements.filter(m => m.name === name).length;
      if (n === 0) return;
      const ok = await confirmDelete({
        name,
        impact: isCn ? `这一项的 ${n} 条记录都会删掉。` : `All ${n} ${plural(n, 'entry', 'entries')} of this measurement will be removed.`,
      });
      if (!ok) return;
      if (await save(() => deleteMetricRows(measurements, name), settingsCtx.reloadFromIndexedDb)) scheduleDebouncedFitlogPush();
    },
    [confirmDelete, isCn, measurements, save, settingsCtx],
  );

  return {
    renameMetric,
    deleteMetric,
  };
}
