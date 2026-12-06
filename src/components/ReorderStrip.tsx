/**
 * 动作卡排序的位置条（§12.7，2026-10-21）：长按抬起后浮在屏上，一行一个位置、固定行距，
 * 被拖的那行跟着手指落在目标那一格，其余的按落定后的顺序排好——松手之前就看得到排完是什么样。
 * 纯展示：pointer-events: none，手势全在 useCardReorder 里（指针捕获在热区上）。
 *
 * 行的种类（kind）：
 *  - item：一张卡或一个动作；
 *  - line：训练页的分区线（上面是热身区），不编号，线上线下各从 1 数，和卡头的号对得上；
 *  - head / tail：交替组的组头、组尾（按动作排的那条才有）。两者之间的 item 是组员：缩进、组内另数，
 *    被拖的那行挪进去就跟着缩进——松手前看得出是进了组还是排在组外。
 */
import React from 'react';
import { createPortal } from 'react-dom';
import type { ReorderStripState } from '../hooks/useCardReorder';

export interface StripRow {
  kind: 'item' | 'line' | 'head' | 'tail';
  label?: React.ReactNode;
}

export function ReorderStrip({ strip, rows }: { strip: ReorderStripState | null; rows: StripRow[] }) {
  if (!strip) return null;
  const { from, to, top, n, pitch } = strip;
  // 落定后的顺序：被拖的那行拿出来插到 to
  const order = Array.from({ length: n }, (_, i) => i).filter(i => i !== from);
  order.splice(to, 0, from);
  let no = 0;
  let inGroup = false;
  let member = 0;
  return createPortal(
    <div className="reorder-scrim" aria-hidden data-testid="reorder-strip">
      <ol className="reorder-strip" style={{ top: top - pitch / 2, ['--pitch' as string]: `${pitch}px` }}>
        {order.map(i => {
          const row = rows[i];
          if (!row) return null;
          if (row.kind === 'line') {
            no = 0;
            return (
              <li key={i} className="is-divider">
                {row.label}
              </li>
            );
          }
          if (row.kind === 'tail') {
            inGroup = false;
            return <li key={i} className="is-tail" />;
          }
          if (row.kind === 'head') {
            inGroup = true;
            member = 0;
          }
          const sub = inGroup && row.kind === 'item';
          return (
            <li key={i} className={`${i === from ? 'is-moving' : ''}${sub ? ' is-member' : ''}${row.kind === 'head' ? ' is-head' : ''}`}>
              <span className="reorder-no">{sub ? ++member : ++no}</span>
              <span className="reorder-name">{row.label}</span>
            </li>
          );
        })}
      </ol>
    </div>,
    document.body,
  );
}
