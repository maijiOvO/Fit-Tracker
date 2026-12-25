/**
 * 小号配片：一侧从里到外的片子，片高按真实直径比例（「杠铃片」阶段二，2026-10-22）。挂哪几片由 planBench.planPlates 定。
 *
 * 用在训练页以外「说重量」的地方：计划卡和组合卡的目标重量。
 * 训练页组行里试过同样的迷你配片，用户觉得多余删了（design-plates §3）—— 所以只放在
 * 「去之前想好挂什么」这一处，不回到组行。
 */
import React from 'react';
import { plateSpec, type PlateUnit } from '../utils/plates';

export const MiniPlates: React.FC<{ perSide: number[]; unit: PlateUnit }> = ({ perSide, unit }) => (
  <span className="mini-plates" aria-hidden>
    <span className="mini-rod" />
    {perSide.map((w, i) => {
      const s = plateSpec(unit, w);
      if (!s) return null;
      return (
        <i
          key={i}
          className={`plate-${s.token}`}
          style={{ height: `${Math.max(5, Math.round((s.dia / 450) * 16))}px` }}
        />
      );
    })}
  </span>
);
