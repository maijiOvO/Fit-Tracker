/**
 * 工作台上放的是哪一种：在练的那场，还是编辑旧训练 / 排计划 / 编辑组合的一份草稿（benchMode 从 editingWorkoutId 读）。
 * 进出编辑态、换下来那场的保管和放回、草稿落盘和启动接回、跟着全局撤销一起退，都在这里；几个 ref 只有这里写。
 * 保存、结束、排计划的内容不归它管。
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Language, WorkoutSession } from '../../types';
import { planBenchKey, planDraftKeyOf } from '../utils/planBench';
import { writePlanDraft } from '../utils/planDrafts';
import { localYmd } from '../utils/dateUtils';
import { db } from '../../services/db';
import type { ActiveTab } from '../components/TabNavigation';
import { useWorkoutContext } from '../contexts/WorkoutContext';
import { useUserSettingsContext } from '../contexts/UserSettingsContext';
import { useUiOverlay } from '../contexts/UiOverlayContext';
import { editKey, hasDoneSets } from '../utils/workbench';
import { benchModeOf } from '../utils/benchMode';
import { ENV_SWITCHED_EVENT } from '../../services/fitlogRemoteSync';
import { undoJournal } from '../../services/undoJournal';
import { EDIT_DRAFT_ID, resumableEditDraft, type EditDraftRow } from '../../services/workbenchPersist';

export interface EditSessionParams {
  setActiveTab: (tab: ActiveTab) => void;
  /** 返回当前的 previousTab（用于「返回」按钮回到来源页） */
  getPreviousTab: () => ActiveTab;
  /** 进入「编辑历史训练」时的副作用钩子；focusExerciseId：从纪录详情进来的，编辑页滚到这个动作 */
  onEnterEditWorkout?: (focusExerciseId?: string) => void;
  /** 启动流程走完（useFitlogSync）：启动接回编辑草稿要等它，见那里的注释 */
  whenBooted: () => Promise<void>;
}

/**
 * session：编辑旧训练时库里那场的原样，key 从它算，全局改动落到库里那场时它也跟着改（mapBenches）。
 * rev：排计划时，草稿对的那一份（或当底的模板）进来时的内容版本（planBench.planRev）。跟着编辑态一起撤销
 */
export type EditOriginal = { id: string; key: string; rev?: string; session?: WorkoutSession };

export function useEditSession({ setActiveTab, getPreviousTab, onEnterEditWorkout, whenBooted }: EditSessionParams) {
  const workoutCtx = useWorkoutContext();
  const { workouts, currentWorkout, setCurrentWorkout } = workoutCtx;
  const { toast } = useUiOverlay();
  const isCn = useUserSettingsContext().lang === Language.CN;

  const [editingWorkoutId, setEditingWorkoutId] = useState<string | null>(null);
  /**
   * 排计划：训练页以计划模式打开，工作台上是计划铺成的卡（enterPlanEditing）。这是那份计划的草稿键，
   * 从工作台那一场的 id 读（utils/planBench.planBenchId）；编辑旧训练、正常训练都是 null。
   */
  const planDraftKey = planDraftKeyOf(editingWorkoutId);
  const mode = benchModeOf(editingWorkoutId);
  /**
   * 编辑旧训练：进来时那场的原样。工作台上改的是一份深拷贝的草稿，
   * 库里只在「保存修改」时写（edit-history-cannot-discard）；返回＝放弃修改（有改动先问），什么都不写。
   * 深拷贝是因为工作台有些改动仍是原地写对象（set-update-mutates-shared-objects），浅拷贝会连 workouts 里的原场次一起改掉。
   */
  const editOriginalRef = useRef<EditOriginal | null>(null);
  /** 原样换了一份就加一：草稿没变时「改没改」和草稿槽也要重算 */
  const [originalRev, setOriginalRev] = useState(0);

  // 全局撤销：「在编辑哪一场」跟工作台那一场一起撤（services/undoJournal.ts）。
  // 只撤工作台、不撤这个，会把进行中的那场当成编辑草稿去「保存修改」。
  // stash 一起撤：撤回「进编辑 / 保存修改」时，退出编辑要放回的那场也回到当时的样子
  type EditMode = { id: string | null; original: EditOriginal | null; stash: WorkoutSession | null };
  /**
   * 进编辑时被换下工作台的那场进行中训练（上架审查 gap-r3-1#1）：退出编辑时同步放回。
   * 原来先放一场空训练、再异步整表读库接回，空档里点开练会把它顶掉
   */
  const benchStashRef = useRef<WorkoutSession | null>(null);
  const editModeRef = useRef<EditMode>({ id: null, original: null, stash: null });
  if (editModeRef.current.id !== editingWorkoutId)
    editModeRef.current = { id: editingWorkoutId, original: editOriginalRef.current, stash: benchStashRef.current };
  useEffect(
    () =>
      undoJournal.registerSource('editMode', {
        get: () => editModeRef.current,
        set: v => {
          const m = v as EditMode;
          editModeRef.current = m;
          editOriginalRef.current = m.original;
          benchStashRef.current = m.stash;
          setOriginalRev(n => n + 1);
          workoutCtx.setDraftWorkoutId(m.id, m.stash?.id);
          setEditingWorkoutId(m.id);
        },
      }),
    [],
  );

  // 草稿 id 交给 WorkoutContext，自动落盘的几条路（改动即存、切后台、pagehide）都跳过它。
  // handleEditWorkout 里也同步设一次：等这个 effect 跑之前，App 的自动落盘 effect 可能先跑。
  // 只跟 editingWorkoutId 走、不跟 workoutCtx：context 每变一次都会排一遍这个 effect，启动接回草稿（异步里进编辑）
  // 正好落在某次提交和它的 effect 之间时，那一遍拿着旧的 null 把刚设的草稿 id 和原样清掉
  const { setDraftWorkoutId } = workoutCtx;
  useEffect(() => {
    setDraftWorkoutId(editingWorkoutId, benchStashRef.current?.id);
    if (!editingWorkoutId) editOriginalRef.current = null;
  }, [editingWorkoutId, setDraftWorkoutId]);

  const hasUnsavedChanges = useMemo(() => {
    const orig = editOriginalRef.current;
    if (!editingWorkoutId || !orig || orig.id !== currentWorkout.id) return false;
    return (planDraftKey === null ? editKey(currentWorkout) : planBenchKey(currentWorkout)) !== orig.key;
  }, [currentWorkout, editingWorkoutId, originalRev, planDraftKey]);

  const originalOf = (session: WorkoutSession): EditOriginal => ({ id: session.id, key: editKey(session), session });

  /** 进编辑态，顺序不能换：先设草稿 id 再换工作台，App 的自动落盘 effect 不能先把这份写回库。bySystem 见 replaceWorkbench */
  const enterEditing = useCallback(
    (original: EditOriginal, bench: WorkoutSession, bySystem?: boolean) => {
      const { id } = original;
      workoutCtx.setDraftWorkoutId(id, benchStashRef.current?.id);
      editOriginalRef.current = original;
      workoutCtx.replaceWorkbench(bench, bySystem);
      setEditingWorkoutId(id);
      setActiveTab('new');
    },
    [setActiveTab, workoutCtx],
  );

  /**
   * 编辑草稿槽（services/workbenchPersist 的 EDIT_DRAFT_ID）：改了没保存时工作台一变就写，和进行中训练的改动即存一样，
   * 不靠 pagehide / visibilitychange（被系统回收时不一定有）。保存、放弃、撤销到没改动、切换数据环境都落到「不在编辑态 / 没改动」，删槽。
   */
  const wroteDraftRef = useRef(false);
  useEffect(() => {
    const orig = editOriginalRef.current;
    // 计划草稿另存一处（utils/planDrafts，按计划分槽）：返回＝留着下次接着排，所以退出时不删；改回原样就删
    if (planDraftKey !== null) {
      if (orig?.id === currentWorkout.id)
        writePlanDraft(
          planDraftKey,
          hasUnsavedChanges
            ? { v: 3, rev: orig.rev ?? '', title: currentWorkout.title ?? '', date: localYmd(new Date(currentWorkout.date)), notes: currentWorkout.notes ?? '', exercises: currentWorkout.exercises ?? [], ...(currentWorkout.gym ? { gym: currentWorkout.gym } : {}), ...(currentWorkout.focusPart ? { focusPart: currentWorkout.focusPart } : {}) }
            : null,
        );
      return;
    }
    if (editingWorkoutId && hasUnsavedChanges && orig) {
      wroteDraftRef.current = true;
      // 自动落盘：没写成有红签（LocalDataAlert），下一次改动会再写
      void db.save('backups', { id: EDIT_DRAFT_ID, base: orig.key, draft: currentWorkout } satisfies EditDraftRow).catch(() => {});
    } else if (wroteDraftRef.current) {
      wroteDraftRef.current = false;
      void db.delete('backups', EDIT_DRAFT_ID).catch(() => {});
    }
  }, [currentWorkout, editingWorkoutId, hasUnsavedChanges, originalRev, planDraftKey]);

  /**
   * 启动时接回被杀前没保存的编辑草稿（2026-11-24 作者定）：直接回到编辑页，「已修改」亮着，返回照常问放不放弃。
   * 接回时不弹框、不出提示（确认框只留给 §12.5 通则 3 列的那几种）。接不回的槽删掉。
   * 工作台上已接回的进行中那场换下来记着，退出编辑时放回；还没接回的，restoreInProgress 见到草稿 id 就不接，退出编辑时再接。
   * 接回是系统做的：启动时先碰了屏、开着的那一步不能把它记成一步撤销（C07），工作台和编辑态两个状态源都挪基线。
   * 等启动流程走完再读槽和原记录：启动迁移、续完馆改名、拉取合并都会改 workouts，先读就是拿改之前的原记录去比，
   * 别的设备被杀期间改过这场也照样接回，「保存修改」再拿旧字段盖回去（D2 审查）。NAS 不通时最多多等一次拉取超时
   */
  const bootRestoreRef = useRef(false);
  useEffect(() => {
    if (bootRestoreRef.current) return; // StrictMode 下 effect 会跑两遍
    bootRestoreRef.current = true;
    void (async () => {
      try {
        await whenBooted();
        const row = await db.get<unknown>('backups', EDIT_DRAFT_ID);
        if (!row) return;
        const id = (row as { draft?: { id?: unknown } }).draft?.id;
        const hit = resumableEditDraft(row, typeof id === 'string' ? await db.get<WorkoutSession>('workouts', id) : undefined);
        // 读库这一会儿已经自己进了编辑：不抢。进的是排计划（它不用这个槽）就把槽留着，下次启动再接；
        // 删掉的话，那场旧训练没保存的修改就因为启动时点了一下「安排训练」没了
        if (!hit || editOriginalRef.current) {
          if (!hit || planDraftKeyOf(editOriginalRef.current?.id ?? null) === null) await db.delete('backups', EDIT_DRAFT_ID);
          return;
        }
        const prevMode = editModeRef.current;
        benchStashRef.current = workoutCtx.getLiveWorkbench();
        enterEditing(originalOf(hit.original), hit.draft, true);
        editModeRef.current = { id: hit.draft.id, original: editOriginalRef.current, stash: benchStashRef.current };
        undoJournal.rebaseSource('editMode', prevMode);
      } catch (err) {
        console.error('[useEditSession] 接回编辑草稿失败:', err);
      }
    })();
  }, []);

  /**
   * 全局改动（馆改名 / 并馆 / 删馆、关记录项）落到放在一边的那场进行中训练上：App 对工作台上那份做的事，
   * 对它也得做一遍，不然退出编辑时旧副本原样放回、一改动就写回库（D-01 / D-02）。以后的全局改动一律走这里。
   * fn 没改就返回原对象。返回写进库的那场的 id（馆改名整批改库时要跳过它），没写返回 undefined。
   * editModeRef 换成新对象：撤销日志按引用认变化，一步撤销能把这边一起退回
   */
  const mapStashedBench = useCallback(
    (fn: (w: WorkoutSession) => WorkoutSession): string | undefined => {
      const stash = benchStashRef.current;
      if (!stash) return undefined;
      const next = fn(stash);
      if (next === stash) return undefined;
      benchStashRef.current = next;
      editModeRef.current = { ...editModeRef.current, stash: next };
      return workoutCtx.persistAside(next) ? next.id : undefined;
    },
    [workoutCtx],
  );

  /**
   * 编辑旧训练时，全局改动也会改到库里那场：进来时的原样跟着改，不然没动过内容也亮「已修改」，
   * 被杀后草稿对不上库里那场、接不回来。只收库里真会变的那部分改动
   */
  const mapEditOriginal = useCallback((fn: (w: WorkoutSession) => WorkoutSession) => {
    const orig = editOriginalRef.current;
    if (!orig?.session) return;
    const session = fn(orig.session);
    if (session === orig.session) return;
    editOriginalRef.current = originalOf(session);
    editModeRef.current = { ...editModeRef.current, original: editOriginalRef.current };
    setOriginalRev(n => n + 1);
  }, []);

  /** 全局改动落到手上的三份：工作台、放在一边的那场、编辑时的原样 */
  const mapBenches = useCallback(
    (fn: (w: WorkoutSession) => WorkoutSession) => {
      setCurrentWorkout(fn);
      mapStashedBench(fn);
      mapEditOriginal(fn);
    },
    [mapEditOriginal, mapStashedBench, setCurrentWorkout],
  );

  /** 离开训练页：回到来之前的那一页；就是从训练页来的回首页 */
  const leaveBench = useCallback(() => {
    const prev = getPreviousTab();
    setActiveTab(prev === 'new' ? 'dashboard' : prev);
  }, [getPreviousTab, setActiveTab]);

  /** 离开编辑态（保存完 / 放弃）：进来前在练的那场同步放回工作台，回到进来前的页面。keepDraft：没保存的草稿槽留着，下次启动照常接回 */
  const exitEditing = useCallback((keepDraft = false) => {
    // effect 也会删；这里直接删，缩短「刚放弃就被杀」草稿又复活的窗口。排计划不用这个槽，退出时不碰（见启动接回）
    wroteDraftRef.current = false;
    if (!keepDraft && planDraftKeyOf(editOriginalRef.current?.id ?? null) === null) void db.delete('backups', EDIT_DRAFT_ID).catch(() => {});
    const stash = benchStashRef.current;
    benchStashRef.current = null;
    workoutCtx.setDraftWorkoutId(null, undefined);
    editOriginalRef.current = null;
    setEditingWorkoutId(null);
    leaveBench();
    if (stash) {
      workoutCtx.replaceWorkbench(stash);
      // 编辑期间它可能已经闲置过期（库里那份已被收尾）：照回前台的口径再判一次，过期就收掉、不放回在练
      void workoutCtx.settleStale().then(() => workoutCtx.refreshFromDb());
      return;
    }
    // 冷启动接回之前就进了编辑：没有换下来的那场，照旧从库里接回
    workoutCtx.replaceWorkbench(workoutCtx.createNewWorkout());
    void workoutCtx.refreshFromDb().then(() => workoutCtx.restoreInProgress());
  }, [leaveBench, workoutCtx]);

  /** 出错页的「回首页」：在编辑旧训练、排计划就先退出编辑，首页才认得出在练的是哪一场。没保存的改动不丢 */
  const leaveToHome = useCallback(() => {
    if (mode !== 'live') exitEditing(true);
    setActiveTab('dashboard');
  }, [exitEditing, mode, setActiveTab]);

  /**
   * 切换数据环境（只在未锁定的构建里）时 WorkoutContext 把工作台换成新环境那边的场；编辑态得一起放掉，
   * 否则顶栏还写「编辑训练」，结束时会把新环境那场当成旧训练去「保存修改」（审查 Em0）
   */
  useEffect(() => {
    const onSwitched = () => {
      setDraftWorkoutId(null, undefined);
      editOriginalRef.current = null;
      // 换下来的那场属于旧环境，退出编辑时不能放回新环境的工作台
      benchStashRef.current = null;
      setEditingWorkoutId(null);
    };
    window.addEventListener(ENV_SWITCHED_EVENT, onSwitched);
    return () => window.removeEventListener(ENV_SWITCHED_EVENT, onSwitched);
  }, [setDraftWorkoutId]);

  /** 进编辑之前：把在练的那场记下来，退出编辑时放回。已经在编辑另一场时不换，放回的仍是最初换下来的那场 */
  const stashLiveBench = useCallback(() => {
    if (!editingWorkoutId) benchStashRef.current = workoutCtx.getLiveWorkbench();
  }, [editingWorkoutId, workoutCtx]);
  /** 进编辑时那场的原样（全局改动会换成新的一份）：隔着确认框比一下还是不是同一份 */
  const getEditOriginal = useCallback(() => editOriginalRef.current, []);

  const handleEditWorkout = useCallback(
    (workoutId: string, focusExerciseId?: string) => {
      const workoutToEdit = workouts.find(w => w.id === workoutId);
      if (workoutToEdit) {
        // 工作台上还有进行中的一场：记下来，退出编辑时同步放回（exitEditing）；说一声，别让人以为丢了。
        // 已经在编辑另一场时不换：放回的仍是最初换下来的那场
        stashLiveBench();
        if (!editingWorkoutId && hasDoneSets(currentWorkout)) {
          toast(isCn ? '进行中的训练已暂存，退出编辑后接回' : 'Your workout in progress is saved; it comes back after editing', 'info');
        }
        enterEditing(originalOf(workoutToEdit), structuredClone(workoutToEdit));
        onEnterEditWorkout?.(focusExerciseId);
      }
    },
    [currentWorkout, editingWorkoutId, enterEditing, isCn, onEnterEditWorkout, stashLiveBench, toast, workouts],
  );

  return {
    editingWorkoutId,
    setEditingWorkoutId,
    planDraftKey,
    mode,
    hasUnsavedChanges,
    getEditOriginal,
    enterEditing,
    stashLiveBench,
    exitEditing,
    leaveBench,
    leaveToHome,
    handleEditWorkout,
    mapStashedBench,
    mapEditOriginal,
    mapBenches,
  };
}

export type EditSession = ReturnType<typeof useEditSession>;
