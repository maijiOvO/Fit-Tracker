/**
 * 训练页的收起 / 展开（2026-12-15；12-16 从「每个动作组合各管各的」改成整页一个状态，所有动作卡都收）。
 *
 * 展开＝平常的样子。收起是这一页的另一种看法：每个动作只剩一行刊头加组行（index.css .cards-folded：
 * 大图、表头、几点做的、容量、参考日期不画，「添加组」变成最后一组把手左边的「＋」），卡还是那张卡、照常能练，⋯ 菜单一项不少。
 * 入口两个：两指在卡片列表上捏合 / 张开（usePinch），和每张动作卡、每个组合 ⋯ 菜单里的一项（单手、鼠标、读屏用它）。
 *
 * 这里只管本机记住上次选的是哪种；「这一串触点算不算一次捏合」在 utils/pinchTrack。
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
