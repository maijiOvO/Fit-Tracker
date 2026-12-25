/**
 * 包含应用启动初始化（数据库 + 迁移 + 远端拉取）以及手动 fullSync 逻辑
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { remoteConfigErrorText } from '../utils/remoteErrorText';
import { Language } from '../../types';
import { db } from '../../services/db';
import { storage } from '../../services/appStorage';
import {
  isRemoteConfigured,
  migrateLocalData,
  migrateRecordsToSoloUserId,
  pinWeightOnlyCardio,
  readPrefsFromLocalStorage,
  RemoteError,
} from '../../services/fitlogRemote';
import {
  currentSyncState,
  isLocalAuthoritative,
  isPushDirty,
  pullAndMergeFitlogRemoteDetailed,
  pushFitlogRemoteSnapshot,
  type SyncState,
} from '../../services/fitlogRemoteSync';
import { scheduleDebouncedFitlogPush } from '../../services/fitlogSyncScheduler';
import { resumeGymRenames } from '../../services/gymRename';
import { useExercisePrefs } from '../contexts/ExercisePrefsContext';
import { useWorkoutContext } from '../contexts/WorkoutContext';
import { useGoalsContext } from '../contexts/GoalsContext';
import { useScheduleContext } from '../contexts/ScheduleContext';
import { useUserSettingsContext } from '../contexts/UserSettingsContext';
import { useAvatar } from '../contexts/AvatarContext';
import { useUiOverlay } from '../contexts/UiOverlayContext';
import { appPrefsNow, removeMetricDefsPatch } from '../../services/appPrefs';
import { unusedCustomMetrics } from '../utils/metricDefaults';
import type { WorkoutSession } from '../../types';
import { PREF_KEYS } from '../../services/prefKeys';

export type SyncStatus = 'idle' | 'syncing' | 'error';

/** 拉取没拿到远端，推送因此被跳过（message 只给控制台，UI 按 reason 取文案） */
class PullFailedError extends Error {
  constructor(readonly reason: 'unreachable' | 'incompatible') {
    super(`pull failed (${reason}); push skipped`);
    this.name = 'PullFailedError';
  }
}

export interface UseFitlogSyncResult {
  syncStatus: SyncStatus;
  setSyncStatus: React.Dispatch<React.SetStateAction<SyncStatus>>;
  lastSyncedAt: number | null;
  /** 推送这一头的实况：有改动没推上去 / 最近一次推送失败 / 都推上去了（首选项「同步」一行，审查 B12） */
  pushState: SyncState;
  performFullSync: () => Promise<void>;
  /** 四类都读到了返回 true */
  loadLocalData: () => Promise<boolean>;
  applyStoredPrefs: () => void;
  /** 启动流程（迁移 → 续完馆改名 → 拉取合并 → 补字段 → 重读）走完；出错也算走完 */
  whenBooted: () => Promise<void>;
}

/**
 * 应用启动期的同步 / 加载逻辑
 */
export function useFitlogSync(): UseFitlogSyncResult {
  const { applyPrefsFromSnapshot } = useExercisePrefs();
  const workoutCtx = useWorkoutContext();
  const goalsCtx = useGoalsContext();
  const { refreshFromDb: refreshSchedules } = useScheduleContext();
  const settingsCtx = useUserSettingsContext();
  const { setAvatarUrl } = useAvatar();
  const { reloadLangUnit, reloadAppPrefs } = settingsCtx;
  const { toast } = useUiOverlay();

  const [syncStatus, setSyncStatus] = useState<SyncStatus>('idle');
  /** 上一次完整同步成功的时刻（首选项「同步」一行显示「已同步 · N 分钟前」）；本次启动还没成功过＝null */
  const [lastSyncedAt, setLastSyncedAt] = useState<number | null>(null);
  const [pushState, setPushState] = useState<SyncState>(() => currentSyncState().state);
  // 推送 / 拉取在服务层，状态经事件送过来；成功的那一刻就是「已同步」的时间（启动拉取成功也算，审查 B12）
  useEffect(() => {
    const on = (e: Event) => {
      const d = (e as CustomEvent<{ state: SyncState; at: number | null }>).detail;
      setPushState(d.state);
      if (d.state === 'synced' && d.at) setLastSyncedAt(d.at);
    };
    window.addEventListener('fitlog:sync-state', on);
    return () => window.removeEventListener('fitlog:sync-state', on);
  }, []);
  const syncLockRef = useRef<boolean>(false);
  const didInitRef = useRef(false);
  const bootedRef = useRef<{ promise: Promise<void>; resolve: () => void } | null>(null);
  if (!bootedRef.current) {
    let resolve = () => {};
    const promise = new Promise<void>(r => (resolve = r));
    bootedRef.current = { promise, resolve };
  }
  const whenBooted = useCallback(() => bootedRef.current!.promise, []);

  const loadLocalData = useCallback(
    async (): Promise<boolean> => {
      try {
        const [ok] = await Promise.all([
          workoutCtx.refreshFromDb(),
          goalsCtx.refreshFromDb(),
          // 计划也重读：它的 Provider 挂载时读库早于启动拉取，合并进来的计划不重读就得等下次打开 App 才出现
          refreshSchedules(),
          settingsCtx.reloadFromIndexedDb(),
        ]);
        // 拉取 / 恢复进来的行里可能有过期没结束的场：照启动时一样收尾（上架审查 C01）
        await workoutCtx.settleStale();
        return ok;
      } catch (error) {
        console.error('加载本地数据失败:', error);
        return false;
      }
    },
    [workoutCtx, goalsCtx, settingsCtx, refreshSchedules],
  );

  /** 存储里的首选项换过了（拉取、撤销、切数据环境）：界面照它重来一遍。键不在的回到默认，头像空的清掉 */
  const applyStoredPrefs = useCallback(() => {
    applyPrefsFromSnapshot(readPrefsFromLocalStorage());
    reloadLangUnit();
    reloadAppPrefs();
    setAvatarUrl(storage.getItem(PREF_KEYS.avatar) || undefined);
  }, [applyPrefsFromSnapshot, reloadAppPrefs, reloadLangUnit, setAvatarUrl]);

  // 应用初始化（仅一次）
  useEffect(() => {
    if (didInitRef.current) return;
    didInitRef.current = true;

    const initApp = async () => {
      try {
        await db.init();
        // 启动期有没有写过库：单机版没写过就不必重放首选项、重读三张表 —— 各 Provider 挂载时已经读过（审查 scale-perf#1）
        let wrote = await migrateRecordsToSoloUserId();
        // 上次馆改名写到一半被杀：续完（首选项和训练两半都会被下面重读）。失败就留着标记下次再续，不拖住启动
        try {
          if (await resumeGymRenames()) {
            wrote = true;
            scheduleDebouncedFitlogPush();
          }
        } catch (e) {
          console.error('[fitlog] 续完馆改名失败:', e);
        }
        const remote = isRemoteConfigured();
        // 拉取没成功时本机的历史可能不全，下面不清记录项定义（清了写墓碑，会同步出去）
        let historyComplete = true;
        if (remote) {
          if (isLocalAuthoritative()) {
            // 上次恢复 / 导入 / 重置之后还没推上去：先推本机这一份，不拉（拉了会把服务器上的旧数据合并回来，审查 A23）
            try {
              await pushFitlogRemoteSnapshot();
            } catch (e) {
              console.warn('[fitlog] 启动时补推失败，之后回到前台 / 联网再试:', e);
            }
          } else {
            try {
              const { kind } = await pullAndMergeFitlogRemoteDetailed();
              // 没网、超时是返回 failed，不抛
              historyComplete = kind === 'merged' || kind === 'remote-empty';
            } catch (e) {
              historyComplete = false;
              console.warn('[fitlog] 启动时远端拉取失败，继续使用本地数据:', e);
            }
            // 上次有改动没推上去（推送失败、App 被杀）：补推。拉取失败的话推送前会再拉一次，不会盖掉服务器
            if (isPushDirty()) scheduleDebouncedFitlogPush(0);
          }
        }
        // 补字段只在启动时跑一次、单独兜住：出错也不拖住下面的重读（撤销 / 重做、改目标都走 loadLocalData）
        try {
          if (await migrateLocalData()) wrote = true;
        } catch (e) {
          console.error('[fitlog] 启动迁移失败:', e);
          wrote = true;
        }
        if (remote || wrote) {
          applyStoredPrefs();
          await loadLocalData();
        }
        // 下面两步都要看全部历史：拉取没失败才做，读库抛错就整步不做
        if (historyComplete) {
          try {
            const history = await db.getAll<WorkoutSession>('workouts');
            if (pinWeightOnlyCardio(history, appPrefsNow().cardioMetrics)) {
              applyStoredPrefs();
              scheduleDebouncedFitlogPush();
            }
            // 没人用了的自建记录项定义清掉（旧版本的「恢复默认」留下的，F-05）
            const drop = unusedCustomMetrics(
              Object.keys(appPrefsNow().metricDefs),
              readPrefsFromLocalStorage().exerciseMetricConfigs ?? {},
              history,
            );
            if (drop.length) settingsCtx.changeAppPrefs(removeMetricDefsPatch(drop));
          } catch (e) {
            console.error('[fitlog] 整理记录项失败:', e);
          }
        }
      } catch (e) {
        console.error('[fitlog] 应用初始化失败:', e);
      } finally {
        // 启动流程（拉取合并 → 应用 prefs → 重读本地库；单机版没写过库时后两步跳过）走完的标记，给 e2e 等「重开 App 落定了」用。
        // 不能拿「时间线卡片出来了」当信号：WorkoutContext 挂载时自己先从本地库读一遍，卡片比拉取合并早
        document.documentElement.dataset.fitlogBoot = 'done';
        bootedRef.current!.resolve();
      }
    };
    void initApp();
  }, []);

  /**
   * 回到前台 / 联网时补推没推上去的改动（审查 A26）；推送前补拉进来了东西，界面重读本地库。
   */
  useEffect(() => {
    const retry = () => {
      if (document.visibilityState === 'visible' && isRemoteConfigured() && isPushDirty()) scheduleDebouncedFitlogPush(0);
    };
    // 推送前补拉进来了东西；全局撤销 / 重做写回了本机（useGlobalUndo）
    const onPulled = () => {
      applyStoredPrefs();
      void loadLocalData();
    };
    document.addEventListener('visibilitychange', retry);
    window.addEventListener('online', retry);
    window.addEventListener('fitlog:pulled', onPulled);
    window.addEventListener('fitlog:local-restored', onPulled);
    return () => {
      window.removeEventListener('fitlog:local-restored', onPulled);
      document.removeEventListener('visibilitychange', retry);
      window.removeEventListener('online', retry);
      window.removeEventListener('fitlog:pulled', onPulled);
    };
  }, [applyStoredPrefs, loadLocalData]);

  // 读库失败过（首页停在「读不出本机数据」），现在又读得出了：目标、体重、计划自己读失败后不会重试，四类都重读、
  // 全读到才放行。重读期间的成败翻转也会派发这个事件，不接着再来一轮
  const { recoverHydration } = workoutCtx;
  const recoveringRef = useRef(false);
  useEffect(() => {
    const onReadOk = async () => {
      if (recoveringRef.current) return;
      recoveringRef.current = true;
      if (await loadLocalData()) await recoverHydration();
      recoveringRef.current = false;
    };
    window.addEventListener('fitlog:db-read-ok', onReadOk);
    return () => window.removeEventListener('fitlog:db-read-ok', onReadOk);
  }, [loadLocalData, recoverHydration]);

  const performFullSync = useCallback(async () => {
    if (!isRemoteConfigured()) return;
    if (syncLockRef.current) return;
    syncLockRef.current = true;
    setSyncStatus('syncing');
    try {
      // 刚恢复 / 导入 / 重置过、还没推上去：只推不拉（同启动）
      if (isLocalAuthoritative()) {
        await pushFitlogRemoteSnapshot();
        setSyncStatus('idle');
        setLastSyncedAt(Date.now());
        return;
      }
      const pulled = await pullAndMergeFitlogRemoteDetailed();
      if (pulled.kind === 'locked') {
        // 启动时那次拉取还没完：这次什么都没拉，更不能推；它落定后数据自然会刷新
        setSyncStatus('idle');
        return;
      }
      // 拉取什么都没带来：本机没被改写，不必重读
      if (pulled.kind !== 'merged' || pulled.changed) {
        applyStoredPrefs();
        await loadLocalData();
      }
      if (pulled.kind === 'failed') {
        // 没读到远端就推送 = 拿本地盖掉一份没合并进来的远端（另一台设备的新记录就此丢失）
        throw new PullFailedError(pulled.reason);
      }
      await pushFitlogRemoteSnapshot();
      setSyncStatus('idle');
      setLastSyncedAt(Date.now());
    } catch (e: any) {
      console.error('Sync Failure:', e?.message || e);
      setSyncStatus('error');
      const kind = e instanceof RemoteError ? e.kind : e instanceof PullFailedError ? e.reason : undefined;
      const lang = settingsCtx.lang;
      toast(remoteConfigErrorText(kind, lang) ?? (lang === Language.CN ? '连不上服务器' : "Can't reach the server"), 'error');
    } finally {
      syncLockRef.current = false;
    }
  }, [applyStoredPrefs, loadLocalData, settingsCtx.lang, toast]);

  return { syncStatus, setSyncStatus, lastSyncedAt, pushState, performFullSync, loadLocalData, applyStoredPrefs, whenBooted };
}
