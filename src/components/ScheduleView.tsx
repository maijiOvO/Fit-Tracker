/**
 * 训练计划 -> 日程：月历 + 当日详情
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Plus, Play, Trash2, Edit2, CalendarClock, Ban, RotateCcw } from 'lucide-react';
import { Language, ScheduledWorkout } from '../../types';
import { translations } from '../../translations';
import { useScheduleContext } from '../contexts';
import { useExercisePrefs } from '../contexts/ExercisePrefsContext';
import ScheduleEditorModal, { type PlanPickerHost } from './ScheduleEditorModal';
import { formatLoad } from '../utils/setWrite';
import { MiniPlates, planSide, plateWords } from './MiniPlates';
import { barWeight } from '../utils/plates';
import { EQ_BARBELL } from '../utils/exerciseAttrs';
import { mergeOverride } from '../utils/exerciseOverride';
import { haptic, H } from '../utils/haptics';
import { armSwallow, disarmSwallow, newClickSwallow, takeSwallow } from '../utils/tap';
import { dayOfWeekIndex, localYmd, rotateWeekdays } from '../utils/dateUtils';
import { useToday } from '../hooks/useToday';

/* ── 翻月横滑 §12.9：松手判定与弹层同一套速度投影数学（§5.3） ── */
/** 横向位移 ≥12px 且横>竖才认定是翻月（同 §12.3 scrub 的 12px 规则） */
const SWIPE_ENGAGE_PX = 12;
/** 位移阈值：占月历宽度的比例 */
const SWIPE_COMMIT_FRAC = 0.28;
/** 速度阈值 px/ms */
const SWIPE_COMMIT_VEL = 0.6;


interface ScheduleViewProps {
  lang: Language;
  unit: 'kg' | 'lbs';
  onStartScheduledSession: (scheduleId: string) => void;
  pickerHost: PlanPickerHost;
}

/** 日期键所在那个月的 1 号（本地零点） */
const monthOfKey = (key: string): Date => {
  const [y, m] = key.split('-').map(Number);
  return new Date(y, m - 1, 1);
};

function buildMonthGrid(viewMonth: Date): { date: Date; inMonth: boolean }[] {
  const first = new Date(viewMonth.getFullYear(), viewMonth.getMonth(), 1);
  const startWeekDay = dayOfWeekIndex(first); // 按首选项「每周开始于」
  const startDate = new Date(first);
  startDate.setDate(first.getDate() - startWeekDay);

  const cells: { date: Date; inMonth: boolean }[] = [];
  for (let i = 0; i < 42; i++) {
    const d = new Date(startDate);
    d.setDate(startDate.getDate() + i);
    cells.push({ date: d, inMonth: d.getMonth() === viewMonth.getMonth() });
  }
  return cells;
}

function formatMonthLabel(d: Date, lang: Language): string {
  if (lang === Language.CN) {
    return `${d.getFullYear()} 年 ${d.getMonth() + 1} 月`;
  }
  return d.toLocaleString('en-US', { year: 'numeric', month: 'long' });
}

/** 当日详情的标题：「11月13日 周四」/「Thu, Nov 13」（审查 D12：原来直接显示 2026-11-13） */
function formatDayLabel(ymd: string, lang: Language): string {
  const [y, m, d] = ymd.split('-').map(Number);
  const date = new Date(y, m - 1, d);
  return lang === Language.CN
    ? date.toLocaleDateString('zh-CN', { month: 'long', day: 'numeric', weekday: 'short' })
    : date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', weekday: 'short' });
}

function statusBadge(status: ScheduledWorkout['status'], lang: Language) {
  if (status === 'completed') {
    return { label: translations.scheduleCompleted[lang], cls: 'bg-success/15 text-success' };
  }
  if (status === 'skipped') {
    return { label: translations.scheduleSkipped[lang], cls: 'bg-tertiary/15 text-tertiary' };
  }
  return { label: translations.schedulePlanned[lang], cls: 'bg-accent-soft text-accent' };
}

/** 所看的月和选中的那天：切到「训练目标」或别的页再回来，日程是重挂的，不记就回到今天 */
let keptView: { today: string; viewMonth: Date; selectedDate: string } | null = null;

const ScheduleView: React.FC<ScheduleViewProps> = ({ lang, unit, onStartScheduledSession, pickerHost }) => {
  const { schedules, schedulesByDate, updateSchedule, deleteSchedule } = useScheduleContext();
  // 计划里存的是排计划那天的名字；改过名后要显示现名
  const { resolveName, findExerciseDef, attrsOf, exerciseOverrides, getTagName } = useExercisePrefs();

  const todayKey = useToday();
  // 接着上次看的那天（同一天之内；隔了天就从今天起）
  const resume = keptView?.today === todayKey ? keptView : null;
  const [viewMonth, setViewMonth] = useState<Date>(() => resume?.viewMonth ?? monthOfKey(todayKey));
  const [selectedDate, setSelectedDate] = useState<string>(resume?.selectedDate ?? todayKey);
  useEffect(() => {
    keptView = { today: todayKey, viewMonth, selectedDate };
  }, [todayKey, viewMonth, selectedDate]);
  // 跨过零点（审查 C78）：选中日、所看的月还停在旧的今天就跟到新的今天；用户翻到别处的不动
  const prevToday = useRef(todayKey);
  useEffect(() => {
    const old = prevToday.current;
    if (old === todayKey) return;
    prevToday.current = todayKey;
    setSelectedDate(d => (d === old ? todayKey : d));
    const oldMonth = monthOfKey(old).getTime();
    setViewMonth(v => (v.getTime() === oldMonth ? monthOfKey(todayKey) : v));
  }, [todayKey]);

  const [editorOpen, setEditorOpen] = useState(false);
  const [editorTarget, setEditorTarget] = useState<ScheduledWorkout | null>(null);

  const daySchedules = schedulesByDate(selectedDate);

  /* ── 翻月横滑：1:1 跟手 + 速度投影松手；‹ › 按钮走同一段落定动画 ── */
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const trackRef = useRef<HTMLDivElement | null>(null);
  const swipeRef = useRef<{
    pid: number;
    x0: number;
    y0: number;
    engaged: boolean;
    dx: number;
    lastX: number;
    lastT: number;
    v: number;
  } | null>(null);
  const animatingRef = useRef(false);
  /**
   * 拖完吞掉那次 click（时间戳，不用布尔——§12.3 粘滞布尔的教训）。吞一次就作废，下一次按下也作废：
   * 安卓上横滑翻月后不一定补发 click，那时紧跟着的第一下真点日期带着 pointerdown，不该被吞（审查 navigation-overlays#5）
   */
  const swallowRef = useRef(newClickSwallow());

  const shiftMonth = (base: Date, k: number) =>
    new Date(base.getFullYear(), base.getMonth() + k, 1);

  /** 翻到相邻月。settleMs 由甩速决定：clamp(剩余距离/速度, 120, 260)（§5.3 弹层公式） */
  const flip = useCallback((dir: 1 | -1, settleMs = 220) => {
    const track = trackRef.current;
    if (!track || animatingRef.current) return;
    animatingRef.current = true;
    let fired = false; // transitionend 和兜底 timer 只许进一个（demo 里双触发翻过两个月）
    const done = () => {
      if (fired) return;
      fired = true;
      track.removeEventListener('transitionend', done);
      animatingRef.current = false;
      setViewMonth(v => shiftMonth(v, dir));
      // 重新居中要在同一帧内不带过渡地完成，React 换月重渲染前先归位
      track.style.transition = 'none';
      track.style.transform = 'translateX(-33.3333%)';
      requestAnimationFrame(() => {
        track.style.transition = '';
      });
      haptic(H.tap);
    };
    track.addEventListener('transitionend', done);
    track.style.transition = `transform ${settleMs}ms var(--ease-paper)`;
    track.style.transform = `translateX(${dir > 0 ? -66.6667 : 0}%)`;
    window.setTimeout(done, settleMs + 80);
  }, []);

  const snapBack = useCallback((settleMs: number) => {
    const track = trackRef.current;
    if (!track) return;
    animatingRef.current = true;
    let fired = false;
    const done = () => {
      if (fired) return;
      fired = true;
      track.removeEventListener('transitionend', done);
      animatingRef.current = false;
    };
    track.addEventListener('transitionend', done);
    track.style.transition = `transform ${settleMs}ms var(--ease-paper)`;
    track.style.transform = 'translateX(-33.3333%)';
    window.setTimeout(done, settleMs + 80);
  }, []);

  const onSwipeDown = (e: React.PointerEvent) => {
    if (!e.isPrimary || animatingRef.current) return;
    swipeRef.current = {
      pid: e.pointerId,
      x0: e.clientX,
      y0: e.clientY,
      engaged: false,
      dx: 0,
      lastX: e.clientX,
      lastT: e.timeStamp,
      v: 0,
    };
  };
  const onSwipeMove = (e: React.PointerEvent) => {
    const d = swipeRef.current;
    if (!d || e.pointerId !== d.pid) return;
    const dx = e.clientX - d.x0;
    const dy = e.clientY - d.y0;
    if (!d.engaged) {
      if (Math.abs(dx) < SWIPE_ENGAGE_PX || Math.abs(dx) <= Math.abs(dy)) {
        if (Math.abs(dy) > 24) swipeRef.current = null; // 明显在竖滑：撒手
        return;
      }
      d.engaged = true;
      try {
        viewportRef.current?.setPointerCapture(d.pid);
      } catch {
        /* 合成事件没有真指针 */
      }
    }
    // 速度 EMA；⚠️ dt 钳到 ≥1：高刷屏同毫秒两次 move 会把最快读成 0（§12.3）
    const dt = Math.max(1, e.timeStamp - d.lastT);
    d.v = d.v * 0.8 + ((e.clientX - d.lastX) / dt) * 0.2;
    d.lastX = e.clientX;
    d.lastT = e.timeStamp;
    d.dx = dx;
    const track = trackRef.current;
    if (track) {
      track.style.transition = 'none';
      track.style.transform = `translateX(calc(-33.3333% + ${dx}px))`;
    }
  };
  const onSwipeEnd = (e: React.PointerEvent) => {
    const d = swipeRef.current;
    if (!d || e.pointerId !== d.pid) return;
    swipeRef.current = null;
    if (!d.engaged) return;
    armSwallow(swallowRef.current, performance.now());
    const W = viewportRef.current?.clientWidth || 1;
    const commitByV = Math.abs(d.v) > SWIPE_COMMIT_VEL;
    const commit = commitByV || Math.abs(d.dx) > W * SWIPE_COMMIT_FRAC;
    // 方向：速度够快听速度的，否则听位移的
    const dir = (commitByV ? -Math.sign(d.v) : -Math.sign(d.dx)) as 1 | -1;
    const remain = commit ? W - Math.abs(d.dx) : Math.abs(d.dx);
    const ms = Math.min(260, Math.max(120, remain / Math.max(Math.abs(d.v), 0.8)));
    if (!commit || !dir) snapBack(ms);
    else flip(dir, ms);
  };
  const onSwipeClickCapture = (e: React.MouseEvent) => {
    if (takeSwallow(swallowRef.current, performance.now(), 300)) {
      e.preventDefault();
      e.stopPropagation();
    }
  };

  const weekDays = rotateWeekdays(lang === Language.CN ? ['日', '一', '二', '三', '四', '五', '六'] : ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']);

  const openNew = () => {
    setEditorTarget(null);
    setEditorOpen(true);
  };
  const openEdit = (s: ScheduledWorkout) => {
    setEditorTarget(s);
    setEditorOpen(true);
  };

  /** 标记跳过：一点就生效，点错了用顶栏的全局撤销（2026-10-25，原来是撤销条） */
  const markSkipped = async (s: ScheduledWorkout) => {
    await updateSchedule({ ...s, status: 'skipped', updatedAt: new Date().toISOString() });
  };
  // 删计划不确认：顶栏的全局撤销就是保险（留确认框的只有 design-ink-and-paper §12.5 通则 3 的例外名单）
  const onDelete = async (s: ScheduledWorkout) => {
    await deleteSchedule(s.id);
  };

  return (
    <div className="space-y-4">
      {/* 月份切换 */}
      <div className="flex items-center justify-between">
        <button
          aria-label="prev-month"
          onClick={() => flip(-1)}
          className="tap-44 p-2 rounded-chip text-secondary hover:text-primary hover:bg-card-hover transition-colors"
        >
          <ChevronLeft size={18} strokeWidth={1.75} />
        </button>
        <div className="font-display text-lg text-primary tabular-nums">
          {formatMonthLabel(viewMonth, lang)}
        </div>
        <div className="flex items-center gap-1">
          <button
            onClick={() => {
              setViewMonth(monthOfKey(todayKey));
              setSelectedDate(todayKey);
            }}
            className="tap-44 text-xs px-2 py-1 rounded-chip border border-divider text-secondary hover:text-primary hover:bg-card-hover transition-colors"
          >
            {lang === Language.CN ? '今天' : 'Today'}
          </button>
          <button
            aria-label="next-month"
            onClick={() => flip(1)}
            className="tap-44 p-2 rounded-chip text-secondary hover:text-primary hover:bg-card-hover transition-colors"
          >
            <ChevronRight size={18} strokeWidth={1.75} />
          </button>
        </div>
      </div>

      {/* 月历 §12.9：日期区左右拖 1:1 跟手翻月。‹ › 按钮保留——手势是加速器不是唯一入口。
          热区 touch-pan-y：竖滑照旧交给页面，横向 ≥12px 且横>竖才接管。 */}
      <div className="ui-card p-3" data-testid="month-calendar">
        <div className="grid grid-cols-7 gap-1 mb-1">
          {weekDays.map(w => (
            <div key={w} className="text-center text-micro text-tertiary font-medium py-1">{w}</div>
          ))}
        </div>
        <div
          ref={viewportRef}
          className="overflow-hidden touch-pan-y"
          // 作废挂在捕获阶段、在 onSwipeDown 的 animatingRef 提前返回之外：翻月动画中的那次按下也得清掉窗口
          onPointerDownCapture={() => disarmSwallow(swallowRef.current)}
          onPointerDown={onSwipeDown}
          onPointerMove={onSwipeMove}
          onPointerUp={onSwipeEnd}
          onPointerCancel={onSwipeEnd}
          onClickCapture={onSwipeClickCapture}
        >
          <div
            ref={trackRef}
            className="flex w-[300%]"
            style={{ transform: 'translateX(-33.3333%)' }}
          >
            {[-1, 0, 1].map(k => {
              const month = shiftMonth(viewMonth, k);
              return (
                <div
                  key={`${month.getFullYear()}-${month.getMonth()}`}
                  className="w-1/3 flex-none grid grid-cols-7 gap-1"
                >
                  {buildMonthGrid(month).map(({ date, inMonth }) => {
                    const iso = localYmd(date);
                    const list = schedulesByDate(iso);
                    const isSelected = iso === selectedDate;
                    const isToday = iso === todayKey;
                    const hasPlanned = list.some(x => x.status === 'planned');
                    const hasDone = list.some(x => x.status === 'completed');
                    return (
                      <button
                        key={iso}
                        onClick={() => setSelectedDate(iso)}
                        data-testid={k === 0 ? `day-${iso}` : undefined}
                        className={`relative aspect-square rounded-chip text-xs font-mono transition-colors flex flex-col items-center justify-center
                          ${isSelected ? 'bg-accent text-on-accent' : inMonth ? 'text-primary hover:bg-card-hover' : 'text-tertiary'}
                          ${isToday && !isSelected ? 'ring-1 ring-accent/60' : ''}
                        `}
                      >
                        <span>{date.getDate()}</span>
                        {list.length > 0 && (
                          <span
                            className={`mt-0.5 inline-flex gap-0.5 ${isSelected ? 'opacity-90' : ''}`}
                            aria-hidden
                          >
                            {hasPlanned && <span className="w-1 h-1 rounded-full bg-accent" />}
                            {hasDone && <span className="w-1 h-1 rounded-full bg-success" />}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* 当日详情 */}
      <div className="space-y-2" data-testid="day-detail-panel">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 text-secondary text-small">
            <CalendarClock size={16} strokeWidth={1.75} />
            <span data-testid="day-detail-date">{formatDayLabel(selectedDate, lang)}</span>
          </div>
          <button
            onClick={openNew}
            data-testid="schedule-add-btn"
            // 次要样式：实心强调色留给日历上的选中日、计划卡的「开始」和右下角「开练」（2026-10-22 界面审查：一屏一个主操作）
            className="tap-44 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-control bg-btn text-primary border border-divider text-small font-medium active:scale-press-sm transition [&>svg]:text-accent"
          >
            <Plus size={16} strokeWidth={2} />
            {translations.scheduleAdd[lang]}
          </button>
        </div>

        {daySchedules.length === 0 ? (
          <div className="ui-card p-6 text-center text-tertiary text-small">
            {translations.scheduleEmptyDay[lang]}
          </div>
        ) : (
          daySchedules.map(s => {
            const badge = statusBadge(s.status, lang);
            return (
              <div key={s.id} className="ui-card p-4 space-y-3" data-testid={`schedule-item-${s.id}`}>
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <h4 className="font-semibold text-primary truncate">
                        {s.title || (lang === Language.CN ? '未命名训练' : 'Untitled workout')}
                      </h4>
                      <span className={`text-micro font-normal px-2 py-0.5 rounded-chip ${badge.cls}`}>{badge.label}</span>
                    </div>
                    {s.bodyParts.length > 0 && (
                      <div className="mt-1 flex flex-wrap gap-1">
                        {/* 走 getTagName：跟着改名；已删的自建部位取到空名，不列 */}
                        {s.bodyParts.map(tag => ({ tag, name: getTagName(tag) })).filter(p => p.name).map(p => (
                          <span key={p.tag} className="text-micro font-normal px-2 py-0.5 rounded-chip bg-inset text-secondary">
                            {p.name}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                  {/* 32px 的按钮补到 44 热区，两颗至少隔 12px 才不互相盖住（审查 D13）；删错了用顶栏全局撤销 */}
                  <div className="flex items-center gap-3 shrink-0">
                    <button
                      onClick={() => openEdit(s)}
                      aria-label="edit"
                      className="tap-44 p-2 text-tertiary hover:text-accent hover:bg-accent-soft rounded-chip transition-colors"
                    >
                      <Edit2 size={16} strokeWidth={1.75} />
                    </button>
                    <button
                      onClick={() => onDelete(s)}
                      aria-label="delete"
                      className="tap-44 p-2 text-tertiary active:bg-card-hover rounded-chip transition-colors"
                    >
                      <Trash2 size={16} strokeWidth={1.75} />
                    </button>
                  </div>
                </div>

                {s.exercises.length === 0 ? (
                  <div className="text-xs text-tertiary">{translations.scheduleNoExercises[lang]}</div>
                ) : (
                  <ul className="space-y-1.5">
                    {s.exercises.map(ex => {
                      // 杠铃 / 挂片器械的目标重量画成配片，下面写每边要准备的片（「杠铃片」阶段二）：
                      // 计划是「去之前想好挂什么」，正好是片子语言最有用的地方。哑铃、配重片照旧只写数字。
                      const def = findExerciseDef(ex.name);
                      // 器材按覆盖层之后的（内置动作改过器材 / 阻力的按现状，审查 C105）
                      const a = def ? attrsOf(mergeOverride(def, exerciseOverrides[def.id])) : undefined;
                      const side =
                        a?.resistance === 'plates' && ex.targetWeight
                          ? planSide(ex.targetWeight, unit, a.equipment === EQ_BARBELL ? barWeight(undefined, unit) : 0)
                          : null;
                      return (
                        <li key={ex.id} className="border border-divider rounded-chip px-3 py-2">
                          <div className="flex items-center justify-between gap-2 text-small">
                            <span className="text-primary truncate">{resolveName(ex.name)}</span>
                            <span className="flex items-center gap-2 font-mono tabular-nums text-secondary text-xs">
                              {side && <MiniPlates perSide={side.perSide} unit={unit} />}
                              <span>
                                {ex.targetSets ? `${ex.targetSets}×` : ''}
                                {ex.targetReps ?? ''}
                                {ex.targetWeight ? ` · ${Math.round(Number(formatLoad(ex.targetWeight, unit)) * 10) / 10}${unit === 'lbs' ? 'lb' : 'kg'}` : ''}
                              </span>
                            </span>
                          </div>
                          {side && (
                            <div className="mt-0.5 text-micro font-normal text-tertiary">
                              {lang === Language.CN ? '每边：' : 'Per side: '}
                              {plateWords(side.perSide, unit, lang === Language.CN)}
                              {side.approx !== null &&
                                (lang === Language.CN
                                  ? `（凑不整，最接近 ${side.approx} ${unit === 'lbs' ? 'lb' : 'kg'}）`
                                  : ` (closest: ${side.approx} ${unit === 'lbs' ? 'lb' : 'kg'})`)}
                            </div>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                )}

                {s.notes && <p className="text-xs text-secondary whitespace-pre-line">{s.notes}</p>}

                {s.status === 'planned' && (
                  <div className="flex items-center gap-3 pt-1">
                    <button
                      onClick={() => onStartScheduledSession(s.id)}
                      data-testid={`schedule-start-${s.id}`}
                      className="min-h-[44px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-control bg-accent text-on-accent text-small font-medium hover:opacity-90 active:scale-press-sm transition"
                    >
                      <Play size={14} strokeWidth={2} />
                      {translations.scheduleStartSession[lang]}
                    </button>
                    <button
                      onClick={() => markSkipped(s)}
                      className="min-h-[44px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-control border border-divider text-secondary text-small hover:text-primary hover:bg-card-hover transition"
                    >
                      <Ban size={14} strokeWidth={1.75} />
                      {translations.scheduleMarkSkipped[lang]}
                    </button>
                  </div>
                )}
                {/* 跳过的计划能改回来（审查 A21：原来标了跳过就只剩删除） */}
                {s.status === 'skipped' && (
                  <div className="flex items-center gap-2 pt-1">
                    <button
                      onClick={() => void updateSchedule({ ...s, status: 'planned', updatedAt: new Date().toISOString() })}
                      data-testid={`schedule-unskip-${s.id}`}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-control border border-divider text-secondary text-small hover:text-primary hover:bg-card-hover transition"
                    >
                      <RotateCcw size={14} strokeWidth={1.75} />
                      {lang === Language.CN ? '改回计划中' : 'Back to planned'}
                    </button>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      {/* 仅订阅 schedules 用于让月历点呈现，本身无副作用 */}
      <span className="sr-only" data-testid="schedule-count">
        {schedules.length}
      </span>

      {editorOpen && (
        <ScheduleEditorModal
          lang={lang}
          unit={unit}
          defaultDate={selectedDate}
          editingSchedule={editorTarget}
          onClose={() => setEditorOpen(false)}
          pickerHost={pickerHost}
        />
      )}
    </div>
  );
};

export default ScheduleView;
