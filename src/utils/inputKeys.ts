/** 数字格共用的两个键盘处理 */
import type { FocusEvent, KeyboardEvent } from 'react';

/**
 * 点进格子即全选（2026-10-11 用户定：底稿一半时候要改、一半时候照用）：打字直接替换，不打字旧值留着。
 * 选中放到下一帧：触屏上 focus 之后还有一次 mouseup，同步选会被它收掉。
 */
export const selectOnFocus = (e: FocusEvent<HTMLInputElement>) => {
  const el = e.currentTarget;
  requestAnimationFrame(() => {
    if (document.activeElement === el) el.select();
  });
};

/** 回车 / 键盘上的「下一步」：跳到同一行（row）的下一格（cell），没有下一格就收键盘 */
export const focusNextOnEnter = (row: string, cell: string) => (e: KeyboardEvent<HTMLInputElement>) => {
  if (e.key !== 'Enter') return;
  e.preventDefault();
  const cur = e.currentTarget;
  const inputs: HTMLInputElement[] = Array.prototype.slice.call(cur.closest(row)?.querySelectorAll(cell) ?? []);
  const next = inputs[inputs.indexOf(cur) + 1];
  if (next) next.focus();
  else cur.blur();
};
