/**
 * 卡片菜单（动作卡 ⋯、组合 ⋯、时间线长按）开着时：点菜单外只收菜单，这一下整个吞掉，不落到底下的控件上
 * （上架审查 X3-03：菜单外正好是删组键，点一下顺手删掉一组）。Esc 同样收起；安卓返回键由各处的 useBackClose 管。
 */
import { useEffect, useRef, type RefObject } from 'react';

/** 抬手后这么久以内到的 click 算这一下带出来的 */
const CLICK_WAIT_MS = 400;

/**
 * 吞掉从这次按下开始的一整串事件。挂在 document 捕获阶段：React 的处理器都在它下游，
 * 组号这种在 touchend 上自判点击的（useTap）也收不到。下一次按下、click 到了、或抬手后等不到 click 就撤掉
 * （DevNotes patterns「吞掉手势补发的 click」：限时、一次性、下一次按下作废）。
 */
function swallowPress(down: PointerEvent): void {
  down.stopPropagation();
  let timer: number | undefined;
  const eat = (e: Event) => {
    e.stopPropagation();
    // touchend 上拦掉默认行为＝浏览器不再补发 click、不把焦点给到手指下的输入框
    if (e.cancelable) e.preventDefault();
    if (e.type === 'click') done();
    else timer ??= window.setTimeout(done, CLICK_WAIT_MS);
  };
  const done = () => {
    window.clearTimeout(timer);
    document.removeEventListener('pointerup', eat, true);
    document.removeEventListener('touchend', eat, true);
    document.removeEventListener('click', eat, true);
    document.removeEventListener('pointerdown', done, true);
  };
  document.addEventListener('pointerup', eat, true);
  document.addEventListener('touchend', eat, { capture: true, passive: false });
  document.addEventListener('click', eat, true);
  // 正在派发的这一次不会叫到它（同一节点上派发途中加的监听不触发）
  document.addEventListener('pointerdown', done, true);
}

/** ref：点在它里面不算「外面」（菜单本身，连同开关它的 ⋯） */
export function useMenuDismiss(open: boolean, ref: RefObject<HTMLElement | null>, close: () => void): void {
  const closeRef = useRef(close);
  closeRef.current = close;
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (ref.current?.contains(e.target as Node)) return;
      closeRef.current();
      swallowPress(e);
    };
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && closeRef.current();
    document.addEventListener('pointerdown', onDown, true);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onDown, true);
      document.removeEventListener('keydown', onKey);
    };
  }, [open, ref]);
}
