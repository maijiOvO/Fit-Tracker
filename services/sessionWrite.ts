/**
 * 一场训练的落盘，连同它带动的计划状态：结束 / 自动收尾置完成，删掉退回计划中，并进别的场改指过去。
 * 训练行和计划行一个事务：分两笔的话中间崩溃，计划永远停在「计划中」（或指着一场不存在的训练）。
 */
import { isFinished } from '../src/utils/workbench';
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

/**
 * 改已存的一场（改动作时间、删一条动作记录）。盖上新的更新时间，另一台设备合并时才会取这份；
 * 没结束的旧场不盖：盖了会越过 workbenchPersist 的 SETTLE_SINCE_MS，被自动收尾，没动过的底稿变成假组。
 * 按 id 只读一行：整表读的空档里按撤销，撤掉的是更早那一步。没有这场返回 false。
 */
export async function patchSession(workoutId: string, patch: (w: WorkoutSession) => WorkoutSession): Promise<boolean> {
  const w = await db.get<WorkoutSession>('workouts', workoutId);
  if (!w) return false;
  const ended = isFinished(w);
  await db.save('workouts', { ...patch(w), ...(ended ? { updatedAt: new Date().toISOString() } : {}) });
  return true;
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
