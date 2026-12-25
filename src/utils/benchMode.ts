/**
 * 训练页现在在做什么：在练、改旧训练、排计划、编辑动作组合。
 * 从 editingWorkoutId 现算，不另存一份：它同时是编辑草稿 / 计划工作台的 id，自动落盘和撤销都认它。
 */
import { planDraftKeyOf, planIsTemplate } from './planBench';

export type BenchMode = 'live' | 'edit' | 'plan' | 'combo';

export function benchModeOf(editingWorkoutId: string | null): BenchMode {
  if (!editingWorkoutId) return 'live';
  const key = planDraftKeyOf(editingWorkoutId);
  return key === null ? 'edit' : planIsTemplate(key) ? 'combo' : 'plan';
}

/** 组都是打算做的，不是做过的：排计划和编辑动作组合 */
export const isPlanning = (mode: BenchMode): boolean => mode === 'plan' || mode === 'combo';
