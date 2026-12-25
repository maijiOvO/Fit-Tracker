/**
 * 「按动作」列表：一行看懂一个动作 —— 纪录（重量×次数）、上次练是什么时候、练了几场。
 * 走势只在详情里看（迷你折线口径是每场原值，跟详情的「历史最好」阶梯线对不上，已去掉）。
 *
 * 按部位分组（胸 肩 背 腿 核心 手臂 其他，见 partGroup.liftGroupOf），组标题吸在顶栏下面。
 * 搜索框下一排部位签是筛选：选一个部位只列那一组，「全部」列所有组（2026-11-28 用户定：不要在长页面上跳着滚）。
 * 组内收藏在前，其余按最近练过排。搜索时不分组、不管部位签，在全部动作里搜。点一行直接打开详情（LiftDetailSheet）。
 */
import React, { useLayoutEffect, useMemo, useState } from 'react';
import { LIFT_GROUP_ORDER } from '../utils/partGroup';
import { Search, Star, X } from 'lucide-react';
import { Language } from '../../types';
import { unitText } from '../utils/format';
import { type LiftSummary, chartMetricsFor, gymChoices, latestGymView, metricBest, sessionMetric } from '../utils/liftHistory';
import { metricDirOf } from '../utils/exerciseConfig';
import { buildSearchEntry, scoreEntry, tokenize } from '../utils/exerciseSearch';
import { usePinyinReady } from '../hooks/usePinyinReady';
import { agoHead, agoLabel, formatMetric, formatSet, gymLabel, metricUnit } from '../utils/liftDisplay';

/** 搜索词和选中的部位：换页 / 切到「按时间」再回来，列表是重挂的，回到走之前筛的那一栏 */
const kept: { query: string; pick: string | null } = { query: '', pick: null };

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
  /** 动作现在的中英两个名字；库里已经没有这个动作时为 null */
  namesOf: (lift: LiftSummary) => { cn?: string; en?: string } | null;
}

/** 顶栏（AppHeader 吸顶）的高度：组标题吸在它下面 */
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
  namesOf,
}) => {
  const isCn = lang === Language.CN;
  const [query, setQueryState] = useState(kept.query);
  const setQuery = (v: string) => setQueryState((kept.query = v));
  const chromeTop = useChromeTop();
  /** 选中的部位；null ＝ 全部 */
  const [pick, setPickState] = useState<string | null>(kept.pick);
  const setPick = (g: string | null) => setPickState((kept.pick = g));

  const sorted = useMemo(
    () =>
      [...lifts].sort((a, b) => {
        // 收藏按动作，不分做法；收藏之间按收藏时间（与原先一致）
        const sa = starred[a.baseName] || 0;
        const sb = starred[b.baseName] || 0;
        if (sa !== sb) return sb - sa;
        return b.lastTs - a.lastTs;
      }),
    [lifts, starred],
  );

  // 词还在时框不收：删记录把动作数压到门槛下，收了框就没处清词，列表一直是筛过的
  const boxOn = lifts.length > SEARCH_THRESHOLD || !!query;
  const pyReady = usePinyinReady(boxOn);
  // 和选动作弹层同一套匹配（拼音、两种语言的名字、全角、缩写）。列表上写的名字（带做法、手填的旧名）也算进候选
  const entries = useMemo(
    () => new Map(lifts.map(l => {
      const n = namesOf(l);
      return [l.key, buildSearchEntry(n?.cn ?? '', n?.en ?? '', [l.key])];
    })),
    // pyReady 不在函数体里读：字典到了要重建
    [lifts, namesOf, pyReady],
  );
  const tokens = tokenize(query);
  const q = tokens.length > 0;
  // 只拿打分筛，顺序照旧（收藏在前、再按最近练过）
  const shown = q ? sorted.filter(l => scoreEntry(entries.get(l.key)!, tokens) > 0) : sorted;
  // 空组不列；组内沿用 sorted 的顺序
  const groups = useMemo(() => {
    const by = new Map<string, LiftSummary[]>();
    for (const l of sorted) {
      const g = groupOf(l);
      by.set(g, [...(by.get(g) ?? []), l]);
    }
    return LIFT_GROUP_ORDER.filter(g => by.has(g)).map(g => ({ g, lifts: by.get(g)! }));
  }, [sorted, groupOf]);
  // 选中的那组被删空了（动作改了部位、记录删光）就回到全部
  const on = pick !== null && groups.some(x => x.g === pick) ? pick : null;
  const chip = (g: string | null, label: string) => (
    <button
      key={g ?? 'all'}
      type="button"
      onClick={() => setPick(g)}
      aria-pressed={on === g}
      className={`flex-shrink-0 min-h-[34px] px-3 rounded-chip text-xs font-bold active:opacity-70 ${on === g ? 'bg-accent-soft text-accent' : 'bg-inset text-secondary'}`}
    >
      {label}
    </button>
  );

  return (
    <div className="ui-card px-4 py-1" data-testid="lift-list">
      {boxOn && (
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
        <div className="-mx-4 px-4 pt-2 pb-1 flex gap-1.5 overflow-x-auto hscroll-bare" data-testid="lift-group-chips">
          {chip(null, isCn ? '全部' : 'All')}
          {groups.map(({ g }) => chip(g, groupName(g)))}
        </div>
      )}

      {shown.length === 0 && (
        <p className="py-6 text-center text-small text-tertiary">
          {lifts.length === 0 ? (isCn ? '还没有训练记录' : 'No workouts yet') : isCn ? '没有匹配的动作' : 'No matching exercises'}
        </p>
      )}

      {q
        ? shown.map(renderRow)
        : groups.filter(({ g }) => on === null || g === on).map(({ g, lifts: inGroup }) => (
            <section key={g} data-testid="lift-group" data-group={g || 'other'}>
              <h3
                className="sticky z-10 -mx-4 px-4 pt-3 pb-1.5 bg-card border-b border-divider text-label text-tertiary"
                style={{ top: chromeTop }}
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
    // 按馆比的器械：大数和场数都是最近那个馆的（跨馆的重量不可比）；练过不止一个馆才写馆名
    const lift = latestGymView(whole);
    const gym = gymChoices(whole).length > 1 ? gymLabel(lift.sessions[lift.sessions.length - 1].gym, isCn) : null;
    const isStarred = !!starred[lift.baseName];
    const metric = chartMetricsFor(lift, getActiveMetrics(lift.baseName))[0];

    // 右边的大数：力量动作写最重那组「90×3」，其余写主指标的最好值
    let headline: string;
    if (lift.rule.tracksWeight && lift.best.weight?.set) {
      headline = formatSet(lift.best.weight.set, unit, lift.signed, isCn);
    } else {
      // 只记录不比的自建项没有「最好」：写最近一场的
      const d = metricDirOf(metric);
      const v = d === 'none' ? sessionMetric(lift.sessions[lift.sessions.length - 1], metric) : metricBest(lift.sessions, metric, d)?.v;
      headline = v != null ? formatMetric(metric, v, unit) : '—';
    }
    const headUnit = lift.rule.tracksWeight && lift.best.weight
      ? (lift.signed && Math.round(lift.best.weight.value * 10) === 0 ? '' : unitText(unit))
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
              {isCn ? `上次 ${agoLabel(lift.lastTs, isCn)}` : agoHead(lift.lastTs, isCn)}
              <span className="mx-1">·</span>
              {lift.sessions.length} {isCn ? '场' : lift.sessions.length === 1 ? 'session' : 'sessions'}
            </span>
          </span>
          <span className="min-w-[76px] flex-shrink-0 text-right whitespace-nowrap">
            <span className="block font-mono font-semibold text-primary tabular-nums leading-tight">{headline}</span>
            {headUnit && <span className="block text-micro font-normal text-tertiary leading-tight">{headUnit}</span>}
          </span>
        </button>
      </div>
    );
  }
};
