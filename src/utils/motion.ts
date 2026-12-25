/** 「减弱动效」时不许有位移（规格 §5.6）。读 --move 而不是媒体查询：首选项里那一档也算 */
const canMove = (): boolean => getComputedStyle(document.documentElement).getPropertyValue('--move').trim() !== '0';

/** 滚动到某处用的 behavior：浏览器自己不会因为减弱动效把 smooth 关掉 */
export const scrollBehavior = (): ScrollBehavior => (canMove() ? 'smooth' : 'instant');

/** 带位移的过渡放多久：减弱动效时直接到位 */
export const moveMs = (ms: number): number => (canMove() ? ms : 0);
