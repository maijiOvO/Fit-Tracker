/**
 * 从单个备份文件恢复（覆盖式）+ 撤销上一次恢复 / 导入。
 *
 * 这条路只做覆盖：「把 app 恢复成这份文件里的样子」，代价由导入前的回滚槽兜住。
 * 要合并、要看摘要和多份备份，走「从备份恢复」（RestoreBackupModal，合并时本机删过的不捞回，见 mergeBackup）。
 */
import { useCallback } from 'react';
import { Language } from '../../types';
import { useUserSettingsContext } from '../contexts/UserSettingsContext';
import { useUiOverlay } from '../contexts/UiOverlayContext';
import { useWorkoutContext } from '../contexts/WorkoutContext';
import {
  BackupParseError,
  parseBackupFile,
  rollbackImport,
} from '../../services/fitlogBackup';
import { collectLocalSnapshot } from '../../services/fitlogRemote';
import { backupParseErrorText, legacyNote, overwriteFailedText, overwriteNote, reloadWithFlash, skippedNote, undoImportWarning } from '../components/data/flash';
import { blockBack } from './useBackClose';
import { useOverwriteBackup } from './useOverwriteBackup';
import { pickFile } from '../../services/fitlogPickFile';
import { plural } from '../utils/format';

export function useImportData(
  setBusy: (busy: boolean) => void,
): () => Promise<void> {
  const settingsCtx = useUserSettingsContext();
  const { toast } = useUiOverlay();
  const { confirmOverwrite, overwriteWith } = useOverwriteBackup();

  return useCallback(async () => {
    const lang = settingsCtx.lang;
    const isCn = lang === Language.CN;

    const file = await pickFile('application/json,.json');
    if (!file) return;

    let parsed;
    try {
      parsed = parseBackupFile(await file.text());
    } catch (error) {
      toast(backupParseErrorText(error instanceof BackupParseError ? error.message : '', isCn), 'error');
      return;
    }

    const { counts } = parsed;
    const summary = isCn
      ? `备份包含 ${counts.workouts} 场训练、${counts.weightLogs} 条体重、${counts.goals} 个目标、${counts.scheduledWorkouts} 条计划。`
      : `Backup has ${counts.workouts} ${plural(counts.workouts, 'workout')}, ${counts.weightLogs} ${plural(counts.weightLogs, 'weight entry', 'weight entries')}, ${counts.goals} ${plural(counts.goals, 'goal')}, ${counts.scheduledWorkouts} scheduled.`;
    const warning = isCn
      ? '\n\n当前数据将整份替换，可撤销。'
      : '\n\nThis replaces your current data entirely, no merge (an undoable copy is saved first).';

    const detail =
      summary +
      (parsed.skipped ? (isCn ? '' : ' ') + skippedNote(parsed.skipped, isCn) : '') +
      (parsed.legacy ? '\n\n' + legacyNote(isCn) : '') +
      warning;
    if (!(await confirmOverwrite(parsed, await collectLocalSnapshot(), detail))) return;

    try {
      setBusy(true);
      await overwriteWith(parsed, () => (isCn ? '已恢复' : 'Restored'));
    } catch (error) {
      console.error('Import failed:', error);
      toast(overwriteFailedText(error, isCn, { cn: '导入', en: 'Import' }), 'error');
      setBusy(false);
    }
  }, [confirmOverwrite, overwriteWith, setBusy, settingsCtx, toast]);
}

/**
 * newer：恢复 / 导入 / 重置之后新记、改过的训练数（撤销会一起丢掉，确认框里要说，审查 A25）。
 * 工作台上进行中的那场不算、也不丢：交给 rollbackImport 一起写进去（keepWorkbenchWith，C62）。
 */
export function useRollbackImport(): (newer?: number) => Promise<void> {
  const settingsCtx = useUserSettingsContext();
  const { confirm, toast } = useUiOverlay();
  const { currentWorkout, keepWorkbenchWith } = useWorkoutContext();

  return useCallback(async (newer = 0) => {
    const isCn = settingsCtx.lang === Language.CN;
    const go = await confirm({
      title: isCn ? '撤销上次恢复、导入或重置？' : 'Undo last restore, import or reset?',
      message: undoImportWarning(newer, currentWorkout.exercises.length > 0 ? 'kept' : 'none', isCn),
      confirmLabel: isCn ? '撤销' : 'Undo',
      danger: true,
    });
    if (!go) return;
    try {
      blockBack(true);
      const pushed = await keepWorkbenchWith(live => rollbackImport(live)).finally(() => blockBack(false));
      // 撤销到空状态时，补的那次备份由「没有用户数据不写」跳过，这里不用另判
      reloadWithFlash(isCn ? '已撤销' : 'Undone', overwriteNote(pushed, isCn));
    } catch (error) {
      console.error('Rollback failed:', error);
      toast(
        error instanceof Error && error.message === 'no-rollback'
          ? isCn ? '之前的副本已过期（只留 7 天）' : 'The saved copy has expired (kept 7 days)'
          : overwriteFailedText(error, isCn, { cn: '撤销', en: 'Undo' }),
        'error',
      );
    }
  }, [confirm, currentWorkout.exercises.length, keepWorkbenchWith, settingsCtx, toast]);
}
