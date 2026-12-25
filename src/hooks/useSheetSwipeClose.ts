/**
 * 底部弹层整张下拉关闭（审查 F5 / D17）。约束见 _memory/fitlog/sheet-swipe-close-touch.md：
 *
 * - 手指走原生 touchmove { passive: false }，4px 内下结论、要接管就立刻 preventDefault；
 *   pointer 事件会被浏览器的滚动判定 pointercancel 掉，React 的 onTouchMove 是被动的拦不住。
 * - 不给面板加 touch-action:none，否则内容区滚不动。
 * - 往下拉才接管，往上推、横划不管。起手在滚动区里、那块又滚过一点时＝往回滚，交给浏览器；
 *   起手在它外面（横条、标题、底部按钮排）不看它滚到哪。
 * - 拖过之后松手补发的 click 吞一次，400ms 或下一次按下就作废（utils/tap），免得吃掉下一次正常点击。
 * - pointer 那一路只收鼠标（桌面调试从抓手拖），包括 pointerup：它比 touchend 先到，会抢掉收尾。
 * - 拖动中落下第二指、被系统打断（touchcancel）＝这一手不算数：原地回弹，不按拉了多远去关（§12.5 通则 4）。拖动没收尾就被关掉 / 停用时，
 *   兜底把内联样式交还给 class，免得留下看得见、点不动的半截弹层（审查 navigation-overlays#3）。
 *
 * Modal 的 sheet 入场动画是 fill-mode both，动画值压过内联 transform——接管时把内联 animation 关掉，
 * 关闭时自己划出去（不再交给 anim-panel-out，那会先跳回原位再淡出）。
 */
import { useEffect, useLayoutEffect, useRef } from 'react';
import type React from 'react';
import { armSwallow, disarmSwallow, newClickSwallow, takeSwallow } from '../utils/tap';

/** 松手时拖过这么多就关 */
const CLOSE_PX = 110;
/** 超过这么多才下结论。要小于浏览器自己的触摸容差（Android Chrome 约 15px），抢在它前面 */
const DECIDE_PX = 4;
/** 松手后这么久内的第一次 click 算拖动带出来的 */
const SWALLOW_MS = 400;

export function useSheetSwipeClose(
  sheetRef: React.RefObject<HTMLElement | null>,
  /** 面板里会上下滚的几块；起手落在哪一块，就看哪一块滚到了哪 */
  scrollRefs: React.RefObject<HTMLElement | null>[],
  enabled: boolean,
  onClose: () => void,
) {
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const scrollRefsRef = useRef(scrollRefs);
  scrollRefsRef.current = scrollRefs;
  const swallow = useRef(newClickSwallow());
  const dragRef = useRef<{ startY: number; y: number } | null>(null);

  const begin = (el: HTMLElement, y: number) => {
    dragRef.current = { startY: y, y: 0 };
    el.style.animation = 'none';
    el.style.transition = 'none';
  };
  const follow = (el: HTMLElement, y: number) => {
    const d = dragRef.current;
    if (!d) return;
    d.y = Math.max(0, y - d.startY);
    el.style.transform = `translateY(${d.y}px)`;
  };
  const end = (close: boolean) => {
    const el = sheetRef.current;
    const d = dragRef.current;
    dragRef.current = null;
    if (!el || !d) return;
    if (close && d.y > CLOSE_PX) {
      el.style.transition = 'transform var(--dur-exit) var(--ease-leave), opacity var(--dur-exit) var(--ease-leave)';
      el.style.transform = 'translateY(100%)';
      el.style.opacity = '0';
      closeRef.current();
    } else {
      el.style.transition = 'transform var(--dur-exit) var(--ease-paper)';
      el.style.transform = '';
    }
  };
  const endRef = useRef(end);
  endRef.current = end;

  // 关了不卸载的弹层：划出去时留下的内联位移 / 透明 / 过渡，下次打开前摘掉，交还给 class 的滑入
  useLayoutEffect(() => {
    const el = sheetRef.current;
    if (!enabled || !el) return;
    el.style.transform = '';
    el.style.opacity = '';
    el.style.transition = '';
    el.style.animation = '';
  }, [enabled, sheetRef]);

  useEffect(() => {
    const el = sheetRef.current;
    if (!enabled || !el) return;
    let t: { x0: number; y0: number; scroller: HTMLElement | null; mode: 'undecided' | 'drag' | 'pass' } | null = null;

    const onStart = (e: TouchEvent) => {
      disarmSwallow(swallow.current);
      if (t?.mode === 'drag' && e.touches.length !== 1) endRef.current(false);
      const scroller = scrollRefsRef.current.find(r => r.current?.contains(e.target as Node))?.current ?? null;
      t = e.touches.length === 1 ? { x0: e.touches[0].clientX, y0: e.touches[0].clientY, scroller, mode: 'undecided' } : null;
    };
    const onMove = (e: TouchEvent) => {
      if (!t || t.mode === 'pass') return;
      if (e.touches.length !== 1) {
        if (t.mode === 'drag') endRef.current(false);
        t = null;
        return;
      }
      const dx = e.touches[0].clientX - t.x0;
      const dy = e.touches[0].clientY - t.y0;
      if (t.mode === 'undecided') {
        if (Math.abs(dx) < DECIDE_PX && Math.abs(dy) < DECIDE_PX) return;
        const atTop = (t.scroller?.scrollTop ?? 0) <= 0;
        if (dy > 0 && Math.abs(dy) > Math.abs(dx) && atTop) {
          t.mode = 'drag';
          // 从这一刻起的位移才算，免得一接管就跳 4px
          begin(el, e.touches[0].clientY);
          // 输入框里起手往下拉：先收键盘，否则面板在键盘上面被拖着走
          (document.activeElement as HTMLElement | null)?.blur?.();
        } else {
          t.mode = 'pass';
          return;
        }
      }
      e.preventDefault();
      follow(el, e.touches[0].clientY);
    };
    const onEnd = () => {
      if (t?.mode === 'drag') {
        if ((dragRef.current?.y ?? 0) > DECIDE_PX) armSwallow(swallow.current, performance.now());
        endRef.current(true);
      }
      t = null;
    };
    const onCancel = () => {
      if (t?.mode === 'drag') endRef.current(false);
      t = null;
    };
    const onClickCapture = (e: MouseEvent) => {
      if (!takeSwallow(swallow.current, performance.now(), SWALLOW_MS)) return;
      e.stopPropagation();
      e.preventDefault();
    };

    el.addEventListener('touchstart', onStart, { passive: true });
    el.addEventListener('touchmove', onMove, { passive: false });
    el.addEventListener('touchend', onEnd);
    el.addEventListener('touchcancel', onCancel);
    el.addEventListener('click', onClickCapture, true);
    return () => {
      el.removeEventListener('touchstart', onStart);
      el.removeEventListener('touchmove', onMove);
      el.removeEventListener('touchend', onEnd);
      el.removeEventListener('touchcancel', onCancel);
      // 松手关闭的同时这里就拆了，补发的那次 click 还在路上：这一个晚点再摘
      window.setTimeout(() => el.removeEventListener('click', onClickCapture, true), SWALLOW_MS);
      // 拖到一半弹层就停用 / 卸下：正常划出关闭时 end 已经清掉 dragRef，故意留着的退场样式不碰
      if (dragRef.current) {
        dragRef.current = null;
        el.style.transform = '';
        el.style.transition = '';
      }
    };
  }, [enabled, sheetRef]);

  // 鼠标：只从抓手拖（桌面调试用）
  return {
    onPointerDown: (e: React.PointerEvent) => {
      const el = sheetRef.current;
      // 头部的按钮上不起拖，否则指针被抓走、点不中按钮
      if (!enabled || e.pointerType !== 'mouse' || !el || (e.target as HTMLElement).closest('button')) return;
      begin(el, e.clientY);
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    },
    onPointerMove: (e: React.PointerEvent) => {
      const el = sheetRef.current;
      if (e.pointerType === 'mouse' && el) follow(el, e.clientY);
    },
    onPointerUp: (e: React.PointerEvent) => {
      if (e.pointerType === 'mouse') end(true);
    },
    onPointerCancel: (e: React.PointerEvent) => {
      if (e.pointerType === 'mouse') end(false);
    },
  };
}
