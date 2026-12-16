/**
 * 趋势图时间轴上的手势：单指横拖＝平移，两指捏合＝缩放，点一下 / 长按后拖＝读某一条的数。
 * 竖着划不接管，页面照滚、弹层照常下拉关闭。窗口怎么摆在 utils/chartWindow.placeWindow。
 *
 * - 手指走原生 touchmove { passive: false }，4px 内下结论：横着走才接管（约束同 useSheetSwipeClose：
 *   pointer 事件会被浏览器的滚动判定 pointercancel 掉，React 的 onTouchMove 是被动的拦不住）。
 * - 长按读数时手指会上下晃：接管后的 touchmove 不再往上冒，否则弹层会把它当成下拉关闭。
 * - 第一指已经在滚页面时落下第二指不认（那时 touchmove 已经拦不住了）。
 * - pointer 那一路只收鼠标（桌面：拖动平移、点一下读数）；Ctrl + 滚轮＝缩放，触控板捏合发的就是它。
 */
import { useEffect, useRef } from 'react';
import type React from 'react';
import { placeWindow, type TimeWindow, type WindowLimits } from '../utils/chartWindow';
import { H, haptic } from '../utils/haptics';

/** 超过这么多才下结论。要小于浏览器自己的触摸容差（Android Chrome 约 15px），抢在它前面 */
const DECIDE_PX = 4;
const LONG_PRESS_MS = 350;
/** 两指几乎叠在一起时间距按这么多算：间距做分母，太小时手指抖一下窗口就乱跳 */
const MIN_PINCH_PX = 24;

interface Handlers {
  /** 手势把窗口改成了这样 */
  onWindow: (w: TimeWindow) => void;
  /** 读图上横向 frac（0 左缘 … 1 右缘）处最近的那一条。tap＝点一下（再点同一条收起），scrub＝长按后拖着读 */
  onPick: (frac: number, how: 'tap' | 'scrub') => void;
}

type Gesture =
  | { mode: 'undecided'; x0: number; y0: number }
  | { mode: 'pass' }
  | { mode: 'pan'; span: number; anchor: number }
  | { mode: 'pinch'; span0: number; dist0: number; anchor: number }
  | { mode: 'scrub' };

/**
 * win / bounds：现在画的窗口和它能到的最大范围。
 * inset：绘图区左右各让出多少像素（纵轴刻度、线尾读数），横向位置按绘图区算。
 */
export function useTimeAxisGestures(
  elRef: React.RefObject<HTMLElement | null>,
  win: TimeWindow,
  bounds: WindowLimits,
  inset: { left: number; right: number },
  handlers: Handlers,
) {
  const live = useRef({ win, bounds, inset, handlers });
  live.current = { win, bounds, inset, handlers };

  useEffect(() => {
    const el = elRef.current;
    if (!el) return;
    let g: Gesture | null = null;
    let timer: number | undefined;
    // 这一手里最后摆出去的窗口：React 还没重画时 live.current.win 是上一帧的
    let cur = live.current.win;

    const fracAt = (clientX: number) => {
      const r = el.getBoundingClientRect();
      const { left, right } = live.current.inset;
      return (clientX - r.left - left) / Math.max(1, r.width - left - right);
    };
    const tsAt = (frac: number) => cur.start + frac * (cur.end - cur.start);
    const place = (span: number, anchor: number, frac: number) => {
      cur = placeWindow(span, anchor, frac, live.current.bounds);
      live.current.handlers.onWindow(cur);
    };
    const pan = (clientX: number): Gesture => ({ mode: 'pan', span: cur.end - cur.start, anchor: tsAt(fracAt(clientX)) });
    const pinchOf = (a: Touch, b: Touch) => ({
      dist: Math.max(MIN_PINCH_PX, Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY)),
      mid: (a.clientX + b.clientX) / 2,
    });

    const onStart = (e: TouchEvent) => {
      window.clearTimeout(timer);
      const ts = e.touches;
      if (ts.length === 1) {
        cur = live.current.win;
        const x0 = ts[0].clientX;
        g = { mode: 'undecided', x0, y0: ts[0].clientY };
        timer = window.setTimeout(() => {
          g = { mode: 'scrub' };
          haptic(H.longpress);
          live.current.handlers.onPick(fracAt(x0), 'scrub');
        }, LONG_PRESS_MS);
        return;
      }
      const both = ts.length === 2 && el.contains(ts[0].target as Node) && el.contains(ts[1].target as Node);
      if (!both || !g || g.mode === 'pass') {
        g = { mode: 'pass' };
        return;
      }
      const p = pinchOf(ts[0], ts[1]);
      g = { mode: 'pinch', span0: cur.end - cur.start, dist0: p.dist, anchor: tsAt(fracAt(p.mid)) };
    };

    const onMove = (e: TouchEvent) => {
      if (!g || g.mode === 'pass') return;
      const t = e.touches[0];
      if (g.mode === 'undecided') {
        const dx = t.clientX - g.x0;
        const dy = t.clientY - g.y0;
        if (Math.abs(dx) < DECIDE_PX && Math.abs(dy) < DECIDE_PX) return;
        window.clearTimeout(timer);
        if (Math.abs(dx) <= Math.abs(dy)) {
          g = { mode: 'pass' };
          return;
        }
        // 从这一刻的位置起算，免得一接管就跳 4px
        g = pan(t.clientX);
      }
      if (e.cancelable) e.preventDefault();
      e.stopPropagation();
      if (g.mode === 'pan') place(g.span, g.anchor, fracAt(t.clientX));
      else if (g.mode === 'scrub') live.current.handlers.onPick(fracAt(t.clientX), 'scrub');
      else if (g.mode === 'pinch' && e.touches.length === 2) {
        const p = pinchOf(e.touches[0], e.touches[1]);
        place((g.span0 * g.dist0) / p.dist, g.anchor, fracAt(p.mid));
      }
    };

    const onEnd = (e: TouchEvent) => {
      window.clearTimeout(timer);
      if (e.touches.length === 0) {
        // 没挪过、也没等到长按：点了一下
        if (g?.mode === 'undecided' && e.type === 'touchend') live.current.handlers.onPick(fracAt(g.x0), 'tap');
        g = null;
        // 两指抬起一指：剩下那指接着平移
      } else if (g?.mode === 'pinch' && e.touches.length === 1) g = pan(e.touches[0].clientX);
    };

    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey) return;
      e.preventDefault();
      cur = live.current.win;
      const frac = fracAt(e.clientX);
      place((cur.end - cur.start) * Math.exp(e.deltaY * 0.01), tsAt(frac), frac);
    };

    el.addEventListener('touchstart', onStart, { passive: true });
    el.addEventListener('touchmove', onMove, { passive: false });
    el.addEventListener('touchend', onEnd);
    el.addEventListener('touchcancel', onEnd);
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => {
      window.clearTimeout(timer);
      el.removeEventListener('touchstart', onStart);
      el.removeEventListener('touchmove', onMove);
      el.removeEventListener('touchend', onEnd);
      el.removeEventListener('touchcancel', onEnd);
      el.removeEventListener('wheel', onWheel);
    };
  }, [elRef]);

  // 鼠标（桌面）：按住拖＝平移，没拖就松开＝读那一条。返回的几个处理函数接在同一个元素上
  const drag = useRef<{ x0: number; span: number; anchor: number; moved: boolean } | null>(null);
  const fracOf = (e: React.PointerEvent) => {
    const r = e.currentTarget.getBoundingClientRect();
    return (e.clientX - r.left - inset.left) / Math.max(1, r.width - inset.left - inset.right);
  };
  return {
    onPointerDown: (e: React.PointerEvent) => {
      if (e.pointerType !== 'mouse' || e.button !== 0) return;
      const span = win.end - win.start;
      drag.current = { x0: e.clientX, span, anchor: win.start + fracOf(e) * span, moved: false };
      e.currentTarget.setPointerCapture(e.pointerId);
    },
    onPointerMove: (e: React.PointerEvent) => {
      const d = drag.current;
      if (e.pointerType !== 'mouse' || !d) return;
      if (!d.moved && Math.abs(e.clientX - d.x0) < DECIDE_PX) return;
      d.moved = true;
      handlers.onWindow(placeWindow(d.span, d.anchor, fracOf(e), bounds));
    },
    onPointerUp: (e: React.PointerEvent) => {
      const d = drag.current;
      if (e.pointerType !== 'mouse' || !d) return;
      drag.current = null;
      if (!d.moved) handlers.onPick(fracOf(e), 'tap');
    },
    onPointerCancel: (e: React.PointerEvent) => {
      if (e.pointerType === 'mouse') drag.current = null;
    },
  };
}
