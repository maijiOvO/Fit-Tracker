/** 选一个备份文件并解析。没选、或解析不了（弹提示说原因）返回 null */
import { BackupParseError, parseBackupFile, type ParsedBackup } from '../../../services/fitlogBackup';
import { pickFile } from '../../../services/fitlogPickFile';
import type { ToastVariant } from '../../contexts/UiOverlayContext';
import { backupParseErrorText } from './flash';

/** 必须是点击处理里的第一个调用，前面不能有 await：丢了用户激活，WebView 不弹选择器 */
export async function pickBackup(isCn: boolean, toast: (message: string, variant?: ToastVariant) => void): Promise<{ file: File; parsed: ParsedBackup } | null> {
  const file = await pickFile('application/json,.json');
  if (!file) return null;
  try {
    return { file, parsed: parseBackupFile(await file.text()) };
  } catch (e) {
    toast(backupParseErrorText(e instanceof BackupParseError ? e.message : '', isCn), 'error');
    return null;
  }
}
