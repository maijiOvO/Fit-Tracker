/**
 * 铺底稿：给一张新卡找上一次、定名字和做法、把那几组按今天的馆和单位取整后铺成待做行（§12.6）。
 * 加动作、整组加入、复制为今天、照计划铺卡、换做法、换区重铺都从这里拿，口径只有这一份。只读历史和偏好，不碰工作台。
 */
import { useCallback } from 'react';
import type { Exercise, SetLog } from '../../types';
import { useExercisePrefs } from '../contexts/ExercisePrefsContext';
import { useWorkoutContext } from '../contexts/WorkoutContext';
import { cardSourceFor } from '../utils/liftIdentity';
import type { GymProfile } from '../utils/loadable';
import { draftFrom, lastFinder, withSource, type LastHit, type PrefillScope } from '../utils/prefillSource';
import { useGymScopedPR } from './useLoadKind';
import { roundPrefill, useLoadRounder } from './useLoadRounder';

export function useCardPrefill() {
  const { workouts } = useWorkoutContext();
  const { resolveName, getActiveMetrics, variantsOf, variantIdOf, mergeAliasOf, signedLoadOf } = useExercisePrefs();
  const rounderFor = useLoadRounder();
  const gymScoped = useGymScopedPR();

  /** 给一张卡找上一次（prefillSource.lastFinder） */
  const lastFor = useCallback(
    (card: Pick<Exercise, 'name' | 'variantId' | 'warm'>, scope: PrefillScope) => lastFinder({ workouts, resolveName, variantIdOf, gymScoped }, card, scope),
    [gymScoped, resolveName, variantIdOf, workouts],
  );
  /**
   * 新卡的名字、做法和底稿来源（utils/liftIdentity.cardSourceFor）：计划里存的旧名是并入别名时卡名换成目标现名、
   * 做法显式写上；上一次的做法已经删了就按标准铺、抄标准的上一次。variantId 不写＝没指定，''＝标准。
   */
  const pickSource = useCallback(
    (card: Pick<Exercise, 'name' | 'variantId' | 'warm'>, scope: PrefillScope) =>
      cardSourceFor({
        name: card.name,
        variantId: card.variantId,
        aliasOf: mergeAliasOf,
        resolveName,
        live: vid => variantsOf(card.name).some(v => v.id === vid),
        findLast: lastFor(card, scope),
        variantIdOf,
      }),
    [lastFor, mergeAliasOf, resolveName, variantIdOf, variantsOf],
  );
  /** 新卡的底稿按这个馆取整（draftFrom 的 round）。没标馆时单位看铺上去的组，所以取整器要带着组去取 */
  const roundAt = useCallback(
    (gym: string | undefined, gyms?: Record<string, GymProfile>) => (sets: SetLog[], card: Exercise) =>
      roundPrefill(sets, card, rounderFor({ ...card, sets }, gym, gyms), gym),
    [rounderFor],
  );

  /** 按一条历史铺一张新卡（底稿 §12.6）；这个动作哪种做法都没练过才是一行空的待做 */
  const buildExercise = useCallback(
    (
      name: string,
      category: string,
      last: LastHit | null,
      exerciseTime: string,
      variant: { id: string; name?: string } | undefined,
      /**
       * 按哪个馆取整，没有馆（排计划）传 undefined。不给默认值：默认参数遇显式 undefined 也生效，
       * 进计划编辑页时拿到上一场的馆取整，保存时重铺却按无馆，没动过的卡就被钉成逐组目标（H-01）。
       */
      gym: string | undefined,
      /** 刚存的馆档案（选馆开练那一刻 context 还没刷新） */
      gyms?: Record<string, GymProfile>,
    ): Exercise => {
      const stamp = `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      // 借来的底稿（last.borrowed）只抄数：没指定做法＝标准，不跟来源那条的做法走
      const own = last && !last.borrowed ? last : null;
      const vid = variant ? variant.id : own ? variantIdOf(own.ex) : undefined;
      const vname = variant
        ? variant.name || variantsOf(name).find(v => v.id === variant.id)?.name
        : own?.ex.variantName || (vid ? variantsOf(name).find(v => v.id === vid)?.name : undefined);
      const card = {
        id: `exercise_${stamp}`,
        name,
        category: category || 'STRENGTH',
        // 做法沿用上次：底稿就是从那次抄的，两者必须是同一种做法
        ...(vid ? { variantId: vid, ...(vname ? { variantName: vname } : {}) } : {}),
        // 没练过的新动作：第一行空着、从待做开始（第 4 条），点组号才算做完
        sets: [{ id: `${stamp}_0`, weight: 0, reps: 0, ghost: true }],
        exerciseTime,
      } as Exercise;
      if (!last) return card;
      // 上一场这个项目有几张卡（并入、计划排两行）：合起来按卡序铺（gap-4#1：原来只抄第一张，热身卡顶掉了正式组）。
      // 要一一对应的（计划开练）由调用方用 sourceCards 先挑好 exs 传进来
      const { sets, source } = draftFrom(last, card, { idPrefix: stamp, metrics: getActiveMetrics(name), signed: signedLoadOf(card), round: roundAt(gym, gyms) });
      return sets.length ? { ...withSource(card, source), sets } : card;
    },
    [variantIdOf, variantsOf, getActiveMetrics, roundAt, signedLoadOf],
  );

  return { lastFor, pickSource, roundAt, buildExercise };
}
