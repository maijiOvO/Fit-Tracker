/**
 * 这台设备上最近点「结束」的几场，时间线据此给「继续这场」（utils/sessionDate.canResumeFinished）。
 * 存 localStorage（经 storage 门面），不进同步快照、不进撤销日志：只回答「是不是刚在这里点了结束」。
 * 记几场而不是一场：结束 A、又开 B 结束再删掉，A 照样能接回。写的时候丢掉出了窗口的。
 * 刚结束就被划掉时可能没落盘，代价只是这场的菜单里少一项「继续这场」。
 */
import { FINISH_BENCH_PREFIX, RESUME_WINDOW_MS, type FinishBenchRow, type FinishMark } from '../src/utils/sessionDate';
import type { Exercise } from '../types';
import { parseJsonOr, storage } from './appStorage';
import type { RowOp } from './undoJournal';

const KEY = 'fitlog_finish_marks';

export function readFinishMarks(): FinishMark[] {
  const v = parseJsonOr<unknown>(storage.getItem(KEY), null);
  return Array.isArray(v) ? v.filter((m): m is FinishMark => typeof m?.id === 'string' && typeof m?.finishedAt === 'string') : [];
}

const keepsAt = (at: number, id: string) => (m: FinishMark) => m.id !== id && Math.abs(at - Date.parse(m.finishedAt)) < RESUME_WINDOW_MS;

export function markFinished(id: string, finishedAt: string): void {
  const keep = readFinishMarks().filter(keepsAt(Date.parse(finishedAt), id));
  storage.setItem(KEY, JSON.stringify([...keep, { id, finishedAt }]));
}

/**
 * 点结束时随这场一起写的工作台快照（sessionDate.FINISH_BENCH_PREFIX）：写这场的、删掉 markFinished 即将丢掉的那几场的。
 * 快照的寿命跟结束记号一样，所以要删哪些看记号，不用扫 backups 表（里头还放着导入前的整份回滚槽）。
 */
export function finishBenchOps(id: string, finishedAt: string, exercises: Exercise[]): RowOp[] {
  const keep = new Set(readFinishMarks().filter(keepsAt(Date.parse(finishedAt), id)).map(m => m.id));
  const drop = readFinishMarks().filter(m => m.id !== id && !keep.has(m.id));
  const row: FinishBenchRow = { id: FINISH_BENCH_PREFIX + id, finishedAt, exercises };
  return [
    ...drop.map((m): RowOp => ({ store: 'backups', id: FINISH_BENCH_PREFIX + m.id, row: undefined })),
    { store: 'backups', id: row.id, row: row as FinishBenchRow & Record<string, unknown> },
  ];
}
