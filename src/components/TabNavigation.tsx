/**
 * 底部导航栏 — 贴底通栏 + 左侧凸起 FAB
 *
 * §12.4 FAB 印谱扇开：点按语义不变（进新训练页，页内印谱六选一）；
 * 长按 120ms 后六枚部位印从拇指下扇形摊开，滑到某枚松手＝落章开练。
 * 规则见 docs/design-ink-and-paper.md §12.4（具体数值以下面的常量为准），
 * 可玩的调参 demo 在 docs/demos/fab-seal-fan.html。
 */
import React, { useCallback, useRef, useState } from 'react';
import { BarChart2, CalendarDays, User as UserIcon, Plus, Play, MoreHorizontal } from 'lucide-react';
import { translations } from '../../translations';
import { Language } from '../../types';
import { FAN_PARTS, type BodyPartKey } from './BodyPartPicker';
import { haptic, H } from '../utils/haptics';
import { useBackClose } from '../hooks/useBackClose';

type TabType = 'dashboard' | 'new' | 'plan' | 'profile';

interface TabNavigationProps {
  activeTab: TabType;
  onTabChange: (tab: TabType) => void;
  lang: Language;
  onStartWorkout: () => void;
  /** 有进行中的训练：FAB 是「回到训练」（不扇开印谱，点了直接回工作台） */
  resume?: boolean;
  /** §12.4：印谱扇开选中某枚印。title=训练名（「⋯」其他为 null，进页后写名字） */
  onStartWorkoutWithPart: (partKey: BodyPartKey, title: string | null) => void;
}

/* ── 扇形几何（真机调过的值） ── */
const OPEN_DELAY_MS = 120; // 前 120ms 什么都不出，点按不许闪印谱
const TAP_MAX_MS = 250; // 松手总时长 < 250ms 仍按点按算
const FAN_R = 175; // 半径。160 时印与印只剩 1px 缝
const FAN_START_DEG = 95; // 从近垂直……
const FAN_SPAN_DEG = 85; // ……扫到近水平
const SEAL_PX = 46; // 印面（页内印谱是 52，扇里略小）
/**
 * 英文补签所在的半径。+52 是量出来的，两头都卡着：
 *
 * 下界 —— 印是 46×46 的方块，沿射线方向的半径是 23/max(|cosθ|,|sinθ|)，
 *   在 44° 上是 32.0（不是 23，方印的角比边远）。再加小签半高 9.4 与 6px 空隙 = 47.4。
 *   +42 时实测 Legs / Arms / Other 三张签压在自己那枚印的角上。
 * 上界 —— 最外那张 Other 的右边缘要留在屏内；390 宽下 +52 时到 293，还够。
 *
 * 相邻印夹角 17°，在 R+52=227 的弧上间距 67.3px，最长的 Shoulders 连内边距 68px
 * 也排得开（它俩是唯一并排的一对，再往下就错成上下排了）。
 */
const LABEL_R = FAN_R + 52;
const HIT_R = 48; // 命中=最近印中心距指尖 ≤48px，滑选目标要虚胖
const COMMIT_MS = 220; // 落章过冲播完再切页；和 index.css 的 seal-fan-commit（--dur-base）一起改

interface FanSeal {
  key: BodyPartKey;
  /** 已按语言选好的印面：中文是汉字，英文是首字母（§12.1） */
  seal: string;
  /** 英文印面走衬线，字号与内边距都和汉字不同，靠这个开 .is-latin */
  latin: boolean;
  label: string;
  dashed?: boolean;
  x: number;
  y: number;
  dx: number;
  dy: number;
  hx: number;
  hy: number;
  /** 英文补签的位置（径向外侧，见 LABEL_R） */
  lx: number;
  ly: number;
}

const TabNavigation: React.FC<TabNavigationProps> = ({
  activeTab,
  onTabChange,
  lang,
  onStartWorkout,
  onStartWorkoutWithPart,
  resume = false,
}) => {
  const isCn = lang === Language.CN;

  const handleStartClick = () => onStartWorkout();

  /* ── 印谱扇开状态机 ── */
  const fabRef = useRef<HTMLButtonElement | null>(null);
  const [fanState, setFanState] = useState<'idle' | 'open' | 'tapmode'>('idle');
  const [seals, setSeals] = useState<FanSeal[]>([]);
  const [inCount, setInCount] = useState(0); // stagger：前 inCount 枚已就位
  const [hovered, setHovered] = useState<number | null>(null);
  const [committing, setCommitting] = useState<number | null>(null);

  const pidRef = useRef<number | null>(null);
  const downTRef = useRef(0);
  const openTimerRef = useRef<number | null>(null);
  const staggerTimersRef = useRef<number[]>([]);
  /**
   * 吞掉手势后的原生 click。时间戳而不是布尔（§12.3 粘滞布尔的教训）。
   * 「没武装」必须是 -Infinity 不能是 0：performance.now() 从页面加载起算，初值 0 会把加载后
   * 前 400ms 内的点击全当成手势残余吞掉（e2e 重开后立刻点「＋」稳定中招）。
   */
  const suppressClickAtRef = useRef(-Infinity);

  const clearStagger = () => {
    for (const t of staggerTimersRef.current) window.clearTimeout(t);
    staggerTimersRef.current = [];
  };

  const closeFan = useCallback(() => {
    if (openTimerRef.current !== null) {
      window.clearTimeout(openTimerRef.current);
      openTimerRef.current = null;
    }
    clearStagger();
    setFanState('idle');
    setInCount(0);
    hoveredValRef.current = null;
    setHovered(null);
    setCommitting(null);
  }, []);
  // 安卓返回键先收起点选态的印谱（审查 D3）。'open' 是手指还按着，不登记：那时的返回会和松手收尾打架
  useBackClose(fanState === 'tapmode', closeFan);

  const openFan = useCallback(() => {
    openTimerRef.current = null;
    const fab = fabRef.current;
    if (!fab) return;
    const r = fab.getBoundingClientRect();
    const cx = r.left + r.width / 2;
    const cy = r.top + r.height / 2;
    const step = FAN_SPAN_DEG / (FAN_PARTS.length - 1);
    const next: FanSeal[] = FAN_PARTS.map((p, i) => {
      const rad = ((FAN_START_DEG - step * i) * Math.PI) / 180;
      const x = cx + FAN_R * Math.cos(rad);
      const y = cy - FAN_R * Math.sin(rad);
      return {
        key: p.key,
        seal: isCn ? p.seal : p.latin,
        latin: !isCn,
        label: translations[p.tk][lang] as string,
        dashed: p.dashed,
        x,
        y,
        dx: cx - x, // 收拢态指回 FAB 圆心的向量
        dy: cy - y,
        hx: 6 * Math.cos(rad), // 悬停沿径向外浮 6px，别压在指头底下
        hy: -6 * Math.sin(rad),
        lx: cx + LABEL_R * Math.cos(rad),
        ly: cy - LABEL_R * Math.sin(rad),
      };
    });
    setSeals(next);
    setFanState('open');
    haptic(H.longpress);
    // stagger 用 setTimeout 加类，别把 transition-delay 赖在行内样式上
    next.forEach((_, i) => {
      staggerTimersRef.current.push(
        window.setTimeout(() => setInCount(c => Math.max(c, i + 1)), i * 32),
      );
    });
  }, [lang, onStartWorkoutWithPart]);

  const pickHover = (x: number, y: number, list: FanSeal[]): number | null => {
    let best: number | null = null;
    let bestD = Infinity;
    list.forEach((s, i) => {
      const d = Math.hypot(x - s.x, y - s.y);
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    });
    return bestD <= HIT_R ? best : null;
  };

  const commit = useCallback(
    (idx: number, list: FanSeal[]) => {
      const s = list[idx];
      if (!s) return;
      suppressClickAtRef.current = performance.now();
      hoveredValRef.current = null;
      setHovered(null);
      setCommitting(idx);
      haptic(H.seal);
      window.setTimeout(() => {
        closeFan();
        onStartWorkoutWithPart(s.key, s.key === 'other' ? null : s.label);
      }, COMMIT_MS);
    },
    [closeFan, onStartWorkoutWithPart],
  );

  const onFabPointerDown = (e: React.PointerEvent) => {
    if (!e.isPrimary) return;
    if (fanState !== 'idle') return;
    pidRef.current = e.pointerId;
    downTRef.current = performance.now();
    try {
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    } catch {
      /* 合成事件没有真指针 */
    }
    openTimerRef.current = window.setTimeout(openFan, OPEN_DELAY_MS);
  };

  const hoveredValRef = useRef<number | null>(null);
  const onFabPointerMove = (e: React.PointerEvent) => {
    if (e.pointerId !== pidRef.current || fanState !== 'open' || committing !== null) return;
    const h = pickHover(e.clientX, e.clientY, seals);
    if (h !== hoveredValRef.current) {
      hoveredValRef.current = h;
      if (h !== null) haptic(H.pick);
      setHovered(h);
    }
  };

  const onFabPointerUp = (e: React.PointerEvent) => {
    if (e.pointerId !== pidRef.current) return;
    pidRef.current = null;
    const t = performance.now() - downTRef.current;

    if (fanState !== 'open') {
      // 印谱还没出 → 纯点按：清 timer，放行原生 click 走原路径
      if (openTimerRef.current !== null) {
        window.clearTimeout(openTimerRef.current);
        openTimerRef.current = null;
      }
      return;
    }
    if (committing !== null) return;
    if (hovered !== null) {
      commit(hovered, seals);
      return;
    }
    if (t < TAP_MAX_MS) {
      // 手快，印谱才刚冒头 → 仍按点按算，放行原生 click
      closeFan();
      return;
    }
    // 按住又原地松手 → 宽容：留在点选模式（点印可选、点空白收回）
    suppressClickAtRef.current = performance.now();
    setFanState('tapmode');
  };

  const onFabPointerCancel = () => {
    // 来电 / 系统手势打断：干净复位，不留半开的扇面
    pidRef.current = null;
    closeFan();
  };

  const onFabClickCapture = (e: React.MouseEvent) => {
    if (performance.now() - suppressClickAtRef.current < 400) {
      suppressClickAtRef.current = -Infinity;
      e.preventDefault();
      e.stopPropagation();
    }
  };

  const tabBtn = (active: boolean) =>
    `flex flex-col items-center justify-center gap-1 transition-colors ${
      // 换装后强调色是墨，选中 / 未选只剩明度差（< 3:1），再加粗一档
      active ? 'text-primary font-bold' : 'text-tertiary hover:text-secondary'
    }`;

  const fanVisible = fanState !== 'idle';
  const hoveredSeal = hovered !== null ? seals[hovered] : null;

  return (
    <nav
      data-chrome="bottom"
      className="fixed bottom-0 inset-x-0 z-nav bg-base border-t border-divider"
      style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}
    >
      {/* ── 印谱扇开层（fixed，视口坐标；scrim 在 nav 之上、弹层之下） ── */}
      <div
        className={`seal-fan-scrim${fanVisible ? ' is-on' : ''}${
          fanState === 'tapmode' ? ' is-tappable' : ''
        }`}
        onPointerDown={() => {
          if (fanState === 'tapmode') closeFan();
        }}
        aria-hidden
      />
      {fanVisible &&
        seals.map((s, i) => (
          <button
            key={s.key}
            type="button"
            className={`seal-fan-item${s.latin ? ' is-latin' : ''}${
              s.dashed ? ' is-dashed' : ''
            }${
              i < inCount ? ' is-in' : ''
            }${hovered === i && committing === null ? ' is-hover' : ''}${
              committing === i ? ' is-commit' : ''
            }${fanState === 'tapmode' ? ' is-tappable' : ''}`}
            style={
              {
                left: s.x - SEAL_PX / 2,
                top: s.y - SEAL_PX / 2,
                '--dx': `${s.dx}px`,
                '--dy': `${s.dy}px`,
                '--hx': `${s.hx}px`,
                '--hy': `${s.hy}px`,
              } as React.CSSProperties
            }
            aria-label={s.label}
            onClick={() => {
              if (fanState === 'tapmode' && committing === null) commit(i, seals);
            }}
          >
            {/* 「其他」画「⋯」图标：原来刻「制」，别人看不懂（2026-10-22） */}
            {s.key === 'other' ? <MoreHorizontal size={24} strokeWidth={2.5} /> : s.seal}
          </button>
        ))}

      {/* 英文补签（§12.4）。

          汉字印面本身就是那个词，扇开即可读；英文是首字母，扇开的一刻六枚印
          等于六个谜面 —— 页内印谱每枚下面有名字，扇里没有，这个差别只在英文下
          才变成问题。所以补签只给英文：中文那版印谱保持干净，不为英文的毛病返工。

          位置在印的径向外侧而不是正下方：相邻印中心只隔 52px，标签挂在下面会压到
          隔壁那枚印；挂到 R+42 的弧上，弧距撑到 63.8px，且靠上那两枚自然错成上下排。 */}
      {!isCn &&
        fanVisible &&
        seals.map((s, i) => (
          <span
            key={`${s.key}-label`}
            className={`seal-fan-label${i < inCount ? ' is-in' : ''}${
              hovered === i && committing === null ? ' is-hover' : ''
            }`}
            style={{ left: s.lx, top: s.ly }}
            aria-hidden
          >
            {/* 文案固定不变。试过悬停时换成「Other · name it」：签是居中定位的，
                一变长就朝两边撑，右下角那枚正好被自己的签压住 —— 而上面那套不打架的
                间距全建立在「每张签宽度恒定」上。自定名这件事页内印谱底下已经写了，
                扇里是熟手路径，不必再教一遍。 */}
            {s.label}
          </span>
        ))}

      {/* 悬停小签只在中文下出现：英文那六张补签一直在，再浮一张就是同一个词印两遍。 */}
      {hoveredSeal && isCn && (
        <span
          className="seal-fan-tip"
          style={{ left: hoveredSeal.x, top: hoveredSeal.y - SEAL_PX / 2 - 8 }}
          aria-hidden
        >
          {hoveredSeal.key === 'other' ? '其他 · 自己命名' : hoveredSeal.label}
        </span>
      )}

      <div className="relative h-16 max-w-2xl mx-auto grid grid-cols-4">
        <div aria-hidden />

        <button onClick={() => onTabChange('dashboard')} className={tabBtn(activeTab === 'dashboard')}>
          <BarChart2 size={20} strokeWidth={1.75} />
          <span className="text-micro font-medium">{translations.dashboard[lang]}</span>
        </button>

        <button
          onClick={() => onTabChange('plan')}
          className={tabBtn(activeTab === 'plan')}
          data-testid="tab-plan"
        >
          <CalendarDays size={20} strokeWidth={1.75} />
          <span className="text-micro font-medium">{translations.trainingPlan[lang]}</span>
        </button>

        <button onClick={() => onTabChange('profile')} className={tabBtn(activeTab === 'profile')}>
          <UserIcon size={20} strokeWidth={1.75} />
          <span className="text-micro font-medium">{lang === Language.CN ? '我的' : 'Profile'}</span>
        </button>

        {/* FAB：点按走原路径；长按印谱扇开。touch-action:none —— 56px 圆钮上没有滚动语义 */}
        <button
          ref={fabRef}
          onClick={handleStartClick}
          onClickCapture={onFabClickCapture}
          onPointerDown={resume ? undefined : onFabPointerDown}
          onPointerMove={onFabPointerMove}
          onPointerUp={onFabPointerUp}
          onPointerCancel={onFabPointerCancel}
          onContextMenu={e => e.preventDefault()}
          aria-label={
            resume
              ? isCn ? '回到训练' : 'Resume workout'
              : isCn ? '开始训练' : 'Start workout'
          }
          style={{ touchAction: 'none' }}
          className={`absolute left-[12.5%] -translate-x-1/2 -top-5 w-14 h-14 rounded-full text-on-accent bg-accent shadow-elevated ring-4 ring-base flex items-center justify-center active:scale-press-sm transition-transform ${
            activeTab === 'new' ? 'opacity-90' : ''
          }`}
        >
          {resume ? <Play size={22} strokeWidth={2.5} className="ml-0.5 fill-current" /> : <Plus size={24} strokeWidth={2.5} />}
        </button>
      </div>
    </nav>
  );
};

export default TabNavigation;
