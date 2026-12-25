/**
 * 身体指标的录入 / 编辑 / 删除
 */
import React, { useCallback, useState } from 'react';
import { Language, Measurement } from '../../types';
import { db } from '../../services/db';
import { deleteMetric as deleteMetricRows } from '../../services/metricDelete';
import { scheduleDebouncedFitlogPush } from '../../services/fitlogSyncScheduler';
import { FITLOG_SOLO_USER_ID } from '../../services/fitlogSolo';
import { useGoalsContext } from '../contexts/GoalsContext';
import { useUiOverlay } from '../contexts/UiOverlayContext';
import { useSave } from './useSave';
import { useUserSettingsContext } from '../contexts/UserSettingsContext';
import { localYmd } from '../utils/dateUtils';
import { canonicalMetricName, latestByMetric, metricRename, moveToLocalDay, notAfterToday } from '../utils/measurementLog';

export interface MeasurementForm {
  name: string;
  value: string;
  unit: string;
  /** 这条记在哪一天（本地日期 YYYY-MM-DD）：新记默认今天，可以往前补记 */
  date: string;
}

export interface UseMeasurementLogResult {
  showMeasureModal: boolean;
  editingMeasurementId: string | null;
  measureForm: MeasurementForm;
  setMeasureForm: React.Dispatch<React.SetStateAction<MeasurementForm>>;

  handleSaveMeasurement: () => Promise<void>;
  /** 删掉正在改的那一条（入口只在「修改记录」弹窗里），先确认 */
  handleDeleteMeasurement: () => Promise<void>;
  triggerEditMeasurement: (item: Measurement) => void;
  /** 整项改名（绑它的目标跟着改指；新名字已有就是并进去，先确认）；改成同名不写库。返回改成的名字，没改＝ null */
  renameMetric: (from: string, to: string) => Promise<string | null>;
  /** 整项删除：先弹确认框（§12.5 例外），确定后删掉这个名字下的全部记录 */
  deleteMetric: (name: string) => Promise<void>;
  /** 往这一项里记一条（新指标在 BodyLogModal 里建） */
  openAddMeasurementEntry: (name: string) => void;
  closeMeasureModal: () => void;
}

export function useMeasurementLog(): UseMeasurementLogResult {
  const settingsCtx = useUserSettingsContext();
  const { confirm, confirmDelete, toast } = useUiOverlay();
  const { goals, refreshFromDb: refreshGoals } = useGoalsContext();

  const lang = settingsCtx.lang;
  const isCn = lang === Language.CN;
  const measurements = settingsCtx.measurements;

  const [showMeasureModal, setShowMeasureModal] = useState(false);
  const [editingMeasurementId, setEditingMeasurementId] = useState<string | null>(null);
  const [measureForm, setMeasureForm] = useState<MeasurementForm>({
    name: '',
    value: '',
    unit: '',
    date: localYmd(new Date()),
  });
  const save = useSave();

  const handleSaveMeasurement = useCallback(async () => {
    // 名字去掉首尾空格、只差大小写的并到已有那项：「腰围 」「waist」原来会和「腰围」「Waist」成两个指标（审查 C79）
    const name = canonicalMetricName(measurements, measureForm.name);
    if (!name || !measureForm.value || !measureForm.date) {
      toast(isCn ? '还没填完' : 'Some fields are empty', 'error');
      return;
    }
    const now = new Date().toISOString();
    // 改某一条：日期没动就保留原来的时刻；新记：今天＝现在，补记＝那天的这个钟点
    const existing = editingMeasurementId ? measurements.find(m => m.id === editingMeasurementId) : undefined;
    const entry: Measurement = {
      id: editingMeasurementId || Date.now().toString(),
      userId: FITLOG_SOLO_USER_ID,
      name,
      value: parseFloat(measureForm.value),
      unit: measureForm.unit.trim(),
      date: moveToLocalDay(existing?.date ?? now, notAfterToday(measureForm.date, new Date(now))),
      updatedAt: now,
    };
    if (!(await save(() => db.save('custom_metrics', entry), settingsCtx.reloadFromIndexedDb))) return;
    scheduleDebouncedFitlogPush();
    setShowMeasureModal(false);
    setEditingMeasurementId(null);
  }, [editingMeasurementId, isCn, measureForm, measurements, save, settingsCtx, toast]);

  const renameMetric = useCallback(
    async (from: string, to: string) => {
      const { rows, goals: moved, merge, refused } = metricRename(measurements, goals, from, to, new Date().toISOString());
      if (refused) toast(isCn ? '体重单独记，指标不能叫这个名字' : 'Weight is tracked on its own; pick another name', 'error');
      if (rows.length === 0) return null;
      // 撞名＝两项并成一项，记录混在一起分不回来：先问（§12.5 例外）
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
   * 整项删除要先问（2026-11-24 作者定，§12.5 例外）：一碰丢掉一整项的全部记录，
   * 全局撤销只在内存里、重启就没了，和删整场训练同一个理由。
   */
  const deleteMetric = useCallback(
    async (name: string) => {
      const n = measurements.filter(m => m.name === name).length;
      if (n === 0) return;
      const ok = await confirm({
        message: isCn ? `删除「${name}」的全部 ${n} 条记录？` : `Delete all ${n} ${n === 1 ? 'entry' : 'entries'} of "${name}"?`,
        danger: true,
        confirmLabel: isCn ? '删除' : 'Delete',
      });
      if (!ok) return;
      if (await save(() => deleteMetricRows(measurements, name), settingsCtx.reloadFromIndexedDb)) scheduleDebouncedFitlogPush();
    },
    [confirm, isCn, measurements, save, settingsCtx],
  );

  const handleDeleteMeasurement = useCallback(async () => {
    const row = measurements.find(m => m.id === editingMeasurementId);
    if (!row) return;
    const day = localYmd(new Date(row.date));
    const ok = await confirmDelete({
      name: `${row.name} ${row.value} ${row.unit}`.trim(),
      impact: isCn ? `只删 ${day} 记的这一条。` : `Only the entry logged on ${day} is removed.`,
    });
    if (!ok) return;
    if (!(await save(() => db.delete('custom_metrics', row.id), settingsCtx.reloadFromIndexedDb))) return;
    scheduleDebouncedFitlogPush();
    setShowMeasureModal(false);
    setEditingMeasurementId(null);
  }, [confirmDelete, editingMeasurementId, isCn, measurements, save, settingsCtx]);

  const triggerEditMeasurement = useCallback((item: Measurement) => {
    setEditingMeasurementId(item.id);
    setMeasureForm({ name: item.name, value: item.value.toString(), unit: item.unit, date: localYmd(new Date(item.date)) });
    setShowMeasureModal(true);
  }, []);

  /**
   * 新记一条（审查 A18）：一律清掉「正在改哪一条」——原来「改 → 取消 → 新记」会以编辑态打开、保存时把那一条覆盖掉。
   * 单位跟这个指标最近一条用的（腰围记 cm 的下次还是 cm），弹窗里不给改
   */
  const openAddMeasurementEntry = useCallback(
    (name: string) => {
      setEditingMeasurementId(null);
      setMeasureForm({
        name,
        value: '',
        unit: latestByMetric(measurements).find(m => m.name === name)?.unit ?? '',
        date: localYmd(new Date()),
      });
      setShowMeasureModal(true);
    },
    [measurements],
  );

  /** 关弹窗：编辑态一起清掉，下次打开不会还挂着那一条 */
  const closeMeasureModal = useCallback(() => {
    setShowMeasureModal(false);
    setEditingMeasurementId(null);
  }, []);

  return {
    showMeasureModal,
    editingMeasurementId,
    measureForm,
    setMeasureForm,
    handleSaveMeasurement,
    handleDeleteMeasurement,
    triggerEditMeasurement,
    renameMetric,
    deleteMetric,
    openAddMeasurementEntry,
    closeMeasureModal,
  };
}
