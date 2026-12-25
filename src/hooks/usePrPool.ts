/**
 * 训练页每张卡要的两样「以前练过什么」：判纪录的池子（prPoolFor）和有没有历史可看（hasHistoryFor）。
 * 两个都交给包了 memo 的动作卡在渲染时调，缓存键和依赖见各段注释，别放粗。
 */
import { useCallback, useMemo } from 'react';
import type { Exercise, WorkoutSession } from '../../types';
import type { PRPool } from '../components/ExerciseCard';
import { useExercisePrefs } from '../contexts/ExercisePrefsContext';
import { metricDirOf } from '../utils/exerciseConfig';
import { usesSignedLoad } from '../utils/load';
import { isSignedLift, prSetsOf } from '../utils/prRecords';
import { sessionsBefore } from '../utils/sessionDate';
import { hasDoneSets } from '../utils/workbench';
import { useGymScopedPR } from './useLoadKind';

/** liveId＝在练那一场的 id（编辑旧训练时和 currentWorkout 不是同一场） */
export function usePrPool(workouts: WorkoutSession[], currentWorkout: WorkoutSession, liveId: string | undefined) {
  const prefs = useExercisePrefs();

  /**
   * 「杠铃片」§1 训练中实时标 PB：每个项目（同一练法，prefs.liftKey）以前做完的每一组（带上那场的馆）。
   * 比法在 utils/prRecords（和结束训练的 PB 牌、历史纪录点同一份）：底稿行不算、本场不算，只看这场日期之前的（补录的场）。
   */
  const gymScopedPR = useGymScopedPR();
  const isSignedEx = useCallback((e: Exercise) => usesSignedLoad(e, prefs.signedLoadOf(e)), [prefs.signedLoadOf]);
  const prHistoryByLift = useMemo(() => {
    const out = new Map<string, { ex: Exercise; gym?: string }[]>();
    for (const w of sessionsBefore(workouts, { id: currentWorkout.id, date: currentWorkout.date })) {
      for (const e of w.exercises ?? []) {
        const key = prefs.liftKey(e).trim();
        if (!out.has(key)) out.set(key, []);
        out.get(key)!.push({ ex: e, gym: w.gym });
      }
    }
    return out;
    // 只依赖 liftKey：依赖整个 prefs 会让改备注 / 换杠这类无关偏好也触发全历史重算
  }, [workouts, currentWorkout.id, currentWorkout.date, prefs.liftKey]);
  /**
   * 卡 ⋯ 里的「历史」入口：这个动作在别的做完的训练里出现过就有（进行中、编辑旧训练、排计划都一样）。
   * 和判纪录（prPoolFor）分开：编辑旧训练、排计划不判纪录，但历史照样能看。本场自己不算。
   */
  const liftsEverDone = useMemo(() => {
    const out = new Set<string>();
    for (const w of workouts) {
      if (w.id === currentWorkout.id || w.id === liveId || !hasDoneSets(w)) continue;
      for (const e of w.exercises ?? []) out.add(prefs.liftKey(e).trim());
    }
    return out;
  }, [workouts, currentWorkout.id, liveId, prefs.liftKey]);
  const hasHistoryFor = useCallback((ex: Exercise) => liftsEverDone.has(prefs.liftKey(ex).trim()), [liftsEverDone, prefs.liftKey]);
  /**
   * 本场里同一项目有几张卡的（计划排两行、并入、复制为今天）：PB 标几张合起来只标一行（审查 C84）。
   * groups 只在这些卡的内容签名变了时才换一份：prPoolFor 不跟着每改一格就换身份（F4）。只有一张的项目不在里面。
   */
  const peerInfo = useMemo(() => {
    const groups = new Map<string, Exercise[]>();
    for (const e of currentWorkout.exercises ?? []) {
      const key = prefs.liftKey(e).trim();
      groups.set(key, [...(groups.get(key) ?? []), e]);
    }
    for (const [k, cards] of groups) if (cards.length < 2) groups.delete(k);
    const sig = JSON.stringify([...groups].map(([k, cards]) => [k, cards.map(c => ({ ...c, sets: (c.sets ?? []).filter(st => !st.ghost) }))]));
    return { groups, sig };
  }, [currentWorkout.exercises, prefs.liftKey]);
  const peerGroups = useMemo(() => peerInfo.groups, [peerInfo.sig]);
  /**
   * 摊平的历史按「项目 + 正负」、整个 pool 按它的全部输入缓存（审查 F4：原来每张卡每次渲染都把这个动作的全部历史组重摊一遍）。
   * 依赖一变整个缓存作废；同样的输入回同一个对象，卡片里 prSetIndex 的 useMemo 才比得住。
   */
  const prPoolFor = useMemo(() => {
    const histories = new Map<string, PRPool['history']>();
    const pools = new Map<string, PRPool>();
    const signedPast = new Map<string, boolean>();
    return (ex: Exercise): PRPool => {
      const key = prefs.liftKey(ex).trim();
      const metrics = prefs.getActiveMetrics(prefs.resolveName(ex.name));
      const machine = gymScopedPR(ex);
      const group = peerGroups.get(key);
      const at = group ? group.findIndex(c => c.id === ex.id) : -1;
      let past = signedPast.get(key);
      if (past === undefined) signedPast.set(key, (past = isSignedLift((prHistoryByLift.get(key) ?? []).map(p => p.ex), isSignedEx)));
      const signed = past || isSignedLift(group ?? [ex], isSignedEx);
      // 本场还有同项目别的卡的：peers 各张不同，pool 各一份
      // 键带上记录项和自建项的方向：训练中改了，PB 标要按新规则判
      const pk = `${key}\n${signed}\n${metrics.map(m => `${m}:${metricDirOf(m)}`).join()}\n${machine}${at >= 0 ? `\n${ex.id}` : ''}`;
      const cached = pools.get(pk);
      if (cached) return cached;
      const hk = `${key}\n${signed}`;
      let history = histories.get(hk);
      if (!history) {
        history = (prHistoryByLift.get(key) ?? []).flatMap(p => prSetsOf(p.ex, p.gym, signed));
        histories.set(hk, history);
      }
      const peerSets = (cards: Exercise[]) => cards.flatMap(c => prSetsOf(c, currentWorkout.gym, signed).map(({ at: _at, ...x }) => x));
      const pool: PRPool = {
        metrics,
        signed,
        machine,
        history,
        gym: currentWorkout.gym,
        ...(group && at >= 0 ? { peers: { before: peerSets(group.slice(0, at)), after: peerSets(group.slice(at + 1)) } } : {}),
      };
      pools.set(pk, pool);
      return pool;
    };
  }, [prHistoryByLift, isSignedEx, prefs.liftKey, prefs.getActiveMetrics, prefs.resolveName, gymScopedPR, currentWorkout.gym, peerGroups]);

  return { prPoolFor, hasHistoryFor };
}
