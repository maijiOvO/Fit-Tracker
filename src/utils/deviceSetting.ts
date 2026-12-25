/**
 * 只跟这台设备走的小开关（震动、滑动手感、快滑加速）：读一次缓存在内存里，免得每振一下、每拖一格都读一遍存储。
 * 有意直接用 localStorage、不走 storage 门面：门面会加数据环境前缀，已装用户的开关就回到默认了。
 * 写不进去（隐私模式等）时内存里的值照样生效。
 */
export function deviceSetting<T>(key: string, parse: (raw: string | null) => T, format: (v: T) => string): { get: () => T; set: (v: T) => void } {
  let cached: { v: T } | null = null;
  return {
    get: () => {
      if (!cached) {
        let raw: string | null = null;
        try {
          raw = localStorage.getItem(key);
        } catch {
          /* 读不了按没存过 */
        }
        cached = { v: parse(raw) };
      }
      return cached.v;
    },
    set: v => {
      cached = { v };
      try {
        localStorage.setItem(key, format(v));
      } catch {
        /* 见头注 */
      }
    },
  };
}

/** 开关，默认开：存的不是 '0' 就算开 */
export const deviceFlag = (key: string) => deviceSetting<boolean>(key, raw => raw !== '0', on => (on ? '1' : '0'));
