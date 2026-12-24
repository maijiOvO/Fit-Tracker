/**
 * 动作训练时间编辑（历史训练写回）
 */
import { useCallback } from 'react';
import { Language } from '../../types';
import { patchSession } from '../../services/sessionWrite';
import { scheduleDebouncedFitlogPush } from '../../services/fitlogSyncScheduler';
import { useUiOverlay } from '../contexts/UiOverlayContext';
import { useUserSettingsContext } from '../contexts/UserSettingsContext';
import { useWorkoutContext } from '../contexts/WorkoutContext';
import { useNotSaved } from './useSave';

export interface UseExerciseTimeEditorResult {
  updateExerciseTime: (
    workoutId: string,
    exerciseId: string,
    newTime: string,
  ) => Promise<void>;
}

export function useExerciseTimeEditor(): UseExerciseTimeEditorResult {
  const { lang } = useUserSettingsContext();
  const workoutCtx = useWorkoutContext();
  const { toast } = useUiOverlay();
  const notSaved = useNotSaved();

  const isCn = lang === Language.CN;

  const updateExerciseTime = useCallback(
    async (workoutId: string, exerciseId: string, newTime: string) => {
      try {
        const found = await patchSession(workoutId, w => ({
          ...w,
          exercises: w.exercises.map(ex => (ex.id === exerciseId ? { ...ex, exerciseTime: newTime } : ex)),
        }));
        if (!found) return;
      } catch (err) {
        notSaved(err);
        return;
      }
      await workoutCtx.refreshFromDb();
      scheduleDebouncedFitlogPush();
      toast(isCn ? '动作时间已更新' : 'Exercise time updated', 'success');
    },
    [isCn, notSaved, toast, workoutCtx],
  );

  return { updateExerciseTime };
}
