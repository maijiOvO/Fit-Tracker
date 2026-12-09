/**
 * 两场合一场的落盘（并入上一场、继续这场吸收误结束后新开的那场）。
 */
import type { WorkoutSession } from '../types';
import { db } from './db';
import { recordTombstone } from './fitlogTombstones';

/** 写合并后的那场、删掉被并的那场；between 在两步之间跑（换工作台） */
export async function writeAbsorbed(merged: WorkoutSession, goneId: string, between: () => void): Promise<void> {
  await db.save('workouts', merged);
  between();
  await db.delete('workouts', goneId);
  recordTombstone('workouts', goneId);
}
