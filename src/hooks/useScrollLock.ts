import { useEffect } from 'react';

/**
 * 弹层开着时锁住底下页面的滚动（Modal 和添加动作弹层共用）。
 * 按层数计：嵌套的弹窗不一定后开先关，各自「记旧值、关时还原」会在先开的那层先关时把锁提前放掉、或者关完还锁着。
 */
let locks = 0;

export function useScrollLock(locked: boolean): void {
  useEffect(() => {
    if (!locked) return;
    if (locks++ === 0) document.body.style.overflow = 'hidden';
    return () => {
      if (--locks === 0) document.body.style.overflow = '';
    };
  }, [locked]);
}
