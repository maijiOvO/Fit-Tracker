/**
 * 小号配片：一侧从里到外的片子，片高按真实直径比例（「杠铃片」阶段二，2026-10-22）。
 *
 * 用在训练页以外「说重量」的地方：计划卡的目标重量。
 * 训练页组行里试过同样的迷你配片，用户觉得多余删了（design-plates §3）—— 所以只放在
 * 「去之前想好挂什么」和「回顾成就」这两处，不回到组行。
 */
import React from 'react';
import { PLATE_SPECS, DEFAULT_PLATES, loadBarbell, convert, type PlateUnit } from '../utils/plates';

const specOf = (w: number, unit: PlateUnit) => PLATE_SPECS[unit].find(p => Math.abs(p.w - w) < 1e-6);

/**
 * 目标总重（kg 存）→ 当前单位下每边挂哪几片。按标准片库、按顶栏单位配（还没按计划的馆配）。
 * bar：杠铃算杆重；挂片器械传 0（只算片子）。
 * 凑不整（计划常是另一种单位换算来的：80 kg = 176.4 lb）就画不超过目标的最接近配法，
 * approx 给出那个配法的总重（同训练页大图「图上是最接近的配法」）。比杆还轻 / 一片都挂不上返回 null。
 */
export function planSide(
  totalKg: number,
  unit: PlateUnit,
  bar: number,
): { perSide: number[]; approx: number | null } | null {
  if (!(totalKg > 0)) return null;
  const total = convert(totalKg, 'kg', unit);
  const disabled = PLATE_SPECS[unit].map(p => p.w).filter(w => !DEFAULT_PLATES[unit].includes(w));
  const L = loadBarbell(total, unit, bar, disabled);
  if (L.underBar || !L.perSide.length) return null;
  const loaded = bar + 2 * L.perSide.reduce((a, b) => a + b, 0);
  return { perSide: L.perSide, approx: L.remainder > 0.05 ? Math.round(loaded * 100) / 100 : null };
}

export const MiniPlates: React.FC<{ perSide: number[]; unit: PlateUnit }> = ({ perSide, unit }) => (
  <span className="mini-plates" aria-hidden>
    <span className="mini-rod" />
    {perSide.map((w, i) => {
      const s = specOf(w, unit);
      return (
        <i
          key={i}
          className={`plate-${s?.token ?? 'chrome'}`}
          style={{ height: `${Math.max(5, Math.round(((s?.dia ?? 160) / 450) * 16))}px` }}
        />
      );
    })}
  </span>
);
