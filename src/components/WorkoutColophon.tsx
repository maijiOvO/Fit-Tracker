/**
 * 刊末页 —— 规格 §5.3 / §9
 *
 * 翻到刊末页：期号（历史训练总数 + 1）、本期摘要、日期逐行 clip 揭示（stagger 32ms），
 * 总容量 count-up，底部朱砂线从中心展开＝付印。没破纪录的场次多一段「比上次」，总容量降成和组数同级（D6）。
 *
 * ⚠️ **非 PR 日也必须有收尾。** 90% 的训练不刷 PR，
 * 只为 PR 设计仪式是原方案最大的功能性空白。
 * 刊末页与 PR 共用这一套组件，PR 时才多出 PB 牌落下那一段。
 *
 * 必须可点击跳过 —— 任何位置点一下就走。
 */
import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Language } from '../../types';
import { PRHit, isMetricKind, stampsInUnit } from '../utils/prDetect';
import { KG_TO_LBS } from '../constants';
import { useUserSettingsContext } from '../contexts/UserSettingsContext';
import { useCountUp } from '../hooks/useCountUp';
import { haptic, H } from '../utils/haptics';
import { plural, unitText } from '../utils/format';
import { bestSetText, formatMetric, gymLabel, metricUnit, recordLabel } from '../utils/liftDisplay';
import type { ColophonState } from '../hooks/useWorkoutMutations';
import { useBackClose } from '../hooks/useBackClose';
import { UnitKey } from './UnitKey';

interface Props {
  open: boolean;
  lang: Language;
  /** 期号：之前的训练总数 + 1；这场只热身（不算一次训练）时没有 */
  issueNo: number | null;
  title: string;
  dateISO: string;
  exerciseCount: number;
  setCount: number;
  /** 练了多少分钟；null 不显示这一项（补记的、忘了结束的） */
  durationMin: number | null;
  /** 总容量和 PB 牌上的数是 kg，这里按显示单位换 */
  volumeKg: number;
  stamps: PRHit[];
  /** >2 枚时合并的「另 N 项刷新」 */
  extraCount: number;
  /** 没破纪录时：每个动作这场与上一场的最好一组 */
  vsLast: ColophonState['vsLast'];
  onDone: () => void;
}

/** 「比上次」最多列几个动作：1.9 秒的页，多了读不完 */
const VS_LAST_MAX = 3;

/** 次数纪录在多重的时候做的：「· 60 kg」，辅助的写「· 辅助 30 kg」 */
function atLoad(s: PRHit, isCn: boolean, u: string): string {
  if (s.atKg === undefined || s.atKg === 0) return s.atKg === 0 ? (isCn ? ' · 自重' : ' · bodyweight') : '';
  const w = trim(Math.abs(s.atKg));
  return s.atKg < 0 ? (isCn ? ` · 辅助 ${w} ${u}` : ` · assisted ${w} ${u}`) : ` · ${w} ${u}`;
}

function trim(n: number): string {
  return String(Number(n.toFixed(1)));
}

export const WorkoutColophon: React.FC<Props> = ({
  open,
  lang,
  issueNo,
  title,
  dateISO,
  exerciseCount,
  setCount,
  durationMin,
  volumeKg,
  stamps: stampsKg,
  extraCount,
  vsLast,
  onDone,
}) => {
  const isCn = lang === Language.CN;
  const { unit: wu } = useUserSettingsContext();
  const u = unitText(wu);
  const stamps = stampsInUnit(stampsKg, wu, KG_TO_LBS);
  const volume = wu === 'lbs' ? volumeKg * KG_TO_LBS : volumeKg;
  const hasPR = stamps.length > 0;
  const hasLoad = Math.round(volume) > 0 || stamps.some(s => s.unitLabel || s.atKg) || vsLast.some(v => v.metrics.includes('weight'));
  /** 在这页切过单位：是想看清数，不再自己收，总容量也不重新滚一遍 */
  const [held, setHeld] = useState(false);
  // 有氧的牌：数是存储单位（km、km/h、秒），按指标写（距离跟首选项换 mi，时长写 1:00 → 1:30）
  const cardioNum = (s: PRHit, v: number) => (isMetricKind(s.kind) ? formatMetric(s.kind, v, wu) : trim(v));
  const cardioUnit = (kind: PRHit['kind']) => (metricUnit(kind, wu) ? ` ${metricUnit(kind, wu)}` : '');
  const firedRef = useRef(false);

  // 总容量 count-up：这是「因为你刚做完这场而产生」的数字，可以动（§5.4）
  // 总容量一律取整：过千也不带小数（1000 以上写一位小数是 formatVolume 除以 1000 之后的写法，这里没除）
  const volumeText = useCountUp(volume, { durationMs: 700, decimals: 0, disabled: !open || held });

  useEffect(() => {
    if (!open) {
      firedRef.current = false;
      setHeld(false);
      return;
    }
    // §5.7 第 1 条：先发震动再启动画，马达机械启动天然落后。
    // PR 的语义时刻是 PB 牌落定那一帧，所以延到那时再震一下。
    if (!firedRef.current) {
      firedRef.current = true;
      if (hasPR) {
        // PB 牌落定约在 520ms 后（--dur-stamp）
        const t = window.setTimeout(() => haptic(H.seal), 460);
        return () => window.clearTimeout(t);
      }
      haptic(H.tap);
    }
  }, [open, hasPR]);

  // 自动收尾只给非 PR：约 1900ms 后自己收（可以提前点掉）。
  // PR 那天留在这页，等用户点任意处才收——破纪录值得多看一眼。
  useEffect(() => {
    if (!open || hasPR || held) return;
    const t = window.setTimeout(onDone, 1900);
    return () => window.clearTimeout(t);
  }, [open, hasPR, held, onDone]);

  // 安卓返回键＝收起这页（审查 B11）
  useBackClose(open, onDone);

  if (!open) return null;

  const dateText = new Date(dateISO).toLocaleDateString(isCn ? 'zh-CN' : 'en-US', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  });

  return createPortal(
    <div
      className="fixed inset-0 z-confirm bg-base flex flex-col items-center justify-center px-8 anim-fade"
      onClick={onDone}
      role="button"
      tabIndex={0}
      aria-label={isCn ? '点击继续' : 'Tap to continue'}
      data-testid="workout-colophon"
    >
      {/* 顶栏那颗键的位置。这页点任意处就收，键上的那一下不往下传；页上没有带重量的数（只练有氧）时不出 */}
      {hasLoad && (
        <span className="absolute right-6 top-14 md:top-[calc(env(safe-area-inset-top)+1.5rem)]" onClick={e => e.stopPropagation()}>
          <UnitKey onSwitch={() => setHeld(true)} />
        </span>
      )}
      {/* 刊头：期号 */}
      {issueNo !== null && (
        <p className="anim-stagger font-mono text-label text-tertiary tabular-nums" style={{ ['--i' as string]: 0 }}>
          Vol.{issueNo}
        </p>
      )}

      <h1
        className="anim-stagger font-display text-headline text-primary text-center mt-2 break-words"
        style={{ ['--i' as string]: 1 }}
      >
        {title}
      </h1>

      <p className="anim-stagger text-body text-secondary mt-1" style={{ ['--i' as string]: 2 }}>
        {dateText}
      </p>

      {/* 本期摘要 */}
      <div className="anim-stagger flex items-baseline gap-5 mt-8" style={{ ['--i' as string]: 3 }}>
        <span className="text-center">
          <span className="block font-mono font-semibold text-data-md text-primary tabular-nums">
            {exerciseCount}
          </span>
          <span className="text-micro text-tertiary">
            {isCn ? '动作' : plural(exerciseCount, 'exercise')}
          </span>
        </span>
        <span className="text-center">
          <span className="block font-mono font-semibold text-data-md text-primary tabular-nums" data-testid="colophon-sets">{setCount}</span>
          <span className="text-micro text-tertiary">{isCn ? '组' : plural(setCount, 'set')}</span>
        </span>
        {/* 时长只在这里和时间线出现，训练中不计时（2026-10-27 批示）；数字是结束那一刻定下来的，不动画 */}
        {durationMin !== null && (
          <span className="text-center" data-testid="colophon-duration">
            <span className="block font-mono font-semibold text-data-md text-primary tabular-nums">{durationMin}</span>
            <span className="text-micro text-tertiary">{isCn ? '分' : 'min'}</span>
          </span>
        )}
        {/* 总容量为 0（只练有氧 / 平板）这一格不出：0 不是一项成绩 */}
        {Math.round(volume) > 0 && (
          <span className="text-center">
            {/* 破纪录那天总容量还是主角；平常的日子降成和组数同级，主角让给下面的「比上次」（D6） */}
            <span className={`block font-mono font-semibold ${hasPR ? 'text-data-xl' : 'text-data-md'} text-primary tabular-nums`}>{volumeText}</span>
            <span className="text-micro text-tertiary">
              {isCn ? '总容量' : 'volume'} {u}
            </span>
          </span>
        )}
      </div>

      {/* 比上次：只陈述这场和上一场同项目的最好一组，不给建议、不落章；器械上一场在别的馆时写明馆名（措辞同卡头眉批） */}
      {!hasPR && vsLast.length > 0 && (
        <div className="anim-stagger mt-8 space-y-1 text-center" style={{ ['--i' as string]: 4 }} data-testid="colophon-vs-last">
          {vsLast.slice(0, VS_LAST_MAX).map((v, i) => {
            const text = (s: typeof v.now) => bestSetText(s, v.metrics, wu, v.signed, isCn, lang);
            return (
              <p key={i} className="text-label text-secondary">
                {v.name}{' '}
                <span className="font-mono text-primary tabular-nums">{text(v.now)}</span>
                <span className="text-tertiary">
                  {' · '}
                  {v.lastGym ? (isCn ? `上次在 ${v.lastGym}` : `last at ${v.lastGym}`) : isCn ? '上次' : 'last'}{' '}
                  <span className="font-mono tabular-nums">{text(v.last)}</span>
                </span>
              </p>
            );
          })}
        </div>
      )}

      {/* PR：PB 牌沿用落章的动作（anim-stamp-drop）。 */}
      {hasPR && (
        <div className="flex items-start gap-4 mt-10">
          {stamps.map((s, i) => (
            <div key={`${s.kind}-${s.exercise}`} className="flex flex-col items-center">
              {/* 「杠铃片」§1：纪录＝镁粉。白底墨框的 PB 牌（田径成绩单的写法），中英文同一个牌；
                  不借任何片子的颜色（红色已经表示 25 kg），也不再用印章字。
                  落下的动作沿用 anim-stamp-drop：签名时刻的节奏不变，换的只是材料。 */}
              <span
                className="anim-stamp-drop flex items-center justify-center w-16 h-16 rounded-stamp bg-chalk text-on-chalk border-2 border-on-chalk font-mono font-bold text-3xl leading-none tracking-[0.04em]"
                style={{ animationDelay: `${i * 140}ms` }}
                aria-hidden
              >
                PB
              </span>
              <span
                className="anim-reveal mt-2 text-micro text-secondary text-center max-w-[8rem]"
                style={{ animationDelay: `${600 + i * 140}ms` }}
              >
                {s.exercise}
                <br />
                {/* 按馆比的器械：写明是在哪个馆破的（别的馆的数不算进来） */}
                {s.gym !== undefined && (s.gym ? (isCn ? `在 ${s.gym} · ` : `at ${s.gym} · `) : `${gymLabel('', isCn)} · `)}
                {/* 这个重量上以前没有次数记录（减辅助、加负重后第一次）：没有可比的，不写「0 →」 */}
                <span className="font-mono text-primary tabular-nums">
                  {s.kind === 'reps' && s.prev <= 0 ? cardioNum(s, s.next) : `${cardioNum(s, s.prev)} → ${cardioNum(s, s.next)}`}
                </span>{' '}
                {/* 次数纪录接在两个数后面，写量词；别的写种类名 */}
                {s.kind === 'reps' ? (isCn ? '次' : 'reps') : recordLabel(s.kind, lang)}
                {s.kind === 'reps' ? atLoad(s, isCn, u) : isMetricKind(s.kind) ? cardioUnit(s.kind) : s.unitLabel ? ` ${u}` : ''}
                {s.kind === 'reps' && s.prev <= 0 && (isCn ? ' · 新纪录' : ' · new record')}
              </span>
            </div>
          ))}
          {extraCount > 0 && (
            <span
              className="anim-reveal self-center text-micro text-secondary"
              style={{ animationDelay: '760ms' }}
            >
              {isCn ? `另 ${extraCount} 项刷新` : `+${extraCount} more`}
            </span>
          )}
        </div>
      )}

      {/* 付印：底部朱砂线从中心向两端展开 */}
      <span className="anim-press-line mt-12 h-px w-40 bg-accent" aria-hidden />
    </div>,
    document.body,
  );
};
