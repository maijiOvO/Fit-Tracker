/**
 * 位置条上「原位 → 现在」那条线的两头（§12.7），单位是行：第 k 行的上缘在 k。
 *
 * 位置条画的是落定后的顺序，被拖的行一走下面的就补上来，所以原位不是一行而是一条缝：
 * 往下拖时原来的下家补到了 from，缝在它上缘；往上拖时被拖的行插在前面，下家被挤到 from + 1。
 */
export function originTrail(from: number, to: number): { seam: number; end: number } | null {
  if (to === from) return null;
  return { seam: to < from ? from + 1 : from, end: to + 0.5 };
}

/* ── 位置条的几何（useCardReorder 用；放这里是为了能不起浏览器就测） ── */

/** 长按满之前移动超过它 = 用户想滚动，取消手势；抬起之后移动没超过它，落点不变（手指没挪就不该换位置） */
export const CANCEL_PX = 10;
/** 位置条的行距：手指挪这么多换一个位置。行多到一屏放不下时压到 MIN_PITCH_PX 为止 */
export const PITCH_PX = 40;
export const MIN_PITCH_PX = 26;
/** 位置条离视口上下缘至少留这么多 */
export const EDGE_PX = 16;
/** 手指进到视口上下这么宽的边带，放不下的位置条就跟着滚 */
const SCROLL_ZONE_PX = 72;
/** 贴死边时位置条每帧滚多少 px */
const SCROLL_MAX_STEP_PX = 14;

/** n 行时的行距：整条放得下就用 PITCH_PX，放不下压缩到 MIN_PITCH_PX 为止 */
export function stripPitch(n: number, vh: number): number {
  return Math.max(MIN_PITCH_PX, Math.min(PITCH_PX, Math.floor((vh - 2 * EDGE_PX) / n)));
}

/** 第 0 行中心在 top 处、行距 pitch 时，手指 y 对应的位置（夹在 0…n-1） */
export function slotAt(y: number, top: number, n: number, pitch: number): number {
  return Math.max(0, Math.min(n - 1, Math.round((y - top) / pitch)));
}

/** 第 0 行中心 top 能取的范围：min 是贴着视口顶，max 是最后一行贴着视口底；整条放得下时 max >= min */
function topRange(n: number, vh: number, pitch: number): { min: number; max: number } {
  return { min: EDGE_PX + pitch / 2, max: vh - EDGE_PX - pitch / 2 - (n - 1) * pitch };
}

/**
 * 抬起时第 0 行中心放哪：被拖那张卡的那一行正好在手指下；整条放不下时往视口里推
 *（推过之后手指不在那一行上，要等手指挪开再就近落到手指下那一格——位置条整个都看得见更要紧）。
 */
export function stripTopFor(y: number, idx: number, n: number, vh: number, pitch: number): number {
  const top = y - idx * pitch;
  const { min, max } = topRange(n, vh, pitch);
  return max < min ? min : Math.max(min, Math.min(max, top));
}

/**
 * 位置条一屏放不下（行多）时，手指贴近上下边就让整条跟着滚，不然够不着另一头的格子。返回新的 top；放得下的原样返回。
 * 手指在下缘（y 大）条往上走、露出下面的行；在上缘反过来；越贴边越快。
 */
export function scrollStripTop(top: number, y: number, n: number, vh: number, pitch: number): number {
  const { min, max } = topRange(n, vh, pitch);
  if (max >= min) return top;
  let step = 0;
  if (y > vh - SCROLL_ZONE_PX) step = -SCROLL_MAX_STEP_PX * Math.min(1, (y - (vh - SCROLL_ZONE_PX)) / SCROLL_ZONE_PX);
  else if (y < SCROLL_ZONE_PX) step = SCROLL_MAX_STEP_PX * Math.min(1, (SCROLL_ZONE_PX - y) / SCROLL_ZONE_PX);
  return Math.max(max, Math.min(min, top + step));
}

/** 抬起后手指从按下点挪过 CANCEL_PX 才算真的在拖：之前落点留在原位（手指一抖不该换位置） */
export const dragEngaged = (y0: number, y: number): boolean => Math.abs(y - y0) > CANCEL_PX;
