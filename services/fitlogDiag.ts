/**
 * 锁屏回来灰屏的诊断日志导出：原生 DiagLog（android/.../DiagLog.java）攒在 App 私有目录里，这里读出来交给用户。
 * 读法见 scripts/diag-read.mjs、docs/manual-check.md「锁屏回来全灰时怎么取证」。只有原生壳里有。
 */
import { Capacitor, registerPlugin } from '@capacitor/core';
import { saveTextFile, type SaveOutcome } from './fitlogSaveFile';
import { pad2 } from '../src/utils/format';

const FitlogDiag = registerPlugin<{ read(): Promise<{ text: string }>; copy(o: { text: string }): Promise<void> }>('FitlogDiag');

export const hasDiagLog = (): boolean => Capacitor.isNativePlatform();

export async function exportDiagLog(): Promise<SaveOutcome> {
  const { text } = await FitlogDiag.read();
  const d = new Date();
  const name = `fitlog-diag-${d.getFullYear()}${pad2(d.getMonth() + 1)}${pad2(d.getDate())}-${pad2(d.getHours())}${pad2(d.getMinutes())}.txt`;
  return saveTextFile(name, text, 'text/plain');
}

/**
 * 复制到剪贴板的只是最近一段：整份几百 KB，剪贴板跨进程传不过去，贴进聊天也太长；
 * 灰屏都是刚发生就来取证，要看的在末尾。一次回前台约 80 行，800 行够看最近十来次。
 */
const COPY_LINES = 800;
const diagTail = (text: string): string => text.trimEnd().split('\n').slice(-COPY_LINES).join('\n');

/** 返回复制了多少行 */
export async function copyDiagLog(): Promise<number> {
  const tail = diagTail((await FitlogDiag.read()).text);
  await FitlogDiag.copy({ text: tail });
  return tail ? tail.split('\n').length : 0;
}
