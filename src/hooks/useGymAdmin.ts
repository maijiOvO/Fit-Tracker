/**
 * 管馆：换这场的馆、存馆档案（新建 / 改刻度 / 改名）、删馆与并馆。选馆弹层的三个动作都落在这里。
 *
 * 改名和并馆要动四处：首选项（档案、每台器械的设置）、库里的历史训练、工作台上这场、编辑时放在一边的那场。
 * 首选项和内存里的历史先用 flushSync 一起换成新名字，再去铺底稿、取整 —— 这两件事都按馆名找历史和档案，
 * 一半新一半旧就会当成「这个馆没练过」，抄来别的馆的重量。库里那半异步写，失败留着标记下次打开续完（services/gymRename）。
 */
import { useRef } from 'react';
import { flushSync } from 'react-dom';
import { Language, type WorkoutSession } from '../../types';
import { gymDropPatch, gymSavePatch } from '../../services/appPrefs';
import { scheduleDebouncedFitlogPush } from '../../services/fitlogSyncScheduler';
import { markGymRename, renameGymRows, unmarkGymRename } from '../../services/gymRename';
import type { PlanKind } from '../components/modals/GymPickerModal';
import { useScheduleContext } from '../contexts/ScheduleContext';
import { useUiOverlay } from '../contexts/UiOverlayContext';
import { useUserSettingsContext } from '../contexts/UserSettingsContext';
import { useWorkoutContext } from '../contexts/WorkoutContext';
import { isPlanning, type BenchMode } from '../utils/benchMode';
import { plural } from '../utils/format';
import { movePrefillGym, renameGymOn } from '../utils/gyms';
import { defaultProfile, type GymProfile } from '../utils/loadable';
import type { useGymSwitch } from './useGymSwitch';
import type { UseWorkoutMutationsResult } from './useWorkoutMutations';

/** 选好馆之后要做的那一下；gyms：刚存的馆档案 */
export type GymRun = (gym: string | undefined, gyms?: Record<string, GymProfile>) => void;

type SwitchGym = ReturnType<typeof useGymSwitch>['switchGym'];
/** 一场去一个馆 */
type Mover = (w: WorkoutSession, gym: string | undefined, gyms?: Record<string, GymProfile>) => WorkoutSession;

interface GymAdminParams {
  mode: BenchMode;
  replanAtGym: UseWorkoutMutationsResult['replanAtGym'];
  mapStashedBench: UseWorkoutMutationsResult['mapStashedBench'];
  mapEditOriginal: UseWorkoutMutationsResult['mapEditOriginal'];
  switchGym: SwitchGym;
}

export function useGymAdmin({ mode, replanAtGym, mapStashedBench, mapEditOriginal, switchGym }: GymAdminParams) {
  const workoutCtx = useWorkoutContext();
  const scheduleCtx = useScheduleContext();
  const { appPrefs, changeAppPrefs, unit, lang } = useUserSettingsContext();
  const { toast } = useUiOverlay();
  const isCn = lang === Language.CN;
  /** flushSync 之后要用重画过的那一份：这次点按的闭包里还是旧档案、旧馆名 */
  const switchGymRef = useRef(switchGym);
  switchGymRef.current = switchGym;

  /** 同步换掉工作台并落盘：紧接着开练的收尾读的是工作台此刻的样子，等渲染就晚了 */
  const setBench = (next: WorkoutSession) => {
    if (next === workoutCtx.currentWorkout) return;
    workoutCtx.replaceWorkbench(next);
    workoutCtx.persistCurrentWorkout();
  };

  /** 放在一边的那场怎么去：它是在练的，不跟着编辑态 */
  const moveStash: Mover = (w, gym, gyms) => switchGymRef.current(w, 'live', gym, gyms);

  /** 工作台这场怎么去一个馆：排计划按计划行重铺，训练里没做完的组重新取整。动首选项之前就要取（见 replanAtGym） */
  const benchMover = (bench: WorkoutSession): Mover => {
    if (!isPlanning(mode)) return (w, gym, gyms) => switchGymRef.current(w, mode, gym, gyms);
    const relay = replanAtGym(bench);
    return (_w, gym, gyms) => relay(gym, gyms);
  };

  /** 库里的历史训练、计划从 from 改到 to，一个事务写完才摘标记、报改了几场。skipId：正在练的那场，已经改名落盘 */
  const moveRows = (from: string, to: string, skipId: string | undefined, done: string) => {
    mapEditOriginal(w => (w.gym === from ? { ...w, gym: to } : w));
    void renameGymRows(from, to, skipId).then(
      n => {
        unmarkGymRename({ from, to });
        toast(done + (n ? (isCn ? `，${n} 场训练一起改了` : ` — ${n} ${plural(n, 'workout')} updated`) : ''), 'success');
        scheduleDebouncedFitlogPush();
        return Promise.all([workoutCtx.refreshFromDb(), scheduleCtx.refreshFromDb()]);
      },
      err => {
        console.error('Move gym on workouts failed:', err);
        toast(done + (isCn ? '，历史训练下次打开时补改' : ", but past workouts weren't updated — will retry next launch"), 'error');
      },
    );
  };

  /** 选馆：这场换到 gym（undefined＝不标馆） */
  const switchBench = (gym: string | undefined) => {
    const bench = workoutCtx.currentWorkout;
    if (gym !== bench.gym) setBench(benchMover(bench)(bench, gym));
  };

  /** 删馆；给了 into 就是并进那个馆：训练整批改记过去，目标馆的档案和器械设置原样 */
  const removeGym = (name: string, into?: string) => {
    const bench = workoutCtx.currentWorkout;
    const move = benchMover(bench);
    if (into) markGymRename({ from: name, to: into, profile: appPrefs.gyms[into] ?? defaultProfile(unit), merge: true });
    flushSync(() => {
      changeAppPrefs(gymDropPatch(name));
      if (into) workoutCtx.renameGymInList(name, into);
    });
    // 馆名留给 to 去换：先换了它会当成「还是这个馆」，没做完的组不按目标馆重新取整
    const leave = (w: WorkoutSession, to: Mover) => {
      const next = movePrefillGym(w, name, into);
      return w.gym === name ? to(next, into) : next;
    };
    const stashId = mapStashedBench(w => leave(w, moveStash));
    setBench(leave(bench, move));
    if (into) moveRows(name, into, mode === 'live' ? bench.id : stashId, isCn ? `「${name}」已并入「${into}」` : `"${name}" merged into "${into}"`);
    else toast(isCn ? `已删除「${name}」` : `Deleted "${name}"`, 'success');
  };

  /**
   * 存馆档案。renamedFrom：改之前的名字。
   * at.start：开练 / 排计划前选馆时存的，存完就在这个馆接着做；at.manage：从首选项「馆」进来的，只管档案。
   */
  const saveProfile = (
    name: string,
    profile: GymProfile,
    isNew: boolean,
    renamedFrom: string | undefined,
    at: { start: GymRun | null; ask?: PlanKind; manage: boolean },
  ) => {
    const bench = workoutCtx.currentWorkout;
    const move = benchMover(bench);
    const { [renamedFrom ?? name]: old, ...others } = appPrefs.gyms;
    const gyms = { ...others, [name]: profile };
    // 标记和首选项是同一个同步任务里的两笔 localStorage 写，中间不能插 await（services/gymRename）
    if (renamedFrom) markGymRename({ from: renamedFrom, to: name, profile });
    flushSync(() => {
      changeAppPrefs(gymSavePatch(name, profile, renamedFrom));
      if (renamedFrom) workoutCtx.renameGymInList(renamedFrom, name);
    });
    // 只改了名字：刻度没变，卡上的数一个不动
    const onlyRenamed = !!renamedFrom && JSON.stringify(old) === JSON.stringify(profile);
    const adopt = (w: WorkoutSession, to: Mover) => {
      const next = renamedFrom ? renameGymOn(w, renamedFrom, name) : w;
      return next.gym === name && !onlyRenamed ? to(next, name, gyms) : next;
    };
    const stashId = mapStashedBench(w => adopt(w, moveStash));
    // 训练页上新建的馆＝这场就用它；开练前新建的由 at.start 去用，首选项里新建的只存档案
    const useHere = isNew && !at.manage && !at.start;
    const here = bench.gym === (renamedFrom ?? name);
    setBench(useHere ? move(bench, name, gyms) : adopt(bench, move));
    if (renamedFrom) moveRows(renamedFrom, name, mode === 'live' ? bench.id : stashId, isCn ? `已改名为「${name}」` : `Renamed to "${name}"`);

    at.start?.(name, gyms);
    if (renamedFrom) return;
    // 首选项里改馆、又没有在练或在编辑的场：没有「这场」可说
    const idle = at.manage && mode === 'live' && !workoutCtx.getLiveWorkbench();
    const saved = isCn ? `已存「${name}」` : `Saved "${name}"`;
    // 编辑旧训练、排计划时没有「这场没做完的组」「今天」可说
    if (at.start ? at.ask : mode !== 'live' || idle || (isNew && at.manage)) toast(saved, 'success');
    else if (isNew || at.start) toast(isCn ? `${saved}，这场按它算` : `${saved} — this workout uses it`, 'success');
    else if (here) toast(isCn ? `「${name}」改好了：没做完的组按新档案重新取整` : `"${name}" updated — unfinished sets re-rounded`, 'success');
    else toast(isCn ? `「${name}」改好了（今天不在这个馆，不影响这场）` : `"${name}" updated (not today's gym, this workout is unaffected)`, 'success');
  };

  return { switchBench, removeGym, saveProfile };
}
