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
