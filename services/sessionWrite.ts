/**
 * 一场训练的落盘，连同它带动的计划状态：结束 / 自动收尾置完成，删掉退回计划中，并进别的场改指过去。
 */
import type { ScheduledWorkout, WorkoutSession } from '../types';
import { db } from './db';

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

async function writePlans(plans: ScheduledWorkout[]): Promise<void> {
  if (!plans.length) return;
  for (const p of plans) await db.save('scheduledWorkouts', p);
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent(PLANS_WRITTEN_EVENT));
}

/** 写一场结束了的训练 */
export async function writeFinished(w: WorkoutSession, bySystem: boolean): Promise<void> {
  const plans = await donePlans(w, bySystem);
  await db.save('workouts', w);
  await writePlans(plans);
}

export async function removeSession(workoutId: string): Promise<void> {
  const plans = await linkedPlans(workoutId);
  await db.delete('workouts', workoutId);
  await writePlans(plans);
}

/** 合并后那场写入、被并那场删掉（连墓碑）是一个事务：分两笔的话中途被杀两场并存、同一批组记两遍 */
export async function writeAbsorbed(merged: WorkoutSession, goneId: string): Promise<void> {
  const plans = await linkedPlans(goneId, merged.id);
  await db.commit([
    { store: 'workouts', id: merged.id, row: merged as WorkoutSession & Record<string, unknown> },
    { store: 'workouts', id: goneId, row: undefined },
  ]);
  await writePlans(plans);
}
