/**
 * 换馆 / 改今天这个馆的档案 —— docs/design-plates.md §3「馆档案」。
 *
 * 换馆＝换了一套片子：没做完的组按新馆的片子 / 档位重新取整（reRoundPending）；做完的不动。
 * 切单位不走这里：只换显示，存的 kg 一个不动（UserSettingsContext.changeUnit）。
 *
 * 换馆还要重新挑底稿来源（2026-10-20「换馆重量」A）：全是没动过底稿的卡按新馆找上一次（本馆优先），
 * 挑出来的不是现在这一场就重铺；有做完 / 改过的组的卡只重新取整。
 */
import { useCallback } from 'react';
import type { WorkoutSession } from '../../types';
import { useWorkoutContext } from '../contexts/WorkoutContext';
import { useExercisePrefs } from '../contexts/ExercisePrefsContext';
import { reRoundPending, roundPrefill, useLoadRounder } from './useLoadRounder';
import { planSlot } from '../utils/planBench';
import { usesSignedLoad } from '../utils/load';
import { draftFrom, isPristineDraftCard, lastFinder, scopeOf, withSource } from '../utils/prefillSource';
import type { GymProfile } from '../utils/loadable';
import { useGymScopedPR } from './useLoadKind';
import type { BenchMode } from '../utils/benchMode';

export function useGymSwitch() {
  const { workouts } = useWorkoutContext();
  const { resolveName, variantIdOf, getActiveMetrics, signedLoadOf } = useExercisePrefs();
  const rounderFor = useLoadRounder();
  const gymScoped = useGymScopedPR();

  const reRound = useCallback(
    (
      w: WorkoutSession,
      gym: string | undefined,
      gyms: Record<string, GymProfile> | undefined,
      repick: boolean,
      mode: BenchMode,
    ): WorkoutSession => ({
      ...w,
      exercises: (w.exercises ?? []).map((e, i) => {
        const r = rounderFor(e, gym, gyms);
        if (repick && isPristineDraftCard(e.sets)) {
          // 真重量的器材不按馆重挑（审查 A11）：最近一次就是最近一次
          const vid = variantIdOf(e);
          const hit = gymScoped(e) ? lastFinder({ workouts, resolveName, variantIdOf, gymScoped }, { name: e.name, variantId: vid, warm: e.warm }, scopeOf(w, mode))(vid ?? '') : null;
          if (hit && hit.workout.date !== e.prefillFrom) {
            const { sets, source } = draftFrom(hit, e, {
              // 这场里同项目有几张卡：第 k 张抄新来源那场的第 k 张
              slot: planSlot(w.exercises ?? [], i, resolveName, x => variantIdOf(x) || undefined),
              idPrefix: `${Date.now()}_${i}`,
              metrics: getActiveMetrics(e.name),
              signed: usesSignedLoad(e, signedLoadOf(e)),
              round: (ghosts, card) => roundPrefill(ghosts, card, r, gym),
            });
            return { ...withSource(e, source), sets };
          }
        }
        const sets = reRoundPending(e.sets ?? [], e, r, gym);
        return sets === e.sets ? e : { ...e, sets };
      }),
    }),
    [rounderFor, workouts, resolveName, variantIdOf, getActiveMetrics, gymScoped, signedLoadOf],
  );

  /**
   * 手动换馆：按新馆的片子 / 档位把没做完的组重新取整。顶栏单位不动——它只管读，卡按馆写（useLoadRounder.cardUnitOf）。
   * mode 说的是 w 这一场（放在一边的那场一直是 live）。gyms：刚存的档案（编辑完今天这个馆时传，context 还没刷新）。
   */
  const switchGym = useCallback(
    (w: WorkoutSession, mode: BenchMode, gym: string | undefined, gyms?: Record<string, GymProfile>): WorkoutSession => {
      // 点了已经选着的馆（又没改档案）：什么都不动，免得误触把手打的数重新取整
      if (!gyms && gym === w.gym) return w;
      const next = { ...w };
      if (gym) next.gym = gym;
      else delete next.gym;
      // 换了馆才重新挑底稿来源；只是改了今天这个馆的档案（同一个馆）就只重新取整
      return reRound(next, gym, gyms, gym !== w.gym, mode);
    },
    [reRound],
  );

  return { switchGym };
}
