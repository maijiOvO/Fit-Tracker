/**
 * 「把一段文本交给用户」的唯一出口 —— 按平台分叉。
 *
 * 为什么不能只用 `<a download>`：**在 Capacitor 的 Android WebView 里它什么都不做。**
 * 没有注册 DownloadListener，blob URL 的下载被静默丢弃 —— 不报错、不抛异常，
 * 于是调用方照常弹「导出成功」。2026-09-15 真机实测：界面提示成功、
 * 全盘 find 不到文件、logcat 里连一条下载事件都没有。
 *
 * 浏览器里、e2e 里、代码审查里这条路全是绿的。只有装到手机上才看得出来。
 *
 * 原生侧改走 Filesystem 写文件 + Share 调起系统分享面板：
 * 用户在分享面板里选网盘 / 聊天工具，文件交给那个应用；要存到手机走下面的 saveTextFileAs。
 * 写进 Cache 目录是刻意的 —— 不需要任何存储权限（单机发行版连 INTERNET 都没有，
 * 不应该为了导出去要读写外部存储的权限），分享出去之后系统自己会清。
 *
 * 第二个出口 saveTextFileAs（「保存到手机」）：安卓走系统保存界面（FitlogFolder.saveDocument，ACTION_CREATE_DOCUMENT），
 * 用户自己选位置、改文件名；原生写完核对大小才报 saved。浏览器里没有这个界面，照常下载。
 */
import { Capacitor } from '@capacitor/core';
import { FolderError, folderSupported, saveDocument } from './fitlogFolder';

/** 导出的两个出口：分享面板（交给别的应用） / 系统保存界面（自己选位置，仅安卓） */
export type SaveHow = 'share' | 'save';

/**
 * 文件交到哪一步了 —— 调用方按它出提示（flash.ts 的 saveOutcomeText），不能一律报成功。
 * 分享面板只告诉我们「交给了哪个应用」，那个应用存没存下来不知道，所以原生这边最多只能说「已交给」。
 */
export type SaveOutcome =
  | { kind: 'downloaded' }              // 浏览器触发了下载
  | { kind: 'saved' }                   // 原生：系统保存界面存好了（原生侧写完核对过大小）
  | { kind: 'handed' }                  // 原生：分享面板报了接收的应用（activityType 是它的包名）
  // 原生：分享 resolve 了但没报是哪个应用。OEM 面板可能不发 EXTRA_CHOSEN_COMPONENT（真交出去了也是空串），
  // 分享面板被系统收掉、锁屏回来关掉也是这样 —— 只能说「没能确认」，不能说成功也不能说取消
  | { kind: 'unconfirmed' }
  | { kind: 'cancelled' };              // 原生：用户关掉了分享面板，或上一次分享还没结束（插件拒绝再开一个）—— 什么都没交出

export async function saveTextFile(
  filename: string,
  text: string,
  mimeType = 'application/json',
): Promise<SaveOutcome> {
  if (!Capacitor.isNativePlatform()) {
    const blob = new Blob([text], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    return { kind: 'downloaded' };
  }

  // 动态 import：浏览器构建里这两个插件不该被打进主 chunk
  const { Filesystem, Directory, Encoding } = await import('@capacitor/filesystem');
  const { Share } = await import('@capacitor/share');

  await Filesystem.writeFile({
    path: filename,
    data: text,
    directory: Directory.Cache,
    encoding: Encoding.UTF8,
  });
  const { uri } = await Filesystem.getUri({ path: filename, directory: Directory.Cache });

  try {
    const { activityType } = await Share.share({ title: filename, files: [uri] });
    return { kind: activityType ? 'handed' : 'unconfirmed' };
  } catch (error) {
    // 用户关掉分享面板走的是 reject。这**不是**错误，但也绝不能当成功报 ——
    // 分不清这两者，就等于又造了一个「提示成功但文件不存在」的信号。
    const msg = String((error as Error)?.message ?? error).toLowerCase();
    // 「in progress」：上一次分享还开着时又点了一次，插件拒绝；这一次什么都没交出，不是导出失败
    if (msg.includes('cancel') || msg.includes('abort') || msg.includes('in progress')) return { kind: 'cancelled' };
    throw error;
  }
}

/** 「保存到手机」：安卓走系统保存界面选位置；浏览器没有这个界面，照常下载。用户关掉保存界面算 cancelled，别的失败往外抛 */
export async function saveTextFileAs(filename: string, text: string, mimeType = 'application/json'): Promise<SaveOutcome> {
  if (!folderSupported()) return saveTextFile(filename, text, mimeType);
  try {
    await saveDocument(filename, text, mimeType);
    return { kind: 'saved' };
  } catch (e) {
    if (e instanceof FolderError && e.code === 'cancelled') return { kind: 'cancelled' };
    throw e;
  }
}

export const saveBy = (how: SaveHow, filename: string, text: string, mimeType?: string): Promise<SaveOutcome> =>
  (how === 'save' ? saveTextFileAs : saveTextFile)(filename, text, mimeType);
