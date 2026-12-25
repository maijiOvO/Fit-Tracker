/**
 * 「用这份备份覆盖本机」的确认和写入，两个入口共用：导入页的 JSON（useImportData，只做整份覆盖）和「从备份恢复」（RestoreBackupModal，还能合并）。
 * 两个入口有意分开，各自选文件、写摘要；从确认到重载只有这一份。
 */
import { useCallback } from 'react';
import { Language } from '../../types';
import { useUserSettingsContext } from '../contexts/UserSettingsContext';
import { useUiOverlay } from '../contexts/UiOverlayContext';
import { useWorkoutContext } from '../contexts/WorkoutContext';
import { applyBackup, compareForOverwrite, type ParsedBackup } from '../../services/fitlogBackup';
import { pinNewerBackups } from '../../services/fitlogAutoBackup';
import type { FitlogRemoteSnapshot } from '../../services/fitlogSnapshotTypes';
import { overwriteCompareText, overwriteNote, overwriteTitle, reloadWithFlash, workbenchDropNote } from '../components/data/flash';
import { blockBack } from './useBackClose';

export function useOverwriteBackup() {
  const isCn = useUserSettingsContext().lang === Language.CN;
  const { confirm } = useUiOverlay();
  const { currentWorkout, discardWorkbenchWith } = useWorkoutContext();
  const benchInUse = currentWorkout.exercises.length > 0;

  /** 确认框：备份和本机并排，再接 detail（这一份里有什么、会换掉什么），工作台上有东西也说一句。纯文本渲染，不能写 markdown */
  const confirmOverwrite = useCallback(
    (parsed: ParsedBackup, local: FitlogRemoteSnapshot, detail: string) => {
      const compare = compareForOverwrite(parsed, local);
      return confirm({
        title: overwriteTitle(compare.older, isCn),
        message: overwriteCompareText(compare, isCn) + '\n\n' + detail + (benchInUse ? '\n\n' + workbenchDropNote(isCn) : ''),
        confirmLabel: isCn ? '覆盖' : 'Replace',
        danger: true,
      });
    },
    [benchInUse, confirm, isCn],
  );

  /** 写入并重载，工作台上那场跟着丢。messageOf 在写成之后调，要顺带设备份文件夹就在里面做。写不成就抛，由调用方报 */
  const overwriteWith = useCallback(
    async (parsed: ParsedBackup, messageOf: () => string | Promise<string>) => {
      // 写数据的这段时间返回键不理（审查 B11）：写到一半把页面关了只会更糟
      blockBack(true);
      try {
        const pushed = await discardWorkbenchWith(() => applyBackup(parsed));
        const message = await messageOf();
        // 覆盖成的可能是较旧的一份：备份文件夹里比它新的钉住，不被之后的清理删掉（gap-1）
        await pinNewerBackups(parsed.exportedAt);
        reloadWithFlash(message, overwriteNote(pushed, isCn));
      } finally {
        blockBack(false);
      }
    },
    [discardWorkbenchWith, isCn],
  );

  return { confirmOverwrite, overwriteWith };
}
