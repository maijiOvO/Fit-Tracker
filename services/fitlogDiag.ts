/**
 * 锁屏回来灰屏的诊断日志导出：原生 DiagLog（android/.../DiagLog.java）攒在 App 私有目录里，这里读出来交给用户。
 * 读法见 scripts/diag-read.mjs、docs/manual-check.md「锁屏回来全灰时怎么取证」。只有原生壳里有。
 */
import { Capacitor, registerPlugin } from '@capacitor/core';
import { saveTextFile, type SaveOutcome } from './fitlogSaveFile';
import { pad2 } from '../src/utils/format';

const FitlogDiag = registerPlugin<{ read(): Promise<{ text: string }> }>('FitlogDiag');

export const hasDiagLog = (): boolean => Capacitor.isNativePlatform();

export async function exportDiagLog(): Promise<SaveOutcome> {
  const { text } = await FitlogDiag.read();
  const d = new Date();
  const name = `fitlog-diag-${d.getFullYear()}${pad2(d.getMonth() + 1)}${pad2(d.getDate())}-${pad2(d.getHours())}${pad2(d.getMinutes())}.txt`;
  return saveTextFile(name, text, 'text/plain');
}
