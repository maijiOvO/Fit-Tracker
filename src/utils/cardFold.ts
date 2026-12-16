/**
 * 训练页的收起 / 展开（2026-12-15；12-16 从「每个动作组合各管各的」改成整页一个状态，所有动作卡都收）。
 *
 * 展开＝平常的样子。收起是这一页的另一种看法：每个动作只剩一行刊头加组行（index.css .cards-folded：
 * 大图、表头、几点做的、容量、参考日期不画，「添加组」变成最后一组把手左边的「＋」），卡还是那张卡、照常能练，⋯ 菜单一项不少。
 * 入口两个：两指在卡片列表上捏合 / 张开（useFoldPinch），和每张动作卡、每个组合 ⋯ 菜单里的一项（单手、鼠标、读屏用它）。
 *
 * 这里放两样纯东西：本机记住上次选的是哪种，和「这一串触点算不算一次捏合」。
 */

const KEY = 'fitlog_cards_folded';

/** 本机上次选的是不是收起。只记在这台设备上：是看法不是数据，不进首选项的同步和备份 */
export function cardFoldDefault(): boolean {
  try {
    return localStorage.getItem(KEY) === '1';
  } catch {
    return false;
  }
}

export function rememberCardFold(on: boolean): void {
  try {
    localStorage.setItem(KEY, on ? '1' : '0');
  } catch {
    /* 隐私模式等场景写不进去：这一场里的开合照常，只是下次不记得 */
  }
}

/** 两指间距要变这么多才算捏合 / 张开 */
export const PINCH_PX = 56;
/** 两根手指各自都要顺着两指连线挪这么多：握手机的拇指、掌根搭在屏上不动，另一指在滚页面，间距一样在变 */
export const PINCH_EACH_PX = 14;
/** 第二指落下时第一指已经挪出这么远＝第一指在滚页面或拖东西，这一手不认 */
export const PINCH_JOIN_PX = 10;

export interface PinchTouch {
  id: number;
  x: number;
  y: number;
}

export type PinchTrack =
  | { phase: 'one'; first: PinchTouch; moved: boolean }
  | { phase: 'two'; start: [PinchTouch, PinchTouch]; fired: boolean }
  /** 这一手作废，等手指全抬起 */
  | { phase: 'void' };

/**
 * 每来一个 touch 事件喂一次当前屏上的全部触点。fire：这一下认成了捏合（in）/ 张开（out），一手只出一次。
 * 只看两指间距，不判角度：拇指加食指的捏合天然是斜的，卡着「上下」会两头不接（见 DevNotes 配重片方向判定那篇）。
 * 两指在不在卡片列表里、此刻让不让捏，由调用方在进到 two 的那一下判（不让就自己改成 void）。
 */
export function pinchTrack(prev: PinchTrack | null, touches: PinchTouch[]): { next: PinchTrack | null; fire: 'in' | 'out' | null } {
  const n = touches.length;
  const stay = (next: PinchTrack | null) => ({ next, fire: null });
  if (n === 0) return stay(null);
  if (!prev) {
    if (n === 1) return stay({ phase: 'one', first: touches[0], moved: false });
    return stay(n === 2 ? { phase: 'two', start: [touches[0], touches[1]], fired: false } : { phase: 'void' });
  }
  if (prev.phase === 'void') return stay(prev);
  if (prev.phase === 'one') {
    const cur = touches.find(t => t.id === prev.first.id);
    if (!cur || n > 2) return stay({ phase: 'void' });
    const moved = prev.moved || Math.hypot(cur.x - prev.first.x, cur.y - prev.first.y) > PINCH_JOIN_PX;
    if (n === 1) return stay(moved === prev.moved ? prev : { ...prev, moved });
    if (moved) return stay({ phase: 'void' });
    return stay({ phase: 'two', start: [cur, touches.find(t => t.id !== cur.id)!], fired: false });
  }
  const a = touches.find(t => t.id === prev.start[0].id);
  const b = touches.find(t => t.id === prev.start[1].id);
  // 抬起一指、又落下第三指：这一手到此为止（已经出过的那一次不收回）
  if (n !== 2 || !a || !b) return stay({ phase: 'void' });
  if (prev.fired) return stay(prev);
  const [a0, b0] = prev.start;
  const d0 = Math.hypot(b0.x - a0.x, b0.y - a0.y);
  // 两指落在同一点上没有连线可言，等它们分开
  if (d0 < 1) return stay(prev);
  const ux = (b0.x - a0.x) / d0;
  const uy = (b0.y - a0.y) / d0;
  // 各自顺着连线走了多少：a 往 b 走为正，b 往 a 走为负
  const pa = (a.x - a0.x) * ux + (a.y - a0.y) * uy;
  const pb = (b.x - b0.x) * ux + (b.y - b0.y) * uy;
  const delta = Math.hypot(b.x - a.x, b.y - a.y) - d0;
  if (Math.abs(delta) < PINCH_PX || Math.abs(pa) < PINCH_EACH_PX || Math.abs(pb) < PINCH_EACH_PX || pa * pb >= 0) return stay(prev);
  return { next: { ...prev, fired: true }, fire: delta < 0 ? 'in' : 'out' };
}
