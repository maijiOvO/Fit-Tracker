// boot-check 跑 useTheme 真代码用的假 @capacitor/core：记下状态栏被设成哪种
export const Capacitor = { isNativePlatform: () => !!globalThis.Capacitor };
export const SystemBarsStyle = { Dark: 'DARK', Light: 'LIGHT' };
export const SystemBars = { setStyle: async ({ style }) => { globalThis.statusBar = style; } };
