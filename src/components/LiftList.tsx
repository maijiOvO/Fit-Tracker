/**
 * 「按动作」列表：一行看懂一个动作 —— 纪录（重量×次数）、上次练是什么时候、练了几场。
 * 走势只在详情里看（迷你折线口径是每场原值，跟详情的「历史最好」阶梯线对不上，已去掉）。
 *
 * 按部位分组（胸 肩 背 腿 核心 手臂 其他，见 partGroup.liftGroupOf），组标题吸在顶栏下面，搜索框下一排部位签点了跳到那组；
 * 组内收藏在前，其余按最近练过排。搜索时不分组，一张扁平结果。点一行直接打开详情（LiftDetailSheet）。
 */
import React, { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { LIFT_GROUP_ORDER } from '../utils/partGroup';
import { Search, Star, X } from 'lucide-react';
import { Language } from '../../types';
import { E1RM, type LiftSummary, chartMetricsFor, gymChoices, latestGymView, sessionMetric } from '../utils/liftHistory';
import { agoLabel, formatMetric, formatSet, gymLabel, metricUnit } from '../utils/liftDisplay';

/** 动作多到要翻屏时才出搜索框 */
const SEARCH_THRESHOLD = 8;

interface LiftListProps {
  lifts: LiftSummary[];
  lang: Language;
  unit: 'kg' | 'lbs';
  starred: Record<string, number>;
  onToggleStar: (baseName: string) => void;
  onOpen: (key: string) => void;
  getActiveMetrics: (baseName: string) => string[];
  /** 归哪组（LIFT_GROUP_ORDER 里的一个，'' ＝ 其他） */
  groupOf: (lift: LiftSummary) => string;
  groupName: (group: string) => string;
}

/** 顶栏（AppHeader 吸顶）的高度：组标题吸在它下面、跳组时停在它下面 */
const useChromeTop = () => {
  const [h, setH] = useState(0);
  useLayoutEffect(() => {
    const el = document.querySelector<HTMLElement>('[data-chrome="top"]');
    if (!el) return;
    const ro = new ResizeObserver(() => setH(el.offsetHeight));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return h;
};

export const LiftList: React.FC<LiftListProps> = ({
  lifts,
  lang,
  unit,
  starred,
  onToggleStar,
  onOpen,
  getActiveMetrics,
  groupOf,
  groupName,
}) => {
  const isCn = lang === Language.CN;
  const [query, setQuery] = useState('');
  const chromeTop = useChromeTop();
  const groupRefs = useRef(new Map<string, HTMLElement>());

  const sorted = useMemo(
    () =>
      [...lifts].sort((a, b) => {
        // 收藏按动作，不分练法；收藏之间按收藏时间（与原先一致）
        const sa = starred[a.baseName] || 0;
        const sb = starred[b.baseName] || 0;
        if (sa !== sb) return sb - sa;
        return b.lastTs - a.lastTs;
      }),
    [lifts, starred],
  );

  const q = query.trim().toLowerCase();
  const shown = q ? sorted.filter(l => l.key.toLowerCase().includes(q)) : sorted;
  // 空组不列；组内沿用 sorted 的顺序
  const groups = useMemo(() => {
    const by = new Map<string, LiftSummary[]>();
    for (const l of sorted) {
      const g = groupOf(l);
      by.set(g, [...(by.get(g) ?? []), l]);
    }
    return LIFT_GROUP_ORDER.filter(g => by.has(g)).map(g => ({ g, lifts: by.get(g)! }));
  }, [sorted, groupOf]);

  return (
    <div className="ui-card px-4 py-1" data-testid="lift-list">
      {lifts.length > SEARCH_THRESHOLD && (
        <div className="relative pt-3 pb-1">
          <Search size={15} strokeWidth={1.75} className="absolute left-3 top-1/2 mt-1 -translate-y-1/2 text-tertiary pointer-events-none" />
          <input
            value={query}
            onChange={e => setQuery(e.target.value)}
            placeholder={isCn ? '搜索动作' : 'Search exercises'}
            className="w-full h-10 pl-9 pr-9 rounded-control bg-inset text-small text-primary placeholder:text-tertiary outline-none"
            data-testid="lift-search"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              className="absolute right-1 top-1/2 mt-1 -translate-y-1/2 w-9 h-9 flex items-center justify-center text-tertiary"
              aria-label={isCn ? '清除搜索' : 'Clear search'}
            >
              <X size={15} />
            </button>
          )}
        </div>
      )}

      {!q && groups.length > 1 && (
        <div className="-mx-4 px-4 pt-2 pb-1 flex gap-1.5 overflow-x-auto" data-testid="lift-group-chips">
          {groups.map(({ g }) => (
            <button
              key={g}
              type="button"
              onClick={() => groupRefs.current.get(g)?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
              className="flex-shrink-0 min-h-[34px] px-3 rounded-chip bg-inset text-xs font-bold text-secondary active:opacity-70"
            >
              {groupName(g)}
            </button>
          ))}
        </div>
      )}

      {shown.length === 0 && (
        <p className="py-6 text-center text-small text-tertiary">{isCn ? '没有匹配的动作' : 'No matching exercises'}</p>
      )}

      {q
        ? shown.map(renderRow)
        : groups.map(({ g, lifts: inGroup }) => (
            <section key={g} data-testid="lift-group" data-group={g || 'other'}>
              <h3
                ref={el => {
                  if (el) groupRefs.current.set(g, el);
                  else groupRefs.current.delete(g);
                }}
                className="sticky z-10 -mx-4 px-4 pt-3 pb-1.5 bg-card border-b border-divider text-label text-tertiary"
                style={{ top: chromeTop, scrollMarginTop: chromeTop }}
              >
                <span className="font-semibold text-secondary">{groupName(g)}</span>
                <span className="ml-1.5 tabular-nums">{inGroup.length}</span>
              </h3>
              {inGroup.map(renderRow)}
            </section>
          ))}
    </div>
  );

  function renderRow(whole: LiftSummary) {
    // 按馆比的器械：大数和场数都是最近那个馆的（跨馆的重量不可比，审查 G4）；练过不止一个馆才写馆名
    const lift = latestGymView(whole);
    const gym = gymChoices(whole).length > 1 ? gymLabel(lift.sessions[lift.sessions.length - 1].gym, isCn) : null;
    const isStarred = !!starred[lift.baseName];
    const metric = chartMetricsFor(lift, getActiveMetrics(lift.baseName))[0];

    // 右边的大数：力量动作写最重那组「90×3」，其余写主指标的最好值
    let headline: string;
    if (lift.rule.tracksWeight && lift.best.weight?.set) {
      headline = formatSet(lift.best.weight.set, unit, lift.signed, isCn);
    } else {
      const m = metric === E1RM ? 'weight' : metric;
      const best = Math.max(...lift.sessions.map(s => sessionMetric(s, m) ?? -Infinity));
      headline = Number.isFinite(best) ? formatMetric(m, best, unit) : '—';
    }
    const headUnit = lift.rule.tracksWeight && lift.best.weight
      ? (lift.signed && Math.round(lift.best.weight.value * 10) === 0 ? '' : unit)
      : metricUnit(metric, unit);

    return (
      <div
        key={lift.key}
        className="flex items-center gap-2 border-b border-divider last:border-0"
        data-testid="lift-row"
      >
        <button
          type="button"
          onClick={() => onToggleStar(lift.baseName)}
          className={`-ml-2 w-9 h-12 flex-shrink-0 flex items-center justify-center ${isStarred ? 'text-accent' : 'text-tertiary'}`}
          aria-label={isCn ? (isStarred ? '取消收藏' : '收藏') : isStarred ? 'Unstar' : 'Star'}
        >
          <Star size={16} fill={isStarred ? 'currentColor' : 'none'} strokeWidth={1.75} />
        </button>
        <button
          type="button"
          onClick={() => onOpen(lift.key)}
          className="flex-1 min-w-0 flex items-center gap-3 py-3 text-left active:opacity-70"
        >
          <span className="flex-1 min-w-0">
            <span className="block font-semibold text-primary truncate">{lift.key}</span>
            <span className="block text-label text-tertiary truncate">
              {gym && (
                <>
                  {gym}
                  <span className="mx-1">·</span>
                </>
              )}
              {isCn ? '上次 ' : 'Last '}
              {agoLabel(lift.lastTs, isCn)}
              <span className="mx-1">·</span>
              {lift.sessions.length} {isCn ? '场' : lift.sessions.length === 1 ? 'session' : 'sessions'}
            </span>
          </span>
          <span className="w-[76px] flex-shrink-0 text-right">
            <span className="block font-mono font-semibold text-primary tabular-nums leading-tight">{headline}</span>
            {headUnit && <span className="block text-micro font-normal text-tertiary uppercase tracking-wider leading-tight">{headUnit}</span>}
          </span>
        </button>
      </div>
    );
  }
};
