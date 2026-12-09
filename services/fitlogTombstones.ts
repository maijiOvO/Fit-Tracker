import type { FitlogTombstones } from './fitlogSnapshotTypes';
import { parseJsonOr, storage } from './appStorage';

const LS_KEY = 'fitlog_tombstones';

export function readTombstones(): FitlogTombstones {
  return parseJsonOr<FitlogTombstones>(storage.getItem(LS_KEY), {});
}

export function writeTombstones(t: FitlogTombstones): void {
  storage.setItem(LS_KEY, JSON.stringify(t));
}

/** 删这几张表的行要记墓碑（同步 / 合并靠它不把删掉的捞回来），db 的删除自己带上 */
export const TOMBSTONE_OF: Record<string, keyof FitlogTombstones> = {
  workouts: 'workouts',
  goals: 'goals',
  weightLogs: 'weightLogs',
  custom_metrics: 'customMetrics',
  prs: 'prs',
  customExercises: 'customExerciseDefs',
  scheduledWorkouts: 'scheduledWorkouts',
};

/** 一笔库写入顺带改的墓碑：on＝记上，false＝摘掉 */
export interface TombstoneMark {
  store: keyof FitlogTombstones;
  id: string;
  on: boolean;
}

/*
 * localStorage 晚落盘、IndexedDB 提交即落盘：墓碑只写前者的话，删除 / 撤销后几秒内被杀就和行对不上
 * （撤销回来的场仍挂着墓碑，下次合并把它删掉）。所以和行同一个事务在 backups 表记一行，提交后再写 localStorage 和同一个 token；
 * 启动时 token 对不上就照这行补写（finishPendingTombstones），对得上说明落过盘、删掉这行。
 */
export const TOMBSTONE_ROW_ID = 'tombstone-pending';
const TOKEN_KEY = 'fitlog_tombstone_token';

export interface TombstoneRow {
  id: typeof TOMBSTONE_ROW_ID;
  token: string;
  marks: TombstoneMark[];
}

/** 标记行接上这一笔：同一条记录只留最后一次 */
export function nextTombstoneRow(prev: TombstoneRow | undefined, marks: TombstoneMark[]): TombstoneRow {
  const byKey = new Map([...(prev?.marks ?? []), ...marks].map(m => [`${m.store}|${m.id}`, m]));
  return { id: TOMBSTONE_ROW_ID, token: `${Date.now()}-${Math.random().toString(36).slice(2)}`, marks: [...byKey.values()] };
}

export function applyTombstoneRow(row: TombstoneRow): void {
  const t = readTombstones();
  for (const { store, id, on } of row.marks) {
    const ids = new Set(t[store] ?? []);
    if (on) ids.add(id);
    else ids.delete(id);
    t[store] = [...ids];
  }
  const json = JSON.stringify(t);
  storage.setItem(LS_KEY, json);
  // 写满写不进去时不记 token：下次启动照这行再补
  if (storage.getItem(LS_KEY) === json) storage.setItem(TOKEN_KEY, row.token);
}

export const tombstoneRowLanded = (row: TombstoneRow): boolean => storage.getItem(TOKEN_KEY) === row.token;

export function mergeTombstoneSets(
  local: FitlogTombstones,
  remote: FitlogTombstones,
): FitlogTombstones {
  const keys: (keyof FitlogTombstones)[] = [
    'workouts',
    'goals',
    'weightLogs',
    'customMetrics',
    'prs',
    'customExerciseDefs',
    'scheduledWorkouts',
  ];
  const out: FitlogTombstones = {};
  for (const k of keys) {
    const merged = new Set([...(local[k] ?? []), ...(remote[k] ?? [])]);
    if (merged.size) out[k] = [...merged];
  }
  return out;
}

export function tombstoneIdSet(t: FitlogTombstones, store: keyof FitlogTombstones): Set<string> {
  return new Set(t[store] ?? []);
}

export function filterByTombstones<T extends { id: string }>(
  items: T[],
  ids: Set<string>,
): T[] {
  if (!ids.size) return items;
  return items.filter((x) => !ids.has(x.id));
}
