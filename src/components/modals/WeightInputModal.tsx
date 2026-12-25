import React from 'react';
import { Scale, Trash2 } from 'lucide-react';
import { Language } from '../../../types';
import { translations } from '../../../translations';
import { Modal, ModalFooter } from '../Modal';
import { ScrubNumber } from '../ScrubNumber';
import { UnitKey } from '../UnitKey';
import { bodyweightRangeD } from '../../utils/load';
import { unitText } from '../../utils/format';
import { localYmd } from '../../utils/dateUtils';

interface WeightInputModalProps {
  open: boolean;
  lang: Language;
  unit: 'kg' | 'lbs';
  /** 单位键切之前：把已填的数换成新单位下的写法（useWeightLog.convertWeightInput） */
  onSwitchUnit: (next: 'kg' | 'lbs') => void;
  weightInputValue: string;
  setWeightInputValue: (v: string) => void;
  date: string;
  setDate: (v: string) => void;
  editingWeightId: string | null;
  onClose: () => void;
  onSubmit: () => void;
  onDelete: () => void;
}

export const WeightInputModal: React.FC<WeightInputModalProps> = ({
  open,
  lang,
  unit,
  onSwitchUnit,
  weightInputValue,
  setWeightInputValue,
  date,
  setDate,
  editingWeightId,
  onClose,
  onSubmit,
  onDelete,
}) => {
  const isCn = lang === Language.CN;
  return (
    <Modal
      isOpen={open}
      onClose={onClose}
      title={editingWeightId ? (isCn ? '编辑体重' : 'Edit weight') : translations.logWeight[lang]}
      size="sm"
      dismissOnScrim={false}
      footer={
        <ModalFooter
          cancelLabel={isCn ? '取消' : 'Cancel'}
          confirmLabel={translations.save[lang]}
          onCancel={onClose}
          onConfirm={onSubmit}
          confirmDisabled={!weightInputValue.trim() || !date}
        />
      }
    >
      {/* 体重是「数据」，走 data-lg 数字字体而不是普通输入框字号（§3） */}
      <label className="flex items-center gap-3 px-4 py-3 bg-inset border border-divider rounded-control focus-within:border-accent">
        <Scale size={20} strokeWidth={1.75} className="text-tertiary flex-shrink-0" />
        <ScrubNumber
          // 切了单位重新挂一次：autoFocus 把焦点和键盘拿回来，接着就能打新单位下的数
          key={unit}
          value={weightInputValue.trim() === '' || !Number.isFinite(Number(weightInputValue)) ? null : Number(weightInputValue)}
          onCommit={n => setWeightInputValue(n === null ? '' : String(n))}
          allowEmpty
          live
          min={bodyweightRangeD(unit)[0]}
          max={bodyweightRangeD(unit)[1]}
          decimals={1}
          steps={[0.1, 0.5]}
          placeholder="0.0"
          autoFocus
          ariaLabel={unitText(unit)}
          fill
          className="flex-1"
          inputClassName="text-data-lg font-mono placeholder:text-tertiary"
        />
        <UnitKey onSwitch={onSwitchUnit} />
      </label>
      <label className="block mt-3">
        <span className="ui-section-label block mb-1">{isCn ? '日期' : 'Date'}</span>
        <input
          type="date"
          className="ui-input font-mono"
          value={date}
          max={localYmd(new Date())}
          onChange={e => setDate(e.target.value)}
          data-testid="weight-date"
        />
      </label>
      {/* 删除只在这里：历史列表的行上不放删除键，点偏一下就没了 */}
      {editingWeightId && (
        <button
          type="button"
          onClick={onDelete}
          className="tap-44 mt-3 flex items-center gap-1.5 text-small font-medium text-secondary"
          data-testid="weight-delete"
        >
          <Trash2 size={14} /> {isCn ? '删除这条' : 'Delete entry'}
        </button>
      )}
    </Modal>
  );
};
