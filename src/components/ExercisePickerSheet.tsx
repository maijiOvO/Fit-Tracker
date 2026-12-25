/**
 * 训练页「添加动作」底部弹层（2026-10-27 重构成「分类页」，demo：docs/demos/picker-layout-a.html）
 *
 * 版面跟 App 别处一个语言：bg-card 行块 + 一行一行的列表 + 小灰字分组标题。原来是 chip 卡片墙 + 横滑的细分列，
 * 用户说「跟应用其他地方的排版逻辑非常不一致」。
 *   - 头部 → 搜索行（搜索 · 器材 · 新动作）→ 部位下划线标签 → 左竖栏 + 右行列表 → 完成
 *   - 竖栏永远列「当前这一级的下一级」：全部＝收藏 · 最近 · 热身 · 各部位；部位＝热身 · 各细分 · 未细分；
 *     有氧 / 自由没有下一级，不出竖栏。点竖栏跳到那组，滚动时竖栏跟着亮
 *   - 行：器材剪影 | 名字（做法、收藏星、兼）+ 上次成绩 · 几天前 | ＋（已加＝主色 ×N）。
 *     「上次」就是点这一行铺底稿的那一场。每个做法都有自己一行、紧跟在母行下面（名字后「· 做法」），
 *     带细分的落在它那个细分组；各记各的数、各加各的卡。器材筛选按行的器材
 *   - 复合动作在它挂的每个细分里都找得到：主细分里照常排，别的细分里收在组尾「兼练 N」，点开才铺
 *   - 热身是动作自己的热身用途（warmParts），挂在哪几个部位就出现在哪几个部位的「热身」组里
 *   - 点＝添加，弹层不关：闪一下 + 头部「✓ N」+ 震动；450ms 双击防误触；长按＝动作面板。
 *     点几下加几张，本场已有的（×N）也一样，不拦、不当成取消
 *   - 「整理」：行右侧换成 ›、小灰字换成归类；点行＝动作面板。原来的按住拖进细分列（浮卡磁吸落位）删了：
 *     拖只表达得了「换到一列」，表达不了「同时属于几列」。全部＝待办（未分部位 · 未细分 · 已删除）；
 *     搜索行下面常驻「编辑部位」「编辑器材」
 *   - 搜索有字 / 软键盘弹起时部位标签临时收起（搜索不按部位锁），收键盘、清搜索后复原
 *   - 常驻挂载，open 切换显隐（筛选跨开合保留，每次打开只清搜索词）；软键盘弹起时压到键盘上沿；
 *     手指在弹层任何位置往下拉即可关闭（列表不在顶部时先让列表往回滚）
 *   - 只选一个（pickOne，目标表单绑动作）：同一套搜索和分类，点行＝选它、由调用方关弹层。不加卡，
 *     所以没有热身栏、组合菜单、×N、整理、新建、长按面板、底部「完成」；行尾是 ›，眼下绑着的那一行是 ✓
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, ChevronRight, Filter, Layers, Lock, Merge, Plus, Search, Star, Trash2, X } from 'lucide-react';
import { Exercise, ExerciseDefinition, ExerciseVariant, Language } from '../../types';
import { BODY_PARTS } from '../constants/exercises';
import { useExercisePrefs } from '../contexts/ExercisePrefsContext';
import { useUserSettingsContext } from '../contexts/UserSettingsContext';
import { useExerciseStats } from '../hooks/useFilteredExercises';
import { useDoneWorkouts, useLiftSummaries } from '../hooks/useLiftSummaries';
import { normalizeSearch } from '../utils/exerciseSearch';
import { mergeOverride } from '../utils/exerciseOverride';
import { normalizeName } from '../utils/nameIndex';
import { useExercisePickerData, PickerAxis, matchAxis, equipmentsOf, rowLastSession, browseRank } from '../hooks/useExercisePickerData';
import { useWorkoutContext } from '../contexts/WorkoutContext';
import { useGymScopedPR } from '../hooks/useLoadKind';
import { EQ_BARBELL, RESISTANCES, RESISTANCE_NAMES, defaultResistance, resistanceSelectable, variantAttrs, type Resistance } from '../utils/exerciseAttrs';
import { agoHead, agoLabel, bestSetText, formatSet } from '../utils/liftDisplay';
import { useKeyboardInset } from '../hooks/useKeyboardInset';
import { useLongPress } from '../hooks/useLongPress';
import { useUiOverlay } from '../contexts/UiOverlayContext';
import { haptic, H } from '../utils/haptics';
import { armSwallow, disarmSwallow, newClickSwallow, takeSwallow } from '../utils/tap';
import { bestSetIn, type LastHit } from '../utils/prefillSource';
import { LongPressAffordance } from './LongPressAffordance';
import { ExerciseActionPanel } from './ExerciseActionPanel';
import { EditPartsPanel } from './EditPartsPanel';
import { VariantModal } from './modals/VariantModal';
import { OnboardingTip } from './OnboardingTip';
import { useBackClose } from '../hooks/useBackClose';
import { NAME_MAX, plural } from '../utils/format';
import { useScrollLock } from '../hooks/useScrollLock';
import { UnitKey } from './UnitKey';

const NO_EQUIPS: ReadonlySet<string> = new Set();
/** 弹层滑入 / 滑出的时长；挡板多留 50ms 盖住浏览器补发的 click */
const SLIDE_MS = 300;

/**
 * 器材小剪影（「杠铃片」阶段二，2026-10-22）：和训练页大图同形 —— 杠铃＝杆＋两片、哑铃＝两头、
 * 壶铃＝提手＋铃身、配重片＝一摞。灰色不上色，不抢名字。自重 / 弹力带 / 不计重不画（没有器材可画）。
 * 杠铃片挂在杠铃上画杠铃；挂在别的器材上（悍马、倒蹬、史密斯这类挂片器械）画「挂片」——
 * 一开始按阻力一律画成杠铃，悍马卧推这种固定器械也出现杠铃图标（2026-10-22 用户指出）。
 */
type EquipIcon = 'bar' | 'plate' | 'db' | 'kb' | 'stack';
const equipIconOf = ({ equipment, resistance: r }: { equipment: string; resistance: Resistance }): EquipIcon | undefined =>
  r === 'plates' ? (equipment.toLowerCase() === EQ_BARBELL.toLowerCase() ? 'bar' : 'plate')
  : r === 'fixedBar' ? 'bar'
  : r === 'dumbbell' ? 'db'
  : r === 'kettlebell' ? 'kb'
  : r === 'stack' ? 'stack'
  : undefined;

interface PickerRowProps {
  name: string;
  /** 做法名（「上斜」）：名字左边的做法标签（.variant-tag） */
  sub?: string;
  /** 紧跟在母行下面的做法行：缩进、只写做法名，不重复动作名 */
  child?: boolean;
  isStarred: boolean;
  /** 兼练（这个细分是它的次要细分）：名字后一个「兼」 */
  also?: boolean;
  equip?: EquipIcon;
  meta: React.ReactNode;
  /** add＝＋ / ×N；more＝整理态、只选一个时的 ›；on＝只选一个时眼下选着的那行；restore＝已删除的「恢复」 */
  right: 'add' | 'more' | 'on' | 'restore';
  added: number;
  isCn: boolean;
  bindRef?: (el: HTMLButtonElement | null) => void;
  onPick: () => void;
  /** 普通态长按＝动作面板；整理态不传（点就是面板） */
  onLongPress?: () => void;
}

/**
 * 一行动作。长按要用 useLongPress，hook 不能写在 .map() 的回调里，所以提成组件。
 * 长按必须带自解释标签：不加的话连设计者本人都不记得这手势是干嘛的。
 */
const PickerRow: React.FC<PickerRowProps> = ({ name, sub, child, isStarred, also, equip, meta, right, added, isCn, bindRef, onPick, onLongPress }) => {
  const press = useLongPress({ onLongPress: onLongPress ?? (() => {}), disabled: !onLongPress });
  return (
    <button
      ref={bindRef}
      type="button"
      onClick={onPick}
      {...(onLongPress ? press.handlers : { onContextMenu: (e: React.SyntheticEvent) => e.preventDefault() })}
      className={`picker-row select-none${child ? ' is-child' : ''}${added && right === 'add' ? ' is-added' : ''}`}
      data-testid="picker-sheet-exercise"
    >
      <span className="picker-row-ico" aria-hidden>
        {equip && <i className={`eq-ico eq-${equip}`} />}
      </span>
      <span className="picker-row-mid">
        <span className="picker-row-name">
          {sub && <span className="variant-tag" data-testid="picker-row-variant">{sub}</span>}
          {!child && name}
          {isStarred && <Star size={10} strokeWidth={0} className="picker-row-star fill-current" aria-label={isCn ? '收藏' : 'Starred'} />}
          {also && <span className="picker-row-also">{isCn ? '兼' : 'also'}</span>}
        </span>
        <span className="picker-row-meta" data-testid="picker-row-attrs">{meta}</span>
      </span>
      {right === 'add' ? (
        <span className="picker-row-add">{added ? `×${added}` : <Plus size={18} strokeWidth={2} />}</span>
      ) : right === 'more' ? (
        <ChevronRight size={17} className="flex-shrink-0 text-tertiary" />
      ) : right === 'on' ? (
        <Check size={18} strokeWidth={2.4} className="flex-shrink-0 text-accent" data-testid="picker-row-on" />
      ) : (
        <span className="flex-shrink-0 px-1.5 text-xs font-bold text-accent">{isCn ? '恢复' : 'Restore'}</span>
      )}
      {onLongPress && (
        <LongPressAffordance active={press.pressing} hint={press.hinting} label={isCn ? '管理这个动作' : 'Manage exercise'} drawMs={press.drawMs} placement="down" />
      )}
    </button>
  );
};

interface NamePanelProps {
  testId: string;
  title: string;
  subtitle: string;
  /** 现名；'' = 新建 */
  initial: string;
  placeholder: string;
  isCn: boolean;
  /** 返回 false = 没成（重名等，已 toast；或会合并、确认框里点了取消），面板留着 */
  onCommit: (name: string) => boolean | Promise<boolean>;
  onClose: () => void;
  children?: React.ReactNode;
}

/**
 * 器材的底部面板（标题 + 名字输入 + 保存/添加 + 其他操作 + 完成）。
 * 离开即存（2026-12-08）：点「完成」、点遮罩、按返回都走同一条 —— 名字改过就存，重名等被拒就留着面板（已 toast）；
 * 原先只有「完成」存，点遮罩和返回键把改好的名字丢了（region-panel-done-discards-rename、O-01）。
 */
const NamePanel: React.FC<NamePanelProps> = ({ testId, title, subtitle, initial, placeholder, isCn, onCommit, onClose, children }) => {
  const [draft, setDraft] = useState(initial);
  const dirty = !!draft.trim() && draft.trim() !== initial;
  const busy = useRef(false); // 确认框还开着：再点一下别又弹一个
  const save = async () => {
    if (busy.current) return false;
    busy.current = true;
    try {
      return await onCommit(draft.trim());
    } finally {
      busy.current = false;
    }
  };
  const commit = async () => {
    if (dirty && (await save())) onClose();
  };
  const leave = async () => {
    if (dirty && !(await save())) return;
    onClose();
  };
  useBackClose(true, leave);
  return (
    <div className="absolute inset-0 z-20 bg-scrim flex items-end sm:items-center justify-center anim-fade" onClick={leave} data-testid={testId}>
      <div
        className="bg-inset border-t sm:border border-divider w-full sm:max-w-sm max-h-[88%] overflow-y-auto rounded-t-sheet sm:rounded-card p-4 space-y-2 shadow-overlay"
        style={{ paddingBottom: 'calc(1rem + env(safe-area-inset-bottom))' }}
        onClick={e => e.stopPropagation()}
      >
        <p className="px-2 pb-1 text-small font-semibold text-primary">
          {title}
          <span className="block text-xs font-medium text-tertiary">{subtitle}</span>
        </p>
        <div className="flex gap-2">
          <input
            className="ui-input flex-1 min-w-0"
            value={draft}
            onChange={e => setDraft(e.target.value)}
            onKeyDown={e => {
              if (e.key === 'Enter') {
                e.preventDefault();
                commit();
              }
            }}
            placeholder={placeholder}
            aria-label={placeholder}
            maxLength={NAME_MAX}
            autoFocus={!initial}
          />
          <button
            type="button"
            onClick={commit}
            disabled={!dirty}
            className="flex-shrink-0 px-4 rounded-control bg-accent text-on-accent font-semibold disabled:opacity-40"
          >
            {initial ? (isCn ? '保存' : 'Save') : isCn ? '添加' : 'Add'}
          </button>
        </div>
        {children}
        <button
          type="button"
          onClick={leave}
          className="w-full min-h-[48px] px-4 rounded-card text-small font-bold text-secondary flex items-center justify-center active:bg-card-hover transition-colors"
        >
          {isCn ? '完成' : 'Done'}
        </button>
      </div>
    </div>
  );
};

// 删除不上危险色（design-ink-and-paper §6.6）：和动作面板里的其它按钮同一个样子
const removeBtn =
  'w-full min-h-[48px] px-4 rounded-card bg-card border border-divider text-small font-bold text-primary flex items-center gap-2.5 active:bg-card-hover transition-colors';

interface ExercisePickerSheetProps {
  open: boolean;
  /** 这场标的馆：插销 / 挂片的器械在这个馆改过形式（gymKinds）的，小图标跟着这个馆画 */
  gym?: string;
  onClose: () => void;
  /**
   * 这次打开要直接停在哪个部位（BODY_PARTS 的 id，如 'subChest'）。
   * 开练时选了「练胸」→ 弹层一打开就是胸部那一栏，不用再点一次。
   * 只在打开的那一刻生效一次；null = 沿用上次的筛选（筛选记忆）。
   */
  focusPart?: string | null;
  /** 小写显示名 -> 当前训练中出现次数（驱动「×N」） */
  addedCounts: Record<string, number>;
  /** 本次弹层会话累计添加数（App 维护，含新建动作路径） */
  sessionAdded: number;
  /**
   * 点动作行＝只加这一张（altFrom 不传）；点「组合」栏里的一行＝整个组合加进来（altFrom＝那个组合，ex＝组里当「自己」的那个成员）。
   * warm：点的是「热身」栏里的行，加进这一场的热身区
   */
  onPickExercise: (ex: ExerciseDefinition, variantId: string | undefined, altFrom: LastHit | undefined, warm: boolean) => void;
  /** 起过名的动作组合，按成员名铺开（altCombosFromItems）：竖栏最下面的「组合」栏列的就是它们。只有训练页传 */
  altCombos?: Map<string, LastHit[]>;
  /** 补加旧训练 / 补录：行上的「上次」只看这个时间之前的（同点行铺的底稿）；只有训练页传 */
  before?: string;
  /** 普通态里换了部位（部位标签，如 subChest）：训练名没手动改过时跟着改 */
  onPartChange?: (bodyPart: string) => void;
  /** preset：弹层眼下停的部位 / 细分 / 有氧栏、只筛了一样的器材（「新建动作」照它预填，审查 A16 / C5） */
  onCreateCustomExercise: (prefilledName?: string, preset?: NewExercisePreset) => void;
  /** 从动作组合「添加动作」打开：头部写「加到 X ⇄ Y」，选的动作加进那个组 */
  targetLabel?: string | null;
  /**
   * 层级：训练页是页面上的弹层（sheet）；计划编辑器是弹窗（z-modal），从它里面打开要压过它（modal-2）。
   * 弹层里再开的弹窗（新建动作、备注、记录项、改名 = modal-2）都是后挂的 portal，同层也盖得住。
   */
  layer?: 'sheet' | 'modal-2';
  /**
   * 只管动作库（首选项「动作库与标签 ›」打开）：一打开就是整理态，「完成」直接关弹层。
   * 不加动作，onPickExercise 不会被调到。
   */
  libraryOnly?: boolean;
  /**
   * 只选一个（目标表单绑动作）：点行调 onPickExercise，调用方收到就关弹层。
   * allow＝哪些动作能选；current＝眼下绑着的稳定键（「定义 id|做法 id」）；
   * loose＝练过、但动作库里没有的名字（稳定键「name:…」），列在最后一组，点了回 onPickLoose
   */
  pickOne?: {
    title: string;
    current?: string;
    allow: (ex: ExerciseDefinition) => boolean;
    loose: { id: string; name: string; lastTs: number }[];
    onPickLoose: (id: string) => void;
  };
  // ===== 动作面板里打开的弹窗（复用 App 层同一批弹窗） =====
  onDeleteExercise: (id: string) => void;
  /** 删掉一个做法时：工作台上正用着它的卡当场回到标准（NewWorkoutTab 实现；计划编辑器里不传） */
  onVariantRemoved?: (exerciseName: string, variantId: string) => void;
  onOpenNote: (name: string) => void;
  onOpenMetrics: (name: string) => void;
}

/** 一行：动作，或它的一个做法（「单手划船 · 靠上」）；also＝兼练 */
interface Item {
  ex: ExerciseDefinition;
  v?: ExerciseVariant;
  /** 默认做法那一行（只在有别的做法的动作下面出）：点它加的一定是默认，母行加的是上一次的做法 */
  std?: boolean;
  /** 紧跟在自己母行下面（缩进成一层）；落在别的细分组里的做法行不算 */
  child?: boolean;
  also?: boolean;
}
interface Group {
  key: string;
  title: string;
  items: Item[];
  /** 细分组：整理态空着也列出来 */
  region?: boolean;
  /** 整理态的待办（未分部位 / 未细分）：有动作时计数标黄 */
  todo?: boolean;
  /** 全部 → 热身：小灰字写挂在哪几个部位 */
  warmAll?: boolean;
  /** 已删除：点＝恢复 */
  deleted?: boolean;
  /** 「组合」栏：列的是组合，不是动作（items 空着） */
  combos?: ComboRow[];
}
/** 「组合」栏的一行。def＝点它时当「自己」的那个成员（其余成员由添加入口按清单带进来）；defs＝动作库里找得到的全部成员 */
interface ComboRow {
  c: LastHit;
  def: ExerciseDefinition;
  defs: ExerciseDefinition[];
}

/** 「新建动作」的预填。warm：从「热身」栏点的新建，建出来就挂上热身用途（不然建完不在这一栏里） */
export type NewExercisePreset = { bodyPart?: string; category?: string; regions?: string[]; equipment?: string; warm?: boolean };

const warmPartsOf = (ex: ExerciseDefinition) => (ex.warmParts ?? []).map(p => p.toLowerCase());
const isWarmOnly = (ex: ExerciseDefinition) => !!ex.warmOnly && (ex.warmParts ?? []).length > 0;
const isStrength = (ex: ExerciseDefinition) => (ex.category || 'STRENGTH') === 'STRENGTH';
export const ExercisePickerSheet: React.FC<ExercisePickerSheetProps> = ({
  open,
  onClose,
  focusPart = null,
  targetLabel = null,
  layer = 'sheet',
  libraryOnly = false,
  pickOne,
  addedCounts,
  sessionAdded,
  onPickExercise,
  altCombos,
  before,
  onPartChange,
  onCreateCustomExercise,
  onDeleteExercise,
  onVariantRemoved,
  onOpenNote,
  onOpenMetrics,
  gym,
}) => {
  const {
    starredExercises,
    resolveName,
    getTagName,
    regionsOf,
    effectiveRegion,
    effectiveRegions,
    effectivePart,
    sortParts,
    renameTag,
    addTag,
    setEquipmentResistance,
    customTags,
    deleteTag,
    mergeEquipment,
    namedVariants,
    variantNameToAttachment,
    renameVariantName,
    attachmentIds,
    equipmentToAttachment,
    restoreLibraryExercise,
    attrsOf,
    variantIdOf,
    variantLabel,
    standardNameOf,
    getActiveMetrics,
    nameClashOf,
    exerciseOverrides,
    orphanMerges,
  } = useExercisePrefs();
  const { dismissToasts } = useUiOverlay();
  const { lang, unit, appPrefs } = useUserSettingsContext();
  const { recentExerciseNames } = useExerciseStats();
  const isCn = lang === Language.CN;

  /** 「整理」：动作库的编辑态。点行＝动作面板 */
  const [arranging, setArranging] = useState(false);
  /** 器材表 / 器材面板：{ id }＝改名 / 删除；{ id: '' }＝新建；kind 'attachment'＝配件面板 */
  const [equipList, setEquipList] = useState(false);
  // merging：面板里点了「并入另一个…」；hosting：器材面板里点了「转成配件」，换成挑它挂在哪件器材上
  const [equipMenu, setEquipMenu] = useState<{ id: string; kind?: 'attachment'; merging?: boolean; hosting?: boolean } | null>(null);
  /** 做法名面板：点了「做法名」里的哪一个 */
  const [nameMenu, setNameMenu] = useState<string | null>(null);
  const [namesOpen, setNamesOpen] = useState(false);
  /** 新建器材时先选的默认阻力（建好才落盘） */
  const [newEquipRes, setNewEquipRes] = useState<Resistance>('none');
  /** 编辑部位：从哪个部位进来（null＝部位列表）；undefined＝没开 */
  const [editParts, setEditParts] = useState<string | null | undefined>(undefined);
  /** 动作面板（长按 / 整理态点行）：存 id，每次渲染从库里取最新的（改名、加星后立刻反映） */
  const [menuFor, setMenuFor] = useState<string | null>(null);
  /** 动作面板里打开的练法（只管理，不切换） */
  const [variantFor, setVariantFor] = useState<string | null>(null);
  /** 器材筛选格展开 */
  const [equipOpen, setEquipOpen] = useState(false);
  /** 展开了「兼练」的组（部位 + 组 key） */
  const [alsoOpen, setAlsoOpen] = useState<ReadonlySet<string>>(new Set());

  // ===== 筛选状态（跨开合保留；仅搜索词随打开重置） =====
  const [query, setQuery] = useState('');
  const [axis, setAxis] = useState<PickerAxis>(null);
  // 开合动画期间整层盖一块透明挡板（C35）：关的时候第二下点不到页面上的按钮，开的时候没滑到位的行点不到。
  // 渲染时就按 open 真翻转立起来，和开合同一帧（放在 effect 里会晚一拍漏掉紧跟着的点击）；只靠 timer 拆，不挂 transitionend
  const [prevOpen, setPrevOpen] = useState(open);
  const [settling, setSettling] = useState(false);
  if (prevOpen !== open) {
    setPrevOpen(open);
    setSettling(true);
  }
  useEffect(() => {
    if (!settling) return;
    const t = setTimeout(() => setSettling(false), SLIDE_MS + 50);
    return () => clearTimeout(t);
  }, [settling, open]);
  const [pickedEquips, setEquips] = useState<ReadonlySet<string>>(new Set());

  // 整理：不按器材筛（整理态看不到器材格，筛着会让组缺一块，arrange-hidden-equip-filter）
  // equips＝还在器材格里的那几样（删掉的器材不再暗中筛人，C98）；blocked＝搜得到但被器材挡住的（C99）
  const { searching, results: found, blocked: foundBlocked, activeEquips: equips, equipCounts, axisAvailable, equipIds, customPartIds, merged, byId, deleted, noPart } =
    useExercisePickerData({ query, axis, equips: arranging ? NO_EQUIPS : pickedEquips });
  // 只选一个：选不了的（allow 说了算）和只用来热身的不列
  // barred＝搜得到、但定不了目标的第一个（搜空时说明原因）
  const { results, blocked, barred } = useMemo(() => {
    if (!pickOne) return { results: found, blocked: foundBlocked, barred: undefined };
    const ok = (r: { ex: ExerciseDefinition }) => pickOne.allow(r.ex) && !isWarmOnly(r.ex);
    return { results: found.filter(ok), blocked: foundBlocked.filter(ok), barred: [...found, ...foundBlocked].find(r => !pickOne.allow(r.ex))?.ex };
  }, [found, foundBlocked, pickOne]);

  // 行的小灰字「上次 宽握 80 kg×5 · 3 天前」：点这一行铺的底稿是哪一场，就写哪一场（rowLastSession）
  const { workouts: doneWorkouts } = useDoneWorkouts();
  const { currentWorkout } = useWorkoutContext();
  // 常驻挂载：关着的时候不算「按动作」汇总。滑出动画（settling）期间行还看得见，照常拿，
  // 否则收下去那一下每行变「还没练过」、组内顺序跳回库序
  const lifts = useLiftSummaries(doneWorkouts, open || settling);
  const gymScoped = useGymScopedPR();
  const lastOf = useMemo(() => {
    const liftsById = new Map(lifts.map(l => [l.stableId, l]));
    const cache = new Map<string, ReturnType<typeof rowLastSession>>();
    return (ex: ExerciseDefinition, vid?: string) => {
      // undefined＝不分做法（母行），''＝默认做法：两行各算各的
      const k = `${ex.id}|${vid ?? '*'}`;
      if (!cache.has(k)) {
        const name = ex.name[lang] || ex.name.cn;
        // 同 useWorkoutMutations.preferGymFor：只有器械类（配重片 / 挂片）本馆优先
        const preferGym = gym && gymScoped({ id: '', name, category: 'STRENGTH', sets: [], ...(vid ? { variantId: vid } : {}) } as Exercise) ? gym : undefined;
        cache.set(k, rowLastSession(doneWorkouts, liftsById, resolveName, variantIdOf, v => (ex.variants ?? []).some(x => x.id === v), { id: ex.id, name }, vid, currentWorkout.id || undefined, preferGym, before));
      }
      return cache.get(k)!;
    };
  }, [lifts, doneWorkouts, currentWorkout.id, gym, gymScoped, lang, resolveName, variantIdOf, before]);
  /** 每个动作（任一做法）上次练的时间：分部位浏览的组内排序用（browseRank） */
  const lastTsById = useMemo(() => {
    const m = new Map<string, number>();
    for (const l of lifts) {
      const id = l.stableId.slice(0, l.stableId.indexOf('|'));
      if (l.stableId.startsWith('name:') || !id) continue;
      m.set(id, Math.max(m.get(id) ?? 0, l.lastTs));
    }
    return m;
  }, [lifts]);

  const inset = useKeyboardInset(open);
  // 安卓返回键关弹层（审查 B11）
  useBackClose(open, onClose);
  // 弹层里叠的面板：返回键先关面板（器材面板、动作面板自己登记）
  useBackClose(editParts !== undefined, () => setEditParts(undefined));
  useBackClose(equipList, () => setEquipList(false));
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const resultsRef = useRef<HTMLDivElement | null>(null);
  const railRef = useRef<HTMLElement | null>(null);
  const partScrollRef = useRef<HTMLDivElement | null>(null);
  const rowRefs = useRef<Map<string, HTMLElement>>(new Map());
  const lastPickRef = useRef<{ id: string; t: number }>({ id: '', t: 0 });
  /** 长按出面板之后，松手带出的那次 click 不算「添加」；面板盖在手指下，它常常落不到行上（utils/tap） */
  const longPressSwallow = useRef(newClickSwallow());
  const sheetRef = useRef<HTMLElement | null>(null);
  const dragRef = useRef<{ startY: number; y: number } | null>(null);

  // ===== 下拉关闭（向下拖 > 110px 松手即关闭，否则弹回） =====
  // 手指：整张弹层任何位置都能往下拉（见下面的 touch 监听）。
  // 鼠标：只有抓手与头部，桌面上没有「顺手往下一划」这回事，按住列表拖会跟选字打架。
  const handleDragStart = (e: React.PointerEvent) => {
    if (!open || e.pointerType !== 'mouse') return;
    dragRef.current = { startY: e.clientY, y: 0 };
    try { (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); } catch { /* noop */ }
    if (sheetRef.current) sheetRef.current.style.transition = 'none';
  };
  const handleDragMove = (e: React.PointerEvent) => {
    const d = dragRef.current;
    if (!d || e.pointerType !== 'mouse') return;
    d.y = Math.max(0, e.clientY - d.startY);
    if (sheetRef.current) sheetRef.current.style.transform = `translateY(${d.y}px)`;
  };
  const handleDragEnd = () => {
    const d = dragRef.current;
    if (!d) return;
    dragRef.current = null;
    const el = sheetRef.current;
    if (el) el.style.transition = '';
    const shouldClose = d.y > 110;
    if (shouldClose) onClose();
    // 等 class 状态先生效，再清掉内联 transform，让过渡从当前拖动位置开始
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        if (el) el.style.transform = '';
      });
    });
  };
  // 指针的松手只收鼠标拖动；手指拖动由下面 touchend 收尾（pointerup 先到，会抢在它前面）
  const handlePointerEnd = (e: React.PointerEvent) => {
    if (e.pointerType === 'mouse') handleDragEnd();
  };
  const dragEndRef = useRef(handleDragEnd);
  dragEndRef.current = handleDragEnd;
  /**
   * 被打断的拖动：原地回弹，不按拉了多远去关（§12.5 通则 4）。内联 transition / transform 都清掉，交还给 class 过渡。
   * 拖动中落下第二指、或拖到一半弹层被关掉时走这里（审查 navigation-overlays#3）：原来第二指一落就把手势状态丢了，
   * 弹层停在半路，关掉后内联 transform 还压着 class 的 translate-y-[103%]，留下看得见、点不动的幽灵弹层。
   */
  const cancelDrag = () => {
    if (!dragRef.current) return;
    dragRef.current = null;
    const el = sheetRef.current;
    if (el) {
      el.style.transition = '';
      el.style.transform = '';
    }
  };
  const openRef = useRef(open);
  openRef.current = open;
  // 正常下拉关闭时 handleDragEnd 已先清掉 dragRef；这里只兜「拖动没收尾就被关掉」
  useEffect(() => {
    if (!open) cancelDrag();
  }, [open]);

  /**
   * 手指下拉关闭：整张弹层都是热区，不用再够到顶上那根横条。
   *
   * 走原生 touch 监听而不是 pointer：列表要能正常滚，热区不能 touch-action:none，
   * 而那样的话浏览器一旦把手势认作滚动就会发 pointercancel，拖到一半就断了。
   * 这里在第一个 touchmove 就做决定，要接管就立刻 preventDefault（必须非被动监听，
   * React 的 onTouchMove 挂在根上是被动的，拦不住），浏览器的滚动根本起不来。
   *
   * 什么时候接管：往下拉，并且——起手不在可滚的区域（行列表、竖栏）里，或那块已经在顶上。
   * 滚到一半时往下拉＝往回滚，照旧交给它；往上推、横向划一律不管。
   */
  useEffect(() => {
    const el = sheetRef.current;
    if (!el) return;
    /** 超过这么多才下结论。要小于浏览器自己的触摸容差（Android Chrome 约 15px），抢在它前面 */
    const DECIDE_PX = 4;
    let t: { x0: number; y0: number; scroller: HTMLElement | null; mode: 'undecided' | 'drag' | 'pass' } | null = null;
    // 拖过之后松手，浏览器可能还会补一个 click 落在起手那一行上 —— 那会把动作加进去。
    // 这个 click 只会紧跟在 touchend 后面到；限时作废，免得没来的时候把下一次正常点击吞掉。
    let swallowClick = false;
    let swallowTimer: number | undefined;

    const onStart = (e: TouchEvent) => {
      swallowClick = false;
      if (!openRef.current || e.touches.length !== 1) {
        if (t?.mode === 'drag') cancelDrag();
        t = null;
        return;
      }
      const target = e.target as Node;
      const scroller = resultsRef.current?.contains(target) ? resultsRef.current : railRef.current?.contains(target) ? railRef.current : null;
      t = { x0: e.touches[0].clientX, y0: e.touches[0].clientY, scroller, mode: 'undecided' };
    };
    const onMove = (e: TouchEvent) => {
      if (!t || t.mode === 'pass') return;
      if (e.touches.length !== 1) {
        if (t.mode === 'drag') cancelDrag();
        t = null;
        return;
      }
      const dx = e.touches[0].clientX - t.x0;
      const dy = e.touches[0].clientY - t.y0;
      if (t.mode === 'undecided') {
        if (Math.abs(dx) < DECIDE_PX && Math.abs(dy) < DECIDE_PX) return;
        const atTop = (t.scroller?.scrollTop ?? 0) <= 0;
        if (dy > 0 && Math.abs(dy) > Math.abs(dx) && atTop) {
          t.mode = 'drag';
          // 从这一刻起的位移才算，免得一接管就跳 4px
          t.y0 = e.touches[0].clientY;
          dragRef.current = { startY: t.y0, y: 0 };
          el.style.transition = 'none';
          // 输入框里起手往下拉：先收键盘，否则弹层在键盘上面被拖着走
          (document.activeElement as HTMLElement | null)?.blur?.();
        } else {
          t.mode = 'pass';
          return;
        }
      }
      e.preventDefault();
      const d = dragRef.current;
      if (!d) return;
      d.y = Math.max(0, e.touches[0].clientY - d.startY);
      el.style.transform = `translateY(${d.y}px)`;
    };
    const onEnd = () => {
      if (t?.mode === 'drag') {
        if ((dragRef.current?.y ?? 0) > DECIDE_PX) {
          swallowClick = true;
          window.clearTimeout(swallowTimer);
          swallowTimer = window.setTimeout(() => (swallowClick = false), 400);
        }
        dragEndRef.current();
      }
      t = null;
    };
    const onCancel = () => {
      if (t?.mode === 'drag') cancelDrag();
      t = null;
    };
    const onClickCapture = (e: MouseEvent) => {
      if (!swallowClick) return;
      swallowClick = false;
      e.stopPropagation();
      e.preventDefault();
    };

    el.addEventListener('touchstart', onStart, { passive: true });
    el.addEventListener('touchmove', onMove, { passive: false });
    el.addEventListener('touchend', onEnd);
    el.addEventListener('touchcancel', onCancel);
    el.addEventListener('click', onClickCapture, true);
    return () => {
      el.removeEventListener('touchstart', onStart);
      el.removeEventListener('touchmove', onMove);
      el.removeEventListener('touchend', onEnd);
      el.removeEventListener('touchcancel', onCancel);
      el.removeEventListener('click', onClickCapture, true);
      window.clearTimeout(swallowTimer);
    };
  }, []);

  // 打开：清搜索词、结果滚回顶部；关闭：收键盘、退出整理、收掉所有面板
  useEffect(() => {
    if (open) {
      setQuery('');
      // 选过部位 → 部位栏直接落在那一格。器材筛选一并清掉：带着上次的器材
      // 进来，「胸部」下面可能只剩两三个动作，看起来像动作库不全。
      if (focusPart) {
        setAxis({ kind: 'part', v: focusPart });
        setEquips(new Set());
      }
      if (resultsRef.current) resultsRef.current.scrollTop = 0;
      if (libraryOnly) setArranging(true);
    } else {
      searchInputRef.current?.blur();
      setMenuFor(null);
      setArranging(false);
      setEditParts(undefined);
      setEquipList(false);
      setEquipMenu(null);
      setEquipOpen(false);
    }
  }, [open]);

  const kbOpen = inset > 0;

  // 弹层打开时锁定背景滚动
  useScrollLock(open);

  // 部位横滑：选中的那颗滚进可见
  useEffect(() => {
    const sc = partScrollRef.current;
    const on = sc?.querySelector<HTMLElement>('[data-on="1"]');
    if (!sc || !on) return;
    const l = on.offsetLeft - 16;
    const r = on.offsetLeft + on.offsetWidth - sc.clientWidth + 16;
    if (sc.scrollLeft > l) sc.scrollLeft = l;
    else if (sc.scrollLeft < r) sc.scrollLeft = r;
  }, [axis, arranging]);

  // ===== 排序：「全部」页的收藏 / 最近两组；各部位组内见 browseRank =====
  // 只按 hook 的口径算「在搜」：只打了撇号时归一化后是空的，不能把整库当搜索结果、还给出「新建「'」」（C104）
  const q = searching ? query.trim() : '';
  const { starredGroup, recentGroup, flatGroup, rank } = useMemo(() => {
    const starScore = new Map<string, number>(Object.entries(starredExercises).map(([k, v]) => [k.toLowerCase(), Number(v ?? 0)]));
    const recentIdx = new Map<string, number>(recentExerciseNames.map((n, i) => [n.toLowerCase(), i]));
    const keyOf = (ex: ExerciseDefinition) => resolveName(ex.name[lang]).toLowerCase();

    if (q) {
      // 搜索：拉平，按匹配分 + 常用 / 最近加权排序
      const boost = (ex: ExerciseDefinition) => (starScore.has(keyOf(ex)) ? 15 : 0) + (recentIdx.has(keyOf(ex)) ? 8 : 0);
      const flat = [...results].sort((a, b) => b.score + boost(b.ex) - (a.score + boost(a.ex))).map(r => r.ex);
      return { starredGroup: [], recentGroup: [], flatGroup: flat, rank: new Map<string, number>() };
    }
    const starred: ExerciseDefinition[] = [];
    const recent: ExerciseDefinition[] = [];
    for (const { ex } of results) {
      const key = keyOf(ex);
      if (starScore.has(key)) starred.push(ex);
      else if (recentIdx.has(key)) recent.push(ex);
    }
    starred.sort((a, b) => (starScore.get(keyOf(b)) ?? 0) - (starScore.get(keyOf(a)) ?? 0));
    const seen = new Set<string>();
    const dedupedRecent = recent
      .filter(ex => !seen.has(keyOf(ex)) && !!seen.add(keyOf(ex)))
      .sort((a, b) => (recentIdx.get(keyOf(a)) ?? 0) - (recentIdx.get(keyOf(b)) ?? 0));
    const rank = browseRank<ExerciseDefinition>(
      results.map(r => r.ex),
      ex => starScore.get(keyOf(ex)),
      ex => lastTsById.get(ex.id) ?? 0,
    );
    return { starredGroup: starred, recentGroup: dedupedRecent, flatGroup: [], rank };
  }, [q, results, starredExercises, recentExerciseNames, resolveName, lang, lastTsById]);
  /** 组内顺序：browseRank（旧数据里的手动序号 regionRank 不再读：10-27 起没有写入口，读了就是改不掉的置顶） */
  const byRank = (arr: ExerciseDefinition[]) => [...arr].sort((a, b) => (rank.get(a.id) ?? 0) - (rank.get(b.id) ?? 0));

  // ===== 部位标签（系统部位 + 自建部位按用户排的顺序，再接有氧 / 自由） =====
  const axisChips = useMemo(() => {
    const parts = sortParts([...BODY_PARTS, ...customPartIds]).map(p => ({ kind: 'part' as const, v: p }));
    return [...parts, { kind: 'cat' as const, v: 'CARDIO' }, { kind: 'cat' as const, v: 'FREE' }];
  }, [customPartIds, sortParts]);
  const axisLabel = (chip: { kind: 'part' | 'cat'; v: string }) => {
    if (chip.kind === 'cat') return chip.v === 'CARDIO' ? (isCn ? '有氧' : 'Cardio') : isCn ? '自由' : 'Free';
    return getTagName(chip.v);
  };

  /** 搜索时每个结果命中的做法（做法名对上、动作名对不上的那些） */
  const variantHitOf = useMemo(
    () => new Map(results.filter(r => r.variant).map(r => [r.ex.id, r.variant!] as const)),
    [results],
  );

  // ===== 分组：竖栏的每一项 = 右边的一组 =====
  const exGroups = useMemo<Group[]>(() => {
    // 器材筛选按行的实际器材：母行看动作的，做法行看做法生效的（没设就跟动作走）。
    // results 按「动作 + 各做法」的并集放进来，到这里再按行筛；热身 / 兼练不列做法行，任一做法对得上就列（rowOk）
    const equipOk = (ex: ExerciseDefinition, vid?: string) =>
      arranging || !equips.size || equips.has(attrsOf(ex, vid).equipment.toLowerCase());
    const rowOk = (ex: ExerciseDefinition) => equipOk(ex) || (ex.variants ?? []).some(v => equipOk(ex, v.id));
    const items = (arr: ExerciseDefinition[]): Item[] => arr.filter(rowOk).map(ex => ({ ex }));
    /**
     * 母行 + 缩进在它下面的各个做法行（有别的做法时先是默认做法一行）；
     * elsewhere＝细分组里：做法带的细分是别的组的，落在那一组，这里不重复
     */
    const rows = (arr: ExerciseDefinition[], elsewhere?: (region: string) => boolean): Item[] =>
      arr.flatMap(ex => {
        const mother = equipOk(ex);
        const vs = arranging ? [] : ex.variants ?? [];
        return [
          ...(mother ? [{ ex }] : []),
          ...(mother && vs.length ? [{ ex, std: true, child: true }] : []),
          ...vs.filter(v => !(elsewhere && v.region && elsewhere(v.region)) && equipOk(ex, v.id)).map(v => ({ ex, v, child: mother })),
        ];
      });
    const inResults = new Set(results.map(r => r.ex.id));
    if (q) {
      // 搜索：当前部位的排前面、其他的接在下面。搜中做法名的只列那个做法一行（renderRow 认 variantHitOf）；搜中动作名的照常列母行和各做法
      const hits = (arr: ExerciseDefinition[]): Item[] =>
        arr.flatMap(ex => {
          const hv = variantHitOf.get(ex.id);
          if (!hv) return rows([ex]);
          return equipOk(ex, hv.id) ? [{ ex }] : [];
        });
      const here = axis ? flatGroup.filter(ex => matchAxis(ex, axis)) : flatGroup;
      const rest = axis ? flatGroup.filter(ex => !matchAxis(ex, axis)) : [];
      const title = axis ? axisLabel(axis) : isCn ? '搜索结果' : 'Results';
      return [
        { key: 'here', title, items: hits(here) },
        { key: 'rest', title: axis?.kind === 'part' ? (isCn ? '其他部位' : 'Other parts') : isCn ? '其他' : 'Others', items: hits(rest) },
      ];
    }
    if (!axis) {
      if (arranging) {
        return [
          { key: 'nopart', title: isCn ? '未分部位' : 'No part', items: items(noPart.filter(ex => !isWarmOnly(ex))), todo: true },
          {
            key: 'noreg',
            title: isCn ? '未细分' : 'Unassigned',
            items: items(merged.filter(ex => isStrength(ex) && !isWarmOnly(ex) && regionsOf(effectivePart(ex)).length > 0 && !effectiveRegion(ex))),
            todo: true,
          },
          { key: 'deleted', title: isCn ? '已删除' : 'Deleted', items: items(deleted), deleted: true },
        ];
      }
      const train = results.map(r => r.ex).filter(ex => !isWarmOnly(ex));
      return [
        { key: 'star', title: isCn ? '收藏' : 'Starred', items: rows(starredGroup) },
        { key: 'recent', title: isCn ? '最近' : 'Recent', items: rows(recentGroup) },
        { key: 'warm', title: isCn ? '热身' : 'Warm-up', items: items(byRank(results.map(r => r.ex).filter(ex => warmPartsOf(ex).length))), warmAll: true },
        ...axisChips.map(chip => ({
          key: chip.kind + chip.v,
          title: axisLabel(chip),
          items: rows(byRank(train.filter(ex => (chip.kind === 'part' ? (ex.bodyPart || '').toLowerCase() === chip.v.toLowerCase() : (ex.category || 'STRENGTH') === chip.v)))),
        })),
        { key: 'nopart', title: isCn ? '未分部位' : 'No part', items: rows(noPart.filter(ex => inResults.has(ex.id) && !isWarmOnly(ex))) },
      ];
    }
    if (axis.kind === 'cat') return [{ key: 'cat', title: axisLabel(axis), items: rows(byRank(results.map(r => r.ex))) }];

    const part = axis.v;
    const lower = part.toLowerCase();
    const all = results.map(r => r.ex);
    const warm: Group = { key: 'warm', title: isCn ? '热身' : 'Warm-up', items: items(byRank(all.filter(ex => warmPartsOf(ex).includes(lower)))) };
    const train = all.filter(ex => !isWarmOnly(ex) && (ex.bodyPart || '').toLowerCase() === lower);
    const regs = regionsOf(part);
    if (!regs.length) return [warm, { key: 'all', title: axisLabel(axis), items: rows(byRank(train)) }];
    const regIds = new Set(regs.map(r => r.id));
    // 兼练可以来自别的部位（硬拉＝下背主、兼腿后侧和臀）：从整个库里找，器材筛选照样算
    const pool = merged.filter(ex => isStrength(ex) && !isWarmOnly(ex) && rowOk(ex) && (!pickOne || pickOne.allow(ex)));
    return [
      warm,
      ...regs.map(({ id }) => {
        const main = byRank(train.filter(ex => isStrength(ex) && effectiveRegion(ex) === id));
        const mainIds = new Set(main.map(ex => ex.id));
        // 母行在别的组、做法带这个细分的（「高位下拉 · V 把」在中背）：单独一行落在这一组
        const variants = train.flatMap(ex => (mainIds.has(ex.id) ? [] : (ex.variants ?? []).filter(v => v.region === id && equipOk(ex, v.id)).map(v => ({ ex, v }))));
        const also = byRank(pool.filter(ex => effectiveRegions(ex).indexOf(id) > 0));
        return { key: id, title: getTagName(id), region: true, items: [...rows(main, r => r !== id && regIds.has(r)), ...variants, ...also.map(ex => ({ ex, also: true }))] };
      }),
      { key: 'un', title: isCn ? '未细分' : 'Unassigned', items: rows(byRank(train.filter(ex => !isStrength(ex) || !effectiveRegion(ex))), r => regIds.has(r)), todo: true },
    ];
  }, [q, axis, arranging, results, flatGroup, starredGroup, recentGroup, merged, noPart, deleted, axisChips, equips, rank, variantHitOf, attrsOf, regionsOf, effectiveRegion, effectiveRegions, effectivePart, getTagName, isCn, pickOne]);

  /**
   * 「组合」栏（2026-12-11 用户定）：组合是单独的一行，点它整组加进来；动作行永远只加自己，没有「连带」开关。
   * 排在竖栏最下面：部位 / 有氧 / 自由栏只列成员里有这一栏动作的（跨部位的组合两边都出），「全部」列全部；
   * 搜索按组合名或成员（成员在搜索结果里就算）；筛了器材就只留有成员对得上的。
   * 整理态、往现成的组里加、只选一个时没有这一栏。
   */
  const groups = useMemo<Group[]>(() => {
    if (!altCombos?.size || arranging || targetLabel || pickOne) return exGroups;
    const defOf = new Map<string, ExerciseDefinition>(merged.map(ex => [resolveName(ex.name[lang]), ex]));
    const seen = new Set<string>();
    const all: ComboRow[] = [];
    for (const [name, list] of altCombos) {
      const def = defOf.get(name);
      if (!def) continue;
      for (const c of list) {
        if (seen.has(c.workout.id)) continue;
        seen.add(c.workout.id);
        all.push({ c, def, defs: c.workout.exercises.flatMap(e => { const d = defOf.get(e.name); return d ? [d] : []; }) });
      }
    }
    const nq = normalizeSearch(q);
    const found = new Set(results.map(r => r.ex.id));
    const equipOk = (ex: ExerciseDefinition) =>
      equips.has(attrsOf(ex).equipment.toLowerCase()) || (ex.variants ?? []).some(v => equips.has(attrsOf(ex, v.id).equipment.toLowerCase()));
    const combos = all
      .filter(
        r =>
          (q ? normalizeSearch(r.c.ex.altName ?? '').includes(nq) || r.defs.some(d => found.has(d.id)) : !axis || r.defs.some(d => matchAxis(d, axis))) &&
          (!equips.size || r.defs.some(equipOk)),
      )
      .sort((a, b) => b.c.workout.date.localeCompare(a.c.workout.date));
    return combos.length ? [...exGroups, { key: 'combo', title: isCn ? '组合' : 'Combos', items: [], combos }] : exGroups;
  }, [exGroups, altCombos, arranging, targetLabel, pickOne, merged, resolveName, lang, q, results, axis, equips, attrsOf, isCn]);

  // 普通态只列有动作的组；整理态细分空着也列（看得到才知道往哪归）。只选一个时没有热身栏（热身卡定不了目标）
  const visible = groups.filter(g => (g.items.length || g.combos || (arranging && g.region)) && !(pickOne && g.key === 'warm'));
  /** 只选一个：不在动作库里的名字。不按部位、器材筛（它们没有这些），搜索按名字包含 */
  const loose = useMemo(() => {
    if (!pickOne || axis || equips.size) return [];
    const nq = normalizeSearch(q);
    return pickOne.loose.filter(l => !nq || normalizeSearch(l.name).includes(nq)).sort((a, b) => b.lastTs - a.lastTs);
  }, [pickOne, axis, equips, q]);
  // 从「动作库与标签」进来（整理态）落在「全部」：新装时三组待整理都是空的，像动作库是空的。落到第一个部位
  const emptyArrange = arranging && !axis && !q && visible.length === 0;
  useEffect(() => {
    if (emptyArrange && libraryOnly) setAxis({ kind: 'part', v: axisChips[0].v });
  }, [emptyArrange, libraryOnly]);
  const showRail = !q && (arranging || visible.length > 1);
  const totalCount = visible.reduce((n, g) => n + g.items.length + (g.combos?.length ?? 0), 0) + loose.length;

  /**
   * 「新建动作」按眼下停的那一栏预填：部位栏 → 这个部位，竖栏正停在某个细分组就带上那个细分；有氧 / 自由栏 → 那一类。
   * 器材正好只筛了一样就带上它（整理态不按器材筛，不带）。审查 C5。竖栏停在「热身」就标 warm
   */
  const createPreset = () => {
    const equipment = !arranging && equips.size === 1 ? equipIds.find(id => equips.has(id.toLowerCase())) : undefined;
    if (axis?.kind === 'cat') return { category: axis.v, equipment };
    const g = !q ? visible[railOn] : undefined;
    const warm = g?.key === 'warm' || undefined;
    if (axis?.kind !== 'part') return equipment || warm ? { equipment, warm } : undefined;
    return { bodyPart: axis.v, regions: g?.region ? [g.key] : undefined, equipment, warm };
  };
  // 按整个动作库查，和保存时同一口径（被器材挡住的同名动作也算「已有」，C99）。
  // 撞上删掉的、并入孤儿的照给「新建」：保存时是把它恢复出来
  const clash = q ? nameClashOf(q) : null;
  const hasExactMatch =
    !!clash &&
    !mergeOverride(clash.def, exerciseOverrides[clash.def.id]).hidden &&
    !orphanMerges.some(d => [d.name.cn, d.name.en, ...(d.aliases ?? [])].some(n => normalizeName(n) === normalizeName(q)));
  const selectedEquipNames = equipIds.filter(id => equips.has(id.toLowerCase())).map(getTagName).filter(Boolean);

  // ===== 添加 =====
  /** 450ms 内同一行的第二击不算（防误触）；算数的那一击震一下 */
  const tapOnce = (tapKey: string) => {
    const now = Date.now();
    if (lastPickRef.current.id === tapKey && now - lastPickRef.current.t < 450) return false;
    lastPickRef.current = { id: tapKey, t: now };
    haptic(H.pick);
    return true;
  };
  const inkMark = (row: HTMLElement | undefined) => {
    if (!row) return;
    // remove → offsetWidth → add 的强制重排触发法保留（写得对，能重放同一条动画）
    row.classList.remove('anim-ink-mark');
    void row.offsetWidth;
    row.classList.add('anim-ink-mark');
  };
  const handlePick = (ex: ExerciseDefinition, variantId: string | undefined, warm: boolean) => {
    // '' ＝点的是默认做法那一行
    const pickKey = variantId === undefined ? ex.id : `${ex.id}::${variantId}`;
    if (!tapOnce(`${pickKey}${warm ? '|warm' : ''}`)) return;
    onPickExercise(ex, variantId, undefined, warm);
    inkMark(rowRefs.current.get(pickKey));
  };
  /**
   * 点组合行：整组加进来。「自己」挑本场还没有的第一个成员 —— 本场已有的单卡由添加入口并进这个组，
   * 拿它当「自己」会再建一张重复的。成员带的做法在动作库里删了就不指定（按上一次）
   */
  const pickCombo = ({ c, def, defs }: ComboRow, row: HTMLElement) => {
    if (swallowed() || !tapOnce(`combo|${c.workout.id}`)) return;
    const fresh = defs.find(d => !addedCounts[resolveName(d.name[lang]).toLowerCase()]) ?? def;
    const self = c.workout.exercises.find(e => e.name === resolveName(fresh.name[lang])) ?? c.ex;
    const vid = self.variantId;
    onPickExercise(fresh, vid && !(fresh.variants ?? []).some(v => v.id === vid) ? undefined : vid, { ...c, ex: self }, false);
    inkMark(row);
  };

  // B3（2026-10-11）：普通态换部位 → 告诉工作台（训练名还是「练胸」这种自动填的就跟着改）
  useEffect(() => {
    if (!open || arranging || !axis || axis.kind !== 'part') return;
    onPartChange?.(axis.v);
  }, [axis, open, arranging]);

  /** 打开动作面板：先收起 toast（它会盖住面板底部的「删除」） */
  const openActionPanel = (id: string) => {
    dismissToasts();
    setMenuFor(id);
  };
  const swallowed = () => takeSwallow(longPressSwallow.current, performance.now(), 450);

  const toggleArranging = () => {
    if (arranging && libraryOnly) {
      onClose();
      return;
    }
    setArranging(a => !a);
    setEquipOpen(false);
    if (resultsRef.current) resultsRef.current.scrollTop = 0;
  };

  // ===== 行 =====
  const bindItemRef = (id: string) => (el: HTMLElement | null) => {
    if (el) rowRefs.current.set(id, el);
    else rowRefs.current.delete(id);
  };
  const isStarredName = (name: string) => Object.keys(starredExercises).some(k => k.toLowerCase() === name.toLowerCase());
  const equipOf = (ex: ExerciseDefinition, vid?: string) => {
    const icon = equipIconOf(attrsOf(ex, vid));
    // 2026-10-22：悍马卧推在动作库里是插销，在 fit4less 改成了挂片，图标原来还画成插销
    if (!gym || (icon !== 'stack' && icon !== 'plate')) return icon;
    const k = appPrefs.gymKinds[`${gym}|${ex.id}|${vid ?? ''}`];
    return k === 'pin' ? 'stack' : k === 'loaded' ? 'plate' : icon;
  };
  /** 整理态 / 搜索的小灰字：它现在归在哪（主细分 · 兼 … · 热身 …），没归的标出来 */
  const classLine = (ex: ExerciseDefinition): React.ReactNode => {
    const warm = (ex.warmParts ?? []).length ? `${isCn ? '热身' : 'Warm-up'} · ${(ex.warmParts ?? []).map(getTagName).join(' ')}` : '';
    if (isWarmOnly(ex)) return warm;
    const part = effectivePart(ex);
    const tail = warm ? ` · ${warm}` : '';
    if (!part) return isStrength(ex) ? <><span className="text-warning font-semibold">{isCn ? '未分部位' : 'No part'}</span>{tail}</> : axisLabel({ kind: 'cat', v: ex.category || 'FREE' });
    const regs = effectiveRegions(ex);
    if (!regionsOf(part).length || !isStrength(ex)) return getTagName(part) + tail;
    if (!regs.length) return <>{getTagName(part)} · <span className="text-warning font-semibold">{isCn ? '未细分' : 'Unassigned'}</span>{tail}</>;
    const [main, ...rest] = regs;
    return (
      <>
        <span className="text-secondary font-semibold">{getTagName(main)}</span>
        {rest.length > 0 && ` · ${isCn ? '兼' : 'also'} ${rest.map(getTagName).join(' ')}`}
        {tail}
      </>
    );
  };
  const lastLine = (ex: ExerciseDefinition, vid?: string) => {
    const last = lastOf(ex, vid);
    if (!last) return isCn ? '还没练过' : 'Never done';
    const { session: s } = last;
    // 母行不分做法：上次是哪个做法就写出来（点下去带的就是它）
    const vName = !vid && last.variantId ? variantLabel(s.exercise) : '';
    // 挑哪一组、怎么写同刊末页「比上次」：平板支撑写撑了多久、有氧写「30:00 5 km」，不再一律写最重那组的重量 × 次数
    const metrics = getActiveMetrics(ex.name[lang]);
    const best = bestSetIn(s.cards, s.signed, metrics);
    const set = best ? bestSetText(best, metrics, unit, s.signed, isCn, lang) : s.top ? formatSet(s.top, unit, s.signed, isCn, metrics.includes('weight')) : '';
    const head = [vName, set].filter(Boolean).join(' ');
    return isCn ? `上次 ${head ? `${head} · ` : ''}${agoLabel(s.ts, isCn)}` : `${head ? `${head} · ` : ''}${agoHead(s.ts, isCn)}`;
  };

  /** 默认做法的 ×N：App 按动作数全部卡片（含各做法），减掉各做法自己的。没有别的做法的动作，母行写的就是它 */
  const stdCount = (ex: ExerciseDefinition, key: string) =>
    (addedCounts[key] || 0) - (ex.variants ?? []).reduce((n, v) => n + (addedCounts[`${key}::${v.id}`] || 0), 0);

  const renderRow = (it: Item, g: Group) => {
    const { ex, also } = it;
    const baseName = resolveName(ex.name[lang]);
    // 搜的是做法名（「宽握」）：这一行就是那个做法，点它加的也是那个做法（审查 A13）
    const v = it.v ?? (q && !it.std ? variantHitOf.get(ex.id) : undefined);
    // 默认做法那一行：''（指定默认）；母行：undefined（按上一次的做法）
    const vid = it.std ? '' : v?.id;
    const key = baseName.toLowerCase();
    const pickKey = vid === undefined ? ex.id : `${ex.id}::${vid}`;
    // 母行下面挂着做法行时，母行的 ×N 写全部做法加起来的
    const hasKids = !it.v && !it.std && !arranging && (ex.variants ?? []).length > 0;
    // 只选一个：✓ 标在绑着的那个做法行上；母行只在没有做法行时才是它
    const isCurrent = !!pickOne?.current && !hasKids && pickOne.current === `${ex.id}|${vid ?? ''}`;
    const meta = arranging || q
      ? classLine(ex)
      : g.warmAll
        ? `${isCn ? '挂在' : 'For'} ${(ex.warmParts ?? []).map(getTagName).join(' · ')}`
        : // 热身栏的行加的是热身卡，底稿抄上一次的热身：不写正式组的「上次 80 × 5」
          g.key === 'warm'
          ? classLine(ex)
          : lastLine(ex, vid);
    return (
        <PickerRow
          key={`${g.key}:${pickKey}${also ? ':also' : ''}`}
          name={baseName}
          sub={it.std ? standardNameOf(baseName) : v?.name}
          child={it.child}
          isStarred={vid === undefined && !g.deleted && isStarredName(baseName)}
          also={also}
          equip={equipOf(ex, vid || undefined)}
          meta={g.deleted ? (isCn ? '已删除' : 'Deleted') : meta}
          right={g.deleted ? 'restore' : pickOne ? (isCurrent ? 'on' : 'more') : arranging ? 'more' : 'add'}
          added={vid ? addedCounts[`${key}::${vid}`] || 0 : hasKids ? addedCounts[key] || 0 : stdCount(ex, key)}
          isCn={isCn}
          bindRef={bindItemRef(pickKey)}
          onPick={() => {
            if (swallowed()) return;
            if (g.deleted) {
              restoreLibraryExercise(ex.id);
              haptic(H.tap);
              return;
            }
            if (arranging) {
              openActionPanel(ex.id);
              return;
            }
            handlePick(ex, vid, g.key === 'warm');
          }}
          onLongPress={
            arranging || g.deleted || pickOne
              ? undefined
              : () => {
                  armSwallow(longPressSwallow.current, performance.now());
                  openActionPanel(ex.id);
                }
          }
        />
    );
  };

  /** 「组合」栏的一行：组合名 + 成员一行（太多截断）。同名成员（左右分记）写明做法 */
  const renderCombo = (row: ComboRow) => {
    const { c } = row;
    const names = c.workout.exercises.map(e => e.name);
    const label = (e: Exercise) =>
      names.indexOf(e.name) === names.lastIndexOf(e.name) ? e.name : `${e.name}（${e.variantName || (isCn ? '标准' : 'Standard')}）`;
    return (
      <button
        key={c.workout.id}
        type="button"
        className="picker-row select-none"
        onClick={e => pickCombo(row, e.currentTarget)}
        onContextMenu={e => e.preventDefault()}
        data-testid="picker-combo-row"
      >
        <span className="picker-row-ico" aria-hidden>
          <Layers size={15} className="text-tertiary" />
        </span>
        <span className="picker-row-mid">
          <span className="picker-row-name">{c.ex.altName}</span>
          <span className="picker-row-meta">{c.workout.exercises.map(label).join(' · ')}</span>
        </span>
        <span className="picker-row-add">
          <Plus size={18} strokeWidth={2} />
        </span>
      </button>
    );
  };

  /** 一组：吸顶的小灰字标题 + 行块；兼练收在组尾一行，点开才铺 */
  const renderGroup = (g: Group, i: number) => {
    const main = g.items.filter(it => !it.also);
    const also = g.items.filter(it => it.also);
    const openKey = `${axis?.v ?? ''}|${g.key}`;
    const alsoShown = alsoOpen.has(openKey);
    return (
      <section key={g.key} data-sec={i}>
        <h3 className="picker-lbl">
          {g.title}
          <i>{g.combos?.length ?? main.length}</i>
        </h3>
        <div className="picker-block">
          {main.map(it => renderRow(it, g))}
          {g.combos?.map(renderCombo)}
          {!g.items.length && !g.combos && <div className="picker-none">{isCn ? '空' : 'Empty'}</div>}
          {also.length > 0 && (
            <button
              type="button"
              className="picker-also-tog"
              aria-expanded={alsoShown}
              onClick={() =>
                setAlsoOpen(s => {
                  const n = new Set(s);
                  if (n.has(openKey)) n.delete(openKey);
                  else n.add(openKey);
                  return n;
                })
              }
              data-testid="picker-also-toggle"
            >
              {isCn ? '兼练' : 'Also'} <i>{also.length}</i>
              <span>{alsoShown ? (isCn ? '收起' : 'Hide') : also.map(it => resolveName(it.ex.name[lang])).join(' · ')}</span>
              <ChevronDown size={14} className={`flex-shrink-0 transition-transform ${alsoShown ? 'rotate-180' : ''}`} />
            </button>
          )}
          {alsoShown && also.map(it => renderRow(it, g))}
        </div>
      </section>
    );
  };

  // ===== 竖栏：跟着右边滚动亮当前组；点了跳到那组 =====
  const [railOn, setRailOn] = useState(0);
  /**
   * 点竖栏跳过去的那一组：手指再去滚列表之前，亮的就是它，不按滚动位置算。
   * 靠后的短组（腿部的「小腿」）滚不到顶，列表先到底了，按位置算亮的是最后一组，看着像点不动（2026-12-03 用户报）
   */
  const railPinRef = useRef<number | null>(null);
  const unpinRail = () => {
    railPinRef.current = null;
  };
  const syncRail = () => {
    const list = resultsRef.current;
    if (!list || railPinRef.current !== null) return;
    const secs = [...list.querySelectorAll<HTMLElement>('section[data-sec]')];
    if (!secs.length) return;
    let cur = 0;
    secs.forEach((s, i) => {
      if (s.offsetTop - list.offsetTop <= list.scrollTop + 4) cur = i;
    });
    if (list.scrollTop > 0 && list.scrollTop + list.clientHeight >= list.scrollHeight - 2) cur = secs.length - 1;
    setRailOn(cur);
  };
  useEffect(() => {
    unpinRail();
    setRailOn(0);
  }, [axis, arranging, q]);
  useEffect(() => {
    railRef.current?.querySelector<HTMLElement>(`[data-rail="${railOn}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [railOn]);
  const jumpTo = (i: number) => {
    const list = resultsRef.current;
    const s = list?.querySelector<HTMLElement>(`section[data-sec="${i}"]`);
    if (!list || !s) return;
    railPinRef.current = i;
    setRailOn(i);
    // 硬切（2026-12-03 用户定）：平滑滚动的时长跟着距离走，组多了要等；位置感靠竖栏亮的那一格，不靠动画
    list.scrollTop = s.offsetTop - list.offsetTop;
  };
  const addedIn = (g: Group) =>
    g.items.reduce((n, it) => {
      // 默认做法那一行和母行是同一批卡，只数一次
      if (it.also || it.std) return n;
      const key = resolveName(it.ex.name[lang]).toLowerCase();
      return n + (it.v ? addedCounts[`${key}::${it.v.id}`] || 0 : stdCount(it.ex, key));
    }, 0);
  /** 竖栏的分隔线：全部里「热身 | 各部位」之间、部位里「热身 | 各细分」之间、未细分之前、组合之前 */
  const sepBefore = (g: Group, i: number) =>
    i > 0 && (g.key === 'un' || g.key === 'nopart' || g.key === 'combo' || (axis ? visible[i - 1].key === 'warm' : g.key === axisChips[0].kind + axisChips[0].v));

  const tabCls = (on: boolean) =>
    `relative flex-shrink-0 min-h-[40px] px-3 text-small whitespace-nowrap flex items-center gap-1 transition-colors ${
      on ? 'text-accent font-bold' : 'text-secondary font-medium active:text-primary'
    }`;
  const tabBar = (on: boolean) => (on ? <span className="absolute left-2 right-2 bottom-0 h-[2px] rounded-full bg-accent" aria-hidden /> : null);
  const addedInPart = (part: string) => {
    const lower = part.toLowerCase();
    return merged.reduce((n, ex) => {
      if ((ex.bodyPart || '').toLowerCase() !== lower && !warmPartsOf(ex).includes(lower)) return n;
      return n + (addedCounts[resolveName(ex.name[lang]).toLowerCase()] || 0);
    }, 0);
  };

  /** 部位标签（普通态：0 结果的隐藏，已选中的除外；整理态：全部列出） */
  const renderAxisChips = () =>
    axisChips.map(chip => {
      const on = axis !== null && axis.kind === chip.kind && axis.v === chip.v;
      const availKey = chip.kind === 'part' ? 'part:' + chip.v.toLowerCase() : 'cat:' + chip.v;
      if (!arranging && !on && !axisAvailable.has(availKey)) return null;
      // 只选一个：有氧定不了力量目标，这一栏点进去是空的
      if (pickOne && chip.kind === 'cat' && chip.v === 'CARDIO') return null;
      const label = axisLabel(chip);
      if (!label) return null;
      const n = !arranging && chip.kind === 'part' ? addedInPart(chip.v) : 0;
      return (
        <button
          key={chip.kind + chip.v}
          type="button"
          aria-pressed={on}
          data-on={on ? '1' : undefined}
          // 再点一下已选中的部位什么都不做（审查 B7）：原来会取消筛选、整个列表一跳，多半是手滑
          onClick={() => !on && setAxis({ kind: chip.kind, v: chip.v })}
          className={tabCls(on)}
        >
          {label}
          {n > 0 && <sup className="text-micro font-bold tabular-nums text-accent">{n}</sup>}
          {tabBar(on)}
        </button>
      );
    });

  /** 器材筛选：等宽格，多选，带联动计数，0 的隐藏 */
  const equipChips = () =>
    equipIds.map(id => {
      const n = equipCounts.get(id) ?? 0;
      const on = equips.has(id.toLowerCase());
      if (n === 0 && !on) return null;
      const label = getTagName(id);
      if (!label) return null;
      return (
        <button
          key={id}
          type="button"
          aria-pressed={on}
          onClick={() => {
            const next = new Set(equips);
            const key = id.toLowerCase();
            if (next.has(key)) next.delete(key);
            else next.add(key);
            setEquips(next);
          }}
          className={`min-h-[40px] px-1.5 py-1 rounded-control text-xs font-bold leading-tight flex flex-col items-center justify-center transition-colors ${
            on ? 'bg-accent-soft text-accent' : 'bg-inset text-secondary'
          }`}
        >
          <span className="break-words text-center">{label}</span>
          <span className={`text-micro font-semibold tabular-nums ${on ? 'text-accent' : 'text-tertiary'}`}>{n}</span>
        </button>
      );
    });

  /**
   * 器材表（整理态搜索行下面的「编辑器材」）：一行一件：名字 · 阻力 · 用到它的动作数。
   * 内置器材的阻力锁定（行内带锁）；点任一行打开器材面板（改名 / 自建的改阻力、并入另一件、删除），末行新建。
   * 下面一节「配件」：龙门架上挂的绳、直杆这类，动作 / 做法上可选；不影响重量。
   * 再下面「做法名」：各个动作下手打的做法名。点一个改名（改成已有的名字就在各个动作里合成一个），或转成配件。
   */
  /**
   * 自建器材还没设过阻力（阻力功能之前建的老器材）：用它的动作按「不计重」算、只显示裸数，
   * 列表和面板里标黄「未设阻力」，别显示成像是选过的「不计重」
   */
  /**
   * 用到某件器材 / 配件 / 某个做法名的是哪些动作（2026-12-08 用户要的：只有个数，看不出是哪些）：
   * 一行一个「动作 · 做法」，动作本身用到的不带做法。点一行关掉器材表、打开那个动作的动作面板，找出来就能就地改。
   */
  const usedBy = (hit: (ex: ExerciseDefinition, v?: ExerciseVariant) => boolean) =>
    merged.flatMap(ex => [...(hit(ex) ? [{ ex, v: undefined as ExerciseVariant | undefined }] : []), ...(ex.variants ?? []).filter(v => hit(ex, v)).map(v => ({ ex, v }))]);
  const usedByGear = (id: string, field: 'equipment' | 'attachment') => {
    const lower = id.toLowerCase();
    return usedBy((ex, v) =>
      field === 'attachment'
        ? (v ? v.attachment : ex.attachment) === id
        : ((v ? variantAttrs(v)?.equipment : ex.equipment) ?? '').toLowerCase() === lower,
    );
  };
  const renderUsedBy = (rows: { ex: ExerciseDefinition; v?: ExerciseVariant }[]) => (
    <div className="pt-1 space-y-1.5" data-testid="used-by">
      <p className="px-2 text-label text-secondary">
        {/* 数的是动作（同一个动作两个做法都在用算一个），和列表行上的「n 个动作」对得上 */}
        {isCn ? `在用的动作 · ${new Set(rows.map(r => r.ex.id)).size}` : `Used by · ${new Set(rows.map(r => r.ex.id)).size}`}
      </p>
      {rows.length ? (
        <div className="rounded-card border border-divider bg-card divide-y divide-divider overflow-hidden">
          {rows.map(({ ex, v }) => (
            <button
              key={`${ex.id}|${v?.id ?? ''}`}
              type="button"
              onClick={() => {
                setEquipMenu(null);
                setNameMenu(null);
                setEquipList(false);
                setMenuFor(ex.id);
              }}
              className="w-full min-h-[44px] px-3.5 flex items-center gap-2 text-left active:bg-card-hover"
              data-testid="used-by-row"
            >
              <span className="min-w-0 truncate text-small font-semibold text-primary">{resolveName(ex.name[lang])}</span>
              {v && (
                <span className="min-w-0 truncate text-xs text-secondary">
                  · {v.name || getTagName(v.attachment || v.equipment || '')}
                </span>
              )}
              <ChevronRight size={15} className="ml-auto flex-shrink-0 text-tertiary" />
            </button>
          ))}
        </div>
      ) : (
        <p className="px-2 text-xs text-tertiary">{isCn ? '还没有动作在用' : 'Not used yet'}</p>
      )}
    </div>
  );

  const resUnset = (id: string) =>
    /^ct_/i.test(id) && !customTags.find(t => t.category === 'equipment' && t.id.toLowerCase() === id.toLowerCase())?.resistance;
  const renderEquipList = () => (
    <div className="absolute inset-0 z-10 bg-scrim flex items-end sm:items-center justify-center anim-fade" onClick={() => setEquipList(false)} data-testid="arrange-equip">
      <div
        className="bg-inset border-t sm:border border-divider w-full sm:max-w-sm max-h-[88%] overflow-y-auto rounded-t-sheet sm:rounded-card p-4 space-y-2.5 shadow-overlay"
        style={{ paddingBottom: 'calc(1rem + env(safe-area-inset-bottom))' }}
        onClick={e => e.stopPropagation()}
      >
        <p className="px-1 pb-1 text-small font-semibold text-primary">{isCn ? '器材' : 'Gear'}</p>
        <div className="rounded-card border border-divider bg-card divide-y divide-divider overflow-hidden">
          {equipIds.map(id => {
            const label = getTagName(id);
            if (!label) return null;
            const n = merged.filter(ex => equipmentsOf(ex).includes(id.toLowerCase())).length;
            const res = defaultResistance(id, customTags);
            const locked = !resistanceSelectable(id);
            return (
              <button
                key={id}
                type="button"
                onClick={() => setEquipMenu({ id })}
                className="w-full min-h-[44px] px-3.5 flex items-center gap-3 text-left active:bg-card-hover"
                data-testid="equip-row"
              >
                <span className="flex-shrink-0 max-w-[55%] truncate text-small font-semibold text-primary">{label}</span>
                <span className="flex-1 min-w-0 truncate text-xs text-secondary flex items-center gap-1">
                  {resUnset(id) ? (
                    <span className="text-warning font-semibold">{isCn ? '未设阻力' : 'Load not set'}</span>
                  ) : (
                    RESISTANCE_NAMES[res][isCn ? 'cn' : 'en']
                  )}
                  {locked && <Lock size={11} className="flex-shrink-0 text-tertiary" aria-label={isCn ? '随器材' : 'Set by gear'} />}
                </span>
                <span className="flex-shrink-0 text-xs tabular-nums text-tertiary">{n ? (isCn ? `${n} 个动作` : `${n} ex.`) : '—'}</span>
                <ChevronRight size={15} className="flex-shrink-0 text-tertiary" />
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => {
              setNewEquipRes('none');
              setEquipMenu({ id: '' });
            }}
            aria-label={isCn ? '新建器材' : 'New gear'}
            className="w-full min-h-[44px] px-3.5 flex items-center gap-2 text-small font-bold text-accent active:bg-card-hover"
          >
            <Plus size={14} strokeWidth={2.5} />
            {isCn ? '新建器材' : 'New gear'}
          </button>
        </div>
        <p className="px-1 pt-2 pb-1 text-small font-semibold text-primary">
          {isCn ? '配件' : 'Attachments'}
          <span className="block text-xs font-medium text-tertiary">
            {isCn ? '挂在器材上的绳、直杆、曲杆这类。动作和做法上可以不选，不影响重量。' : 'Ropes, bars and handles. Optional; they never change the load.'}
          </span>
        </p>
        <div className="rounded-card border border-divider bg-card divide-y divide-divider overflow-hidden" data-testid="attachment-list">
          {attachmentIds.map(id => {
            const label = getTagName(id);
            if (!label) return null;
            const n = merged.filter(ex => ex.attachment === id || (ex.variants ?? []).some(v => v.attachment === id)).length;
            return (
              <button
                key={id}
                type="button"
                onClick={() => setEquipMenu({ id, kind: 'attachment' })}
                className="w-full min-h-[44px] px-3.5 flex items-center gap-3 text-left active:bg-card-hover"
                data-testid="attachment-row"
              >
                <span className="flex-1 min-w-0 truncate text-small font-semibold text-primary">{label}</span>
                <span className="flex-shrink-0 text-xs tabular-nums text-tertiary">{n ? (isCn ? `${n} 个动作` : `${n} ex.`) : '—'}</span>
                <ChevronRight size={15} className="flex-shrink-0 text-tertiary" />
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => setEquipMenu({ id: '', kind: 'attachment' })}
            className="w-full min-h-[44px] px-3.5 flex items-center gap-2 text-small font-bold text-accent active:bg-card-hover"
          >
            <Plus size={14} strokeWidth={2.5} />
            {isCn ? '新建配件' : 'New attachment'}
          </button>
        </div>
        {namedVariants.length > 0 && (
          <div className="rounded-card border border-divider bg-card divide-y divide-divider overflow-hidden" data-testid="equip-from-names">
            <button
              type="button"
              onClick={() => setNamesOpen(o => !o)}
              aria-expanded={namesOpen}
              className="w-full min-h-[44px] px-3.5 flex items-center gap-2 text-left text-small font-semibold text-secondary active:bg-card-hover"
            >
              <span className="flex-1">{isCn ? '做法名' : 'Variant names'}</span>
              <ChevronDown size={15} className={`text-tertiary ${namesOpen ? 'rotate-180' : ''}`} />
            </button>
            {namesOpen && (
              <>
                <p className="px-3.5 py-2 text-xs text-tertiary">
                  {isCn
                    ? '各个动作里起的做法名。点一个可以改名：改成已有的名字，两个就合成一个，记录跟着过去。杆子、把手这类可以转成配件。'
                    : 'Names you gave variants. Rename one; renaming to an existing name merges them. Bars and handles can become attachments.'}
                </p>
                {namedVariants.map(nv => (
                  <button
                    key={nv.name}
                    type="button"
                    onClick={() => setNameMenu(nv.name)}
                    className="w-full min-h-[44px] px-3.5 flex items-center gap-3 text-left active:bg-card-hover"
                    data-testid="equip-from-name"
                  >
                    <span className="flex-1 min-w-0 truncate text-small font-semibold text-primary">{nv.name}</span>
                    <span className="flex-shrink-0 text-xs tabular-nums text-tertiary">
                      {isCn ? `${nv.uses.length} 个做法` : `${nv.uses.length} ${plural(nv.uses.length, 'variant')}`}
                    </span>
                    <ChevronRight size={15} className="flex-shrink-0 text-tertiary" />
                  </button>
                ))}
              </>
            )}
          </div>
        )}
        <button
          type="button"
          onClick={() => setEquipList(false)}
          className="w-full min-h-[48px] px-4 rounded-card text-small font-bold text-secondary flex items-center justify-center active:bg-card-hover transition-colors"
        >
          {isCn ? '完成' : 'Done'}
        </button>
      </div>
    </div>
  );

  const menuEx = menuFor ? byId.get(menuFor) : undefined;
  const countPart = (id: string) => {
    const lower = id.toLowerCase();
    return merged.filter(ex => (ex.bodyPart || '').toLowerCase() === lower || warmPartsOf(ex).includes(lower)).length;
  };
  const countRegion = (id: string) => merged.filter(ex => effectiveRegions(ex).includes(id)).length;

  return (
    <div className={`fixed inset-0 ${layer === 'modal-2' ? 'z-modal-2' : 'z-sheet'} ${open ? '' : 'pointer-events-none'}`} aria-hidden={!open}>
      {/* 蒙层 */}
      <div className={`absolute inset-0 bg-scrim transition-opacity duration-base ease-paper ${open ? 'opacity-100' : 'opacity-0'}`} onClick={onClose} />

      {/* 弹层 */}
      <section
        ref={sheetRef}
        className={`absolute inset-x-0 mx-auto max-w-2xl bg-base border-t border-divider rounded-t-sheet shadow-page flex flex-col overflow-hidden transition-transform ease-out ${
          open ? 'translate-y-0' : 'translate-y-[103%]'
        }`}
        style={{ transitionDuration: `${SLIDE_MS}ms`, bottom: inset, height: '90dvh', maxHeight: `max(300px, calc(100dvh - ${inset + 44}px))` }}
        aria-label={pickOne ? pickOne.title : isCn ? '添加动作' : 'Add exercise'}
        data-testid="picker-sheet"
        onPointerDownCapture={() => disarmSwallow(longPressSwallow.current)}
      >
        <div
          className="flex-shrink-0 pt-2.5 pb-1.5 cursor-grab active:cursor-grabbing select-none"
          style={{ touchAction: 'none' }}
          onPointerDown={handleDragStart}
          onPointerMove={handleDragMove}
          onPointerUp={handlePointerEnd}
          onPointerCancel={handlePointerEnd}
        >
          <div className="w-12 h-1.5 rounded-full bg-divider mx-auto" />
        </div>

        {/* 头部：普通态「添加动作 [✓ N] … [整理] [×]」；整理态「整理 [完成]」。整行（按钮除外）也是拖拽关闭的热区 */}
        <div
          className="flex items-center gap-2.5 px-4 pt-1.5 pb-0.5 flex-shrink-0 select-none cursor-grab active:cursor-grabbing min-h-[52px]"
          style={{ touchAction: 'none' }}
          onPointerDown={e => {
            if ((e.target as HTMLElement).closest('button')) return;
            handleDragStart(e);
          }}
          onPointerMove={handleDragMove}
          onPointerUp={handlePointerEnd}
          onPointerCancel={handlePointerEnd}
        >
          {/* 375 宽下放不下时截标题，× 永远留在屏内（C100：英文、放大字号） */}
          <h2 className="min-w-0 truncate text-lg font-semibold text-primary whitespace-nowrap">
            {pickOne ? pickOne.title : arranging ? (isCn ? '整理' : 'Arrange') : targetLabel ? `${isCn ? '加到' : 'Add to'} ${targetLabel}` : isCn ? '添加动作' : 'Add exercise'}
          </h2>
          {/* 只写「✓ N」：完整的「已加 N」在底部「完成」上 */}
          {sessionAdded > 0 && !arranging && (
            <span
              key={sessionAdded}
              aria-label={isCn ? `已加 ${sessionAdded}` : `${sessionAdded} added`}
              className="anim-ink-mark flex-shrink-0 inline-flex items-center gap-1 px-2 py-1 rounded-control bg-success/15 text-success text-micro font-bold whitespace-nowrap tabular-nums"
            >
              ✓ {sessionAdded}
            </span>
          )}
          {/* 每行「上次 60 kg × 5」按显示单位写，这一屏盖住了顶栏那颗 */}
          {!arranging && <UnitKey className="ml-auto" />}
          {!pickOne && <button
            type="button"
            onClick={toggleArranging}
            aria-pressed={arranging}
            // 次要操作：主色纯文字，不跟搜索框、动作行共用一种灰块（2026-10-23 界面审查）；整理中＝淡底表示「开着」
            className={`flex-shrink-0 min-h-[44px] px-2.5 rounded-control text-small font-semibold text-accent flex items-center whitespace-nowrap transition-colors active:bg-accent-soft ${
              arranging ? 'ml-auto bg-accent-soft' : ''
            }`}
            data-testid="region-arrange"
          >
            {arranging ? (isCn ? '完成' : 'Done') : isCn ? '整理' : 'Arrange'}
          </button>}
          {!arranging && (
            <button
              type="button"
              onClick={onClose}
              className={`w-11 h-11 flex-shrink-0 flex items-center justify-center rounded-control text-secondary hover:bg-card-hover active:scale-press-sm transition-ui`}
              aria-label={pickOne ? (isCn ? '关闭' : 'Close') : isCn ? '完成' : 'Done'}
              data-testid="picker-sheet-close"
            >
              <X size={21} />
            </button>
          )}
        </div>

        {/* 搜索行：搜索 · 器材（整理态不筛器材）· 新动作 */}
        <div className="flex gap-2 px-4 pt-1.5 pb-2.5 flex-shrink-0">
          <div className="relative flex-1 min-w-0">
            <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-tertiary pointer-events-none" />
            <input
              ref={searchInputRef}
              type="text"
              value={query}
              onChange={e => setQuery(e.target.value)}
              onKeyDown={e => {
                if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
              }}
              enterKeyHint="search"
              autoComplete="off"
              className="w-full min-h-[46px] bg-card rounded-card pl-10 pr-10 text-small text-primary outline-none border border-transparent focus:border-accent transition-colors placeholder:text-tertiary"
              placeholder={isCn ? '名称 / 拼音 / 首字母 / 部位…' : 'Name / initials / body part…'}
              aria-label={isCn ? '搜索动作' : 'Search exercises'}
            />
            {query && (
              <button
                type="button"
                onClick={() => {
                  setQuery('');
                  // 键盘开着＝在换一个词搜，留住焦点；收着＝不搜了，直接回到分部位浏览（审查 C11）。
                  // 不看 activeElement：按下 ✕ 时焦点已经到按钮上了
                  if (kbOpen) searchInputRef.current?.focus();
                }}
                className="absolute right-1 top-1/2 -translate-y-1/2 w-9 h-9 flex items-center justify-center rounded-control text-tertiary active:bg-card-hover"
                aria-label={isCn ? '清除搜索' : 'Clear search'}
              >
                <X size={15} strokeWidth={2.4} />
              </button>
            )}
          </div>
          {!arranging && (
            <button
              type="button"
              onClick={() => setEquipOpen(v => !v)}
              aria-expanded={equipOpen}
              aria-label={selectedEquipNames.length ? selectedEquipNames.join(' · ') : isCn ? '器材' : 'Gear'}
              className={`relative flex-shrink-0 w-[46px] min-h-[46px] rounded-card flex items-center justify-center transition-colors ${
                equips.size || equipOpen ? 'bg-accent-soft text-accent' : 'bg-btn text-secondary'
              }`}
              data-testid="equip-toggle"
            >
              <Filter size={17} />
              {equips.size > 0 && (
                <span className="absolute top-1 right-1 min-w-[16px] h-[16px] px-1 rounded-full bg-accent text-on-accent text-micro leading-[16px] font-bold tabular-nums">
                  {equips.size}
                </span>
              )}
            </button>
          )}
          {!pickOne && <button
            type="button"
            onClick={() => onCreateCustomExercise(q || undefined, createPreset())}
            aria-label={isCn ? '新建动作' : 'New exercise'}
            // 次要样式：弹层的主操作是底部「完成」（2026-10-22 界面审查：一屏一个主操作）
            className="flex-shrink-0 w-[46px] min-h-[46px] rounded-card bg-btn text-accent flex items-center justify-center active:bg-accent-soft transition-colors"
          >
            <Plus size={19} strokeWidth={2.2} />
          </button>}
        </div>
        {/* 整理态：部位 / 器材的增改删入口常驻在搜索行下面。原来在竖栏最底下，部位多了要滚到底，搜索框有字时竖栏一藏就没了 */}
        {arranging && <OnboardingTip id="arrangeIntro" className="mx-4 mb-2.5 flex-shrink-0" />}
        {arranging && (
          <div className="flex gap-2 px-4 pb-2.5 flex-shrink-0">
            <button
              type="button"
              onClick={() => {
                dismissToasts();
                setEditParts(axis?.kind === 'part' ? axis.v : null);
              }}
              className="flex-1 min-h-[40px] rounded-control bg-btn text-label font-bold text-accent active:bg-accent-soft"
              data-testid="edit-parts-open-entry"
            >
              {isCn ? '编辑部位' : 'Edit parts'}
            </button>
            <button
              type="button"
              onClick={() => {
                dismissToasts();
                setEquipList(true);
              }}
              className="flex-1 min-h-[40px] rounded-control bg-btn text-label font-bold text-accent active:bg-accent-soft"
            >
              {isCn ? '编辑器材' : 'Edit gear'}
            </button>
          </div>
        )}
        {equipOpen && !arranging && (
          <div className="grid grid-cols-4 gap-1.5 px-4 pb-2.5 flex-shrink-0" data-testid="equip-filter">
            {equipChips()}
          </div>
        )}

        {/* 部位目录：全部 + 各部位一行横滑（搜索 / 键盘弹起时收起：搜索不按部位锁） */}
        {!q && !kbOpen && (
          <div className="mx-4 flex-shrink-0 border-b border-divider" data-testid="filters-one-line">
            <div ref={partScrollRef} className="flex overflow-x-auto hscroll-bare hscroll-fade -mx-1" data-testid="arrange-parts">
              <button type="button" aria-pressed={axis === null} data-on={axis === null ? '1' : undefined} onClick={() => setAxis(null)} className={tabCls(axis === null)}>
                {isCn ? '全部' : 'All'}
                {tabBar(axis === null)}
              </button>
              {renderAxisChips()}
              {/* 末尾留一段，滚到头时最后一个部位不落在渐隐里 */}
              <span className="flex-shrink-0 w-6" aria-hidden />
            </div>
          </div>
        )}

        {/* 竖栏 + 行列表 */}
        <div className="flex-1 min-h-0 flex">
          {showRail && (
            <nav ref={railRef} className="picker-rail" aria-label={isCn ? '分组' : 'Groups'} data-testid="picker-rail">
              {visible.map((g, i) => {
                const n = arranging ? 0 : addedIn(g);
                const main = g.combos?.length ?? g.items.filter(it => !it.also).length;
                return (
                  <React.Fragment key={g.key}>
                    {sepBefore(g, i) && <span className="picker-rail-sep" aria-hidden />}
                    <button
                      type="button"
                      data-rail={i}
                      aria-current={railOn === i}
                      onClick={() => jumpTo(i)}
                      className={`picker-rail-item${railOn === i ? ' is-on' : ''}`}
                    >
                      <b>{g.title}</b>
                      <i className={arranging && g.todo && main ? 'text-warning' : ''}>{main}</i>
                      {n > 0 && <em>{n}</em>}
                    </button>
                  </React.Fragment>
                );
              })}
            </nav>
          )}
          <div
            ref={resultsRef}
            onScroll={syncRail}
            onTouchStart={unpinRail}
            onWheel={unpinRail}
            className={`flex-1 min-w-0 min-h-0 overflow-y-auto overscroll-contain ${showRail ? 'pl-3 pr-4' : 'px-4'} pb-6 custom-scrollbar`}
          >
            {visible.map((g, i) => renderGroup(g, i))}
            {loose.length > 0 && (
              <section data-testid="picker-loose">
                <h3 className="picker-lbl">
                  {isCn ? '不在动作库里' : 'Not in library'}
                  <i>{loose.length}</i>
                </h3>
                <div className="picker-block">
                  {loose.map(l => (
                    <PickerRow
                      key={l.id}
                      name={l.name}
                      isStarred={false}
                      meta={isCn ? `上次 ${agoLabel(l.lastTs, isCn)}` : agoHead(l.lastTs, isCn)}
                      right={pickOne?.current === l.id ? 'on' : 'more'}
                      added={0}
                      isCn={isCn}
                      onPick={() => {
                        haptic(H.pick);
                        pickOne?.onPickLoose(l.id);
                      }}
                    />
                  ))}
                </div>
              </section>
            )}
            {emptyArrange && (
              <div className="picker-none" data-testid="picker-arrange-clear">{isCn ? '没有待整理的动作' : 'Nothing to arrange'}</div>
            )}

            {totalCount === 0 && (!arranging || q) && !(q && blocked.length > 0) && (
              <div className="text-center pt-9 pb-2 text-small font-semibold text-secondary">
                <Search size={32} className="mx-auto mb-2.5 text-tertiary" strokeWidth={1.5} />
                {q && barred
                  ? isCn
                    ? `「${barred.name[lang]}」是有氧 / 只计时的动作，暂时不能定目标`
                    : `"${barred.name[lang]}" is cardio or timed only, so it can't have a goal yet`
                  : q ? (isCn ? '没有匹配的动作' : 'No matching exercises') : isCn ? '当前筛选下没有动作' : 'No exercises match the filters'}
              </div>
            )}

            {!arranging && q && blocked.length > 0 && (
              <button
                type="button"
                onClick={() => setEquips(new Set())}
                className="w-full min-h-[46px] mt-3 rounded-card bg-btn text-secondary text-small font-semibold active:bg-card-hover transition-colors"
                data-testid="picker-blocked-by-equip"
              >
                {isCn ? `另有 ${blocked.length} 个被器材筛选挡住 · 清除筛选` : `${blocked.length} more hidden by gear filter · Clear`}
              </button>
            )}

            {!arranging && !pickOne && q && !hasExactMatch && (
              <button
                type="button"
                onClick={() => onCreateCustomExercise(q, createPreset())}
                className="w-full min-h-[46px] mt-3 border border-dashed border-divider rounded-card text-accent text-small font-bold flex items-center justify-center gap-2 active:bg-card-hover transition-colors"
              >
                <Plus size={15} strokeWidth={2.5} />
                {isCn ? `新建「${q}」` : `New "${q}"`}
              </button>
            )}
          </div>
        </div>

        {/* 底部「完成」（2026-10-11）：关闭原来只在最上面，而「添加动作」在最下面，每加一个动作都要换一次手位。
            这一条固定在拇指区；下滑关闭照旧。整理态不出（头部「完成」就是退出整理）；只选一个时点行就关，也不出。 */}
        {!arranging && !pickOne && (
          <div className="flex-shrink-0 px-4 pt-2 border-t border-divider" style={{ paddingBottom: 'calc(10px + env(safe-area-inset-bottom, 0px))' }}>
            <button
              type="button"
              onClick={onClose}
              className="w-full min-h-[48px] rounded-control bg-accent text-on-accent font-bold text-base flex items-center justify-center gap-2 active:opacity-90"
              data-testid="picker-done"
            >
              {isCn ? '完成' : 'Done'}
              {sessionAdded > 0 && (
                <span className="text-xs font-semibold tabular-nums">· {isCn ? `已加 ${sessionAdded}` : `${sessionAdded} added`}</span>
              )}
            </button>
          </div>
        )}
      </section>

      {editParts !== undefined && (
        <EditPartsPanel lang={lang} startPart={editParts} countPart={countPart} countRegion={countRegion} onClose={() => setEditParts(undefined)} />
      )}

      {equipList && renderEquipList()}

      {/* 器材面板：改名 / 删除自建；新建 */}
      {/* 配件面板：改名 / 并入另一个配件 / 删除；新建 */}
      {equipMenu?.kind === 'attachment' && (() => {
        const id = equipMenu.id;
        const close = () => setEquipMenu(null);
        return (
          <NamePanel
            key={id || 'new-att'}
            testId="attachment-menu"
            title={id ? getTagName(id) : isCn ? '新建配件' : 'New attachment'}
            subtitle={isCn ? '配件' : 'Attachment'}
            initial={id ? getTagName(id) : ''}
            placeholder={isCn ? '配件名称' : 'Attachment name'}
            isCn={isCn}
            onCommit={name => (id ? renameTag(id, name) : !!addTag('attachment', name))}
            onClose={close}
          >
            {id && !equipMenu.merging && attachmentIds.length > 1 && (
              <button type="button" onClick={() => setEquipMenu({ ...equipMenu, merging: true })} className={removeBtn} data-testid="attachment-merge">
                <Merge size={16} className="text-tertiary" />
                {isCn ? '并入另一个配件' : 'Merge into another'}
              </button>
            )}
            {id && equipMenu.merging && (
              <div className="space-y-1.5" data-testid="attachment-merge-targets">
                <p className="px-1 text-xs text-secondary">
                  {isCn ? `用「${getTagName(id)}」的动作和做法都改用：` : `Everything using "${getTagName(id)}" will use:`}
                </p>
                <div className="grid grid-cols-2 gap-1.5">
                  {attachmentIds
                    .filter(a => a !== id && getTagName(a))
                    .map(a => (
                      <button
                        key={a}
                        type="button"
                        onClick={() => void mergeEquipment(id, a).then(ok => ok && close())}
                        className="min-h-[40px] px-2 rounded-control text-xs font-bold bg-card text-primary border border-divider active:bg-card-hover truncate"
                      >
                        {getTagName(a)}
                      </button>
                    ))}
                </div>
              </div>
            )}
            {id && (
              <button
                type="button"
                onClick={() => void deleteTag(id).then(ok => ok && close())}
                className={removeBtn}
              >
                <Trash2 size={16} className="text-tertiary" />
                {isCn ? '删除配件' : 'Delete attachment'}
              </button>
            )}
            {id && !equipMenu.merging && renderUsedBy(usedByGear(id, 'attachment'))}
          </NamePanel>
        );
      })()}

      {/* 做法名面板：改名（改成已有的名字＝在各个动作里合成一个）/ 转成配件 */}
      {nameMenu && (
        <NamePanel
          key={nameMenu}
          testId="variant-name-menu"
          title={nameMenu}
          subtitle={
            isCn
              ? `做法名 · ${namedVariants.find(n => n.name === nameMenu)?.uses.length ?? 0} 个动作在用`
              : `Variant name · used by ${namedVariants.find(n => n.name === nameMenu)?.uses.length ?? 0}`
          }
          initial={nameMenu}
          placeholder={isCn ? '做法名' : 'Variant name'}
          isCn={isCn}
          onCommit={name => renameVariantName(nameMenu, name)}
          onClose={() => setNameMenu(null)}
        >
          <p className="px-2 text-xs text-tertiary">
            {isCn ? '改成已有的做法名，两个就合成一个。' : 'Renaming to an existing name merges the two.'}
          </p>
          <button
            type="button"
            onClick={() => {
              variantNameToAttachment(nameMenu);
              setNameMenu(null);
            }}
            className={removeBtn}
            data-testid="variant-name-to-attachment"
          >
            <Plus size={16} className="text-tertiary" />
            {isCn ? '转成配件（杆子、把手这类）' : 'Make it an attachment'}
          </button>
          {renderUsedBy(
            (namedVariants.find(n => n.name === nameMenu)?.uses ?? []).flatMap(u => {
              const ex = merged.find(d => d.id === u.defId);
              const v = ex?.variants?.find(x => x.id === u.variantId);
              return ex && v ? [{ ex, v }] : [];
            }),
          )}
        </NamePanel>
      )}

      {equipMenu && equipMenu.kind !== 'attachment' && (() => {
        const id = equipMenu.id;
        const custom = !!id && /^ct_/i.test(id);
        const close = () => setEquipMenu(null);
        return (
          <NamePanel
            key={id || 'new'}
            testId="equip-menu"
            title={id ? getTagName(id) : isCn ? '新建器材' : 'New gear'}
            subtitle={isCn ? '器材' : 'Gear'}
            initial={id ? getTagName(id) : ''}
            placeholder={isCn ? '器材名称' : 'Gear name'}
            isCn={isCn}
            onCommit={name => (id ? renameTag(id, name) : !!addTag('equipment', name, { resistance: newEquipRes }))}
            onClose={close}
          >
            {/* 阻力：自建器材（含新建）可选，决定用它的动作默认怎么取整；内置器材只显示 */}
            {(() => {
              const selectable = !id || custom;
              const unset = !!id && resUnset(id);
              const cur = unset ? null : id ? defaultResistance(id, customTags) : newEquipRes;
              const resName = (r: Resistance) => RESISTANCE_NAMES[r][isCn ? 'cn' : 'en'];
              if (!selectable) {
                return (
                  <p className="px-2 py-1 text-xs text-tertiary" data-testid="equip-resistance">
                    {isCn ? '阻力：' : 'Load: '}{resName(defaultResistance(id, customTags))}
                    {resistanceSelectable(id) ? (isCn ? '（默认）' : ' (default)') : ''}
                  </p>
                );
              }
              return (
                <div className="px-1 pt-1 space-y-1.5" data-testid="equip-resistance">
                  <p className="px-1 text-label text-secondary">{isCn ? '默认阻力' : 'Default load'}</p>
                  {unset && (
                    <p className="px-1 text-xs text-warning">
                      {isCn ? '未设阻力：按不计重记，只显示数字' : 'Not set: shown as plain numbers'}
                    </p>
                  )}
                  <div className="grid grid-cols-3 gap-1.5">
                    {RESISTANCES.map(r => (
                      <button
                        key={r}
                        type="button"
                        aria-pressed={cur === r}
                        onClick={() => (id ? setEquipmentResistance(id, r) : setNewEquipRes(r))}
                        className={`min-h-[40px] min-w-0 px-2 py-1 rounded-control text-xs font-bold leading-tight [overflow-wrap:anywhere] transition-ui ${
                          cur === r ? 'bg-accent-soft text-accent' : 'bg-card text-secondary active:bg-card-hover'
                        }`}
                      >
                        {resName(r)}
                      </button>
                    ))}
                  </div>
                </div>
              );
            })()}
            {custom && !equipMenu.merging && !equipMenu.hosting && (
              <button type="button" onClick={() => setEquipMenu({ id, hosting: true })} className={removeBtn} data-testid="equip-to-attachment">
                <Merge size={16} className="text-tertiary" />
                {isCn ? '其实是配件（挂在别的器材上）' : 'It is an attachment'}
              </button>
            )}
            {custom && equipMenu.hosting && (
              <div className="space-y-1.5" data-testid="equip-host-targets">
                <p className="px-1 text-xs text-secondary">
                  {isCn
                    ? `「${getTagName(id)}」挂在哪件器材上？用它的动作和做法改成用那件器材、配件写「${getTagName(id)}」，重量按那件器材算。`
                    : `Which gear does "${getTagName(id)}" go on? Exercises using it switch to that gear with this as the attachment.`}
                </p>
                <div className="grid grid-cols-2 gap-1.5">
                  {equipIds
                    .filter(e => e.toLowerCase() !== id.toLowerCase() && getTagName(e))
                    .map(e => (
                      <button
                        key={e}
                        type="button"
                        onClick={() => void equipmentToAttachment(id, e).then(ok => ok && close())}
                        className="min-h-[40px] px-2 rounded-control text-xs font-bold bg-card text-primary border border-divider active:bg-card-hover truncate"
                      >
                        {getTagName(e)}
                      </button>
                    ))}
                </div>
              </div>
            )}
            {custom && !equipMenu.merging && !equipMenu.hosting && (
              <button type="button" onClick={() => setEquipMenu({ id, merging: true })} className={removeBtn} data-testid="equip-merge">
                <Merge size={16} className="text-tertiary" />
                {isCn ? '并入另一个器材' : 'Merge into other gear'}
              </button>
            )}
            {custom && equipMenu.merging && (
              <div className="space-y-1.5" data-testid="equip-merge-targets">
                <p className="px-1 text-xs text-secondary">
                  {isCn ? `用「${getTagName(id)}」的动作和做法都改用：` : `Everything using "${getTagName(id)}" will use:`}
                </p>
                <div className="grid grid-cols-2 gap-1.5">
                  {equipIds
                    .filter(e => e.toLowerCase() !== id.toLowerCase() && getTagName(e))
                    .map(e => (
                      <button
                        key={e}
                        type="button"
                        onClick={() => void mergeEquipment(id, e).then(ok => ok && close())}
                        className="min-h-[40px] px-2 rounded-control text-xs font-bold bg-card text-primary border border-divider active:bg-card-hover truncate"
                      >
                        {getTagName(e)}
                      </button>
                    ))}
                </div>
              </div>
            )}
            {custom && (
              <button
                type="button"
                onClick={() => void deleteTag(id).then(ok => ok && close())}
                className={removeBtn}
              >
                <Trash2 size={16} className="text-tertiary" />
                {isCn ? '删除器材' : 'Delete gear'}
              </button>
            )}
            {id && !equipMenu.merging && !equipMenu.hosting && renderUsedBy(usedByGear(id, 'equipment'))}
          </NamePanel>
        );
      })()}

      {/* 动作面板：普通态长按 / 整理态点行 */}
      {menuEx && (
        <ExerciseActionPanel
          ex={menuEx}
          lang={lang}
          focusPart={axis?.kind === 'part' ? axis.v : null}
          onClose={() => setMenuFor(null)}
          onVariants={setVariantFor}
          onNote={onOpenNote}
          onMetrics={onOpenMetrics}
          onDelete={onDeleteExercise}
          library={merged}
        />
      )}

      {/* 从动作库进的做法：只管理（改名 / 删除 / 新建 / 细分与器材），不切换任何一张训练卡 */}
      <VariantModal open={!!variantFor} lang={lang} exerciseName={variantFor ?? ''} manage onSelect={() => {}} onVariantRemoved={onVariantRemoved} onClose={() => setVariantFor(null)} />
      {settling && <div className="absolute inset-0 z-10 pointer-events-auto" data-testid="picker-settle" />}
    </div>
  );
};
