/**
 * 一场训练的落盘，连同它带动的计划状态：结束 / 自动收尾置完成，删掉退回计划中，并进别的场改指过去。
 * 训练行和计划行一个事务：分两笔的话中间崩溃，计划永远停在「计划中」（或指着一场不存在的训练）。
 */
import type { ScheduledWorkout, WorkoutSession } from '../types';
import { db } from './db';
import type { RowOp } from './undoJournal';
import { activeOp } from './workbenchPersist';

/** 这里写过计划表：ScheduleContext 据此重读 */
export const PLANS_WRITTEN_EVENT = 'fitlog:plans-written';

const readPlans = () => db.getAll<ScheduledWorkout>('scheduledWorkouts');

/** 这场完成的那条计划。bySystem（自动收尾）：计划已经记成完成的不改指 */
async function donePlans(w: WorkoutSession, bySystem: boolean): Promise<ScheduledWorkout[]> {
  const id = w.fromSchedule?.scheduleId;
  if (!id) return [];
  return (await readPlans())
    .filter(p => p.id === id && p.status !== 'template' && !(bySystem && p.status === 'completed'))
    .map(p => ({ ...p, status: 'completed' as const, linkedWorkoutId: w.id, updatedAt: new Date().toISOString() }));
}

/**
 * 指着这场的计划：删掉时退回「计划中」（审查 A21：原来计划还标着完成、指着一场不存在的训练）；
 * 给了 relinkTo 是并进了那一场，改指过去、照旧算完成。
 */
async function linkedPlans(workoutId: string, relinkTo?: string): Promise<ScheduledWorkout[]> {
  const updatedAt = new Date().toISOString();
  return (await readPlans())
    .filter(p => p.linkedWorkoutId === workoutId)
    .map(p => (relinkTo ? { ...p, linkedWorkoutId: relinkTo, updatedAt } : { ...p, status: 'planned' as const, linkedWorkoutId: undefined, updatedAt }));
}

const sessionOp = (w: WorkoutSession): RowOp => ({ store: 'workouts', id: w.id, row: w as WorkoutSession & Record<string, unknown> });

async function commitWithPlans(ops: RowOp[], plans: ScheduledWorkout[]): Promise<void> {
  await db.commit([...ops, ...plans.map(p => ({ store: 'scheduledWorkouts', id: p.id, row: p as ScheduledWorkout & Record<string, unknown> }))]);
  if (plans.length && typeof window !== 'undefined') window.dispatchEvent(new CustomEvent(PLANS_WRITTEN_EVENT));
}

/** 写一场结束了的训练 */
export async function writeFinished(w: WorkoutSession, bySystem: boolean, extra: RowOp[] = []): Promise<void> {
  await commitWithPlans([sessionOp(w), ...extra], await donePlans(w, bySystem));
}

export async function removeSession(workoutId: string): Promise<void> {
  await commitWithPlans([{ store: 'workouts', id: workoutId, row: undefined }], await linkedPlans(workoutId));
}

/**
 * 合并后那场写入、被并那场删掉（连墓碑）是一个事务：分两笔的话中途被杀两场并存、同一批组记两遍。
 * onBench：合并后那场接着在工作台上练。
 */
export async function writeAbsorbed(merged: WorkoutSession, goneId: string, onBench: boolean): Promise<void> {
  await commitWithPlans(
    [sessionOp(merged), { store: 'workouts', id: goneId, row: undefined }, ...(onBench ? [activeOp(merged.id)] : [])],
    await linkedPlans(goneId, merged.id),
  );
}
