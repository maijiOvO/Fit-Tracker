/**
 * 一项身体数据的详情：体重和各项指标共用这一张。
 * 从上到下：最新一条 → 时间范围 → 这段时间的读数（变化 / 每周 / 最低 / 最高）→ 趋势图 → 离目标多远 → 全部记录。
 * 入口有两处（首页体重卡、「我的」页身体数据的卡片），看到的是同一份。
 */
import React, { Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react';
import { Plus } from 'lucide-react';
import { Language, Measurement, WeightEntry } from '../../../types';
import { KG_TO_LBS } from '../../constants';
import { storage } from '../../../services/appStorage';
import { useGoalsContext } from '../../contexts/GoalsContext';
import { useUserSettingsContext } from '../../contexts/UserSettingsContext';
import { metricPoints, seriesTarget, signed1, stepDeltas, trailingMean, weightPoints, windowStats } from '../../utils/bodySeries';
import { dateFormat } from '../../utils/dateUtils';
import { formatBodyWeight, plural, unitText } from '../../utils/format';
import { CHART_RANGES, agoHead, rangeLabel, shortDate, trimNum } from '../../utils/liftDisplay';
import { type ChartRange, rangeStart } from '../../utils/liftHistory';
import { Modal } from '../Modal';
import { RenameModal } from '../modals/RenameModal';

const BodyTrendChart = lazy(() => import('../LazyCharts').then(m => ({ default: m.BodyTrendChart })));

/** 开着哪一项 */
export type BodyDetailKey = 'weight' | { metric: string };

/** 体重和指标的图共用一个时间范围（键名沿用体重卡原来那个，已选过的不丢） */
const RANGE_KEY = 'fitlog_weight_chart_range';
/** 记录先挂这么多条，滚到底再续一段（审查 scale-perf#3：五年每天一条是一千八百行，展开就全挂） */
const PAGE = 30;

interface Row {
  id: string;
  ts: number;
  text: string;
  unit: string;
  open: () => void;
}

interface BodyDetailSheetProps {
  detail: BodyDetailKey | null;
  onClose: () => void;
  /** 给这一项记一条 */
  onLog: (detail: BodyDetailKey) => void;
  onEditWeight: (entry: WeightEntry) => void;
  onEditMeasurement: (m: Measurement) => void;
  onRenameMetric: (from: string, to: string) => void;
  onDeleteMetric: (name: string) => void;
}

export const BodyDetailSheet: React.FC<BodyDetailSheetProps> = ({
  detail,
  onClose,
  onLog,
  onEditWeight,
  onEditMeasurement,
  onRenameMetric,
  onDeleteMetric,
}) => {
  const { lang, unit, weightEntries, measurements } = useUserSettingsContext();
  const { goals } = useGoalsContext();
  const isCn = lang === Language.CN;
  // 关的时候 detail 先变 null：退场动画那一小段还按上一项画，不然面板先空掉再滑走
  const lastRef = useRef<BodyDetailKey>('weight');
  if (detail) lastRef.current = detail;
  const shown = lastRef.current;
  const metric = shown === 'weight' ? null : shown.metric;

  const [range, setRange] = useState<ChartRange>(() => {
    const saved = storage.getItem(RANGE_KEY);
    return saved && (CHART_RANGES as string[]).includes(saved) ? (saved as ChartRange) : '3m';
  });
  useEffect(() => {
    storage.setItem(RANGE_KEY, range);
  }, [range]);

  const view = useMemo(() => {
    if (metric === null) {
      const rows: Row[] = weightEntries.map(e => ({
        id: e.id,
        ts: new Date(e.date).getTime(),
        text: formatBodyWeight(e.weight, unit),
        unit: unitText(unit),
        open: () => onEditWeight(e),
      }));
      const target = seriesTarget(goals, 'weight');
      return {
        name: isCn ? '体重' : 'Weight',
        unit: unitText(unit),
        points: weightPoints(weightEntries, unit),
        rows,
        target: target == null ? null : unit === 'lbs' ? target * KG_TO_LBS : target,
      };
    }
    const s = metricPoints(measurements, metric);
    // 记录列表不按单位筛：换过单位之前的那几条也要点得开、改得了
    const rows: Row[] = measurements
      .filter(m => m.name === metric)
      .map(m => ({ id: m.id, ts: new Date(m.date).getTime(), text: trimNum(m.value), unit: m.unit, open: () => onEditMeasurement(m) }));
    return { name: metric, unit: s.unit, points: s.points, rows, target: seriesTarget(goals, { name: metric, unit: s.unit }) };
  }, [goals, isCn, measurements, metric, onEditMeasurement, onEditWeight, unit, weightEntries]);

  const rows = useMemo(() => [...view.rows].sort((a, b) => b.ts - a.ts), [view.rows]);
  const deltas = useMemo(() => stepDeltas(view.points), [view.points]);
  const empty = rows.length === 0;
  // 最后一条被删掉（或整项删除）：这一项没了，详情跟着关
  useEffect(() => {
    if (detail && empty) onClose();
  }, [detail, empty, onClose]);

  const [limit, setLimit] = useState(PAGE);
  // 换一项从头挂
  useEffect(() => setLimit(PAGE), [metric]);
  const hasMore = rows.length > limit;
  const sentinelRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = sentinelRef.current;
    if (!hasMore || !el) return;
    const io = new IntersectionObserver(es => es.some(e => e.isIntersecting) && setLimit(n => n + PAGE), { rootMargin: '200px 0px' });
    io.observe(el);
    return () => io.disconnect();
  }, [hasMore, limit]);

  /** 改名弹窗：关时只收 open，退场动画里名字不清空 */
  const [renaming, setRenaming] = useState({ open: false, value: '' });

  const latest = view.points[view.points.length - 1];
  const start = range === 'all' ? 0 : rangeStart(range);
  const stats = latest ? windowStats(view.points, start) : null;
  const mean = useMemo(() => trailingMean(view.points, start), [view.points, start]);
  const time = dateFormat(isCn ? 'zh-CN' : 'en-US', { hour: '2-digit', minute: '2-digit' });
  const dash = '—';
  // 变化是哪几天里的：这段时间只记了后半截时，跨度比选的范围短
  const span = stats?.change == null ? null : Math.max(1, stats.days);
  const tiles: { label: string; value: string }[] = [
    {
      label: span == null ? (isCn ? '变化' : 'Change') : isCn ? `${span} 天变化` : `${span}d change`,
      value: stats?.change == null ? dash : signed1(stats.change),
    },
    // 每周变多少只给体重：围度一个月量一次，按周摊没有意义
    ...(metric === null ? [{ label: isCn ? '每周' : 'Per week', value: stats?.perWeek == null ? dash : signed1(stats.perWeek) }] : []),
    { label: isCn ? '最低' : 'Low', value: stats ? trimNum(stats.min) : dash },
    { label: isCn ? '最高' : 'High', value: stats ? trimNum(stats.max) : dash },
  ];
  const toGo = view.target != null && latest ? Math.round((view.target - latest.v) * 10) / 10 : null;

  return (
    <Modal
      isOpen={!!detail && !empty}
      onClose={onClose}
      variant="sheet"
      size="full"
      title={view.name}
      subtitle={`${rows.length} ${isCn ? '条记录' : plural(rows.length, 'entry', 'entries')}`}
      className="h-[92dvh] flex flex-col"
      bodyClassName="flex-1 min-h-0 overflow-y-auto custom-scrollbar pb-8"
      testId="body-detail"
    >
      {latest && (
        <div className="flex items-end justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-baseline gap-1.5">
              <span className="font-mono text-data-lg text-primary tabular-nums" data-testid="body-latest">{trimNum(latest.v)}</span>
              <span className="text-xs text-tertiary">{view.unit}</span>
            </div>
            <p className="text-xs text-tertiary mt-1.5">
              {shortDate(latest.ts, isCn)} · {agoHead(latest.ts, isCn)}
            </p>
          </div>
          <button
            type="button"
            onClick={() => onLog(shown)}
            className="ui-btn-secondary tap-44 px-3 py-2 flex items-center gap-1 text-small font-semibold flex-shrink-0"
            data-testid="body-log-one"
          >
            <Plus size={16} strokeWidth={2} />
            {isCn ? '记一条' : 'Log'}
          </button>
        </div>
      )}

      <div className="flex gap-0.5 bg-inset rounded-control p-0.5 mt-5" role="group">
        {CHART_RANGES.map(r => (
          <button
            key={r}
            type="button"
            onClick={() => setRange(r)}
            className={`tap-44 flex-1 px-2 py-1 rounded-chip text-xs font-semibold tabular-nums ${r === range ? 'seg-on' : 'text-tertiary'}`}
            aria-pressed={r === range}
          >
            {rangeLabel(r, isCn)}
          </button>
        ))}
      </div>

      {/* 涨跌不上色：增肌期体重涨是好事，方向由正负号说明（2026-10-22 颜色审查） */}
      <dl className={`grid ${tiles.length === 4 ? 'grid-cols-4' : 'grid-cols-3'} gap-2 mt-3`} data-testid="body-stats">
        {tiles.map(t => (
          <div key={t.label} className="bg-inset rounded-control px-2.5 py-2 min-w-0">
            <dt className="text-micro text-tertiary truncate">{t.label}</dt>
            <dd className="font-mono text-small font-semibold text-primary tabular-nums mt-0.5 truncate">{t.value}</dd>
          </div>
        ))}
      </dl>

      <div className="mt-4">
        <Suspense fallback={<div className="h-[200px]" />}>
          <BodyTrendChart points={view.points} mean={mean} range={range} lang={lang} unit={view.unit} target={view.target} />
        </Suspense>
      </div>

      {mean && (
        <p className="text-micro text-tertiary mt-2" data-testid="body-trend-note">
          {isCn ? '线是 7 天平均，点是每次的数' : 'Line: 7-day average · dots: each entry'}
        </p>
      )}

      {toGo != null && (
        <p className="text-xs text-secondary mt-3" data-testid="body-goal">
          {isCn ? '目标' : 'Goal'} <span className="font-mono font-semibold tabular-nums">{trimNum(view.target!)}</span> {view.unit}
          <span className="text-tertiary">
            {' · '}
            {toGo === 0 ? (isCn ? '到了' : 'reached') : isCn ? `还差 ${trimNum(Math.abs(toGo))}` : `${trimNum(Math.abs(toGo))} to go`}
          </span>
        </p>
      )}

      <h4 className="ui-section-label mt-6 mb-2">{isCn ? '记录' : 'Entries'}</h4>
      <div className="space-y-2">
        {/* 整行点开编辑弹窗：改数、改日期、删除都在里面（删除要确认）；行上不放删除键，点偏一下就没了 */}
        {rows.slice(0, limit).map(row => {
          const d = deltas.get(row.id);
          return (
            <button
              key={row.id}
              type="button"
              onClick={row.open}
              className="tap-44 w-full bg-inset px-3 py-2.5 rounded-control flex items-center gap-3 text-left active:opacity-70"
              data-testid="body-row"
            >
              <span className="font-mono font-medium text-small text-primary tabular-nums w-24 flex-shrink-0">
                {row.text}
                <span className="text-tertiary text-xs ml-1">{row.unit}</span>
              </span>
              <span className="font-mono text-xs text-secondary tabular-nums flex-1">{d ? signed1(d) : ''}</span>
              <span className="text-xs text-tertiary">
                {shortDate(row.ts, isCn)} {time.format(new Date(row.ts))}
              </span>
            </button>
          );
        })}
        {hasMore && <div ref={sentinelRef} aria-hidden className="h-px" />}
      </div>

      {/* 整项改名 / 并进另一项（输入已有的名字）、整项删除：墨色文字项（§6.6），放在记录下面；体重是固定的一项，没有这两样 */}
      {metric !== null && (
        <div className="mt-4 flex items-center gap-5">
          <button
            type="button"
            onClick={() => setRenaming({ open: true, value: metric })}
            className="tap-44 text-xs font-semibold text-secondary"
            data-testid="metric-rename"
          >
            {isCn ? '改名' : 'Rename'}
          </button>
          <button type="button" onClick={() => onDeleteMetric(metric)} className="tap-44 text-xs font-semibold text-secondary" data-testid="metric-delete">
            {isCn ? '删除这项' : 'Delete metric'}
          </button>
        </div>
      )}

      <RenameModal
        open={renaming.open}
        lang={lang}
        title={isCn ? '指标改名' : 'Rename metric'}
        placeholder={metric ?? ''}
        value={renaming.value}
        setValue={v => setRenaming(r => ({ ...r, value: v }))}
        onClose={() => setRenaming(r => ({ ...r, open: false }))}
        onConfirm={() => {
          if (!renaming.open || metric === null) return;
          setRenaming(r => ({ ...r, open: false }));
          onRenameMetric(metric, renaming.value);
        }}
      />
    </Modal>
  );
};
