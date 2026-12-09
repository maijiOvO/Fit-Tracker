/**
 * 体重日志的录入 / 编辑 / 删除
 */
import React, { useCallback, useRef, useState } from 'react';
import { Language, WeightEntry } from '../../types';
import { db } from '../../services/db';
import { KG_TO_LBS } from '../constants';
import { clampBodyweightD } from '../utils/load';
import { localYmd } from '../utils/dateUtils';
import { formatBodyWeight, unitText } from '../utils/format';
import { moveToLocalDay } from '../utils/measurementLog';
import { scheduleDebouncedFitlogPush } from '../../services/fitlogSyncScheduler';
import { FITLOG_SOLO_USER_ID } from '../../services/fitlogSolo';
import { useUserSettingsContext } from '../contexts/UserSettingsContext';
import { useUiOverlay } from '../contexts/UiOverlayContext';

export interface UseWeightLogResult {
  showWeightInput: boolean;
  weightInputValue: string;
  setWeightInputValue: React.Dispatch<React.SetStateAction<string>>;
  /** 弹窗里的日期（本地 YYYY-MM-DD）：新记默认今天，编辑是那条原来的日子 */
  weightInputDate: string;
  setWeightInputDate: React.Dispatch<React.SetStateAction<string>>;
  editingWeightId: string | null;

  openNewWeight: () => void;
  closeWeightInput: () => void;
  handleLogWeight: () => Promise<void>;
  /** 删正在编辑的这一条（先确认） */
  handleDeleteEditingWeight: () => Promise<void>;
  triggerEditWeight: (entry: WeightEntry) => void;
}

export function useWeightLog(
  /** 触发 dashboard 切到该项目，沿用旧行为 */
  onWeightSaved?: () => void,
): UseWeightLogResult {
  const settingsCtx = useUserSettingsContext();
  const { toast, confirmDelete } = useUiOverlay();

  const lang = settingsCtx.lang;
  const isCn = lang === Language.CN;
  const unit = settingsCtx.unit;
  const weightEntries = settingsCtx.weightEntries;

  const [showWeightInput, setShowWeightInput] = useState(false);
  const [weightInputValue, setWeightInputValue] = useState('');
  const [weightInputDate, setWeightInputDate] = useState(() => localYmd(new Date()));
  const [editingWeightId, setEditingWeightId] = useState<string | null>(null);
  /** 正在存：写库的空档里第二下「保存」不再多记一条（X3-06）。只在 finally 里放开 */
  const savingRef = useRef(false);

  const closeWeightInput = useCallback(() => {
    setShowWeightInput(false);
    setEditingWeightId(null);
    setWeightInputValue('');
  }, []);

  const openNewWeight = useCallback(() => {
    setEditingWeightId(null);
    setWeightInputValue('');
    setWeightInputDate(localYmd(new Date()));
    setShowWeightInput(true);
  }, []);

  const parseWeightToKg = (val: number) => (unit === 'kg' ? val : val / KG_TO_LBS);

  const handleLogWeight = useCallback(async () => {
    if (!weightInputValue || !weightInputDate) return;
    const w = Number(weightInputValue);
    if (!Number.isFinite(w)) return;
    if (savingRef.current) return;
    savingRef.current = true;
    try {
      const now = new Date().toISOString();
      // 不能记到将来：日期框 max 是今天，手打的更晚的日子也按今天算
      const today = localYmd(new Date());
      const day = weightInputDate > today ? today : weightInputDate;
      // 改某一条：日期没动就保留原来的时刻；新记：今天＝现在，补记＝那天的这个钟点（同一天两条分得出先后）
      const old = editingWeightId ? weightEntries.find(we => we.id === editingWeightId) : undefined;

      const entry: WeightEntry = {
        id: editingWeightId || Date.now().toString(),
        userId: FITLOG_SOLO_USER_ID,
        // 20~300 kg（显示单位下的等值）以外的不是体重，是手滑：输入框失焦也夹，这里是写进库前的最后一道
        weight: parseWeightToKg(clampBodyweightD(w, unit === 'lbs' ? 'lbs' : 'kg')),
        date: moveToLocalDay(old?.date ?? now, day),
        updatedAt: now,
      };
      await db.save('weightLogs', entry);

      // 体重目标的当前值在目标卡上现算（goalProgress.weightGoalCurrent），不再写回 goals
      await settingsCtx.refreshWeightEntries();
      scheduleDebouncedFitlogPush();
      closeWeightInput();
      onWeightSaved?.();
    } finally {
      savingRef.current = false;
    }
  }, [
    closeWeightInput,
    editingWeightId,
    onWeightSaved,
    settingsCtx,
    unit,
    weightEntries,
    weightInputDate,
    weightInputValue,
  ]);

  const handleDeleteEditingWeight = useCallback(async () => {
    const entry = weightEntries.find(w => w.id === editingWeightId);
    if (!entry) return;
    // 规则 1：删已存盘的先确认；入口只在编辑弹窗里（历史列表的行上不放删除键）
    const ok = await confirmDelete({
      name: `${isCn ? '体重' : 'Weight'} ${formatBodyWeight(entry.weight, unit)} ${unitText(unit)}`,
      impact: isCn ? '只删这一条体重记录。' : 'Only this weight entry is removed.',
    });
    if (!ok) return;
    try {
      await settingsCtx.deleteWeightEntry(entry.id);
      closeWeightInput();
    } catch (error) {
      console.error('Delete failed', error);
      toast(isCn ? '删除失败' : 'Delete failed', 'error');
    }
  }, [closeWeightInput, confirmDelete, editingWeightId, isCn, settingsCtx, toast, unit, weightEntries]);

  const triggerEditWeight = useCallback(
    (entry: WeightEntry) => {
      setEditingWeightId(entry.id);
      setWeightInputDate(localYmd(new Date(entry.date)));
      const currentVal = unit === 'kg' ? entry.weight : entry.weight * KG_TO_LBS;
      setWeightInputValue(currentVal.toFixed(1).replace(/\.0$/, ''));
      setShowWeightInput(true);
    },
    [unit],
  );

  return {
    showWeightInput,
    weightInputValue,
    setWeightInputValue,
    weightInputDate,
    setWeightInputDate,
    editingWeightId,
    openNewWeight,
    closeWeightInput,
    handleLogWeight,
    handleDeleteEditingWeight,
    triggerEditWeight,
  };
}
