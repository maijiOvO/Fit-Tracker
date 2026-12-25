/**
 * 馆表单和动作设置里的分段按钮（样式在 plates.css 的 .gym-seg）。点已选中的那颗不回调。
 * 首选项 / 目标表单那种撑满一行或带图标的用 prefsRows 的 Seg：行高和字体是另一套。
 */
import React from 'react';
import { unitText } from '../utils/format';

type U = 'kg' | 'lbs';

interface Props<T> {
  opts: readonly { v: T; label: React.ReactNode; aria?: string; testId?: string }[];
  value: T;
  onPick: (v: T) => void;
  /** 馆表单里矮一档 */
  small?: boolean;
  /** 只有数字的格子要撑到 40px 宽才好点 */
  wide?: boolean;
  className?: string;
  label?: string;
  testId?: string;
}

export function GymSeg<T extends string | number | boolean>({ opts, value, onPick, small, wide, className = '', label, testId }: Props<T>) {
  return (
    <span className={`gym-seg ${className}`} role="group" aria-label={label} data-testid={testId}>
      {opts.map(o => (
        <button
          key={String(o.v)}
          type="button"
          className={`px-3 font-semibold ${small ? 'min-h-[34px] text-label' : 'min-h-[36px] text-small'} ${wide ? 'min-w-[40px]' : ''} ${o.v === value ? 'seg-on' : 'text-secondary'}`}
          aria-pressed={o.v === value}
          aria-label={o.aria}
          onClick={() => o.v !== value && onPick(o.v)}
          data-testid={o.testId}
        >
          {o.label}
        </button>
      ))}
    </span>
  );
}

/** kg / lb；keyTestId＝每颗键的测试标识前缀，后面接 -kg / -lbs */
export const UnitSeg: React.FC<Omit<Props<U>, 'opts' | 'wide'> & { keyTestId?: string }> = ({ keyTestId, ...rest }) => (
  <GymSeg {...rest} opts={(['kg', 'lbs'] as const).map(v => ({ v, label: unitText(v), testId: keyTestId && `${keyTestId}-${v}` }))} />
);
