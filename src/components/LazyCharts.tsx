import React, { useRef, useState } from 'react';
import {
  ResponsiveContainer,
  ComposedChart,
  Line,
  XAxis,
  YAxis,
  ReferenceLine,
  ReferenceDot,
} from 'recharts';
import { Language } from '../../types';
import { type LiftSummary, hasBest, trendPoints } from '../utils/liftHistory';
import { metricDirOf } from '../utils/exerciseConfig';
import { formatSet, formatShown, metricUnit, toDisplay, trimNum } from '../utils/liftDisplay';
import { useTheme } from '../hooks/useTheme';
import { type BodyPoint, windowSeries } from '../utils/bodySeries';
import { type TimeWindow, type WindowLimits, calendarTicks } from '../utils/chartWindow';
import { H, haptic } from '../utils/haptics';
import { useTimeAxisGestures } from '../hooks/useTimeAxisGestures';

/**
 * 线尾常驻读数（6px 实心方块 + 右侧 mono 13px）：以前读任何数值都必须点 tooltip，出汗手滑场景下那是最差的读数路径。
 * fmt 按指标写（时长 1:30:00、距离两位小数，审查 C82：原来一律 trimNum，时长写成 5400）
 */
function makeEndLabel(lastIndex: number, color: string, textColor: string, fmt: (v: number) => string) {
  return function EndLabel(props: any) {
    const { cx, cy, index, value } = props;
    if (index !== lastIndex || cx == null || cy == null) return null;
    return (
      <g>
        <rect x={cx - 3} y={cy - 3} width={6} height={6} fill={color} />
        <text
          x={cx + 8}
          y={cy + 4}
          fill={textColor}
          fontSize={13}
          fontWeight={600}
          fontFamily="'Barlow Condensed', 'Noto Sans SC', system-ui, sans-serif"
          textAnchor="end"
          transform={`translate(-4, -14)`}
        >
          {fmt(Number(value))}
        </text>
      </g>
    );
  };
}

/**
 * recharts 把颜色当 SVG 属性写下去，SVG 属性不认 CSS 变量，
 * 所以这里必须在运行时把令牌读成实际值（规格 §6.5）。
 *
 * `dark` 参数不再用于选值，只作为主题切换时的重算依据：
 * 调用方传的是 useTheme().resolved，主题一变就重渲染、重读一次。
 */
function chartPalette(_dark: boolean) {
  const cs = getComputedStyle(document.documentElement);
  const v = (name: string, fallback: string) => cs.getPropertyValue(name).trim() || fallback;
  const accent = v('--accent', '#16181B');
  return {
    accent,
    accentSoft: `color-mix(in srgb, ${accent} 18%, transparent)`,
    tick: v('--text-tertiary', '#5E636A'),
    axis: v('--divider', '#D5D8DC'),
    tooltipBg: v('--bg-card', '#F7F7F8'),
    tooltipBorder: v('--divider', '#D5D8DC'),
    tooltipText: v('--text-primary', '#16181B'),
    tooltipLabel: v('--text-tertiary', '#5E636A'),
  };
}

/**
 * Y 轴：取 1/2/2.5/5×10ⁿ 的整齐步长，上下各留一点空，刻度落在整数上。
 * 以前 domain='auto' 给出 111.9、121.5 这种刻度，读不出数。
 * minStep＝这个指标写出来的精度：步长再小，刻度按显示精度写出来就是一排一样的数（220.5、220.5…，审查 C83 / gap-5#9）
 */
function niceAxis(values: number[], minStep: number): { domain: [number, number]; ticks: number[] } {
  let min = Math.min(...values);
  let max = Math.max(...values);
  if (max - min < 1e-9) {
    const pad = Math.max(Math.abs(max) * 0.05, 1);
    min -= pad;
    max += pad;
  }
  const raw = (max - min) / 4;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = Math.max(minStep, [1, 2, 2.5, 5, 10].map(k => k * mag).find(st => st >= raw) ?? 10 * mag);
  let lo = Math.floor(min / step) * step;
  if (values.every(v => v >= 0)) lo = Math.max(0, lo);
  let hi = Math.ceil(max / step) * step;
  // 最高点贴着上沿时，末点读数会被裁掉：再加一格
  if (hi - max < step * 0.3) hi += step;
  const ticks: number[] = [];
  for (let t = lo; t <= hi + step / 2; t += step) ticks.push(Math.round(t * 1000) / 1000);
  return { domain: [lo, hi], ticks };
}

/** 指标写出来的最小单位（formatShown 的精度）：纵轴步长不能比它小 */
const shownStep = (metric: string) =>
  metric === 'reps' || metric === 'duration' ? 1 : metric === 'distance' || metric === 'speed' ? 0.01 : 0.1;

function TooltipBox({ palette, children }: { palette: ReturnType<typeof chartPalette>; children: React.ReactNode }) {
  return (
    <div
      style={{
        backgroundColor: palette.tooltipBg,
        borderRadius: '4px',
        border: `1px solid ${palette.tooltipBorder}`,
        padding: '8px 10px',
        fontSize: 12,
        color: palette.tooltipText,
        lineHeight: 1.5,
      }}
    >
      {children}
    </div>
  );
}

const fullDate = (ts: number, isCn: boolean) =>
  new Date(ts).toLocaleDateString(isCn ? 'zh-CN' : 'en-US', { year: 'numeric', month: 'short', day: 'numeric' });

/** 绘图区左右各让出多少像素：左边是纵轴刻度的宽度，右边是图的右边距。手势和读数框按它算横向位置 */
const PLOT_INSET = { left: 40, right: 40 };

/**
 * 两张趋势图共用的时间轴：横拖平移、捏合缩放（useTimeAxisGestures），加上点读 —— 窗口里离手指最近的那一条。
 * 点一下再点同一条＝收起；窗口一动就收起。长按后拖着读时，只在换到另一条的那一下轻震。
 * 不用 recharts 的 Tooltip：它跟着手指走，和拖动平移抢同一个手势。
 */
function useTimeAxis<T extends { ts: number }>(
  boxRef: React.RefObject<HTMLDivElement | null>,
  shown: T[],
  win: TimeWindow,
  bounds: WindowLimits,
  onWindow: (w: TimeWindow) => void,
) {
  const [pickedTs, setPickedTs] = useState<number | null>(null);
  const mouse = useTimeAxisGestures(boxRef, win, bounds, PLOT_INSET, {
    onWindow: w => {
      setPickedTs(null);
      onWindow(w);
    },
    onPick: (frac, how) => {
      const ts = win.start + frac * (win.end - win.start);
      const near = shown.reduce<T | null>((best, d) => (!best || Math.abs(d.ts - ts) < Math.abs(best.ts - ts) ? d : best), null);
      const next = !near || (how === 'tap' && near.ts === pickedTs) ? null : near.ts;
      if (how === 'scrub' && next != null && next !== pickedTs) haptic(H.tick);
      setPickedTs(next);
    },
  });
  return { picked: shown.find(d => d.ts === pickedTs), mouse };
}

/** 图的外框：手势接在它上面。竖向留给页面滚动和弹层下拉，横向和两指归图自己 */
const boxProps = { className: 'w-full relative select-none', style: { touchAction: 'pan-y' } as const };

/**
 * 选中那一条的读数框。frac＝它在绘图区横向的位置（0 左缘 … 1 右缘），框放在竖线背着图边的那一侧，不出图；
 * high＝这个点在上半截：框放到下面（时间轴上方），不盖住这个点和线尾读数。
 */
function Readout({
  frac,
  high,
  palette,
  testId,
  children,
}: {
  frac: number;
  high: boolean;
  palette: ReturnType<typeof chartPalette>;
  testId: string;
  children: React.ReactNode;
}) {
  return (
    <div
      className="absolute z-10 pointer-events-none whitespace-nowrap"
      style={{
        ...(high ? { bottom: 36 } : { top: 0 }),
        left: `calc(${PLOT_INSET.left}px + (100% - ${PLOT_INSET.left + PLOT_INSET.right}px) * ${frac})`,
        transform: frac > 0.5 ? 'translateX(calc(-100% - 8px))' : 'translateX(8px)',
      }}
      data-testid={testId}
    >
      <TooltipBox palette={palette}>{children}</TooltipBox>
    </div>
  );
}

/** 点在纵轴的上半截？ */
const inUpperHalf = (v: number, domain: [number, number]) => (v - domain[0]) * 2 > domain[1] - domain[0];

interface LiftTrendChartProps {
  lift: LiftSummary;
  metric: string;
  /** 指标名（派生的速度写「均速」，调用方定） */
  label: string;
  /** 画哪一段，和它最远能到哪（utils/chartWindow） */
  win: TimeWindow;
  bounds: WindowLimits;
  /** 手势把窗口改成了这样 */
  onWindow: (w: TimeWindow) => void;
  lang: Language;
  unit: 'kg' | 'lbs';
}

/**
 * 动作趋势图：阶梯线是「截至当时的历史最好」（只升不降），圆点是每场最好的一组，
 * 实心点＝那一场破了纪录。画的是 win 这一段，横拖平移、捏合缩放、点读同身体数据那张（useTimeAxis）。
 *
 * 为什么不再连点成线：每场的最好成绩本来就上下波动（轻重日、换馆、状态），
 * 连成平滑曲线读出来的是噪声和并不存在的中间值；
 * 来这里看的是「纪录什么时候、怎么涨上来的」，那是阶梯线。
 * 场地（§12.11）不再画虚线段 —— 没有连线了，换馆的点只是落在线下面，读数框里标着馆名。
 */
export function LiftTrendChart({ lift, metric, label, win, bounds, onWindow, lang, unit }: LiftTrendChartProps) {
  const { resolved } = useTheme();
  const p = chartPalette(resolved === 'dark');
  const isCn = lang === Language.CN;
  const boxRef = useRef<HTMLDivElement>(null);

  const dir = metricDirOf(metric);
  const all = trendPoints(lift.sessions, metric, dir).map(pt => ({
    ...pt,
    val: pt.val == null ? null : toDisplay(metric, pt.val, unit),
    best: toDisplay(metric, pt.best, unit),
  }));
  const shown = all.filter(pt => pt.ts >= win.start && pt.ts <= win.end);
  const { picked, mouse } = useTimeAxis(boxRef, shown, win, bounds, onWindow);

  // 窗口开始前已有的纪录：阶梯线从窗口左缘就该在那个高度
  const carry = all.filter(pt => pt.ts < win.start).pop();
  const last = shown[shown.length - 1] ?? carry;
  const data: typeof all = [];
  if (carry) data.push({ ts: win.start, val: null, best: carry.best, pr: false });
  data.push(...shown);
  // 阶梯线延到窗口右缘：窗口到今天时，最后那段平线的长度就是「多久没破纪录了」
  if (last) data.push({ ts: win.end, val: null, best: last.best, pr: false });

  // 没有「最好」的指标（记了距离的动作的时长、只记录不比的自建项）：不画阶梯线，线尾读数挂到最后一场的点上
  const stair = hasBest(lift, metric, dir);
  const values = data.flatMap(d => (d.val == null ? (stair ? [d.best] : []) : stair ? [d.val, d.best] : [d.val]));
  const yAxis = values.length ? niceAxis(values, shownStep(metric)) : null;
  const { ticks, format } = calendarTicks(win, isCn);
  const lastIndex = data.length - 1;
  const lastValIndex = data.reduce((at, d, i) => (d.val == null ? at : i), -1);
  const valEndLabel = makeEndLabel(lastValIndex, p.accent, p.tooltipText, v => formatShown(metric, v));
  const suffix = metricUnit(metric, unit);

  return (
    <div ref={boxRef} {...boxProps} className={`${boxProps.className} h-[220px]`} data-testid="lift-trend-chart" {...mouse}>
      {shown.length === 0 && (
        <p className="absolute inset-x-0 top-1 text-label text-tertiary text-center pointer-events-none">
          {carry
            ? isCn
              ? '这段时间没练过，线是之前的纪录'
              : 'No sessions in this range; the line is the earlier record'
            : isCn
              ? '这段时间没练过'
              : 'No sessions in this range'}
        </p>
      )}
      {picked && picked.val != null && yAxis && (
        <Readout
          frac={(picked.ts - win.start) / (win.end - win.start)}
          high={inUpperHalf(picked.val, yAxis.domain)}
          palette={p}
          testId="lift-chart-readout"
        >
          <div style={{ color: p.tooltipLabel }}>
            {fullDate(picked.ts, isCn)}
            {picked.pr && <span style={{ color: p.accent, fontWeight: 700, marginLeft: 6 }}>PR</span>}
          </div>
          <div style={{ fontWeight: 600, fontSize: 13 }}>
            {label} {formatShown(metric, picked.val)}{suffix && ` ${suffix}`}
          </div>
          {picked.set && picked.set.reps > 0 && (
            <div style={{ color: p.tooltipLabel }}>{formatSet(picked.set, unit, lift.signed, isCn, lift.rule.tracksWeight)}</div>
          )}
          {picked.gym && <div style={{ color: p.tooltipLabel }}>{picked.gym}</div>}
        </Readout>
      )}
      {yAxis && (
        <ResponsiveContainer width="100%" height="100%">
          {/* accessibilityLayer 关掉：它让整张图能拿焦点，点一下读数就套上一圈焦点框；它管的键盘读数靠的 Tooltip 这里也没有 */}
          <ComposedChart data={data} accessibilityLayer={false} margin={{ top: 16, right: PLOT_INSET.right, left: 0, bottom: 0 }}>
            <XAxis
              dataKey="ts"
              type="number"
              scale="time"
              domain={[win.start, win.end]}
              ticks={ticks}
              tickFormatter={format}
              fontSize={11}
              tickMargin={8}
              tick={{ fill: p.tick }}
              axisLine={{ stroke: p.axis }}
              tickLine={false}
            />
            <YAxis
              domain={yAxis.domain}
              ticks={yAxis.ticks}
              tickFormatter={(v: number) => formatShown(metric, v)}
              fontSize={11}
              tick={{ fill: p.tick }}
              axisLine={false}
              tickLine={false}
              width={PLOT_INSET.left}
            />
            {picked && <ReferenceLine x={picked.ts} stroke={p.axis} strokeWidth={1} />}
            {stair && (
              <Line
                type="stepAfter"
                dataKey="best"
                stroke={p.accent}
                strokeWidth={1.75}
                dot={makeEndLabel(lastIndex, p.accent, p.tooltipText, v => formatShown(metric, v))}
                activeDot={false}
                isAnimationActive={false}
              />
            )}
            <Line
              dataKey="val"
              stroke="none"
              isAnimationActive={false}
              dot={(props: any) => {
                const { cx, cy, payload, index } = props;
                if (payload?.val == null || cx == null || cy == null) return <g key={index} />;
                // 没有阶梯线时，最后一场的点换成线尾读数（方块 + 数）
                if (!stair && index === lastValIndex) return <g key={index}>{valEndLabel({ ...props, value: payload.val })}</g>;
                return payload.pr ? (
                  <circle key={index} cx={cx} cy={cy} r={4} fill={p.accent} stroke="none" />
                ) : (
                  <circle key={index} cx={cx} cy={cy} r={3} fill={p.tooltipBg} stroke={p.accent} strokeWidth={1.25} />
                );
              }}
              activeDot={false}
            />
            {picked && picked.val != null && (
              <ReferenceDot x={picked.ts} y={picked.val} r={5} fill={p.accent} stroke={p.tooltipBg} strokeWidth={2} />
            )}
          </ComposedChart>
        </ResponsiveContainer>
      )}
    </div>
  );
}

interface BodyTrendChartProps {
  /** 这一项的全部点（显示单位，从早到晚）：窗口在这里切 */
  points: BodyPoint[];
  /** 7 天均线，和 points 一一对应（trailingMean）；称得不够密＝ null，只画原线 */
  mean: number[] | null;
  /** 画哪一段，和它最远能到哪（utils/chartWindow） */
  win: TimeWindow;
  bounds: WindowLimits;
  /** 手势把窗口改成了这样 */
  onWindow: (w: TimeWindow) => void;
  lang: Language;
  /** 读数后面的单位字样 */
  unit: string;
  /** 目标值（显示单位）：离这段数据不远才画成一条线 */
  target: number | null;
}

/**
 * 体重 / 身体指标的趋势：直线连点（连续量，可以连）。画的是 win 这一段（画哪些点在 bodySeries.windowSeries：全在窗口里，图不裁切），横拖平移、捏合缩放、点读（useTimeAxis），纵轴跟着这一段的高低走。
 * 有均线时每次的数退成小点、实线画 7 天平均：天天称的人看的是走向，不是某一天的波动。不画面积填充（渐变填充是塑料感的来源，§6.5）。
 */
export function BodyTrendChart({ points, mean, win, bounds, onWindow, lang, unit, target }: BodyTrendChartProps) {
  const { resolved } = useTheme();
  const p = chartPalette(resolved === 'dark');
  const isCn = lang === Language.CN;
  const boxRef = useRef<HTMLDivElement>(null);

  const { data, shown, lastIndex } = windowSeries(points, mean, win.start, win.end);
  const { picked, mouse } = useTimeAxis(boxRef, shown, win, bounds, onWindow);

  const vals = data.flatMap(d => [d.val, d.avg]).filter((v): v is number => v != null);
  // 窗口里没有记录、也没有线穿过（最后一条之后、第一条之前）：纵轴按最近那条定
  if (vals.length === 0 && points.length) vals.push((points.find(pt => pt.ts >= win.start) ?? points[points.length - 1]).v);
  const lo = Math.min(...vals);
  const hi = Math.max(...vals);
  // 目标离得太远（比这段数据自己的高低差还远）就不画线：为了容下它，整条曲线会被压成一条平线
  const showTarget = target != null && target >= lo - Math.max(hi - lo, 1) && target <= hi + Math.max(hi - lo, 1);
  const yAxis = vals.length ? niceAxis(showTarget ? [...vals, target] : vals, 0.1) : null;
  const { ticks, format } = calendarTicks(win, isCn);
  const endLabel = makeEndLabel(lastIndex, p.accent, p.tooltipText, v => trimNum(v));
  // 目标线上那行字放哪：竖向写在线朝图里面的一侧（线在下半截就写在线上方，不压时间轴的刻度）；
  // 横向放在曲线离目标线更远的那一头，不和曲线、线尾读数叠在一起
  const gapAt = (d: (typeof data)[number] | undefined) => (d && target != null ? Math.abs((d.val ?? d.avg ?? target) - target) : 0);
  const goalSide = gapAt(data[data.length - 1]) >= gapAt(data[0]) ? 'Right' : 'Left';
  const goalPos = `inside${yAxis && target != null && inUpperHalf(target, yAxis.domain) ? 'Top' : 'Bottom'}${goalSide}` as const;

  return (
    <div ref={boxRef} {...boxProps} className={`${boxProps.className} h-[200px]`} data-testid="body-trend-chart" {...mouse}>
      {shown.length === 0 && (
        <p className="absolute inset-x-0 top-1 text-label text-tertiary text-center pointer-events-none">
          {isCn ? '这段时间没有记录' : 'No entries in this range'}
        </p>
      )}
      {picked && yAxis && (
        <Readout
          frac={(picked.ts - win.start) / (win.end - win.start)}
          high={inUpperHalf(picked.val, yAxis.domain)}
          palette={p}
          testId="body-chart-readout"
        >
          <div style={{ color: p.tooltipLabel }}>{fullDate(picked.ts, isCn)}</div>
          <div style={{ fontWeight: 600, fontSize: 13 }}>{trimNum(picked.val)} {unit}</div>
          {picked.avg != null && (
            <div style={{ color: p.tooltipLabel }}>{isCn ? '7 天平均' : '7-day avg'} {trimNum(picked.avg)}</div>
          )}
        </Readout>
      )}
      {yAxis && (
        <ResponsiveContainer width="100%" height="100%">
          {/* accessibilityLayer 关掉：理由同动作那张 */}
          <ComposedChart data={data} accessibilityLayer={false} margin={{ top: 16, right: PLOT_INSET.right, left: 0, bottom: 0 }}>
            <XAxis
              dataKey="ts"
              type="number"
              scale="time"
              domain={[win.start, win.end]}
              ticks={ticks}
              tickFormatter={format}
              fontSize={11}
              tickMargin={8}
              tick={{ fill: p.tick }}
              axisLine={{ stroke: p.axis }}
              tickLine={false}
            />
            <YAxis
              domain={yAxis.domain}
              ticks={yAxis.ticks}
              tickFormatter={(v: number) => trimNum(v)}
              fontSize={11}
              tick={{ fill: p.tick }}
              axisLine={false}
              tickLine={false}
              width={PLOT_INSET.left}
            />
            {showTarget && (
              <ReferenceLine
                y={target}
                stroke={p.accent}
                strokeDasharray="2 4"
                strokeWidth={1}
                label={{
                  value: `${isCn ? '目标' : 'Goal'} ${trimNum(target)}`,
                  position: goalPos,
                  fill: p.accent,
                  fontSize: 11,
                  fontWeight: 600,
                }}
              />
            )}
            {picked && <ReferenceLine x={picked.ts} stroke={p.axis} strokeWidth={1} />}
            <Line
              type="linear"
              dataKey="val"
              stroke={mean ? 'none' : p.accent}
              strokeWidth={1.75}
              dot={(props: any) => {
                const { cx, cy, index } = props;
                // 边上的补点不是一次记录，不画点
                if (cx == null || cy == null || props.payload?.edge) return <g key={index} />;
                if (index === lastIndex) return <g key={index}>{endLabel(props)}</g>;
                // 有均线时点就是每次的数，再多也留着（淡一档）；没有均线时点太密就只留线
                if (mean) return <circle key={index} cx={cx} cy={cy} r={1.75} fill={p.accent} fillOpacity={0.35} />;
                return shown.length > 40 ? <g key={index} /> : <circle key={index} cx={cx} cy={cy} r={2} fill={p.accent} />;
              }}
              activeDot={false}
              isAnimationActive={false}
            />
            {mean && (
              <Line type="linear" dataKey="avg" stroke={p.accent} strokeWidth={1.75} dot={false} activeDot={false} isAnimationActive={false} />
            )}
            {picked && <ReferenceDot x={picked.ts} y={picked.val} r={4} fill={p.accent} stroke={p.tooltipBg} strokeWidth={2} />}
          </ComposedChart>
        </ResponsiveContainer>
      )}
    </div>
  );
}
