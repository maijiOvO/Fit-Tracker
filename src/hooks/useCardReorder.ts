/**
 * 长按拖动排序 —— §12.7
 *
 * 用在训练页的动作卡列表上：长按刊头行 500ms 抬起，屏上浮出一条「位置条」——
 * 每张卡（动作组合整张算一张）一行、固定行距，手指上下挪一行就换一个位置，松手落定。
 * 训练页挂三份：按卡排的（长按动作组合的刊头，整个组合一起挪）、按动作排的（长按动作卡的刊头，组合里的也是，
 * 行见 workbench.reorderRows，能把动作拖进、拖出动作组合）、按组排的（长按组行的把手「≡」）。行是什么、落定怎么算都在调用方，这里只管手势和行号。
 *
 * 为什么不再拖卡本身（2026-10-21 用户定）：原来按「被拖卡的中心越过谁的原始中心」换位，
 * 动作组合那种很高的卡要拖过大半屏才换得动一格。现在目标位置只看手指离位置条顶的距离：
 * 一行 PITCH_PX，跟卡多高无关；位置条把 N 个位置画出来，拖到哪一格一眼看得到。
 *
 * 三条铁律（都踩过对应的坑）：
 *  1. 热区保持 touch-action: pan-y —— 长按满之前手指移动超过容差就取消手势、
 *     把滚动还给浏览器（commit 3df41f6：热区 touch-none 会吃掉纵向滚动）。
 *     只有抬起成功【之后】才用非被动 touchmove 拦截页面滚动。
 *  2. pointercancel 必须完整复位（§12.3 粘滞布尔的教训）：清 timer、清状态，
 *     不能把半悬的位置条或吃掉下一次点按的状态留在后面。
 *  3. 指针捕获在热区上：位置条本身 pointer-events: none，move / up 照旧落回热区。
 *
 * 刊头里的控件自己响应、不起拖；标了 data-reorder-ok 的按钮（动作组合的名字，审查 A7）例外：
 * 短按照常是点它，按满抬起之后松手带出的那次 click 吞掉（§12.5 通则 4），也不闪「按住拖动排序」。
 *
 * 自解释沿用全站长按语言：120ms 静默 + 进度线 + 标签（LongPressAffordance），
 * 短按闪一次「按住拖动排序」把手势教给用户。
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import type React from 'react';
import { LONGPRESS_DELAY_MS } from './useLongPress';
import { haptic, H } from '../utils/haptics';
import { armSwallow, disarmSwallow, newClickSwallow, takeSwallow } from '../utils/tap';

/** 长按总时长。与全站默认一致（120 + 380）。 */
const HOLD_MS = 500;
import { CANCEL_PX, dragEngaged, scrollStripTop, slotAt, stripPitch, stripTopFor } from '../utils/reorderTrail';
import { scrollBehavior } from '../utils/motion';

export interface CardReorderHandle {
  onPointerDown: (e: React.PointerEvent) => void;
  onPointerMove: (e: React.PointerEvent) => void;
  onPointerUp: (e: React.PointerEvent) => void;
  onPointerCancel: (e: React.PointerEvent) => void;
  onContextMenu: (e: React.SyntheticEvent) => void;
}

/** 正在拖：位置条画法要的全部 */
export interface ReorderStripState {
  from: number;
  to: number;
  /** 第 0 行中心离视口顶多远（px） */
  top: number;
  n: number;
  /** 这一次的行距（px） */
  pitch: number;
}

interface Options {
  /** 当前列表长度 */
  count: number;
  /** 松手落定后回调：把 from 移到 to */
  onReorder: (from: number, to: number) => void;
}

interface Result {
  /** 注册每一行的外层元素：落定后把挪过的那行卷进视口。训练页不用它，自己按卡找（落定后卡可能并进了动作组合） */
  itemRef: (i: number) => (el: HTMLElement | null) => void;
  /** 摊到第 i 张卡的拖动热区（刊头行）上 */
  handleProps: (i: number) => CardReorderHandle;
  pressingIdx: number | null;
  hintingIdx: number | null;
  draggingIdx: number | null;
  /** 拖动中的位置条；没在拖时 null */
  strip: ReorderStripState | null;
  /** 进度线时长，直接喂 LongPressAffordance */
  drawMs: number;
}

export function useCardReorder({ count, onReorder }: Options): Result {
  const els = useRef<(HTMLElement | null)[]>([]);
  const [pressingIdx, setPressingIdx] = useState<number | null>(null);
  const [hintingIdx, setHintingIdx] = useState<number | null>(null);
  const [strip, setStrip] = useState<ReorderStripState | null>(null);

  const pressRef = useRef<{
    idx: number;
    pid: number;
    x0: number;
    y0: number;
    el: HTMLElement;
    timer: number;
    /** 按在可起拖的按钮上：短按是点按钮，不闪提示 */
    onButton: boolean;
  } | null>(null);
  /** 按在按钮上起的拖，松手会带出一次 click：吞掉它（utils/tap） */
  const swallow = useRef(newClickSwallow());
  const dragRef = useRef<{
    pid: number;
    from: number;
    to: number;
    top: number;
    n: number;
    pitch: number;
    onButton: boolean;
    /** 抬起时手指的 y 和最新的 y：位置条放不下时贴边自动滚、没挪过 CANCEL_PX 落点不动 */
    y0: number;
    y: number;
    raf: number;
  } | null>(null);
  const hintTimerRef = useRef<number | null>(null);

  const countRef = useRef(count);
  countRef.current = count;
  const onReorderRef = useRef(onReorder);
  onReorderRef.current = onReorder;

  useEffect(() => {
    const eat = (e: MouseEvent) => {
      if (!takeSwallow(swallow.current, performance.now(), 400)) return;
      e.preventDefault();
      e.stopPropagation();
    };
    const press = () => disarmSwallow(swallow.current);
    window.addEventListener('click', eat, true);
    window.addEventListener('pointerdown', press, true);
    return () => {
      window.removeEventListener('click', eat, true);
      window.removeEventListener('pointerdown', press, true);
    };
  }, []);

  /** 抬起之后才拦页面滚动 —— 长按满之前绝不碰滚动 */
  useEffect(() => {
    const block = (e: TouchEvent) => {
      if (dragRef.current) e.preventDefault();
    };
    window.addEventListener('touchmove', block, { passive: false });
    return () => window.removeEventListener('touchmove', block);
  }, []);

  const clearPress = useCallback(() => {
    if (pressRef.current) {
      window.clearTimeout(pressRef.current.timer);
      pressRef.current = null;
    }
    setPressingIdx(null);
  }, []);

  const lift = useCallback(() => {
    const p = pressRef.current;
    if (!p) return;
    pressRef.current = null;
    setPressingIdx(null);

    const n = countRef.current;
    if (n < 2) return;
    const vh = window.innerHeight;
    const pitch = stripPitch(n, vh);
    const top = stripTopFor(p.y0, p.idx, n, vh, pitch);
    dragRef.current = { pid: p.pid, from: p.idx, to: p.idx, top, n, pitch, onButton: p.onButton, y0: p.y0, y: p.y0, raf: 0 };
    try {
      p.el.setPointerCapture(p.pid);
    } catch {
      /* 合成事件没有真指针 */
    }
    setStrip({ from: p.idx, to: p.idx, top, n, pitch });
    haptic(H.longpress);
  }, []);

  /** 手指在 d.y、位置条在 d.top：重算落点、重画（落点没换、位置条也没滚就不重画） */
  const place = useCallback((scrolled = false) => {
    const d = dragRef.current;
    if (!d) return;
    const to = dragEngaged(d.y0, d.y) ? slotAt(d.y, d.top, d.n, d.pitch) : d.from;
    const changed = to !== d.to;
    d.to = to;
    if (changed || scrolled) setStrip({ from: d.from, to, top: d.top, n: d.n, pitch: d.pitch });
    // 每换一格一记「点击感」；回到原位用抬起那一下的震感＝又回到刚抬起的样子
    if (changed) haptic(to === d.from ? H.longpress : H.tap);
  }, []);

  /** 位置条放不下时手指贴着上下缘就逐帧滚，手指不动也滚（和书签贴边滚页一个路数） */
  const autoScroll = useCallback(() => {
    const d = dragRef.current;
    if (!d) return;
    d.raf = 0;
    if (!dragEngaged(d.y0, d.y)) return;
    const top = scrollStripTop(d.top, d.y, d.n, window.innerHeight, d.pitch);
    if (top === d.top) return;
    d.top = top;
    place(true);
    d.raf = requestAnimationFrame(autoScroll);
  }, [place]);

  const moveTo = useCallback(
    (y: number) => {
      const d = dragRef.current;
      if (!d) return;
      d.y = y;
      place();
      if (!d.raf) d.raf = requestAnimationFrame(autoScroll);
    },
    [autoScroll, place],
  );

  const settle = useCallback(() => {
    const d = dragRef.current;
    if (!d) return;
    cancelAnimationFrame(d.raf);
    dragRef.current = null;
    setStrip(null);
    // 只吞按钮上起的拖带出的那次 click：从刊头空白处起的拖松手不带 click，别把之后的点按吞掉
    if (d.onButton) armSwallow(swallow.current, performance.now());
    const { from, to } = d;
    if (to !== from) {
      onReorderRef.current(from, to);
      // 等重排渲染完，把挪过去的那行卷进视口（不然拖到最后一格，人还停在原来那屏）
      requestAnimationFrame(() =>
        requestAnimationFrame(() => els.current[to]?.scrollIntoView({ behavior: scrollBehavior(), block: 'nearest' })),
      );
    }
    haptic(H.pick);
  }, []);

  const abort = useCallback(() => {
    const d = dragRef.current;
    if (!d) return;
    cancelAnimationFrame(d.raf);
    dragRef.current = null;
    setStrip(null);
    if (d.onButton) armSwallow(swallow.current, performance.now());
  }, []);

  // 长按还没按满时落下第二根手指：这一下不是长按（多半是在捏合收起，usePinch），计时作废。
  // 第二指常落在热区外面，热区自己的 pointerdown 看不到它，所以听在 window 上
  useEffect(() => {
    const onTouch = (e: TouchEvent) => {
      if (e.touches.length > 1) clearPress();
    };
    window.addEventListener('touchstart', onTouch, { passive: true });
    return () => window.removeEventListener('touchstart', onTouch);
  }, [clearPress]);

  // 卸载复位
  useEffect(
    () => () => {
      clearPress();
      abort();
      if (hintTimerRef.current !== null) window.clearTimeout(hintTimerRef.current);
    },
    [abort, clearPress],
  );

  const itemRef = useCallback(
    (i: number) => (el: HTMLElement | null) => {
      els.current[i] = el;
    },
    [],
  );

  const handleProps = useCallback(
    (i: number): CardReorderHandle => ({
      onPointerDown: e => {
        if (!e.isPrimary || dragRef.current || pressRef.current) return;
        // 刊头里的 ⋯ 菜单等控件自己响应，不参与拖动；标了 data-reorder-ok 的按钮例外（见文件头）
        const ctl = (e.target as HTMLElement).closest('button, input, a');
        if (ctl && !ctl.hasAttribute('data-reorder-ok')) return;
        pressRef.current = {
          idx: i,
          pid: e.pointerId,
          x0: e.clientX,
          y0: e.clientY,
          el: e.currentTarget as HTMLElement,
          timer: window.setTimeout(lift, HOLD_MS),
          onButton: !!ctl,
        };
        setHintingIdx(null);
        setPressingIdx(i);
      },
      onPointerMove: e => {
        const p = pressRef.current;
        if (p && e.pointerId === p.pid) {
          // 长按满之前动了手指 = 想滚动：取消，pan-y 让浏览器自己接管
          if (Math.hypot(e.clientX - p.x0, e.clientY - p.y0) > CANCEL_PX) clearPress();
          return;
        }
        const d = dragRef.current;
        if (d && e.pointerId === d.pid) moveTo(e.clientY);
      },
      onPointerUp: e => {
        const p = pressRef.current;
        if (p && e.pointerId === p.pid) {
          clearPress();
          if (p.onButton) return;
          // 有意的短按：闪一次自解释提示，把手势教给用户
          setHintingIdx(i);
          if (hintTimerRef.current !== null) window.clearTimeout(hintTimerRef.current);
          hintTimerRef.current = window.setTimeout(() => setHintingIdx(null), 1400);
          return;
        }
        const d = dragRef.current;
        if (d && e.pointerId === d.pid) settle();
      },
      onPointerCancel: e => {
        const p = pressRef.current;
        if (p && e.pointerId === p.pid) {
          clearPress();
          return;
        }
        const d = dragRef.current;
        if (d && e.pointerId === d.pid) abort();
      },
      onContextMenu: e => e.preventDefault(),
    }),
    [abort, clearPress, lift, moveTo, settle],
  );

  return {
    itemRef,
    handleProps,
    pressingIdx,
    hintingIdx,
    draggingIdx: strip ? strip.from : null,
    strip,
    drawMs: HOLD_MS - LONGPRESS_DELAY_MS,
  };
}
