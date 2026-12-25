/**
 * 「我的」页的身体数据：体重固定在第一格，后面是各项指标。
 * 卡面只回答三件事：现在多少、什么时候记的、往哪边走（小折线 + 变化量）；点开是详情（BodyDetailSheet）。
 * 体重和首页体重卡是同一份记录。
 */
import React, { useMemo } from 'react';
import { Plus, Ruler, Scale } from 'lucide-react';
import { Language } from '../../../types';
import { useUserSettingsContext } from '../../contexts/UserSettingsContext';
import { type BodyPoint, metricPoints, signed1, weightPoints } from '../../utils/bodySeries';
import { unitText } from '../../utils/format';
import { agoHead, trimNum } from '../../utils/liftDisplay';
import { latestByMetric } from '../../utils/measurementLog';
import { weightDelta } from '../../utils/weightSummary';
import type { BodyDetailKey } from './BodyDetailSheet';

/** 卡面上的小折线画最近这么多条 */
const SPARK_POINTS = 24;

/** 卡面小折线：只看走向，没有轴和读数；不足两条不画 */
function Sparkline({ points }: { points: BodyPoint[] }) {
  const pts = points.slice(-SPARK_POINTS);
  if (pts.length < 2) return <div className="h-7" />;
  const t0 = pts[0].ts;
  const span = pts[pts.length - 1].ts - t0 || 1;
  const lo = Math.min(...pts.map(p => p.v));
  const range = Math.max(...pts.map(p => p.v)) - lo || 1;
  // 上下各留 2 个单位：线贴着边会被裁掉半根
  const d = pts.map(p => `${(((p.ts - t0) / span) * 100).toFixed(1)},${(26 - ((p.v - lo) / range) * 24).toFixed(1)}`).join(' ');
  return (
    <svg viewBox="0 0 100 28" preserveAspectRatio="none" className="w-full h-7 text-accent" aria-hidden>
      <polyline points={d} fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

interface Card {
  key: string;
  name: string;
  weight: boolean;
  value: string;
  unit: string;
  /** 「3 天前 · +0.5」那一行；还没记过＝空 */
  foot: string;
  points: BodyPoint[];
  open: () => void;
}

interface BodySectionProps {
  onOpen: (detail: BodyDetailKey) => void;
  /** 还没称过体重时点体重卡：直接记第一条 */
  onLogWeight: () => void;
  /** 一次记几项；add＝从「新建指标」进来 */
  onLog: (mode: 'log' | 'add') => void;
}

export const BodySection: React.FC<BodySectionProps> = ({ onOpen, onLogWeight, onLog }) => {
  const { lang, unit, weightEntries, measurements } = useUserSettingsContext();
  const isCn = lang === Language.CN;

  const cards = useMemo<Card[]>(() => {
    const wp = weightPoints(weightEntries, unit);
    const wLast = wp[wp.length - 1];
    // 体重天天在跳，比上一条没有意义：写近 30 天的变化（和首页体重卡同一个数）
    const wd = weightDelta(weightEntries, unit);
    const weight: Card = {
      key: '\u0000weight',
      name: isCn ? '体重' : 'Body weight',
      weight: true,
      value: wLast ? trimNum(wLast.v) : '--',
      unit: unitText(unit),
      foot: wLast
        ? agoHead(wLast.ts, isCn) + (wd ? ` · ${signed1(wd.delta)}${isCn ? ` / ${wd.days} 天` : ` / ${wd.days}d`}` : '')
        : isCn ? '还没有记录' : 'No entries yet',
      points: wp,
      open: () => (wLast ? onOpen('weight') : onLogWeight()),
    };
    return [
      weight,
      ...latestByMetric(measurements).map(m => ({
        key: m.name,
        name: m.name,
        weight: false,
        value: trimNum(m.value),
        unit: m.unit,
        // 比上一条的变化：围度隔些日子量一次，上一条就是「上次量的时候」
        foot: agoHead(new Date(m.date).getTime(), isCn) + (m.delta ? ` · ${signed1(m.delta)}` : ''),
        points: metricPoints(measurements, m.name).points,
        open: () => onOpen({ metric: m.name }),
      })),
    ];
  }, [isCn, measurements, onLogWeight, onOpen, unit, weightEntries]);

  return (
    <div className="space-y-3">
      <div className="flex justify-between items-center px-2">
        <h3 className="text-label font-medium text-secondary">{isCn ? '身体数据' : 'Body'}</h3>
        {/* 一次记几项的入口：量围度那天体重、腰、臂一起记 */}
        <button
          type="button"
          onClick={() => onLog('log')}
          className="tap-44 flex items-center gap-1 text-small font-semibold text-accent"
          data-testid="body-log-open"
        >
          <Plus size={16} strokeWidth={2} />
          {isCn ? '记录' : 'Log'}
        </button>
      </div>

      <div className="grid grid-cols-2 gap-3">
        {cards.map(c => (
          <button
            key={c.key}
            type="button"
            onClick={c.open}
            className="bg-card border border-divider rounded-card p-4 text-left transition-ui duration-base active:scale-press-sm hover:bg-card-hover min-w-0"
            data-testid={c.weight ? 'body-card-weight' : 'body-card'}
          >
            <div className="flex items-center gap-2 min-w-0">
              {c.weight ? <Scale size={14} className="text-accent flex-shrink-0" /> : <Ruler size={14} className="text-accent flex-shrink-0" />}
              <span className="text-xs font-bold text-secondary truncate">{c.name}</span>
            </div>
            <div className="flex items-baseline gap-1 mt-2">
              <span className="font-mono text-data-md text-primary tabular-nums">{c.value}</span>
              <span className="text-micro font-bold text-tertiary">{c.unit}</span>
            </div>
            <div className="mt-2">
              <Sparkline points={c.points} />
            </div>
            <p className="text-micro text-tertiary mt-1.5 truncate" data-testid="body-card-foot">{c.foot}</p>
          </button>
        ))}

        <button
          type="button"
          onClick={() => onLog('add')}
          className="border-2 border-dashed border-divider p-4 rounded-card flex flex-col items-center justify-center gap-2 min-h-[100px]"
          data-testid="body-new-metric"
        >
          <span className="p-2 bg-card rounded-control text-secondary">
            <Plus size={16} />
          </span>
          <span className="text-micro font-bold text-secondary">{isCn ? '新建指标' : 'New measurement'}</span>
        </button>
      </div>
    </div>
  );
};
