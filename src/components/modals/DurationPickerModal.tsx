/**
 * 时长（H / M / S）选择器：用于设置某一组动作的持续时间。
 * 三种改法：整列上下滑动（往上加、往下减，和箭头同向）、点数字直接打、箭头一下一格。
 */
import React, { useEffect, useState } from 'react';
import { ChevronDown, ChevronUp } from 'lucide-react';
import { Language } from '../../../types';
import { translations } from '../../../translations';
import { secondsToHMS } from '../../utils/format';
import { DURATION_MAX } from '../../utils/setStep';
import { useValueScrub } from '../../hooks/useValueScrub';
import { Modal, ModalFooter } from '../Modal';
import { ScrubNumber } from '../ScrubNumber';

interface DurationPickerModalProps {
  open: boolean;
  lang: Language;
  initialSeconds: number;
  onClose: () => void;
  onConfirm: (totalSeconds: number) => void;
}

/**
 * max：打字的上限。分、秒放到 999（上架审查 C39）：原来上限 59，打 90 秒、75 分钟直接点确定会被静默夹成 59。
 * 确定时按总秒数算，下次打开 secondsToHMS 会折回 01:30。
 */
const COLUMNS = [
  { key: 'h', cn: '时', en: 'Hour', unit: 3600, max: 23 },
  { key: 'm', cn: '分', en: 'Min', unit: 60, max: 999 },
  { key: 's', cn: '秒', en: 'Sec', unit: 1, max: 999 },
] as const;

/**
 * 箭头和上下滑动都在总秒数上加减：59 秒再加 1 进到下一分钟，打出来的 90 秒也在这一下折成 01:30。
 * 到顶不动，到底停在 0。
 */
const shift = (from: number, by: number) => (from + by > DURATION_MAX ? from : Math.max(0, from + by));

/** 一列（时 / 分 / 秒）。提成组件是因为每列各有一份 useValueScrub */
const Column: React.FC<{
  col: (typeof COLUMNS)[number];
  label: string;
  value: number;
  total: number;
  onTotal: (next: number) => void;
  onField: (n: number) => void;
}> = ({ col, label, value, total, onTotal, onField }) => {
  // 整列竖拖。hook 的竖拖是「往下＝加」（配重片插销），这里要往上＝加，所以在负的总秒数上走
  const scrub = useValueScrub({
    value: -total,
    onChange: n => onTotal(-n),
    min: -DURATION_MAX,
    axis: 'y',
    stepFn: (v, dir, mult) => -shift(-v, -dir * mult * col.unit),
  });
  const arrow = 'w-full py-4 bg-card rounded-card flex justify-center text-accent active:bg-accent-ink active:text-on-accent transition-ui';
  return (
    // touch-none：竖向手势归这一列，不让浏览器当成滚动收走
    <div className="flex flex-col items-center gap-4 flex-1 touch-none select-none" data-testid={`duration-col-${col.key}`} {...scrub.handlers}>
      <button onClick={() => onTotal(shift(total, col.unit))} className={arrow}>
        <ChevronUp size={28} strokeWidth={3} />
      </button>

      <div className="flex flex-col items-center">
        <ScrubNumber
          value={value}
          onCommit={n => onField(Math.floor(n ?? 0))}
          live
          min={0}
          max={col.max}
          steps={[1, 5, 10]}
          decimals={0}
          pad={2}
          inputMode="numeric"
          enterKeyHint={col.key === 's' ? 'done' : 'next'}
          inputClassName={`w-16 text-center text-4xl font-semibold tabular-nums focus:text-accent ${scrub.scrubbing ? 'text-accent' : 'text-primary'}`}
          ariaLabel={label}
          testId={`duration-${col.key}`}
          onKeyDown={e => {
            if (e.key !== 'Enter') return;
            e.preventDefault();
            const box = e.currentTarget.closest('[data-duration-fields]');
            const inputs: HTMLInputElement[] = box ? Array.prototype.slice.call(box.querySelectorAll('input')) : [];
            const next = inputs[inputs.indexOf(e.currentTarget) + 1];
            if (next) next.focus();
            else e.currentTarget.blur();
          }}
        />
        <span className="text-micro font-bold text-tertiary  mt-1">{label}</span>
      </div>

      <button onClick={() => onTotal(shift(total, -col.unit))} className={arrow}>
        <ChevronDown size={28} strokeWidth={3} />
      </button>
    </div>
  );
};

export const DurationPickerModal: React.FC<DurationPickerModalProps> = ({
  open,
  lang,
  initialSeconds,
  onClose,
  onConfirm,
}) => {
  const isCn = lang === Language.CN;
  const [tempHMS, setTempHMS] = useState(() => secondsToHMS(initialSeconds || 0));

  useEffect(() => {
    if (open) setTempHMS(secondsToHMS(initialSeconds || 0));
  }, [initialSeconds, open]);

  if (!open) return null;

  const total = tempHMS.h * 3600 + tempHMS.m * 60 + tempHMS.s;

  return (
    <Modal
      isOpen={open}
      onClose={onClose}
      title={isCn ? '设置时长' : 'Set duration'}
      size="md"
      layer="modal-2"
      dismissOnScrim={false}
      footer={
        <ModalFooter
          cancelLabel={isCn ? '取消' : 'Cancel'}
          confirmLabel={translations.confirm[lang]}
          onCancel={onClose}
          onConfirm={() => onConfirm(total)}
        />
      }
    >
      <div className="flex justify-around items-center gap-4" data-duration-fields>
        {COLUMNS.map(col => (
          <Column
            key={col.key}
            col={col}
            label={isCn ? col.cn : col.en}
            value={tempHMS[col.key]}
            total={total}
            onTotal={next => setTempHMS(secondsToHMS(next))}
            onField={n => setTempHMS(p => ({ ...p, [col.key]: n }))}
          />
        ))}
      </div>
      <p className="mt-4 text-center text-micro text-tertiary">
        {isCn ? '上下滑动改数，点数字直接输入' : 'Swipe up or down, or tap a number to type'}
      </p>
    </Modal>
  );
};
