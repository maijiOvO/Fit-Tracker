import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  Calendar,
  ChevronDown,
  ChevronUp,
  Edit2,
  BookmarkPlus,
  CopyPlus,
  Merge,
  Trash2,
  CalendarSearch,
  MapPin,
  MoreHorizontal,
  Play,
} from 'lucide-react';
import { canResumeFinished } from '../utils/sessionDate';
import { readFinishMarks } from '../../services/finishMarks';
import { Language, WorkoutSession } from '../../types';
import { useLongPress } from '../hooks/useLongPress';
import { LongPressAffordance } from './LongPressAffordance';
import { plural } from '../utils/format';
import { armSwallow, disarmSwallow, newClickSwallow, takeSwallow } from '../utils/tap';
import { dateFormat, dayOfWeekIndex, localYmd, monthDay } from '../utils/dateUtils';
import { hasWorkSets, timelineHeadNames } from '../utils/workbench';
import { clearTimelineDay, peekTimelineDay, peekTimelineGroup, timelineLimitFor } from '../utils/timelineFocus';
import { appPrefsNow } from '../../services/appPrefs';
import { realSets } from '../utils/prDetect';
import { sessionDurationMin } from '../utils/sessionDuration';
import { mergeableIds } from '../utils/sessionMerge';
import { useExercisePrefs } from '../contexts/ExercisePrefsContext';
import { useBackClose } from '../hooks/useBackClose';
import { useMenuDismiss } from '../hooks/useMenuDismiss';
import { placeCardMenu } from '../utils/cardMenu';

export type TimelineGranularity = 'day' | 'week' | 'month' | 'year';

/**
 * 卡片上的日期 / 时间 / 星期格式化器按语言各建一次：每张卡现建三个 Intl 格式化器，
 * 几百张卡回首页时就是上千次（审查 F10）。
 * 时间用 24 小时制：日期柱只有 40px，英文的「06:09 PM」会折成两行把每张卡撑高（2026-10-22 界面审查）。中文本来就是 24 小时制
 */
function cardFormats(isCN: boolean) {
  const locale = isCN ? 'zh-CN' : 'en-US';
  return {
    date: dateFormat(locale, { month: 'short', day: 'numeric', weekday: 'short' }),
    time: dateFormat(locale, { hour: '2-digit', minute: '2-digit', hour12: false }),
    weekday: dateFormat(locale, { weekday: 'short' }),
  };
}

/** 首页先渲染这么多场，滚到底再续一段（审查 F10：三年六百来张卡全量挂载，回首页随年限线性变慢） */
const PAGE_SESSIONS = 60;
/**
 * 下次挂载先渲染多少场。换页回来首页整个重挂，只挂第一段的话页面不够长，App 恢复不到离开时的深度。
 * 人在页顶附近就退回一段：不然翻过一次老记录，之后每次回首页都是全量挂载（F10 防的就是这个）。
 */
let keptLimit = PAGE_SESSIONS;

interface TimelineViewProps {
  lang: Language;
  workouts: WorkoutSession[];
  granularity: TimelineGranularity;
  renderSetCapsule: (s: any, exerciseName: string, setIdx?: number) => React.ReactNode;
  /** 进编辑页并滚到这个动作、闪一下（审查 D15） */
  onEditWorkout: (workoutId: string, focusExerciseId: string | undefined) => void;
  /** 删整场：一律先确认（2026-10-25） */
  onDeleteWorkout: (workoutId: string) => void;
  /** 把这场并入时间上紧邻的前一场（误结束拆场的事后补救），先确认 */
  onMergeIntoPrevious: (workoutId: string) => void;
  /** 刚结束（10 分钟内）的那场接回工作台：误点结束的补救（原来是开新一场时弹「继续刚才那场？」） */
  onResumeFinished: (workoutId: string) => void;
  /** 把这场的结构铺成今天的一次新训练（全部为底稿），进工作台 */
  onCopyToToday: (workoutId: string) => void;
  /** 把这场排了哪些动作存成一份训练模板 */
  onSaveAsTemplate: (workoutId: string) => void;
}

/**
 * 周键：YYYY-Www。一周从哪天开始看首选项（默认周一）；周号取这一周里那个周一的 ISO 周号，
 * 所以周日开头时，周日归到它后面那个周一的周里。
 */
function getISOWeekKey(date: Date): { key: string; label: string; start: Date; end: Date } {
  const start = new Date(date);
  start.setDate(start.getDate() - dayOfWeekIndex(start));
  start.setHours(0, 0, 0, 0);
  const end = new Date(start);
  end.setDate(end.getDate() + 6);

  const mon = new Date(start);
  mon.setDate(mon.getDate() + ((8 - mon.getDay()) % 7)); // 这一周里的周一
  const d = new Date(Date.UTC(mon.getFullYear(), mon.getMonth(), mon.getDate()));
  const dayNum = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((d.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
  const year = d.getUTCFullYear();

  return { key: `${year}-W${String(weekNo).padStart(2, '0')}`, label: `W${weekNo}`, start, end };
}

function getGroupInfo(
  date: Date,
  granularity: TimelineGranularity,
  lang: Language,
): { key: string; label: string; sortKey: string; sub?: string } {
  const isCN = lang === Language.CN;
  if (granularity === 'day') {
    const y = date.getFullYear();
    const m = date.getMonth() + 1;
    const d = date.getDate();
    const weekdayStr = dateFormat(isCN ? 'zh-CN' : 'en-US', { weekday: 'short' }).format(date);
    const key = `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    const label = isCN
      ? `${m}月${d}日 · ${weekdayStr}`
      : `${dateFormat('en-US', { month: 'short', day: 'numeric' }).format(date)} · ${weekdayStr}`;
    return { key, label, sortKey: key };
  }
  if (granularity === 'week') {
    const { key, start, end } = getISOWeekKey(date);
    const weekNum = parseInt(key.split('W')[1], 10);
    // 年份跟周号走（ISO 周年）：12/30 – 1/5 那一周是下一年的第 1 周，原来写成「上一年 · 第 1 周」（审查 C）
    const isoYear = key.slice(0, 4);
    // 日期范围拆成副行：原来整串「2026年 · 第41周 (10/5 - 10/11)」挤在一行，
    // 375 宽下把右边「2 场 · 16 动作 · 47 组」压成每项两行（2026-10-22）
    const label = isCN ? `${isoYear}年 · 第${weekNum}周` : `${isoYear} · Week ${weekNum}`;
    return { key, label, sortKey: key, sub: `${monthDay(start, isCN)} – ${monthDay(end, isCN)}` };
  }
  if (granularity === 'month') {
    const y = date.getFullYear();
    const m = date.getMonth() + 1;
    const key = `${y}-${String(m).padStart(2, '0')}`;
    const label = isCN
      ? `${y}年${m}月`
      : dateFormat('en-US', { year: 'numeric', month: 'long' }).format(date);
    return { key, label, sortKey: key };
  }
  // year
  const y = date.getFullYear();
  return { key: `${y}`, label: isCN ? `${y}年` : `${y}`, sortKey: `${y}` };
}

interface SessionCardProps {
  w: WorkoutSession;
  lang: Language;
  isExpanded: boolean;
  onToggleExpand: () => void;
  renderSetCapsule: (s: any, exerciseName: string, setIdx?: number) => React.ReactNode;
  onEdit: (focusExerciseId: string | undefined) => void;
  onDelete: () => void;
  onMerge: () => void;
  onCopy: () => void;
  onTemplate: () => void;
  onResume: () => void;
  /** 刚结束 10 分钟内才给「继续这场」：打开菜单那一刻现算（不跟列表渲染时的时钟走，不重画也不会超时还给） */
  canResume: (now: number) => boolean;
  /** 前一场离得够近（12 小时内）、没跨馆时才给这一项：误结束拆开的两场才需要并 */
  canMerge: boolean;
  /**
   * 合并态（天粒度且这一天只有一场）：组头已经被吃掉，日期改由卡片
   * 最左边那一列承担。false 时保留原来那行完整日期（周/月/年粒度、
   * 以及一天里有两场以上的情况仍然需要组头）。
   */
  merged: boolean;
}

/**
 * 时间线里的一场训练（§12.8）。
 *
 * 点按＝展开/收起详情（原语义不动）；长按＝浮出操作菜单
 * （编辑 / 删除等）。原先每张卡常驻一排「编辑·补加·删除」按钮，
 * 低频操作永久占着版面 —— 收进长按后，卡面只剩内容本身。
 * 删除整场、并入上一场要确认：design-ink-and-paper §12.5 通则 3 规则 1（已存盘的删前确认、分不回来的并入确认）。
 * 菜单形态与 ExerciseCard 的 ⋯ 菜单同一idiom：卡内 absolute、点外关闭。
 *
 * ⚠️ 菜单开着时整张卡必须抬 z（不是只给菜单加 z-20）：菜单比矮卡片高，
 * 会探出卡片下缘，而下一张卡是【后面的兄弟节点】—— 卡片自己不抬层级的话，
 * 后来的兄弟直接盖在探出来那截上，最下面那项（删除）永远点不到。
 */
const SessionCard: React.FC<SessionCardProps> = ({
  w,
  lang,
  isExpanded,
  onToggleExpand,
  renderSetCapsule,
  onEdit,
  onDelete,
  onMerge,
  onCopy,
  onTemplate,
  onResume,
  canResume,
  canMerge,
  merged,
}) => {
  const isCN = lang === Language.CN;
  // 动作名带练法（第 8 条）：「高位下拉（宽握）」
  const { liftKey, variantTag, resolveName } = useExercisePrefs();
  const [menuOpen, setMenuOpen] = useState(false);
  const resumable = useMemo(() => menuOpen && canResume(Date.now()), [menuOpen]);
  const menuRef = useRef<HTMLDivElement>(null);
  /**
   * 长按松手会带出一次 click，它有两个去处，两个都得挡：
   *
   * 1. 落在卡片上 → 会把卡片展开（原本就挡着的）；
   * 2. **落在菜单项上** —— 菜单是在【手指底下】长出来的。真机实测：
   *    长按卡片右上角，一松手当场就进了「编辑这次训练」。按卡片正中间测不出来，
   *    所以这个 bug 一直藏着。
   *
   * 两处共用一个时间戳，而不是各自一个布尔（§12.5 三件套）：布尔是粘滞的 ——
   * 手势若以 pointercancel 结束就没有 click 来清它，它会一直挂着，
   * 把用户下一次正常点击吃掉。时间戳会自己过期。吞一次就作废，下一次按下（卡片上的 pointerdown）也作废：
   * 真点击一定先有 pointerdown，补发的 click 没有 —— 松手后紧接着点菜单项不会被吞（审查 navigation-overlays#5）。
   *
   * ⚠️ 静默期从【松手】那一刻起算，不是从菜单出现那一刻：菜单在按满 500ms 时
   * 就长出来了，而手指可以再压半秒才抬 —— 按菜单出现起算的话，
   * 按得久一点就直接绕过了这道闸门。
   */
  const swallow = useRef(newClickSwallow());
  const MENU_ARM_MS = 350;
  const swallowingClick = () => takeSwallow(swallow.current, performance.now(), MENU_ARM_MS);

  /** 这一次手势按满了长按 —— 只有它的那次松手才需要武装静默期 */
  const becameLongPress = useRef(false);

  const press = useLongPress({
    onLongPress: () => {
      becameLongPress.current = true;
      setMenuOpen(true);
    },
    disabled: menuOpen,
  });

  /**
   * 注意 becameLongPress 必须在这里清掉。不清的话，之后每一次点菜单项的松手
   * 都会冒泡到卡片上、把静默期重新武装一遍，于是那次点击自己被自己吞掉 ——
   * 菜单从此一项都点不动。
   *
   * 而「点菜单项」这个新手势不会把它重新置位：菜单开着时 useLongPress 是
   * disabled 的，长按根本不会达成。
   */
  const pressHandlers = {
    ...press.handlers,
    onPointerUp: () => {
      press.handlers.onPointerUp();
      if (becameLongPress.current) armSwallow(swallow.current, performance.now());
      becameLongPress.current = false;
    },
    onPointerCancel: () => {
      press.handlers.onPointerCancel();
      becameLongPress.current = false;
    },
  };

  /** 菜单项统一走这里：静默期内的点击是长按松手带出来的，丢掉。 */
  const runMenuAction = (fn: () => void) => {
    if (swallowingClick()) return;
    setMenuOpen(false);
    fn();
  };

  useMenuDismiss(menuOpen, menuRef, () => setMenuOpen(false));
  // 安卓返回键先关菜单（审查 D3），不然首页上会直接把 App 收到后台
  useBackClose(menuOpen, () => setMenuOpen(false));

  // 打开时量一次开在哪（utils/cardMenu）。「挡住视线的栏」按 data-chrome="top|bottom" 认（AppHeader / TabNavigation）
  const [menuSpot, setMenuSpot] = useState<{ up: boolean; top?: number }>({ up: false });
  /** 菜单是从哪儿叫出来的（视口 y）：长按＝手指，「更多」＝按钮上沿 */
  const menuAnchorY = useRef(0);
  useLayoutEffect(() => {
    if (!menuOpen) {
      setMenuSpot({ up: false });
      return;
    }
    const menu = menuRef.current;
    const card = menu?.parentElement;
    if (!menu || !card) return;
    const GAP = 8;
    const edges = (side: 'top' | 'bottom') =>
      Array.from(document.querySelectorAll<HTMLElement>(`[data-chrome="${side}"]`)).map(el => {
        const r = el.getBoundingClientRect();
        return side === 'top' ? r.bottom : r.top;
      });
    const bottomLimit = Math.min(window.innerHeight, ...edges('bottom')) - GAP;
    const topLimit = Math.max(0, ...edges('top')) + GAP;
    const spot = placeCardMenu(card.getBoundingClientRect(), menu.offsetHeight, topLimit, bottomLimit, menuAnchorY.current);
    setMenuSpot(spot);
    if (spot.scrollBy) window.scrollBy({ top: spot.scrollBy });
  }, [menuOpen]);

  const exerciseCount = w.exercises?.length || 0;
  const setCount = w.exercises?.reduce((s, ex) => s + realSets(ex).length, 0) || 0;
  const when = new Date(w.date);
  const fmt = cardFormats(isCN);
  const dateStr = fmt.date.format(when);
  const timeStr = fmt.time.format(when);
  const weekdayStr = fmt.weekday.format(when);
  // 练了多久归「什么时候在哪」那一层，跟时间同一组三级字；算不出就不占位
  const durationMin = sessionDurationMin(w);
  const durationStr = durationMin === null ? '' : isCN ? `${durationMin} 分` : `${durationMin} min`;

  /**
   * 副行：前三个动作。
   * 原先这一行只有「N 动作 M 组」两个数字 —— 回看时想知道的是「那天练了啥」，
   * 不是「练了几个」。数字挪到右列，这一行换成真正有信息的内容。
   * 时间不在这行：它和星期、馆名一样是「什么时候在哪」，归三级字（2026-10-22 界面审查）。
   */
  const preview = timelineHeadNames(w, liftKey).join(' · ');

  const menuItem =
    'w-full min-h-[44px] px-4 flex items-center gap-3 text-left text-small text-primary active:bg-card-hover';

  return (
    <div
      data-testid={`timeline-session-${w.id}`}
      data-day={localYmd(new Date(w.date))}
      className={`ui-card-interactive relative scroll-mt-32 px-3 py-2.5 transition-ui touch-pan-y ${
        isExpanded ? 'ring-2 ring-accent/60' : ''
      }${menuOpen ? ' z-30 shadow-overlay' : ''}`}
      {...pressHandlers}
      // 捕获阶段：动作名按钮在冒泡阶段 stopPropagation，挂在 pressHandlers 上收不到它的按下
      onPointerDownCapture={e => {
        disarmSwallow(swallow.current);
        menuAnchorY.current = e.clientY;
      }}
    >
      {/* 点按有自己的意思（展开详情），所以不闪「按住出菜单」的提示 —— 原来每次点击都闪 1.4 秒（2026-10-11） */}
      <LongPressAffordance
        active={press.pressing}
        hint={false}
        label={isCN ? '更多操作' : 'Actions'}
        hintLabel={isCN ? '按住出菜单' : 'Hold for actions'}
        drawMs={press.drawMs}
        placement="down"
      />

      {/* 三列：日期柱 / 标题 / 计数；动作摘要在第二行，横跨标题和计数两列。
          原先是三行左对齐（日期、标题、计数），右半张卡永远是空的，
          而天粒度下第一行还跟组头重复了一遍。
          一行分三层（2026-10-22 界面审查）：标题（primary）＝练什么；
          动作摘要（14px secondary）＝做了哪些；日期 / 星期 / 时间 / 馆名 / 单位（11px tertiary）＝什么时候在哪。
          以前摘要和时间挤在一行 11px 三级字里，整行只剩「黑」和「一片灰」两层，光改颜色看不出差别。 */}
      <div
        className={`grid ${merged ? 'grid-cols-[auto_1fr_auto]' : 'grid-cols-[1fr_auto]'} gap-x-3 gap-y-1 items-center cursor-pointer`}
        onClick={() => {
          if (swallowingClick()) return;
          onToggleExpand();
        }}
      >
        {merged && (
          <div className="row-span-2 w-10 text-center">
            <div className="font-mono font-bold text-xl leading-none text-primary tabular-nums">
              {when.getDate()}
            </div>
            <div className="text-micro font-normal text-tertiary mt-1">{weekdayStr}</div>
            <div className="text-micro font-normal text-tertiary tabular-nums">{timeStr}</div>
            {durationStr && (
              <div className="text-micro font-normal text-tertiary tabular-nums whitespace-nowrap" data-testid="timeline-duration">
                {durationStr}
              </div>
            )}
          </div>
        )}

        <div className="min-w-0">
          {!merged && (
            <div className="flex items-center gap-2 text-micro font-normal text-tertiary mb-1">
              <Calendar size={11} strokeWidth={2} />
              <span className="font-medium">{dateStr}</span>
              <span className="tabular-nums">{timeStr}</span>
              {durationStr && (
                <span className="tabular-nums" data-testid="timeline-duration">
                  · {durationStr}
                </span>
              )}
            </div>
          )}
          <div className="flex items-center gap-2 min-w-0">
            {/* data-user-text：存下来的标题是数据（默认标题按结束时的语言生成），不随界面语言变 */}
            <h4 className="font-bold text-primary truncate" data-user-text={w.title ? '' : undefined}>
              {w.title || (isCN ? '未命名训练' : 'Untitled workout')}
            </h4>
            {w.fromSchedule && (
              <span className="flex-none text-micro px-1.5 py-0.5 rounded-chip font-bold bg-accent-soft text-accent">
                {isCN ? '按计划' : 'Planned'}
              </span>
            )}
            {/* §12.11 场地。没标过的（新增字段之前的历史）什么都不显示 —— 不编。
                ⚠️ 必须能被压缩并自己截断：写死 flex-none 的话，一个长场地名
                会把标题挤到只剩几个字 —— 标题才是主信息，该让路的是场地。 */}
            {w.gym && (
              <span
                className="min-w-0 max-w-[5rem] text-micro font-normal px-1.5 py-0.5 rounded-chip bg-inset text-tertiary inline-flex items-center gap-1"
                data-testid="timeline-gym"
              >
                <MapPin size={8} strokeWidth={2.25} className="flex-none" />
                <span className="truncate">{w.gym}</span>
              </span>
            )}
          </div>
        </div>

        <div className="flex-none flex items-center gap-1.5">
          <div className="text-right text-micro font-normal text-tertiary leading-[1.45]">
            <div>
              <span className="font-mono font-bold text-small text-secondary tabular-nums">
                {exerciseCount}
              </span>{' '}
              {isCN ? '动作' : 'ex.'}
            </div>
            <div>
              <span className="font-mono font-bold text-small text-secondary tabular-nums">
                {setCount}
              </span>{' '}
              {isCN ? '组' : plural(setCount, 'set')}
            </div>
          </div>
          <div className="text-tertiary">
            {isExpanded ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
          </div>
        </div>

        {preview && (
          <div className="col-span-2 min-w-0 text-small text-secondary truncate">{preview}</div>
        )}
      </div>

      {/* 长按菜单：卡内 absolute，右上角浮出（同 ExerciseCard ⋯ 菜单的形态） */}
      {menuOpen && (
        <div
          ref={menuRef}
          role="menu"
          data-testid="timeline-session-menu"
          className={`anim-reveal absolute right-3 ${menuSpot.up ? 'bottom-3' : 'top-3'} z-20 w-48 py-1 bg-card border border-divider rounded-card shadow-overlay`}
          style={menuSpot.top === undefined ? undefined : { top: menuSpot.top }}
        >
          {resumable && (
            <button
              type="button"
              role="menuitem"
              className={menuItem}
              onClick={() => runMenuAction(onResume)}
              data-testid="timeline-resume"
            >
              <Play size={16} strokeWidth={1.75} className="text-tertiary" />
              {isCN ? '继续这场' : 'Resume'}
            </button>
          )}
          <button
            type="button"
            role="menuitem"
            className={menuItem}
            onClick={() => runMenuAction(() => onEdit(undefined))}
          >
            <Edit2 size={16} strokeWidth={1.75} className="text-tertiary" />
            {isCN ? '编辑这场' : 'Edit workout'}
          </button>
          {/* 没有单独的「补记动作」：编辑页里本来就有「添加动作」，两项是同一件事（2026-12-08） */}
          {/* 「上次那套，再来一遍」：结构照抄，但每一组都以底稿铺下去（§12.6），
              点组号才描实 —— 复制不替用户上报他没做的事。 */}
          <button
            type="button"
            role="menuitem"
            className={menuItem}
            onClick={() => runMenuAction(onCopy)}
          >
            <CopyPlus size={16} strokeWidth={1.75} className="text-tertiary" />
            {isCN ? '复制为今天的训练' : 'Copy to today'}
          </button>
          {/* 这一套以后还要练：只存排了哪些动作，不带这天的数（计划页「模板」子页） */}
          <button
            type="button"
            role="menuitem"
            className={menuItem}
            onClick={() => runMenuAction(onTemplate)}
          >
            <BookmarkPlus size={16} strokeWidth={1.75} className="text-tertiary" />
            {isCN ? '存为动作组合' : 'Save as combo'}
          </button>
          {/* 误结束拆场的事后补救：把这场并回紧邻的前一场。分不回来，先确认（规则 1）。 */}
          {canMerge && (
            <button
              type="button"
              role="menuitem"
              className={menuItem}
              onClick={() => runMenuAction(onMerge)}
            >
              <Merge size={16} strokeWidth={1.75} className="text-tertiary" />
              {isCN ? '并入上一场' : 'Merge into previous'}
            </button>
          )}
          {/* §6.6：删除入口是墨色文字项，不靠颜色喊危险；点了先弹确认框（删整场是少数留确认的操作） */}
          <button
            type="button"
            role="menuitem"
            className={`${menuItem} border-t border-divider mt-1 pt-1`}
            onClick={() => runMenuAction(onDelete)}
          >
            <Trash2 size={16} strokeWidth={1.75} className="text-tertiary" />
            {isCN ? '删除' : 'Delete'}
          </button>
        </div>
      )}

      {/* 展开详情 */}
      {isExpanded && (
        <div className="mt-4 pt-4 border-t border-divider space-y-3 anim-reveal">
          {/* 整场备注：导入来的和训练页写的都在这里看全文；没有就不占位 */}
          {w.notes && (
            <p className="text-small text-secondary whitespace-pre-wrap break-words px-1" data-testid="timeline-notes">
              {w.notes}
            </p>
          )}
          {(w.exercises || []).map((ex, idx) => {
            const sets = realSets(ex);
            return (
              <div key={`${ex.id}-${idx}`} className={`space-y-1 ${idx > 0 ? 'border-t border-divider pt-2' : ''}`}>
                {/* 点动作名进编辑、直接停在这个动作上（审查 D15）。按下不冒泡：不然会顺带起长按菜单 */}
                <button
                  type="button"
                  onPointerDown={e => e.stopPropagation()}
                  onClick={e => {
                    e.stopPropagation();
                    if (swallowingClick()) return;
                    onEdit(ex.id);
                  }}
                  className="tap-44 w-full flex items-center justify-between gap-2 text-left rounded-chip active:bg-card-hover"
                  data-testid="timeline-exercise-edit"
                >
                  <span className="font-semibold text-small text-primary truncate">
                    {variantTag(ex) && <span className="variant-tag">{variantTag(ex)}</span>}
                    {resolveName(ex.name)}
                    {ex.warm && <span className="ml-1.5 text-micro font-normal text-tertiary">{isCN ? '热身' : 'Warm-up'}</span>}
                  </span>
                  <span className="flex-none text-micro font-normal text-tertiary">
                    {sets.length} {isCN ? '组' : plural(sets.length, 'set')}
                  </span>
                </button>
                {sets.length > 0 && (
                  // 一组一整行：以前是胶囊时代的 flex-wrap，每行按内容收窄（254 / 218px 各不相同），
                  // 同一个动作里 41.89 和 132.28 的列宽不一样，数字和单位对不齐（2026-10-22 界面审查）
                  <div className="flex flex-col [&>*]:w-full">
                    {sets.map((s, i) => renderSetCapsule(s, ex.name, i))}
                  </div>
                )}
              </div>
            );
          })}
          {exerciseCount === 0 && (
            <div className="text-center text-xs text-tertiary py-2">
              {isCN ? '还没有动作' : 'No exercises yet'}
            </div>
          )}
          {/* 看得见的入口（审查 B4）：长按出菜单没人知道，展开之后给一颗按钮，开的是同一个菜单 */}
          <div className="flex justify-end">
            <button
              type="button"
              onPointerDown={e => e.stopPropagation()}
              onClick={e => {
                e.stopPropagation();
                menuAnchorY.current = e.currentTarget.getBoundingClientRect().top;
                setMenuOpen(true);
              }}
              className="min-h-[40px] px-3 inline-flex items-center gap-1.5 rounded-control text-label font-semibold text-secondary active:bg-card-hover"
              aria-label={isCN ? '更多操作' : 'More actions'}
              data-testid="timeline-more"
            >
              <MoreHorizontal size={16} strokeWidth={2} />
              {isCN ? '更多' : 'More'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

export const TimelineView: React.FC<TimelineViewProps> = ({
  lang,
  workouts,
  granularity,
  renderSetCapsule,
  onEditWorkout,
  onDeleteWorkout,
  onMergeIntoPrevious,
  onCopyToToday,
  onSaveAsTemplate,
  onResumeFinished,
}) => {
  const isCN = lang === Language.CN;
  /** 给「并入上一场」的场：前一场离得够近、没跨馆（utils/sessionMerge.mergeableIds） */
  const mergeable = useMemo(() => mergeableIds(workouts), [workouts]);
  // 长按菜单的「继续这场」：只给刚在这台设备上点了结束的场（utils/sessionDate.canResumeFinished）
  const [expandedWorkoutId, setExpandedWorkoutId] = useState<string | null>(null);
  const [collapsedGroups, setCollapsedGroups] = useState<Set<string>>(new Set());

  // 周视图按首选项「每周开始于」分组（模块缓存，改了要重算）
  const weekStart = appPrefsNow().weekStart;
  const grouped = useMemo(() => {
    const sorted = [...workouts].sort(
      (a, b) => new Date(b.date).getTime() - new Date(a.date).getTime(),
    );
    const map = new Map<
      string,
      { label: string; sub?: string; sortKey: string; workouts: WorkoutSession[] }
    >();
    for (const w of sorted) {
      if (!w.date) continue;
      const info = getGroupInfo(new Date(w.date), granularity, lang);
      if (!map.has(info.key)) {
        map.set(info.key, { label: info.label, sub: info.sub, sortKey: info.sortKey, workouts: [] });
      }
      map.get(info.key)!.workouts.push(w);
    }
    return Array.from(map.entries())
      .map(([key, value]) => ({ key, ...value }))
      .sort((a, b) => b.sortKey.localeCompare(a.sortKey));
  }, [workouts, granularity, lang, weekStart]);

  // 分段渲染：组头的场数 / 组数照旧按整组算，只是卡片先挂前 limit 场；哨兵进视口（提前 800px）就续一段
  const [limit, setLimit] = useState(() => {
    const day = peekTimelineDay();
    return Math.max(keptLimit, day ? timelineLimitFor(workouts.map(w => w.date), day) : 0);
  });
  const hasMore = workouts.length > limit;
  const sentinelRef = useRef<HTMLDivElement>(null);
  // 用 layout effect：换页那次提交里就摘掉监听，新页面把滚动条夹短触发的 scroll 不会记到这里来
  useLayoutEffect(() => {
    const keep = () => {
      keptLimit = window.scrollY > window.innerHeight ? limit : PAGE_SESSIONS;
    };
    keep();
    window.addEventListener('scroll', keep, { passive: true });
    return () => window.removeEventListener('scroll', keep);
  }, [limit]);
  // 从「我的」页活跃度过来：展开到包含那天，卡挂上之后滚到那天第一张卡（一场都没有就放弃）
  useEffect(() => {
    const day = peekTimelineDay();
    if (!day) return;
    const need = timelineLimitFor(workouts.map(w => w.date), day);
    if (need > limit) {
      setLimit(need);
      return;
    }
    const toGroup = peekTimelineGroup();
    clearTimelineDay();
    if (!need) return;
    // 不在清理里取消：开发模式的严格模式会把这个 effect 跑两遍，第一遍已经把「想看的那天」清了
    requestAnimationFrame(() => {
      const card = document.querySelector(`[data-day="${day}"]`);
      // 「看这周 / 看这月」滚到那一组的组头：先要看到的是这一组的合计
      ((toGroup && card?.closest('[data-group]')) || card)?.scrollIntoView({ block: 'start' });
    });
  }, [workouts, limit]);
  useEffect(() => {
    const el = sentinelRef.current;
    if (!hasMore || !el) return;
    const io = new IntersectionObserver(
      entries => {
        if (entries.some(e => e.isIntersecting)) setLimit(n => n + PAGE_SESSIONS);
      },
      { rootMargin: '800px 0px' },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [hasMore, limit]);

  if (workouts.length === 0) {
    return (
      <div className="ui-card p-8 text-center text-secondary text-small">
        {isCN ? '还没有训练记录' : 'No workouts yet'}
      </div>
    );
  }

  // 段落标题看「本周」：每组都要比，提到循环外算一次
  const thisWeek = getISOWeekKey(new Date()).key;
  // 每组之前已经排了多少场，用来按 limit 截卡片
  const cardsBefore: number[] = [];
  grouped.reduce((n, g, i) => ((cardsBefore[i] = n), n + g.workouts.length), 0);

  const toggleGroup = (key: string) => {
    setCollapsedGroups((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  return (
    <div className={granularity === 'day' ? 'space-y-2' : 'space-y-5'}>
      {/* 分组列表。
          天粒度下一个组就是一天 —— 组头与卡片会把日期和计数各说两遍。所以天粒度
          不要组头，日期由卡片最左边那一列承担，月份降级成一条轻标题（见 mergedGroup）。
          一天练了两场也一样，就是同一天并排两张卡（2026-10-16 用户定：不另起一种样式）。
          周/月/年粒度仍然走原来的组头。 */}
      <div className={granularity === 'day' ? 'space-y-2' : 'space-y-5'}>
      {grouped.map((group, gi) => {
        const before = cardsBefore[gi];
        if (before >= limit) return null;
        const shown = group.workouts.slice(0, limit - before);
        const totalExercises = group.workouts.reduce(
          (s, w) => s + (w.exercises?.length || 0),
          0,
        );
        const totalSets = group.workouts.reduce(
          (s, w) => s + (w.exercises?.reduce((ss, ex) => ss + realSets(ex).length, 0) || 0),
          0,
        );
        const isCollapsed = collapsedGroups.has(group.key);
        const mergedGroup = granularity === 'day';

        // 天粒度下段落（本周 / 某年某月）换了就起一条轻标题，不管下面是单场卡片还是一天多场的组头 ——
        // 多场组头只说是哪天，不说属于哪一段，漏了标题，后面上周的卡会读成还在「本周」下面。
        // 本周的几场标「本周」（2026-10-15 用户定）：标「2026 年 10 月」会让人以为下面几张卡是同一天。
        const sectionOf = (d: Date) =>
          getISOWeekKey(d).key === thisWeek ? 'this-week' : `${d.getFullYear()}-${d.getMonth()}`;
        const monthLabel = (() => {
          if (granularity !== 'day') return null;
          const d = new Date(group.workouts[0].date);
          const prev = gi > 0 ? grouped[gi - 1] : null;
          const prevD = prev?.workouts?.[0]?.date ? new Date(prev.workouts[0].date) : null;
          if (prevD && sectionOf(prevD) === sectionOf(d)) return null;
          if (sectionOf(d) === 'this-week') return isCN ? '本周' : 'This week';
          return isCN
            ? `${d.getFullYear()} 年 ${d.getMonth() + 1} 月`
            : dateFormat('en-US', { year: 'numeric', month: 'long' }).format(d);
        })();
        const sectionTitle = monthLabel && (
          <div className="px-1 pt-2 text-micro tracking-[0.14em] text-tertiary font-medium">
            {monthLabel}
          </div>
        );

        if (mergedGroup) {
          return (
            <div key={group.key} className="space-y-2">
              {sectionTitle}
              {shown.map((w) => (
                <SessionCard
                  key={w.id}
                  w={w}
                  lang={lang}
                  merged
                  isExpanded={expandedWorkoutId === w.id}
                  onToggleExpand={() =>
                    setExpandedWorkoutId(expandedWorkoutId === w.id ? null : w.id)
                  }
                  renderSetCapsule={renderSetCapsule}
                  onEdit={exId => onEditWorkout(w.id, exId)}
                  onDelete={() => onDeleteWorkout(w.id)}
                  onMerge={() => onMergeIntoPrevious(w.id)}
                  onCopy={() => onCopyToToday(w.id)}
                  onTemplate={() => onSaveAsTemplate(w.id)}
                  onResume={() => onResumeFinished(w.id)}
                  canResume={now => canResumeFinished(w, readFinishMarks(), now)}
                  canMerge={mergeable.has(w.id)}
                />
              ))}
            </div>
          );
        }

        return (
          <div key={group.key} data-group className="space-y-2 scroll-mt-32">
            {sectionTitle}
            {/* 组头：可折叠 */}
            <button
              type="button"
              onClick={() => toggleGroup(group.key)}
              className="w-full flex items-center justify-between px-1 py-2 group"
            >
              <div className="flex items-center gap-2 min-w-0 text-left">
                <CalendarSearch size={14} className="flex-none text-accent" strokeWidth={2} />
                <div className="min-w-0">
                  <h3 className="text-small font-bold text-primary truncate">{group.label}</h3>
                  {group.sub && (
                    <div className="text-micro text-tertiary font-medium tabular-nums">{group.sub}</div>
                  )}
                </div>
              </div>
              {/* 统计不许折行：被挤时让标题截断，不让「16 动作」拆成两行 */}
              <div className="flex-none whitespace-nowrap flex items-center gap-2.5 text-micro text-tertiary font-medium">
                <span>
                  {group.workouts.filter(hasWorkSets).length} {isCN ? '场' : 'sess.'}
                </span>
                <span className="text-divider">·</span>
                <span>
                  {totalExercises} {isCN ? '动作' : 'ex.'}
                </span>
                <span className="text-divider">·</span>
                <span>
                  {totalSets} {isCN ? '组' : plural(totalSets, 'set')}
                </span>
                {isCollapsed ? (
                  <ChevronDown size={14} className="text-secondary" />
                ) : (
                  <ChevronUp size={14} className="text-secondary" />
                )}
              </div>
            </button>

            {!isCollapsed &&
              shown.map((w) => (
                <SessionCard
                  key={w.id}
                  w={w}
                  lang={lang}
                  isExpanded={expandedWorkoutId === w.id}
                  onToggleExpand={() =>
                    setExpandedWorkoutId(expandedWorkoutId === w.id ? null : w.id)
                  }
                  renderSetCapsule={renderSetCapsule}
                  onEdit={exId => onEditWorkout(w.id, exId)}
                  onDelete={() => onDeleteWorkout(w.id)}
                  onMerge={() => onMergeIntoPrevious(w.id)}
                  onCopy={() => onCopyToToday(w.id)}
                  onTemplate={() => onSaveAsTemplate(w.id)}
                  onResume={() => onResumeFinished(w.id)}
                  canResume={now => canResumeFinished(w, readFinishMarks(), now)}
                  canMerge={mergeable.has(w.id)}
                  merged={false}
                />
              ))}
          </div>
        );
      })}
      </div>
      {hasMore && <div ref={sentinelRef} aria-hidden className="h-px" />}
    </div>
  );
};
