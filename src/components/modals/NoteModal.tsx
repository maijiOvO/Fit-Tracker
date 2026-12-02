import React from 'react';
import { Language } from '../../../types';
import { translations } from '../../../translations';
import { Modal, ModalFooter } from '../Modal';

/**
 * 备注弹窗的数据。标了馆的训练里打开时带 gym / gymKey / gymNote：上下两栏，上面本馆、下面通用
 * （design-plates.md「换馆重量」B）。动作库、计划里打开只有通用一栏。
 */
export interface NoteModalData {
  name: string;
  note: string;
  gym?: string;
  gymKey?: string;
  gymNote?: string;
}

interface NoteModalProps {
  open: boolean;
  lang: Language;
  data: NoteModalData | null;
  setData: (d: NoteModalData | null) => void;
  onClose: () => void;
  onSave: (d: NoteModalData) => void;
}

export const NoteModal: React.FC<NoteModalProps> = ({ open, lang, data, setData, onClose, onSave }) => {
  const isCn = lang === Language.CN;
  /** 有字才出的「删除备注」：把这一栏清掉并存盘（另一栏照眼下打的字存），不用先全选删字再点保存。
   *  不能放进 label：它会成为 label 的第一个控件，点标题文字就等于点了删除 */
  const remove = (field: 'note' | 'gymNote') =>
    data?.[field]?.trim() ? (
      <button type="button" className="tap-44 text-label font-semibold text-secondary" onClick={() => onSave({ ...data, [field]: '' })} data-testid={`${field === 'note' ? 'note-general' : 'note-gym'}-remove`}>
        {isCn ? '删除备注' : 'Delete note'}
      </button>
    ) : null;
  return (
    <Modal
      isOpen={open && !!data}
      onClose={onClose}
      title={isCn ? '动作备注' : 'Exercise note'}
      subtitle={data?.name}
      size="sm"
      // 从计划编辑器的选动作弹层（modal-2）里也会打开
      layer="modal-2"
      dismissOnScrim={false}
      footer={
        <ModalFooter
          cancelLabel={isCn ? '取消' : 'Cancel'}
          confirmLabel={translations.save[lang]}
          onCancel={onClose}
          onConfirm={() => data && onSave(data)}
        />
      }
    >
      {data?.gymKey ? (
        <div className="flex flex-col gap-3">
          <div className="flex flex-col gap-1">
            <span className="flex items-center justify-between gap-2 text-label text-secondary">
              <span>{isCn ? <>在 <b className="text-primary">{data.gym}</b>（只在这个馆显示）</> : <>At <b className="text-primary">{data.gym}</b> (this gym only)</>}</span>
              {remove('gymNote')}
            </span>
            <textarea
              className="ui-input min-h-[80px] resize-none"
              placeholder={isCn ? '如：凳子高度 3，挂钩第 5 孔' : 'e.g. Seat 3, hook on hole 5'}
              value={data.gymNote ?? ''}
              onChange={e => setData({ ...data, gymNote: e.target.value })}
              autoFocus
              data-testid="note-gym"
            />
          </div>
          <div className="flex flex-col gap-1">
            <span className="flex items-center justify-between gap-2 text-label text-secondary">
              <span>{isCn ? '通用（哪个馆都显示）' : 'General (shown at every gym)'}</span>
              {remove('note')}
            </span>
            <textarea
              className="ui-input min-h-[80px] resize-none"
              placeholder={isCn ? '如：激活背阔，单侧重量' : 'e.g. Engage lats, weight per side'}
              value={data.note}
              onChange={e => setData({ ...data, note: e.target.value })}
              data-testid="note-general"
            />
          </div>
        </div>
      ) : (
        <div className="flex flex-col items-end gap-1">
          <textarea
            className="ui-input w-full min-h-[120px] resize-none"
            placeholder={isCn ? '如：座椅高度 4，宽握…' : 'e.g. Seat height 4, wide grip…'}
            value={data?.note ?? ''}
            onChange={e => data && setData({ ...data, note: e.target.value })}
            autoFocus
            data-testid="note-general"
          />
          {remove('note')}
        </div>
      )}
    </Modal>
  );
};
