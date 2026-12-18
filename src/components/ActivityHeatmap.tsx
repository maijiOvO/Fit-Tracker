/**
 * 训练活跃度热力图 —— 规格 §6.5
 *
 * 自绘替换 react-calendar-heatmap：后者靠 `!important` + `translateX(45px)`
 * 这类魔法数字硬撑版式，且颜色写死在 heatmap.css 里、不随主题走。
 *
 * 三档刻度（天 / 周 / 月，和首页时间线的档位同名同义）：
 *   天 —— 一格一天，格里写日期；深浅按【当日总组数】分档，不是场数：
 *         单人自用一天几乎只有 1 场，按场数分档会退化成一张二值图（有/无）。
 *   周 —— 一格一周，一行一个月；月 —— 一格一个月，一行一年。这两档深浅按【练了几天】。
 * 换档：点右上角的档位，或两指在图上捏合（往粗走一档）/ 张开（往细走一档）。
 * 点一格只读数（下面那行写出完整日期和数），要看那几场再点行尾的「看这天 / 周 / 月」回首页时间线。
 *
 * 格子色由 --accent 派生：color-mix 一个公式盖住深浅两个主题，
 * 令牌一变它跟着变，不需要第二份调色板。
 */
import React, { useEffect, useMemo, useState } from 'react';
import { Activity, ChevronDown, ChevronRight } from 'lucide-react';
import { Language } from '../../types';
import { plural } from '../utils/format';
import { dateFormat, localYmd, dayOfWeekIndex, rotateWeekdays } from '../utils/dateUtils';
import { appPrefsNow } from '../../services/appPrefs';
import { storage } from '../../services/appStorage';
import { heatmapCells, heatmapMonthRows, heatmapWeekRows, heatScaleStep, type HeatBucket, type HeatScale } from '../utils/heatmapDays';
import { haptic, H } from '../utils/haptics';
import { usePinch } from '../hooks/usePinch';
import { useToday } from '../hooks/useToday';

export interface HeatmapDay {
  /** YYYY-MM-DD */
  date: string;
  /** 当日总组数 */
  sets: number;
  /** 当日场数，只用于提示文案 */
  sessions: number;
}

interface Props {
  days: HeatmapDay[];
  lang: Language;
  /** 点读行的「看这天 / 周 / 月」：ymd 是那一格里最近练的那天 */
  onJump: (ymd: string, scale: HeatScale) => void;
  /** 破了纪录的日子（本地日期 YYYY-MM-DD）：天刻度的格子角上画一颗镁粉白点（「杠铃片」阶段二，纪录 = 镁粉） */
  prDays: Set<string>;
}

/** 网格、连续周数与 heatmapData 的日键必须同一个函数（本地日期） */
const ymd = localYmd;

/** 天刻度收起时显示几周。「我的」页面里整张图太占纵向高度，只留 5 行。 */
const COLLAPSED_WEEKS = 5;

const SCALE_KEY = 'fitlog_heatmap_scale';
const SCALES = [
  ['day', '天', 'D'],
  ['week', '周', 'W'],
  ['month', '月', 'M'],
] as const;

const dateOf = (key: string): Date => {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d);
};

const heatStyle = (level: number): React.CSSProperties => ({
  ['--lvl' as string]: level,
  background: level === 0 ? 'var(--bg-inset)' : 'color-mix(in srgb, var(--accent) calc(var(--lvl) * 22%), var(--bg-inset))',
});

/** 选中的那格描墨色粗圈；今天（本周 / 本月）没被选中时描一圈强调色 */
const ringOf = (selected: boolean, current: boolean): string =>
  selected ? ' ring-2 ring-primary ring-offset-1 ring-offset-card' : current ? ' ring-1 ring-accent ring-offset-1 ring-offset-card' : '';

/** 天刻度格子里的字：每月 1 号写月份、1 月 1 号写年份，往回看时知道翻到了哪个月哪一年 */
function dayText(key: string, isCn: boolean): string {
  const d = dateOf(key);
  if (d.getDate() !== 1) return String(d.getDate());
  if (d.getMonth() === 0) return isCn ? `${String(d.getFullYear()).slice(2)}年` : `'${String(d.getFullYear()).slice(2)}`;
  return isCn ? `${d.getMonth() + 1}月` : dateFormat('en-US', { month: 'short' }).format(d);
}

function dayLabel(key: string, isCn: boolean): string {
  const d = dateOf(key);
  return isCn
    ? `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日 ${dateFormat('zh-CN', { weekday: 'short' }).format(d)}`
    : dateFormat('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' }).format(d);
}

/** 「2026年12月7日–13日」：后一头和前一头相同的年、月不重复写 */
function weekLabel(b: HeatBucket, isCn: boolean): string {
  const s = dateOf(b.start);
  const e = dateOf(b.end);
  const sameYear = s.getFullYear() === e.getFullYear();
  const sameMonth = sameYear && s.getMonth() === e.getMonth();
  if (isCn) {
    const tail = sameMonth ? `${e.getDate()}日` : `${sameYear ? '' : `${e.getFullYear()}年`}${e.getMonth() + 1}月${e.getDate()}日`;
    return `${s.getFullYear()}年${s.getMonth() + 1}月${s.getDate()}日–${tail}`;
  }
  const md = dateFormat('en-US', { month: 'short', day: 'numeric' });
  if (!sameYear) return `${md.format(s)}, ${s.getFullYear()} – ${md.format(e)}, ${e.getFullYear()}`;
  return `${md.format(s)} – ${sameMonth ? e.getDate() : md.format(e)}, ${e.getFullYear()}`;
}

function monthLabel(key: string, isCn: boolean): string {
  const d = dateOf(key);
  return isCn ? `${d.getFullYear()}年${d.getMonth() + 1}月` : dateFormat('en-US', { year: 'numeric', month: 'long' }).format(d);
}

export const ActivityHeatmap: React.FC<Props> = ({ days, lang, onJump, prDays }) => {
  const isCn = lang === Language.CN;
  const [scale, setScale] = useState<HeatScale>(() => {
    const saved = storage.getItem(SCALE_KEY);
    return saved === 'week' || saved === 'month' ? saved : 'day';
  });
  useEffect(() => {
    storage.setItem(SCALE_KEY, scale);
  }, [scale]);
  const [expanded, setExpanded] = useState(false);
  /** 点读选中的那一格（它第一天的日期键）；null＝今天所在的那一格。换档就回到今天 */
  const [picked, setPicked] = useState<string | null>(null);
  const pickScale = (s: HeatScale) => {
    setScale(s);
    setPicked(null);
  };
  usePinch('[data-heat-area]', false, dir => {
    const next = heatScaleStep(scale, dir);
    if (next === scale) return;
    pickScale(next);
    haptic(H.pick);
  });
  const weekStart = appPrefsNow().weekStart;

  const todayKey = useToday();

  const streak = useMemo(() => {
    const today = dateOf(todayKey);
    // 连续周数（审查 B10：按天数，休息一天就断，一周练三次的人永远是 1）：
    // 每周（按「每周开始于」）至少练过一次就算这周没断；这周还没练不算断，从上周往回数
    const weekOf = (d: Date) => {
      const w = new Date(d);
      w.setHours(0, 0, 0, 0);
      w.setDate(w.getDate() - dayOfWeekIndex(w));
      return ymd(w);
    };
    const weeks = new Set(days.filter(d => d.sessions > 0).map(d => weekOf(new Date(`${d.date}T12:00:00`))));
    let s = 0;
    const cursor = new Date(today);
    cursor.setDate(cursor.getDate() - dayOfWeekIndex(cursor));
    if (!weeks.has(ymd(cursor))) cursor.setDate(cursor.getDate() - 7);
    while (weeks.has(ymd(cursor))) {
      s += 1;
      cursor.setDate(cursor.getDate() - 7);
    }
    return s;
  }, [days, weekStart, todayKey]);

  const cells = useMemo(() => heatmapCells(days, todayKey), [days, weekStart, todayKey]);
  const rows = useMemo(
    () => (scale === 'week' ? heatmapWeekRows(days, todayKey, prDays) : scale === 'month' ? heatmapMonthRows(days, todayKey, prDays) : []),
    [scale, days, weekStart, todayKey, prDays],
  );

  // 天刻度收起时只留最近 COLLAPSED_WEEKS 行（贴着今天那一端）
  const totalWeeks = Math.ceil(cells.length / 7);
  const canCollapse = scale === 'day' && totalWeeks > COLLAPSED_WEEKS;
  const shown = !canCollapse || expanded ? cells : cells.slice((totalWeeks - COLLAPSED_WEEKS) * 7);
  const buckets = rows.flatMap(r => r.cells).filter((c): c is HeatBucket => c !== null);

  // 统计只覆盖画出来的那些格子——展开、换档时数字跟着变，说的和看到的才是同一件事
  const inRange = shown.filter(c => !c.future && c.sets > 0);
  const activeDays = scale === 'day' ? inRange.length : buckets.reduce((n, b) => n + b.days, 0);
  const totalSets = scale === 'day' ? inRange.reduce((a, c) => a + c.sets, 0) : buckets.reduce((n, b) => n + b.sets, 0);
  const shownWeeks = Math.ceil(shown.length / 7);
  const span =
    scale === 'day'
      ? isCn ? `近 ${shownWeeks} 周` : `Last ${shownWeeks}w`
      : scale === 'week'
        ? isCn ? `近 ${rows.length} 个月` : `Last ${rows.length}mo`
        : rows.length > 1
          ? `${rows[0].key}–${rows[rows.length - 1].key}${isCn ? '年' : ''}`
          : `${rows[0].key}${isCn ? '年' : ''}`;

  const setsText = (n: number) => `${n} ${isCn ? '组' : plural(n, 'set')}`;
  const daysText = (n: number) => (isCn ? `${n} 天` : `${n} ${plural(n, 'day')}`);

  /** 点读行：选中那一格的完整日期、数，和回时间线看的是哪天 */
  const readout = (() => {
    if (scale === 'day') {
      const c = shown.find(x => x.date === (picked ?? todayKey)) ?? shown.find(x => x.isToday);
      if (!c) return null;
      const parts = c.sessions > 0 ? [setsText(c.sets)] : [isCn ? '没有训练' : 'No workout'];
      if (c.sessions > 1) parts.push(`${c.sessions} ${isCn ? '场' : plural(c.sessions, 'session')}`);
      if (prDays.has(c.date)) parts.push(isCn ? '破纪录' : 'PR');
      return { key: c.date, label: dayLabel(c.date, isCn), detail: parts.join(' · '), jump: c.sessions > 0 ? c.date : null, go: isCn ? '看这天' : 'View day' };
    }
    const b = buckets.find(x => x.start === picked) ?? buckets.find(x => x.current);
    if (!b) return null;
    const parts = b.days > 0 ? [isCn ? `练 ${b.days} 天` : `${daysText(b.days)} trained`, setsText(b.sets)] : [isCn ? '没有训练' : 'No workout'];
    if (b.prDays > 0) parts.push(isCn ? `破纪录 ${b.prDays} 天` : `PR on ${daysText(b.prDays)}`);
    return {
      key: b.start,
      label: scale === 'week' ? weekLabel(b, isCn) : monthLabel(b.start, isCn),
      detail: parts.join(' · '),
      jump: b.lastDay,
      go: scale === 'week' ? (isCn ? '看这周' : 'View week') : isCn ? '看这月' : 'View month',
    };
  })();
  const jumpTo = readout?.jump ?? null;

  const weekdays = rotateWeekdays(isCn ? ['日', '一', '二', '三', '四', '五', '六'] : ['S', 'M', 'T', 'W', 'T', 'F', 'S']);

  /** 周 / 月刻度的一格 */
  const bucketCell = (b: HeatBucket, label: string) => (
    <button
      key={b.start}
      type="button"
      aria-label={label}
      aria-pressed={readout?.key === b.start}
      onClick={() => setPicked(b.start)}
      data-testid={`heatmap-cell-${b.start}`}
      className={`h-7 rounded-chip${ringOf(readout?.key === b.start, b.current)}`}
      style={heatStyle(b.level)}
    />
  );

  return (
    <div data-heat-area>
      <div className="flex items-center gap-2 mb-3 px-1">
        <Activity size={13} className="text-accent" strokeWidth={1.75} />
        <h3 className="text-label font-medium text-secondary">{isCn ? '训练活跃度' : 'Activity'}</h3>
        <div className="ml-auto shrink-0 flex gap-0.5 p-0.5 bg-inset rounded-control" role="group" data-testid="heatmap-scale">
          {SCALES.map(([s, cn, en]) => (
            <button
              key={s}
              type="button"
              onClick={() => pickScale(s)}
              aria-pressed={s === scale}
              data-testid={`heatmap-scale-${s}`}
              className={`tap-44 w-8 min-h-[30px] rounded-chip text-xs font-bold ${s === scale ? 'seg-on' : 'text-secondary'}`}
            >
              {isCn ? cn : en}
            </button>
          ))}
        </div>
      </div>

      {/* 眉批式摘要：只读信息不配拥有边框（§6.3） */}
      <div className="flex items-baseline gap-4 mb-3 text-label text-secondary">
        <span>
          {isCn ? '连续' : 'Streak'}{' '}
          <span className="font-mono font-semibold text-data-md text-primary tabular-nums align-baseline">
            {streak}
          </span>{' '}
          {isCn ? '周' : 'wk'}
        </span>
        <span className="text-tertiary tabular-nums">
          {span} · {activeDays} {isCn ? '天有训练' : 'active days'} · {setsText(totalSets)}
        </span>
      </div>

      {scale === 'day' && (
        <>
          <div className="grid grid-cols-7 gap-1 mb-1" aria-hidden>
            {weekdays.map((w, i) => (
              <span key={i} className="text-micro text-tertiary text-center leading-none">
                {w}
              </span>
            ))}
          </div>
          <div className="grid grid-cols-7 gap-1">
            {shown.map(c => {
              if (c.future) return <span key={c.date} />;
              const selected = readout?.key === c.date;
              return (
                <button
                  key={c.date}
                  type="button"
                  aria-label={dayLabel(c.date, isCn)}
                  aria-pressed={selected}
                  onClick={() => setPicked(c.date)}
                  data-testid={`heatmap-cell-${c.date}`}
                  className={`relative aspect-square rounded-chip flex items-center justify-center text-micro leading-none tabular-nums ${
                    c.level >= 3 ? 'text-on-accent' : c.level >= 1 ? 'text-secondary' : 'text-tertiary'
                  }${prDays.has(c.date) ? ' heat-pr' : ''}${ringOf(selected, c.isToday)}`}
                  style={heatStyle(c.level)}
                >
                  {dayText(c.date, isCn)}
                </button>
              );
            })}
          </div>
        </>
      )}

      {scale === 'week' && (
        <div className="space-y-1">
          {rows.map((r, i) => {
            const first = dateOf(`${r.key}-01`);
            return (
              <React.Fragment key={r.key}>
                {/* 第一行和每年 1 月前写年份：月份只写「12月」，跨年要看得出来 */}
                {(i === 0 || first.getMonth() === 0) && (
                  <div className={`text-micro text-tertiary tabular-nums ${i === 0 ? '' : 'pt-1'}`}>
                    {isCn ? `${first.getFullYear()}年` : first.getFullYear()}
                  </div>
                )}
                <div className="flex items-center gap-2">
                  <span className="w-8 shrink-0 text-micro text-tertiary tabular-nums">
                    {isCn ? `${first.getMonth() + 1}月` : dateFormat('en-US', { month: 'short' }).format(first)}
                  </span>
                  <div className="flex-1 grid grid-cols-5 gap-1">{r.cells.map(b => b && bucketCell(b, weekLabel(b, isCn)))}</div>
                  <span className="w-9 shrink-0 text-right text-micro text-tertiary tabular-nums">{isCn ? `${r.days} 天` : `${r.days}d`}</span>
                </div>
              </React.Fragment>
            );
          })}
        </div>
      )}

      {scale === 'month' && (
        <div>
          <div className="grid grid-cols-12 gap-0.5" aria-hidden>
            {Array.from({ length: 12 }, (_, m) => (
              <span key={m} className="text-micro text-tertiary text-center leading-none tabular-nums">
                {m + 1}
              </span>
            ))}
          </div>
          {rows.map(r => (
            <div key={r.key} className="mt-2">
              <div className="flex items-baseline justify-between mb-1 text-micro text-tertiary tabular-nums">
                <span>{isCn ? `${r.key}年` : r.key}</span>
                <span>{isCn ? `练 ${r.days} 天` : `${daysText(r.days)} trained`}</span>
              </div>
              <div className="grid grid-cols-12 gap-0.5">
                {r.cells.map((b, m) => (b ? bucketCell(b, monthLabel(b.start, isCn)) : <span key={m} />))}
              </div>
            </div>
          ))}
        </div>
      )}

      {readout && (
        <div className="flex items-center gap-3 mt-3" data-testid="heatmap-readout">
          <div className="min-w-0 flex-1">
            <div className="text-label font-medium text-primary tabular-nums">{readout.label}</div>
            <div className="text-micro text-secondary tabular-nums">{readout.detail}</div>
          </div>
          {jumpTo && (
            <button
              type="button"
              onClick={() => onJump(jumpTo, scale)}
              data-testid="heatmap-jump"
              className="tap-44 shrink-0 inline-flex items-center gap-0.5 min-h-[32px] text-label font-medium text-accent"
            >
              {readout.go}
              <ChevronRight size={14} strokeWidth={2} />
            </button>
          )}
        </div>
      )}

      <div className="flex items-center gap-1.5 mt-3 text-micro text-tertiary">
        {canCollapse && (
          <button
            type="button"
            onClick={() => setExpanded(v => !v)}
            className="mr-auto inline-flex items-center gap-1 min-h-[32px] text-micro font-medium text-secondary"
            aria-expanded={expanded}
          >
            <ChevronDown
              size={13}
              strokeWidth={2}
              className={`transition-transform duration-base ease-paper ${expanded ? 'rotate-180' : ''}`}
            />
            {expanded
              ? isCn ? '收起' : 'Collapse'
              : isCn ? `展开全部 ${totalWeeks} 周` : `Show all ${totalWeeks} weeks`}
          </button>
        )}
        <span>{isCn ? '少' : 'Less'}</span>
        {[0, 1, 2, 3, 4].map(l => (
          <span key={l} className="w-3 h-3 rounded-chip" style={heatStyle(l)} />
        ))}
        <span>{isCn ? '多' : 'More'}</span>
        {scale === 'day' && prDays.size > 0 && (
          <span className="ml-2 inline-flex items-center gap-1">
            <span className="heat-pr-dot" aria-hidden />
            {isCn ? '破纪录' : 'PR'}
          </span>
        )}
      </div>
    </div>
  );
};
