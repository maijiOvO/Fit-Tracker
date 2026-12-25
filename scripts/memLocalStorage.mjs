/** 内存版 localStorage，装到全局（appStorage、appPrefs、mock 文件夹都直接用全局那个）。返回底下的 Map：清空、「退回某一刻」用它。 */
export function installMemLocalStorage() {
  const mem = new Map();
  globalThis.localStorage = {
    getItem: k => (mem.has(k) ? mem.get(k) : null),
    setItem: (k, v) => mem.set(k, String(v)),
    removeItem: k => mem.delete(k),
    clear: () => mem.clear(),
    key: i => [...mem.keys()][i] ?? null,
    get length() {
      return mem.size;
    },
  };
  return mem;
}
