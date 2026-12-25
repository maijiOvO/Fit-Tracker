/**
 * 只出一次的新手指引（2026-12-09，作者定的规则 10）。
 *
 * 界面不写常驻教学文字；几处关键操作没有别的自教学，就在第一次用到的地方出一条，点「知道了」后永不再出。
 * 「看过」记在首选项 seenTips 里（跟着首选项同步、进备份），所以换设备也不重复。
 * 指引的清单和文字都维护在 TIPS 这一处；位置由用到它的组件决定（排在行流里，不盖在组行上）。
 */
import React, { useCallback } from 'react';
import { keyedPatch } from '../../services/appPrefs';
import { Language } from '../../types';
import { useUserSettingsContext } from '../contexts/UserSettingsContext';
import { useUiOverlay } from '../contexts/UiOverlayContext';

const TIPS = {
  /** A-11：做完一组没有单独的键，点组号就是（上面的组一起算做过）；没点过的组有数也入册，要在这里说清 */
  setNumber: {
    cn: '点组号＝做到这一组。结束时，卡上有数的组都会记下来；没做的组点行尾的 − 删掉。',
    en: 'Tap a set number when you reach that set. Ending saves every set that has numbers, so remove skipped ones with the − on the right.',
  },
  /** A-11 / A-12：组行的 ≡ 把手 */
  dragSet: { cn: '按住 ≡ 拖动，换这一组的先后。', en: 'Hold ≡ and drag to change the order of sets.' },
  /** 训练页的收起 / 展开（utils/cardFold）：捏合没有任何看得见的入口 */
  cardFold: { cn: '两指在动作卡上捏合＝全部收起，张开＝展开；每张卡的 ⋯ 菜单里也有。', en: 'Pinch the cards with two fingers to collapse them all, spread to expand. Also in each card’s ⋯ menu.' },
  /** 动作详情、身体数据详情的趋势图（useTimeAxisGestures）：拖动和捏合同样没有看得见的入口。两处共用，看过一处就都不出 */
  chartZoom: { cn: '在图上左右拖＝往前往后看，两指捏合＝缩放；点一下或长按，读某一条的数。', en: 'Drag the chart sideways to move through time, pinch to zoom. Tap or long-press to read an entry.' },
  /** N-06：长按 ＋ 的加速手势 */
  plusHold: { cn: '按住底栏的 ＋ 滑到部位，可直接选部位开练。', en: 'Hold the + button and slide to a body part to start a workout on it.' },
  /** G-11：馆是干什么的、± 的步长从哪来 */
  gymIntro: {
    cn: '馆记着这里有哪些片和器械，± 一档加多少、取整都按它来。步长不对就到「我的 → 首选项 → 馆」里点亮缺的片（比如 1.25）。',
    en: 'A gym remembers its plates and machines; ± steps and rounding follow it. If the step is off, light up the missing plates (like 1.25) in Profile → Preferences → Gyms.',
  },
  /** F-12：就地新建器材 / 配件 / 细分之后（toast 一次，不进行流） */
  newInPlace: { cn: '改名、删除在：添加动作 → 整理 → 编辑器材 / 编辑部位。', en: 'Rename or delete it under Add exercise → Arrange → Edit gear / Edit parts.' },
  /** E-09：第一次进整理 */
  arrangeIntro: { cn: '改名、删除、并入、做法都在这里。', en: 'Rename, delete, merge and variants all live here.' },
} as const;

export type TipId = keyof typeof TIPS;

/** 某条指引还没看过？点「知道了」写进首选项；toast 类的一次性提示也用 mark 记 */
export function useTips() {
  const { appPrefs, changeAppPrefs } = useUserSettingsContext();
  const unseen = useCallback((id: TipId) => !appPrefs.seenTips[id], [appPrefs.seenTips]);
  const mark = useCallback((id: TipId) => changeAppPrefs(keyedPatch('seenTips', id, Date.now())), [changeAppPrefs]);
  return { unseen, mark };
}

/** 就地新建器材 / 配件 / 细分之后说一次（toast），不占行流：返回的函数每次调用，没看过才说，说完记下 */
export function useNewInPlaceHint(): () => void {
  const { lang } = useUserSettingsContext();
  const { toast } = useUiOverlay();
  const { unseen, mark } = useTips();
  return useCallback(() => {
    if (!unseen('newInPlace')) return;
    mark('newInPlace');
    toast(lang === Language.CN ? TIPS.newInPlace.cn : TIPS.newInPlace.en, 'info');
  }, [lang, mark, toast, unseen]);
}

/** 一条气泡：看过了就什么都不画。class 只管外边距（位置由调用处定） */
export const OnboardingTip: React.FC<{ id: TipId; className?: string }> = ({ id, className = '' }) => {
  const { lang } = useUserSettingsContext();
  const { unseen, mark } = useTips();
  if (!unseen(id)) return null;
  const isCn = lang === Language.CN;
  return (
    <div
      role="note"
      className={`flex items-start gap-3 rounded-card bg-accent-soft px-3.5 py-2.5 ${className}`}
      data-testid={`tip-${id}`}
    >
      <p className="flex-1 min-w-0 text-label leading-snug text-primary">{isCn ? TIPS[id].cn : TIPS[id].en}</p>
      <button
        type="button"
        onClick={() => mark(id)}
        className="flex-shrink-0 min-h-[32px] px-1 text-label font-semibold text-accent active:opacity-60"
        data-testid={`tip-${id}-ok`}
      >
        {isCn ? '知道了' : 'Got it'}
      </button>
    </div>
  );
};
