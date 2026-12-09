/**
 * 按数据环境分区的 localStorage 门面。
 *
 * 为什么不直接用 localStorage：
 *   开发模式造的假数据以前和真实数据挤在同一批 key 里，只要 isDevMode()
 *   有一次判断错误，下一次 push 就会把假数据合并进真实快照（合并策略是
 *   "时间戳新的赢"，刚造的假数据必然覆盖真数据）。分区之后假数据物理上
 *   就不在真实 key 里，端点判断错了也污染不了。
 *
 * prod 环境不加前缀 —— 既有真实数据无需任何迁移。
 * dev 环境所有 key 前缀 `dev:`。
 *
 * ⚠️ services/appEnv.ts 里的开关本身必须用裸 localStorage，不能走这里。
 */
import { storagePrefix } from './appEnv';
import { undoJournal } from './undoJournal';

function k(key: string): string {
  return storagePrefix() + key;
}

/**
 * 最新值没写进去的键（带前缀）→ 那个值。非空就是「设置没存上」（常驻红签，LocalDataAlert），
 * 之后任何一次写成都把它们补上。这个键后来写成 / 删掉了就从这里摘掉，旧值不会补回去。
 */
const unsaved = new Map<string, string>();
/** 只在「好 → 坏」「坏 → 好」翻转时派发，App 据此提示一次（同 db.ts 的写失败） */
let failing = false;
/** mustWrite 里头：写不进去照抛 */
let strict = false;

function report(): void {
  const now = unsaved.size > 0;
  if (now === failing) return;
  failing = now;
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent(now ? 'fitlog:storage-write-failed' : 'fitlog:storage-write-ok'));
}

function retry(): void {
  for (const [key, value] of unsaved) {
    try {
      localStorage.setItem(key, value);
      unsaved.delete(key);
    } catch {
      /* 还是写不进去，留着 */
    }
  }
  report();
}

/** 这个键刚写成 / 删掉了 */
function landed(key: string): void {
  unsaved.delete(key);
  retry();
}

export const storage = {
  getItem(key: string): string | null {
    try {
      return localStorage.getItem(k(key));
    } catch {
      return null;
    }
  },

  setItem(key: string, value: string): void {
    undoJournal.recordKey(key, value);
    try {
      localStorage.setItem(k(key), value);
      landed(k(key));
    } catch (err) {
      /* 配额满 / 隐私模式。原先静默吞掉：界面看着正常，重启后改动全没了（avatar-bloats-storage）。
         除了 mustWrite 里头都不抛（调用方没准备接），记下来、亮红签 */
      console.error('[storage] 写入失败:', key, err);
      if (strict) {
        unsaved.delete(k(key));
        report();
        throw err;
      }
      unsaved.set(k(key), value);
      report();
    }
  },

  removeItem(key: string): void {
    undoJournal.recordKey(key, null);
    try {
      localStorage.removeItem(k(key));
      landed(k(key));
    } catch {
      /* ignore */
    }
  },

  /**
   * 这一段里写不进去就抛，给「要么全写上要么报失败」的整份改写用（上架审查 K-09：写满被吞掉、照报恢复成功，馆档案永久缺失）。
   * fn 必须是同步的。
   */
  mustWrite(fn: () => void): void {
    strict = true;
    try {
      fn();
    } finally {
      strict = false;
    }
  },

  /** 有没有设置还没写进去 */
  writeFailing: (): boolean => failing,
  retry,
};

/** 读 JSON 字串：空 / 解析失败给 fallback（'null' 解析出的 null 照样返回，和 JSON.parse 一致） */
export function parseJsonOr<T>(raw: string | null, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

undoJournal.setIo({
  getKey: key => storage.getItem(key),
  // 撤销写回用：写不进去返回 false，撤销据此把这一步留在原栈、报没撤成（不抛）
  setKey: (key, value) => {
    try {
      if (value === null) localStorage.removeItem(k(key));
      else localStorage.setItem(k(key), value);
      landed(k(key));
      return true;
    } catch {
      return false;
    }
  },
});
