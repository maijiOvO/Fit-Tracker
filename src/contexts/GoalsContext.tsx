import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { Goal } from '../../types';
import { db } from '../../services/db';
import { scheduleDebouncedFitlogPush } from '../../services/fitlogSyncScheduler';
import { recordTombstone } from '../../services/fitlogTombstones';
import { migrateGoal } from '../utils/goalProgress';

interface GoalsContextType {
  goals: Goal[];
  /** 新建和改都走这里：按 id 有就换、没有就加 */
  saveGoal: (goal: Goal) => Promise<void>;
  deleteGoal: (id: string) => Promise<void>;
  refreshFromDb: () => Promise<void>;
}

const GoalsContext = createContext<GoalsContextType | undefined>(undefined);

export function GoalsProvider({ children }: { children: ReactNode }) {
  const [goals, setGoals] = useState<Goal[]>([]);

  const refreshFromDb = useCallback(async () => {
    // 库里可能还是旧形状（撤销、回滚写回来的也是）：读出来先换
    setGoals((await db.getAll<Goal>('goals')).map(migrateGoal));
  }, []);

  useEffect(() => {
    // 读不出来由 db.ts 报出去（首页显示「读不出本机数据」），这里只记日志，不留没人接的 rejection
    refreshFromDb().catch(err => console.error('[GoalsContext] 读目标失败:', err));
  }, [refreshFromDb]);

  const saveGoal = useCallback(async (goal: Goal) => {
    await db.save('goals', goal);
    setGoals(prev => (prev.some(g => g.id === goal.id) ? prev.map(g => (g.id === goal.id ? goal : g)) : [...prev, goal]));
    scheduleDebouncedFitlogPush();
  }, []);

  const deleteGoal = useCallback(async (id: string) => {
    await db.delete('goals', id);
    recordTombstone('goals', id);
    setGoals(prev => prev.filter(g => g.id !== id));
    scheduleDebouncedFitlogPush();
  }, []);

  const value = useMemo(() => ({ goals, saveGoal, deleteGoal, refreshFromDb }), [goals, saveGoal, deleteGoal, refreshFromDb]);
  return <GoalsContext.Provider value={value}>{children}</GoalsContext.Provider>;
}

export const useGoalsContext = (): GoalsContextType => {
  const context = useContext(GoalsContext);
  if (!context) throw new Error('useGoalsContext must be used within GoalsProvider');
  return context;
};
