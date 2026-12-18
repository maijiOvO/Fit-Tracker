/**
 * 两指在一块区域上捏合 / 张开，一手出一次（规则和门槛在 utils/cardFold.pinchTrack）。
 * 用它的两处：训练页的卡片列表＝整页收起 / 展开，「我的」页的活跃度热力图＝换一档刻度。
 * 趋势图的连续缩放是另一套（useTimeAxisGestures）；别的手势遇到第二指都是作废（scrubFeel.scrubGate、useCardReorder）。
 *
 * - 走原生 touch 监听：这些区域跟着页面竖滚，页面一滚指针事件就被浏览器取消，认不出两指。
 * - 平时只挂被动监听，不拖慢滚动；两指落定的那一下才挂一条非被动的 touchmove 拦页面滚动（同 useCardReorder 抬起之后的做法）。
 * - 两指都要落在 area 里（训练页是卡片列表，吸顶页头和底栏不算）；第二指落下前第一指已经在滚页面的不认。
 * - 认成两指的这一手，手指抬起带出的点按全吞掉：组号点一下就是「做完」，输入框点一下弹键盘。
 */
import { useEffect, useRef } from 'react';
import { pinchTrack, type PinchTrack } from '../utils/cardFold';

/** 手指全抬起之后再吞这么久的 click：开合完页面刚动过，这时候落下的点按多半不是冲着现在这个位置来的 */
const SWALLOW_MS = 300;

/**
 * area：两指都得落在它里面的那块区域（CSS 选择器）。
 * blocked：此刻不让捏（键盘开着、面板开着、正在拖动排序）。
 * onPinch：认成了一次；mid＝两指中点（视口坐标）。已经是那个状态的由调用方自己略过。
 */
export function usePinch(area: string, blocked: boolean, onPinch: (dir: 'in' | 'out', mid: { x: number; y: number }) => void): void {
  const blockedRef = useRef(blocked);
  blockedRef.current = blocked;
  const onPinchRef = useRef(onPinch);
  onPinchRef.current = onPinch;

  useEffect(() => {
    let track: PinchTrack | null = null;
    let swallowing = false;
    let swallowUntil = 0;
    const holdScroll = (e: TouchEvent) => {
      if (e.cancelable) e.preventDefault();
    };
    const step = (e: TouchEvent) => {
      const pts = Array.from(e.touches, t => ({ id: t.identifier, x: t.clientX, y: t.clientY }));
      const was = track?.phase;
      const r = pinchTrack(track, pts);
      track = r.next;
      if (track?.phase === 'two' && was !== 'two') {
        const inArea = Array.from(e.touches).every(t => (t.target as Element).closest(area));
        if (blockedRef.current || !inArea) track = { phase: 'void' };
        else {
          swallowing = true;
          window.addEventListener('touchmove', holdScroll, { passive: false });
        }
      }
      if (was === 'two' && track?.phase !== 'two') window.removeEventListener('touchmove', holdScroll);
      if (r.fire && swallowing) onPinchRef.current(r.fire, { x: (pts[0].x + pts[1].x) / 2, y: (pts[0].y + pts[1].y) / 2 });
    };
    const end = (e: TouchEvent) => {
      if (swallowing) {
        if (e.cancelable) e.preventDefault();
        e.stopPropagation();
      }
      step(e);
      if (e.touches.length > 0) return;
      if (swallowing) swallowUntil = performance.now() + SWALLOW_MS;
      swallowing = false;
    };
    const click = (e: MouseEvent) => {
      if (!swallowing && performance.now() >= swallowUntil) return;
      e.preventDefault();
      e.stopPropagation();
    };
    const cap = { capture: true, passive: true };
    window.addEventListener('touchstart', step, cap);
    window.addEventListener('touchmove', step, cap);
    window.addEventListener('touchend', end, { capture: true, passive: false });
    window.addEventListener('touchcancel', end, { capture: true, passive: false });
    window.addEventListener('click', click, true);
    return () => {
      window.removeEventListener('touchstart', step, true);
      window.removeEventListener('touchmove', step, true);
      window.removeEventListener('touchend', end, true);
      window.removeEventListener('touchcancel', end, true);
      window.removeEventListener('click', click, true);
      window.removeEventListener('touchmove', holdScroll);
    };
  }, [area]);
}
