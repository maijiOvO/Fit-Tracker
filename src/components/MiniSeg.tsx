/**
 * 和标题 / 标签挤在同一行的小分段：时间线和热力图的天周月、特别关注的口径、趋势图的档位。
 * 键比 44px 矮，靠 tap-44 往外补热区，所以外框不能裁切（prefsRows 的 Seg 会裁）。
 */
interface Props<T> {
  opts: readonly { v: T; label: string; testId?: string }[];
  /** null＝哪个都不亮（趋势图拖动过） */
  value: T | null;
  onPick: (v: T) => void;
  /** 键的尺寸和字重，各处不同 */
  keyClass: string;
  /** 没选中的键的灰度 */
  off: 'text-secondary' | 'text-tertiary';
  className?: string;
  testId?: string;
}

export function MiniSeg<T extends string>({ opts, value, onPick, keyClass, off, className = '', testId }: Props<T>) {
  return (
    <div className={`flex gap-0.5 p-0.5 bg-inset rounded-control ${className}`} role="group" data-testid={testId}>
      {opts.map(o => (
        <button
          key={o.v}
          type="button"
          onClick={() => onPick(o.v)}
          aria-pressed={o.v === value}
          className={`tap-44 rounded-chip text-xs ${keyClass} ${o.v === value ? 'seg-on' : off}`}
          data-testid={o.testId}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}
