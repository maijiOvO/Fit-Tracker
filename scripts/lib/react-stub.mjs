// boot-check 跑 useTheme 真代码用的假 React：只取当前值，不渲染
export const useSyncExternalStore = (_subscribe, get) => get();
