/**
 * 一个动作＝一页稿纸（规格 §6.2）
 *
 * 头部是刊头行：左边衬线动作名，右边等宽的「第N个 · M组 · X.Xt」，下方双线分隔。
 * 组区每条组行落在自己的 border-bottom 上（稿纸横纹已于 2026-08-29 撤销，见 §6.1）。
 * 删除动作只保留一处——刊头右侧的 ⋯ 溢出菜单（§6.6：列表里的删除入口
 * 一律降级为菜单内的墨色文字项，不靠颜色区分危险）。
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { MoreHorizontal, StickyNote, Settings as SettingsIcon, Trash2, Plus, Shuffle, Repeat, History, RotateCcw, LogOut, ChevronsDownUp, ChevronsUpDown } from 'lucide-react';
import { useExercisePrefs } from '../contexts/ExercisePrefsContext';
import { VariantModal } from './modals/VariantModal';
import { Exercise, Language, SetLog } from '../../types';
import { translations } from '../../translations';
import { formatExerciseTime, monthDay } from '../utils/dateUtils';
import { SetCapsule, weightScrubFor } from './SetCapsule';
import { formatLoad, markTouched, restoreKgOf, restoreUpdate, shownWeight, signedLoadText, snapOthers, weightFromShown } from '../utils/setWrite';
import { useValueScrub } from '../hooks/useValueScrub';
import { LongPressAffordance } from './LongPressAffordance';
import { RestBookmark } from './RestBookmark';
import { getLoadMode, ledgerCols, metricUnitLabel } from '../utils/exerciseConfig';
import { loadCapD, setVolumeKg, signedKg } from '../utils/load';
import { haptic, H } from '../utils/haptics';
import { formatVolume, plural, unitText } from '../utils/format';
import { LoadHero, MachineMissingNote } from './PlateGlyph';
import { useMachineSettings } from '../hooks/useMachineSettings';
import { useCardUnit } from '../hooks/useLoadRounder';
import { useUserSettingsContext } from '../contexts/UserSettingsContext';
import { prRuleFor, prSetsOf, recordAtAmong, type PRSet } from '../utils/prRecords';
import { tick } from '../utils/tick';
import { afterRemoveTap } from '../utils/tap';
import { heroFocus } from '../utils/scrubFeel';
import { carrySign } from '../utils/workbench';
import { useBackClose } from '../hooks/useBackClose';
import { useMenuDismiss } from '../hooks/useMenuDismiss';
import { ExerciseHistorySheet } from './LiftDetailSheet';
import { lastSetLine } from '../utils/liftDisplay';


/** 训练中标 PB 要的东西：这个动作以前做完的每一组（带那场的馆）+ 比法要的记录项 / 带号 / 器械 + 今天的馆 */
export interface PRPool {
  metrics: string[];
  signed: boolean;
  machine: boolean;
  history: PRSet[];
  gym?: string;
  /** 本场同项目的别的卡做完的组（按卡序分在这张之前 / 之后，at 已去掉）：几张合起来只标一行 */
  peers?: { before: PRSet[]; after: PRSet[] };
}

/**
 * 训练中实时判「这一组破了纪录」（「杠铃片」§1 镁粉）。和结束训练的 PB 牌、历史纪录点同一份口径（utils/prRecords）：
 * 最大重量 / 估算 1RM / 次数纪录 / 单组容量，挑最硬的那一种；历史为空不算；器械只比同一个馆。
 * 一个项目至多标一行：破了那项纪录的那一组（同项目的几张卡合起来判，见 prRecords.recordAtAmong）。动作组合每个成员也按它判。
 */
export function prSetIndex(exercise: Exercise, pool: PRPool | null | undefined): number {
  if (!pool) return -1;
  const own = prSetsOf(exercise, pool.gym, pool.signed);
  // 比法在这里按历史 + 本场（这张卡和同项目别的卡）现定：本场头一回填距离，和刊末页一样改按距离 / 均速比（prRuleFor 的 sets）
  const rule = prRuleFor(pool.metrics, pool.signed, pool.machine, [...pool.history, ...own, ...(pool.peers?.before ?? []), ...(pool.peers?.after ?? [])]);
  return recordAtAmong(rule, pool.history, own, pool.peers, pool.gym);
}

/** 本动作总容量 Σ(weight × reps)，含递减子组。刊头右侧那个数。
 *  底稿行（ghost）不算 —— 它还不是数据（§12.6）。 */
function totalVolumeKg(exercise: Exercise): number {
  // 辅助的那部分不是举起来的，不算容量（带正负的负荷）
  return exercise.sets.reduce((sum, s) => (s.ghost ? sum : sum + setVolumeKg(s, exercise)), 0);
}

interface ExerciseCardProps {
  exercise: Exercise;
  exIdx: number;
  lang: Language;
  /** 顶栏单位（只管读）；这张卡按什么单位写见 useCardUnit */
  unit: string;
  exerciseNotes: Record<string, string>;
  getActiveMetrics: (name: string) => string[];
  resolveName: (name: string) => string;
  onUpdateExercise: (exIdx: number, updates: Partial<Exercise>) => void;
  onDeleteExercise: (exIdx: number) => void;
  onOpenTimePicker: (exIdx: number, setIdx: number) => void;
  /** 改这个动作的时间（卡头「12:13」）；不传则那行只显示不可点 */
  onOpenExerciseTime?: () => void;
  /** 底稿抄自哪一场（C2，2026-10-11）：卡头「参考 · 10/4」，点开在卡内看那次的几组，不用离开工作台 */
  lastSession?: { date: string; sets: SetLog[] } | null;
  /** 打开备注弹窗；gymKey：这个馆这个动作的键（标了馆的训练才有），弹窗多一栏本馆备注 */
  onToggleNote: (name: string, gymKey?: string) => void;
  /** focus 'gym'：打开后滚到「在 X · 只改这一台」那一段（大图上的小药丸进来） */
  onOpenMetricModal: (name: string, focus?: 'gym') => void;
  /** 动作设置弹窗开着、且开的正是这一张卡时，弹窗里「在 X」那一段的挂载点；这台器械的设置行 portal 进去 */
  settingsSlot?: HTMLElement | null;
  /** 改动作库里的名字（第 7 条）。动作不在库里（计划里手打的名字）时不传，菜单项不出现 */
  /** 换练法（第 8 条）；undefined＝标准。不传则不出现练法入口 */
  onSwitchVariant?: (variantId: string | undefined, name?: string) => void;
  /** 删掉一个做法时：工作台上正用着它的卡当场回到标准（NewWorkoutTab 实现；计划编辑器里不传） */
  onVariantRemoved?: (exerciseName: string, variantId: string) => void;
  onSetUpdate: (exIdx: number, setIdx: number, updates: Partial<Exercise['sets'][0]>) => void;
  onAddSet: (exIdx: number) => void;
  onRemoveSet: (exIdx: number, setIdx: number) => void;
  /** 删一档递减（单击即删，不给撤销） */
  onRemoveSubSet?: (exIdx: number, setIdx: number, subIdx: number) => void;
  /**
   * 指针（2026-10，原休息书签）落在本动作的第几条缝上（gap=0 是第一组之前，gap=k 是第 k 组之后）。
   * 全场唯一，所以绝大多数卡片拿到的是 null。指针以上＝做完或跳过。
   */
  pointerGap?: number | null;
  /** 书签被拖到别处（可能是别的卡）：cardKey + gap，交给工作台改状态 */
  onMovePointer?: (cardKey: string, gap: number) => void;
  /** 选中的那一组（组号实心 + ±5） */
  selectedSetId?: string | null;
  /** 点组号（选中 / 做完 / 退回由工作台判） */
  onNumTap?: (setId: string) => void;
  /** 排计划：卡头不写几点做的、做完几组和容量（都还没发生），只写排了几组 */
  plan?: boolean;
  /** 带正负的负荷（变体第二层）：这张卡按「辅助负、自重 0、负重正」记 */
  signed?: boolean;
  /** 刊头「第 N 个」：按卡算（动作组合算一张） */
  cardNo?: number;
  /** 训练中标 PB（编辑旧训练不传） */
  prPool?: PRPool | null;
  /** ⋯ 菜单里出「历史」：这个动作以前做过。和 prPool 无关：不判纪录的编辑旧训练、排计划也能看历史 */
  hasHistory: boolean;
  /** ⋯ 菜单：和…组合（同区只有一张别的卡时直接和它；更多时由调用方弹选卡面板）。不传则没有这一项 */
  onAlternateWithNext?: () => void;
  /** ⋯ 菜单：加入上面的组合（上一张不是动作组合时不传） */
  onJoinGroupAbove?: () => void;
  /** ⋯ 菜单：移出组合（这张卡在动作组合里才传）：带着自己的组变回单独一张卡，排在组合下面 */
  onLeaveGroup?: () => void;
  /** 这一场训练记的馆（WorkoutSession.gym）：± / 拖动 / 取整按这个馆的档案走 */
  gym?: string;
  /** §12.7 长按刊头拖动排序：由 NewWorkoutTab 的 useCardReorder 下发，摊到刊头行上 */
  dragHandle?: {
    handlers: React.DOMAttributes<HTMLElement>;
    pressing: boolean;
    hinting: boolean;
    drawMs: number;
  };
  /**
   * 动作组合里按做的先后切成的段（workbench.cardSegments）：第一段画在卡里，后面各段只有动作名和那几组，
   * 画进 slot（NewWorkoutTab 按线上的先后摆好的占位），页脚跟最后一段。卡还是这一张：卡头、调重量、菜单、各种状态都只有一份。
   * 不传或只有一段＝整张卡照常画。
   */
  segs?: { idxs: number[]; slot: HTMLElement | null }[];
  /** 组行的把手「≡」长按拖动改先后：正按着的是哪一组（进度线画在它的把手上）；done＝能拖的是练过的组（编辑练完的训练），否则是没练的 */
  rowDrag?: { pressingSetId: string | null; drawMs: number; done: boolean };
  /** 动作组合的成员：字母和第几种成员色（workbench.memberMark）。卡头、各续段头是字母块，组区左缘一条同色竖带 */
  member?: { letter: string; slot: number };
  /** 这一页收起了没有（utils/cardFold，整页一个状态）；onFold＝切到另一种。卡上只用来画 ⋯ 菜单里那一项，收起的样子全在 index.css .cards-folded */
  folded: boolean;
  onFold: () => void;
}

/** 组合成员的字母块（颜色由 data-member-slot 取 index.css 的 --member-N） */
export const MemberChip: React.FC<{ letter: string; slot: number }> = ({ letter, slot }) => (
  <span className="member-chip" data-member-slot={slot} data-testid="member-chip">
    {letter}
  </span>
);

/**
 * 卡片 ⋯ 菜单的 ref：一挂上就把整张菜单卷到吸顶页头和底栏之间。菜单往下展开，卡在屏幕下半截时后几项会落到底栏后面
 *（删除在最后一项，正好点不到）。两条栏量实际的（data-workbench-top / -bottom，底栏带不带操作条高度不一样）。
 * --menu-clear：菜单下面垫出底栏那么高（index.css .card-menu::after）——最后一张卡很矮时页面本来卷不了那么远。
 * 放在模块顶层：身份不变，只在挂上那一下跑，开着菜单时不跟人的滚动较劲。
 */
export const revealMenu = (el: HTMLElement | null) => {
  if (!el) return;
  const top = (document.querySelector('[data-workbench-top]')?.getBoundingClientRect().bottom ?? 0) + 8;
  const bottom = (document.querySelector('[data-workbench-bottom]')?.getBoundingClientRect().top ?? window.innerHeight) - 8;
  el.style.setProperty('--menu-clear', `${window.innerHeight - bottom}px`);
  const r = el.getBoundingClientRect();
  // 菜单比两条栏之间还高：顶对齐，前几项先露出来
  const dy = Math.min(r.bottom - bottom, r.top - top);
  if (dy > 0) window.scrollBy({ top: dy, behavior: 'smooth' });
};

/**
 * 包了 memo（审查 F4）：录一组 / 拖一档只重渲染被改的那张卡。所以 props 里的回调要身份稳定（NewWorkoutTab.cardFn），
 * 渲染时就要调用的函数（getActiveMetrics、resolveName）必须是它们本身，不能套一层转发，否则它们变了卡不会跟着重画。
 */
export const ExerciseCard = React.memo(function ExerciseCard({
  exercise,
  exIdx,
  lang,
  unit: shownUnit,
  exerciseNotes,
  getActiveMetrics,
  resolveName,
  onUpdateExercise,
  onDeleteExercise,
  onOpenTimePicker,
  onOpenExerciseTime,
  lastSession = null,
  onToggleNote,
  onOpenMetricModal,
  settingsSlot,
  onSwitchVariant,
  onVariantRemoved,
  onSetUpdate,
  onAddSet,
  onRemoveSet,
  onRemoveSubSet,
  pointerGap = null,
  onMovePointer,
  selectedSetId = null,
  onNumTap,
  plan = false,
  signed = false,
  cardNo,
  prPool,
  hasHistory,
  onAlternateWithNext,
  onJoinGroupAbove,
  onLeaveGroup,
  gym,
  dragHandle,
  segs,
  rowDrag,
  member,
  folded,
  onFold,
}: ExerciseCardProps) {
  const isCn = lang === Language.CN;
  const exerciseName = resolveName(exercise.name);
  const { variantTag, variantIdOf, findExerciseDef, barOf, setBar, isDeletedName } = useExercisePrefs();
  const [variantOpen, setVariantOpen] = useState(false);
  // 做法标签：有别的做法时默认做法也带名字（ExercisePrefsContext.variantTag）
  const variantName = variantTag(exercise);
  const hasDef = !!findExerciseDef(exercise.name);
  const activeMetrics = getActiveMetrics(exerciseName);
  const loadMode = getLoadMode(exercise);
  // 「杠铃片」§3：这个动作怎么画、怎么拖、这一台怎么设（hooks/useMachineSettings）
  const ms = useMachineSettings(exercise, gym, signed, sets => onUpdateExercise(exIdx, { sets }));
  const { loadKind, gymKey, rounder } = ms;
  // 这张卡按什么单位写：组行、大图、上次、容量都用它（写跟器械和馆，见 useLoadRounder.cardUnitOf）
  const unit = useCardUnit()(exercise, gym);
  // 两层备注（design-plates.md「换馆重量」B）：通用（按动作名）+ 本馆（馆|动作|做法），本馆的在前
  const { appPrefs } = useUserSettingsContext();
  const gymNote = gymKey ? appPrefs.gymNotes[gymKey] : undefined;
  const hasNote = !!exerciseNotes[exerciseName] || !!gymNote;
  const prIdx = useMemo(() => prSetIndex(exercise, prPool), [exercise, prPool]);
  /**
   * 顶部器材大图每张卡都画（2026-10-18 审查后用户定：只画选中那张时，做完一个动作大图跳到下一张卡，
   * 页面一跳容易点错组）。画哪一组：选中的组在这张卡上就画它，否则画这张卡下一组待做的，都做完了画最后一组。
   * 拖动 / 「改成能挂的」只写待做的或选中的组（heroLive）：全做完又没选中的卡，图照画、不接手势（2026-11-13 用户定）。
   */
  const { idx: focusIdx, live: heroLive } = heroFocus(exercise.sets, selectedSetId);
  const focusSet = focusIdx >= 0 ? exercise.sets[focusIdx] : undefined;
  const shownOf = (s: SetLog) =>
    shownWeight(s.weight, signed && (s.bodyweightMode === 'assisted' || (!s.bodyweightMode && loadMode === 'assisted')) ? -1 : 1, unit);
  const focusValue = focusSet ? shownOf(focusSet) : 0;
  /**
   * 大图也能拖（2026-10-18 用户定）：步长 / 方向 / 吸附和组行重量格同一份（weightScrubFor），
   * 改的是选中那一组；写回和组行同一份（utils/setWrite：显示单位换回 kg、按上限夹、带正负的写号、底稿行记 touched）。
   */
  const heroFeel = weightScrubFor(rounder);
  /**
   * 「改回上次」（2026-11-23 用户定，放卡片左下角：离重量格和组号都远，不易误触）：指针下面、重量改离了默认值的组
   * 一起改回去；指针上面的是练过的，不动。点错了用顶栏撤销。
   */
  const restorable = exercise.sets.flatMap((set, setIdx) => {
    if (!set.ghost) return [];
    const kg = restoreKgOf(set, signed ? carrySign(exercise, set) : 1, unit, rounder?.snapKg);
    return kg === undefined ? [] : [{ set, setIdx, kg }];
  });
  const du = unit === 'lbs' ? 'lbs' : 'kg';
  /** 大图拖动 / 点「改成能挂的」：写回选中的（或待做的）那一组 */
  const writeHero = (raw: number, opts?: { holdFollow?: boolean }) => {
    if (!focusSet) return;
    onSetUpdate(exIdx, focusIdx, { ...markTouched(focusSet, weightFromShown(raw, unit, rounder, signed, focusValue)), ...opts } as Partial<SetLog>);
  };
  /**
   * 点「改成能挂的」：换了刻度以后几组都挂不整时，点一次就够，不用一组一组点（setWrite.snapOthers）。
   * 别的组先写、各自的递减档跟着挪但不带后面的组；选中那组最后写，照常按改值的规矩带。
   */
  const snapHero = (next: number) => {
    if (!focusSet || !rounder) return;
    for (const o of snapOthers(exercise.sets, focusIdx, next - focusValue, shownOf, unit, rounder, signed)) onSetUpdate(exIdx, o.idx, o.patch as Partial<SetLog>);
    writeHero(next);
  };
  const heroScrub = useValueScrub({
    value: focusValue,
    onChange: writeHero,
    steps: heroFeel.steps,
    axis: heroFeel.axis,
    stepFn: heroFeel.stepFn,
    px: heroFeel.px,
    engagePx: heroFeel.engagePx,
    // 配重片刻度轨每过一片：咔哒 + 短振（其余大图照旧一下点击感）
    ...(heroFeel.axis === 'y' ? { onDetent: tick } : {}),
    disabled: !heroLive,
    max: Math.max(loadCapD(du, signed), Math.abs(focusValue)),
    ...(signed ? { min: -Math.max(loadCapD(du, signed), Math.abs(focusValue)) } : {}),
  });
  // 底稿行不计入「M组」——它还不是数据（§12.6）
  const realSetCount = exercise.sets.filter(s => !s.ghost).length;
  // 分母＝这张卡上全部的组（做完 + 待做）
  const plannedCount = exercise.sets.length;
  const ghostSetCount = plannedCount - realSetCount;
  /**
   * §12.6 进度：realSetCount 一直就是「已做几组」，只是没有分母时它读起来像
   * 「这个动作有几组」。补上分母，同一个数字才变成进度。
   * 底稿描完（或抹完）后分母自然消失，回到原来的单个数字。
   */

  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  useBackClose(menuOpen, () => setMenuOpen(false));
  // ⋯ →「历史」：这个动作以前做过时有；第一次打开才挂上（要算整份历史），之后留着放退场动画
  const [historyOpen, setHistoryOpen] = useState(false);
  const [historyMounted, setHistoryMounted] = useState(false);

  /**
   * 哪些组行是「刚添加出来的」——只有它们播「写下一组」入场（§5.3）。
   *
   * 靠比对上一次渲染的 id 集合判断，而不是靠组件挂载：
   * 挂载会在切 tab、展开卡片时都发生，那时整卡一起动就成噪音了。
   * 首次渲染整卡的行都不算新（seenRef 为空 → 全部跳过）。
   */
  const seenSetIdsRef = useRef<Set<string> | null>(null);
  const currentIds = exercise.sets.map(s => String(s.id));
  const newSetIds = new Set<string>();
  if (seenSetIdsRef.current) {
    for (const id of currentIds) if (!seenSetIdsRef.current.has(id)) newSetIds.add(id);
  }
  // ⚠️ 必须在 commit 之后才登记，不能在渲染期改 ref：
  // StrictMode 会把渲染跑两遍，第一遍就登记的话第二遍算出来的「新行」是空的，
  // 提交到 DOM 的就永远是 isNew=false，动画一次都不会播。
  useEffect(() => {
    seenSetIdsRef.current = new Set(currentIds);
    // currentIds 每次渲染都是新数组，用它的内容当依赖
  }, [currentIds.join('|')]);

  useMenuDismiss(menuOpen, menuRef, () => setMenuOpen(false));

  const [lastOpen, setLastOpen] = useState(false);
  // 带正负的动作写明辅助 / 负重，否则两者读起来一样（审查 C）
  const lastW = (x: SetLog | NonNullable<SetLog['subSets']>[number], parent?: SetLog) => {
    if (!signed) return formatLoad(Number(x.weight) || 0, unit);
    const kg = signedKg(x, exercise, parent);
    return signedLoadText(Number(formatLoad(Math.abs(kg), unit)) * Math.sign(kg), isCn);
  };
  // 只写记录项里有的（审查 gap-5#6：有氧原来写成「0×0 kg」）
  const lastLine = lastSession
    ? lastSession.sets
        .map(s => {
          const sub = s.subSets?.length ? `→${s.subSets.map(x => lastW(x, s)).join('→')}` : '';
          return lastSetLine(`${lastW(s)}${sub}`, s, activeMetrics, unit === 'lbs' ? 'lbs' : 'kg', lang);
        })
        .join(isCn ? '、' : ', ')
    : '';
  const lastDate = lastSession ? new Date(lastSession.date) : null;
  const lastDateLabel = lastDate ? monthDay(lastDate, isCn) : '';
  // 底稿抄自另一个馆（本馆没练过才会这样，design-plates.md「换馆重量」A）：眉批写明在哪个馆
  const prefillElsewhere = !!exercise.prefillGym && exercise.prefillGym !== gym ? exercise.prefillGym : null;

  const handleDurationClick = (setIdx: number) => {
    onOpenTimePicker(exIdx, setIdx);
  };

  // 父行与子组行共用同一份列宽，根治原先「表头 px-2 vs 行 p-3」的 4px 错位
  const cols = ledgerCols(activeMetrics.length);

  const menuItem =
    'w-full min-h-[44px] px-4 flex items-center gap-3 text-left text-body text-primary active:bg-card-hover';

  // 组合里切了段：第一段之后的各段（见 props.segs）
  const tails = segs && segs.length > 1 ? segs.slice(1) : [];
  /**
   * 组区：idxs＝只画这几组，不传画全部。
   * §12.13：书签是流里的一个零高节点，夹在两个组块之间。不测量、不挂 ResizeObserver —— 行长高了缝自己会跟着走。
   * 第一组之前的那条缝只在画着第一组的那一段里有。
   */
  /** 添加组：卡底那一行和（这一页收起时）最后一组把手左边的「＋」共用 */
  const addSet = (e: React.MouseEvent) => {
    // 删的是最后一组时，「添加组」上移到删除键底下：连点的第二下不该把组加回来（审查 C40）
    if (afterRemoveTap(e)) return;
    haptic(H.tap);
    onAddSet(exIdx);
  };
  const paper = (idxs?: number[]) => (
    <div
      className="ledger-paper"
      data-ledger-paper={exercise.id}
      // 休息书签的标签从这里取名字：组合里带上字母，和卡头对得上
      data-ex-name={member ? `${member.letter} · ${exerciseName}` : exerciseName}
      data-member-slot={member?.slot}
    >
      {pointerGap === 0 && onMovePointer && (!idxs || idxs.includes(0) || !exercise.sets.length) && <RestBookmark lang={lang} onMove={onMovePointer} />}
      {exercise.sets.map((set, setIdx) =>
        idxs && !idxs.includes(setIdx) ? null : (
        <React.Fragment key={set.id}>
          <SetCapsule
            set={set}
            setIdx={setIdx}
            activeMetrics={activeMetrics}
            loadMode={loadMode}
            isNew={newSetIds.has(String(set.id))}
            // 组行按 writeUnit 写；和顶栏的单位不一样时在重量下标出换算预览
            unit={shownUnit}
            writeUnit={unit}
            lang={lang}
            onUpdate={updates => onSetUpdate(exIdx, setIdx, updates)}
            onRemove={() => onRemoveSet(exIdx, setIdx)}
            onRemoveSub={onRemoveSubSet ? subIdx => onRemoveSubSet(exIdx, setIdx, subIdx) : undefined}
            // 书签落在第 k 条缝 → 它正下方那一行是第 k 组（下标 k）
            selected={selectedSetId === String(set.id)}
            onNumTap={onNumTap ? () => onNumTap(String(set.id)) : undefined}
            signed={signed ? { sign: s => carrySign(exercise, s) } : undefined}
            onDurationClick={() => handleDurationClick(setIdx)}
            loadKind={loadKind}
            rounder={rounder}
            isPR={setIdx === prIdx}
            drag={rowDrag && !set.ghost === rowDrag.done ? { pressing: rowDrag.pressingSetId === String(set.id), drawMs: rowDrag.drawMs } : undefined}
            onAdd={setIdx === exercise.sets.length - 1 ? addSet : undefined}
          />
          {/* 缝在这一组的整块之后 —— 递减档全都在 SetCapsule 的 fragment 里，
              所以书签自然落在「递减做完」之后，而不是母行之后。 */}
          {pointerGap === setIdx + 1 && onMovePointer && (
            <RestBookmark lang={lang} onMove={onMovePointer} />
          )}
        </React.Fragment>
        ),
      )}
    </div>
  );
  /* ── 页脚：通栏虚线按钮；有组的重量改离了上次时，左下角多一颗「改回上次」。
        这一页收起时（index.css .cards-folded）「添加组」挪到最后一组的把手左边，这一行只在一组都没有时才画；「改回上次」缩成一行小字 ── */
  const footer = (
    <div className={`card-foot p-3 pt-2${exercise.sets.length ? ' has-sets' : ''}`}>
      <button
        type="button"
        onClick={addSet}
        className="card-add-set w-full min-h-[44px] border border-dashed border-divider rounded-control text-secondary font-medium flex items-center justify-center gap-2 transition-colors duration-tap ease-paper active:bg-card-hover"
      >
        <Plus size={16} strokeWidth={1.75} /> {isCn ? '添加组' : 'Add set'}
      </button>
      {restorable.length > 0 && (
        <button
          type="button"
          data-testid="restore-last"
          onClick={() => {
            haptic(H.tap);
            for (const x of restorable) onSetUpdate(exIdx, x.setIdx, restoreUpdate(x.set, x.kg, signed));
          }}
          className="card-restore mt-1 -mb-1 min-h-[44px] px-1 text-label font-medium text-secondary flex items-center gap-1.5 transition-opacity duration-tap ease-paper active:opacity-60"
        >
          <RotateCcw size={14} strokeWidth={1.75} />
          {restorable.every(x => x.set.prefillRef?.plan) ? (isCn ? '改回计划' : 'Back to plan') : isCn ? '改回上次' : 'Back to last'}
        </button>
      )}
    </div>
  );

  return (
    <div className="ui-card p-0 overflow-visible" style={{ ['--cols' as string]: cols }}>
      {/* ── 刊头行 ──
          §12.7：整个刊头是拖动排序的长按热区（touch-pan-y，长按满前动手指=让位给滚动）。
          热区里有按钮（⋯ 菜单），排序 hook 的 pointerdown 会自行跳过 button 目标。 */}
      <div
        className="masthead-rule relative px-3 pt-4 pb-2.5 touch-pan-y"
        {...(dragHandle?.handlers ?? {})}
      >
        {dragHandle && (
          <LongPressAffordance
            active={dragHandle.pressing}
            hint={dragHandle.hinting}
            label={isCn ? '拖动排序' : 'Drag to reorder'}
            hintLabel={isCn ? '按住拖动排序' : 'Hold to reorder'}
            drawMs={dragHandle.drawMs}
            placement="down"
          />
        )}
        {/* masthead-top / -menu / -meta / -count / -vol：这一页收起时刊头并成一行「名字 … 做法 组数 ⋯」（index.css） */}
        <div className="masthead-top flex items-baseline gap-3">
          <h3 className="title-face text-xl text-primary leading-tight flex-1 min-w-0 break-words">
            {member && <MemberChip {...member} />}
            {exerciseName}
          </h3>

          <div className="masthead-menu relative -mr-1 -my-2" ref={menuRef}>
            <button
              type="button"
              onClick={() => {
                haptic(H.tap);
                setMenuOpen(o => !o);
              }}
              className="w-11 h-11 flex items-center justify-center text-tertiary"
              aria-haspopup="menu"
              aria-expanded={menuOpen}
              aria-label={isCn ? '动作菜单' : 'Exercise menu'}
            >
              <MoreHorizontal size={20} strokeWidth={1.75} />
            </button>

            {/* 条目按训练中用的频率排：备注、换做法、交替，再到历史、动作设置；改名走动作设置里的「名称」（2026-11-03 用户定，菜单里不再重复） */}
            {menuOpen && (
              <div
                role="menu"
                ref={revealMenu}
                className="card-menu anim-reveal absolute right-0 top-full z-20 mt-1 w-44 py-1 bg-card border border-divider rounded-card shadow-overlay"
              >
                <button
                  type="button"
                  role="menuitem"
                  className={menuItem}
                  onClick={() => {
                    setMenuOpen(false);
                    onToggleNote(exerciseName, gymKey ?? undefined);
                  }}
                >
                  <StickyNote size={16} strokeWidth={1.75} className="text-tertiary" />
                  {hasNote ? (isCn ? '编辑备注' : 'Edit note') : isCn ? '添加备注' : 'Add note'}
                </button>
                {onSwitchVariant && hasDef && (
                  <button
                    type="button"
                    role="menuitem"
                    className={menuItem}
                    onClick={() => {
                      setMenuOpen(false);
                      setVariantOpen(true);
                    }}
                  >
                    <Shuffle size={16} strokeWidth={1.75} className="text-tertiary" />
                    {isCn ? '换做法' : 'Switch variant'}
                  </button>
                )}
                {onAlternateWithNext && (
                  <button
                    type="button"
                    role="menuitem"
                    className={menuItem}
                    onClick={() => {
                      setMenuOpen(false);
                      onAlternateWithNext();
                    }}
                    data-testid="alternate-with-next"
                  >
                    <Repeat size={16} strokeWidth={1.75} className="text-tertiary" />
                    {isCn ? '和…组合' : 'Combine with…'}
                  </button>
                )}
                {onJoinGroupAbove && (
                  <button
                    type="button"
                    role="menuitem"
                    className={menuItem}
                    onClick={() => {
                      setMenuOpen(false);
                      onJoinGroupAbove();
                    }}
                  >
                    <Repeat size={16} strokeWidth={1.75} className="text-tertiary" />
                    {isCn ? '加入上面的组合' : 'Join the combo above'}
                  </button>
                )}
                {onLeaveGroup && (
                  <button
                    type="button"
                    role="menuitem"
                    className={menuItem}
                    onClick={() => {
                      setMenuOpen(false);
                      onLeaveGroup();
                    }}
                    data-testid="leave-combo"
                  >
                    <LogOut size={16} strokeWidth={1.75} className="text-tertiary" />
                    {isCn ? '移出组合' : 'Leave combo'}
                  </button>
                )}
                {hasHistory && (
                  <button
                    type="button"
                    role="menuitem"
                    className={menuItem}
                    onClick={() => {
                      setMenuOpen(false);
                      setHistoryMounted(true);
                      setHistoryOpen(true);
                    }}
                    data-testid="card-history"
                  >
                    <History size={16} strokeWidth={1.75} className="text-tertiary" />
                    {isCn ? '历史' : 'History'}
                  </button>
                )}
                <button
                  type="button"
                  role="menuitem"
                  className={menuItem}
                  onClick={() => {
                    setMenuOpen(false);
                    onOpenMetricModal(exerciseName);
                  }}
                >
                  <SettingsIcon size={16} strokeWidth={1.75} className="text-tertiary" />
                  {isCn ? '动作设置' : 'Exercise settings'}
                </button>
                {/* 整页收起 / 展开：两指捏合之外的入口，每张卡的菜单里都有（单手、鼠标、读屏） */}
                <button
                  type="button"
                  role="menuitem"
                  className={menuItem}
                  onClick={() => {
                    setMenuOpen(false);
                    onFold();
                  }}
                  data-testid="card-fold"
                >
                  {folded ? <ChevronsUpDown size={16} strokeWidth={1.75} className="text-tertiary" /> : <ChevronsDownUp size={16} strokeWidth={1.75} className="text-tertiary" />}
                  {folded ? (isCn ? '全部展开' : 'Expand all') : isCn ? '全部收起' : 'Collapse all'}
                </button>
                {/* §6.6：删除入口降级为墨色文字项，不靠颜色喊危险。单击即删、不弹确认，点错了用顶栏的全局撤销 */}
                <button
                  type="button"
                  role="menuitem"
                  className={`${menuItem} border-t border-divider mt-1 pt-1`}
                  onClick={() => {
                    setMenuOpen(false);
                    onDeleteExercise(exIdx);
                  }}
                >
                  <Trash2 size={16} strokeWidth={1.75} className="text-tertiary" />
                  {isCn ? '删除动作' : 'Delete exercise'}
                </button>
              </div>
            )}
          </div>
        </div>

        {/* 眉批：负重/辅助与动作时间。虚线下划线＝可点的批注，
            ::before 补 44px 热区而不撑大视觉尺寸。 */}
        {/* 组数·容量放在眉批行右侧，不和名字抢第一行：360 宽下两者同一行时
            「杠铃平板卧推」会被挤成「杠铃平板卧 / 推」（2026-10 手机排版摸底）。 */}
        <div className="masthead-meta flex items-center gap-4 mt-1.5">
          {/* 计划 / 组合里还排着删掉了的动作：开练时跳过 */}
          {plan && isDeletedName(exercise.name) && (
            <span className="text-label font-bold text-tertiary" data-testid="deleted-mark">{isCn ? '已删除' : 'Deleted'}</span>
          )}
          {/* 做法（变体第一层）：这个动作有不止一种做法时常驻，点开换。热区用 tap-44 补 */}
          {onSwitchVariant && variantName && (
            <button
              type="button"
              onClick={() => setVariantOpen(true)}
              className="variant-tag tap-44 !mr-0"
              data-testid="variant-marginalia"
            >
              {variantName}
            </button>
          )}
            {!plan && exercise.exerciseTime &&
              (onOpenExerciseTime ? (
                <button
                  type="button"
                  onClick={onOpenExerciseTime}
                  className="marginalia font-mono text-label text-secondary tabular-nums"
                  aria-label={isCn ? '改动作时间' : 'Change exercise time'}
                  data-testid="exercise-time"
                >
                  {formatExerciseTime(exercise.exerciseTime, isCn ? 'cn' : 'en').time}
                </button>
              ) : (
                <span className="font-mono text-label text-tertiary tabular-nums">
                  {formatExerciseTime(exercise.exerciseTime, isCn ? 'cn' : 'en').time}
                </span>
              ))}
          {lastSession && (
            <button
              type="button"
              onClick={() => setLastOpen(v => !v)}
              aria-expanded={lastOpen}
              className="marginalia font-mono text-label text-tertiary tabular-nums"
              data-testid="prefill-from"
            >
              {isCn ? '参考' : 'Ref'} ·{' '}
              {prefillElsewhere && (
                <>
                  {isCn ? '在' : 'at'} <span className="text-accent" data-testid="prefill-gym">{prefillElsewhere}</span>{' '}
                </>
              )}
              {lastDateLabel}
            </button>
          )}
          <span className="masthead-count ml-auto font-mono text-label text-tertiary tabular-nums whitespace-nowrap">
            {/* 组合里的卡头有字母块，不再写「第 N 个」 */}
            {!member && <>{isCn ? `第${cardNo ?? exIdx + 1}个` : `#${cardNo ?? exIdx + 1}`} · </>}
            <span className="text-primary font-semibold">{plan ? plannedCount : realSetCount}</span>
            {!plan && ghostSetCount > 0 && <span className="text-tertiary">/{plannedCount}</span>}
            {/* 有分母时按分母定单复数（"1/4 sets"），没分母时还按原来的分子 */}
            {isCn ? '组' : ` ${plural(plan || ghostSetCount > 0 ? plannedCount : realSetCount, 'set')}`}
            {!plan && <span className="masthead-vol"> · {formatVolume(totalVolumeKg(exercise), unit)}</span>}
          </span>
        </div>
        {lastSession && lastOpen && (
          <p className="mt-1.5 font-mono text-label text-secondary tabular-nums break-words" data-testid="prefill-last">
            {prefillElsewhere
              ? isCn ? `上次在 ${prefillElsewhere} ${lastDateLabel}` : `Last at ${prefillElsewhere} ${lastDateLabel}`
              : isCn ? `上次 ${lastDateLabel}` : `Last ${lastDateLabel}`}{' '}
            · {lastLine}{activeMetrics.includes('weight') && ` ${unitText(unit)}`}
          </p>
        )}
      </div>

      {/* 动作设置开着、这张卡又给不出这台器械的设置：在「这一台」那段写明缺什么（2026-10-23，原来整段消失、找不到入口） */}
      {settingsSlot && !(focusSet && activeMetrics.includes('weight') && ms.canSet) &&
        createPortal(
          <MachineMissingNote isCn={isCn} hasWeight={activeMetrics.includes('weight')} gym={gym} hasSet={!!focusSet} loadKind={loadKind} />,
          settingsSlot,
        )}
      {focusSet && activeMetrics.includes('weight') && (
        <LoadHero
          kind={loadKind}
          value={focusValue}
          unit={unit === 'lbs' ? 'lbs' : 'kg'}
          bar={barOf(exercise.name)}
          onBarChange={hasDef ? bar => setBar(exercise.name, bar) : undefined}
          isCn={isCn}
          scrub={{ handlers: heroScrub.handlers, scrubbing: heroScrub.scrubbing, step: heroScrub.step, axis: heroFeel.axis, live: heroLive }}
          rounder={rounder}
          machine={ms.machineCtl(settingsSlot, () => onOpenMetricModal(exerciseName, 'gym'))}
          onPick={
            heroLive
              ? (next, opts) => {
                  haptic(H.tap);
                  writeHero(next, opts);
                }
              : undefined
          }
          onSnap={
            heroLive
              ? next => {
                  haptic(H.tap);
                  snapHero(next);
                }
              : undefined
          }
        />
      )}

      {hasNote && (
        <button
          type="button"
          onClick={() => onToggleNote(exerciseName, gymKey ?? undefined)}
          className="w-full text-left px-3 py-2 bg-highlight-soft border-l-2 border-highlight text-label text-primary flex items-start gap-2"
          data-testid="exercise-note"
        >
          <StickyNote size={13} className="mt-0.5 flex-shrink-0 text-tertiary" strokeWidth={1.75} />
          <span className="min-w-0 break-words">
            {gymNote && (
              <span className="block" data-testid="exercise-gym-note">
                <b className="font-semibold">{gym}</b> · {gymNote}
              </span>
            )}
            {exerciseNotes[exerciseName] && <span className="block">{exerciseNotes[exerciseName]}</span>}
          </span>
        </button>
      )}

      {/* ── 表头：只留列名，单位已内嵌到每行数值右下角（10px 副行已删） ── */}
      <div
        className="ledger-head grid items-center px-3 pt-2.5 pb-1 text-micro font-medium text-tertiary"
        style={{ gridTemplateColumns: cols }}
      >
        <span>#</span>
        {activeMetrics.map(m => {
          // 行里数字右边挂着单位，数字居中在「列宽 − 单位宽」里；表头右边让出同样的单位宽，
          // 列名才落在数字正上方。以前整列居中，和数字错开约半个单位宽（2026-10-22 界面审查）
          const u = metricUnitLabel(m, unit, isCn);
          const label = translations[m as keyof typeof translations]?.[lang] || m.replace('custom_', '');
          return (
            <span
              key={m}
              className="text-center truncate"
              title={label}
              style={u ? { paddingRight: `${Math.max(20, u.length * 6.5 + 4)}px` } : undefined}
            >
              {label}
            </span>
          );
        })}
        {/* 把手列、删组列没有列名 */}
        <span />
        <span />
      </div>

      {paper(tails.length ? segs![0].idxs : undefined)}

      {onSwitchVariant && (
        <VariantModal
          open={variantOpen}
          lang={lang}
          exerciseName={exercise.name}
          currentVariantId={variantIdOf(exercise)}
          onSelect={onSwitchVariant}
          onVariantRemoved={onVariantRemoved}
          onClose={() => setVariantOpen(false)}
        />
      )}

      {historyMounted && <ExerciseHistorySheet exercise={exercise} open={historyOpen} onClose={() => setHistoryOpen(false)} />}

      {!tails.length && footer}
      {tails.map(
        (sg, i) =>
          sg.slot &&
          createPortal(
            <div className="ui-card p-0 overflow-visible" style={{ ['--cols' as string]: cols }} data-testid="card-tail">
              <p className="px-3 pt-2.5 pb-1 text-label text-tertiary">
                {member && <MemberChip {...member} />}
                {variantName && <span className="variant-tag">{variantName}</span>}
                <span className="font-semibold text-primary">{exerciseName}</span> · {isCn ? '接着做' : 'continued'}
              </p>
              {paper(sg.idxs)}
              {i === tails.length - 1 && footer}
            </div>,
            sg.slot,
            String(i),
          ),
      )}
    </div>
  );
});