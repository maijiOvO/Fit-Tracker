/**
 * 新建 / 编辑训练页（从 App.tsx 抽出，减轻主文件体积）
 *
 * 添加动作走底部常驻栏唤起的 ExercisePickerSheet（弹层），页面本体只保留动作卡列表。
 * 本页隐藏全局 AppHeader，自己的 sticky 头部是唯一顶栏（含状态栏留白）。
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import {
  ArrowLeft,
  CalendarDays,
  Check,
  Flag,
  MapPin,
  Plus,
  X,
  StickyNote,
} from 'lucide-react';
import {
  Exercise,
  ExerciseDefinition,
  Language,
  SetLog,
  SubSetLog,
  WorkoutSession,
} from '../../types';
import { translations } from '../../translations';
import { ExerciseCard, MemberChip, type PRPool } from './ExerciseCard';
import { ComboFrame, Panel, panelBtn } from './ComboFrame';
import { cardFoldDefault, rememberCardFold } from '../utils/cardFold';
import { useFoldPinch } from '../hooks/useFoldPinch';
import {
  applySetUpdate,
  arrangeGroup,
  buildCards,
  cardSegments,
  flatRows,
  isAlternating,
  moveLineRow,
  moveSetRow,
  pairableCards,
  findSet,
  groupExercises,
  isJustDone,
  moveRow,
  reorderRows,
  renameGroup,
  warmCardCount,
  doneCount,
  memberMark,
  movePointerTo,
  nextPendingRow,
  normalizeGroups,
  pointerSeam,
  removeFromGroup,
  RowRef,
  splitGroup,
  tapSetNum as tapSetNumPure,
  tapSetNumEditing,
  reghostForSign,
} from '../utils/workbench';
import { appPrefsNow } from '../../services/appPrefs';
import { usesSignedLoad } from '../utils/load';
import { reRoundPending, useCardUnit, useLoadRounder } from '../hooks/useLoadRounder';
import { haptic, H } from '../utils/haptics';
import { ExercisePickerSheet, type NewExercisePreset } from './ExercisePickerSheet';
import { type LastHit } from '../utils/prefillSource';
import { altCombosFromItems, cardMembers, comboNameClash, frameItems } from '../utils/altCombos';
import { useComboItems } from '../hooks/useAltComboCollector';
import { isBackdated } from '../utils/sessionDate';
import { isToday, localYmd, monthDay } from '../utils/dateUtils';
import { planDateIso } from '../utils/planBench';
import { isTypingTarget, nextKeyboardGuess } from '../utils/keyboardGuess';
import { BodyPartPicker, isPartTitle, partTitleFor } from './BodyPartPicker';
import { OnboardingTip, useTips, type TipId } from './OnboardingTip';
import { useCardReorder } from '../hooks/useCardReorder';
import { ReorderStrip, type StripRow } from './ReorderStrip';
import { NAME_MAX, plural, unitText } from '../utils/format';
import { useExercisePrefs } from '../contexts/ExercisePrefsContext';
import { UndoRedoButtons } from './UndoRedoButtons';
import { LocalDataAlert } from './LocalDataAlert';
import { copyValues } from '../utils/setValues';
import { SetActionStrip } from './SetActionStrip';
import { NameEdit } from './NameEdit';

/**
 * 选中的那一组（组号实心）：去首页看一眼再回来，训练页是整页重挂的，不记的话实心没了、只剩指针，
 * 底栏操作条也从这一组换成下一条待做组。按训练 id 记，换一场就不认。
 */
let keptPick: { workoutId: string; setId: string } | null = null;

export interface NewWorkoutTabProps {
  lang: Language;
  unit: string;
  currentWorkout: WorkoutSession;
  /** 要支持函数式更新：异步回来的改动必须按那一刻的最新状态改 */
  setCurrentWorkout: React.Dispatch<React.SetStateAction<WorkoutSession>>;
  editingWorkoutId: string | null;
  hasUnsavedChanges: boolean;
  saveStatus: 'idle' | 'saving' | 'saved' | 'error';
  exerciseNotes: Record<string, string>;
  getActiveMetrics: (name: string) => string[];
  resolveName: (name: string) => string;
  onBack: () => void;
  onSave: () => void;
  /** kg ⇄ lbs 显示切换（训练页隐藏了全局 AppHeader，入口在本页头部） */
  onToggleUnit: () => void;
  onOpenTimePicker: (exIdx: number, setIdx: number) => void;
  /** 改动作的时间（卡头那个「12:13」）。以前它误开的是第 1 组的时长 */
  onOpenExerciseTime?: (exId: string) => void;
  /** 底稿抄自哪一场（C2）：给卡头「参考 · 10/4」用 */
  lastSessionFor?: (ex: Exercise) => { date: string; sets: SetLog[] } | null;
  /** 训练中标 PB 用：这个动作以前做完的组 + 比法（utils/prRecords） */
  prPoolFor?: (ex: Exercise) => PRPool;
  /** 卡 ⋯ 里出不出「历史」：这个动作以前做过（编辑旧训练、排计划也出） */
  hasHistoryFor: (ex: Exercise) => boolean;
  onToggleNote: (name: string, gymKey?: string) => void;
  /** exIdx 用于在弹窗内修改该动作实例的负重/辅助标记；从动作库进来时不给（不显示那一节） */
  onOpenMetricModal: (name: string, exIdx?: number, focus?: 'gym') => void;
  /** 动作设置弹窗里「在 X」一段的挂载点，交给弹窗所属的那张卡 */
  metricSlot?: { exIdx: number; el: HTMLElement | null } | null;
  onDeleteExerciseFromSession: (exIdxs: number[]) => void;
  /** 打开日期时间选择器：编辑旧训练改日期；训练中改到过去＝补录 */
  onChangeDate?: () => void;
  /** 打开场地选择器（§12.11）。编辑旧训练时同样可用 —— 那是补标历史的唯一入口。 */
  onChangeGym?: () => void;
  /** 排的是还没存过的一份：页底那行写「丢弃草稿」 */
  planNew?: boolean;

  // ===== 添加动作弹层 =====
  pickerOpen: boolean;
  /**
   * focusPart：打开时直接停在哪个部位栏（选了部位印进来时带上）。
   * targetGroup：从动作组合的「添加动作」打开 —— 这次选的动作加进这个组（App 记着，pick 时带上）。
   */
  onPickerOpenChange: (open: boolean, focusPart?: string | null, targetGroup?: string | null) => void;
  /** 这次弹层是「加到某个动作组合」：头部写「加到 X ⇄ Y」 */
  pickerTargetLabel?: string | null;
  /** 本次打开弹层要停在的部位栏，由 App 保管（FAB 印谱与页内印谱两条路共用） */
  pickerFocusPart?: string | null;
  /** 小写显示名 -> 当前训练中出现次数（弹层「已添加」徽标） */
  addedCounts: Record<string, number>;
  /** 本次弹层会话累计添加数 */
  sessionAdded: number;
  onPickExercise: (ex: ExerciseDefinition, variantId: string | undefined, altFrom: LastHit | undefined, warm: boolean) => void;
  /** 拖动排序落定（位置条行号）：byRow＝按动作排的那条（workbench.moveRow），否则按卡排（workbench.moveCard） */
  onMoveCard: (from: number, to: number, byRow: boolean) => void;
  onCreateCustomExercise: (prefilled?: string, preset?: NewExercisePreset) => void;
  /** 弹层动作面板里的「部位与器材」（转发到 App 层的弹窗） */
  /** 换练法（第 8 条） */
  onSwitchVariant: (exerciseId: string, variantId: string | undefined, name?: string) => void;
  onDeleteLibraryExercise: (id: string) => void;
  /** 弹层关闭后需要滚动定位并高亮的动作卡 id */
  flashExerciseId: string | null;
  onFlashDone: () => void;
  /**
   * §12.4：经由 FAB 印谱手势选了「⋯」（其他，自己命名）的那次训练 id。
   * 命中时不再问「今天练哪里」，并把焦点交给标题输入框。
   */
  partPrechosenId?: string | null;
  /**
   * 排计划（给了就是计划模式，这时 editingWorkoutId 是计划工作台的 id）：放弃这次没保存的改动。
   * 计划模式下组都是打算做的：点组号只选中、加的组保持待做、卡头只写排了几组；日期用能选将来的日期框，馆那一格放「放弃」。
   */
  onDiscardPlan?: () => void;
  /** 进行中的训练「放弃这场」（记了组先确认） */
  onDiscardWorkout: () => void;
  /** 计划模式里排的是模板：不属于哪一天，日期那一格不给 */
  template?: boolean;
}

export const NewWorkoutTab: React.FC<NewWorkoutTabProps> = ({
  lang,
  unit,
  currentWorkout,
  setCurrentWorkout,
  editingWorkoutId,
  hasUnsavedChanges,
  saveStatus,
  exerciseNotes,
  getActiveMetrics,
  resolveName,
  onBack,
  onSave,
  onToggleUnit,
  onOpenTimePicker,
  onOpenExerciseTime,
  lastSessionFor,
  prPoolFor,
  hasHistoryFor,
  onToggleNote,
  onOpenMetricModal,
  metricSlot,
  onDeleteExerciseFromSession,
  onChangeDate,
  onChangeGym,
  planNew = false,
  pickerOpen,
  onPickerOpenChange,
  pickerFocusPart = null,
  pickerTargetLabel = null,
  addedCounts,
  sessionAdded,
  onPickExercise,
  onCreateCustomExercise,
  onSwitchVariant,
  onDeleteLibraryExercise,
  flashExerciseId,
  onFlashDone,
  onMoveCard,
  partPrechosenId = null,
  onDiscardPlan,
  onDiscardWorkout,
  template = false,
}) => {
  const planMode = !!onDiscardPlan;
  const isCn = lang === Language.CN;  const { signedLoadOf, liftKey, variantIdOf, variantTag, isDeletedName } = useExercisePrefs();
  // 训练中改过日期的场（补录）：和编辑旧训练一样，只看那一场之前的
  const backdated = !editingWorkoutId && isBackdated(currentWorkout);
  // 补加旧训练 / 补录：选动作列表只看那一场之前的（交替搭配、行上的「上次」和点行铺的底稿同一个范围，审查 C102）
  // 排计划不算：计划在将来，历史全都看
  const historyBefore = (editingWorkoutId && !planMode) || backdated ? currentWorkout.date : undefined;
  // 选动作列表「组合」栏：计划页「动作组合」那一份列表（comboItems）
  const comboList = useComboItems();
  const altCombos = useMemo(
    () => (pickerOpen ? altCombosFromItems(comboList, liftKey, isDeletedName) : undefined),
    [pickerOpen, comboList, liftKey],
  );
  const rounderFor = useLoadRounder();
  const cardUnit = useCardUnit();
  const flashTimerRef = useRef<number | null>(null);
  const titleInputRef = useRef<HTMLInputElement | null>(null);
  /**
   * 底部操作区有多高写进 --workbench-bottom：提示条按它往上让（UiOverlayContext），不压住 ± 键。
   * 高度会变（有没有操作条、换不换行、字号），离开训练页清掉
   */
  const bottomRef = useCallback((el: HTMLDivElement | null) => {
    const root = document.documentElement.style;
    if (!el) return;
    const ro = new ResizeObserver(() => root.setProperty('--workbench-bottom', `${el.offsetHeight}px`));
    ro.observe(el);
    return () => {
      ro.disconnect();
      root.removeProperty('--workbench-bottom');
    };
  }, []);

  /**
   * 已经选过部位的那次训练 id。
   *
   * 存 id 而不是布尔值：换一次训练（新 id）自然重新需要选，
   * 而本次训练中途把动作全删光时，不会把已经选过的界面又弹回来。
   */
  const [partChosenFor, setPartChosenFor] = useState<string | null>(null);

  /**
   * 整场备注（2026-10-27 批示）：给这一场留一句「为什么今天不一样」（没睡好、养伤降重），
   * 以后翻时间线看到数字掉了知道原因。只是一条文字，不参与任何计算。
   * 入口是刊头下的眉批（§6.2），点开原地变成多行输入，不弹层（§12.14）；点「完成」或失焦收回成一行。
   * 内容边打边存，「完成」只负责收起（安卓收键盘不会让输入框失焦，没有这个键就收不回去）。
   */
  const [noteOpen, setNoteOpen] = useState(false);
  useEffect(() => setNoteOpen(false), [currentWorkout.id]);
  /** 吸顶页头里的备注入口（审查 A8）：练到后半场不用滚回页顶找眉批 */
  const openNoteFromHeader = () => {
    window.scrollTo({ top: 0, behavior: 'smooth' });
    setNoteOpen(true);
  };

  /** 「和…组合」选目标的面板开着：给的是发起的那张单卡的动作 id */
  const [pairFor, setPairFor] = useState<string | null>(null);

  /**
   * 「做到哪了」（2026-10 指针，demo：docs/demos/set-pointer-alternating.html）：全场一个指针，
   * 指针以上算练过的，位置记在组上（workbench.pointerSeam），所以重开工作台、接回训练、删组之后它自己就落在对的地方；
   * 没点过任何组时在第一组上方。
   *
   * 选中：组号实心 = 我点过的那一组（审查 A5：没手动选中时任何组号都不实心，「实心」只有一种来历）。
   * 点哪一组的组号，哪一组就选中，指针落到它正下方，往回点也一样（2026-11-23 用户定：没有单独的「做完」）。
   * 删掉 / 拖书签之后清空选中。没选中时底栏操作条改的是指针下面那一组，小字写明第几组。
   */
  const exs = currentWorkout.exercises ?? [];
  const [pickedSetId, setPickedSetId] = useState<string | null>(() => (keptPick?.workoutId === currentWorkout.id ? keptPick.setId : null));
  useEffect(() => {
    keptPick = pickedSetId ? { workoutId: currentWorkout.id, setId: pickedSetId } : null;
  }, [pickedSetId, currentWorkout.id]);
  const seam = pointerSeam(exs);
  const pickedFound: RowRef | null =
    (pickedSetId && exs.flatMap(e => e.sets.filter(s => String(s.id) === pickedSetId).map(s => ({ exId: e.id, setId: String(s.id) }))).at(0)) || null;
  // 选中的组就是指针正上方那一组：撤销把指针挪走之后，留着的 pickedSetId 不再算选中（否则组号实心、指针却在别处）。
  // 编辑旧训练没有指针，点哪组选哪组
  const pickedRow = pickedFound && (editingWorkoutId || isJustDone(exs, pickedFound)) ? pickedFound : null;
  const selectedSetId = pickedRow ? pickedSetId : null;
  const cards = buildCards(exs);

  /**
   * 换动作自动跟过去（2026-10-26）：点组号把指针推进到另一张卡时，页面滚到那张卡顶；同一张卡内不滚。
   * 只由点组号触发（tapSetNum 里记下目标卡），删组 / 拖书签 / 撤销挪动指针都不滚 —— 那些时候手在别处。
   */
  const scrollToCardRef = useRef<string | null>(null);
  /** 动作组合里点完一组、下一组在别的动作那一段：跟到那一行（组的 id）。段是等这次渲染完才画进占位的，所以晚两帧再找 */
  const scrollToSetRef = useRef<string | null>(null);
  useEffect(() => {
    const setId = scrollToSetRef.current;
    scrollToSetRef.current = null;
    if (setId)
      requestAnimationFrame(() =>
        requestAnimationFrame(() => document.querySelector(`[data-set-id="${CSS.escape(setId)}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'center' })),
      );
    const key = scrollToCardRef.current;
    if (!key) return;
    scrollToCardRef.current = null;
    document.querySelector<HTMLElement>(`[data-card-key="${key}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [exs]);

  /**
   * 选中组操作条（SetActionStrip）固定在底栏上方，改的是选中那一组；没选中时是指针下面那一条待做组。
   * 软键盘起来时和添加动作弹层开着时收掉：前者让键盘上方只剩正在改的那行，后者弹层盖住了它。
   */
  const stripRef = pickedRow ?? nextPendingRow(exs);
  const selectedRow = stripRef
    ? exs.flatMap(e => (e.id === stripRef.exId ? e.sets.filter(s => String(s.id) === stripRef.setId).map(s => ({ ex: e, set: s })) : [])).at(0)
    : undefined;
  /**
   * 键盘在不在（审查 A9）：键盘本身不看输入框焦点 —— 用系统的收起键盘收掉键盘后，输入框还拿着焦点，操作条会一直不回来。
   * 看可见视口比见过的最高矮了多少：Capacitor adjustResize 下 innerHeight 跟着缩，和它比不出来。
   * 焦点只决定「这次变矮算不算键盘」：没人在打字时变矮是分屏 / 拉矮窗口，重新记（navigation-overlays#4，规则在 keyboardGuess）。
   * focusout 推迟一拍再判：焦点在两格之间切换的那一瞬 activeElement 是 body，马上判会当成键盘已收。
   */
  const [keyboardUp, setKeyboardUp] = useState(false);
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    let base = { tallest: vv.height, width: vv.width };
    const sync = () => {
      const r = nextKeyboardGuess(base, vv, isTypingTarget(document.activeElement));
      base = r.next;
      setKeyboardUp(r.up);
    };
    let timer: number | undefined;
    const onFocusOut = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(sync, 0);
    };
    vv.addEventListener('resize', sync);
    document.addEventListener('focusout', onFocusOut);
    return () => {
      vv.removeEventListener('resize', sync);
      document.removeEventListener('focusout', onFocusOut);
      window.clearTimeout(timer);
    };
  }, []);
  const stripRow = selectedRow && !keyboardUp && !pickerOpen ? selectedRow : null;

  const setExs = (fn: (list: Exercise[]) => Exercise[]) =>
    setCurrentWorkout(w => ({ ...w, exercises: normalizeGroups(fn(w.exercises ?? [])) }));

  // 渲染卡时就调它：身份只跟 signedLoadOf 变（卡包了 memo，见下面 cardFn）
  const isSigned = useCallback((ex: Exercise) => usesSignedLoad(ex, signedLoadOf(ex)), [signedLoadOf]);

  // 卡带不带正负变了（改器材 / 阻力、换做法）：没动过的底稿跟着改，按这台现在的格子重铺（计划编辑页不取整）
  useEffect(() => {
    const list = currentWorkout.exercises ?? [];
    const next = list.map(e => {
      const sets = reghostForSign(e.sets ?? [], isSigned(e));
      if (sets === e.sets || !sets.length) return e;
      const card = { ...e, sets };
      return planMode ? card : { ...card, sets: reRoundPending(sets, card, rounderFor(card, currentWorkout.gym), null) };
    });
    if (next.some((e, i) => e !== list[i])) setCurrentWorkout(w => (w.exercises === list ? { ...w, exercises: next } : w));
  }, [currentWorkout.exercises, isSigned]);

  /**
   * 两种卡都包了 memo（审查 F4：录一组 / 拖一档原来整页每张卡都重渲染）。传给卡的回调每次渲染都是新闭包，memo 就白包了：
   * cardFn 按名字给一个身份不变的转发，调用时转给这一次渲染的闭包。在渲染里就写进去 —— 子组件的 effect 先于这里的 effect 跑，
   * 放进 effect 会让卡在 effect 里调到上一次的闭包。只用于事件 / effect 里才调的回调；渲染时就调的（isSigned、lastSessionFor、
   * prPoolFor）传本身，否则它们变了卡不跟着重画。传 undefined 回 undefined：卡上靠有没有来决定出不出那个菜单项。
   */
  const fnBoxes = useRef(new Map<string, { f: ((...a: any[]) => unknown) | undefined; stable: (...a: any[]) => unknown }>());
  function cardFn<F extends (...a: any[]) => any>(name: string, f: F): F;
  function cardFn<F extends (...a: any[]) => any>(name: string, f: F | undefined): F | undefined;
  function cardFn<F extends (...a: any[]) => any>(name: string, f: F | undefined): F | undefined {
    let box = fnBoxes.current.get(name);
    if (!box) {
      const b: { f: F | undefined; stable: (...a: any[]) => unknown } = { f, stable: (...a) => b.f!(...a) };
      box = b;
      fnBoxes.current.set(name, box);
    }
    box.f = f;
    return f ? (box.stable as F) : undefined;
  }
  /**
   * 动作库或卡片做法弹窗里删掉一个做法（审查 gap-2#4）：工作台上记着这个做法的卡当场回到标准
   * （和卡片自己弹窗里点「标准」一样：标签、画法、取整、「这一台」四处一致）。
   * 只看卡上写明的 variantId：靠并入别名认出的卡不用管 —— 删并入做法会先拆回，那些卡自己就回到了原来的动作。
   */
  const onVariantRemoved = (exerciseName: string, variantId: string) => {
    const target = resolveName(exerciseName);
    for (const ex of currentWorkout.exercises ?? []) {
      if (ex.variantId === variantId && resolveName(ex.name) === target) onSwitchVariant(ex.id, undefined);
    }
  };
  /** 每次渲染新建、内容常常没变的对象 / 数组（拖动柄）：和上一次一样就还给上一次那个 */
  const keptVals = useRef(new Map<string, unknown>());
  const keep = <T,>(name: string, v: T, same: (a: T, b: T) => boolean): T => {
    const prev = keptVals.current.get(name) as T | undefined;
    if (prev !== undefined && same(prev, v)) return prev;
    keptVals.current.set(name, v);
    return v;
  };

  /**
   * 点组号：一下＝选中这一组，指针落到它正下方（语义全在 workbench.tapSetNum）。已选中的组再点什么都不变。
   * 编辑旧训练另走 tapSetNumEditing：只动被点的那一组（练完的训练没有指针可挪）。
   */
  const tapSetNum = (r: RowRef) => {
    if (r.setId === selectedSetId) return;
    // 排计划：点组号只选中这一组（给底部操作条），不记做完
    if (planMode) {
      haptic(H.tap);
      setPickedSetId(r.setId);
      return;
    }
    const res = editingWorkoutId ? tapSetNumEditing(exs, r) : tapSetNumPure(exs, r);
    if (res.outcome === 'noop') return;
    haptic(H.tap);
    setPickedSetId(r.setId);
    if (res.outcome === 'select') return;
    const nextSeam = pointerSeam(res.exs);
    const gid = res.exs.find(e => e.id === r.exId)?.altGroup;
    const upNext = gid ? nextPendingRow(res.exs) : null;
    if (upNext && upNext.exId !== r.exId && res.exs.find(e => e.id === upNext.exId)?.altGroup === gid) scrollToSetRef.current = upNext.setId;
    else if (nextSeam && nextSeam.exId !== seam?.exId) scrollToCardRef.current = nextSeam.exId;
    setCurrentWorkout(w => ({ ...w, exercises: normalizeGroups(stampDoneUnit(exs, res.exs)) }));
  };

  /**
   * 「杠铃片」：这一下落到指针上面的组，记下当时挂的是哪种片 —— 这个馆的片子单位（审查 A8：原来记显示单位，
   * 顶栏 lb 的 kg 馆会被记成磅片）。纯数字的动作没有片子：已经记过的照留，没记过的按这张卡的单位。
   * 之后切单位，做完的组不动，行下标「做完时挂的是磅片」靠它；下一次抄底稿时「上次 x」的单位也靠它。
   */
  const stampDoneUnit = (prev: typeof exs, next: typeof exs) => {
    const was = new Map<string, boolean>();
    for (const e of prev) for (const st of e.sets) was.set(`${e.id}|${st.id}`, !!st.ghost);
    return next.map(e => {
      let changed = false;
      const gu = rounderFor(e, currentWorkout.gym)?.unit;
      const sets = e.sets.map(st => {
        if (st.ghost || !was.get(`${e.id}|${st.id}`) || !(Number(st.weight) > 0 || st.subSets?.length)) return st;
        changed = true;
        const u = gu ?? st.plateUnit ?? cardUnit(e, currentWorkout.gym);
        return { ...st, plateUnit: u, ...(st.subSets?.length ? { subSets: st.subSets.map(sub => ({ ...sub, plateUnit: gu ?? sub.plateUnit ?? u })) } : {}) };
      });
      return changed ? { ...e, sets } : e;
    });
  };

  const movePointer = (exId: string, gap: number) => {
    // 书签拎起来又放回原处：不算拖动
    if (seam?.exId === exId && seam.gap === gap) return;
    const after = movePointerTo(exs, exId, gap, true);
    // 拖指针扫过的组同样记下当时挂的片
    setCurrentWorkout(w => ({ ...w, exercises: stampDoneUnit(w.exercises ?? [], after) }));
    setPickedSetId(null);
    // 落定后不弹底部提示（2026-11-18 用户定）：10-29 加它是因为「拖到底了」其实没动；
    // 那个根因已由拖动时自动滚页（RestBookmark）修掉，落点在拖动中的书签上写着，改错了走顶栏撤销
  };

  /** 更新一组（按 id，动作组合和单卡共用）：同一组的递减档保持差值；带不带后面的组看首选项里各记录项的开关（workbench.applySetUpdate） */
  const updateSet = (r: RowRef, updates: Partial<SetLog>) =>
    setCurrentWorkout(w => ({
      ...w,
      // 被母组带着平移的递减档按这一场的馆就近取整（docs/design-plates.md §3）；纯数字动作照旧纯平移
      exercises: applySetUpdate(w.exercises ?? [], r, updates, e => rounderFor(e, w.gym)?.snapKg ?? null, new Set(appPrefsNow().followMetrics)),
    }));

  /**
   * 添加组：克隆这个动作最后一组的值，新行从待做开始；有数就入册（workbench.willRecord），全零的不入册。
   */
  const addSetTo = (exId: string) =>
    setCurrentWorkout(w => ({
      ...w,
      exercises: (w.exercises ?? []).map(e => {
        if (e.id !== exId) return e;
        const lastSet = e.sets.length > 0 ? e.sets[e.sets.length - 1] : null;
        // 克隆上一行的值，新行落在指针下面。
        // touched / 跳过 / 先后号不跟着抄。
        // 递减档照抄（2026-10-15 用户定：和普通组一样继承；不做那档就删掉），换新 id、去掉改过标记。
        const newId = `${Date.now()}`;
        // 编辑旧训练时加的组是补记做过的（审查 B3）：直接按做完，不用再点一下组号；新训练、排计划照旧从待做开始
        const asDone = !!editingWorkoutId && !planMode;
        const newSet: SetLog = lastSet
          ? (() => {
              // 只抄值、只抄开着的记录项（setValues.copyValues）：关掉的次数 / 重量不再藏在新组里入册（上架审查 gap-2#2）；
              // draftAuto / checkWeight / prefillRef 不抄（上一次并没有这一组，不能也标「上次」）：抄出来的是「照着上一行」。
              // 片子单位按这个馆的片子（这一组还没做，挂的就是今天的片）
              const { subSets } = lastSet;
              const base = copyValues(lastSet, getActiveMetrics(e.name));
              const pu: SetLog['plateUnit'] = cardUnit(e, w.gym);
              return {
                ...base,
                id: newId,
                ghost: !asDone,
                added: true,
                ...(Number(base.weight) > 0 ? { plateUnit: pu } : {}),
                ...(subSets?.length
                  ? {
                      subSets: subSets.map(({ touched: _st, draftAuto: _sda, checkWeight: _scw, prefillRef: _spr, movedKg: _smk, ...sub }, k) => ({
                        ...sub,
                        id: `${newId}_sub${k}`,
                        ...(Number(sub.weight) > 0 ? { plateUnit: pu } : {}),
                      })),
                    }
                  : {}),
              };
            })()
          : { id: newId, weight: 0, reps: 0, ghost: !asDone, added: true };
        return { ...e, sets: [...e.sets, newSet] };
      }),
    }));

  /**
   * 删组：单击即删，不给撤销（2026-10-18 用户定：删了加回来就行，撤销条一次都没点过，
   * 原先的「删组 / 删动作后可撤销」开关一起去掉）
   */
  const removeSet = (r: RowRef) => {
    const ex = exs.find(e => e.id === r.exId);
    const idx = ex?.sets.findIndex(s => String(s.id) === r.setId) ?? -1;
    if (!ex || idx < 0) return;
    setCurrentWorkout(w => ({
      ...w,
      exercises: (w.exercises ?? []).map(e =>
        e.id === r.exId ? { ...e, sets: e.sets.filter(st => String(st.id) !== r.setId).map(st => (st.ghost ? { ...st, added: true } : st)) } : e,
      ),
    }));
    if (pickedSetId === r.setId) setPickedSetId(null);
  };

  /** 删一档递减 / 递增：同删组，单击即删、不给撤销 */
  const removeSubSet = (r: RowRef, subIdx: number) => {
    const set = findSet(exs, r);
    const removed = (set?.subSets ?? [])[subIdx];
    if (!removed) return;
    const patchSubs = (fn: (subs: SubSetLog[]) => SubSetLog[]) => {
      setCurrentWorkout(w => ({
        ...w,
        exercises: (w.exercises ?? []).map(e =>
          e.id !== r.exId
            ? e
            : { ...e, sets: e.sets.map(st => (String(st.id) === r.setId ? { ...st, subSets: fn(st.subSets ?? []) } : st)) },
        ),
      }));
    };
    patchSubs(subs => subs.filter(sb => sb.id !== removed.id));
  };

  const exerciseCount = exs.length;
  // 分子是指针进度（点过的组），不是入册数：有数的组结束时都入册（willRecord），抄来的底稿几乎都有数，
  // 按入册口径数开场就是满的。口径跟刊头的 realSetCount 一致，入册数看刊末页。
  const setCount = doneCount(exs);
  // 分母同刊头的 plannedCount：台上全部的组。做完数和台上的组数不一样时人才看得见「还有组没点完」
  const plannedCount = exs.reduce((s, ex) => s + (ex.sets?.length || 0), 0);
  /**
   * 是否先问「今天练哪里」。四个条件缺一不可：
   *  - 还没有动作：一旦开始记就不该再打断
   *  - 不是在编辑旧训练：那是在改历史，问部位没有意义（排计划照样问，动作组合不问——部位名当组合名会撞车）
   *  - 标题为空：从计划开始的训练已经带着名字（useWorkoutMutations.ts:381）
   *  - 本次训练还没选过：含选了「其他」的情况（那时标题仍为空）
   */
  const needsBodyPart =
    exerciseCount === 0 &&
    (!editingWorkoutId || (planMode && !template)) &&
    !currentWorkout.title &&
    partChosenFor !== currentWorkout.id &&
    partPrechosenId !== currentWorkout.id;

  /**
   * FAB 印谱选了「⋯」（其他）进来：部位已在手势里选过，这里只剩把名字写出来。
   * 延后一拍聚焦（同 onPickOther 的理由：等重排结束，否则移动端键盘弹不出来）。
   */
  const focusedForRef = useRef<string | null>(null);
  useEffect(() => {
    if (
      partPrechosenId === currentWorkout.id &&
      !currentWorkout.title &&
      exerciseCount === 0 &&
      focusedForRef.current !== currentWorkout.id
    ) {
      focusedForRef.current = currentWorkout.id;
      window.setTimeout(() => titleInputRef.current?.focus(), 0);
    }
  }, [partPrechosenId, currentWorkout.id, currentWorkout.title, exerciseCount]);

  /** §12.7 长按拖动排序。两条位置条都在热身卡之后多一行分区线，拖到线上面就进热身区（没有热身卡时线在最上面） */
  const warmN = warmCardCount(exs);
  const slotOf = (ci: number) => (ci < warmN ? ci : ci + 1);
  /** 落定后等重排渲染完，把挪过的那张卷进视口（不然拖到最后一格，人还停在原来那屏） */
  const revealCard = (key: string) =>
    requestAnimationFrame(() =>
      requestAnimationFrame(() => document.querySelector(`[data-card-key="${key}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })),
    );
  // 按卡排：长按动作组合的刊头，整个组合一起挪
  const reorder = useCardReorder({
    count: cards.length + 1,
    onReorder: (from, to) => {
      const card = cards[from < warmN ? from : from - 1];
      onMoveCard(from, to, false);
      if (card) revealCard(card.key);
    },
  });
  // 按动作排：长按动作卡的刊头（组合里的也是）。组合展开成组头 + 成员 + 组尾，动作能拖进、拖出、在组合里换位
  const exRows = reorderRows(exs);
  const rowOf = (exId: string) => exRows.findIndex(r => r.kind === 'ex' && r.exId === exId);
  const rowReorder = useCardReorder({
    count: exRows.length,
    onReorder: (from, to) => {
      const row = exRows[from];
      if (row.kind !== 'ex') return;
      const after = moveRow(exs, from, to, lineDone).find(e => e.id === row.exId);
      onMoveCard(from, to, true);
      if (after) revealCard(after.altGroup ? `g:${after.altGroup}` : after.id);
    },
  });

  /**
   * 按组排：长按组行的把手「≡」拖动改先后。进行中的训练拖的是没练的组，编辑练完的训练全是练过的组、拖的就是它们（lineDone）。
   * 拖的范围是按下去的那张卡：动作组合是整条线上的先后（workbench.moveLineRow），单个动作是这张卡里几组的先后（moveSetRow）。
   * 排计划时组合不存做的先后（canArrange），成员各按单卡拖。位置条只列这个范围里能拖的各组（dragScope，按下时记）。
   * 手势挂在动作卡外层（setDrag）：组行画在卡里或卡后面各段的占位里，事件都沿 React 树冒到这张卡。
   */
  const canArrange = !planMode;
  // 计划模式的 editingWorkoutId 是计划工作台的 id，那里的组都是待做
  const lineDone = !planMode && !!editingWorkoutId;
  /** 组合成员的字母和颜色：按它在组合里排第几个。编辑一个动作组合时整台非热身的卡就是成员（不带 altGroup） */
  const markOf = (ex: Exercise) => {
    const peers = ex.altGroup ? exs.filter(e => e.altGroup === ex.altGroup) : template && !ex.warm ? exs.filter(e => !e.warm) : null;
    return peers ? memberMark(peers.indexOf(ex)) : undefined;
  };
  const scopeOf = (ex: Exercise) => (ex.altGroup && canArrange ? `g:${ex.altGroup}` : ex.id);
  const [dragScope, setDragScope] = useState<string | null>(null);
  const scopeRows = (scope: string | null): RowRef[] => {
    const ex = exs.find(e => e.id === scope);
    const rows = ex ? ex.sets.map(s => ({ exId: ex.id, setId: String(s.id) })) : flatRows(exs).filter(r => r.cardKey === scope);
    return rows.filter(r => !findSet(exs, r)?.ghost === lineDone);
  };
  const lineRows = scopeRows(dragScope);
  const setReorder = useCardReorder({
    count: lineRows.length,
    onReorder: (from, to) => {
      if (!dragScope) return;
      setExs(list => (dragScope.startsWith('g:') ? moveLineRow(list, dragScope.slice(2), from, to, lineDone) : moveSetRow(list, dragScope, from, to, lineDone)));
    },
  });
  const pressingLine = setReorder.pressingIdx === null ? undefined : lineRows[setReorder.pressingIdx];
  // 这一页收起了没有（utils/cardFold）：整页一个状态，进来时跟本机上次选的
  const [folded, setFolded] = useState(cardFoldDefault);
  /**
   * 收起 / 展开，anchor 那一块留在屏幕上原来的位置：它上面每张卡的大图一收一放有几百像素，不补的话内容从手指底下窜走，接着就点错组。
   * 页面到底时会被夹住补不满（最后一张卡附近）。
   */
  const foldAt = (on: boolean, anchor: Element | null) => {
    const top = anchor?.getBoundingClientRect().top;
    flushSync(() => {
      rememberCardFold(on);
      setFolded(on);
    });
    if (anchor && top !== undefined) window.scrollBy({ top: anchor.getBoundingClientRect().top - top, behavior: 'instant' });
  };
  useFoldPinch(keyboardUp || pickerOpen || !!(reorder.strip || rowReorder.strip || setReorder.strip), (dir, mid) => {
    const on = dir === 'in';
    if (folded === on) return;
    // 锚在两指中点下的那一块：单独的卡、组合里的成员卡、组合里的续段占位
    const gapTo = (el: Element) => {
      const r = el.getBoundingClientRect();
      return mid.y < r.top ? r.top - mid.y : mid.y > r.bottom ? mid.y - r.bottom : 0;
    };
    const parts = [...document.querySelectorAll('[data-fold-area] [data-card-key]:not([data-combo]), [data-fold-area] .combo-body > :not([data-card-key])')];
    foldAt(on, parts.reduce<Element | null>((best, el) => (!best || gapTo(el) < gapTo(best) ? el : best), null));
    haptic(H.pick);
  });
  // 新手指引（规则 10）：一屏只出一条，排在要说的那张卡上面（不盖组行）；馆的那条排在卡列表最上面
  const { unseen: tipUnseen } = useTips();
  const liveRun = !planMode && !editingWorkoutId;
  const draggable = (e: Exercise) => e.sets.filter(st => !!st.ghost !== lineDone).length >= 2;
  const tipCard = {
    setNumber: liveRun ? exs.find(e => e.sets.some(st => st.ghost))?.id : undefined,
    dragSet: !planMode ? exs.find(draggable)?.id : undefined,
  };
  const tipId: TipId | undefined =
    liveRun && currentWorkout.gym && tipUnseen('gymIntro') ? 'gymIntro'
    : tipCard.setNumber && tipUnseen('setNumber') ? 'setNumber'
    : tipCard.dragSet && tipUnseen('dragSet') ? 'dragSet'
    : exs.length > 0 && tipUnseen('cardFold') ? 'cardFold'
    : undefined;
  const tipExId = tipId === 'setNumber' || tipId === 'dragSet' ? tipCard[tipId] : undefined;
  const setDragRest = setReorder.handleProps(0);
  const setDragFor = (ex: Exercise) => ({
    onPointerDown: (e: React.PointerEvent) => {
      const setId = (e.target as HTMLElement).closest('[data-row-drag]')?.closest<HTMLElement>('[data-set-id]')?.dataset.setId;
      if (!setId) return;
      const scope = scopeOf(ex);
      const rows = scopeRows(scope);
      const i = rows.findIndex(r => r.setId === setId);
      // 范围里只有一组没有先后可换：不起长按（不画进度线、不浮「拖动」）
      if (i < 0 || rows.length < 2) return;
      setDragScope(scope);
      setReorder.handleProps(i).onPointerDown(e);
    },
    // 挪、松手、取消不认行号
    onPointerMove: setDragRest.onPointerMove,
    onPointerUp: setDragRest.onPointerUp,
    onPointerCancel: setDragRest.onPointerCancel,
    onContextMenu: (e: React.SyntheticEvent) => {
      if ((e.target as HTMLElement).closest('[data-row-drag]')) e.preventDefault();
    },
  });
  /**
   * 组合里一个动作第一段之后的各段画在哪：按线上的先后摆好的占位（键＝动作 id#第几段），动作卡自己把那几组画进去（ExerciseCard.segs）。
   * ref 回调按键留着同一个：每次渲染换一个的话 React 会先喂 null 再喂元素，占位表跟着抖。
   */
  const [slots, setSlots] = useState<Record<string, HTMLElement>>({});
  const slotRefs = useRef(new Map<string, (el: HTMLElement | null) => void>());
  const slotRef = (key: string) => {
    let f = slotRefs.current.get(key);
    if (!f) {
      f = el =>
        setSlots(m => {
          if (el ? m[key] === el : !(key in m)) return m;
          const { [key]: _old, ...rest } = m;
          return el ? { ...rest, [key]: el } : rest;
        });
      slotRefs.current.set(key, f);
    }
    return f;
  };

  /**
   * 一次加完几个动作（审查 G7）：弹层打开时记下已有的动作，关掉时落在这批里排在最前、还在的那张卡 ——
   * 开场一次点 5 个，要做的是第 1 张，不是最后点的那张。中途补加一个时和原来一样。换一场就作废。
   */
  const pickSnapRef = useRef<Set<string> | null>(null);
  // 先作废再记：开场长按 FAB 时换场和开弹层落在同一次提交里
  useEffect(() => {
    pickSnapRef.current = null;
  }, [currentWorkout.id]);
  useEffect(() => {
    if (pickerOpen) pickSnapRef.current = new Set(exs.map(e => e.id));
  }, [pickerOpen]);

  // 弹层关闭后：滚到这次添加的动作卡并高亮
  useEffect(() => {
    if (!flashExerciseId) return;
    const snap = pickSnapRef.current;
    pickSnapRef.current = null;
    const target = (snap && !snap.has(flashExerciseId) && exs.find(e => !snap.has(e.id))?.id) || flashExerciseId;
    const el = document.querySelector<HTMLElement>(`[data-card-key="${target}"]`);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      // §5.5：anim-ring（1.6s 的 box-shadow 光晕）已废弃——那是 Material 的辐射语汇，
      // 纸上没有辐射源，而且逐帧重绘 96 帧。改成一次墨色过冲。
      el.classList.remove('anim-ink-mark');
      void el.offsetWidth;
      el.classList.add('anim-ink-mark');
      flashTimerRef.current = window.setTimeout(() => {
        el.classList.remove('anim-ink-mark');
        onFlashDone();
      }, 600);
    } else {
      onFlashDone();
    }
    return () => {
      if (flashTimerRef.current !== null) window.clearTimeout(flashTimerRef.current);
    };
  }, [flashExerciseId, onFlashDone]);

  // 顶栏的键：等高的实心方块，填满自己那一格
  const headChip =
    'h-11 w-full inline-flex items-center justify-center rounded-card bg-card/60 border border-divider text-secondary hover:text-primary active:scale-press-sm transition-ui';
  // 今天只给日历图标；编辑旧训练或补录到别的日子写日期文字，那时第一列按文字撑宽（只有这时两行左列不齐）
  const dateIsIcon = !editingWorkoutId && isToday(new Date(currentWorkout.date));
  const dateText = isCn
    ? new Date(currentWorkout.date).toLocaleDateString('zh-CN', { month: 'numeric', day: 'numeric', weekday: 'short' })
    : monthDay(new Date(currentWorkout.date), false);
  // 四列：返回 / 日期 · 标题 / 馆 · 备注 / 单位 · 结束 / 撤销重做；第四列 = 两个 44px 键加一道间距
  const headCols = `${dateIsIcon ? 'grid-cols-[44px_minmax(0,1fr)_52px_98px]' : 'grid-cols-[auto_minmax(0,1fr)_52px_98px]'} sm:grid-cols-[auto_minmax(0,1fr)_64px_130px]`;

  // 结束键一行字、宽度固定在第四列。手机宽度下不带图标
  const finishText =
    saveStatus === 'saving' ? (editingWorkoutId ? (isCn ? '保存中' : 'Saving') : isCn ? '结束中' : 'Ending')
    : saveStatus === 'saved' ? (isCn ? '已结束' : 'Ended')
    : saveStatus === 'error' ? (isCn ? '失败' : 'Failed')
    : planMode ? (template ? (isCn ? '保存组合' : 'Save') : isCn ? '保存计划' : 'Save plan')
    : editingWorkoutId ? (isCn ? '保存修改' : 'Save') : isCn ? '结束训练' : 'End workout';

  return (
    // ⚠️ anim-tab-enter 动的是 transform，而带 transform 的元素会成为
    // position: fixed 子元素的包含块 —— 底部常驻栏与添加动作弹层的 inset-0
    // 会改为对着这个盒子解析，被顶出视口。所以它们必须留在这个包装层之外。
    // 底部面板（ComboFrame 的 Panel，含这里的「和…组合」）渲染在包装层里，所以它自己 portal 到 body。
    <>
      <div className="anim-tab-enter">
        {/* 本页唯一顶栏（AppHeader 在训练页隐藏），pt-14 为状态栏留白 */}
      <div data-workbench-top className="sticky top-0 -mx-4 md:-mx-8 px-4 md:px-8 pt-14 pb-3 md:pt-[calc(env(safe-area-inset-top)+0.75rem)] bg-base z-sticky border-b border-divider mb-4 space-y-2.5">
        {/* 两行对齐成四列（2026-11-26 用户定）：返回 / 日期 · 标题 / 馆 · 备注 / 单位 · 结束 / 撤销重做。
            列宽两行共用（headCols），每条竖线上下对齐，标题和馆名一样宽；键一律 44px 高、间距 10px。
            原来日期、馆、单位挤在标题上方一条 10px 的小字行里，靠往外伸的隐形热区才点得到，还互相抢。 */}
        <div className={`grid ${headCols} items-center gap-2.5`}>
          <button
            type="button"
            onClick={onBack}
            className={`${headChip} min-w-11 text-primary`}
            aria-label={isCn ? '返回' : 'Back'}
          >
            <ArrowLeft size={18} />
          </button>
          {/* 改标题时这一格连备注那一格一起占（备注键先让开）：不然多一颗「保存」，输入框只剩三四个字宽 */}
          <NameEdit isCn={isCn} className="focus-within:col-span-2 [&:focus-within+button]:hidden">
            <input
              ref={titleInputRef}
              className="flex-1 min-w-0 h-11 bg-transparent text-base font-bold text-primary outline-none placeholder:text-tertiary"
              value={currentWorkout.title}
              maxLength={template ? NAME_MAX : undefined}
              onChange={e =>
                setCurrentWorkout({ ...currentWorkout, title: e.target.value })
              }
              placeholder={planMode ? (isCn ? '如：上肢日' : 'e.g. Upper body day') : translations.trainingTitlePlaceholder[lang]}
              enterKeyHint="done"
              data-testid="workout-title-input"
            />
          </NameEdit>
          <button
            type="button"
            onClick={openNoteFromHeader}
            className={headChip}
            aria-label={isCn ? '整场备注' : 'Workout note'}
            data-testid="workout-notes-jump"
          >
            <span className="relative inline-flex">
              <StickyNote size={18} strokeWidth={1.75} />
              {/* 有备注时带一个点 */}
              {currentWorkout.notes && <span className="absolute -top-0.5 -right-1 w-2 h-2 rounded-full bg-accent" />}
            </span>
          </button>
          <button
            type="button"
            // 点一下就结束，不问、不用再点一次（2026-11-29 用户定）：结束后 10 分钟内能从时间线「继续这场」。
            // 只有一种情况先问：有没起名、也没存过的动作组合（UnsavedCombosPanel，2026-12-08）
            onClick={onSave}
            // 编辑旧训练只看改没改：动作删光也能点，点了说去哪删整场（上架审查 C90）
            disabled={saveStatus === 'saving' || (editingWorkoutId ? !hasUnsavedChanges : !currentWorkout.exercises?.length)}
            data-testid="finish-button"
            aria-label={finishText}
            className={`h-11 px-2 rounded-card font-bold text-small whitespace-nowrap flex items-center justify-center gap-2 transition-ui active:scale-press-sm ${
              saveStatus === 'saving'
                ? 'bg-tertiary/30 text-tertiary cursor-not-allowed'
                : saveStatus === 'saved'
                  ? 'bg-success text-on-semantic'
                  : saveStatus === 'error'
                    ? 'bg-danger text-on-semantic'
                    : (editingWorkoutId ? !hasUnsavedChanges : !currentWorkout.exercises?.length)
                      ? 'bg-card/40 text-tertiary cursor-not-allowed'
                      : editingWorkoutId
                        ? 'bg-accent text-on-accent hover:opacity-90'
                        // 训练中的「结束训练」用次要样式：这一屏的主操作是底部「添加动作」，
                        // 两个实心按钮一上一下抢眼，结束反而比继续练更显眼（2026-10-22 界面审查）
                        : 'bg-btn text-primary border border-divider [&>svg]:text-accent'
            }`}
          >
            {saveStatus === 'saving' ? (
              <div className="max-sm:hidden w-4 h-4 border-2 border-current/30 border-t-current rounded-full animate-spin" />
            ) : saveStatus === 'error' ? (
              <X size={16} strokeWidth={3} className="max-sm:hidden" />
            ) : editingWorkoutId && saveStatus === 'idle' ? (
              <Check size={16} strokeWidth={3} className="max-sm:hidden" />
            ) : (
              <Flag size={16} strokeWidth={3} className="max-sm:hidden" />
            )}
            {finishText}
          </button>
        </div>

        <div className={`grid ${headCols} items-center gap-2.5 text-small text-secondary`}>
          {/* 训练中也能改：忘了记、回头补录就把这场挪到那天（补录不新开首页入口，D2）。今天只给图标 */}
          {template ? (
            <span className="px-1 whitespace-nowrap text-tertiary">{isCn ? '不排日期' : 'No date'}</span>
          ) : planMode ? (
            // 排计划：原生日期框盖在这一格上，能选将来的日子（DateTimePicker 只回答「什么时候练的」，将来的点不了）
            <label className={`${headChip} relative whitespace-nowrap px-3`}>
              {dateText}
              <input
                type="date"
                className="absolute inset-0 h-full w-full opacity-0"
                value={localYmd(new Date(currentWorkout.date))}
                onChange={e => {
                  const ymd = e.target.value;
                  if (ymd) setCurrentWorkout(w => ({ ...w, date: planDateIso(ymd) }));
                }}
                aria-label={isCn ? '计划日期' : 'Plan date'}
                data-testid="schedule-date-input"
              />
            </label>
          ) : currentWorkout.id ? (
            <button
              type="button"
              onClick={onChangeDate}
              className={`${headChip} whitespace-nowrap ${dateIsIcon ? '' : 'px-3'}`}
              title={isCn ? '修改训练日期' : 'Change workout date'}
              aria-label={isCn ? '修改训练日期' : 'Change workout date'}
              data-testid="workout-date-button"
            >
              {dateIsIcon ? <CalendarDays size={18} strokeWidth={1.75} /> : dateText}
            </button>
          ) : <span />}
          {/* §12.11 场地：占第二列，馆名太长就截断 */}
          {onChangeGym ? (
            <button
              type="button"
              onClick={onChangeGym}
              className={`${headChip} min-w-0 !justify-start gap-1.5 px-3`}
              title={translations.gymPickTitle[lang] as string}
              aria-label={translations.gymPickTitle[lang] as string}
              data-testid="gym-button"
            >
              <MapPin size={16} strokeWidth={1.75} className="flex-shrink-0 text-tertiary" />
              <span className="truncate">{currentWorkout.gym || (isCn ? '选馆' : 'Gym')}</span>
            </button>
          ) : <span />}
          <button
            type="button"
            onClick={onToggleUnit}
            className={`${headChip} font-bold`}
            title={isCn ? '切换 kg / 磅显示' : 'Toggle kg / lb'}
            aria-label={isCn ? '切换重量单位' : 'Toggle weight unit'}
            data-testid="unit-toggle"
          >
            {unitText(unit)}
          </button>
          {/* 撤销 / 重做是两页共用的组件，这里只把两个键撑成和别的键一样的方块，合起来正好是结束键那一列 */}
          <div className="[&>div]:grid [&>div]:grid-cols-2 [&>div]:gap-2.5 [&_button]:w-full [&_button]:rounded-card [&_button]:bg-card/60 [&_button]:border [&_button]:border-divider">
            <UndoRedoButtons isCn={isCn} />
          </div>
        </div>

        {/* 编辑旧训练写明「编辑训练」（保存语义和训练中不一样）、改过了亮「已修改」；本机存不进时的警示也在这。都没有时整行不占位 */}
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-label [&>*]:whitespace-nowrap empty:hidden">
          {editingWorkoutId && (
            <span className="font-bold text-tertiary" data-testid={planMode ? 'plan-editor' : undefined}>
              {planMode ? (template ? (isCn ? '动作组合' : 'Combo') : isCn ? '训练计划' : 'Workout plan') : isCn ? '编辑训练' : 'Edit workout'}
            </span>
          )}
          {/* 只在草稿和原样真不一样时亮；新训练每一下都已自动保存，不挂这个 */}
          {editingWorkoutId && hasUnsavedChanges && (
            <span className="inline-flex items-center gap-1 text-warning" data-testid="edit-dirty">
              <span className="w-1.5 h-1.5 rounded-full bg-warning" />
              {isCn ? '已修改' : 'Edited'}
            </span>
          )}
          {/* 存不进本机时常驻（上架审查 C13）：训练页没有顶栏，这里是唯一看得到的地方 */}
          <LocalDataAlert isCn={isCn} />
        </div>
      </div>

      {/* 整场备注眉批：有备注时露首行（二级字），没有时淡墨「添加备注」；点开原地编辑 */}
      <div className={`px-1 ${noteOpen ? '-mt-1 mb-5' : '-mt-3 mb-2'}`}>
        {noteOpen ? (
          <>
            <textarea
              className="ui-input w-full min-h-[64px] resize-none text-small"
              value={currentWorkout.notes ?? ''}
              onChange={e => setCurrentWorkout({ ...currentWorkout, notes: e.target.value })}
              onBlur={() => setNoteOpen(false)}
              placeholder={isCn ? '如：没睡好、养伤降重、换了器械' : 'e.g. slept badly, deload, different machine'}
              autoFocus
              data-testid="workout-notes-input"
            />
            <div className="mt-2 flex items-center justify-end gap-4">
              {!!currentWorkout.notes && (
                <button
                  type="button"
                  onMouseDown={e => e.preventDefault()}
                  onClick={() => {
                    setCurrentWorkout({ ...currentWorkout, notes: '' });
                    setNoteOpen(false);
                  }}
                  className="tap-44 text-label font-semibold text-secondary"
                  data-testid="workout-notes-remove"
                >
                  {isCn ? '删除备注' : 'Delete note'}
                </button>
              )}
              <button
                type="button"
                // 按下时不让输入框失焦：失焦会先把这个键卸掉，这一下点击会落到顶上来的内容上
                onMouseDown={e => e.preventDefault()}
                onClick={() => setNoteOpen(false)}
                className="min-h-[44px] min-w-[96px] px-4 rounded-card bg-accent text-on-accent font-bold text-small active:scale-press-sm transition-ui"
                data-testid="workout-notes-done"
              >
                {isCn ? '完成' : 'Done'}
              </button>
            </div>
          </>
        ) : (
          <button
            type="button"
            onClick={() => setNoteOpen(true)}
            className={`flex w-full min-h-[44px] items-center text-left text-label ${currentWorkout.notes ? 'text-secondary' : 'text-tertiary'}`}
            aria-label={isCn ? '整场备注' : 'Workout note'}
            data-testid="workout-notes"
          >
            <span className="marginalia truncate">
              {currentWorkout.notes ? currentWorkout.notes.split('\n')[0] : isCn ? '添加备注' : 'Add note'}
            </span>
          </button>
        )}
      </div>

      {/* 拖动排序时浮出的位置条；做法标在名字左边，同一个动作的两张卡才分得开 */}
      {(() => {
        if (!reorder.strip && !rowReorder.strip && !setReorder.strip) return null;
        const exLabel = (id: string) => {
          const e = exs.find(x => x.id === id);
          const v = e ? variantTag(e) : '';
          const mark = e && markOf(e);
          return (
            <React.Fragment key={id}>
              {mark && <MemberChip {...mark} />}
              {v && <span className="variant-tag">{v}</span>}
              {resolveName(e?.name ?? '')}
            </React.Fragment>
          );
        };
        const groupName = (c: { exIds: string[] }) => exs.find(x => x.id === c.exIds[0])?.altName || (isCn ? '动作组合' : 'Combo');
        const line: StripRow = { kind: 'line', label: isCn ? '以上是热身' : 'Warm-up above' };
        // 按组排：只列按下去的那张卡（组合 / 单个动作）里能拖的各组
        if (setReorder.strip)
          return (
            <ReorderStrip
              strip={setReorder.strip}
              rows={lineRows.map(
                (r): StripRow => ({ kind: 'item', label: [exLabel(r.exId), ` · ${(exs.find(e => e.id === r.exId)?.sets.findIndex(st => String(st.id) === r.setId) ?? 0) + 1}`] }),
              )}
            />
          );
        // 按卡排：动作组合一行，写名字（没起名、成员不多的写全部成员）
        if (reorder.strip) {
          const items = cards.map(
            (c): StripRow => ({
              kind: 'item',
              label: c.group && (c.exIds.length > 3 || exs.find(x => x.id === c.exIds[0])?.altName) ? `${groupName(c)} · ${isCn ? `${c.exIds.length} 个动作` : c.exIds.length}` : c.exIds.map((id, i) => [i > 0 && ' + ', exLabel(id)]),
            }),
          );
          return <ReorderStrip strip={reorder.strip} rows={[...items.slice(0, warmN), line, ...items.slice(warmN)]} />;
        }
        return (
          <ReorderStrip
            strip={rowReorder.strip}
            rows={exRows.map(
              (r): StripRow =>
                r.kind === 'line'
                  ? line
                  : r.kind === 'ex'
                    ? { kind: 'item', label: exLabel(r.exId) }
                    : { kind: r.kind, label: r.kind === 'head' ? groupName(cards.find(c => c.group === r.gid)!) : undefined },
            )}
          />
        );
      })()}

      {/* 动作卡列表；底部为常驻添加栏（操作条露出时再高一截）预留空间 */}
      <div data-fold-area className={`space-y-6 ${stripRow ? 'pb-48' : 'pb-32'}${folded ? ' cards-folded' : ''}`}>
        {tipId === 'gymIntro' && <OnboardingTip id="gymIntro" />}
        {tipId === 'cardFold' && <OnboardingTip id="cardFold" />}
        {cards.map((card, ci) => {
          // 有热身卡时两个区各带一行小标题；卡号各从 1 数
          const zone = warmN > 0 && (ci === 0 || ci === warmN) ? (ci < warmN ? (isCn ? '热身' : 'Warm-up') : isCn ? '正式组' : 'Working sets') : null;
          const cardNo = ci < warmN ? ci + 1 : ci - warmN + 1;
          const handleOf = (name: string, drag: typeof reorder, dragIdx: number) => {
            // 只有一张卡也能拖：拖过分区线换区
            const h = drag.handleProps(dragIdx);
            return h
              ? keep(
                  `${name}|drag`,
                  {
                    handlers: {
                      onPointerDown: cardFn(`${name}|drag.down`, h.onPointerDown),
                      onPointerMove: cardFn(`${name}|drag.move`, h.onPointerMove),
                      onPointerUp: cardFn(`${name}|drag.up`, h.onPointerUp),
                      onPointerCancel: cardFn(`${name}|drag.cancel`, h.onPointerCancel),
                      onContextMenu: cardFn(`${name}|drag.menu`, h.onContextMenu),
                    },
                    pressing: drag.pressingIdx === dragIdx,
                    hinting: drag.hintingIdx === dragIdx,
                    drawMs: drag.drawMs,
                  },
                  (a, b) => a.pressing === b.pressing && a.hinting === b.hinting && a.drawMs === b.drawMs,
                )
              : undefined;
          };
          /**
           * 一张动作卡：单独的和组合里的是同一个组件、同一套接线。刊头长按拖的是这一个动作（按动作排，能拖进、拖出组合）。
           * no：刊头「第 N 个」——单独的卡按全场数，组合里的按组合里的先后数。
           * segs：组合里这个动作按做的先后切成的各段（只有一段就不传）。
           */
          const exCard = (ex: Exercise, no: number, segs?: { idxs: number[]; slot: HTMLElement | null }[]) => {
            const exIdx = exs.indexOf(ex);
            const at = (name: string) => `${ex.id}|${name}`;
            const rowIdx = rowOf(ex.id);
            // 编辑一个动作组合时整张工作台就是这个组合，里面不再分组
            const mates = ex.altGroup || template ? [] : pairableCards(exs, ex.id);
            const prev = cards[ci - 1];
            return (
              <div
                key={ex.id}
                data-card-key={ex.id}
                // scroll-mt：自动跟到下一张卡时别钻到吸顶页头底下
                className={`relative rounded-card bg-base scroll-mt-28${rowReorder.draggingIdx === rowIdx ? ' reorder-lifted' : ''}`}
                {...setDragFor(ex)}
              >
                {tipId && tipExId === ex.id && <OnboardingTip id={tipId} className="mb-2" />}
                <ExerciseCard
                  exercise={ex}
                  exIdx={exIdx}
                  cardNo={no}
                  member={markOf(ex)}
                  lang={lang}
                  unit={unit}
                  exerciseNotes={exerciseNotes}
                  getActiveMetrics={getActiveMetrics}
                  resolveName={resolveName}
                  // 编辑旧训练不画书签：拖它往上会把后面的组退回待做，保存时整段被剥掉
                  pointerGap={!editingWorkoutId && seam?.exId === ex.id ? seam.gap : null}
                  onMovePointer={cardFn('movePointer', movePointer)}
                  selectedSetId={selectedSetId}
                  onNumTap={cardFn(at('numTap'), (setId: string) => tapSetNum({ exId: ex.id, setId }))}
                  plan={planMode}
                  signed={isSigned(ex)}
                  gym={currentWorkout.gym}
                  // 能组合的只有同一个区的卡（pairableCards）。两张及以上：先问和哪一张（不相邻的也能直接组，审查 A8）；只有一张就直接和它；没有就不给这一项
                  onAlternateWithNext={cardFn(
                    at('altNext'),
                    mates.length > 1
                      ? () => setPairFor(ex.id)
                      : mates.length
                        ? () => setExs(list => groupExercises(list, [ex.id, ...mates[0].exIds]))
                        : undefined,
                  )}
                  onJoinGroupAbove={cardFn(
                    at('joinAbove'),
                    prev?.group && mates.some(c => c.key === prev.key) ? () => setExs(list => groupExercises(list, [...prev.exIds, ex.id])) : undefined,
                  )}
                  onLeaveGroup={cardFn(at('leave'), ex.altGroup ? () => setExs(list => removeFromGroup(list, ex.id, lineDone)) : undefined)}
                  onUpdateExercise={cardFn('updateExercise', (idx: number, updates: Partial<Exercise>) => {
                    setCurrentWorkout(w => {
                      const list = [...(w.exercises ?? [])];
                      list[idx] = { ...list[idx], ...updates };
                      return { ...w, exercises: list };
                    });
                  })}
                  onDeleteExercise={cardFn('deleteExercise', (idx: number) => onDeleteExerciseFromSession([idx]))}
                  dragHandle={handleOf(ex.id, rowReorder, rowIdx)}
                  folded={folded}
                  onFold={cardFn(at('fold'), () => foldAt(!folded, document.querySelector(`[data-card-key="${ex.id}"]`)))}
                  segs={
                    segs &&
                    keep(at('segs'), segs, (a, b) => a.length === b.length && a.every((x, i) => x.slot === b[i].slot && x.idxs.join() === b[i].idxs.join()))
                  }
                  rowDrag={keep(
                    at('rowDrag'),
                    { pressingSetId: pressingLine?.exId === ex.id ? pressingLine.setId : null, drawMs: setReorder.drawMs, done: lineDone },
                    (a, b) => a.pressingSetId === b.pressingSetId && a.drawMs === b.drawMs && a.done === b.done,
                  )}
                  onOpenTimePicker={cardFn('openTimePicker', onOpenTimePicker)}
                  onOpenExerciseTime={cardFn(at('exTime'), onOpenExerciseTime ? () => onOpenExerciseTime(ex.id) : undefined)}
                  // 两个都按输入缓存（App.tsx）：同样的输入回同一个对象，memo 比得住
                  lastSession={lastSessionFor ? lastSessionFor(ex) : null}
                  // 编辑旧训练不判纪录（和结束训练时的 detectPRs 同一口径）
                  prPool={!editingWorkoutId && prPoolFor ? prPoolFor(ex) : null}
                  hasHistory={hasHistoryFor(ex)}
                  onToggleNote={cardFn('toggleNote', onToggleNote)}
                  onOpenMetricModal={cardFn(at('metric'), (name: string, focus?: 'gym') => onOpenMetricModal(name, exIdx, focus))}
                  settingsSlot={metricSlot?.exIdx === exIdx ? metricSlot.el : null}
                  onSwitchVariant={cardFn(at('variant'), (v: string | undefined, name?: string) => onSwitchVariant(ex.id, v, name))}
                  onVariantRemoved={cardFn('variantRemoved', onVariantRemoved)}
                  onSetUpdate={cardFn(at('setUpdate'), (_eIdx: number, setIdx: number, updates: Partial<SetLog>) => {
                    const st = ex.sets[setIdx];
                    if (st) updateSet({ exId: ex.id, setId: String(st.id) }, updates);
                  })}
                  onAddSet={cardFn(at('addSet'), () => addSetTo(ex.id))}
                  onRemoveSet={cardFn(at('removeSet'), (_eIdx: number, setIdx: number) => {
                    const st = ex.sets[setIdx];
                    if (st) removeSet({ exId: ex.id, setId: String(st.id) });
                  })}
                  onRemoveSubSet={cardFn(at('removeSub'), (_eIdx: number, setIdx: number, subIdx: number) => {
                    const st = ex.sets[setIdx];
                    if (st) removeSubSet({ exId: ex.id, setId: String(st.id) }, subIdx);
                  })}
                />
              </div>
            );
          };
          const members = card.exIds.map(id => exs.find(e => e.id === id)!);
          const sets = members.flatMap(m => m.sets);
          // 组合：照做的先后一段一段摆。每个动作的第一段是它的卡，后面各段是占位，由那张卡把组画进去
          const segList = card.group ? cardSegments(card, exs) : [];
          const tailKey = (i: number) => `${segList[i].exId}#${segList.slice(0, i).filter(x => x.exId === segList[i].exId).length}`;
          return (
            <React.Fragment key={card.key}>
              {zone && (
                <div className="px-1 !-mb-3 text-micro font-bold tracking-[0.2em] text-tertiary" data-testid={ci < warmN ? 'zone-warm' : 'zone-work'}>
                  {zone}
                </div>
              )}
              {card.group ? (
                <div data-card-key={card.key} data-combo={card.group} className={`relative scroll-mt-28${reorder.draggingIdx === slotOf(ci) ? ' reorder-lifted' : ''}`}>
                  <ComboFrame
                    name={members[0].altName ?? ''}
                    count={members.length}
                    done={sets.filter(st => !st.ghost).length}
                    total={sets.length}
                    plan={planMode}
                    isCn={isCn}
                    nameTaken={name =>
                      comboNameClash([...comboList, ...frameItems(exs, resolveName, variantIdOf)], name, {
                        key: card.group!,
                        was: members[0].altName,
                        members: cardMembers(members, resolveName, variantIdOf),
                      })
                    }
                    onRename={name => setExs(list => renameGroup(list, card.group!, name))}
                    onAddMember={() => onPickerOpenChange(true, null, card.group)}
                    onSplit={() => setExs(list => splitGroup(list, card.group!, lineDone))}
                    onDeleteAll={() => onDeleteExerciseFromSession(members.map(m => exs.indexOf(m)))}
                    alternating={isAlternating(exs, card.group, lineDone)}
                    onArrange={canArrange ? alt => setExs(list => arrangeGroup(list, card.group!, alt, lineDone)) : undefined}
                    folded={folded}
                    onFold={on => foldAt(on, document.querySelector(`[data-card-key="${card.key}"]`))}
                    dragHandle={handleOf(card.key, reorder, slotOf(ci))}
                  >
                    {segList.map((sg, i) => {
                      if (!sg.head) return <div key={tailKey(i)} ref={slotRef(tailKey(i))} className="relative rounded-card bg-base scroll-mt-28" />;
                      const own = segList.flatMap((x, k) => (x.exId === sg.exId ? [{ idxs: x.idxs, slot: x.head ? null : slots[tailKey(k)] ?? null }] : []));
                      return exCard(members.find(m => m.id === sg.exId)!, card.exIds.indexOf(sg.exId) + 1, own.length > 1 ? own : undefined);
                    })}
                  </ComboFrame>
                </div>
              ) : (
                exCard(members[0], cardNo)
              )}
            </React.Fragment>
          );
        })}

        {exerciseCount === 0 &&
          (needsBodyPart ? (
            <BodyPartPicker
              lang={lang}
              onPick={(title, bodyPart) => {
                // 记下这一场练的部位：之后每次「添加动作」都默认停在这一栏
                setCurrentWorkout({ ...currentWorkout, title, ...(bodyPart ? { focusPart: bodyPart } : {}) });
                setPartChosenFor(currentWorkout.id);
                // 选完部位的下一步必然是挑动作，别让用户再点一次「添加动作」。
                // （「其他」不走这条：那条路的下一步是把名字打出来，
                //   弹层盖上去反而挡住标题输入框。）
                // 选的是「练胸」，弹层就直接停在胸部那一栏。
                onPickerOpenChange(true, bodyPart);
              }}
              onPickOther={() => {
                setPartChosenFor(currentWorkout.id);
                // 「其他」的全部含义就是「我自己写」——把焦点交给顶部标题输入框。
                // 延后一拍：本次 setState 引发的重排结束后再 focus，否则移动端键盘弹不出来。
                window.setTimeout(() => titleInputRef.current?.focus(), 0);
              }}
            />
          ) : (
            <div className="bg-inset border border-dashed border-divider rounded-card p-10 text-center space-y-2">
              <p className="text-small text-secondary font-semibold">
                {isCn ? '还没有动作' : 'No exercises yet'}
              </p>
            </div>
          ))}

        {/* 放弃这次没保存的排法（返回键是留着草稿、下次接着排）。没改动时不出 */}
        {onDiscardPlan && hasUnsavedChanges && (
          <button type="button" onClick={onDiscardPlan} className="tap-44 w-full text-center text-small font-medium text-primary active:opacity-60" data-testid="plan-discard">
            {planNew ? (isCn ? '丢弃草稿' : 'Discard draft') : isCn ? '放弃修改' : 'Discard changes'}
          </button>
        )}
        {/* 进行中的训练：同一个位置、同一种样式。编辑旧训练、排计划都有 editingWorkoutId，不出 */}
        {!editingWorkoutId && !!currentWorkout.exercises?.length && (
          <button type="button" onClick={onDiscardWorkout} className="tap-44 w-full text-center text-small font-medium text-primary active:opacity-60" data-testid="workout-discard">
            {isCn ? '放弃这场' : 'Discard workout'}
          </button>
        )}
        </div>
      </div>

      {/* 底部常驻添加栏 —— fixed，故意在 anim-tab-enter 之外；选中组操作条叠在它上面 */}
      <div
        ref={bottomRef}
        data-workbench-bottom
        className="fixed bottom-0 inset-x-0 z-bar bg-base border-t border-divider"
        style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}
      >
        {stripRow && (
          <SetActionStrip
            exercise={stripRow.ex}
            set={stripRow.set}
            setNo={stripRow.ex.sets.indexOf(stripRow.set) + 1}
            name={resolveName(stripRow.ex.name)}
            activeMetrics={getActiveMetrics(stripRow.ex.name)}
            unit={cardUnit(stripRow.ex, currentWorkout.gym)}
            lang={lang}
            signed={isSigned(stripRow.ex)}
            rounder={rounderFor(stripRow.ex, currentWorkout.gym)}
            onUpdate={u => updateSet({ exId: stripRow.ex.id, setId: String(stripRow.set.id) }, u)}
          />
        )}
        <div className="max-w-2xl mx-auto flex items-center gap-3 px-4 py-3">
          <span className="text-xs font-semibold text-secondary whitespace-nowrap tabular-nums">
            {/* 排计划没有「做完几组」，只写排了几组 */}
            {exerciseCount} {isCn ? '动作' : 'ex.'} · {planMode ? plannedCount : setCount}
            {!planMode && plannedCount > setCount && <span className="text-tertiary">/{plannedCount}</span>}
            {isCn ? ' 组' : ` ${plural(planMode || plannedCount > setCount ? plannedCount : setCount, 'set')}`}
          </span>
          <button
            type="button"
            onClick={() => onPickerOpenChange(true)}
            className="flex-1 min-h-[44px] rounded-card bg-accent text-on-accent text-small font-bold flex items-center justify-center gap-2 active:scale-press transition-transform"
            data-testid="open-picker-sheet"
          >
            <Plus size={16} strokeWidth={2.5} />
            {isCn ? '添加动作' : 'Add exercise'}
          </button>
        </div>
      </div>

      {pairFor && (() => {
        const from = exs.find(e => e.id === pairFor);
        if (!from) return null;
        return (
          <Panel
            title={isCn ? `「${resolveName(from.name)}」和哪个组合` : `Combine "${resolveName(from.name)}" with`}
            onClose={() => setPairFor(null)}
            cancel={isCn ? '取消' : 'Cancel'}
            testId="alt-pair-panel"
          >
            {pairableCards(exs, pairFor).map(c => (
                <button
                  key={c.key}
                  type="button"
                  className={panelBtn}
                  onClick={() => {
                    setPairFor(null);
                    setExs(list => groupExercises(list, [pairFor, ...c.exIds]));
                  }}
                >
                  <span className="min-w-0 truncate">
                    {c.exIds.map(id => resolveName(exs.find(e => e.id === id)?.name ?? '')).join(' + ')}
                  </span>
                </button>
              ))}
          </Panel>
        );
      })()}

      {/* 添加动作弹层（常驻挂载，open 控制显隐 → 筛选记忆） */}
      <ExercisePickerSheet
        open={pickerOpen}
        gym={currentWorkout.gym}
        focusPart={pickerFocusPart}
        targetLabel={pickerTargetLabel}
        onClose={() => onPickerOpenChange(false)}
        addedCounts={addedCounts}
        sessionAdded={sessionAdded}
        onPickExercise={onPickExercise}
        altCombos={altCombos}
        before={historyBefore}
        onPartChange={bodyPart => {
          // B3：开场点错部位没退路 —— 训练名还是「练胸」这种自动填的，就跟着弹层里换的部位改。
          // 只在还一个动作都没加的时候（审查 A14）：加了胸的动作再去背那一栏找一个，是在找动作，不是改主意；
          // 标题和「添加动作默认停的那一栏」（focusPart）一起改，两者不打架
          const label = partTitleFor(bodyPart, lang);
          if (!label) return;
          setCurrentWorkout(w =>
            (w.exercises?.length ?? 0) > 0 || !w.title || w.title === label || !isPartTitle(w.title, lang)
              ? w
              : { ...w, title: label, focusPart: bodyPart },
          );
        }}
        onCreateCustomExercise={onCreateCustomExercise}
        onDeleteExercise={onDeleteLibraryExercise}
        onVariantRemoved={onVariantRemoved}
        onOpenNote={onToggleNote}
        onOpenMetrics={name => onOpenMetricModal(name)}
      />
    </>
  );
};
