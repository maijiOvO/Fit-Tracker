/**
 * 用户亲手点出来的写库（保存 / 删除）。规矩：
 *   - 每次没写成都要说：db.ts 的通用提示连败只弹第一次，自动落盘多半已经把它用掉了。
 *   - 写成了就算成：之后重读列表失败只记日志，报成失败的话用户再点一次会多记一条。
 */
import { useCallback, useRef } from 'react';
import { Language } from '../../types';
import { useUiOverlay } from '../contexts/UiOverlayContext';
import { useUserSettingsContext } from '../contexts/UserSettingsContext';

/** 和 db.ts 失败时 App 弹的是同一句：同时来的两条提示并成一条（UiOverlayContext 按文字去重） */
export const notSavedText = (isCn: boolean) =>
  isCn ? '这次改动没存上，本机存储可能满了' : "That change wasn't saved. Device storage may be full";

/** 写库的 promise 上直接 .catch 它：弹提示，原始报错进控制台 */
export function useNotSaved(): (err: unknown) => void {
  const { toast } = useUiOverlay();
  const isCn = useUserSettingsContext().lang === Language.CN;
  return useCallback(
    (err: unknown) => {
      console.error('[fitlog] 没存上:', err);
      toast(notSavedText(isCn), 'error');
    },
    [isCn, toast],
  );
}

/**
 * 弹窗里的保存 / 删除：写着的时候第二下不理（连点不多存一份）；写成了才返回 true，调用方据此关弹窗。
 * 每个弹窗各用各的，不共用一把锁。
 */
export function useSave(): (write: () => Promise<unknown>, reread?: () => Promise<unknown>) => Promise<boolean> {
  const notSaved = useNotSaved();
  const busy = useRef(false);
  return useCallback(
    async (write, reread) => {
      if (busy.current) return false;
      busy.current = true;
      try {
        try {
          await write();
        } catch (err) {
          notSaved(err);
          return false;
        }
        await reread?.().catch(err => console.error('[fitlog] 存上了，重读列表失败:', err));
        return true;
      } finally {
        busy.current = false;
      }
    },
    [notSaved],
  );
}
