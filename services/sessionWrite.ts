/**
 * 两场合一场的落盘（并入上一场、继续这场吸收误结束后新开的那场）。
 */
import type { WorkoutSession } from '../types';
import { db } from './db';

/** 合并后那场写入、被并那场删掉（连墓碑）是一个事务：分两笔的话中途被杀两场并存、同一批组记两遍 */
export function writeAbsorbed(merged: WorkoutSession, goneId: string): Promise<void> {
  return db.commit([
    { store: 'workouts', id: merged.id, row: merged as WorkoutSession & Record<string, unknown> },
    { store: 'workouts', id: goneId, row: undefined },
  ]);
}
