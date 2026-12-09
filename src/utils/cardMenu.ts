/**
 * 时间线卡片菜单开在哪。菜单默认从卡片右上角往下长；靠近屏幕底部的卡片往下长会钻到底部 tab 栏底下，
 * 最后一项「删除」点不到：下方放不下就改成从右下角往上长；上方也放不下（卡片矮、菜单高、两头都挤），
 * 就仍往下长，把页面滚到露出整份菜单。
 *
 * card：卡片的视口坐标；h：菜单高；topLimit / bottomLimit：顶栏、底栏之间看得见的范围。
 * up：改贴右下角；scrollBy：打开后页面要滚多少。
 */
export const MENU_INSET = 12; // top-3 / bottom-3

export function placeCardMenu(card: { top: number; bottom: number }, h: number, topLimit: number, bottomLimit: number): { up: boolean; scrollBy: number } {
  const downBottom = card.top + MENU_INSET + h;
  if (downBottom <= bottomLimit) return { up: false, scrollBy: 0 };
  if (card.bottom - MENU_INSET - h >= topLimit) return { up: true, scrollBy: 0 };
  return { up: false, scrollBy: downBottom - bottomLimit };
}
